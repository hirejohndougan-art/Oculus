-- Scheduled fixity checks (T-144b2, D-544): each stored content's last
-- check, every failure, and a check in progress. Built as 0535 in N17's
-- range (round 3); renumbered 0544 by train-M3-4 (main reached 0540 first).
--
-- Content is stored once per organization and SHA-256 (D-086), so a check
-- belongs to the content, as a format result does (0534). The background
-- job's fixity pass reads each stored copy again and compares its SHA-256
-- with the one made at upload, at most 20 seconds a cron run, so every
-- content is checked at least once every 90 days (John's answers 3 and 4).
--
-- `file_fixity`: one row per content and location, its last check only
-- (John's answer 3: the last check plus every failure). `location` is
-- 'primary' (the files folder) or 'second' (the second storage location
-- T-144b7 adds; nothing writes it before then). `last_ok_at` is the last
-- check that found the copy right, kept through later failures, so the
-- screen can say when it was last known good. Never deleted (a content
-- uploaded again keeps its history); its times are the database's clock.
--
-- `file_fixity_failures`: every failed check, insert-only: a copy whose
-- bytes differ (`mismatch`, with the SHA-256 and size found), a copy that
-- is gone (`missing`), or one that couldn't be read to its end
-- (`unreadable`). Nothing here repairs a copy (never automatically).
--
-- `file_fixity_progress`: a large copy is checked across several runs (each
-- run stops at its time limit): how far the check got, the hash's state at
-- that point and the copy's time and size, so a copy changed since starts
-- again. Dropped when the check ends. STAFF ONLY: the public reader has no
-- privilege on any of these.
CREATE TABLE public.file_fixity (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_fixity_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  location text NOT NULL DEFAULT 'primary'
    CONSTRAINT file_fixity_location CHECK (location IN ('primary', 'second')),
  outcome text NOT NULL
    CONSTRAINT file_fixity_outcome CHECK (outcome IN ('ok', 'mismatch', 'missing', 'unreadable')),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_ok_at timestamptz,
  PRIMARY KEY (organization_id, sha256, location)
);

-- A check stays with its content, is never removed, and its times are the
-- database's clock: `checked_at` now, `last_ok_at` now when the copy was
-- right, else what it was.
CREATE FUNCTION public.file_fixity_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'file_fixity rows are never removed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_fixity_kept';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.location IS DISTINCT FROM OLD.location) THEN
    RAISE EXCEPTION 'A fixity check stays with its content.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_fixity_fixed_key';
  END IF;
  NEW.checked_at := clock_timestamp();
  IF NEW.outcome = 'ok' THEN
    NEW.last_ok_at := NEW.checked_at;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.last_ok_at := NULL;
  ELSE
    NEW.last_ok_at := OLD.last_ok_at;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER file_fixity_guard BEFORE INSERT OR UPDATE OR DELETE ON public.file_fixity
  FOR EACH ROW EXECUTE FUNCTION public.file_fixity_guard();
CREATE TRIGGER file_fixity_no_truncate BEFORE TRUNCATE ON public.file_fixity
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.file_fixity ENABLE ALWAYS TRIGGER file_fixity_guard;
ALTER TABLE public.file_fixity ENABLE ALWAYS TRIGGER file_fixity_no_truncate;

CREATE TABLE public.file_fixity_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL
    CONSTRAINT file_fixity_failures_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  location text NOT NULL DEFAULT 'primary'
    CONSTRAINT file_fixity_failures_location CHECK (location IN ('primary', 'second')),
  outcome text NOT NULL
    CONSTRAINT file_fixity_failures_outcome CHECK (outcome IN ('mismatch', 'missing', 'unreadable')),
  -- What a mismatched copy holds now, when it could be read whole.
  found_sha256 text CONSTRAINT file_fixity_failures_found_format CHECK (found_sha256 ~ '^[0-9a-f]{64}$'),
  found_bytes bigint CONSTRAINT file_fixity_failures_found_bytes_range
    CHECK (found_bytes >= 0 AND found_bytes <= 1099511627776),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_fixity_failures_found_shape
    CHECK (outcome = 'mismatch' OR (found_sha256 IS NULL AND found_bytes IS NULL))
);

