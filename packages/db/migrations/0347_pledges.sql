-- Pledges (T-142d, D-338; core: gifts.ts). Numbered 0347: above main's
-- highest and every number reserved in SPRINT.md at the claim.
--
-- STAFF ONLY, as gifts (0346): the public reader has no privilege here.
--
-- pledges: one agent's promised gift, the core Pledge as `definition`, with
-- a foreign key to the agent's record (an agent with a pledge can't be
-- deleted) and to its fund and campaign. Never deleted (one that won't be
-- paid is cancelled). `version` goes up by one on every update.
--
-- pledge_versions: every pledge saved, written by the trigger below.
--
-- gifts_pledge: the gifts paying a pledge, found by their definition's
-- `pledgeId` (the service checks a gift's pledge is the same giver's, in the
-- same currency). No column or constraint is added to gifts.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.pledges (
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
  CONSTRAINT pledges_identity CHECK (
    definition ->> 'id' = id::text
    AND definition ->> 'organizationId' = organization_id::text
    AND definition ->> 'agentId' = agent_id::text
    AND (definition ->> 'fundKey') IS NOT DISTINCT FROM fund_key
    AND (definition ->> 'campaignKey') IS NOT DISTINCT FROM campaign_key),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id),
  CONSTRAINT pledges_fund FOREIGN KEY (organization_id, fund_kind, fund_key)
    REFERENCES public.gift_designations (organization_id, kind, key),
  CONSTRAINT pledges_campaign FOREIGN KEY (organization_id, campaign_kind, campaign_key)
    REFERENCES public.gift_designations (organization_id, kind, key)
);

CREATE INDEX pledges_agent ON public.pledges (organization_id, agent_id);
CREATE INDEX gifts_pledge ON public.gifts (organization_id, (definition ->> 'pledgeId'))
  WHERE definition ? 'pledgeId';

CREATE TABLE public.pledge_versions (
  organization_id uuid NOT NULL,
  pledge_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, pledge_id, version),
  FOREIGN KEY (organization_id, pledge_id) REFERENCES public.pledges (organization_id, id)
);

-- A pledge: identity, giver and creation never change; the version goes up by
-- exactly one; the change is stamped now.
CREATE FUNCTION public.pledges_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new pledge starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.agent_id <> OLD.agent_id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a pledge''s identity, giver and creation never change' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a pledge''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER pledges_guard BEFORE INSERT OR UPDATE ON public.pledges
  FOR EACH ROW EXECUTE FUNCTION public.pledges_guard();
ALTER TABLE public.pledges ENABLE ALWAYS TRIGGER pledges_guard;

-- The history, from the saved row (as the owner: the writer can't write it).
CREATE FUNCTION public.pledges_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.pledge_versions (organization_id, pledge_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by, NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER pledges_after AFTER INSERT OR UPDATE ON public.pledges
  FOR EACH ROW EXECUTE FUNCTION public.pledges_after();
ALTER TABLE public.pledges ENABLE ALWAYS TRIGGER pledges_after;
