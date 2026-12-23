-- Off-site copies in the organization's own S3-compatible storage (S-594,
-- D-781). Off until a system manager turns it on. Apart from the operator's
-- second storage location (D-549, D-630), which is the server's and holds
-- every organization's files: this one is each organization's, and nothing
-- is ever deleted from it unless a person chooses it.
--
-- 1. offsite_settings: where the storage is and the access key's secret,
--    sealed with OCULUS_SECRET_KEY (D-140's sealing) and bound to the
--    organization. `target_id` names the storage: a new address is another
--    storage, whose copies are all still to be made.
CREATE TABLE public.offsite_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  enabled boolean NOT NULL,
  -- The bucket first in the path, an optional folder after it (D-630).
  address text NOT NULL CONSTRAINT offsite_settings_address
    CHECK (address ~ '^https?://[^\s/?#@\\]+(/[A-Za-z0-9._-]+)+$' AND length(address) <= 300),
  region text NOT NULL CONSTRAINT offsite_settings_region CHECK (region ~ '^[a-z0-9-]{1,32}$'),
  key_id text NOT NULL CONSTRAINT offsite_settings_key_id CHECK (key_id ~ '^[A-Za-z0-9._-]{8,128}$'),
  secret_sealed bytea NOT NULL
    CONSTRAINT offsite_settings_secret CHECK (octet_length(secret_sealed) BETWEEN 40 AND 1024),
  secret_hint text NOT NULL CONSTRAINT offsite_settings_hint CHECK (secret_hint ~ '^[!-~]{1,4}$'),
  -- Finished bags too, not only files.
  bags boolean NOT NULL,
  target_id uuid NOT NULL,
  -- A person said the storage marked by another install of this
  -- organization's is this one's now (after a restore): the next pass marks it.
  take_over boolean NOT NULL DEFAULT false,
  version integer NOT NULL CONSTRAINT offsite_settings_version CHECK (version >= 1),
  changed_by text NOT NULL CONSTRAINT offsite_settings_changed_by_format
    CHECK (changed_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 2. offsite_state: what the job last found, apart from the settings so it
--    never changes their version.
CREATE TABLE public.offsite_state (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  looked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- When the storage last answered as it should.
  reached_at timestamptz,
  problem text CONSTRAINT offsite_state_problem CHECK (problem ~ '^[a-z][a-z0-9_]{0,63}$'),
  problem_since timestamptz,
  CONSTRAINT offsite_state_problem_shape CHECK ((problem IS NULL) = (problem_since IS NULL))
);

-- 3. offsite_copies: one row per object in one storage: a file's content or
--    a bag. 'sending' while a run holds it or a large one is part-way
--    (`done_bytes`, SHA-256's state after them, the parts sent); 'waiting'
--    after a failure, until `retry_at`; 'copied' once the storage answered
--    the right size and checksum; 'removed' after a person chose it.
--    Rows are never deleted: they say what was sent where.
CREATE TABLE public.offsite_copies (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  target_id uuid NOT NULL,
  object_key text NOT NULL CONSTRAINT offsite_copies_key
    CHECK (object_key ~ '^[0-9a-f-]{36}/(sha256/[0-9a-f]{2}/[0-9a-f]{64}|bags/oculus-bag-[0-9A-Za-z-]{10,60}\.tar)$'),
  kind text NOT NULL CONSTRAINT offsite_copies_kind CHECK (kind IN ('file', 'bag')),
  -- A file's own; a bag's once all of it was read.
  sha256 text CONSTRAINT offsite_copies_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT offsite_copies_byte_size CHECK (byte_size > 0),
  state text NOT NULL CONSTRAINT offsite_copies_state
    CHECK (state IN ('sending', 'waiting', 'copied', 'removed')),
  done_bytes bigint NOT NULL DEFAULT 0 CONSTRAINT offsite_copies_done
    CHECK (done_bytes >= 0 AND done_bytes % 64 = 0),
  hash_state text CONSTRAINT offsite_copies_hash_state CHECK (hash_state ~ '^[0-9a-f]{64}$'),
  parts integer NOT NULL DEFAULT 0 CONSTRAINT offsite_copies_parts CHECK (parts BETWEEN 0 AND 10000),
  claim_token uuid,
  claimed_until timestamptz NOT NULL DEFAULT '-infinity',
  attempts integer NOT NULL DEFAULT 0 CONSTRAINT offsite_copies_attempts CHECK (attempts >= 0),
  failure text CONSTRAINT offsite_copies_failure CHECK (failure ~ '^[a-z][a-z0-9_]{0,63}$'),
  retry_at timestamptz,
  copied_at timestamptz,
  -- When the storage was last asked about it and answered right.
  checked_at timestamptz,
  removal_asked_by text CONSTRAINT offsite_copies_removal_actor
    CHECK (removal_asked_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  removal_asked_at timestamptz,
  removed_at timestamptz,
  PRIMARY KEY (organization_id, target_id, object_key),
  CONSTRAINT offsite_copies_progress CHECK (
    (done_bytes = 0) = (hash_state IS NULL) AND (done_bytes = 0) = (parts = 0)),
  CONSTRAINT offsite_copies_copied CHECK (
    state <> 'copied' OR (sha256 IS NOT NULL AND copied_at IS NOT NULL AND checked_at IS NOT NULL
                          AND failure IS NULL)),
  CONSTRAINT offsite_copies_waiting CHECK (state <> 'waiting' OR failure IS NOT NULL),
  CONSTRAINT offsite_copies_file CHECK (kind <> 'file' OR sha256 IS NOT NULL),
  CONSTRAINT offsite_copies_removal CHECK (
    (removal_asked_by IS NULL) = (removal_asked_at IS NULL)
    AND (state <> 'removed' OR (removed_at IS NOT NULL AND removal_asked_by IS NOT NULL)))
);

-- The copies looked at again, the longest ago first.
CREATE INDEX offsite_copies_check ON public.offsite_copies (organization_id, target_id, checked_at)
  WHERE state = 'copied';
CREATE INDEX offsite_copies_open ON public.offsite_copies (organization_id, target_id)
  WHERE state <> 'copied' OR removal_asked_at IS NOT NULL;

CREATE FUNCTION public.offsite_copies_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'offsite_copies rows are never removed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'offsite_copies_kept';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.target_id IS DISTINCT FROM OLD.target_id
     OR NEW.object_key IS DISTINCT FROM OLD.object_key OR NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'An off-site copy stays the copy it is.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'offsite_copies_fixed_key';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER offsite_copies_guard BEFORE UPDATE OR DELETE ON public.offsite_copies
  FOR EACH ROW EXECUTE FUNCTION public.offsite_copies_guard();
CREATE TRIGGER offsite_copies_no_truncate BEFORE TRUNCATE ON public.offsite_copies
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.offsite_copies ENABLE ALWAYS TRIGGER offsite_copies_guard;
ALTER TABLE public.offsite_copies ENABLE ALWAYS TRIGGER offsite_copies_no_truncate;

-- 4. offsite_events: who changed the settings or asked for copies to be
--    deleted, and how many. Insert-only.
CREATE TABLE public.offsite_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  kind text NOT NULL CONSTRAINT offsite_events_kind
    CHECK (kind IN ('settings_changed', 'removal_asked')),
  detail text CONSTRAINT offsite_events_detail CHECK (detail ~ '^[a-z][a-z0-9_]{0,63}$'),
  copies integer CONSTRAINT offsite_events_copies CHECK (copies >= 1),
  actor text NOT NULL CONSTRAINT offsite_events_actor_format
    CHECK (actor ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT offsite_events_shape CHECK ((kind = 'removal_asked') = (copies IS NOT NULL))
);
CREATE INDEX offsite_events_organization ON public.offsite_events (organization_id, id);
CREATE TRIGGER offsite_events_append_only BEFORE UPDATE OR DELETE ON public.offsite_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER offsite_events_no_truncate BEFORE TRUNCATE ON public.offsite_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.offsite_events ENABLE ALWAYS TRIGGER offsite_events_append_only;
ALTER TABLE public.offsite_events ENABLE ALWAYS TRIGGER offsite_events_no_truncate;
