-- Patients: their file, who follows them, medical history, files, consents and who opened what.

ALTER TABLE clinics
  ADD COLUMN last_patient_number integer NOT NULL DEFAULT 0, -- main clinics only
  -- The main clinic of any place, so that patients can only be in a place of their own clinic.
  ADD COLUMN main_id uuid NOT NULL GENERATED ALWAYS AS (coalesce(parent_id, id)) STORED,
  ADD UNIQUE (id, main_id);

-- clinic_id is the place the patient goes to now, the main clinic or a branch. A transfer changes it alone.
CREATE TABLE patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  main_clinic_id uuid NOT NULL REFERENCES clinics (id),
  first_clinic_id uuid NOT NULL,
  file_number integer NOT NULL, -- from clinics.last_patient_number
  old_file_number text, -- of the paper file
  name text NOT NULL,
  phone text, -- E.164. A mother gives hers for all her children, so it repeats
  second_phone text,
  gender text NOT NULL CHECK (gender IN ('male', 'female')),
  birth_date date NOT NULL,
  is_birth_date_estimated boolean NOT NULL DEFAULT false,
  address text,
  admin_notes text, -- never for the patient
  guardian_name text,
  guardian_relation text,
  guardian_phone text,
  archived_at timestamptz,
  merged_into_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  FOREIGN KEY (first_clinic_id, main_clinic_id) REFERENCES clinics (id, main_id),
  UNIQUE (main_clinic_id, file_number),
  UNIQUE (id, main_clinic_id),
  FOREIGN KEY (merged_into_id, main_clinic_id) REFERENCES patients (id, main_clinic_id),
  CHECK (phone IS NOT NULL OR guardian_phone IS NOT NULL),
  CHECK (merged_into_id IS NULL OR (archived_at IS NOT NULL AND merged_into_id <> id))
);
CREATE INDEX patients_clinic_id_created_at_idx ON patients (clinic_id, created_at);
CREATE INDEX patients_name_idx ON patients (main_clinic_id, search_normalize(name));
CREATE INDEX patients_phone_idx ON patients (main_clinic_id, phone);
CREATE INDEX patients_first_clinic_id_idx ON patients (first_clinic_id);
CREATE INDEX patients_merged_into_id_idx ON patients (merged_into_id);

-- In every table below, clinic_id is the main clinic, so a transfer does not touch it.

-- The doctors who follow a patient, now and before.
CREATE TABLE patient_doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz, -- from then on the doctor only reads the file
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id)
);
CREATE UNIQUE INDEX patient_doctors_current ON patient_doctors (patient_id, user_id) WHERE ended_at IS NULL;
CREATE INDEX patient_doctors_patient_id_idx ON patient_doctors (patient_id);
CREATE INDEX patient_doctors_user_id_idx ON patient_doctors (user_id, patient_id);

-- The website accounts that see a file: the patient's own, or a parent's. Booking on the website makes them.
CREATE TABLE patient_account_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES patient_accounts (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  CONSTRAINT patient_account_links_once UNIQUE (patient_id, account_id)
);
CREATE INDEX patient_account_links_account_id_idx ON patient_account_links (account_id);

-- One per patient, from the first time someone fills it.
CREATE TABLE patient_medical_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL UNIQUE,
  blood_type text CHECK (blood_type IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  smoking text CHECK (smoking IN ('never', 'former', 'current')),
  is_pregnant boolean,
  pregnancy_confirmed_on date,
  notes text,
  -- Asked, and the answer was "none". A section with no items that is not here was not asked yet.
  none_sections text[] NOT NULL DEFAULT '{}'
    CHECK (none_sections <@ ARRAY['allergy', 'chronic', 'medication', 'surgery', 'family']),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  CHECK ((is_pregnant IS NULL) = (pregnancy_confirmed_on IS NULL))
);

-- An item is never edited or deleted: it ends, or it is marked as a mistake.
CREATE TABLE patient_medical_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  section text NOT NULL CHECK (section IN ('allergy', 'chronic', 'medication', 'surgery', 'family')),
  name text NOT NULL,
  note text,
  year smallint,
  is_important boolean NOT NULL DEFAULT false, -- shown at the top of the file
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid REFERENCES users (id),
  voided_at timestamptz,
  voided_by uuid REFERENCES users (id),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  CHECK ((ended_at IS NULL) = (ended_by IS NULL)),
  CHECK ((voided_at IS NULL) = (voided_by IS NULL))
);
CREATE INDEX patient_medical_items_patient_id_idx ON patient_medical_items (patient_id);

-- The file itself is in the storage, encrypted.
CREATE TABLE patient_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('xray', 'lab', 'prescription', 'photo', 'other', 'consent')),
  title text NOT NULL,
  taken_on date,
  is_hidden boolean NOT NULL DEFAULT false, -- from the patient, on the website
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0), -- in the storage, with the preview
  storage_key text NOT NULL UNIQUE,
  preview_storage_key text UNIQUE, -- images only
  uploaded_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz, -- hidden, but kept in the storage
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  UNIQUE (id, clinic_id)
);
CREATE INDEX patient_files_patient_id_idx ON patient_files (patient_id, created_at);
CREATE INDEX patient_files_clinic_id_idx ON patient_files (clinic_id);

-- The text patients sign, one for the whole system, so it has no clinic_id. A change is a new version.
CREATE TABLE consent_texts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL UNIQUE,
  body_ar text NOT NULL,
  body_en text NOT NULL,
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE patient_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  consent_text_id uuid NOT NULL REFERENCES consent_texts (id),
  file_id uuid NOT NULL, -- the photo of the signed paper
  signed_by text NOT NULL CHECK (signed_by IN ('patient', 'guardian')),
  signer_name text NOT NULL,
  signed_on date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES users (id),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (file_id, clinic_id) REFERENCES patient_files (id, clinic_id),
  CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL))
);
CREATE INDEX patient_consents_patient_id_idx ON patient_consents (patient_id);
CREATE INDEX patient_consents_file_id_idx ON patient_consents (file_id);

-- Who opened or changed what. Names of fields only, never their values.
CREATE TABLE patient_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  user_id uuid REFERENCES users (id),
  account_id uuid REFERENCES patient_accounts (id), -- the patient, on the website
  action text NOT NULL, -- one of activityActions in src/patients/patient.entities.ts
  fields text[] NOT NULL DEFAULT '{}',
  target_id uuid, -- the doctor, item, file, consent, account or other patient it is about
  from_clinic_id uuid REFERENCES clinics (id),
  to_clinic_id uuid REFERENCES clinics (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  CHECK (num_nonnulls(user_id, account_id) = 1)
);
CREATE INDEX patient_activity_patient_id_idx ON patient_activity (patient_id, created_at);
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is never changed or deleted', TG_TABLE_NAME;
END $$;
CREATE TRIGGER patient_activity_is_final BEFORE UPDATE OR DELETE ON patient_activity
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER consent_texts_are_final BEFORE UPDATE OR DELETE ON consent_texts
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
