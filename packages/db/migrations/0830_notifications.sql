-- Staff notifications (T-202a, D-820; core: notifications.ts).
--
-- Most notifications are worked out when they are read, from the rows they
-- are about, so nothing here can fall out of step with them. Kept here is
-- only what no other table says:
--
-- 1. notification_events: something that happened to one person's work and
--    is told to that person only (`user_id`). It names the record or site,
--    never their titles or anything private: what the person may see is
--    checked when it is read. Pruned by the hourly cleanup.
-- 2. notification_marks: what one person did with one notification: read or
--    cleared at a level, snoozed until a time. Theirs alone; it changes
--    neither the thing itself nor anyone else's list.
-- 3. notification_people: the groups a person turned off, and their last
--    count, kept a few minutes so a page load costs one small read
--    (`counted_for`: a hash of the access it was counted with, so a changed
--    role counts again at once; `changes` rises with every change of theirs,
--    so a count begun before one is never saved after it).
--
-- STAFF ONLY: nothing public reads these.

CREATE TABLE public.notification_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  kind text NOT NULL CONSTRAINT notification_events_kind_shape CHECK (kind ~ '^[a-z][a-z_]{0,39}$'),
  site_id uuid,
  -- No foreign key: a deleted record's event is dropped when it is read.
  record_id uuid,
  detail text CONSTRAINT notification_events_detail_shape CHECK (detail ~ '^[a-z][a-z_]{0,39}$'),
  amount integer CONSTRAINT notification_events_amount_range CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);
CREATE INDEX notification_events_mine
  ON public.notification_events (organization_id, user_id, created_at DESC);
CREATE INDEX notification_events_old ON public.notification_events (created_at);

CREATE TABLE public.notification_marks (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  key text NOT NULL CONSTRAINT notification_marks_key_shape
    CHECK (key ~ '^[a-z][a-z_]{0,39}:[A-Za-z0-9._:-]{1,120}$'),
  read_level bigint CONSTRAINT notification_marks_read_range CHECK (read_level >= 0),
  cleared_level bigint CONSTRAINT notification_marks_cleared_range CHECK (cleared_level >= 0),
  snoozed_until timestamptz,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, user_id, key)
);
CREATE INDEX notification_marks_old ON public.notification_marks (changed_at);

CREATE TABLE public.notification_people (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  muted text[] NOT NULL DEFAULT '{}' CONSTRAINT notification_people_muted_shape
    CHECK (array_position(muted, NULL) IS NULL AND cardinality(muted) <= 20),
  changes integer NOT NULL DEFAULT 0,
  unread integer CONSTRAINT notification_people_unread_range CHECK (unread >= 0),
  -- The urgent ones in the bell, as the banner shows them.
  urgent jsonb CONSTRAINT notification_people_urgent_shape
    CHECK (jsonb_typeof(urgent) = 'array' AND octet_length(urgent::text) <= 20000),
  counted_for text CONSTRAINT notification_people_counted_for_shape
    CHECK (counted_for ~ '^[0-9a-f]{64}$'),
  counted_until timestamptz,
  PRIMARY KEY (organization_id, user_id),
  CONSTRAINT notification_people_counted_whole CHECK (
    (unread IS NULL) = (counted_until IS NULL) AND (urgent IS NULL) = (counted_until IS NULL)
    AND (counted_for IS NULL) = (counted_until IS NULL))
);
