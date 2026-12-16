-- NAGPRA consents (T-171b2, D-603; core: `@oculus/core/nagpra`).
--
-- record_nagpra_consents: a consent the consulting parties gave for a marked
-- record (43 CFR 10.1(d): free, prior and informed consent before
-- exhibition, access or research), recorded by staff with nagpra.edit: who
-- gave it, the day, what it allows (exhibition, loan, access, research,
-- photography), its conditions and its last day. A consent is evidence: it
-- is never changed or deleted. A mistake is withdrawn (who, when, why, set
-- once) and a new one recorded, so the table is its own log. No foreign key
-- to the record: consents outlive it, as record_nagpra_events do.
--
-- Until a consent in force allows a use, the service refuses that use for a
-- marked record (an exhibition, an outgoing loan); with no mark, no consent
-- is needed. Nothing here makes a marked record public (D-602).

CREATE TABLE public.record_nagpra_consents (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  parties text[] NOT NULL
    CHECK (cardinality(parties) BETWEEN 1 AND 20
           AND array_position(parties, NULL) IS NULL
           AND array_ndims(parties) = 1),
  given_on date NOT NULL,
  uses text[] NOT NULL
    CHECK (cardinality(uses) >= 1
           AND array_position(uses, NULL) IS NULL
           AND uses <@ ARRAY['exhibition', 'loan', 'access', 'research', 'photography']::text[]),
  conditions text NOT NULL DEFAULT '' CHECK (char_length(conditions) <= 4000),
  ends_on date CHECK (ends_on IS NULL OR ends_on >= given_on),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  withdrawn_at timestamptz,
  withdrawn_by uuid REFERENCES public.users (id),
  withdrawn_reason text CHECK (char_length(withdrawn_reason) BETWEEN 1 AND 1000),
  CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL)
         AND (withdrawn_at IS NULL) = (withdrawn_reason IS NULL)),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX record_nagpra_consents_record
  ON public.record_nagpra_consents (organization_id, record_id, given_on DESC);

-- A consent is never changed but to withdraw it, once; never deleted or
-- emptied. No foreign key to the organization either, as 0595's log.
CREATE FUNCTION public.record_nagpra_consents_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.withdrawn_at IS NOT NULL THEN
      RAISE EXCEPTION 'A consent is recorded before it is withdrawn.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_nagpra_consents_kept';
    END IF;
    -- Evidence is dated when it is recorded, never back-dated.
    NEW.recorded_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A consent is never deleted: withdraw it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_nagpra_consents_kept';
  END IF;
  IF OLD.withdrawn_at IS NOT NULL
     OR NEW.withdrawn_at IS NULL
     OR (NEW.organization_id, NEW.id, NEW.record_id, NEW.parties, NEW.given_on, NEW.uses,
         NEW.conditions, NEW.ends_on, NEW.recorded_by, NEW.recorded_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.record_id, OLD.parties, OLD.given_on, OLD.uses,
         OLD.conditions, OLD.ends_on, OLD.recorded_by, OLD.recorded_at)
     OR NEW.withdrawn_at < now() OR NEW.withdrawn_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A consent is never changed: withdraw it, once, and record a new one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_nagpra_consents_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_nagpra_consents_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.record_nagpra_consents
  FOR EACH ROW EXECUTE FUNCTION public.record_nagpra_consents_guard();

CREATE FUNCTION public.record_nagpra_consents_no_truncate() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Consents are never emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'record_nagpra_consents_kept';
END
$$;

CREATE TRIGGER record_nagpra_consents_no_truncate
  BEFORE TRUNCATE ON public.record_nagpra_consents
  FOR EACH STATEMENT EXECUTE FUNCTION public.record_nagpra_consents_no_truncate();

ALTER TABLE public.record_nagpra_consents ENABLE ALWAYS TRIGGER record_nagpra_consents_guard;
ALTER TABLE public.record_nagpra_consents ENABLE ALWAYS TRIGGER record_nagpra_consents_no_truncate;
