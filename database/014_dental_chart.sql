-- The dental chart: what is true of each tooth, and what was before. In every table here clinic_id is the main clinic.

-- What a service does to the tooth when it is done from a treatment plan.
CREATE TABLE dental_service_effects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  service_id uuid NOT NULL UNIQUE,
  effect text NOT NULL, -- one of effectKinds in src/dental/chart.ts
  FOREIGN KEY (service_id, clinic_id) REFERENCES services (id, clinic_id) ON DELETE CASCADE
);

-- The teeth of a step, in any plan of a dental specialization. Accepting a step makes them final too.
ALTER TABLE treatment_plan_steps
  ADD COLUMN teeth smallint[] NOT NULL DEFAULT '{}', -- FDI numbers, such as 16
  ADD COLUMN surfaces text[] NOT NULL DEFAULT '{}';

-- An open row is true now. One that is not true any more is closed by a later visit, and stays.
CREATE TABLE dental_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  visit_id uuid NOT NULL,
  position smallint NOT NULL, -- in the visit
  kind text NOT NULL, -- one of recordKinds in src/dental/chart.ts. No CHECK, so the list changes without a new SQL file
  teeth smallint[] NOT NULL CHECK (cardinality(teeth) > 0), -- more than one for a bridge only
  pontics smallint[] NOT NULL DEFAULT '{}' CHECK (pontics <@ teeth), -- the false teeth of a bridge
  surfaces text[] NOT NULL DEFAULT '{}',
  grade smallint CHECK (grade BETWEEN 1 AND 3), -- of a loose tooth
  is_here boolean, -- done in this clinic, or before it. Null for what nobody does
  note text,
  step_id uuid, -- of the treatment plan that wrote this row
  closed_visit_id uuid,
  close_reason text CHECK (close_reason IN ('replaced', 'resolved', 'mistake')), -- replaced is by the server
  close_note text,
  UNIQUE (visit_id, position),
  FOREIGN KEY (patient_id, clinic_id) REFERENCES patients (id, main_clinic_id),
  FOREIGN KEY (visit_id, clinic_id) REFERENCES visits (id, main_clinic_id),
  FOREIGN KEY (closed_visit_id, clinic_id) REFERENCES visits (id, main_clinic_id),
  FOREIGN KEY (step_id, clinic_id) REFERENCES treatment_plan_steps (id, clinic_id),
  CHECK ((closed_visit_id IS NULL) = (close_reason IS NULL)),
  CHECK (closed_visit_id IS NOT NULL OR close_note IS NULL)
);
CREATE INDEX dental_records_patient_id_idx ON dental_records (patient_id);
CREATE INDEX dental_records_closed_visit_id_idx ON dental_records (closed_visit_id);
CREATE INDEX dental_records_step_id_idx ON dental_records (step_id);

CREATE TRIGGER dental_records_are_final BEFORE INSERT OR DELETE ON dental_records
  FOR EACH ROW EXECUTE FUNCTION refuse_change_outside_visit();

-- A row is only closed, by an open visit, which may take that back. A merge of two files moves it.
CREATE FUNCTION refuse_change_of_dental_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  closing CONSTANT text[] := ARRAY['closed_visit_id', 'close_reason', 'close_note'];
  before CONSTANT jsonb := to_jsonb(OLD) - 'patient_id';
  after CONSTANT jsonb := to_jsonb(NEW) - 'patient_id';
BEGIN
  IF before - closing <> after - closing OR (before <> after AND EXISTS (
    SELECT 1 FROM visits WHERE id IN (OLD.closed_visit_id, NEW.closed_visit_id) AND status <> 'inProgress'
  )) THEN
    RAISE EXCEPTION 'A record of a tooth is never changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dental_records_are_only_closed BEFORE UPDATE ON dental_records
  FOR EACH ROW EXECUTE FUNCTION refuse_change_of_dental_record();
