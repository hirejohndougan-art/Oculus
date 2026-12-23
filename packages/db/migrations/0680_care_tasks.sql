-- Recurring care (S-555, D-670; core: `@oculus/core/care-tasks`; service:
-- care-tasks.ts): what staff repeat on an object, a unit, a container or a
-- storage place, when each is next due, and every time it was done.
--
-- STAFF ONLY: a care task says what is fragile and who looks after it. The
-- public reader (D-080) has no privilege here and nothing public reads it.
--
-- care_tasks: a task on a record belongs to the record's home site, wherever
-- the record goes; one on a storage place (every site's, 0047) names the
-- site that looks after it. Changed, never deleted: one no longer done is
-- stopped, its history kept.
--
-- care_done: one row each time a task was done, with the condition check
-- (0119) or treatment (0476) it wrote. Insert only.
--
-- care_reminders: batches of email reminders to staff, as 0566's: what was
-- due and how many people were told, never who, nor the note. Insert only.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.care_tasks (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid,
  location_id uuid,
  site_id uuid,
  what text NOT NULL CHECK (char_length(what) BETWEEN 1 AND 200),
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 2000),
  every_months integer NOT NULL CHECK (every_months BETWEEN 1 AND 120),
  next_due date NOT NULL,
  assignee_id uuid REFERENCES public.users (id),
  stopped boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT care_tasks_target CHECK (
    (record_id IS NOT NULL AND location_id IS NULL AND site_id IS NULL)
    OR (record_id IS NULL AND location_id IS NOT NULL AND site_id IS NOT NULL)),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, location_id)
    REFERENCES public.storage_locations (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX care_tasks_due ON public.care_tasks (organization_id, next_due) WHERE NOT stopped;
CREATE INDEX care_tasks_record ON public.care_tasks (organization_id, record_id)
  WHERE record_id IS NOT NULL;
CREATE INDEX care_tasks_location ON public.care_tasks (organization_id, location_id)
  WHERE location_id IS NOT NULL;

CREATE FUNCTION public.care_tasks_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'A care task is never deleted: stop it instead.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'care_tasks_kept';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    NEW.created_at := clock_timestamp();
    NEW.changed_at := NEW.created_at;
    NEW.changed_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.record_id, NEW.location_id, NEW.site_id,
      NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.record_id, OLD.location_id, OLD.site_id,
      OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'A care task stays with what it is for and who made it.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'care_tasks_kept';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each change of a care task adds 1 to its version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'care_tasks_kept';
  END IF;
  NEW.changed_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER care_tasks_guard BEFORE INSERT OR UPDATE OR DELETE ON public.care_tasks
  FOR EACH ROW EXECUTE FUNCTION public.care_tasks_guard();
ALTER TABLE public.care_tasks ENABLE ALWAYS TRIGGER care_tasks_guard;
CREATE TRIGGER care_tasks_no_truncate BEFORE TRUNCATE ON public.care_tasks
  FOR EACH STATEMENT EXECUTE FUNCTION public.care_tasks_guard();
ALTER TABLE public.care_tasks ENABLE ALWAYS TRIGGER care_tasks_no_truncate;

CREATE TABLE public.care_done (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  task_id uuid NOT NULL,
  done_on date NOT NULL,
  -- What it was due, and what it became.
  was_due date NOT NULL,
  next_due date NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  condition_check_id uuid,
  treatment_id uuid,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT care_done_one_entry CHECK (num_nonnulls(condition_check_id, treatment_id) <= 1),
  FOREIGN KEY (organization_id, task_id) REFERENCES public.care_tasks (organization_id, id),
  FOREIGN KEY (organization_id, condition_check_id)
    REFERENCES public.condition_checks (organization_id, id)
);

CREATE INDEX care_done_task ON public.care_done (organization_id, task_id, done_on DESC);

CREATE TABLE public.care_reminders (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sent_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- What was due: care tasks' IDs (and, from S-632, records whose condition check was due).
  item_ids uuid[] NOT NULL
    CHECK (cardinality(item_ids) BETWEEN 1 AND 100 AND array_position(item_ids, NULL) IS NULL),
  recipients integer NOT NULL CHECK (recipients BETWEEN 1 AND 2000),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX care_reminders_items ON public.care_reminders USING gin (item_ids);

CREATE FUNCTION public.care_log_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER care_done_stamp BEFORE INSERT ON public.care_done
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.care_done ENABLE ALWAYS TRIGGER care_done_stamp;
CREATE TRIGGER care_done_append_only BEFORE UPDATE OR DELETE ON public.care_done
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.care_done ENABLE ALWAYS TRIGGER care_done_append_only;
CREATE TRIGGER care_done_no_truncate BEFORE TRUNCATE ON public.care_done
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.care_done ENABLE ALWAYS TRIGGER care_done_no_truncate;

CREATE TRIGGER care_reminders_stamp BEFORE INSERT ON public.care_reminders
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.care_reminders ENABLE ALWAYS TRIGGER care_reminders_stamp;
CREATE TRIGGER care_reminders_append_only BEFORE UPDATE OR DELETE ON public.care_reminders
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.care_reminders ENABLE ALWAYS TRIGGER care_reminders_append_only;
CREATE TRIGGER care_reminders_no_truncate BEFORE TRUNCATE ON public.care_reminders
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.care_reminders ENABLE ALWAYS TRIGGER care_reminders_no_truncate;
