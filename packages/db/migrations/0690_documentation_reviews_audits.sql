-- Documentation plans, collections reviews and audits (S-633, D-680; core:
-- `@oculus/core/documentation`; service: documentation.ts): Spectrum's
-- procedures 9, 20 and 21, paraphrased; none of its text is copied.
--
-- STAFF ONLY: they say what is missing, wrong or might be disposed of. The
-- public reader (D-080) has no privilege here and nothing public reads them.
--
-- Records are named without a foreign key, as inventories name them (0585):
-- a finished review or audit keeps its lines after a record is deleted.
--
-- documentation_plans, documentation_projects: changed, never deleted (a
-- plan is closed, a project dropped).
--
-- collection_reviews: the method and criteria; collection_review_results:
-- one row each time a record is scored, the latest one counting. Insert only.
--
-- collection_audits: what is checked and how the sample was taken;
-- collection_audit_checks: one line per sampled record. `done_by` keeps who
-- did the work being checked, read when it was checked, and the database
-- refuses a checker who is one of them. A discrepancy stays open until it is
-- marked fixed, also after the audit is finished.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.documentation_plans (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  objectives text NOT NULL DEFAULT '' CHECK (char_length(objectives) <= 5000),
  starts_on date NOT NULL,
  ends_on date CHECK (ends_on >= starts_on),
  closed boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX documentation_plans_site ON public.documentation_plans (organization_id, site_id);

CREATE TABLE public.documentation_projects (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  plan_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  procedure text NOT NULL CHECK (procedure ~ '^[a-z][a-z_]{1,39}$'),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  -- The backlog it works on, how many there were when that was chosen, and
  -- the number to come down to. Without one, `target` is how many to do and
  -- `done_count` how many are done, entered by hand.
  measure text CHECK (measure ~ '^[a-z][a-z_]{1,39}$'),
  start_count integer NOT NULL DEFAULT 0 CHECK (start_count >= 0),
  target integer NOT NULL DEFAULT 0 CHECK (target BETWEEN 0 AND 10000000),
  done_count integer NOT NULL DEFAULT 0 CHECK (done_count BETWEEN 0 AND 10000000),
  owner_id uuid REFERENCES public.users (id),
  due_on date,
  state text NOT NULL DEFAULT 'planned'
    CHECK (state IN ('planned', 'under_way', 'done', 'dropped')),
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, plan_id)
    REFERENCES public.documentation_plans (organization_id, id)
);

CREATE INDEX documentation_projects_plan
  ON public.documentation_projects (organization_id, plan_id);

