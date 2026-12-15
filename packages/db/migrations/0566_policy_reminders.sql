-- Renewal reminders for insurance policies, to staff (T-170c2b, D-469; as
-- S-303's membership reminders, 0369). Built as 0558 (given by
-- train-M3-7); renumbered 0566 by train-M3-9, the number train-M3-8 gave N7.
--
-- STAFF ONLY, and behind the Finances permission (D-338): which policies a
-- person reminded the staff about, and when. Insert only: the writer has
-- INSERT and no UPDATE or DELETE, so a batch, once recorded, stays as it
-- was. The note sent and the addresses it went to are never stored. The
-- time is the database's own, stamped by the trigger below.
--
-- A policy's last reminder is the newest batch naming it (the GIN index
-- answers "which batches name these policies").
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.policy_reminders (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sent_by uuid NOT NULL REFERENCES public.users (id),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  policy_ids uuid[] NOT NULL
    CHECK (cardinality(policy_ids) BETWEEN 1 AND 100
           AND array_position(policy_ids, NULL) IS NULL),
  -- How many people were emailed (never who).
  recipients integer NOT NULL CHECK (recipients BETWEEN 1 AND 2000),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX policy_reminders_policies ON public.policy_reminders USING gin (policy_ids);
CREATE INDEX policy_reminders_sent ON public.policy_reminders (organization_id, sent_at);

CREATE FUNCTION public.policy_reminders_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.sent_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER policy_reminders_stamp BEFORE INSERT ON public.policy_reminders
  FOR EACH ROW EXECUTE FUNCTION public.policy_reminders_stamp();
ALTER TABLE public.policy_reminders ENABLE ALWAYS TRIGGER policy_reminders_stamp;
