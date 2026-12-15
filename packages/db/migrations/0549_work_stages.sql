-- Custom working stages beside the publishing states (T-193, D-470; core:
-- work-stages.ts). Numbered 0549, the first of N8's round-3 range.
--
-- stage_sets: an organization's stage sets, one per record kind and
-- optional record type (`definition` is core's StageSetDefinition; `kind`
-- and `record_type` repeat its appliesTo so the database keeps one set per
-- target). Only system managers change them (the service); `version` counts
-- the saves.
--
-- record_stages: the stage a record is in now, at most one per record. A
-- record leaves its stage when it is deleted (ON DELETE CASCADE); a set that
-- still holds records can't be deleted (the service says so first).
--
-- record_stage_events: the change log of every move, insert only: who
-- moved which record from which stage to which (NULL: not in a stage), and
-- an optional note. Kept after the record or the set is gone.
--
-- Stages never touch records.workflow_state (D-075): nothing here reads or
-- writes it. STAFF ONLY: nothing public reads these tables. The writer may
-- INSERT, UPDATE and DELETE stage sets and stages, and INSERT events
-- (roles.ts). Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.stage_sets (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT stage_sets_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT stage_sets_kind
    CHECK (kind IN ('object', 'archival_unit', 'digital_asset', 'agent', 'place', 'event')),
  record_type text CONSTRAINT stage_sets_record_type
    CHECK (record_type ~ '^[a-z][a-z0-9_-]{0,63}$'),
  definition jsonb NOT NULL CONSTRAINT stage_sets_definition_shape
    CHECK (jsonb_typeof(definition) = 'object'
           AND jsonb_typeof(definition -> 'stages') = 'array'
           AND jsonb_array_length(definition -> 'stages') BETWEEN 1 AND 20
           AND octet_length(definition::text) <= 131072),
  version integer NOT NULL CONSTRAINT stage_sets_version_range CHECK (version >= 1),
  updated_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE UNIQUE INDEX stage_sets_one_per_target
  ON public.stage_sets (organization_id, kind, coalesce(record_type, ''));

CREATE FUNCTION public.stage_sets_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.created_at)
     IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.created_at) THEN
    RAISE EXCEPTION 'A stage set keeps its organization, ID and creation time.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'stage_sets_identity';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each save of a stage set is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'stage_sets_version';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER stage_sets_guard BEFORE UPDATE ON public.stage_sets
  FOR EACH ROW EXECUTE FUNCTION public.stage_sets_guard();
ALTER TABLE public.stage_sets ENABLE ALWAYS TRIGGER stage_sets_guard;

CREATE TABLE public.record_stages (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  stage_set_id uuid NOT NULL,
  stage_key text NOT NULL CONSTRAINT record_stages_key CHECK (stage_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  entered_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, stage_set_id) REFERENCES public.stage_sets (organization_id, id)
);

CREATE INDEX record_stages_queue
  ON public.record_stages (organization_id, stage_set_id, stage_key, entered_at);

CREATE TABLE public.record_stage_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  stage_set_id uuid NOT NULL,
  from_stage text CHECK (from_stage ~ '^[a-z][a-z0-9_]{0,39}$'),
  to_stage text CHECK (to_stage ~ '^[a-z][a-z0-9_]{0,39}$'),
  actor_id uuid REFERENCES public.users (id),
  note text CONSTRAINT record_stage_events_note
    CHECK (char_length(note) BETWEEN 1 AND 1000 AND note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  CHECK (from_stage IS DISTINCT FROM to_stage),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX record_stage_events_record
  ON public.record_stage_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.record_stage_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A move is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_stage_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_stage_events_check_new
  BEFORE INSERT ON public.record_stage_events
  FOR EACH ROW EXECUTE FUNCTION public.record_stage_events_check_new();
ALTER TABLE public.record_stage_events ENABLE ALWAYS TRIGGER record_stage_events_check_new;

CREATE FUNCTION public.record_stage_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'record_stage_events_append_only';
END
$$;

CREATE TRIGGER record_stage_events_append_only
  BEFORE UPDATE OR DELETE ON public.record_stage_events
  FOR EACH ROW EXECUTE FUNCTION public.record_stage_events_append_only();
ALTER TABLE public.record_stage_events ENABLE ALWAYS TRIGGER record_stage_events_append_only;

CREATE TRIGGER record_stage_events_no_truncate
  BEFORE TRUNCATE ON public.record_stage_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.record_stage_events_append_only();
ALTER TABLE public.record_stage_events ENABLE ALWAYS TRIGGER record_stage_events_no_truncate;
