-- Treatment plans: medicines at home, and steps in the clinic. Either is enough alone.

-- clinic_id is the patient's place when the plan was made. It stays when the patient is transferred.
CREATE TABLE treatment_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL REFERENCES clinics (id),
  patient_id uuid NOT NULL,
  clinic_specialization_id uuid NOT NULL,
  doctor_id uuid NOT NULL REFERENCES users (id), -- the only one who writes in it
  title text NOT NULL,
  goal text,
  instructions text, -- for the patient
  internal_notes text, -- never for the patient
  version integer NOT NULL DEFAULT 1, -- so that a patient accepts what they saw
  presented_at timestamptz, -- null is a draft, which the patient does not see
  rejected_at timestamptz,
  stopped_at timestamptz,
  finished_at timestamptz, -- by the doctor. A plan with nothing left finishes by itself
  closed_by uuid REFERENCES users (id),
  close_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, main_clinic_id),
  -- With the clinic's id in the keys, it can only point at rows of its own clinic.
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (patient_id, main_clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (clinic_specialization_id, main_clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  CHECK (num_nonnulls(rejected_at, stopped_at, finished_at) <= 1),
  CHECK ((num_nonnulls(rejected_at, stopped_at, finished_at) = 1) = (closed_by IS NOT NULL)),
  CHECK (stopped_at IS NULL OR close_reason IS NOT NULL)
);
CREATE INDEX treatment_plans_main_clinic_id_idx ON treatment_plans (main_clinic_id, created_at);
CREATE INDEX treatment_plans_clinic_id_idx ON treatment_plans (clinic_id);
CREATE INDEX treatment_plans_patient_id_idx ON treatment_plans (patient_id);
CREATE INDEX treatment_plans_doctor_id_idx ON treatment_plans (doctor_id);
CREATE INDEX treatment_plans_clinic_specialization_id_idx ON treatment_plans (clinic_specialization_id);

-- In the tables below, clinic_id is the main clinic.

CREATE TABLE treatment_plan_medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  name text NOT NULL,
  dosage text,
  times time[] NOT NULL DEFAULT '{}', -- on Egypt's clock
  weekdays smallint[], -- 0 is Sunday. Null is every day
  as_needed boolean NOT NULL DEFAULT false,
  food text CHECK (food IN ('before', 'with', 'after')),
  route text CHECK (route IN ('oral', 'topical', 'drops', 'injection', 'inhaler', 'suppository')),
  instructions text, -- how to take it, in the doctor's words
  starts_on date NOT NULL,
  ends_on date, -- the last day. Null goes on until the doctor stops it
  next_dose_at timestamptz, -- of the next reminder
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  stopped_at timestamptz,
  stopped_by uuid REFERENCES users (id),
  stop_reason text,
  FOREIGN KEY (plan_id, clinic_id) REFERENCES treatment_plans (id, main_clinic_id),
  CHECK (ends_on >= starts_on),
  CHECK (weekdays <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[] AND cardinality(weekdays) > 0),
  CHECK (NOT as_needed OR cardinality(times) = 0),
  CHECK (num_nonnulls(stopped_at, stopped_by, stop_reason) IN (0, 3))
);
CREATE INDEX treatment_plan_medications_plan_id_idx ON treatment_plan_medications (plan_id);
CREATE INDEX treatment_plan_medications_next_dose_at_idx ON treatment_plan_medications (next_dose_at) WHERE stopped_at IS NULL;

-- The names and the price are copies, so the patient pays what they accepted.
CREATE TABLE treatment_plan_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  position smallint NOT NULL,
  phase smallint CHECK (phase BETWEEN 1 AND 20),
  service_id uuid NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  price integer CHECK (price >= 0), -- of one, in piasters. Null until the invoice sets it
  gap_days smallint CHECK (gap_days BETWEEN 1 AND 730), -- to wait before each
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  accepted_by uuid REFERENCES users (id), -- whoever recorded it
  cancelled_at timestamptz, -- what was not done yet
  cancelled_by uuid REFERENCES users (id),
  cancel_reason text,
  UNIQUE (id, clinic_id),
  FOREIGN KEY (plan_id, clinic_id) REFERENCES treatment_plans (id, main_clinic_id),
  FOREIGN KEY (service_id, clinic_id) REFERENCES services (id, clinic_id),
  CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
  CHECK (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) IN (0, 3)),
  CHECK (cancelled_at IS NULL OR accepted_at IS NOT NULL) -- before that it is deleted
);
CREATE INDEX treatment_plan_steps_plan_id_idx ON treatment_plan_steps (plan_id);
CREATE INDEX treatment_plan_steps_service_id_idx ON treatment_plan_steps (service_id);

-- What a visit did of a step. 0 is work that did not finish one, such as an adjustment of braces.
CREATE TABLE treatment_plan_work (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  step_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  quantity smallint NOT NULL CHECK (quantity BETWEEN 0 AND 100),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (step_id, clinic_id) REFERENCES treatment_plan_steps (id, clinic_id),
  FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id),
  UNIQUE (step_id, visit_id),
  CHECK (quantity > 0 OR note IS NOT NULL)
);
CREATE INDEX treatment_plan_work_visit_id_idx ON treatment_plan_work (visit_id);

