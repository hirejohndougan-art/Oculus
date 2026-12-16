-- Second copies made in parts across several runs, and an index for the
-- second location's queries (S-541, D-619).
--
-- Numbered 0620 by train-M3-23 (built as 0619, the next above main's 0618;
-- N12's 0619_nagpra_documents landed first) (SPRINT.md lists numbers up to
-- 0610 as given out; no builder branch merged here holds a higher one).
--
-- A file too large to copy to the second location within one cron run (about
-- 40 seconds of writing) was never copied (T-144b7, D-549): each run started
-- it again and stopped. Now the copy pass writes such a file in parts into
-- its own partial file in the second location (`incoming/<sha256>.resume`),
-- each part read back as it is written, and keeps here how far it got: the
-- bytes copied (whole 64-byte blocks, as `file_fixity_progress` keeps a
-- check's), SHA-256's state over the bytes read from the files folder, and
-- the partial file's stamp (modification time and size) after the part, so
-- a partial file changed between runs is never taken up: the copy starts
-- again. A run claims the row (`claim_token`, `claimed_until`) so two
-- servers never write one partial file at once. The row goes when the copy
-- is made, starts again, or its content is no longer held.

CREATE TABLE public.second_copy_progress (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL
    CONSTRAINT second_copy_progress_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- Bytes copied and read back so far: whole 64-byte blocks; 0 when the
  -- row is only a claim (nothing kept yet).
  done_bytes bigint NOT NULL DEFAULT 0 CONSTRAINT second_copy_progress_done_range
    CHECK (done_bytes >= 0 AND done_bytes <= 1099511627776 AND done_bytes % 64 = 0),
  -- SHA-256's eight working words after `done_bytes`, as 64 hex digits.
  hash_state text CONSTRAINT second_copy_progress_state_format
    CHECK (hash_state ~ '^[0-9a-f]{64}$'),
  -- The partial file's modification time (nanoseconds) and size after the
  -- last part.
  part_stamp text CONSTRAINT second_copy_progress_stamp_format
    CHECK (part_stamp ~ '^[0-9]{1,30}:[0-9]{1,15}$'),
  CONSTRAINT second_copy_progress_kept
    CHECK ((done_bytes = 0) = (hash_state IS NULL) AND (done_bytes = 0) = (part_stamp IS NULL)),
  -- The run writing it now, and until when its claim holds.
  claim_token uuid,
  claimed_until timestamptz NOT NULL DEFAULT '-infinity',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, sha256)
);

-- The second location's copies recorded as there now: what the removal
-- query walks (oldest check first) and what `anySecondCopies` asks, without
-- reading every check of the files folder's copies (S-541).
CREATE INDEX file_fixity_second_held
  ON public.file_fixity (checked_at, organization_id, sha256)
  WHERE location = 'second' AND outcome <> 'missing';
