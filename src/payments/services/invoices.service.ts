import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthPatient, AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import { MyFilesService } from '../../patients/services/my-files.service.js';
import { PatientAccessService } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { addDays, momentOf, today } from '../../time/cairo-time.js';
import type { User } from '../../users/user.entity.js';
import {
  type RecordDetails,
  RecordDetailsService,
} from '../../visits/services/record-details.service.js';
import { VisitsService } from '../../visits/services/visits.service.js';
import { dueOf, nothing, type Totals } from '../billing.js';
import {
  type DailyRow,
  type InvoiceScope,
  InvoicesRepository,
} from '../invoices.repository.js';
import type {
  Invoice,
  InvoiceEntry,
  InvoiceLine,
  PaymentRules,
} from '../payment.entities.js';
import { PaymentSettingsService } from './payment-settings.service.js';

const filters: ListConfig['filters'] = {
  from: { column: 'invoice.createdAt', op: 'gte' },
  before: { column: 'invoice.createdAt', op: 'lt' },
};

export const invoiceList: ListConfig = {
  alias: 'invoice',
  filters: {
    ...filters,
    patientId: { column: 'invoice.patientId', op: 'eq' },
    visitId: { column: 'invoice.visitId', op: 'eq' },
    clinicId: { column: 'invoice.clinicId', op: 'eq' },
    doctorId: { column: 'invoice.doctorId', op: 'eq' },
    voided: { column: 'invoice.voidedAt', op: 'isSet' },
  },
  search: [],
  sort: { createdAt: 'invoice.createdAt', total: 'invoice.total' },
  defaultSort: '-createdAt',
};

export const myInvoiceList: ListConfig = {
  ...invoiceList,
  filters,
  sort: { createdAt: 'invoice.createdAt' },
};

/** How many days back a list of what was forgotten goes, when it is not told. */
export const FORGOTTEN_DAYS = 31;

export interface InvoiceSummary extends RecordDetails<Invoice>, Totals {
  due: number;
}

export interface InvoiceDetails extends InvoiceSummary {
  lines: InvoiceLine[];
  entries: InvoiceEntry[];
  /** Who issued, took money and voided, by id. */
  staff: Map<string | null, User>;
  /** For the print. */
  rules: PaymentRules;
}

export type MyInvoice = Omit<InvoiceDetails, 'staff' | 'rules'>;