-- The website accounts that asked to be reminded of the medicines.
CREATE TABLE treatment_plan_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES patient_accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (plan_id, clinic_id) REFERENCES treatment_plans (id, main_clinic_id),
  UNIQUE (plan_id, account_id)
);
CREATE INDEX treatment_plan_reminders_account_id_idx ON treatment_plan_reminders (account_id);

-- One service twice in a visit or an invoice, when it is of two steps with two prices.
ALTER TABLE visit_services
  ADD COLUMN step_id uuid,
  ADD FOREIGN KEY (step_id, clinic_id) REFERENCES treatment_plan_steps (id, clinic_id),
  DROP CONSTRAINT visit_services_visit_id_service_id_key,
  ADD UNIQUE NULLS NOT DISTINCT (visit_id, service_id, step_id);
CREATE INDEX visit_services_step_id_idx ON visit_services (step_id);
ALTER TABLE invoice_lines
  ADD COLUMN step_id uuid,
  ADD FOREIGN KEY (step_id, clinic_id) REFERENCES treatment_plan_steps (id, clinic_id),
  DROP CONSTRAINT invoice_lines_invoice_id_service_id_key,
  ADD UNIQUE NULLS NOT DISTINCT (invoice_id, service_id, step_id);
CREATE INDEX invoice_lines_step_id_idx ON invoice_lines (step_id);

-- The one place that says where a plan stands.
CREATE FUNCTION treatment_plan_status(plan treatment_plans) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN plan.rejected_at IS NOT NULL THEN 'rejected'
    WHEN plan.stopped_at IS NOT NULL THEN 'stopped'
    WHEN plan.finished_at IS NOT NULL THEN 'finished'
    WHEN plan.presented_at IS NULL THEN 'draft'
    WHEN EXISTS (
      SELECT 1 FROM treatment_plan_medications m WHERE m.plan_id = plan.id AND m.stopped_at IS NULL
        AND (m.ends_on IS NULL OR m.ends_on >= (now() AT TIME ZONE 'Africa/Cairo')::date)
    ) OR EXISTS (
      SELECT 1 FROM treatment_plan_steps s WHERE s.plan_id = plan.id AND s.accepted_at IS NOT NULL
        AND s.cancelled_at IS NULL AND s.quantity > (
          SELECT coalesce(sum(w.quantity), 0) FROM treatment_plan_work w
            JOIN visits v ON v.id = w.visit_id AND v.status = 'done'
          WHERE w.step_id = s.id)
    ) THEN 'active'
    WHEN EXISTS (SELECT 1 FROM treatment_plan_steps s WHERE s.plan_id = plan.id AND s.accepted_at IS NULL) THEN 'offered'
    WHEN EXISTS (SELECT 1 FROM treatment_plan_medications m WHERE m.plan_id = plan.id)
      OR EXISTS (SELECT 1 FROM treatment_plan_steps s WHERE s.plan_id = plan.id) THEN 'finished'
    ELSE 'active' -- instructions only: the doctor finishes it
  END
$$;

-- What the patient accepted never changes. Only what was not done yet is cancelled, once.
CREATE FUNCTION refuse_change_of_accepted_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cancelling CONSTANT text[] := ARRAY['cancelled_at', 'cancelled_by', 'cancel_reason'];
BEGIN
  IF OLD.accepted_at IS NOT NULL AND (TG_OP = 'DELETE' OR OLD.cancelled_at IS NOT NULL
    OR to_jsonb(NEW) - cancelling <> to_jsonb(OLD) - cancelling) THEN
    RAISE EXCEPTION 'A step the patient accepted is never changed';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER treatment_plan_steps_are_final BEFORE UPDATE OR DELETE ON treatment_plan_steps
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_accepted_step();

-- What the patient was told to take stays in the history. It is stopped, once.
CREATE FUNCTION refuse_change_of_presented_medication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  stopping CONSTANT text[] := ARRAY['stopped_at', 'stopped_by', 'stop_reason', 'next_dose_at'];
BEGIN
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) - 'next_dose_at' = to_jsonb(OLD) - 'next_dose_at' THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM treatment_plans WHERE id = OLD.plan_id AND presented_at IS NOT NULL)
    AND (TG_OP = 'DELETE' OR OLD.stopped_at IS NOT NULL
      OR to_jsonb(NEW) - stopping <> to_jsonb(OLD) - stopping) THEN
    RAISE EXCEPTION 'A medicine the patient was told to take is never changed';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER treatment_plan_medications_are_final BEFORE UPDATE OR DELETE ON treatment_plan_medications
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_presented_medication();

CREATE TRIGGER treatment_plan_work_is_final BEFORE INSERT OR UPDATE OR DELETE ON treatment_plan_work
  FOR EACH ROW EXECUTE FUNCTION refuse_change_outside_visit();

-- The last guard, whatever the code does: never more than the patient accepted.
CREATE FUNCTION check_treatment_plan_work() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  step treatment_plan_steps;
BEGIN
  SELECT * INTO step FROM treatment_plan_steps WHERE id = NEW.step_id FOR NO KEY UPDATE;
  IF step.accepted_at IS NULL
    OR (SELECT sum(quantity) FROM treatment_plan_work WHERE step_id = NEW.step_id) > step.quantity THEN
    RAISE EXCEPTION 'More work than the patient accepted'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'treatment_plan_work_fits_step';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER treatment_plan_work_fits_step AFTER INSERT OR UPDATE ON treatment_plan_work
  FOR EACH ROW EXECUTE FUNCTION check_treatment_plan_work();
