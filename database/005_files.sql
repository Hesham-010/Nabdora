-- Run once on each database, after 004. Uploaded files, and the logo of a clinic.
SET client_encoding = 'UTF8';
BEGIN;

-- The file itself is in the storage; this is only its record.
CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid REFERENCES clinics (id), -- null only for images of the whole system
  purpose text NOT NULL, -- a key of imageRules in src/files/images.ts
  storage_key text NOT NULL UNIQUE,
  small_storage_key text UNIQUE, -- the copy for lists, for large images only
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0), -- of every copy together
  width integer NOT NULL,
  height integer NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, clinic_id),
  CHECK ((clinic_id IS NULL) = (purpose IN ('specializationIcon', 'specializationImage')))
);

-- With the clinic's id in the key, a clinic can only point at its own file.
ALTER TABLE clinics
  ADD COLUMN logo_file_id uuid,
  ADD FOREIGN KEY (logo_file_id, id) REFERENCES files (id, clinic_id),
  ADD CHECK (logo_file_id IS NULL OR parent_id IS NULL); -- branches use the logo of their main clinic
CREATE INDEX clinics_logo_file_id_idx ON clinics (logo_file_id);

COMMIT;
