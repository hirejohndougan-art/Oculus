-- The people a site's managers choose to read its item messages (T-196c5,
-- D-474's T-196c5 bullet). Built as 0483 (N8's range); renumbered 0575 by train-M3-11.
--
-- item_message_readers: one row per site and person chosen. A chosen
-- reader may list and read the site's messages from the public about an
-- item (0570), mark them and write the staff note, while they still hold a
-- role on that site (the service checks it on every read, so a reader
-- whose roles there are revoked reads nothing). Only the site's managers
-- and system managers choose readers and delete messages. Who chose them
-- and when is kept. A row goes with its user or its site.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here. The writer
-- may INSERT and DELETE (roles.ts). Every trigger here is ENABLE ALWAYS
-- (D-067).

CREATE TABLE public.item_message_readers (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES public.users (id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, user_id),
  FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id) ON DELETE CASCADE
);

-- The sites a person reads (the record page's count, the admin's menu).
CREATE INDEX item_message_readers_user
  ON public.item_message_readers (organization_id, user_id);

-- A choice is recorded when it is made, and is never changed: remove and add again.
CREATE FUNCTION public.item_message_readers_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A chosen reader is removed and added, never changed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_readers_fixed';
  END IF;
  IF NEW.added_at < now() OR NEW.added_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A reader is chosen when they are chosen.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_readers_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER item_message_readers_check
  BEFORE INSERT OR UPDATE ON public.item_message_readers
  FOR EACH ROW EXECUTE FUNCTION public.item_message_readers_check();

ALTER TABLE public.item_message_readers ENABLE ALWAYS TRIGGER item_message_readers_check;
