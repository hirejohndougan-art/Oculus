-- Merging two authorities, kept so the merge can be undone (T-138d1, D-315;
-- E3). Built as 0311 and renumbered 0326 at the merge (main reached 0322; 0325 is reserved)
-- (SPRINT.md).
--
-- authority_merges: one row per merge of an authority (agent, place or
-- event) into another of the same organization. `changes` lists every
-- record the merge wrote, with the version the merge made: the records
-- whose links moved, the kept record (its variant names) and the merged one
-- (its note). An undo restores each to the version before, and only while
-- each is still at the version listed (nothing changed since).
--
-- Separation (D-019, D-060): keyed (organization_id, id); the two records
-- by composite foreign keys to the organization's own records, so a merge
-- can never name another organization's. A record deleted later takes its
-- merges with it (ON DELETE CASCADE): there is nothing left to undo.
--
-- The writer may INSERT a merge and UPDATE only `undone_at` and
-- `undone_by`, once (the trigger refuses any other change); it has no
-- DELETE (a row goes only with a record it names) and nobody may TRUNCATE.
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.authority_merges (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT authority_merges_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kept_id uuid NOT NULL,
  merged_id uuid NOT NULL,
  merged_by uuid NOT NULL REFERENCES public.users (id),
  merged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- [{ "recordId": "<uuid>", "version": <n> }, …]: what the merge wrote.
  changes jsonb NOT NULL CONSTRAINT authority_merges_changes_shape
    CHECK (jsonb_typeof(changes) = 'array' AND jsonb_array_length(changes) BETWEEN 1 AND 1002),
  undone_by uuid REFERENCES public.users (id),
  undone_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT authority_merges_two_records CHECK (kept_id <> merged_id),
  CONSTRAINT authority_merges_undone_shape CHECK ((undone_by IS NULL) = (undone_at IS NULL)),
  FOREIGN KEY (organization_id, kept_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, merged_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX authority_merges_kept ON public.authority_merges (organization_id, kept_id);
CREATE INDEX authority_merges_merged ON public.authority_merges (organization_id, merged_id);

CREATE FUNCTION public.authority_merges_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.undone_at IS NOT NULL THEN
      RAISE EXCEPTION 'A merge is made, not undone, when it is recorded.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'authority_merges_new';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.undone_at IS NOT NULL OR NEW.undone_at IS NULL
       OR (NEW.organization_id, NEW.id, NEW.kept_id, NEW.merged_id, NEW.merged_by, NEW.merged_at, NEW.changes)
          IS DISTINCT FROM
          (OLD.organization_id, OLD.id, OLD.kept_id, OLD.merged_id, OLD.merged_by, OLD.merged_at, OLD.changes)
    THEN
      RAISE EXCEPTION 'A merge changes only once, when it is undone.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'authority_merges_undo_once';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Only with a record it names (the foreign keys' cascade): the writer
    -- has no DELETE privilege here.
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Merges are kept.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'authority_merges_kept';
END;
$$;

CREATE TRIGGER authority_merges_guard BEFORE INSERT OR UPDATE OR DELETE ON public.authority_merges
  FOR EACH ROW EXECUTE FUNCTION public.authority_merges_guard();
CREATE TRIGGER authority_merges_no_truncate BEFORE TRUNCATE ON public.authority_merges
  FOR EACH STATEMENT EXECUTE FUNCTION public.authority_merges_guard();

ALTER TABLE public.authority_merges ENABLE ALWAYS TRIGGER authority_merges_guard;
ALTER TABLE public.authority_merges ENABLE ALWAYS TRIGGER authority_merges_no_truncate;
