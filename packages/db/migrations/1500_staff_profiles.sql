-- Each signed-in person's profile for the people they work with (S-3170,
-- D-1500; core: `@oculus/core/staff-profile`; service: staff-directory.ts).
--
-- Not 0824's personnel_profiles, which is what a site tells the public.
-- Nothing here is public: no function gives the public reader any of it.
--
-- One row for a person in an organization, made the first time they save or
-- say "later" (`details` then empty, `filled` false). The photo is a small
-- JPEG, at most 300 KB, kept here so a backup of the database holds it;
-- `photo_mark` changes with it, for the browser's cache.
-- staff_profile_events: the change log, append-only: who changed whose.

CREATE TABLE public.staff_profiles (
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  filled boolean NOT NULL,
  details jsonb NOT NULL CONSTRAINT staff_profiles_details CHECK (jsonb_typeof(details) = 'object'),
  photo bytea CONSTRAINT staff_profiles_photo CHECK (octet_length(photo) BETWEEN 100 AND 307200),
  photo_mark uuid,
  version integer NOT NULL CONSTRAINT staff_profiles_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, user_id),
  CONSTRAINT staff_profiles_photo_mark CHECK ((photo IS NULL) = (photo_mark IS NULL)),
  -- An account, not a membership: a system manager need not be a member (D-072).
  FOREIGN KEY (user_id) REFERENCES public.users (id),
  FOREIGN KEY (organization_id) REFERENCES public.organizations (id)
);

CREATE TABLE public.staff_profile_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id),
  action text NOT NULL CONSTRAINT staff_profile_events_action
    CHECK (action IN ('changed', 'renamed', 'photo', 'photo_removed')),
  -- The name before a change of name; empty for the others.
  former_name text NOT NULL DEFAULT '',
  actor_id uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id) REFERENCES public.organizations (id)
);

CREATE INDEX staff_profile_events_time
  ON public.staff_profile_events (organization_id, recorded_at DESC, id DESC);

CREATE TRIGGER staff_profile_events_stamp BEFORE INSERT ON public.staff_profile_events
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.staff_profile_events ENABLE ALWAYS TRIGGER staff_profile_events_stamp;
CREATE TRIGGER staff_profile_events_append_only BEFORE UPDATE OR DELETE ON public.staff_profile_events
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_profile_events ENABLE ALWAYS TRIGGER staff_profile_events_append_only;
CREATE TRIGGER staff_profile_events_no_truncate BEFORE TRUNCATE ON public.staff_profile_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_profile_events ENABLE ALWAYS TRIGGER staff_profile_events_no_truncate;
