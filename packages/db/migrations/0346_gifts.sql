-- Gifts, funds and campaigns (T-142c, D-338; core: gifts.ts). Numbered 0346:
-- above main's highest and every number reserved in SPRINT.md at the claim.
--
-- STAFF ONLY: who gave how much, when and how. The public reader (D-080) has
-- no privilege on any table here, and nothing public reads them. Amounts are
-- shown by the service only to people who hold finances.view (0340).
--
-- gift_designations: the organization's funds and campaigns, keyed by kind
-- and key, the core GiftFund or GiftCampaign as `definition`. Retired, never
-- deleted (the writer has INSERT and UPDATE only); `version` goes up by one
-- on every change.
--
-- gifts: one monetary gift from an agent, the core Gift as `definition`, with
-- a foreign key to the agent's record (an agent with a gift can't be deleted)
-- and to its fund and campaign. Never deleted (one recorded in error is
-- voided). `version` goes up by one on every update.
--
-- gift_versions: every gift saved, with who and when, written by the trigger
-- below (insert only; the writer has no privilege on it).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.gift_designations (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  kind text NOT NULL CHECK (kind IN ('fund', 'campaign')),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, kind, key),
  CONSTRAINT gift_designations_identity CHECK (
    definition ->> 'key' = key AND definition ->> 'organizationId' = organization_id::text)
);

CREATE TABLE public.gifts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  agent_id uuid NOT NULL,
  fund_kind text GENERATED ALWAYS AS ('fund') STORED,
  fund_key text,
  campaign_kind text GENERATED ALWAYS AS ('campaign') STORED,
  campaign_key text,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT gifts_identity CHECK (
    definition ->> 'id' = id::text
    AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'agentId' = agent_id::text
    AND (definition ->> 'fundKey') IS NOT DISTINCT FROM fund_key
    AND (definition ->> 'campaignKey') IS NOT DISTINCT FROM campaign_key),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id),
  CONSTRAINT gifts_fund FOREIGN KEY (organization_id, fund_kind, fund_key)
    REFERENCES public.gift_designations (organization_id, kind, key),
  CONSTRAINT gifts_campaign FOREIGN KEY (organization_id, campaign_kind, campaign_key)
    REFERENCES public.gift_designations (organization_id, kind, key)
);

CREATE INDEX gifts_agent ON public.gifts (organization_id, agent_id);
CREATE INDEX gifts_fund_key ON public.gifts (organization_id, fund_key) WHERE fund_key IS NOT NULL;
CREATE INDEX gifts_campaign_key ON public.gifts (organization_id, campaign_key)
  WHERE campaign_key IS NOT NULL;

CREATE TABLE public.gift_versions (
  organization_id uuid NOT NULL,
  gift_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, gift_id, version),
  FOREIGN KEY (organization_id, gift_id) REFERENCES public.gifts (organization_id, id)
);

-- A fund or campaign: its kind and key never change; the version goes up by
-- exactly one; the change is stamped now.
CREATE FUNCTION public.gift_designations_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new fund or campaign starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.kind <> OLD.kind OR NEW.key <> OLD.key THEN
    RAISE EXCEPTION 'a fund''s or campaign''s key never changes' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a fund''s or campaign''s version goes up by one on every change'
      USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER gift_designations_guard BEFORE INSERT OR UPDATE ON public.gift_designations
  FOR EACH ROW EXECUTE FUNCTION public.gift_designations_guard();
ALTER TABLE public.gift_designations ENABLE ALWAYS TRIGGER gift_designations_guard;

-- A gift: identity, giver and creation never change; the version goes up by
-- exactly one; the change is stamped now.
CREATE FUNCTION public.gifts_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new gift starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.agent_id <> OLD.agent_id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a gift''s identity, giver and creation never change' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a gift''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER gifts_guard BEFORE INSERT OR UPDATE ON public.gifts
  FOR EACH ROW EXECUTE FUNCTION public.gifts_guard();
ALTER TABLE public.gifts ENABLE ALWAYS TRIGGER gifts_guard;

-- The history, from the saved row (as the owner: the writer can't write it).
CREATE FUNCTION public.gifts_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.gift_versions (organization_id, gift_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by, NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER gifts_after AFTER INSERT OR UPDATE ON public.gifts
  FOR EACH ROW EXECUTE FUNCTION public.gifts_after();
ALTER TABLE public.gifts ENABLE ALWAYS TRIGGER gifts_after;
