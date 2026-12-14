-- Format identification (T-144b1, D-543): which format each stored content
-- is, by Oculus's built-in signature table (core file-formats.ts) or an
-- operator-installed Siegfried, with its PRONOM identifier and a risk class
-- for preservation planning. Numbered 0534 from N17's range (round 3).
--
-- Content is stored once per organization and SHA-256 (D-086), so the
-- result belongs to the content, as a scan result does (0048): one row per
-- (organization, sha256), kept when the files naming it are removed (the
-- same bytes uploaded again are known at once). Filled by the background
-- job's format pass, a few hundred contents a pass, never in a request.
--
-- `requested_at`: asked to be identified again ("Identify again", or a
-- newer table); the pass takes these after the contents with no result, and
-- saving a result clears it. Nothing here deletes a result. STAFF ONLY: the
-- public reader has no privilege here.
--
-- `file_format_waits`: a content whose stored copy the pass couldn't read
-- (missing, or not what it should be), and when to try it again (an hour,
-- doubling to a week), so a few broken copies never hold up the rest of the
-- queue (independent review). Dropped when the content is identified. The
-- fixity checks (T-144b2) are what report a missing copy.
CREATE TABLE public.file_formats (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_formats_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- PRONOM's identifier, or NULL when no entry applies.
  puid text CONSTRAINT file_formats_puid_format CHECK (puid ~ '^(x-)?fmt/[0-9]{1,5}$'),
  name text NOT NULL CONSTRAINT file_formats_name_format
    CHECK (char_length(name) BETWEEN 1 AND 200 AND name !~ '[\x01-\x1f\x7f-\x9f]'),
  version text CONSTRAINT file_formats_version_format
    CHECK (char_length(version) BETWEEN 1 AND 60 AND version !~ '[\x01-\x1f\x7f-\x9f]'),
  media_type text NOT NULL CONSTRAINT file_formats_media_type_format
    CHECK (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  risk text NOT NULL CONSTRAINT file_formats_risk
    CHECK (risk IN ('preferred', 'acceptable', 'at_risk', 'unidentified')),
  -- Which identifier and version said so: "oculus-signatures 1",
  -- "siegfried 1.11.2 (default.sig)". Printable ASCII.
  identifier text NOT NULL CONSTRAINT file_formats_identifier_format
    CHECK (identifier ~ '^[ -~]{1,80}$'),
  identified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  requested_at timestamptz,
  PRIMARY KEY (organization_id, sha256),
  CONSTRAINT file_formats_unidentified_shape CHECK (risk <> 'unidentified' OR puid IS NULL)
);

-- The report's counts by risk, and the pass's "identify again" queue.
CREATE INDEX file_formats_risk ON public.file_formats (organization_id, risk);
CREATE INDEX file_formats_requested ON public.file_formats (requested_at)
  WHERE requested_at IS NOT NULL;

-- A result stays with its content, is never removed, and its time is the
-- database's clock. A new result clears a request made before it was read
-- (the pass passes the request time it saw; a later request stays).
CREATE FUNCTION public.file_formats_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'file_formats rows are never removed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_formats_kept';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256) THEN
    RAISE EXCEPTION 'A format result stays with its content.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_formats_fixed_key';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.identified_at := clock_timestamp();
    NEW.requested_at := NULL;
  ELSIF NEW.identifier IS DISTINCT FROM OLD.identifier OR NEW.puid IS DISTINCT FROM OLD.puid
     OR NEW.name IS DISTINCT FROM OLD.name OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.media_type IS DISTINCT FROM OLD.media_type OR NEW.risk IS DISTINCT FROM OLD.risk
     OR NEW.identified_at IS DISTINCT FROM OLD.identified_at THEN
    -- A new reading: stamped now.
    NEW.identified_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER file_formats_guard BEFORE INSERT OR UPDATE OR DELETE ON public.file_formats
  FOR EACH ROW EXECUTE FUNCTION public.file_formats_guard();
CREATE TRIGGER file_formats_no_truncate BEFORE TRUNCATE ON public.file_formats
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.file_formats ENABLE ALWAYS TRIGGER file_formats_guard;
ALTER TABLE public.file_formats ENABLE ALWAYS TRIGGER file_formats_no_truncate;

CREATE TABLE public.file_format_waits (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_format_waits_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL DEFAULT 1 CONSTRAINT file_format_waits_attempts_range
    CHECK (attempts BETWEEN 1 AND 1000000),
  retry_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, sha256)
);
