import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IfSent, IsDay, IsText } from '../../auth/contact.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { Lang } from '../../i18n/messages.js';
import { translate } from '../../i18n/translate.js';
import { toStaffName } from '../../patients/dashboard/patients.dto.js';
import type { User } from '../../users/user.entity.js';
import { toNames } from '../../visits/dashboard/visits.dto.js';
import type { RecordDetails } from '../../visits/services/record-details.service.js';
import {
  type Invoice,
  type InvoiceLine,
  type PaymentMethod,
  paymentMethods,
  type PaymentRules,
} from '../payment.entities.js';
import {
  type InvoiceDetails,
  invoiceList,
  type InvoicesService,
  type InvoiceSummary,
} from '../services/invoices.service.js';
import type { UnbilledVisit } from '../services/issuing.service.js';

const MAX_AMOUNT = 1_000_000_000;

export class InvoiceListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  voided?: boolean;

  /** With something still owed. */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  unpaid?: boolean;

  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;

  @IsOptional()
  @IsIn(sortOptions(invoiceList.sort))
  declare sort?: string;
}

/** 31 days from this one. Left out, the last 31. */
export class ForgottenListDto extends ListQueryDto {
  @IsOptional()
  @IsDay()
  from?: string;

  @IsOptional()
  @IsIn(['day'])
  declare sort?: string;
}

export class DailyDto {
  @IsOptional()
  @IsDay()
  day?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

class LineDto {
  @IsUUID()
  serviceId: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity: number = 1;

  /** Of one, in piasters. Only when neither the clinic nor the doctor set it. */
  @IfSent()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price?: number;

  /** An accepted step of a treatment plan, before or after it is done. */
  @IfSent()
  @IsUUID()
  stepId?: string;
}

class AmountDto {
  /** In piasters. */
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount: number;
}

class NewDiscountDto extends AmountDto {
  @IsText(500)
  reason: string;
}

class NewPaymentDto extends AmountDto {
  @IsIn(paymentMethods)
  method: PaymentMethod;

  /** Of the card slip or the transfer. */
  @IsOptional()
  @IsText(100)
  reference?: string | null;

  /** Where the money is. Left out, the place of the account. */
  @IfSent()
  @IsUUID()
  clinicId?: string;
}

const withoutVisit = (dto: IssueInvoiceDto) => dto.visitId === undefined;

export class IssueInvoiceDto {
  /** A new one for each invoice. Sending it again returns the first. */
  @IsUUID()
  requestId: string;

  /** Instead of the next four. */
  @IfSent()
  @IsUUID()
  visitId?: string;

  @ValidateIf(withoutVisit)
  @IsUUID()
  patientId: string;

  @ValidateIf(withoutVisit)
  @IsUUID()
  clinicId: string;

  @ValidateIf(withoutVisit)
  @IsUUID()
  clinicSpecializationId: string;

  @ValidateIf(withoutVisit)
  @IsUUID()
  doctorId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique(({ serviceId, stepId }: LineDto) => `${serviceId} ${stepId}`)
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines: LineDto[];

  @IfSent()
  @IsObject()
  @ValidateNested()
  @Type(() => NewDiscountDto)
  discount?: NewDiscountDto;

  @IfSent()
  @IsObject()
  @ValidateNested()
  @Type(() => NewPaymentDto)
  payment?: NewPaymentDto;
}

export class PaymentDto extends NewPaymentDto {
  /** A new one for each payment. Sending it again does not pay twice. */
  @IsUUID()
  requestId: string;
}

export class PatientPaymentDto extends PaymentDto {
  @IsUUID()
  patientId: string;
}

export class DiscountDto extends NewDiscountDto {
  @IsUUID()
  requestId: string;
}

export class RefundDto extends PaymentDto {
  @IsText(500)
  reason: string;

  /** True when the patient pays it again another way. False takes it off the price. */
  @IsBoolean()
  stillOwed: boolean;
}

export class ReasonDto {
  @IsText(500)
  reason: string;
}

export class PaymentSettingsDto {
  @IfSent()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(paymentMethods, { each: true })
  methods?: PaymentMethod[];

