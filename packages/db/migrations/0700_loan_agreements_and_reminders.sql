-- Loan agreement wording, and reminders that a loan is due back (S-472,
-- D-690; core: loan-agreements.ts). Chat L3's own number (BUILD-LEAN.md).
--
-- loan_agreement_wordings: the organization's own wording for loans out and
-- loans in, each save a new version (the newest is used; with none, core's
-- starter). Insert only: what an earlier agreement was printed from stays
-- readable. A version is one more than the last, checked by the trigger; two
-- saves at once meet the primary key.
--
-- loan_reminders: which loans a person reminded the staff about, and when
-- (as 0566's policy_reminders). Insert only; the note sent and the addresses
-- are never kept.
--
-- STAFF ONLY: the public reader (D-080) has no privilege on either.
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.loan_agreement_wordings (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  version integer NOT NULL CHECK (version >= 1),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, direction, version)
);

CREATE FUNCTION public.loan_agreement_wordings_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.version <> 1 + COALESCE((
    SELECT max(w.version) FROM public.loan_agreement_wordings w
    WHERE w.organization_id = NEW.organization_id AND w.direction = NEW.direction), 0) THEN
    RAISE EXCEPTION 'a loan agreement wording''s version goes up by one on every save'
      USING ERRCODE = '23505';
  END IF;
  NEW.saved_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER loan_agreement_wordings_stamp BEFORE INSERT ON public.loan_agreement_wordings
  FOR EACH ROW EXECUTE FUNCTION public.loan_agreement_wordings_stamp();
ALTER TABLE public.loan_agreement_wordings ENABLE ALWAYS TRIGGER loan_agreement_wordings_stamp;

CREATE TABLE public.loan_reminders (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sent_by uuid NOT NULL REFERENCES public.users (id),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  loan_ids uuid[] NOT NULL
    CHECK (cardinality(loan_ids) BETWEEN 1 AND 100
           AND array_position(loan_ids, NULL) IS NULL),
  -- How many people were emailed (never who).
  recipients integer NOT NULL CHECK (recipients BETWEEN 1 AND 2000),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX loan_reminders_loans ON public.loan_reminders USING gin (loan_ids);

CREATE FUNCTION public.loan_reminders_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.sent_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER loan_reminders_stamp BEFORE INSERT ON public.loan_reminders
  FOR EACH ROW EXECUTE FUNCTION public.loan_reminders_stamp();
ALTER TABLE public.loan_reminders ENABLE ALWAYS TRIGGER loan_reminders_stamp;
