-- Appointments, and how each clinic takes bookings on the website.

-- For the foreign key of appointments: a booked service is of the booked specialization.
ALTER TABLE services ADD UNIQUE (id, clinic_specialization_id);

-- The coming appointments this period rests on: at 0 the row goes, and the file closes to the doctor.
-- Null is a doctor who follows the patient whatever happens to the bookings.
ALTER TABLE patient_doctors ADD COLUMN open_bookings integer CHECK (open_bookings > 0);

-- One row per main clinic, from its first change. The defaults are in src/appointments/appointment.entities.ts.
CREATE TABLE clinic_booking_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL UNIQUE REFERENCES clinics (id),
  is_online boolean NOT NULL,
  min_notice_hours smallint NOT NULL CHECK (min_notice_hours BETWEEN 0 AND 168),
  max_days_ahead smallint NOT NULL CHECK (max_days_ahead BETWEEN 1 AND 180),
  change_until_hours smallint NOT NULL CHECK (change_until_hours BETWEEN 0 AND 168),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- clinic_id is the place of the appointment, the main clinic or a branch. It stays when the patient is transferred.
CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL REFERENCES clinics (id),
  patient_id uuid NOT NULL,
  patient_clinic_id uuid NOT NULL REFERENCES clinics (id), -- where the patient's file was when it was booked
  clinic_specialization_id uuid NOT NULL,
  doctor_id uuid NOT NULL REFERENCES users (id),
  service_id uuid,
  type text NOT NULL CHECK (type IN ('exam', 'followUp')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  work_day date NOT NULL, -- of the doctor's shift: 00:30 may belong to the day before
  is_outside_hours boolean NOT NULL DEFAULT false, -- the staff confirmed it
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'arrived', 'cancelled', 'noShow')),
  reason text, -- why the patient comes: medical
  booked_by uuid REFERENCES users (id),
  booked_by_account_id uuid REFERENCES patient_accounts (id), -- the patient, on the website
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES users (id),
  cancelled_by_account_id uuid REFERENCES patient_accounts (id),
  is_patient_cancel boolean, -- the patient asked for it, whoever recorded it
  cancel_reason text, -- for the staff only
  reminded_at timestamptz, -- also set when no reminder is needed
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (num_nonnulls(booked_by, booked_by_account_id) = 1),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
  CHECK ((status = 'cancelled') = (is_patient_cancel IS NOT NULL)),
  CHECK (num_nonnulls(cancelled_by, cancelled_by_account_id) = (status = 'cancelled')::int),
  -- With the clinic's id in the keys, it can only point at rows of its own clinic.
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (patient_id, main_clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (clinic_specialization_id, main_clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  FOREIGN KEY (service_id, clinic_specialization_id) REFERENCES services (id, clinic_specialization_id),
  -- In any branch and any specialization.
  CONSTRAINT appointments_doctor_no_overlap
    EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('booked', 'arrived')),
  CONSTRAINT appointments_patient_no_overlap
    EXCLUDE USING gist (patient_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
    WHERE (status IN ('booked', 'arrived'))
);
CREATE INDEX appointments_clinic_id_starts_at_idx ON appointments (clinic_id, starts_at);
CREATE INDEX appointments_main_clinic_id_idx ON appointments (main_clinic_id);
CREATE INDEX appointments_doctor_id_starts_at_idx ON appointments (doctor_id, starts_at);
CREATE INDEX appointments_patient_id_idx ON appointments (patient_id, starts_at);
CREATE INDEX appointments_clinic_specialization_id_idx ON appointments (clinic_specialization_id);
CREATE INDEX appointments_service_id_idx ON appointments (service_id);
CREATE INDEX appointments_booked_by_account_id_idx ON appointments (booked_by_account_id);
CREATE INDEX appointments_to_remind_idx ON appointments (starts_at) WHERE status = 'booked' AND reminded_at IS NULL;