  @IsOptional()
  @IsText(50)
  taxNumber?: string | null;

  @IsOptional()
  @IsText(500)
  invoiceNote?: string | null;
}

export const statusOf = ({
  row,
  due,
  paid,
}: Pick<InvoiceSummary, 'due' | 'paid'> & { row: Invoice }) =>
  row.voidedAt
    ? 'voided'
    : due === 0
      ? 'paid'
      : paid > 0
        ? 'partial'
        : 'unpaid';

export const toLine = ({
  serviceId,
  nameAr,
  nameEn,
  quantity,
  price,
  stepId,
}: Pick<
  InvoiceLine,
  'serviceId' | 'nameAr' | 'nameEn' | 'quantity' | 'stepId'
> & {
  price: number | null;
}) => ({
  serviceId,
  nameAr,
  nameEn,
  quantity,
  price,
  stepId,
});

const toHeader = ({
  place,
  doctor,
  specialization,
  patient,
}: RecordDetails<unknown>) => ({
  clinic: toNames(place),
  doctor: toNames(doctor),
  specialization: toNames(specialization),
  patient: {
    id: patient.id,
    fileNumber: patient.fileNumber,
    name: patient.name,
  },
});

export const toInvoiceItem = (summary: InvoiceSummary) => {
  const { row: invoice, paid, discount, due } = summary;
  return {
    id: invoice.id,
    number: invoice.number,
    status: statusOf(summary),
    ...toHeader(summary),
    visitId: invoice.visitId,
    total: invoice.total,
    discount,
    paid,
    due,
    createdAt: invoice.createdAt,
  };
};

export const toInvoiceResponse = (details: InvoiceDetails, lang: Lang) => {
  const { row: invoice, lines, entries, staff, rules } = details;
  return {
    ...toInvoiceItem(details),
    issuedBy: toStaffName(staff.get(invoice.issuedBy)),
    lines: lines.map(toLine),
    entries: entries.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      paid: entry.paid,
      discount: entry.discount,
      method: entry.method,
      reference: entry.reference,
      reason: entry.reason,
      cancelsId: entry.cancelsId,
      isCancelled: entries.some(({ cancelsId }) => cancelsId === entry.id),
      clinicId: entry.clinicId,
      createdBy: toStaffName(staff.get(entry.createdBy)),
      createdAt: entry.createdAt,
    })),
    voidedAt: invoice.voidedAt,
    voidedBy: toStaffName(staff.get(invoice.voidedBy)),
    voidReason: invoice.voidReason,
    print: {
      clinic: toNames(details.mainClinic),
      taxNumber: rules.taxNumber,
      note: rules.invoiceNote,
      /** Always on the paper: it does not replace the receipt of the tax authority. */
      notice: translate(lang, 'invoice.notTaxReceipt'),
    },
  };
};

export const toUnbilled = (details: UnbilledVisit) => ({
  visitId: details.row.id,
  day: details.row.day,
  type: details.row.type,
  ...toHeader(details),
  lines: details.left.map(toLine),
});

export const toBalance = ({
  due,
  unpaid,
}: Awaited<ReturnType<InvoicesService['balanceOf']>>) => ({
  due,
  unpaid: unpaid.map(toInvoiceItem),
});

export const toDaily = ({
  day,
  received,
  returned,
  rows,
  places,
  staff,
}: {
  places: Clinic[];
  staff: Map<string | null, User>;
} & Awaited<ReturnType<InvoicesService['daily']>>) => ({
  day,
  received,
  returned,
  net: received - returned,
  rows: rows.map((row) => ({
    clinic: toNames(places.find(({ id }) => id === row.clinicId)!),
    user: toStaffName(staff.get(row.userId)),
    method: row.method,
    received: row.received,
    returned: row.returned,
    net: row.received - row.returned,
  })),
});

export const toPaymentSettings = ({
  methods,
  taxNumber,
  invoiceNote,
}: PaymentRules) => ({ methods, taxNumber, invoiceNote });
