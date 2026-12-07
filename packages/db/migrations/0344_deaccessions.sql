-- Deaccessioning (T-146a, D-339; core: deaccessions.ts). Built as 0333; numbered 0344 at the merge (main reached 0339 and 0340 to 0343 are reserved).
--
-- STAFF ONLY: reasons, recipients, proceeds and notes. The public reader
-- (D-080) has no privilege on any table here, and nothing public reads them.
--
-- deaccessions: one row per deaccession, the core Deaccession as
-- `definition`, checked by core before every save. `number_key` is core's
-- fold of the number, unique per organization. `version` goes up by one on
-- every update; who made and last changed it, and when, are stamped here.
-- Never deleted: one that didn't go ahead is rejected or cancelled.
--
-- deaccession_records: the records named, kept by a trigger from the
-- definition (the writer has no privilege on it), with foreign keys to
-- records (a record named can't be deleted). `active` is true while the
-- deaccession is proposed, approved or completed: a record is in at most
-- one active deaccession, so a deaccessioned record can't be deaccessioned
-- again, nor proposed twice at once.
--
-- deaccession_versions: every definition saved, with who and when (insert
-- only), the audit trail Spectrum asks to keep.
--
-- The database checks the steps again for every writer (the service checks
-- them first, with core's deaccessionChange): a new one is proposed by its
-- maker; the status moves only proposed → approved, rejected or cancelled,
-- and approved → completed or cancelled; a rejected, cancelled or completed
-- one never changes; what was proposed is fixed from the first step on;
-- an approval is recorded by the user saving it, never by the one who
-- proposed it; completion needs the disposal and the donor told, and is
-- refused while any of its records is published (the records locked, so a
-- publish in flight is seen). The writer supplies `updated_by` (as every
-- table's author column), so these checks hold against a mistaken or
-- partly compromised server, not one that lies about who is saving. And a record of a
-- completed deaccession is never published again (records' trigger).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.deaccessions (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  number_key text NOT NULL CHECK (length(number_key) BETWEEN 1 AND 1000),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT deaccessions_number_unique UNIQUE (organization_id, number_key),
  CONSTRAINT deaccessions_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT deaccessions_status_known CHECK (
    definition ->> 'status' IN ('proposed', 'approved', 'rejected', 'cancelled', 'completed')),
  CONSTRAINT deaccessions_records_list CHECK (
    jsonb_typeof(definition -> 'recordIds') = 'array'
    AND jsonb_array_length(definition -> 'recordIds') BETWEEN 1 AND 200)
);

CREATE TABLE public.deaccession_records (
  organization_id uuid NOT NULL,
  deaccession_id uuid NOT NULL,
  record_id uuid NOT NULL,
  active boolean NOT NULL,
  completed boolean NOT NULL,
  PRIMARY KEY (organization_id, deaccession_id, record_id),
  FOREIGN KEY (organization_id, deaccession_id) REFERENCES public.deaccessions (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX deaccession_records_record ON public.deaccession_records (organization_id, record_id);
CREATE UNIQUE INDEX deaccession_records_one_active
  ON public.deaccession_records (organization_id, record_id) WHERE active;

CREATE TABLE public.deaccession_versions (
  organization_id uuid NOT NULL,
  deaccession_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, deaccession_id, version),
  FOREIGN KEY (organization_id, deaccession_id) REFERENCES public.deaccessions (organization_id, id)
);

CREATE FUNCTION public.deaccessions_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before_status text;
  after_status text := NEW.definition ->> 'status';
  approval jsonb := NEW.definition -> 'approval';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new deaccession starts at version 1' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_version_step';
    END IF;
    IF after_status IS DISTINCT FROM 'proposed'
       OR (NEW.definition ->> 'proposedBy') IS DISTINCT FROM NEW.created_by::text
       OR approval IS NOT NULL THEN
      RAISE EXCEPTION 'a new deaccession is proposed by the one who makes it'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_proposed';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  before_status := OLD.definition ->> 'status';
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR NEW.definition ->> 'proposedBy' IS DISTINCT FROM OLD.definition ->> 'proposedBy'
     OR NEW.definition ->> 'proposedOn' IS DISTINCT FROM OLD.definition ->> 'proposedOn' THEN
    RAISE EXCEPTION 'a deaccession''s identity and proposal never change' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_identity_fixed';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a deaccession''s version goes up by one on every change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_version_step';
  END IF;
  IF NOT ((before_status = 'proposed'
           AND after_status IN ('proposed', 'approved', 'rejected', 'cancelled'))
          OR (before_status = 'approved' AND after_status IN ('approved', 'completed', 'cancelled'))) THEN
    RAISE EXCEPTION 'a % deaccession can''t become %', before_status, after_status
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_steps';
  END IF;
  -- What was proposed is what is decided: fixed from the first step on
  -- (the approving save can't swap the records), and whatever was approved
  -- stays as approved.
  IF (before_status <> 'proposed' OR after_status <> 'proposed') AND (
       NEW.definition -> 'recordIds' IS DISTINCT FROM OLD.definition -> 'recordIds'
       OR NEW.definition -> 'reason' IS DISTINCT FROM OLD.definition -> 'reason'
       OR NEW.definition -> 'reasonNote' IS DISTINCT FROM OLD.definition -> 'reasonNote'
       OR (before_status <> 'proposed'
           AND NEW.definition -> 'approval' IS DISTINCT FROM OLD.definition -> 'approval')
       OR (before_status <> 'proposed'
           AND NEW.definition ->> 'donorNotice' IS DISTINCT FROM OLD.definition ->> 'donorNotice'
           AND NOT (OLD.definition ->> 'donorNotice' = 'to_notify'
                    AND NEW.definition ->> 'donorNotice' = 'notified'))
       OR (before_status <> 'proposed'
           AND NEW.definition -> 'restrictionsReviewed'
               IS DISTINCT FROM OLD.definition -> 'restrictionsReviewed')) THEN
    RAISE EXCEPTION 'what was proposed and approved is fixed'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_approved_fixed';
  END IF;
  -- While proposed, only the proposer changes what is proposed, so the one
  -- who approves never chose it.
  IF before_status = 'proposed' AND NEW.updated_by <> OLD.created_by AND (
       NEW.definition -> 'recordIds' IS DISTINCT FROM OLD.definition -> 'recordIds'
       OR NEW.definition -> 'reason' IS DISTINCT FROM OLD.definition -> 'reason'
       OR NEW.definition -> 'reasonNote' IS DISTINCT FROM OLD.definition -> 'reasonNote') THEN
    RAISE EXCEPTION 'only the one who proposed it changes what is proposed'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_proposer_only';
  END IF;
  IF after_status = 'approved' AND before_status = 'proposed' THEN
    -- The approval is recorded by the user saving it, never the one who
    -- proposed it (a second person's approval, or a board decision recorded
    -- by someone else: D-339, S-311). NULL-safe throughout: a missing kind
    -- or author is refused, never let through.
    IF approval IS NULL OR jsonb_typeof(approval) IS DISTINCT FROM 'object'
       OR (approval ->> 'by') IS DISTINCT FROM NEW.updated_by::text
       OR NEW.updated_by = OLD.created_by
       OR coalesce(approval ->> 'kind', '') NOT IN ('person', 'board') THEN
      RAISE EXCEPTION 'an approval is a second person''s, or a board decision recorded by someone else'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_second_person';
    END IF;
  ELSIF before_status = 'proposed' AND approval IS NOT NULL AND after_status <> 'approved' THEN
    RAISE EXCEPTION 'only an approved deaccession has an approval'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_second_person';
  END IF;
  IF after_status = 'completed' AND before_status = 'approved' THEN
    -- What completing needs, for every writer: the disposal, the day it
    -- left and the day it was completed, and the donor told (or not
    -- needing it).
    IF jsonb_typeof(NEW.definition -> 'disposal') IS DISTINCT FROM 'object'
       OR coalesce(NEW.definition #>> '{disposal,method}', '') = ''
       OR coalesce(NEW.definition #>> '{disposal,disposedOn}', '') = ''
       OR coalesce(NEW.definition ->> 'completedOn', '') = ''
       OR coalesce(NEW.definition ->> 'donorNotice', '') NOT IN ('not_needed', 'notified') THEN
      RAISE EXCEPTION 'record the disposal and tell the donor before completing'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_complete';
    END IF;
    -- The records are locked (FOR SHARE) so a publish in flight finishes
    -- first and is seen, and none starts until this commits; the publish
    -- trigger below then sees the completion.
    IF EXISTS (
         SELECT 1 FROM (
           SELECT r.workflow_state FROM public.records r
           WHERE r.organization_id = NEW.organization_id
             AND r.id IN (SELECT (x.value #>> '{}')::uuid
                          FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value))
           FOR SHARE OF r) AS locked
         WHERE locked.workflow_state = 'published') THEN
      RAISE EXCEPTION 'withdraw its published records before completing a deaccession'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_withdraw_first';
    END IF;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER deaccessions_guard BEFORE INSERT OR UPDATE ON public.deaccessions
  FOR EACH ROW EXECUTE FUNCTION public.deaccessions_guard();
ALTER TABLE public.deaccessions ENABLE ALWAYS TRIGGER deaccessions_guard;

-- The records named and the history, from the saved row (as the owner:
-- the writer can't write either table itself).
CREATE FUNCTION public.deaccessions_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  status text := NEW.definition ->> 'status';
BEGIN
  DELETE FROM public.deaccession_records
  WHERE organization_id = NEW.organization_id AND deaccession_id = NEW.id;
  INSERT INTO public.deaccession_records
    (organization_id, deaccession_id, record_id, active, completed)
  SELECT DISTINCT NEW.organization_id, NEW.id, (x.value #>> '{}')::uuid,
         status IN ('proposed', 'approved', 'completed'), status = 'completed'
  FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value);
  INSERT INTO public.deaccession_versions
    (organization_id, deaccession_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER deaccessions_after AFTER INSERT OR UPDATE ON public.deaccessions
  FOR EACH ROW EXECUTE FUNCTION public.deaccessions_after();
ALTER TABLE public.deaccessions ENABLE ALWAYS TRIGGER deaccessions_after;

-- A deaccessioned record is never published again: it left the collection
-- (D-339). Its page is the missing page's 404 (D-133) from then on.
CREATE FUNCTION public.records_not_deaccessioned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.deaccession_records d
             WHERE d.organization_id = NEW.organization_id AND d.record_id = NEW.id
               AND d.completed) THEN
    RAISE EXCEPTION 'a deaccessioned record is never published'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'records_deaccessioned';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_not_deaccessioned BEFORE UPDATE OF workflow_state ON public.records
  FOR EACH ROW WHEN (NEW.workflow_state = 'published' AND OLD.workflow_state <> 'published')
  EXECUTE FUNCTION public.records_not_deaccessioned();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_not_deaccessioned;
