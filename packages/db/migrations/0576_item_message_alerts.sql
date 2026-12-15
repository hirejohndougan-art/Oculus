-- The email to a site's managers when messages from the public arrive
-- (T-196c3, D-474's T-196c3 bullet). Built as 0484 (N8's range);
-- renumbered 0576 by train-M3-11.
--
-- item_message_alerts: one row per site that has ever set it. `email_managers`
-- is the site's setting (off by default: a site with no row sends nothing),
-- with who set it and when. The background job (every minute, as the
-- two-step alerts) emails the site's managers about messages received after
-- `notified_through`: at once when one of them is urgent, otherwise at most
-- once an hour (`last_sent_at`), so a burst sends one email. The email never
-- holds a message's text or the sender's details: only the kinds, the items'
-- titles and a link to the Item messages screen. The job moves
-- `notified_through` forward before it sends, under the row's lock and only
-- from the value it read, so two processes never send the same email.
-- Turning the setting on starts `notified_through` at that moment: messages
-- already there are not emailed.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here. The writer
-- may INSERT and UPDATE (roles.ts). Every trigger here is ENABLE ALWAYS
-- (D-067).

CREATE TABLE public.item_message_alerts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  email_managers boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  notified_through timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_sent_at timestamptz,
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id) ON DELETE CASCADE
);

-- The job's look: the sites that email.
CREATE INDEX item_message_alerts_on
  ON public.item_message_alerts (organization_id, site_id) WHERE email_managers;

-- What was emailed only moves forward.
CREATE FUNCTION public.item_message_alerts_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A site''s alert setting stays the site''s.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_alerts_site';
    END IF;
    IF NEW.notified_through < OLD.notified_through
       OR NEW.last_sent_at < OLD.last_sent_at
       OR (OLD.last_sent_at IS NOT NULL AND NEW.last_sent_at IS NULL) THEN
      RAISE EXCEPTION 'What was emailed only moves forward.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_alerts_forward';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER item_message_alerts_check
  BEFORE UPDATE ON public.item_message_alerts
  FOR EACH ROW EXECUTE FUNCTION public.item_message_alerts_check();

ALTER TABLE public.item_message_alerts ENABLE ALWAYS TRIGGER item_message_alerts_check;
