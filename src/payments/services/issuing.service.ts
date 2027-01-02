import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import { assertActive } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { ServicesService } from '../../services/services/services.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { addDays, today } from '../../time/cairo-time.js';
import {
  type RecordDetails,
  RecordDetailsService,
} from '../../visits/services/record-details.service.js';
import {
  type VisitToBill,
  VisitsService,
} from '../../visits/services/visits.service.js';
import type { Visit, VisitService } from '../../visits/visit.entities.js';
import { priceOf } from '../billing.js';
import { type Invoiced, InvoicesRepository } from '../invoices.repository.js';
import type { Invoice } from '../payment.entities.js';
import { FORGOTTEN_DAYS, InvoicesService } from './invoices.service.js';
import { PaymentNotifierService } from './payment-notifier.service.js';
import { type Money, PaymentsService } from './payments.service.js';

const MAX_TOTAL = 1_000_000_000;

interface WantedLine {
  serviceId: string;
  quantity: number;
  price?: number;
}

export type NewInvoice = {
  requestId: string;
  lines: WantedLine[];
  discount?: { amount: number; reason: string };
  payment?: Omit<Money, 'requestId'>;
} & (
  | { visitId: string }
  | ({ visitId?: undefined } & Pick<
      Invoice,
      'patientId' | 'clinicId' | 'clinicSpecializationId' | 'doctorId'
    >)
);

export interface UnbilledVisit extends RecordDetails<Visit> {
  /** What is left to invoice. Empty for an exam in which the doctor recorded no service. */
  left: VisitService[];
}

/** Turns work into invoices, and finds the work nobody asked money for. */
@Injectable()
export class IssuingService {
  constructor(
    private readonly invoices: InvoicesRepository,
    private readonly reading: InvoicesService,
    private readonly payments: PaymentsService,
    private readonly visits: VisitsService,
    private readonly details: RecordDetailsService,
    private readonly patients: PatientBookingsService,
    private readonly services: ServicesService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly clinics: ClinicsService,
    private readonly notifier: PaymentNotifierService,
    private readonly dataSource: DataSource,
  ) {}

  /** The closed visits with something not invoiced yet, in the 31 days from `from`. */
  async listUnbilled(
    user: AuthUser,
    from = addDays(today(), 1 - FORGOTTEN_DAYS),
  ): Promise<UnbilledVisit[]> {
    const visits = await this.visits.listToBill(
      user.roleClinicIds[0],
      user.clinicIds,
      from,
      addDays(from, FORGOTTEN_DAYS),
    );
    const invoiced = await this.invoices.invoicedFor(
      visits.map(({ visit }) => visit),
    );
    const left = new Map(
      visits.flatMap(({ visit, services }) => {
        const own = invoicedOf(visit, invoiced);
        const lines = services
          .map((line) => ({
            ...line,
            quantity: line.quantity - countOf(own, line.serviceId),
          }))
          .filter(({ quantity }) => quantity > 0);
        // A follow-up without services is often free, an exam is not.
        const forgotten =
          lines.length > 0 ||
          (services.length === 0 && visit.type === 'exam' && own.length === 0);
        return forgotten ? [[visit.id, lines] as const] : [];
      }),
    );
    const rows = visits
      .map(({ visit }) => visit)
      .filter(({ id }) => left.has(id));
    return (await this.details.of(rows)).map((details) => ({
      ...details,
      left: left.get(details.row.id)!,
    }));
  }