CREATE INDEX file_fixity_failures_content
  ON public.file_fixity_failures (organization_id, sha256, location, id);

CREATE FUNCTION public.file_fixity_failures_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.checked_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER file_fixity_failures_stamp BEFORE INSERT ON public.file_fixity_failures
  FOR EACH ROW EXECUTE FUNCTION public.file_fixity_failures_stamp();
CREATE TRIGGER file_fixity_failures_append_only
  BEFORE UPDATE OR DELETE ON public.file_fixity_failures
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER file_fixity_failures_no_truncate BEFORE TRUNCATE ON public.file_fixity_failures
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.file_fixity_failures ENABLE ALWAYS TRIGGER file_fixity_failures_stamp;
ALTER TABLE public.file_fixity_failures ENABLE ALWAYS TRIGGER file_fixity_failures_append_only;
ALTER TABLE public.file_fixity_failures ENABLE ALWAYS TRIGGER file_fixity_failures_no_truncate;

CREATE TABLE public.file_fixity_progress (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL
    CONSTRAINT file_fixity_progress_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  location text NOT NULL DEFAULT 'primary'
    CONSTRAINT file_fixity_progress_location CHECK (location IN ('primary', 'second')),
  -- Bytes hashed so far: whole 64-byte blocks only.
  done_bytes bigint NOT NULL CONSTRAINT file_fixity_progress_done_range
    CHECK (done_bytes > 0 AND done_bytes <= 1099511627776 AND done_bytes % 64 = 0),
  -- SHA-256's eight working words after `done_bytes`, as 64 hex digits.
  hash_state text NOT NULL CONSTRAINT file_fixity_progress_state_format
    CHECK (hash_state ~ '^[0-9a-f]{64}$'),
  -- The copy's modification time (nanoseconds) and size when the check began.
  copy_stamp text NOT NULL CONSTRAINT file_fixity_progress_stamp_format
    CHECK (copy_stamp ~ '^[0-9]{1,30}:[0-9]{1,15}$'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, sha256, location)
);

-- Every content still held, by any kind of file that keeps one in the store
-- (stored_contents, 0232: record files, accession files, site logos and
-- media, deed form files, EAD originals kept), with when a copy of it was
-- last attached, and its fixity as of now. An attach hashes the copy it
-- finds against the upload (service file-store.ts `inspect`), so the last
-- attach is a check that found it right: a content uploaded again after a
-- failure, or after it was purged and its old row left behind, counts from
-- that upload (independent review). `outcome` and `checked_at` are NULL
-- when no check has been made since the last attach; `good_at` is when it
-- was last known right.
CREATE VIEW public.fixity_contents AS
  WITH held AS (
    SELECT organization_id, sha256, byte_size, created_at AS held_at FROM public.stored_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.accession_files
    UNION ALL
    -- A logo's or picture's set_at moves when its description changes (no
    -- bytes read): its last attach comes from its own log (second review).
    SELECT l.organization_id, l.sha256, l.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_logo_events e
                     WHERE e.organization_id = l.organization_id AND e.sha256 = l.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_logos l
    UNION ALL
    SELECT organization_id, sha256, byte_size::bigint, created_at FROM public.ead_imports
    WHERE in_store
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.deed_form_files
    UNION ALL
    SELECT m.organization_id, m.sha256, m.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_media_events e
                     WHERE e.organization_id = m.organization_id AND e.sha256 = m.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_media m),
  contents AS (
    SELECT organization_id, sha256, max(byte_size) AS byte_size, max(held_at) AS stored_at
    FROM held
    GROUP BY organization_id, sha256)
  SELECT c.organization_id, c.sha256, c.byte_size, c.stored_at,
         CASE WHEN x.checked_at > c.stored_at THEN x.outcome END AS outcome,
         CASE WHEN x.checked_at > c.stored_at THEN x.checked_at END AS checked_at,
         greatest(x.last_ok_at, c.stored_at) AS good_at
  FROM contents c
  LEFT JOIN public.file_fixity x
    ON x.organization_id = c.organization_id AND x.sha256 = c.sha256 AND x.location = 'primary';
