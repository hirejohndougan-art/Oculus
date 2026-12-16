-- The public Subjects counts kept in the database (S-447, D-560).
--
-- public_subject_counts: for each public site, the last good Subjects
-- counts the background pass made (public-subjects.ts), so one-request mode
-- can serve them: there each request is a process of its own, and only the
-- host's cron run counts. What a public host may show (the counts, how many
-- records were counted, since when they have been the same), what staff see
-- of them (how many records were left out and why), and what the freshness
-- rules need: the marker of public output the counts were made at, when they
-- were counted, when the pass last read the marker, and when it first saw a
-- change the counts don't reflect. A request shows them under the same rules
-- as the in-process copy: never past a day, nor past `staleMs` out of step
-- with a change.
--
-- Written by the server's background pass on the staff role: INSERT and
-- UPDATE only (roles.ts); one row per site, replaced in place.

CREATE TABLE public.public_subject_counts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  counts jsonb NOT NULL CONSTRAINT public_subject_counts_counts CHECK (jsonb_typeof(counts) = 'array'),
  records_counted integer NOT NULL CONSTRAINT public_subject_counts_records CHECK (records_counted >= 0),
  records_left_out integer NOT NULL
    CONSTRAINT public_subject_counts_left_out_records CHECK (records_left_out >= 0),
  left_out jsonb NOT NULL CONSTRAINT public_subject_counts_left_out CHECK (jsonb_typeof(left_out) = 'object'),
  as_of timestamptz NOT NULL,
  counted_at timestamptz NOT NULL,
  marker text NOT NULL CONSTRAINT public_subject_counts_marker CHECK (length(marker) <= 4000),
  checked_at timestamptz NOT NULL,
  changed_since timestamptz,
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);
