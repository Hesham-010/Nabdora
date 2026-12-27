-- Details, photos and website page of a clinic, and clinics that register themselves.

ALTER TABLE clinics
  ADD COLUMN slug text CONSTRAINT clinics_slug_key UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- its name in the website's links; without one it has no page
  ADD COLUMN about_ar text,
  ADD COLUMN about_en text,
  -- For the public, so a landline or a short number too.
  ADD COLUMN phone text,
  ADD COLUMN whatsapp text,
  ADD COLUMN email text,
  ADD COLUMN address_ar text,
  ADD COLUMN address_en text,
  ADD COLUMN map_url text,
  ADD COLUMN facebook_url text,
  ADD COLUMN instagram_url text,
  ADD COLUMN tiktok_url text,
  ADD COLUMN is_published boolean NOT NULL DEFAULT true, -- the clinic's own switch
  ADD COLUMN approved_at timestamptz, -- by the super admin; the website does not show a main clinic before it
  ADD COLUMN confirmed_at timestamptz DEFAULT now(), -- null until the owner who registered it confirms the email
  ADD COLUMN self_registered boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT clinics_arabic_first CHECK (
    (about_en IS NULL OR about_ar IS NOT NULL) AND (address_en IS NULL OR address_ar IS NOT NULL)
  ),
  ADD CONSTRAINT clinics_main_only CHECK (
    parent_id IS NULL OR num_nonnulls(slug, about_ar, facebook_url, instagram_url, tiktok_url) = 0
  ),
  -- Together they stop a branch of a branch.
  ADD COLUMN is_main boolean NOT NULL GENERATED ALWAYS AS (parent_id IS NULL) STORED,
  ADD COLUMN parent_is_main boolean GENERATED ALWAYS AS (CASE WHEN parent_id IS NOT NULL THEN true END) STORED,
  ADD UNIQUE (id, is_main),
  ADD CONSTRAINT clinics_parent_is_main FOREIGN KEY (parent_id, parent_is_main) REFERENCES clinics (id, is_main);

-- The super admin made every clinic there is.
UPDATE clinics SET approved_at = created_at WHERE parent_id IS NULL;

CREATE UNIQUE INDEX clinics_branch_name_key ON clinics (parent_id, search_normalize(name_ar)) WHERE parent_id IS NOT NULL;
CREATE INDEX clinics_unconfirmed_idx ON clinics (created_at) WHERE confirmed_at IS NULL;

-- clinic_id is the place: the main clinic or a branch.
CREATE TABLE clinic_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  file_id uuid NOT NULL UNIQUE,
  position integer NOT NULL, -- the first is the cover
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (file_id, clinic_id) REFERENCES files (id, clinic_id)
);
CREATE INDEX clinic_images_clinic_id_idx ON clinic_images (clinic_id, position);

ALTER TABLE users ADD COLUMN email_verified_at timestamptz;
-- A forgotten password is reset by email, so a confirmed one belongs to one account.
CREATE UNIQUE INDEX users_verified_email_key ON users (email) WHERE email_verified_at IS NOT NULL;
