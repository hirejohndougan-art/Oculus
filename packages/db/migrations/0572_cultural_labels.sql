-- TK and BC Labels and Notices from Local Contexts on records (T-173a,
-- D-502's addendum for T-173), as Mukurtu shows them.
--
-- record_cultural_labels: a record's Labels and Notices, in the order the
-- record shows them (position 0 to 19, at most 20). Each is one of core's
-- codes (`@oculus/core/cultural-labels`), the community that applied it
-- (always for a Label; a Notice may name none), the community's own wording
-- and its language, and the Local Contexts Hub project it came from when it
-- came from one (T-173c). The same Label from the same community is on a
-- record once. A record's list is replaced whole by the service.
--
-- record_label_events: every change, with the list as it was made
-- (append-only), so what a record carried and who changed it is known after
-- the record or its Labels change again.
--
-- Labels inform; they hide nothing. Keeping a record from the public is a
-- cultural protocol's job (0553).

CREATE TABLE public.record_cultural_labels (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 19),
  code text NOT NULL CHECK (code IN (
    'tk_attribution', 'tk_clan', 'tk_family', 'tk_multiple_communities',
    'tk_community_voice', 'tk_creative', 'tk_verified', 'tk_non_verified',
    'tk_seasonal', 'tk_women_general', 'tk_men_general', 'tk_men_restricted',
    'tk_women_restricted', 'tk_culturally_sensitive', 'tk_secret_sacred',
    'tk_open_to_commercialization', 'tk_non_commercial', 'tk_community_use_only',
    'tk_outreach', 'tk_open_to_collaboration',
    'bc_provenance', 'bc_multiple_communities', 'bc_clan', 'bc_consent_verified',
    'bc_consent_non_verified', 'bc_research_use', 'bc_non_commercial', 'bc_outreach',
    'bc_open_to_collaboration', 'bc_open_to_commercialization',
    'notice_tk', 'notice_bc', 'notice_attribution_incomplete',
    'notice_open_to_collaboration')),
  community text NOT NULL DEFAULT ''
    CHECK (char_length(community) <= 200 AND btrim(community) = community
           AND community !~ '[\x01-\x1f\x7f-\x9f]'),
  label_text text NOT NULL DEFAULT ''
    CHECK (char_length(label_text) <= 3000),
  language text
    CHECK (language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,4}$'),
  project_id text
    CHECK (char_length(project_id) <= 100
           AND project_id ~ '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$'),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A Label names its community; only a Notice may name none.
  CONSTRAINT record_cultural_labels_community
    CHECK (community <> '' OR code LIKE 'notice\_%'),
  CONSTRAINT record_cultural_labels_language
    CHECK (language IS NULL OR label_text <> ''),
  PRIMARY KEY (organization_id, record_id, position),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX record_cultural_labels_once
  ON public.record_cultural_labels (organization_id, record_id, code, lower(community));

CREATE TABLE public.record_label_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- No foreign key: the log outlives the record.
  record_id uuid NOT NULL,
  -- The record's list after the change: [{code, community, text, language, projectId}].
  labels jsonb NOT NULL
    CHECK (jsonb_typeof(labels) = 'array' AND jsonb_array_length(labels) <= 20),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX record_label_events_record
  ON public.record_label_events (organization_id, record_id, occurred_at DESC);
CREATE INDEX record_label_events_time
  ON public.record_label_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.record_label_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_label_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_label_events_check_new
  BEFORE INSERT ON public.record_label_events
  FOR EACH ROW EXECUTE FUNCTION public.record_label_events_check_new();

CREATE FUNCTION public.record_label_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'record_label_events_append_only';
END
$$;

CREATE TRIGGER record_label_events_append_only
  BEFORE UPDATE OR DELETE ON public.record_label_events
  FOR EACH ROW EXECUTE FUNCTION public.record_label_events_append_only();

CREATE TRIGGER record_label_events_no_truncate
  BEFORE TRUNCATE ON public.record_label_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.record_label_events_append_only();

ALTER TABLE public.record_label_events ENABLE ALWAYS TRIGGER record_label_events_check_new;
ALTER TABLE public.record_label_events ENABLE ALWAYS TRIGGER record_label_events_append_only;
ALTER TABLE public.record_label_events ENABLE ALWAYS TRIGGER record_label_events_no_truncate;
