-- What each clinic offers in its specializations, with the prices.

-- clinic_id is always a main clinic: its branches have the same services and prices.
CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  clinic_specialization_id uuid NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  description_ar text,
  description_en text,
  price_type text NOT NULL CHECK (price_type IN ('fixed', 'from', 'after_exam')),
  price integer CHECK (price >= 0), -- in piasters; 0 is free
  show_price boolean NOT NULL DEFAULT false, -- on the website
  duration_minutes smallint CHECK (duration_minutes > 0),
  is_visible boolean NOT NULL DEFAULT true, -- on the website
  image_file_id uuid,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((price IS NULL) = (price_type = 'after_exam')),
  -- With the clinic's id in the keys, a service can only point at its own clinic's rows.
  FOREIGN KEY (clinic_specialization_id, clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  FOREIGN KEY (image_file_id, clinic_id) REFERENCES files (id, clinic_id)
);
CREATE UNIQUE INDEX services_name_ar_key ON services (clinic_specialization_id, search_normalize(name_ar));
CREATE INDEX services_clinic_id_idx ON services (clinic_id);
CREATE INDEX services_image_file_id_idx ON services (image_file_id);