  /** The same `requestId` twice is one invoice. */
  async issue(user: AuthUser, data: NewInvoice): Promise<string> {
    if (data.discount && !user.permissions.includes('payments.discount')) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    const money =
      data.payment &&
      (await this.payments.prepare(user, {
        ...data.payment,
        requestId: data.requestId,
      }));
    const [mainClinicId] = user.roleClinicIds;
    const bill = await this.billFor(user, data);
    const { patientId, clinicSpecializationId } = bill.of;
    const closed = bill.toBill?.visit.status === 'done' ? bill.toBill : null;
    const recorded = closed?.services ?? [];
    const services = await this.services.findAll(
      mainClinicId,
      data.lines.map(({ serviceId }) => serviceId),
    );
    const lines: Parameters<InvoicesRepository['insertWith']>[2] = [];
    for (const { serviceId, quantity, price } of data.lines) {
      const line = recorded.find((one) => one.serviceId === serviceId);
      if (!line) {
        await this.services.assertAvailable(
          mainClinicId,
          clinicSpecializationId,
          serviceId,
        );
      }
      const service = services.find(({ id }) => id === serviceId)!;
      const { nameAr, nameEn } = line ?? service;
      lines.push({
        serviceId,
        nameAr,
        nameEn,
        quantity,
        price: priceOf(service, line?.price, price),
      });
    }
    const total = lines.reduce((sum, one) => sum + one.price * one.quantity, 0);
    if (total > MAX_TOTAL) {
      throw new AppException(HttpStatus.CONFLICT, 'INVOICE_TOO_LARGE');
    }

    const { id, patient } = await this.dataSource.transaction(
      async (manager) => {
        const locked = await this.patients.lock(
          manager,
          mainClinicId,
          patientId,
        );
        const old = await this.invoices.findByRequest(
          manager,
          mainClinicId,
          data.requestId,
        );
        if (old) {
          if (old.patientId !== patientId || old.total !== total) {
            throw new AppException(HttpStatus.CONFLICT, 'REQUEST_REUSED');
          }
          return { id: old.id, patient: null };
        }
        assertActive(locked);
        if (bill.toBill) {
          await this.assertLeft(manager, bill.toBill, locked, data.lines);
        }
        // Last, because nobody else in the clinic gets a number until the transaction ends.
        const number = await this.clinics.nextInvoiceNumber(
          manager,
          mainClinicId,
        );
        const invoice = await this.invoices.insertWith(
          manager,
          {
            ...bill.of,
            mainClinicId,
            number,
            total,
            requestId: data.requestId,
            issuedBy: user.id,
          },
          lines,
        );
        await this.patients.log(manager, user, locked, {
          action: 'invoiceIssued',
          targetId: invoice.id,
        });
        if (data.discount) {
          await this.payments.discountWith(manager, user, locked, invoice, {
            ...data.discount,
            requestId: data.requestId,
          });
        }
        if (money) {
          await this.payments.payWith(manager, user, locked, [invoice], money);
        }
        return { id: invoice.id, patient: locked };
      },
    );
    if (money && patient) {
      await this.notifier.tell(
        'paymentReceived',
        patient,
        money.clinicId,
        money.amount,
      );
    }
    return id;
  }

  /** Who and where the invoice is for, once the user may see it. */
  private async billFor(
    user: AuthUser,
    data: NewInvoice,
  ): Promise<{
    of: Pick<
      Invoice,
      | 'patientId'
      | 'clinicId'
      | 'clinicSpecializationId'
      | 'doctorId'
      | 'visitId'
      | 'appointmentId'
    >;
    toBill: VisitToBill | null;
  }> {
    const scope = await this.reading.scopeOf(user);
    const { mainClinicId, places } = scope;
    const notFound = new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    if (data.visitId !== undefined) {
      const toBill = await this.visits.findToBill(mainClinicId, data.visitId);
      if (!toBill) throw notFound;
      const { visit } = toBill;
      if (!places.includes(visit.clinicId)) {
        await this.reading.findPatient(scope, visit.patientId);
      }
      const { patientId, clinicId, clinicSpecializationId, doctorId } = visit;
      return {
        toBill,
        of: {
          patientId,
          clinicId,
          clinicSpecializationId,
          doctorId,
          visitId: visit.id,
          appointmentId: visit.appointmentId,
        },
      };
    }
    const { patientId, clinicId, clinicSpecializationId, doctorId } = data;
    if (!places.includes(clinicId)) throw notFound;
    await this.reading.findPatient(scope, patientId);
    await this.specializations.find(user, clinicSpecializationId);
    const doctors = await this.specializations.doctorsOf(
      mainClinicId,
      clinicSpecializationId,
    );
    if (!doctors.some(({ id }) => id === doctorId)) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_A_DOCTOR');
    }
    return {
      toBill: null,
      of: {
        patientId,
        clinicId,
        clinicSpecializationId,
        doctorId,
        visitId: null,
        appointmentId: null,
      },
    };
  }

  /**
   * With the patient locked, so two people cannot invoice one visit at once.
   * Of a closed visit, as many as the doctor recorded. Anything else, such as
   * an exam paid before it, once.
   */
  private async assertLeft(
    manager: EntityManager,
    before: VisitToBill,
    patient: Patient,
    wanted: WantedLine[],
  ): Promise<void> {
    const now = await this.visits.findToBill(
      patient.mainClinicId,
      before.visit.id,
      manager,
    );
    if (
      now?.visit.patientId !== patient.id ||
      now.visit.status !== before.visit.status ||
      now.visit.status === 'left'
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'VISIT_CLOSED');
    }
    const invoiced = await this.invoices.invoicedFor([now.visit], manager);
    for (const { serviceId, quantity } of wanted) {
      const line =
        now.visit.status === 'done' &&
        now.services.find((one) => one.serviceId === serviceId);
      const count = countOf(invoiced, serviceId);
      if (line ? count + quantity > line.quantity : count > 0) {
        throw new AppException(HttpStatus.CONFLICT, 'ALREADY_INVOICED');
      }
    }
  }
}

const invoicedOf = (visit: Visit, invoiced: Invoiced[]) =>
  invoiced.filter(
    ({ visitId, appointmentId }) =>
      visitId === visit.id ||
      (appointmentId !== null && appointmentId === visit.appointmentId),
  );

const countOf = (invoiced: Invoiced[], serviceId: string): number =>
  invoiced
    .filter((one) => one.serviceId === serviceId)
    .reduce((sum, { quantity }) => sum + quantity, 0);
