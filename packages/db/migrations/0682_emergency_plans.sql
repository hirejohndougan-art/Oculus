-- Emergency planning (S-627, D-672; core: `@oculus/core/emergency`; service:
-- emergency.ts): each site's emergency plan, and which records and storage
-- places are saved first.
--
-- STAFF ONLY: it says where the most valued things are, and staff's own
-- phone numbers. The public reader (D-080) has no privilege here.
--
-- emergency_plans: one row per saved version of a site's plan, core's
-- EmergencyPlan as `definition`; the newest is the plan. Insert only.
--
-- salvage_priorities: a record's or a storage place's priority (1 is saved
-- first). A record's goes with the record when it is deleted.

CREATE TABLE public.emergency_plans (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE TRIGGER emergency_plans_stamp BEFORE INSERT ON public.emergency_plans
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.emergency_plans ENABLE ALWAYS TRIGGER emergency_plans_stamp;
CREATE TRIGGER emergency_plans_append_only BEFORE UPDATE OR DELETE ON public.emergency_plans
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.emergency_plans ENABLE ALWAYS TRIGGER emergency_plans_append_only;
CREATE TRIGGER emergency_plans_no_truncate BEFORE TRUNCATE ON public.emergency_plans
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.emergency_plans ENABLE ALWAYS TRIGGER emergency_plans_no_truncate;

CREATE TABLE public.salvage_priorities (
  organization_id uuid NOT NULL,
  record_id uuid,
  location_id uuid,
  target_id uuid NOT NULL GENERATED ALWAYS AS (coalesce(record_id, location_id)) STORED,
  priority smallint NOT NULL CHECK (priority BETWEEN 1 AND 3),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, target_id),
  CONSTRAINT salvage_priorities_one CHECK (num_nonnulls(record_id, location_id) = 1),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, location_id)
    REFERENCES public.storage_locations (organization_id, id)
);

CREATE INDEX salvage_priorities_record ON public.salvage_priorities (organization_id, record_id)
  WHERE record_id IS NOT NULL;
CREATE INDEX salvage_priorities_location
  ON public.salvage_priorities (organization_id, location_id) WHERE location_id IS NOT NULL;