/** Reading invoices: what was asked, what was paid, and what is still owed. */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly invoices: InvoicesRepository,
    private readonly details: RecordDetailsService,
    private readonly clinics: ClinicsService,
    private readonly patients: PatientBookingsService,
    private readonly access: PatientAccessService,
    private readonly myFiles: MyFilesService,
    private readonly visits: VisitsService,
    private readonly settings: PaymentSettingsService,
  ) {}

  async scopeOf(user: AuthUser): Promise<InvoiceScope> {
    const [mainClinicId] = user.roleClinicIds;
    return {
      mainClinicId,
      familyIds: await this.clinics.familyIds(mainClinicId),
      places: user.clinicIds,
    };
  }

  async list(
    user: AuthUser,
    query: ListQueryDto & { unpaid?: boolean },
  ): Promise<[InvoiceSummary[], number]> {
    const [rows, total] = await this.invoices.listVisible(
      await this.scopeOf(user),
      query,
      invoiceList,
      query,
    );
    return [await this.summariesOf(rows), total];
  }

  /** An invoice the user may not see answers as if it does not exist. */
  async get(user: AuthUser, id: string): Promise<InvoiceDetails> {
    const scope = await this.scopeOf(user);
    const row = await this.invoices.findVisible(scope, id);
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const [details] = await this.withParts([row]);
    return {
      ...details,
      rules: await this.settings.rulesOf(row.mainClinicId),
      staff: await this.access.staffOf(row.mainClinicId, [
        row.issuedBy,
        row.voidedBy,
        ...details.entries.map(({ createdBy }) => createdBy),
      ]),
    };
  }

  /** What one patient owes, over every invoice the user sees. */
  async balanceOf(
    user: AuthUser,
    patientId: string,
  ): Promise<{ due: number; unpaid: InvoiceSummary[] }> {
    const scope = await this.scopeOf(user);
    await this.findPatient(scope, patientId);
    const unpaid = await this.summariesOf(
      await this.invoices.findUnpaid(scope, patientId),
    );
    return { due: unpaid.reduce((sum, { due }) => sum + due, 0), unpaid };
  }

  /** In a place the user sees, or with an invoice there. */
  async findPatient(scope: InvoiceScope, id: string): Promise<Patient> {
    const patient = (await this.patients.findAll(scope.mainClinicId, [id])).get(
      id,
    );
    if (
      !patient ||
      !(
        scope.places.includes(patient.clinicId) ||
        (await this.invoices.hasAny(scope, id))
      )
    ) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return patient;
  }

  /** Money taken for a visit that did not take place: to give back, or to leave for the next one. */
  async listMissed(
    user: AuthUser,
    from = addDays(today(), 1 - FORGOTTEN_DAYS),
  ): Promise<InvoiceSummary[]> {
    const rows = await this.invoices.findPaidForVisits(
      await this.scopeOf(user),
      momentOf(from, '00:00'),
    );
    const missed = await this.visits.missedAmong(
      user.roleClinicIds[0],
      rows.map(({ visitId }) => visitId!),
    );
    return this.summariesOf(rows.filter(({ visitId }) => missed.has(visitId!)));
  }

  /** The money of one day. Without `payments.viewTotals`, only what the user took. */
  async daily(
    user: AuthUser,
    { day = today(), clinicId }: { day?: string; clinicId?: string },
  ) {
    const scope = await this.scopeOf(user);
    if (clinicId && !scope.places.includes(clinicId)) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    const rows = await this.invoices.daily(
      { ...scope, places: clinicId ? [clinicId] : scope.places },
      day,
      user.permissions.includes('payments.viewTotals') ? undefined : user.id,
    );
    const sum = (of: (row: DailyRow) => number) =>
      rows.reduce((total, row) => total + of(row), 0);
    return {
      day,
      received: sum(({ received }) => received),
      returned: sum(({ returned }) => returned),
      rows,
      places: await this.clinics.familyOf(scope.mainClinicId),
      staff: await this.access.staffOf(
        scope.mainClinicId,
        rows.map(({ userId }) => userId),
      ),
    };
  }

  /** On the website: the invoices of a file of the account, without the voided ones. */
  async listMine(
    account: AuthPatient,
    patientId: string,
    query: ListQueryDto,
  ): Promise<[MyInvoice[], number]> {
    const patient = await this.myFiles.open(account, patientId, {
      action: 'invoicesListed',
    });
    const [rows, total] = await this.invoices.listOf(
      patient,
      await this.clinics.familyIds(patient.mainClinicId),
      query,
      myInvoiceList,
    );
    return [await this.withParts(rows), total];
  }

  private async withParts(rows: Invoice[]): Promise<MyInvoice[]> {
    const [summaries, lines, entries] = await Promise.all([
      this.summariesOf(rows),
      this.invoices.linesOf(rows),
      this.invoices.entriesOf(rows),
    ]);
    return summaries.map((summary) => ({
      ...summary,
      lines: lines.filter(({ invoiceId }) => invoiceId === summary.row.id),
      entries: entries.filter(({ invoiceId }) => invoiceId === summary.row.id),
    }));
  }

  private async summariesOf(rows: Invoice[]): Promise<InvoiceSummary[]> {
    const totals = await this.invoices.totalsOf(rows);
    return (await this.details.of(rows)).map((details) => {
      const sums = totals.get(details.row.id) ?? nothing;
      return { ...details, ...sums, due: dueOf(details.row, sums) };
    });
  }
}
