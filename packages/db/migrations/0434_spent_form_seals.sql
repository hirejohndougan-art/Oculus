-- Spent form seals (S-399, D-400). Numbered 0434, reserved in docs/SPRINT.md.
--
-- A public form's seal (a site form's, D-173; the deed form's, D-150) works
-- for one submission. Until now the spent seals were remembered by the server
-- process alone, so in one-request mode (D-236, the live shared host), where
-- every request is its own process, a seal could be posted again until it ran
-- out (24 hours). Now the service spends a seal here in the same transaction
-- that stores what it carried: two posts of one seal, at once or a day apart,
-- store one submission, and nothing depends on a list in memory.
--
-- spent_form_seals: one row per seal spent: the organization, which form
-- (`site_form`, `deed_form`), and the seal's key (a site form seal's random
-- nonce, 32 hex digits; the deed form's form key, the SHA-256 of its seal,
-- 64). Nothing else: no answers, no address, nothing about the visitor. The
-- writer may only add rows (INSERT, roles.ts); a row never changes. Rows are
-- kept: every one stands beside a stored submission, whose own caps (a
-- site's 100 a day, the deed form's) bound how many there are.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.spent_form_seals (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  form text NOT NULL CHECK (form IN ('site_form', 'deed_form')),
  seal_key text NOT NULL CHECK (seal_key ~ '^([0-9a-f]{32}|[0-9a-f]{64})$'),
  spent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, form, seal_key)
);

CREATE FUNCTION public.spent_form_seals_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A spent seal stays spent.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'spent_form_seals_kept';
END
$$;

CREATE TRIGGER spent_form_seals_kept BEFORE UPDATE OR DELETE ON public.spent_form_seals
  FOR EACH ROW EXECUTE FUNCTION public.spent_form_seals_kept();

ALTER TABLE public.spent_form_seals ENABLE ALWAYS TRIGGER spent_form_seals_kept;