CREATE TABLE public.collection_reviews (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  method text NOT NULL CHECK (char_length(method) BETWEEN 1 AND 5000),
  -- [{ "label": "…", "max": 5 }, …]: what each record is scored on.
  criteria jsonb NOT NULL
    CHECK (jsonb_typeof(criteria) = 'array' AND jsonb_array_length(criteria) BETWEEN 1 AND 12),
  starts_on date NOT NULL,
  recommendations text NOT NULL DEFAULT '' CHECK (char_length(recommendations) <= 5000),
  finished_on date CHECK (finished_on >= starts_on),
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX collection_reviews_site ON public.collection_reviews (organization_id, site_id);

CREATE TABLE public.collection_review_results (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  review_id uuid NOT NULL,
  record_id uuid NOT NULL,
  -- One whole number per criterion, in the review's order.
  scores integer[] NOT NULL
    CHECK (cardinality(scores) BETWEEN 1 AND 12 AND array_position(scores, NULL) IS NULL),
  recommendation text NOT NULL CHECK (recommendation IN ('keep', 'conserve', 'deaccession')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  reviewed_on date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, review_id)
    REFERENCES public.collection_reviews (organization_id, id)
);

CREATE INDEX collection_review_results_record
  ON public.collection_review_results (organization_id, review_id, record_id, recorded_at DESC);

CREATE TABLE public.collection_audits (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  -- Whose work is checked: the catalog entry, the location, the accession or the condition check.
  area text NOT NULL CHECK (area IN ('catalog', 'location', 'accession', 'condition')),
  scope text NOT NULL CHECK (char_length(scope) BETWEEN 1 AND 2000),
  -- How the sample was taken: at random, or chosen by hand.
  sample text NOT NULL CHECK (sample IN ('random', 'chosen')),
  -- How many records it was taken from, for a random one.
  sampled_from integer CHECK (sampled_from >= 1),
  findings text NOT NULL DEFAULT '' CHECK (char_length(findings) <= 5000),
  finished_on date,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT collection_audits_random CHECK ((sample = 'random') = (sampled_from IS NOT NULL))
);

CREATE INDEX collection_audits_site ON public.collection_audits (organization_id, site_id);

CREATE TABLE public.collection_audit_checks (
  organization_id uuid NOT NULL,
  audit_id uuid NOT NULL,
  record_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 1),
  outcome text NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'right', 'discrepancy')),
  finding text NOT NULL DEFAULT '' CHECK (char_length(finding) <= 2000),
  done_by uuid[] NOT NULL DEFAULT '{}',
  checked_by uuid REFERENCES public.users (id),
  checked_at timestamptz,
  fix text NOT NULL DEFAULT '' CHECK (char_length(fix) <= 2000),
  fixed_on date,
  fixed_by uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, audit_id, record_id),
  FOREIGN KEY (organization_id, audit_id)
    REFERENCES public.collection_audits (organization_id, id),
  CONSTRAINT collection_audit_checks_checked CHECK (
    (outcome = 'pending') = (checked_by IS NULL) AND (checked_by IS NULL) = (checked_at IS NULL)),
  CONSTRAINT collection_audit_checks_finding CHECK ((outcome = 'discrepancy') = (finding <> '')),
  CONSTRAINT collection_audit_checks_not_own_work CHECK (
    checked_by IS NULL OR NOT (checked_by = ANY (done_by))),
  CONSTRAINT collection_audit_checks_fixed CHECK (
    (fixed_on IS NULL) = (fixed_by IS NULL) AND (fixed_on IS NULL OR outcome = 'discrepancy')
    AND (fixed_on IS NOT NULL OR fix = ''))
);

-- Plans, projects, reviews and audits: never deleted, kept where they were
-- made, each change adding 1 to the version.
CREATE FUNCTION public.documentation_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  was jsonb;
  now_is jsonb;
  fixed text[] := ARRAY['organization_id', 'id', 'site_id', 'plan_id', 'area', 'sample',
                        'sampled_from', 'created_by', 'created_at'];
  k text;
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Plans, reviews and audits are never deleted: close or finish them instead.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_kept';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
    NEW.created_at := clock_timestamp();
    NEW.changed_at := NEW.created_at;
    NEW.changed_by := NEW.created_by;
    RETURN NEW;
  END IF;
  was := to_jsonb(OLD);
  now_is := to_jsonb(NEW);
  FOREACH k IN ARRAY fixed LOOP
    IF was -> k IS DISTINCT FROM now_is -> k THEN
      RAISE EXCEPTION 'What a plan, review or audit is of, and who made it, stay.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_kept';
    END IF;
  END LOOP;
  IF was ->> 'finished_on' IS NOT NULL THEN
    RAISE EXCEPTION 'A finished review or audit is kept as it was.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_finished';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each change adds 1 to the version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_kept';
  END IF;
  NEW.changed_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER documentation_plans_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.documentation_plans
  FOR EACH ROW EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.documentation_plans ENABLE ALWAYS TRIGGER documentation_plans_guard;
CREATE TRIGGER documentation_plans_no_truncate BEFORE TRUNCATE ON public.documentation_plans
  FOR EACH STATEMENT EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.documentation_plans ENABLE ALWAYS TRIGGER documentation_plans_no_truncate;

CREATE TRIGGER documentation_projects_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.documentation_projects
  FOR EACH ROW EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.documentation_projects ENABLE ALWAYS TRIGGER documentation_projects_guard;
CREATE TRIGGER documentation_projects_no_truncate BEFORE TRUNCATE ON public.documentation_projects
  FOR EACH STATEMENT EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.documentation_projects ENABLE ALWAYS TRIGGER documentation_projects_no_truncate;

CREATE TRIGGER collection_reviews_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.collection_reviews
  FOR EACH ROW EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.collection_reviews ENABLE ALWAYS TRIGGER collection_reviews_guard;
