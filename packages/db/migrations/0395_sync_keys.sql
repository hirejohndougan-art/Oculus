-- Sync keys between installs (T-162c2a, D-361; after D-346 and D-359).
--
-- A key is made by a system manager for one saved set of records (D-353's
-- record_sets, by ID: no foreign key, as a set is its owner's working list
-- and may be deleted; a key whose set is gone reaches nothing). It is shown
-- once and kept here only as the SHA-256 of its secret (32 random bytes, as
-- API keys, 0382). It acts as the system manager who made it, cut down to
-- that set's records, and only while they still may (the service checks at
-- every use). `hint` is its last four characters. It is revoked once, never
-- restored or changed, and never deleted.
--
-- The public reader has no privilege here; the writer may insert keys and
-- set a key's revocation (the guard below allows nothing else). Every
-- trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.sync_keys (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL
    CHECK (length(name) BETWEEN 1 AND 200 AND btrim(name) = name AND name !~ '[\t\n\r]'),
  set_id uuid NOT NULL,
  key_hash text NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  hint text NOT NULL CHECK (hint ~ '^[A-Za-z0-9_-]{4}$'),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_by uuid REFERENCES public.users (id),
  revoked_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT sync_keys_hash_unique UNIQUE (key_hash),
  CONSTRAINT sync_keys_revoked_whole CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE FUNCTION public.sync_keys_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL THEN
      RAISE EXCEPTION 'a new key is not revoked'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sync_keys_new';
    END IF;
    NEW.created_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'sync keys are never deleted'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sync_keys_kept';
  END IF;
  -- An update only revokes, once: nothing else changes, and a revoked key
  -- is never restored.
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
     OR (NEW.organization_id, NEW.id, NEW.name, NEW.set_id, NEW.key_hash, NEW.hint,
         NEW.created_by, NEW.created_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.name, OLD.set_id, OLD.key_hash, OLD.hint,
         OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'a key is only revoked, once'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sync_keys_revoke_only';
  END IF;
  NEW.revoked_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER sync_keys_guard BEFORE INSERT OR UPDATE OR DELETE ON public.sync_keys
  FOR EACH ROW EXECUTE FUNCTION public.sync_keys_guard();
ALTER TABLE public.sync_keys ENABLE ALWAYS TRIGGER sync_keys_guard;
