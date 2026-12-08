-- Renewal reminders sent (S-303, D-338): who sent a batch, when, and which
-- memberships it reminded. Numbered 0368 (built as 0362, then 0364; main
-- moved past each first): above main's highest and every number reserved in SPRINT.md.
--
-- STAFF ONLY. Insert only: the writer has INSERT and no UPDATE or DELETE, so
-- a batch, once recorded, stays as it was. The note sent is never stored (it
-- went to the members; Oculus keeps no copy of an email's text). The time is
-- the database's own, stamped by the trigger below.
--
-- A membership's last reminder is the newest batch naming it (the GIN index
-- answers "which batches name these memberships").
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.membership_reminders (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sent_by uuid NOT NULL REFERENCES public.users (id),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  membership_ids uuid[] NOT NULL
    CHECK (cardinality(membership_ids) BETWEEN 1 AND 200
           AND array_position(membership_ids, NULL) IS NULL),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX membership_reminders_memberships
  ON public.membership_reminders USING gin (membership_ids);
CREATE INDEX membership_reminders_sent ON public.membership_reminders (organization_id, sent_at);

CREATE FUNCTION public.membership_reminders_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.sent_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER membership_reminders_stamp BEFORE INSERT ON public.membership_reminders
  FOR EACH ROW EXECUTE FUNCTION public.membership_reminders_stamp();
ALTER TABLE public.membership_reminders ENABLE ALWAYS TRIGGER membership_reminders_stamp;
