-- Files of a published asset behind the approval step (S-082, D-181).
-- Numbered 0144 (0132 on its branch; renumbered at the merge, after main's
-- 0142 and the reservations in docs/SPRINT.md). Built on 0120 (the step),
-- 0076 (the public sites' read of a record's files) and 0142, which defines
-- that read again with the released mark.
--
-- Since 0076 a file attached to an already published digital asset was
-- listed and downloadable on its public site as soon as it scanned clean,
-- by anyone who may edit the asset, a Scanner included, while 0121 holds an
-- edit of the same record's fields for a reviewer. From here, while the
-- step is on:
--
--   - a file attached to a published asset is **held**: the database itself
--     writes a waiting hold with the file's row (the trigger below), and
--     `public_record_files` leaves out a file whose hold isn't approved, so
--     no path that stores a file can make it public unreviewed;
--   - taking a file off a published asset is asked for with a waiting
--     `remove` hold, and the file stays until a reviewer approves it (the
--     service's rule: a removal takes something away from the public and
--     shows nothing new, so the database doesn't refuse the DELETE itself,
--     which deleting the whole record also makes).
--
-- One row per held change, decided once (approved, rejected or withdrawn)
-- and never deleted, as proposed record changes are (0121). No foreign key
-- to the file or the record: the log outlives both.
CREATE TABLE public.stored_file_holds (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT stored_file_holds_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  change text NOT NULL CONSTRAINT stored_file_holds_change CHECK (change IN ('attach', 'remove')),
  -- An actor, as stored_files.created_by (0038).
  proposed_by text NOT NULL CONSTRAINT stored_file_holds_proposed_by_format
    CHECK (proposed_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CONSTRAINT stored_file_holds_state
    CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by text CONSTRAINT stored_file_holds_decided_by_format
    CHECK (decided_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  decided_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT stored_file_holds_decided CHECK (
    CASE state
      WHEN 'pending' THEN decided_by IS NULL AND decided_at IS NULL
      ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL
    END)
);

-- At most one change of a file waits; the second index is how the public
-- read finds a file's holds.
CREATE UNIQUE INDEX stored_file_holds_one_waiting
  ON public.stored_file_holds (organization_id, file_id) WHERE state = 'pending';
CREATE INDEX stored_file_holds_file ON public.stored_file_holds (organization_id, file_id);
CREATE INDEX stored_file_holds_queue
  ON public.stored_file_holds (organization_id, state, proposed_at);
CREATE INDEX stored_file_holds_record
  ON public.stored_file_holds (organization_id, record_id) WHERE state = 'pending';

-- A hold starts waiting, is decided once, and nothing but its decision ever
-- changes; the database stamps both times. Never deleted.
CREATE FUNCTION public.stored_file_holds_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'A held change of a file starts waiting.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'stored_file_holds_guard';
    END IF;
    NEW.proposed_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF OLD.state <> 'pending' OR NEW.state = 'pending'
     OR NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.record_id <> OLD.record_id OR NEW.file_id <> OLD.file_id
     OR NEW.change <> OLD.change OR NEW.proposed_by <> OLD.proposed_by
     OR NEW.proposed_at <> OLD.proposed_at THEN
    RAISE EXCEPTION 'A held change of a file is decided once, and nothing else of it changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'stored_file_holds_guard';
  END IF;
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER stored_file_holds_guard BEFORE INSERT OR UPDATE ON public.stored_file_holds
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_holds_guard();
CREATE TRIGGER stored_file_holds_no_delete BEFORE DELETE ON public.stored_file_holds
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER stored_file_holds_no_truncate BEFORE TRUNCATE ON public.stored_file_holds
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.stored_file_holds ENABLE ALWAYS TRIGGER stored_file_holds_guard;
ALTER TABLE public.stored_file_holds ENABLE ALWAYS TRIGGER stored_file_holds_no_delete;
ALTER TABLE public.stored_file_holds ENABLE ALWAYS TRIGGER stored_file_holds_no_truncate;

-- The rule for a new file, held by the database: with the step on, a file
-- stored on a published asset waits. Both rows it reads are locked FOR SHARE
-- until the transaction ends (as `approvalRequired` locks the organization,
-- 0120's rule): turning the step on, or publishing the asset, waits for an
-- attach that read "off" or "not published", so neither can commit between
-- this look and the file's row. ALWAYS, like every trigger here (the writer
-- check refuses any other). A restore doesn't fire it: pg_restore loads the
-- rows before it makes the triggers (D-064), so files keep the holds they
-- were backed up with.
CREATE FUNCTION public.stored_files_hold_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  step_on boolean;
  record_state text;
BEGIN
  SELECT o.approval_required INTO step_on FROM public.organizations o
  WHERE o.id = NEW.organization_id FOR SHARE;
  IF step_on IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  SELECT r.workflow_state INTO record_state FROM public.records r
  WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id FOR SHARE;
  IF record_state IS DISTINCT FROM 'published' THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.stored_file_holds (organization_id, id, record_id, file_id, change, proposed_by)
  VALUES (NEW.organization_id, gen_random_uuid(), NEW.record_id, NEW.id, 'attach', NEW.created_by);
  RETURN NULL;
END
$$;

CREATE TRIGGER stored_files_hold_new AFTER INSERT ON public.stored_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_hold_new();
ALTER TABLE public.stored_files ENABLE ALWAYS TRIGGER stored_files_hold_new;

-- The public sites' read (0076, as 0142 left it), now without a file whose attach was held
-- and isn't approved: waiting, and also rejected or withdrawn (the service
-- takes such a file off its asset in the same transaction; if its row were
-- ever left, it still stays out). A later migration that defines this
-- function again must keep the NOT EXISTS below (the tests attach a held
-- file and read the record as a visitor).
CREATE OR REPLACE FUNCTION public.public_record_files(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id::text,
           'sha256', f.sha256,
           'size', f.byte_size,
           'mediaType', f.media_type,
           'scanState', s.state,
           'scanFailure', s.failure,
           'scanQueued', s.next_attempt_at IS NOT NULL,
           'rescanRequested', s.rescan_requested_at IS NOT NULL,
           'released', s.released_at IS NOT NULL)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
  LEFT JOIN public.file_scans s ON s.organization_id = f.organization_id AND s.sha256 = f.sha256
  WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'digital_asset'
    AND public.record_public_on_site(r, p_site)
    AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                    WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                      AND h.change = 'attach' AND h.state <> 'approved')
$$;
