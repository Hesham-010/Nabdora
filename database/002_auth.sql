-- Run once on each database, after 001. Clinics, roles, users, website patient accounts and sign-in state.
SET client_encoding = 'UTF8';
BEGIN;

-- A branch is a clinic whose parent_id is its main clinic.
CREATE TABLE clinics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES clinics (id),
  name_ar text NOT NULL,
  name_en text,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id <> id)
);
CREATE INDEX clinics_parent_id_idx ON clinics (parent_id);

-- Roles belong to the main clinic and are shared by its branches.
CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES clinics (id),
  name text NOT NULL,
  is_owner boolean NOT NULL DEFAULT false, -- has every clinic permission, whatever the array holds
  permissions text[] NOT NULL DEFAULT '{}', -- keys from src/auth/permissions.ts
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, name)
);
CREATE UNIQUE INDEX roles_one_owner_per_clinic ON roles (clinic_id) WHERE is_owner;

-- People who use the dashboard. Only a super admin has no clinic and no role.
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid REFERENCES clinics (id),
  role_id uuid REFERENCES roles (id),
  is_super_admin boolean NOT NULL DEFAULT false,
  name_ar text NOT NULL,
  name_en text,
  phone text NOT NULL UNIQUE, -- E.164, such as +201001234567
  email text,
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT true,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_super_admin = (clinic_id IS NULL)),
  CHECK (is_super_admin = (role_id IS NULL))
);
CREATE INDEX users_clinic_id_idx ON users (clinic_id);
CREATE INDEX users_role_id_idx ON users (role_id);

-- People who sign in to the website. Not tied to a clinic: one account works on every clinic's website.
CREATE TABLE patient_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE, -- lowercase
  email_verified_at timestamptz,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per signed-in device. user_id is a users.id or a patient_accounts.id.
CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  last_active_at timestamptz NOT NULL,
  mfa text,
  metadata jsonb
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- Tokens are stored as SHA-256, never as they are.
CREATE TABLE refresh_tokens (
  id text PRIMARY KEY,
  family_id text NOT NULL,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  family_expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked boolean NOT NULL DEFAULT false,
  claims jsonb
);
CREATE INDEX refresh_tokens_family_id_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_expires_at_idx ON refresh_tokens (family_expires_at);

CREATE TABLE email_tokens (
  id text PRIMARY KEY,
  purpose text NOT NULL,
  user_id text NOT NULL,
  email text NOT NULL,
  fingerprint text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX email_tokens_user_id_purpose_idx ON email_tokens (user_id, purpose);
CREATE INDEX email_tokens_expires_at_idx ON email_tokens (expires_at);

COMMIT;
