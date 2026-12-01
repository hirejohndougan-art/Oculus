-- The Claude agent's conversations (T-107b, D-211). Numbered 0261,
-- reserved in docs/ROADMAP.md.
--
-- assistant_conversations: one per conversation a person has with Claude,
--   theirs alone (nobody else reads it, system managers included: they read
--   the action log, 0260). `messages` is the conversation as sent to
--   Anthropic's Messages API (user and assistant turns with their content
--   blocks), capped in size; `pending` the changes Claude proposed and the
--   person hasn't confirmed or cancelled yet (null when none). A version
--   that goes up on every change, so two tabs can't both continue the same
--   turn.
--
-- The writer inserts, updates and deletes them (a person may delete their
-- own); the public reader reads none of it.

CREATE TABLE public.assistant_conversations (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users (id),
  title text NOT NULL
    CONSTRAINT assistant_conversations_title
    CHECK (char_length(title) BETWEEN 1 AND 200 AND title !~ '[[:cntrl:]]'),
  messages jsonb NOT NULL DEFAULT '[]'
    CONSTRAINT assistant_conversations_messages
    CHECK (jsonb_typeof(messages) = 'array' AND pg_column_size(messages) <= 4194304),
  pending jsonb
    CONSTRAINT assistant_conversations_pending
    CHECK (pending IS NULL OR (jsonb_typeof(pending) = 'object'
                               AND pg_column_size(pending) <= 262144)),
  version integer NOT NULL DEFAULT 1 CONSTRAINT assistant_conversations_version CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX assistant_conversations_by_person
  ON public.assistant_conversations (organization_id, user_id, updated_at DESC, id);
