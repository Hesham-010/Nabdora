import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import type { ActivityAction } from '../../patients/patient.entities.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { today } from '../../time/cairo-time.js';
import { dueOf, inPounds, nothing, share, type Totals } from '../billing.js';
import { InvoicesRepository } from '../invoices.repository.js';
import type {
  Invoice,
  EntryKind,
  InvoiceEntry,
  PaymentMethod,
} from '../payment.entities.js';
import { InvoicesService } from './invoices.service.js';
import { PaymentNotifierService } from './payment-notifier.service.js';
import { PaymentSettingsService } from './payment-settings.service.js';

export interface Money {
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  /** The drawer. Left out, the place of the account. */
  clinicId?: string;
  requestId: string;
}

/** `Money`, once its method and its drawer are checked. */
type CheckedMoney = Money & { clinicId: string };

/** What a write on a locked invoice did. Null when the same request was already done. */
interface Done {
  patient: Patient;
  entry: InvoiceEntry;
}

/**
 * Everything that changes what a patient owes. Each is one transaction that
 * locks the patient, then the invoices from the oldest, and works out the
 * balance after that. The database checks the balance once more by itself.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly invoices: InvoicesRepository,
    private readonly reading: InvoicesService,
    private readonly patients: PatientBookingsService,
    private readonly settings: PaymentSettingsService,
    private readonly notifier: PaymentNotifierService,
    private readonly dataSource: DataSource,
  ) {}

  /** Any part of what is owed on one invoice. */
  async pay(user: AuthUser, id: string, data: Money): Promise<void> {
    const money = await this.prepare(user, data);
    const done = await this.change(
      user,
      id,
      { ...data, kind: 'payment' },
      async (on) => {
        const [entry] = await this.payWith(
          on.manager,
          user,
          on.patient,
          [on.invoice],
          money,
        );
        return entry;
      },
    );
    if (done) await this.tellReceived(done.patient, money);
  }

  /** One amount for everything the patient owes: it pays the oldest invoice first. Returns the invoices it went to. */
  async payFor(
    user: AuthUser,
    patientId: string,
    data: Money,
  ): Promise<string[]> {
    const money = await this.prepare(user, data);
    const scope = await this.reading.scopeOf(user);
    await this.reading.findPatient(scope, patientId);
    const { patient, entries } = await this.dataSource.transaction(
      async (manager) => {
        const locked = await this.patients.lock(
          manager,
          scope.mainClinicId,
          patientId,
        );
        const old = await this.invoices.entriesByRequest(
          manager,
          scope.mainClinicId,
          data.requestId,
        );
        if (old.length > 0) {
          const first = await this.invoices.findVisible(
            scope,
            old[0].invoiceId,
            manager,
          );
          assertSame(first?.patientId === patientId, old, data.amount);
          return { patient: null, entries: old };
        }
        const unpaid = await this.invoices.findUnpaid(
          scope,
          patientId,
          manager,
        );
        return {
          patient: locked,
          entries: await this.payWith(manager, user, locked, unpaid, money),
        };
      },
    );
    if (patient) await this.tellReceived(patient, money);
    return entries.map(({ invoiceId }) => invoiceId);
  }

  async discount(
    user: AuthUser,
    id: string,
    data: { amount: number; reason: string; requestId: string },
  ): Promise<void> {
    await this.change(user, id, { ...data, kind: 'discount' }, (on) =>
      this.discountWith(on.manager, user, on.patient, on.invoice, data),
    );
  }

  /** Money that goes back to the patient. Unless they still owe it, the price goes down by as much. */
  async refund(
    user: AuthUser,
    id: string,
    data: Money & { reason: string; stillOwed: boolean },
  ): Promise<void> {
    const clinicId = drawerOf(user, data.clinicId);
    const done = await this.change(
      user,
      id,
      { ...data, kind: 'refund' },
      async ({ manager, patient, invoice, totals }) => {
        if (data.amount > totals.paid) {
          throw new AppException(HttpStatus.CONFLICT, 'AMOUNT_OVER_PAID', {
            paid: inPounds(totals.paid),
          });
        }
        return this.add(manager, user, patient, invoice, 'refundAdded', {
          clinicId,
          kind: 'refund',
          paid: -data.amount,
          discount: data.stillOwed ? 0 : data.amount,
          method: data.method,
          reference: data.reference ?? null,
          reason: data.reason,
          requestId: data.requestId,
        });
      },
    );
    if (done) {
      await this.notifier.tell(
        'paymentRefunded',
        done.patient,
        clinicId,
        data.amount,
      );
    }
  }

  /** Something that was typed wrong, on the same day. Later, the money is given back or taken again. */
  async cancel(
    user: AuthUser,
    id: string,
    entryId: string,
    reason: string,
  ): Promise<void> {
    const done = await this.change(user, id, null, async (on) => {
      const { manager, patient, invoice, totals } = on;
      const entries = await this.invoices.entriesOf([invoice], manager);
      const entry = entries.find((one) => one.id === entryId);
      if (!entry || entry.kind === 'cancellation') {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      }
      if (entries.some(({ cancelsId }) => cancelsId === entryId)) {
        throw new AppException(HttpStatus.CONFLICT, 'ENTRY_CANCELLED');
      }
      if (entry.day !== today()) {
        throw new AppException(HttpStatus.CONFLICT, 'ENTRY_TOO_OLD');
      }
      const left = {
        paid: totals.paid - entry.paid,
        discount: totals.discount - entry.discount,
      };
      if (left.paid < 0 || left.discount < 0 || dueOf(invoice, left) < 0) {
        throw new AppException(HttpStatus.CONFLICT, 'ENTRY_NEEDED');
      }
      return this.add(manager, user, patient, invoice, 'entryCancelled', {
        clinicId: entry.clinicId,
        kind: 'cancellation',
        // Not -0 for 0.
        paid: 0 - entry.paid,
        discount: 0 - entry.discount,
        method: entry.method,
        reference: null,
        reason,
        cancelsId: entry.id,
        requestId: randomUUID(),
      });
    });
    if (done?.entry.paid) {
      await this.notifier.tell(
        'paymentCancelled',
        done.patient,
        done.entry.clinicId,
        Math.abs(done.entry.paid),
      );
    }
  }

  /** A wrong invoice. Its services can be invoiced again. */
  async void(user: AuthUser, id: string, voidReason: string): Promise<void> {
    await this.change(
      user,
      id,
      null,
      async ({ manager, patient, invoice, totals }) => {
        if (totals.paid > 0) {
          throw new AppException(HttpStatus.CONFLICT, 'INVOICE_HAS_MONEY');
        }
        await this.invoices.voidWith(manager, invoice, {
          voidedBy: user.id,
          voidReason,
        });
        await this.patients.log(manager, user, patient, {
          action: 'invoiceVoided',
          targetId: id,
        });
        return null;
      },
    );
  }

  // For an invoice that is paid or discounted as it is issued, in its transaction.

  /** Before the transaction: whether the clinic takes this method, and the user takes money there. */
  async prepare(user: AuthUser, money: Money): Promise<CheckedMoney> {
    const { methods } = await this.settings.rulesOf(user.roleClinicIds[0]);
    if (!methods.includes(money.method)) {
      throw new AppException(HttpStatus.CONFLICT, 'PAYMENT_METHOD_OFF');
    }
    return { ...money, clinicId: drawerOf(user, money.clinicId) };
  }

  /** `invoices` are locked, and the first is paid first. */
  async payWith(
    manager: EntityManager,
    user: AuthUser,
    patient: Patient,
    invoices: Invoice[],
    { amount, method, reference, clinicId, requestId }: CheckedMoney,
  ): Promise<InvoiceEntry[]> {
    const totals = await this.invoices.totalsOf(invoices, manager);
    const owed = invoices.map((invoice) => ({
      invoice,
      due: dueOf(invoice, totals.get(invoice.id) ?? nothing),
    }));
    assertOwed(
      amount,
      owed.reduce((sum, { due }) => sum + due, 0),
    );
    const entries = [];
    for (const part of share(amount, owed)) {
      entries.push(
        await this.add(
          manager,
          user,
          patient,
          part.to.invoice,
          'paymentAdded',
          {
            clinicId,
            kind: 'payment',
            paid: part.amount,
            discount: 0,
            method,
            reference: reference ?? null,
            reason: null,
            requestId,
          },
        ),
      );
    }
    return entries;
  }

  async discountWith(
    manager: EntityManager,
    user: AuthUser,
    patient: Patient,
    invoice: Invoice,
    data: { amount: number; reason: string; requestId: string },
  ): Promise<InvoiceEntry> {
    const totals = await this.invoices.totalsOf([invoice], manager);
    assertOwed(data.amount, dueOf(invoice, totals.get(invoice.id) ?? nothing));
    return this.add(manager, user, patient, invoice, 'discountAdded', {
      clinicId: invoice.clinicId,
      kind: 'discount',
      paid: 0,
      discount: data.amount,
      method: null,
      reference: null,
      reason: data.reason,
      requestId: data.requestId,
    });
  }

  private async add(
    manager: EntityManager,
    user: AuthUser,
    patient: Patient,
    invoice: Invoice,
    action: ActivityAction,
    data: Omit<
      Parameters<InvoicesRepository['addEntry']>[2],
      'day' | 'createdBy' | 'cancelsId'
    > &
      Partial<Pick<InvoiceEntry, 'cancelsId'>>,
  ): Promise<InvoiceEntry> {
    const entry = await this.invoices.addEntry(manager, invoice, {
      cancelsId: null,
      ...data,
      day: today(),
      createdBy: user.id,
    });
    await this.patients.log(manager, user, patient, {
      action,
      targetId: invoice.id,
    });
    return entry;
  }

  /** One invoice, with its patient and then itself locked. */
  private async change(
    user: AuthUser,
    id: string,
    request: { requestId: string; kind: EntryKind; amount: number } | null,
    write: (on: {
      manager: EntityManager;
      patient: Patient;
      invoice: Invoice;
      totals: Totals;
    }) => Promise<InvoiceEntry | null>,
  ): Promise<Done | null> {
    const scope = await this.reading.scopeOf(user);
    const before = await this.invoices.findVisible(scope, id);
    if (!before) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const { mainClinicId, patientId } = before;
    return this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(
        manager,
        mainClinicId,
        patientId,
      );
      const invoice = await this.invoices.findVisible(scope, id, manager);
      if (request) {
        const { requestId, kind, amount } = request;
        const old = await this.invoices.entriesByRequest(
          manager,
          mainClinicId,
          requestId,
        );
        if (old.length > 0) {
          assertSame(
            old.every(({ invoiceId }) => invoiceId === id),
            old.filter((entry) => entry.kind === kind),
            amount,
          );
          return null;
        }
      }
      // Voided, or moved to another file by a merge, since it was read.
      if (!invoice || invoice.voidedAt || invoice.patientId !== patientId) {
        throw new AppException(HttpStatus.CONFLICT, 'INVOICE_CHANGED');
      }
      const totals = await this.invoices.totalsOf([invoice], manager);
      const entry = await write({
        manager,
        patient,
        invoice,
        totals: totals.get(id) ?? nothing,
      });
      return entry && { patient, entry };
    });
  }

  private tellReceived(
    patient: Patient,
    { clinicId, amount }: CheckedMoney,
  ): Promise<void> {
    return this.notifier.tell('paymentReceived', patient, clinicId, amount);
  }
}

function drawerOf(user: AuthUser, clinicId = user.clinicId!): string {
  if (!user.clinicIds.includes(clinicId)) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }
  return clinicId;
}

function assertOwed(amount: number, due: number): void {
  if (amount > due) {
    throw new AppException(HttpStatus.CONFLICT, 'AMOUNT_OVER_DUE', {
      due: inPounds(due),
    });
  }
}

/** A request id that was already used for something else is a mistake of the screen, never money recorded. */
function assertSame(
  sameTarget: boolean,
  entries: InvoiceEntry[],
  amount: number,
): void {
  const recorded = entries.reduce(
    (sum, { paid, discount }) => sum + Math.abs(paid || discount),
    0,
  );
  if (!sameTarget || recorded !== amount) {
    throw new AppException(HttpStatus.CONFLICT, 'REQUEST_REUSED');
  }
}
