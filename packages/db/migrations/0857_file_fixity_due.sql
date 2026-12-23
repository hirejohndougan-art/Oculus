-- When each stored content is next due for its fixity check, kept (S-537,
-- D-780).
--
-- The fixity pass (T-144b2, D-544) and the second location's copy pass
-- (T-144b7, D-549; S-541, D-619) asked `fixity_contents`, a view that joins
-- every kind of file that holds a content, and sorted all of it for every
-- batch: past a few hundred thousand contents that ran out of time ("fixity:
-- queue too slow" on the Problems list). Now each content's next check is
-- kept here with an index, so a batch is an index scan.
--
-- `file_fixity_due`: one row per content and copy ('primary', the files
-- folder's; 'second', the second location's, only while one is set). A row
-- is worked out from the holders and `file_fixity`, never the other way
-- round, so any row may be deleted and is made again: written when a check
-- or a copy ends (in its transaction), and by the sweep below for files
-- attached, attached again and removed. `due_at` is NULL for a second copy
-- that isn't there (`copy_needed` says whether one is to be made).
--
-- `file_fixity_sweeps`: how far the sweep got, per organization: each pass
-- goes over the next contents by SHA-256, in short statements, and stops at
-- its time; `swept_at` is when it last reached the end. A new kind of file
-- needs nothing here: the sweep reads the same view as before.
CREATE TABLE public.file_fixity_due (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL
    CONSTRAINT file_fixity_due_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  location text NOT NULL
    CONSTRAINT file_fixity_due_location CHECK (location IN ('primary', 'second')),
  byte_size bigint NOT NULL
    CONSTRAINT file_fixity_due_byte_size_range CHECK (byte_size >= 0),
  -- When the content was last attached ('-infinity' when its log is older).
  stored_at timestamptz NOT NULL,
  due_at timestamptz,
  -- Its last check failed (checked again after a week; never counted overdue).
  failing boolean NOT NULL DEFAULT false,
  -- No copy there since it was last attached, and one may be made.
  copy_needed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, sha256, location),
  CONSTRAINT file_fixity_due_shape
    CHECK (location = 'second' OR (due_at IS NOT NULL AND NOT copy_needed))
);

CREATE INDEX file_fixity_due_next
  ON public.file_fixity_due (location, due_at, organization_id, sha256)
  WHERE due_at IS NOT NULL;

-- The copy queue's order: the smallest first, then the oldest (D-549).
CREATE INDEX file_fixity_due_copies
  ON public.file_fixity_due (location, byte_size, stored_at, organization_id, sha256)
  WHERE copy_needed;

CREATE TABLE public.file_fixity_sweeps (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  -- The SHA-256 (or the start of one) the next pass goes on from; '' for the start.
  next_from text NOT NULL DEFAULT ''
    CONSTRAINT file_fixity_sweeps_next_format CHECK (next_from ~ '^[0-9a-f]{0,64}$'),
  swept_at timestamptz
);
