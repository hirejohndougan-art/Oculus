-- How often and how hard the background job looks after stored files
-- (S-597, D-784): one row for the whole install, since every organization
-- shares the job. No row is the defaults, which are what they always were:
-- every file checked within 90 days (D-544), each pass at its usual length.
CREATE TABLE public.preservation_schedule (
  id smallint PRIMARY KEY CONSTRAINT preservation_schedule_one CHECK (id = 1),
  -- Every stored file is read again within this many days.
  fixity_days integer NOT NULL
    CONSTRAINT preservation_schedule_fixity_days CHECK (fixity_days BETWEEN 30 AND 365),
  -- Formats, technical details and preservation copies of files still to do.
  backfill_pace text NOT NULL
    CONSTRAINT preservation_schedule_backfill CHECK (backfill_pace IN ('slow', 'normal', 'fast')),
  -- Off-site copies (S-594), and copies to the second location.
  copy_pace text NOT NULL
    CONSTRAINT preservation_schedule_copies CHECK (copy_pace IN ('slow', 'normal', 'fast')),
  version integer NOT NULL CONSTRAINT preservation_schedule_version CHECK (version >= 1),
  changed_by text NOT NULL CONSTRAINT preservation_schedule_changed_by_format
    CHECK (changed_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
