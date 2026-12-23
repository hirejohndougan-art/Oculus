-- Sync copies waiting for the receiving organization's review (S-497,
-- D-750; D-140, D-365, D-488, D-492). Built with chat L9's numbers (0760 to
-- 0769); renumber above main's highest at the merge.
--
-- Where an organization reviews changes that reach the public, a copy of
-- another install's version is proposed for review there instead of saved
-- (pending_record_changes, 0121). One row here per such copy of a link, so
-- its runs neither count it as failing nor ask again on every run:
--   side           where the copy is reviewed: 'here' or 'there';
--   state          'waiting' for a reviewer; 'rejected' (that install keeps
--                  its version: shown as a conflict for a person); 'busy'
--                  (someone else's change of the record waits there first);
--   local_hash,    what each side held when it was asked: once either holds
--   remote_hash    anything else the row is dropped and the plan decides;
--   asked_at       when a run last asked (the longest unasked are asked
--                  again first), first_at when it first waited.
-- Never content, names or addresses.
--
-- The writer may INSERT, UPDATE and DELETE (roles.ts); the public reader
-- reads nothing here.
CREATE TABLE public.sync_reviews (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  side text NOT NULL CHECK (side IN ('here', 'there')),
  state text NOT NULL CHECK (state IN ('waiting', 'rejected', 'busy')),
  local_hash text NOT NULL CHECK (local_hash ~ '^[0-9a-f]{64}$'),
  remote_hash text NOT NULL CHECK (remote_hash ~ '^[0-9a-f]{64}$'),
  first_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);

-- Copies left out after three such refusals: tried again, now to be proposed.
DELETE FROM public.sync_failures WHERE code = 'review_required';

-- Whether a copy was rejected before, by its record.
CREATE INDEX pending_record_changes_record
  ON public.pending_record_changes (organization_id, record_id);
