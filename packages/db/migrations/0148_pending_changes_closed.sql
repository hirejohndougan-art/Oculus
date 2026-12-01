-- Proposed changes that close themselves (S-086b2b, D-140's amendment; from
-- T-035b1's Stage 2 review, item 3).
--
-- A waiting change is applied at the version it was proposed from. Once its
-- record has another version, or is gone, it can never be approved, and it
-- still held the record's one waiting place (0121's index), so nobody could
-- propose again until someone with the publish permission rejected it.
--
-- A fifth state, `closed`: ended by the database or the service, not by a
-- person's decision. `decided_by` is empty, `decided_at` is stamped as for
-- any decision, and `decision_reason` holds one fixed code:
--   record_changed        the record got another version (an edit after it
--                         was withdrawn or the step turned off, a workflow
--                         move, a restore, the access-holds pass);
--   record_deleted        the record was deleted;
--   proposer_lost_access  its proposer may no longer edit the record (the
--                         service closes it when someone next proposes).
--
-- The first two are closed here, by a trigger on `records`, in the
-- transaction of the write that made the change stale: every path that
-- writes a record goes through it, direct SQL included. An approval
-- applies its own change by writing the record, so it names the change it
-- is applying in the transaction-local setting `oculus.applying_change`
-- (as 0142's release does): that one change is left for the approval to
-- decide. The setting excuses nothing else, and only the role that may
-- already decide changes can write the table.

ALTER TABLE public.pending_record_changes DROP CONSTRAINT pending_record_changes_state_check;
ALTER TABLE public.pending_record_changes ADD CONSTRAINT pending_record_changes_state_check
  CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn', 'closed'));

ALTER TABLE public.pending_record_changes DROP CONSTRAINT pending_record_changes_decided;
ALTER TABLE public.pending_record_changes ADD CONSTRAINT pending_record_changes_decided CHECK (
  CASE state
    WHEN 'pending' THEN decided_by IS NULL AND decided_at IS NULL AND applied_version IS NULL
      AND decision_reason IS NULL
    WHEN 'approved' THEN decided_by IS NOT NULL AND decided_at IS NOT NULL
      AND applied_version IS NOT NULL
    WHEN 'closed' THEN decided_by IS NULL AND decided_at IS NOT NULL AND applied_version IS NULL
      AND decision_reason IN ('record_changed', 'record_deleted', 'proposer_lost_access')
    ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL AND applied_version IS NULL
  END);

-- SECURITY DEFINER: a role that may write records, under whatever grants,
-- closes the changes its write made stale without holding any right on the
-- changes' table (an import or maintenance role has none). It reads and
-- writes that one table, by the row being written, and nothing else.
CREATE FUNCTION public.records_close_stale_changes() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  applying text := coalesce(current_setting('oculus.applying_change', true), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.pending_record_changes
    SET state = 'closed', decision_reason = 'record_deleted'
    WHERE organization_id = OLD.organization_id AND record_id = OLD.id AND state = 'pending';
    RETURN NULL;
  END IF;
  UPDATE public.pending_record_changes
  SET state = 'closed', decision_reason = 'record_changed'
  WHERE organization_id = NEW.organization_id AND record_id = NEW.id AND state = 'pending'
    AND base_version <> NEW.version
    AND id::text <> applying;
  RETURN NULL;
END
$$;

CREATE TRIGGER records_close_stale_changes_on_version
  AFTER UPDATE OF version ON public.records
  FOR EACH ROW WHEN (OLD.version IS DISTINCT FROM NEW.version)
  EXECUTE FUNCTION public.records_close_stale_changes();
CREATE TRIGGER records_close_stale_changes_on_delete
  AFTER DELETE ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_close_stale_changes();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_close_stale_changes_on_version;
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_close_stale_changes_on_delete;
-- No REVOKE from PUBLIC, as for the other trigger functions: PostgreSQL
-- refuses a trigger function called outside a trigger, and a backup made
-- with a revocation can't be restored with --no-privileges (T-052).
