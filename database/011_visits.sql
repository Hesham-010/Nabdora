-- Visits: what happened once a patient came, and what the doctor wrote.

ALTER TABLE services ADD UNIQUE (id, clinic_id);

-- clinic_id is the place of the visit, the main clinic or a branch. It stays when the patient is transferred.
CREATE TABLE visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL REFERENCES clinics (id),
  patient_id uuid NOT NULL,
  clinic_specialization_id uuid NOT NULL,
  doctor_id uuid NOT NULL REFERENCES users (id),
  appointment_id uuid REFERENCES appointments (id), -- null for a patient who came without one
  booked_at timestamptz, -- the time of the appointment, for the order of the queue
  day date NOT NULL, -- of the doctor's work: after midnight it may be the day before
  type text NOT NULL CHECK (type IN ('exam', 'followUp')),
  follow_up_of_id uuid,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'inProgress', 'done', 'left', 'voided')),
  arrived_at timestamptz NOT NULL DEFAULT now(),
  arrived_by uuid NOT NULL REFERENCES users (id),
  started_at timestamptz,
  ended_at timestamptz,
  reason text, -- what the patient said when booking
  complaint text,
  systolic smallint CHECK (systolic BETWEEN 40 AND 300), -- blood pressure
  diastolic smallint CHECK (diastolic BETWEEN 20 AND 200),
  pulse smallint CHECK (pulse BETWEEN 20 AND 300),
  temperature real CHECK (temperature BETWEEN 30 AND 45),
  weight_kg real CHECK (weight_kg BETWEEN 0.3 AND 500),
  height_cm real CHECK (height_cm BETWEEN 20 AND 260),
  examination text,
  diagnosis text,
  is_diagnosis_hidden boolean NOT NULL DEFAULT false, -- from the patient, until the doctor tells them
  instructions text, -- for the patient
  internal_notes text, -- never for the patient
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, main_clinic_id),
  -- With the clinic's id in the keys, it can only point at rows of its own clinic.
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (patient_id, main_clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (clinic_specialization_id, main_clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  FOREIGN KEY (follow_up_of_id, main_clinic_id) REFERENCES visits (id, main_clinic_id),
  CHECK ((appointment_id IS NULL) = (booked_at IS NULL)),
  CHECK (follow_up_of_id IS NULL OR (type = 'followUp' AND follow_up_of_id <> id)),
  CHECK ((systolic IS NULL) = (diastolic IS NULL)),
  CHECK ((status IN ('inProgress', 'done')) = (started_at IS NOT NULL)),
  CHECK ((status IN ('done', 'left', 'voided')) = (ended_at IS NOT NULL))
);
-- "Arrived" pressed by mistake voids the visit, and the patient may arrive again.
CREATE UNIQUE INDEX visits_appointment_id_key ON visits (appointment_id) WHERE status <> 'voided';
CREATE UNIQUE INDEX visits_open_once ON visits (patient_id, doctor_id) WHERE status IN ('waiting', 'inProgress');
CREATE INDEX visits_queue_idx ON visits (clinic_id, day);
CREATE INDEX visits_main_clinic_id_idx ON visits (main_clinic_id);
CREATE INDEX visits_doctor_id_day_idx ON visits (doctor_id, day);
CREATE INDEX visits_patient_id_idx ON visits (patient_id, arrived_at);
CREATE INDEX visits_clinic_specialization_id_idx ON visits (clinic_specialization_id);
CREATE INDEX visits_follow_up_of_id_idx ON visits (follow_up_of_id);

-- In the tables below, clinic_id is the main clinic.

CREATE TABLE visit_medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  position smallint NOT NULL,
  name text NOT NULL,
  dosage text,
  duration text,
  note text,
  FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id),
  UNIQUE (visit_id, position)
);

-- The names and the price are copies, so a later change of the service does not touch an old visit.
CREATE TABLE visit_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  position smallint NOT NULL,
  service_id uuid NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  price integer CHECK (price >= 0), -- of one, in piasters. Null until the invoice sets it
  FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id),
  FOREIGN KEY (service_id, clinic_id) REFERENCES services (id, clinic_id),
  UNIQUE (visit_id, position),
  UNIQUE (visit_id, service_id)
);
CREATE INDEX visit_services_service_id_idx ON visit_services (service_id);

-- What the doctor adds after the visit is closed.
CREATE TABLE visit_addenda (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  body text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id)
);
CREATE INDEX visit_addenda_visit_id_idx ON visit_addenda (visit_id);

-- A closed visit is a medical record: nothing the doctor wrote changes, whoever asks.
-- A merge of two files moves it, and the doctor shows the diagnosis to the patient later.
CREATE FUNCTION refuse_change_of_closed_visit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  movable CONSTANT text[] := ARRAY['patient_id', 'is_diagnosis_hidden', 'updated_at'];
BEGIN
  IF TG_OP = 'DELETE' OR (
    OLD.status IN ('done', 'left', 'voided') AND to_jsonb(NEW) - movable <> to_jsonb(OLD) - movable
  ) THEN
    RAISE EXCEPTION 'A closed visit is never changed, and no visit is deleted';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER visits_are_final BEFORE UPDATE OR DELETE ON visits
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_closed_visit();

CREATE FUNCTION refuse_change_outside_visit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND NOT EXISTS (SELECT 1 FROM visits WHERE id = OLD.visit_id AND status = 'inProgress'))
    OR (TG_OP <> 'DELETE' AND NOT EXISTS (SELECT 1 FROM visits WHERE id = NEW.visit_id AND status = 'inProgress')) THEN
    RAISE EXCEPTION '% changes only while the doctor is with the patient', TG_TABLE_NAME;
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER visit_medications_are_final BEFORE INSERT OR UPDATE OR DELETE ON visit_medications
  FOR EACH ROW EXECUTE FUNCTION refuse_change_outside_visit();
CREATE TRIGGER visit_services_are_final BEFORE INSERT OR UPDATE OR DELETE ON visit_services
  FOR EACH ROW EXECUTE FUNCTION refuse_change_outside_visit();
CREATE TRIGGER visit_addenda_are_final BEFORE UPDATE OR DELETE ON visit_addenda
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- The x-ray uploaded during a visit.
ALTER TABLE patient_files
  ADD COLUMN visit_id uuid,
  ADD FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id);
CREATE INDEX patient_files_visit_id_idx ON patient_files (visit_id);

-- The visit whose doctor chose this follow-up.
ALTER TABLE appointments
  ADD COLUMN follow_up_of_visit_id uuid CHECK (follow_up_of_visit_id IS NULL OR type = 'followUp'),
  ADD FOREIGN KEY (follow_up_of_visit_id, main_clinic_id) REFERENCES visits (id, main_clinic_id);
CREATE INDEX appointments_follow_up_of_visit_id_idx ON appointments (follow_up_of_visit_id);
