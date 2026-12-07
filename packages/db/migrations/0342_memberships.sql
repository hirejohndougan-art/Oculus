-- Membership levels and memberships (T-142b, D-338; core: memberships.ts). Numbered 0342
-- (built as 0333, then 0335 and 0340): above main's highest and every number reserved in SPRINT.md.
--
-- STAFF ONLY: who is a member, at what level and since when, and the dues.
-- The public reader (D-080) has no privilege on any table here, and nothing
-- public reads them. Dues are amounts of money: the service shows them only
-- to people who hold finances.view (0332).
--
-- membership_levels: the organization's kinds of membership, the core
-- MembershipLevel as `definition`, keyed by its key. Changed by system
-- managers (the service checks); a level no longer offered is retired, never
-- deleted (the writer has INSERT and UPDATE only), so memberships naming it
-- still read. `version` goes up by one on every change.
--
-- memberships: one agent's membership at a level, the core Membership as
-- `definition`, with a foreign key to the agent's record: an agent with a
-- membership can't be deleted (record deletion says so first). Never deleted
-- (one that ended is lapsed or cancelled). `version` goes up by one on every
-- update; who made and last changed it, and when, are stamped here.
--
-- membership_level_versions, membership_versions: every definition saved,
-- with who and when, written by the triggers below (insert only; the writer
-- has no privilege on them).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.membership_levels (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, key),
  CONSTRAINT membership_levels_identity CHECK (
    definition ->> 'key' = key AND definition ->> 'organizationId' = organization_id::text)
);

CREATE TABLE public.memberships (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  agent_id uuid NOT NULL,
  level_key text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT memberships_identity CHECK (
    definition ->> 'id' = id::text
    AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'agentId' = agent_id::text
    AND definition ->> 'levelKey' = level_key),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, level_key) REFERENCES public.membership_levels (organization_id, key)
);

CREATE INDEX memberships_agent ON public.memberships (organization_id, agent_id);
CREATE INDEX memberships_level ON public.memberships (organization_id, level_key);

CREATE TABLE public.membership_level_versions (
  organization_id uuid NOT NULL,
  level_key text NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, level_key, version),
  FOREIGN KEY (organization_id, level_key) REFERENCES public.membership_levels (organization_id, key)
);

CREATE TABLE public.membership_versions (
  organization_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, membership_id, version),
  FOREIGN KEY (organization_id, membership_id) REFERENCES public.memberships (organization_id, id)
);

-- A level: its key never changes; the version goes up by exactly one; the
-- change is stamped now.
CREATE FUNCTION public.membership_levels_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new membership level starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.key <> OLD.key THEN
    RAISE EXCEPTION 'a membership level''s key never changes' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a membership level''s version goes up by one on every change'
      USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER membership_levels_guard BEFORE INSERT OR UPDATE ON public.membership_levels
  FOR EACH ROW EXECUTE FUNCTION public.membership_levels_guard();
ALTER TABLE public.membership_levels ENABLE ALWAYS TRIGGER membership_levels_guard;

-- A membership: identity, agent and creation never change; the version goes
-- up by exactly one; the change is stamped now.
CREATE FUNCTION public.memberships_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new membership starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.agent_id <> OLD.agent_id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a membership''s identity, member and creation never change'
      USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a membership''s version goes up by one on every change'
      USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER memberships_guard BEFORE INSERT OR UPDATE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.memberships_guard();
ALTER TABLE public.memberships ENABLE ALWAYS TRIGGER memberships_guard;

-- The history, from the saved rows (as the owner: the writer can't write
-- either table itself).
CREATE FUNCTION public.membership_levels_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.membership_level_versions
    (organization_id, level_key, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.key, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER membership_levels_after AFTER INSERT OR UPDATE ON public.membership_levels
  FOR EACH ROW EXECUTE FUNCTION public.membership_levels_after();
ALTER TABLE public.membership_levels ENABLE ALWAYS TRIGGER membership_levels_after;

CREATE FUNCTION public.memberships_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.membership_versions
    (organization_id, membership_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER memberships_after AFTER INSERT OR UPDATE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.memberships_after();
ALTER TABLE public.memberships ENABLE ALWAYS TRIGGER memberships_after;
