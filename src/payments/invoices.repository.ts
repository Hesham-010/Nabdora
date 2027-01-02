import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { patientIn } from '../patients/patient-scope.js';
import type { Patient } from '../patients/patient.entities.js';
import type { Visit } from '../visits/visit.entities.js';
import { dueOf, nothing, type Totals } from './billing.js';
import {
  Invoice,
  InvoiceEntry,
  InvoiceLine,
  type PaymentMethod,
} from './payment.entities.js';

/** Whose invoices a dashboard user sees: of these places, and of the patients who are in them now. */
export interface InvoiceScope {
  mainClinicId: string;
  /** The main clinic and its branches. */
  familyIds: string[];
  places: string[];
}

const VISIBLE = `(invoice.clinicId = ANY(:places) OR ${patientIn('invoice.patientId')})`;

const UNPAID = `invoice.voidedAt IS NULL AND invoice.total > (
  SELECT coalesce(sum(entry.paid + entry.discount), 0)
  FROM invoice_entries entry WHERE entry.invoice_id = invoice.id)`;

/** How many of a service live invoices already have, for a visit or an appointment. */
export interface Invoiced {
  visitId: string;
  appointmentId: string | null;
  serviceId: string;
  stepId: string | null;
  quantity: number;
}

/** What one person took and gave back in one place, by one method. */
export interface DailyRow {
  clinicId: string;
  userId: string;
  method: PaymentMethod;
  received: number;
  returned: number;
}

@Injectable()
export class InvoicesRepository extends BaseRepository<Invoice> {
  constructor(@InjectRepository(Invoice) repository: Repository<Invoice>) {
    super(repository);
  }

  listVisible(
    { familyIds, places }: InvoiceScope,
    query: ListQueryDto,
    config: ListConfig,
    { unpaid = false } = {},
  ): Promise<[Invoice[], number]> {
    const list = buildListQuery(
      this.repository,
      familyIds,
      query,
      config,
    ).andWhere(VISIBLE, { places });
    if (unpaid) list.andWhere(UNPAID);
    return list.getManyAndCount();
  }

  /** For the website: the caller has checked that the file is of the account. */
  listOf(
    { id }: Patient,
    familyIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Invoice[], number]> {
    return buildListQuery(this.repository, familyIds, query, config)
      .andWhere('invoice.patientId = :of', { of: id })
      .andWhere('invoice.voidedAt IS NULL')
      .getManyAndCount();
  }

  /** With a manager, it also locks the row until the transaction ends. */
  findVisible(
    scope: InvoiceScope,
    id: string,
    manager?: EntityManager,
  ): Promise<Invoice | null> {
    const query = this.visible(scope, manager).andWhere('invoice.id = :id', {
      id,
    });
    return (manager ? query.setLock('for_no_key_update') : query).getOne();
  }

  /** What a patient still owes, the oldest first. With a manager, it also locks them in that order. */
  findUnpaid(
    scope: InvoiceScope,
    patientId: string,
    manager?: EntityManager,
  ): Promise<Invoice[]> {
    const query = this.visible(scope, manager)
      .andWhere('invoice.patientId = :patientId', { patientId })
      .andWhere(UNPAID)
      .orderBy('invoice.number');
    return (manager ? query.setLock('for_no_key_update') : query).getMany();
  }

  hasAny(scope: InvoiceScope, patientId: string): Promise<boolean> {
    return this.visible(scope)
      .andWhere('invoice.patientId = :patientId', { patientId })
      .getExists();
  }

