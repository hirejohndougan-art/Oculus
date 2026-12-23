-- Failed fixity checks told to people (S-596, D-783): system managers are
-- emailed once for each failure, and the banner over every admin screen
-- names it until a system manager says they have looked.
--
-- One row per failure told or looked at. A failure is a copy that was last
-- known right at `good_at` and is wrong now: the weekly check of the same
-- copy finding it still wrong is the same failure; a copy put back, checked
-- right and wrong again later is another. What is wrong now is never copied
-- here: it is read from `file_fixity_due` (S-537) and `file_fixity`.
CREATE TABLE public.fixity_alerts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT fixity_alerts_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  location text NOT NULL CONSTRAINT fixity_alerts_location CHECK (location IN ('primary', 'second')),
  -- '-infinity' when that is older than the file's log.
  good_at timestamptz NOT NULL,
  -- Written before the emails are handed over, so none is sent twice.
  emailed_at timestamptz,
  seen_at timestamptz,
  seen_by text CONSTRAINT fixity_alerts_seen_by_format
    CHECK (seen_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  PRIMARY KEY (organization_id, sha256, location, good_at),
  CONSTRAINT fixity_alerts_seen CHECK ((seen_at IS NULL) = (seen_by IS NULL)),
  CONSTRAINT fixity_alerts_for_something CHECK (emailed_at IS NOT NULL OR seen_at IS NOT NULL)
);

-- The failing copies, asked for by every look of the job and every bell.
CREATE INDEX file_fixity_due_failing ON public.file_fixity_due (organization_id, sha256, location)
  WHERE failing;
