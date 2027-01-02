import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const paymentMethods = [
  'cash',
  'card',
  'instapay',
  'wallet',
  'bankTransfer',
] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

export type EntryKind = 'payment' | 'discount' | 'refund' | 'cancellation';

/** What a patient was asked to pay. The database refuses to change it: a wrong one is voided. */
@Entity('invoices')
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place the work was done in. A transfer of the patient does not change it. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'main_clinic_id' })
  mainClinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  /** Counts up in the main clinic and its branches together, without gaps. */
  @Column({ type: 'integer' })
  number: number;

  /** Null for work that is paid without a visit, such as braces over months. */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  /** Of the visit: a patient who arrives again has another visit of the same one. */
  @Column({ type: 'uuid', name: 'appointment_id', nullable: true })
  appointmentId: string | null;

  @Column({ type: 'uuid', name: 'clinic_specialization_id' })
  clinicSpecializationId: string;

  @Column({ type: 'uuid', name: 'doctor_id' })
  doctorId: string;

  /** Before any discount, in piasters as every amount here. */
  @Column({ type: 'integer' })
  total: number;

  @Column({ type: 'uuid', name: 'request_id' })
  requestId: string;

  @Column({ type: 'uuid', name: 'issued_by' })
  issuedBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt: Date | null;

  @Column({ type: 'uuid', name: 'voided_by', nullable: true })
  voidedBy: string | null;

  @Column({ type: 'text', name: 'void_reason', nullable: true })
  voidReason: string | null;
}

/** A service on an invoice, with a copy of its names and price. */
@Entity('invoice_lines')
export class InvoiceLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'uuid', name: 'service_id' })
  serviceId: string;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  @Column({ type: 'smallint' })
  quantity: number;

  /** Of one. */
  @Column({ type: 'integer' })
  price: number;

  /** Of a treatment plan. */
  @Column({ type: 'uuid', name: 'step_id', nullable: true })
  stepId: string | null;
}

/** A payment, a discount or a refund, or what undoes one. Never edited or deleted. */
@Entity('invoice_entries')
export class InvoiceEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place whose drawer the money went in or out of. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'main_clinic_id' })
  mainClinicId: string;

  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({ type: 'text' })
  kind: EntryKind;

  /** What it adds to the money the clinic has: below 0 when it leaves. */
  @Column({ type: 'integer' })
  paid: number;

  /** What it takes off the price: below 0 when it undoes a discount. */
  @Column({ type: 'integer' })
  discount: number;

  @Column({ type: 'text', nullable: true })
  method: PaymentMethod | null;

  /** The number of the card slip or the transfer. */
  @Column({ type: 'text', nullable: true })
  reference: string | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'uuid', name: 'cancels_id', nullable: true })
  cancelsId: string | null;

  /** From the screen: the same one twice is one payment. */
  @Column({ type: 'uuid', name: 'request_id' })
  requestId: string;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

@Entity('clinic_payment_settings')
export class PaymentSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Always a main clinic, for its branches too. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'text', array: true })
  methods: PaymentMethod[];

  @Column({ type: 'text', name: 'tax_number', nullable: true })
  taxNumber: string | null;

  /** At the bottom of a printed invoice, such as the rules of a refund. */
  @Column({ type: 'text', name: 'invoice_note', nullable: true })
  invoiceNote: string | null;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

export type PaymentRules = Pick<
  PaymentSettings,
  'methods' | 'taxNumber' | 'invoiceNote'
>;

/** Until the clinic changes them. */
export const defaultPaymentRules: PaymentRules = {
  methods: [...paymentMethods],
  taxNumber: null,
  invoiceNote: null,
};