  /** Paid, not voided, and for a visit: whether it ever took place is not known here. */
  async findPaidForVisits(
    { mainClinicId, places }: InvoiceScope,
    from: Date,
  ): Promise<Invoice[]> {
    return this.repository
      .createQueryBuilder('invoice')
      .where('invoice.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('invoice.clinicId = ANY(:places)', { places })
      .andWhere('invoice.visitId IS NOT NULL AND invoice.voidedAt IS NULL')
      .andWhere('invoice.createdAt >= :from', { from })
      .andWhere(
        `(SELECT sum(entry.paid) FROM invoice_entries entry WHERE entry.invoice_id = invoice.id) > 0`,
      )
      .orderBy('invoice.createdAt')
      .getMany();
  }

  findByRequest(
    manager: EntityManager,
    mainClinicId: string,
    requestId: string,
  ): Promise<Invoice | null> {
    return manager.findOneBy(Invoice, { mainClinicId, requestId });
  }

  async insertWith(
    manager: EntityManager,
    data: Partial<Invoice> & Pick<Invoice, 'mainClinicId'>,
    lines: Pick<
      InvoiceLine,
      'serviceId' | 'nameAr' | 'nameEn' | 'quantity' | 'price' | 'stepId'
    >[],
  ): Promise<Invoice> {
    const invoice = manager.create(Invoice, data);
    await manager.insert(Invoice, invoice);
    await manager.insert(
      InvoiceLine,
      lines.map((line, position) => ({
        ...line,
        position,
        invoiceId: invoice.id,
        clinicId: invoice.mainClinicId,
      })),
    );
    return invoice;
  }

  async voidWith(
    manager: EntityManager,
    { id, mainClinicId }: Invoice,
    by: { voidedBy: string; voidReason: string },
  ): Promise<void> {
    await manager.update(
      Invoice,
      { id, mainClinicId },
      { ...by, voidedAt: new Date() },
    );
  }

  linesOf(invoices: Invoice[]): Promise<InvoiceLine[]> {
    return this.repository.manager.find(InvoiceLine, {
      where: {
        invoiceId: In(invoices.map(({ id }) => id)),
        clinicId: In(invoices.map(({ mainClinicId }) => mainClinicId)),
      },
      order: { position: 'ASC' },
    });
  }

  entriesOf(
    invoices: Pick<Invoice, 'id' | 'mainClinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<InvoiceEntry[]> {
    return manager.find(InvoiceEntry, {
      where: {
        invoiceId: In(invoices.map(({ id }) => id)),
        mainClinicId: In(invoices.map(({ mainClinicId }) => mainClinicId)),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }

  entriesByRequest(
    manager: EntityManager,
    mainClinicId: string,
    requestId: string,
  ): Promise<InvoiceEntry[]> {
    return manager.findBy(InvoiceEntry, { mainClinicId, requestId });
  }

  async addEntry(
    manager: EntityManager,
    { id: invoiceId, mainClinicId }: Invoice,
    data: Omit<InvoiceEntry, 'id' | 'mainClinicId' | 'invoiceId' | 'createdAt'>,
  ): Promise<InvoiceEntry> {
    const entry = manager.create(InvoiceEntry, {
      ...data,
      mainClinicId,
      invoiceId,
    });
    await manager.insert(InvoiceEntry, entry);
    return entry;
  }

  /** The sums by invoice. One without entries is not there. */
  async totalsOf(
    invoices: Pick<Invoice, 'id' | 'mainClinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Map<string, Totals>> {
    const rows = await manager
      .createQueryBuilder(InvoiceEntry, 'entry')
      .select('entry.invoiceId', 'id')
      .addSelect('sum(entry.paid)::int', 'paid')
      .addSelect('sum(entry.discount)::int', 'discount')
      .where('entry.invoiceId = ANY(:ids)', {
        ids: invoices.map(({ id }) => id),
      })
      .andWhere('entry.mainClinicId = ANY(:mains)', {
        mains: invoices.map(({ mainClinicId }) => mainClinicId),
      })
      .groupBy('entry.invoiceId')
      .getRawMany<{ id: string } & Totals>();
    return new Map(rows.map(({ id, ...totals }) => [id, totals]));
  }

  /**
   * What live invoices already have of these visits. Also by appointment: when
   * "arrived" was undone and pressed again, the exam paid for the first visit counts.
   */
  invoicedFor(
    visits: Pick<Visit, 'id' | 'mainClinicId' | 'appointmentId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Invoiced[]> {
    return manager
      .createQueryBuilder(Invoice, 'invoice')
      .innerJoin(InvoiceLine, 'line', 'line.invoiceId = invoice.id')
      .select('invoice.visitId', 'visitId')
      .addSelect('invoice.appointmentId', 'appointmentId')
      .addSelect('line.serviceId', 'serviceId')
      .addSelect('line.stepId', 'stepId')
      .addSelect('line.quantity', 'quantity')
      .where('invoice.mainClinicId = ANY(:mains)', {
        mains: visits.map(({ mainClinicId }) => mainClinicId),
      })
      .andWhere('invoice.voidedAt IS NULL')
      .andWhere(
        '(invoice.visitId = ANY(:visits) OR invoice.appointmentId = ANY(:appointments))',
        {
          visits: visits.map(({ id }) => id),
          appointments: visits.flatMap(({ appointmentId }) =>
            appointmentId ? [appointmentId] : [],
          ),
        },
      )
      .getRawMany<Invoiced>();
  }

  /** How many of each step of a treatment plan live invoices have, wherever they came from. */
  async countOfSteps(
    steps: { id: string; clinicId: string }[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Map<string, number>> {
    const rows = await ofSteps(manager, steps)
      .select('line.stepId', 'id')
      .addSelect('sum(line.quantity)::int', 'count')
      .groupBy('line.stepId')
      .getRawMany<{ id: string; count: number }>();
    return new Map(rows.map(({ id, count }) => [id, count]));
  }

  /** The live invoices with any of these steps. */
  async summariesOfSteps(steps: { id: string; clinicId: string }[]) {
    const invoices = await ofSteps(this.repository.manager, steps)
      .orderBy('invoice.number')
      .getMany();
    const totals = await this.totalsOf(invoices);
    return invoices.map((invoice) => {
      const sums = totals.get(invoice.id) ?? nothing;
      const { id, number, total } = invoice;
      return { id, number, total, ...sums, due: dueOf(invoice, sums) };
    });
  }

  /** What undoes an entry counts for whoever recorded that entry, so their drawer comes out right. */
  daily(
    { mainClinicId, places }: InvoiceScope,
    day: string,
    userId?: string,
  ): Promise<DailyRow[]> {
    const by = 'coalesce(undone.created_by, entry.created_by)';
    const query = this.repository.manager
      .createQueryBuilder(InvoiceEntry, 'entry')
      .leftJoin(InvoiceEntry, 'undone', 'undone.id = entry.cancelsId')
      .select('entry.clinicId', 'clinicId')
      .addSelect(by, 'userId')
      .addSelect('entry.method', 'method')
      .addSelect(
        `coalesce(sum(entry.paid) FILTER (WHERE 'payment' IN (entry.kind, undone.kind)), 0)::float`,
        'received',
      )
      .addSelect(
        `coalesce(-sum(entry.paid) FILTER (WHERE 'refund' IN (entry.kind, undone.kind)), 0)::float`,
        'returned',
      )
      .where('entry.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('entry.clinicId = ANY(:places)', { places })
      .andWhere('entry.day = :day', { day })
      .andWhere('entry.method IS NOT NULL')
      .groupBy('entry.clinicId')
      .addGroupBy(by)
      .addGroupBy('entry.method')
      .orderBy('entry.clinicId')
      .addOrderBy(by)
      .addOrderBy('entry.method');
    if (userId) query.andWhere(`${by} = :userId`, { userId });
    return query.getRawMany<DailyRow>();
  }

  /** For a merge of two files. */
  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.update(
      Invoice,
      { patientId: from.id, mainClinicId: from.mainClinicId },
      { patientId: to.id },
    );
  }

  private visible(
    { mainClinicId, places }: InvoiceScope,
    manager: EntityManager = this.repository.manager,
  ) {
    return manager
      .createQueryBuilder(Invoice, 'invoice')
      .where('invoice.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere(VISIBLE, { places });
  }
}

const ofSteps = (
  manager: EntityManager,
  steps: { id: string; clinicId: string }[],
) =>
  manager
    .createQueryBuilder(Invoice, 'invoice')
    .innerJoin(InvoiceLine, 'line', 'line.invoiceId = invoice.id')
    .where('invoice.mainClinicId = ANY(:mains)', {
      mains: steps.map(({ clinicId }) => clinicId),
    })
    .andWhere('line.stepId = ANY(:steps)', { steps: steps.map(({ id }) => id) })
    .andWhere('invoice.voidedAt IS NULL');
