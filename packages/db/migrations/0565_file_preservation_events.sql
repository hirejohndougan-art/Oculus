-- The preservation history (T-144b3, D-545): the events PREMIS 3 asks for,
-- per stored content, that no other log keeps. N17's range (round 3).
--
-- Most of a content's history is already kept, insert-only, where it
-- happened, and is read from there rather than copied (db
-- file-history.ts): an attach (`stored_file_events`, 0039: PREMIS
-- "ingestion"), a virus scan (`file_scan_events`, 0048: "virus check"),
-- every failed fixity check (`file_fixity_failures`, 0544) and each
-- content's last check (`file_fixity`, 0544: "fixity check"; John's answer
-- 3 keeps the last check plus every failure, never a row per check).
--
-- `file_preservation_events` keeps the rest, insert-only:
--   format identification  every reading the format pass saves (0534's
--                          result is replaced in place by a new reading,
--                          so its history lives here), written by the
--                          trigger below, never by hand;
--   replication            a copy made in the second storage location
--                          (T-144b7);
--   migration              a preservation copy made from this content
--                          (T-144b4), `related_sha256` the copy;
--   validation             a check of the content against its format's
--                          rules (an operator-installed JHOVE or veraPDF).
-- `outcome` is PREMIS's: success, failure, or error (couldn't be done).
-- Built as 0536 (renumbered 0565 by train-M3-8) in N17's range while main was at 0545: the merge train
-- renumbers it above main's highest (D-545), as it did 0535 (now 0544).
-- `agent` names who or what did it: `user:<uuid>`, `system:<name>`, or a
-- program and its version as it reports itself (`oculus-signatures 3`,
-- `siegfried 1.11.1 (default.sig)`), printable ASCII. STAFF ONLY: the
-- public reader has no privilege on it.
CREATE TABLE public.file_preservation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_preservation_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  event_type text NOT NULL CONSTRAINT file_preservation_events_type
    CHECK (event_type IN ('format identification', 'replication', 'migration', 'validation')),
  outcome text NOT NULL CONSTRAINT file_preservation_events_outcome
    CHECK (outcome IN ('success', 'failure', 'error')),
  agent text NOT NULL CONSTRAINT file_preservation_events_agent_format
    CHECK (agent ~ '^[ -~]{1,120}$' AND agent = btrim(agent)),
  -- A format reading: what it found (as file_formats holds it).
  format_puid text CONSTRAINT file_preservation_events_puid_format
    CHECK (format_puid ~ '^(x-)?fmt/[0-9]{1,5}$'),
  format_name text CONSTRAINT file_preservation_events_format_name
    CHECK (char_length(format_name) BETWEEN 1 AND 200 AND format_name !~ '[\x01-\x1f\x7f-\x9f]'),
  format_version text CONSTRAINT file_preservation_events_format_version
    CHECK (char_length(format_version) BETWEEN 1 AND 60 AND format_version !~ '[\x01-\x1f\x7f-\x9f]'),
  format_risk text CONSTRAINT file_preservation_events_format_risk
    CHECK (format_risk IN ('preferred', 'acceptable', 'at_risk', 'unidentified')),
  -- A migration's preservation copy, or a replication's place.
  related_sha256 text CONSTRAINT file_preservation_events_related_format
    CHECK (related_sha256 ~ '^[0-9a-f]{64}$'),
  -- What was found, in a few words (a validator's verdict, an error).
  note text CONSTRAINT file_preservation_events_note_format
    CHECK (char_length(note) BETWEEN 1 AND 500 AND note !~ '[\x01-\x09\x0b-\x1f\x7f-\x9f]'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT file_preservation_events_format_shape CHECK (
    (event_type = 'format identification') = (format_name IS NOT NULL AND format_risk IS NOT NULL)
    AND (event_type = 'format identification' OR (format_puid IS NULL AND format_version IS NULL))),
  CONSTRAINT file_preservation_events_related_shape
    CHECK (related_sha256 IS NULL OR event_type IN ('migration', 'replication'))
);

CREATE INDEX file_preservation_events_content
  ON public.file_preservation_events (organization_id, sha256, occurred_at);

-- Every reading already saved becomes the first event of its content's
-- history, at the time it was made (before the stamp below exists).
INSERT INTO public.file_preservation_events
  (organization_id, sha256, event_type, outcome, agent,
   format_puid, format_name, format_version, format_risk, occurred_at)
SELECT organization_id, sha256, 'format identification', 'success',
       coalesce(nullif(btrim(identifier), ''), 'unknown'), puid, name, version, risk, identified_at
FROM public.file_formats
ORDER BY identified_at, organization_id, sha256;

-- Times are the database's clock, never the caller's; rows only grow.
CREATE FUNCTION public.file_preservation_events_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER file_preservation_events_stamp BEFORE INSERT ON public.file_preservation_events
  FOR EACH ROW EXECUTE FUNCTION public.file_preservation_events_stamp();
CREATE TRIGGER file_preservation_events_append_only
  BEFORE UPDATE OR DELETE ON public.file_preservation_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER file_preservation_events_no_truncate
  BEFORE TRUNCATE ON public.file_preservation_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.file_preservation_events ENABLE ALWAYS TRIGGER file_preservation_events_stamp;
ALTER TABLE public.file_preservation_events ENABLE ALWAYS TRIGGER file_preservation_events_append_only;
ALTER TABLE public.file_preservation_events ENABLE ALWAYS TRIGGER file_preservation_events_no_truncate;

-- Each new reading of a content's format (a first result, or the format
-- pass reading it again: 0534's guard moves `identified_at` then, and only
-- then) is an event. Asking for a content to be identified again
-- (`requested_at`) is not. A reading is a success when it ran, whatever it
-- found: "not identified" is its finding (`format_risk`), as PREMIS
-- records an outcome. The identifier is trimmed: 0534 lets it end in a
-- space, `agent` doesn't (independent review).
CREATE FUNCTION public.file_formats_history() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.identified_at IS NOT DISTINCT FROM OLD.identified_at THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.file_preservation_events
    (organization_id, sha256, event_type, outcome, agent,
     format_puid, format_name, format_version, format_risk)
  VALUES (NEW.organization_id, NEW.sha256, 'format identification',
          'success', coalesce(nullif(btrim(NEW.identifier), ''), 'unknown'), NEW.puid, NEW.name, NEW.version, NEW.risk);
  RETURN NULL;
END
$$;

CREATE TRIGGER file_formats_history AFTER INSERT OR UPDATE ON public.file_formats
  FOR EACH ROW EXECUTE FUNCTION public.file_formats_history();
ALTER TABLE public.file_formats ENABLE ALWAYS TRIGGER file_formats_history;
