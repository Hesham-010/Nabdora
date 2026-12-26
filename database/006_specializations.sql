-- Specializations, which of them each clinic has, their doctors and weekly times, and closures.

CREATE EXTENSION IF NOT EXISTS btree_gist; -- for the uuid in doctor_times_no_overlap

-- One list for the whole system, so it has no clinic_id.
CREATE TABLE specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar text NOT NULL,
  name_en text,
  description_ar text,
  description_en text,
  slug text NOT NULL CONSTRAINT specializations_slug_key UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  icon_file_id uuid REFERENCES files (id),
  image_file_id uuid REFERENCES files (id),
  color text CHECK (color ~* '^#[0-9a-f]{6}$'),
  module_key text, -- a key of specialtyModules in src/specializations/specialization.entities.ts
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- "أسنان" and "اسنان" are one name.
CREATE UNIQUE INDEX specializations_name_ar_key ON specializations (search_normalize(name_ar));
CREATE UNIQUE INDEX specializations_name_en_key ON specializations (search_normalize(name_en));
CREATE INDEX specializations_icon_file_id_idx ON specializations (icon_file_id);
CREATE INDEX specializations_image_file_id_idx ON specializations (image_file_id);

-- clinic_id is always a main clinic: its branches share its specializations.
CREATE TABLE clinic_specializations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  specialization_id uuid NOT NULL REFERENCES specializations (id),
  description_ar text, -- null shows the text of the specialization
  description_en text,
  is_visible boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clinic_specializations_once UNIQUE (clinic_id, specialization_id),
  UNIQUE (id, clinic_id)
);
CREATE INDEX clinic_specializations_specialization_id_idx ON clinic_specializations (specialization_id);

CREATE TABLE clinic_specialization_doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  clinic_specialization_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_specialization_id, clinic_id) REFERENCES clinic_specializations (id, clinic_id),
  CONSTRAINT clinic_specialization_doctors_once UNIQUE (clinic_specialization_id, user_id),
  UNIQUE (id, user_id)
);
CREATE INDEX clinic_specialization_doctors_clinic_id_idx ON clinic_specialization_doctors (clinic_id);
CREATE INDEX clinic_specialization_doctors_user_id_idx ON clinic_specialization_doctors (user_id);

-- The minutes of the week a time covers, from Sunday 00:00. Past midnight on Saturday goes on to Sunday.
CREATE FUNCTION week_minutes(weekday smallint, starts_at time, ends_at time) RETURNS int4multirange
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT int4multirange(
    int4range(first, least(last, 10080)),
    int4range(0, greatest(last - 10080, 0))
  )
  FROM (
    SELECT first, first + ((extract(epoch FROM ends_at - starts_at) / 60)::int + 1440) % 1440 AS last
    FROM (SELECT weekday * 1440 + (extract(epoch FROM starts_at) / 60)::int AS first) a
  ) b
$$;

-- clinic_id is the place: the main clinic or a branch.
CREATE TABLE clinic_specialization_times (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  clinic_specialization_doctor_id uuid NOT NULL,
  user_id uuid NOT NULL,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 is Sunday
  starts_at time NOT NULL,
  ends_at time NOT NULL, -- earlier than starts_at means the next day
  slot_minutes smallint NOT NULL CHECK (slot_minutes BETWEEN 5 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_at <> ends_at),
  FOREIGN KEY (clinic_specialization_doctor_id, user_id)
    REFERENCES clinic_specialization_doctors (id, user_id) ON DELETE CASCADE,
  -- In any specialization and any branch: a doctor is in one place at a time.
  CONSTRAINT doctor_times_no_overlap
    EXCLUDE USING gist (user_id WITH =, week_minutes(weekday, starts_at, ends_at) WITH &&)
);
CREATE INDEX clinic_specialization_times_clinic_id_idx ON clinic_specialization_times (clinic_id);
CREATE INDEX clinic_specialization_times_doctor_id_idx ON clinic_specialization_times (clinic_specialization_doctor_id);

-- Days off. clinic_id is the place; without a user_id the whole place is closed.
CREATE TABLE clinic_closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  user_id uuid REFERENCES users (id),
  from_date date NOT NULL,
  to_date date NOT NULL,
  reason text, -- for the staff only
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (to_date >= from_date)
);
CREATE INDEX clinic_closures_clinic_id_from_date_idx ON clinic_closures (clinic_id, from_date);
CREATE INDEX clinic_closures_user_id_idx ON clinic_closures (user_id);
