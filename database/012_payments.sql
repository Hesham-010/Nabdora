-- Invoices, and the money that came in for them. Every amount is in piasters.

ALTER TABLE clinics ADD COLUMN last_invoice_number integer NOT NULL DEFAULT 0; -- main clinics only

-- One row per main clinic, from its first change. The defaults are in src/payments/payment.entities.ts.
CREATE TABLE clinic_payment_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL UNIQUE REFERENCES clinics (id),
  methods text[] NOT NULL CHECK (
    cardinality(methods) > 0 AND methods <@ ARRAY['cash', 'card', 'instapay', 'wallet', 'bankTransfer']
  ),
  tax_number text,
  invoice_note text, -- at the bottom of a printed invoice
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- clinic_id is the place the work was done in. It stays when the patient is transferred.
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL REFERENCES clinics (id),
  patient_id uuid NOT NULL,
  number integer NOT NULL, -- from clinics.last_invoice_number
  visit_id uuid,
  appointment_id uuid REFERENCES appointments (id), -- of the visit: a patient who arrives again has another visit of the same one
  clinic_specialization_id uuid NOT NULL,
  doctor_id uuid NOT NULL REFERENCES users (id),
  total integer NOT NULL CHECK (total BETWEEN 0 AND 1000000000), -- before any discount
  request_id uuid NOT NULL, -- from the screen: the same one twice is one invoice
  issued_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid REFERENCES users (id),
  void_reason text,
  UNIQUE (id, main_clinic_id),
  UNIQUE (main_clinic_id, number),
  UNIQUE (main_clinic_id, request_id),
  -- With the clinic's id in the keys, it can only point at rows of its own clinic.
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (patient_id, main_clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (visit_id, main_clinic_id) REFERENCES visits (id, main_clinic_id),
  FOREIGN KEY (clinic_specialization_id, main_clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  CHECK (num_nonnulls(voided_at, voided_by, void_reason) IN (0, 3))
);
CREATE INDEX invoices_clinic_id_created_at_idx ON invoices (clinic_id, created_at);
CREATE INDEX invoices_patient_id_idx ON invoices (patient_id);
CREATE INDEX invoices_visit_id_idx ON invoices (visit_id);
CREATE INDEX invoices_appointment_id_idx ON invoices (appointment_id);
CREATE INDEX invoices_doctor_id_idx ON invoices (doctor_id);
CREATE INDEX invoices_clinic_specialization_id_idx ON invoices (clinic_specialization_id);

-- In the lines, clinic_id is the main clinic. The names and the price are copies.
CREATE TABLE invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  position smallint NOT NULL,
  service_id uuid NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  price integer NOT NULL CHECK (price >= 0), -- of one
  FOREIGN KEY (invoice_id, clinic_id) REFERENCES invoices (id, main_clinic_id),
  FOREIGN KEY (service_id, clinic_id) REFERENCES services (id, clinic_id),
  UNIQUE (invoice_id, position),
  UNIQUE (invoice_id, service_id)
);
CREATE INDEX invoice_lines_service_id_idx ON invoice_lines (service_id);

-- Everything that changes what the patient owes. A mistake is a new row that undoes the old one.
-- clinic_id is the place whose drawer the money went in or out of.
CREATE TABLE invoice_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('payment', 'discount', 'refund', 'cancellation')),
  paid integer NOT NULL, -- what it adds to the money the clinic has: below 0 when it leaves
  discount integer NOT NULL, -- what it takes off the price
  method text CHECK (method IN ('cash', 'card', 'instapay', 'wallet', 'bankTransfer')),
  reference text, -- of the card slip or the transfer
  reason text,
  cancels_id uuid UNIQUE REFERENCES invoice_entries (id),
  request_id uuid NOT NULL,
  day date NOT NULL, -- in Egypt
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (invoice_id, main_clinic_id) REFERENCES invoices (id, main_clinic_id),
  -- One payment may cover several invoices.
  UNIQUE (main_clinic_id, request_id, invoice_id, kind),
  CHECK (CASE kind
    WHEN 'payment' THEN paid > 0 AND discount = 0
    WHEN 'discount' THEN paid = 0 AND discount > 0
    WHEN 'refund' THEN paid < 0 AND discount IN (0, -paid) -- the price goes down too, unless it is still owed
    ELSE true END),
  CHECK ((paid <> 0) = (method IS NOT NULL)),
  CHECK (kind = 'payment' OR reason IS NOT NULL),
  CHECK ((kind = 'cancellation') = (cancels_id IS NOT NULL))
);
CREATE INDEX invoice_entries_invoice_id_idx ON invoice_entries (invoice_id);
CREATE INDEX invoice_entries_clinic_id_day_idx ON invoice_entries (clinic_id, day);

CREATE TRIGGER invoice_lines_are_final BEFORE UPDATE OR DELETE ON invoice_lines
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER invoice_entries_are_final BEFORE UPDATE OR DELETE ON invoice_entries
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- The last guard, whatever the code does: nobody pays more than they owe, or gets back more than they paid.
CREATE FUNCTION check_invoice_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoice invoices;
  paid_sum bigint;
  discount_sum bigint;
BEGIN
  SELECT * INTO invoice FROM invoices WHERE id = NEW.invoice_id FOR NO KEY UPDATE;
  SELECT sum(paid), sum(discount) INTO paid_sum, discount_sum
    FROM invoice_entries WHERE invoice_id = NEW.invoice_id;
  IF invoice.voided_at IS NOT NULL OR paid_sum < 0 OR discount_sum < 0
    OR paid_sum + discount_sum > invoice.total THEN
    RAISE EXCEPTION 'This does not fit the balance of the invoice'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoice_entries_fit_balance';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER invoice_entries_fit_balance AFTER INSERT ON invoice_entries
  FOR EACH ROW EXECUTE FUNCTION check_invoice_balance();

-- An invoice is voided once, without money on it. Nothing else in it changes, except that a merge of two files moves it.
CREATE FUNCTION refuse_change_of_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  voiding CONSTANT text[] := ARRAY['voided_at', 'voided_by', 'void_reason'];
BEGIN
  IF TG_OP = 'DELETE' OR to_jsonb(NEW) - voiding - 'patient_id' <> to_jsonb(OLD) - voiding - 'patient_id'
    OR (OLD.voided_at IS NOT NULL AND to_jsonb(NEW) - 'patient_id' <> to_jsonb(OLD) - 'patient_id') THEN
    RAISE EXCEPTION 'An invoice is never changed or deleted';
  END IF;
  IF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL
    AND (SELECT coalesce(sum(paid), 0) FROM invoice_entries WHERE invoice_id = NEW.id) <> 0 THEN
    RAISE EXCEPTION 'An invoice with money on it is not voided'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'invoices_voided_without_money';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_are_final BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_invoice();

-- At the commit, when all the lines are in. It also refuses a line added later.
CREATE FUNCTION check_invoice_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoice uuid := CASE WHEN TG_TABLE_NAME = 'invoices' THEN to_jsonb(NEW) ->> 'id' ELSE to_jsonb(NEW) ->> 'invoice_id' END;
BEGIN
  IF (SELECT total FROM invoices WHERE id = invoice)
    IS DISTINCT FROM (SELECT sum(price::bigint * quantity) FROM invoice_lines WHERE invoice_id = invoice) THEN
    RAISE EXCEPTION 'The total of an invoice is the sum of its lines';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER invoices_total_is_right AFTER INSERT ON invoices
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_invoice_total();
CREATE CONSTRAINT TRIGGER invoice_lines_total_is_right AFTER INSERT ON invoice_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_invoice_total();
