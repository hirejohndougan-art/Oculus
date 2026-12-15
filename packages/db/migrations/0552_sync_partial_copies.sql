-- A sync copy left part-way while its files arrive (T-162c4a, D-490).
-- Numbered 0552 (N10's range, SPRINT.md round 3).
--
-- A digital asset's files travel in its content (by content hash), each
-- file's bytes in a request of its own, so a copy can be applied with some
-- files still missing (a request failed, the run was stopped). The receiver
-- then holds neither the old content nor the new one. sync_partial_copies
-- keeps, per link and record, which side received it ('here' or 'there') and
-- the receiver's hash after the part-way copy: the next run takes that hash
-- as agreed for the plan, only while the receiver still holds exactly it, so
-- the copy is finished rather than taken as a change on both sides. If the
-- receiver changed meanwhile the row is dropped and the plan sees a conflict,
-- as it should. Never content, names or addresses.
--
-- The writer may INSERT, UPDATE and DELETE (roles.ts); the public reader
-- reads nothing here.

CREATE TABLE public.sync_partial_copies (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  side text NOT NULL CHECK (side IN ('here', 'there')),
  partial_hash text NOT NULL CHECK (partial_hash ~ '^[0-9a-f]{64}$'),
  noted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);
