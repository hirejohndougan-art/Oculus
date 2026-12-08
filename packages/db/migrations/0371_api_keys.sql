-- Read-only API keys for others' projects (T-162b1, D-350). Built as 0353; numbered 0371 at the merge (main moved past each earlier number first).
--
-- A key is made by a system manager for one organization, shown once, and
-- kept here only as the SHA-256 of its secret (the secret is 32 random
-- bytes: a fast hash is enough, as for session tokens). `hint` is its last
-- four characters, so staff can tell keys apart. A key reaches nothing a
-- visitor can't: the public routes only count requests per key instead of
-- per address (`rate_scale` times the per-address limits). It is revoked
-- once, never restored or changed, and never deleted (who made and revoked
-- it stays).
--
-- The public reader has no privilege here; the writer may insert keys and
-- set a key's revocation (the guard below allows nothing else).

CREATE TABLE public.api_keys (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL
    CHECK (length(name) BETWEEN 1 AND 200 AND btrim(name) = name AND name !~ '[\t\n\r]'),
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  hint text NOT NULL CHECK (hint ~ '^[A-Za-z0-9_-]{4}$'),
  rate_scale integer NOT NULL CHECK (rate_scale BETWEEN 1 AND 10),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_by uuid REFERENCES public.users (id),
  revoked_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT api_keys_hash_unique UNIQUE (key_hash),
  CONSTRAINT api_keys_revoked_whole CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE FUNCTION public.api_keys_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'a new key is not revoked'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'api_keys_new';
    END IF;
    NEW.created_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'API keys are never deleted'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'api_keys_kept';
  END IF;
  -- An update only revokes, once: nothing else changes, and a revoked key
  -- is never restored.
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
     OR (NEW.organization_id, NEW.id, NEW.name, NEW.key_hash, NEW.hint, NEW.rate_scale,
         NEW.created_by, NEW.created_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.name, OLD.key_hash, OLD.hint, OLD.rate_scale,
         OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a key is only revoked, once'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'api_keys_revoke_only';
  END IF;
  NEW.revoked_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER api_keys_guard BEFORE INSERT OR UPDATE OR DELETE ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.api_keys_guard();
ALTER TABLE public.api_keys ENABLE ALWAYS TRIGGER api_keys_guard;
