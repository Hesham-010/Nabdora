-- Run once on each database, after 002. Notification switches, delivery log and push devices.
SET client_encoding = 'UTF8';
BEGIN;

-- Only what the super admin changed; the defaults are in src/notifications/notification-types.ts.
-- For the whole system, so it has no clinic_id.
CREATE TABLE notification_settings (
  type text NOT NULL, -- a notification type, or * for the whole channel
  channel text NOT NULL,
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (type, channel)
);

-- One row per message and address. Never holds the address or the text.
CREATE TABLE notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid REFERENCES clinics (id), -- null for a message of an account, such as a password reset
  account_id text, -- users.id or patient_accounts.id, null for someone without an account
  type text NOT NULL,
  channel text NOT NULL,
  -- An SMS that stays 'sending' may or may not have gone out: it is never sent again.
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'retrying', 'sent', 'failed', 'expired', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  error_code text, -- of the last failure
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX notification_deliveries_created_at_idx ON notification_deliveries (created_at DESC, id);
CREATE INDEX notification_deliveries_clinic_id_idx ON notification_deliveries (clinic_id, created_at DESC);

-- The phone or browser of a signed-in device. Signing out deletes the session, and this row with it.
CREATE TABLE push_devices (
  session_id text PRIMARY KEY REFERENCES sessions (id) ON DELETE CASCADE,
  account_id text NOT NULL,
  token text NOT NULL UNIQUE
);
CREATE INDEX push_devices_account_id_idx ON push_devices (account_id);

COMMIT;
