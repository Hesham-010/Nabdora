-- The language each patient gets messages in.
ALTER TABLE patient_accounts
  ADD COLUMN lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en'));
