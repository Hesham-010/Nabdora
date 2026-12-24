-- Run once on each database, after 003. The language each patient gets messages in.
BEGIN;
ALTER TABLE patient_accounts
  ADD COLUMN lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en'));
COMMIT;
