-- Held file changes: closed with their record, and read by the audit trail
-- (S-112, D-200; from S-082's Stage 2 review, D-181). Built on 0144 (the
-- holds) and 0148 (proposed record changes that close themselves).
--
-- A hold whose asset was deleted stayed `pending` for ever: listed nowhere
-- (the waiting list joins the record), never decidable, and shown as a
-- waiting change in the table. As 0148 does for proposed record changes, a
-- fifth state, `closed`: ended by the database, not by a person's decision.
-- `decided_by` is empty, `decided_at` is stamped as for any decision (0144's
-- guard), and `decision_reason` holds one fixed code:
--   record_deleted   the asset was deleted.
--
-- Closed here, by a trigger on `records`, in the transaction of the delete:
-- every path that deletes a record goes through it, direct SQL included.

ALTER TABLE public.stored_file_holds ADD COLUMN decision_reason text;

ALTER TABLE public.stored_file_holds DROP CONSTRAINT stored_file_holds_state;
ALTER TABLE public.stored_file_holds ADD CONSTRAINT stored_file_holds_state
  CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn', 'closed'));

ALTER TABLE public.stored_file_holds DROP CONSTRAINT stored_file_holds_decided;
ALTER TABLE public.stored_file_holds ADD CONSTRAINT stored_file_holds_decided CHECK (
  CASE state
    WHEN 'pending' THEN decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL
    WHEN 'closed' THEN decided_by IS NULL AND decided_at IS NOT NULL
      AND decision_reason IS NOT NULL AND decision_reason IN ('record_deleted')
    ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NULL
  END);

-- Holds already left waiting by a deleted asset (before this file) close
-- now, stamped by the guard as any decision is.
UPDATE public.stored_file_holds h
SET state = 'closed', decision_reason = 'record_deleted'
WHERE h.state = 'pending'
  AND NOT EXISTS (SELECT 1 FROM public.records r
                  WHERE r.organization_id = h.organization_id AND r.id = h.record_id);

-- SECURITY DEFINER, as 0148's: a role that may delete records, under
-- whatever grants, closes its holds without holding any right on the holds'
-- table. It writes that one table, by the row being deleted, and nothing
-- else.
CREATE FUNCTION public.records_close_file_holds() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.stored_file_holds
  SET state = 'closed', decision_reason = 'record_deleted'
  WHERE organization_id = OLD.organization_id AND record_id = OLD.id AND state = 'pending';
  RETURN NULL;
END
$$;

CREATE TRIGGER records_close_file_holds AFTER DELETE ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_close_file_holds();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_close_file_holds;
-- No REVOKE from PUBLIC, as for the other trigger functions: PostgreSQL
-- refuses a trigger function called outside a trigger, and a backup made
-- with a revocation can't be restored with --no-privileges (T-052).

-- The audit trail reads each kind of line newest first, a page at a time
-- (S-066): a hold's ask by when it was made, its decision by when it was
-- decided.
CREATE INDEX stored_file_holds_asked_time
  ON public.stored_file_holds (organization_id, proposed_at DESC, id DESC);
CREATE INDEX stored_file_holds_decided_time
  ON public.stored_file_holds (organization_id, decided_at DESC, id DESC)
  WHERE decided_at IS NOT NULL;
