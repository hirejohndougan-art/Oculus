-- The Claude connection (T-107a, D-210; John's exception to D-004).
-- Numbered 0260, reserved in docs/ROADMAP.md and docs/SPRINT.md.
--
-- 1. assistant_settings: one row per organization once a system manager
--    first saves the settings. No row means off. The Anthropic API key is
--    stored only sealed with OCULUS_SECRET_KEY (secret-key.ts; the
--    additional data names the organization), with its last four
--    characters to show. A version that goes up by one on every change.
-- 2. assistant_levels: each person's level in the organization (D-210):
--    `sites` (chosen sites and abilities) or `system`. No row is no level.
--    Only system managers set them (the service checks), never through
--    Claude.
-- 3. assistant_events: every change of the settings or a level, who made
--    it and when, without the key. Append-only.
-- 4. assistant_actions: every tool call Claude made for someone: who, the
--    conversation, the tool, a short summary (IDs and field names, never
--    values), whether the person confirmed it, how it ended. Append-only.
--
-- The writer inserts and updates settings, inserts and deletes levels, and
-- only inserts events and actions (roles.ts, ASSISTANT_TABLE_PRIVILEGES).
-- The public reader reads none of it (D-080).

CREATE TABLE public.assistant_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  enabled boolean NOT NULL DEFAULT false,
  model text NOT NULL
    CONSTRAINT assistant_settings_model
    CHECK (model IN ('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5')),
  confirm text NOT NULL DEFAULT 'every_change'
    CONSTRAINT assistant_settings_confirm CHECK (confirm IN ('every_change', 'risky_only')),
  api_key_sealed bytea
    CONSTRAINT assistant_settings_key_size
    CHECK (octet_length(api_key_sealed) BETWEEN 40 AND 2048),
  api_key_hint text
    CONSTRAINT assistant_settings_key_hint CHECK (api_key_hint ~ '^[A-Za-z0-9_-]{4}$'),
  api_key_set_at timestamptz,
  version integer NOT NULL DEFAULT 1 CONSTRAINT assistant_settings_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- A key comes with its hint and when it was set, or none of them.
  CONSTRAINT assistant_settings_key_whole CHECK (
    (api_key_sealed IS NULL) = (api_key_hint IS NULL)
    AND (api_key_sealed IS NULL) = (api_key_set_at IS NULL)),
  -- It can't be on without a key.
  CONSTRAINT assistant_settings_on_needs_key CHECK (NOT enabled OR api_key_sealed IS NOT NULL)
);

CREATE TABLE public.assistant_levels (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  user_id uuid NOT NULL REFERENCES public.users (id),
  reach text NOT NULL CONSTRAINT assistant_levels_reach CHECK (reach IN ('sites', 'system')),
  site_ids uuid[] NOT NULL DEFAULT '{}',
  abilities text[] NOT NULL DEFAULT '{}',
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, user_id),
  CONSTRAINT assistant_levels_shape CHECK (
    CASE reach
      WHEN 'system' THEN cardinality(site_ids) = 0 AND cardinality(abilities) = 0
      ELSE cardinality(site_ids) BETWEEN 1 AND 200
        AND array_position(site_ids, NULL) IS NULL
        AND 'read' = ANY (abilities)
        AND abilities <@ ARRAY['read', 'catalog', 'files', 'publish', 'delete', 'donors',
                               'site_setup', 'people']::text[]
    END)
);

CREATE TABLE public.assistant_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  -- settings: the switch, model or confirmation changed; key_set and
  -- key_removed: the key (never its value); level: a person's level.
  kind text NOT NULL
    CONSTRAINT assistant_events_kind CHECK (kind IN ('settings', 'key_set', 'key_removed', 'level')),
  -- For `level`: whose level. Otherwise null.
  subject_id uuid REFERENCES public.users (id),
  -- What it is after the change: the settings without the key, or the level.
  after jsonb NOT NULL CONSTRAINT assistant_events_after_size CHECK (pg_column_size(after) <= 16384),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT assistant_events_subject CHECK ((kind = 'level') = (subject_id IS NOT NULL))
);
CREATE INDEX assistant_events_by_time ON public.assistant_events (organization_id, changed_at DESC, id);

CREATE TABLE public.assistant_actions (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id),
  conversation_id uuid,
  tool text NOT NULL CONSTRAINT assistant_actions_tool CHECK (tool ~ '^[a-z][a-z0-9_]{0,63}$'),
  summary jsonb NOT NULL CONSTRAINT assistant_actions_summary_size
    CHECK (pg_column_size(summary) <= 8192),
  -- Whether the person pressed Confirm first (null: the tool needed none).
  confirmed boolean,
  -- ok, error, or a refusal's fixed code.
  outcome text NOT NULL CONSTRAINT assistant_actions_outcome CHECK (outcome ~ '^[a-z][a-z0-9_]{0,63}$'),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX assistant_actions_by_time ON public.assistant_actions (organization_id, at DESC, id);
CREATE INDEX assistant_actions_by_person
  ON public.assistant_actions (organization_id, user_id, at DESC, id);

CREATE TRIGGER assistant_events_append_only
  BEFORE UPDATE OR DELETE ON public.assistant_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER assistant_events_no_truncate BEFORE TRUNCATE ON public.assistant_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.assistant_events ENABLE ALWAYS TRIGGER assistant_events_append_only;
ALTER TABLE public.assistant_events ENABLE ALWAYS TRIGGER assistant_events_no_truncate;

CREATE TRIGGER assistant_actions_append_only
  BEFORE UPDATE OR DELETE ON public.assistant_actions
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER assistant_actions_no_truncate BEFORE TRUNCATE ON public.assistant_actions
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.assistant_actions ENABLE ALWAYS TRIGGER assistant_actions_append_only;
ALTER TABLE public.assistant_actions ENABLE ALWAYS TRIGGER assistant_actions_no_truncate;