CREATE TRIGGER collection_reviews_no_truncate BEFORE TRUNCATE ON public.collection_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.collection_reviews ENABLE ALWAYS TRIGGER collection_reviews_no_truncate;

CREATE TRIGGER collection_audits_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.collection_audits
  FOR EACH ROW EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.collection_audits ENABLE ALWAYS TRIGGER collection_audits_guard;
CREATE TRIGGER collection_audits_no_truncate BEFORE TRUNCATE ON public.collection_audits
  FOR EACH STATEMENT EXECUTE FUNCTION public.documentation_guard();
ALTER TABLE public.collection_audits ENABLE ALWAYS TRIGGER collection_audits_no_truncate;

-- A result: only ever added, to a review that isn't finished, one score a criterion.
CREATE FUNCTION public.collection_review_results_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  review public.collection_reviews;
BEGIN
  SELECT * INTO review FROM public.collection_reviews v
  WHERE v.organization_id = NEW.organization_id AND v.id = NEW.review_id
  FOR SHARE;
  IF review.finished_on IS NOT NULL THEN
    RAISE EXCEPTION 'A finished review is kept as it was.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_finished';
  END IF;
  IF review.id IS NOT NULL
     AND cardinality(NEW.scores) <> jsonb_array_length(review.criteria) THEN
    RAISE EXCEPTION 'A result has one score for each of the review''s criteria.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'collection_review_results_scores';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_review_results_guard BEFORE INSERT ON public.collection_review_results
  FOR EACH ROW EXECUTE FUNCTION public.collection_review_results_guard();
ALTER TABLE public.collection_review_results
  ENABLE ALWAYS TRIGGER collection_review_results_guard;
CREATE TRIGGER collection_review_results_append_only
  BEFORE UPDATE OR DELETE ON public.collection_review_results
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.collection_review_results
  ENABLE ALWAYS TRIGGER collection_review_results_append_only;
CREATE TRIGGER collection_review_results_no_truncate
  BEFORE TRUNCATE ON public.collection_review_results
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.collection_review_results
  ENABLE ALWAYS TRIGGER collection_review_results_no_truncate;

-- A sampled record's line: never deleted. While the audit is open it is
-- checked; once finished only a discrepancy's fix is written, once.
CREATE FUNCTION public.collection_audit_checks_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  finished boolean;
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'An audit''s sample is never deleted.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_kept';
  END IF;
  SELECT a.finished_on IS NOT NULL INTO finished FROM public.collection_audits a
  WHERE a.organization_id = NEW.organization_id AND a.id = NEW.audit_id
  FOR SHARE;
  IF TG_OP = 'INSERT' THEN
    IF finished THEN
      RAISE EXCEPTION 'A finished audit is kept as it was.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_finished';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.audit_id, NEW.record_id, NEW.position)
     IS DISTINCT FROM (OLD.organization_id, OLD.audit_id, OLD.record_id, OLD.position)
     OR OLD.fixed_on IS NOT NULL THEN
    RAISE EXCEPTION 'A sampled record stays in its audit, and a fix once written stays.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_kept';
  END IF;
  IF (NEW.outcome, NEW.finding, NEW.done_by, NEW.checked_by, NEW.checked_at)
     IS DISTINCT FROM (OLD.outcome, OLD.finding, OLD.done_by, OLD.checked_by, OLD.checked_at)
     AND finished THEN
    RAISE EXCEPTION 'A finished audit is kept as it was.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'documentation_finished';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_audit_checks_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.collection_audit_checks
  FOR EACH ROW EXECUTE FUNCTION public.collection_audit_checks_guard();
ALTER TABLE public.collection_audit_checks ENABLE ALWAYS TRIGGER collection_audit_checks_guard;
CREATE TRIGGER collection_audit_checks_no_truncate
  BEFORE TRUNCATE ON public.collection_audit_checks
  FOR EACH STATEMENT EXECUTE FUNCTION public.collection_audit_checks_guard();
ALTER TABLE public.collection_audit_checks
  ENABLE ALWAYS TRIGGER collection_audit_checks_no_truncate;
