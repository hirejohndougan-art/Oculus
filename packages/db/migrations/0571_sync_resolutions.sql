-- Sync conflicts settled by a person (T-162d, D-492; D-346, D-359, D-488).
-- Built as 0497 (N10's range, SPRINT.md round 3); renumbered 0571 by
-- train-M3-9, above main's highest (0565).
--
-- A conflict (sync_conflicts) is a record changed on both installs since
-- they last agreed: the run holds it and overwrites neither. A system
-- manager reads both versions and chooses which to keep: 'here' (this
-- install's version goes to the other) or 'there' (the other install's
-- comes here). sync_resolutions keeps that choice with the two states the
-- person saw (each side's content hash, or 'deleted'). The next run, while
-- both sides still hold exactly those states, takes the losing side's state
-- as agreed for its plan, so the plan copies the kept version over the
-- other through the ordinary path (every check of a save, files by content
-- hash and virus-scanned, a deletion as a withdrawal). Once either side
-- holds anything else (the copy landed, or someone changed it meanwhile)
-- the choice is dropped: what the person chose between is no longer there,
-- and a new conflict is shown if there is one. Never content, names or
-- addresses; who chose and when.
--
-- The writer may INSERT, UPDATE and DELETE (roles.ts); the public reader
-- reads nothing here.

CREATE TABLE public.sync_resolutions (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  keep text NOT NULL CHECK (keep IN ('here', 'there')),
  local_hash text NOT NULL CHECK (local_hash = 'deleted' OR local_hash ~ '^[0-9a-f]{64}$'),
  remote_hash text NOT NULL CHECK (remote_hash = 'deleted' OR remote_hash ~ '^[0-9a-f]{64}$'),
  chosen_by uuid NOT NULL REFERENCES public.users (id),
  chosen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);
