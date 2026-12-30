-- Messages between the people who sign in (S-3300, D-1501; core:
-- `@oculus/core/staff-messages`; service: staff-messages.ts).
--
-- A conversation has the people it was started with; only they read it, a
-- system manager included. What is sent stays as it was sent. `read_through`
-- and `emailed_through` are the last message (`seq`) a person has opened, and
-- was emailed about; the email never holds a message's words.
-- staff_files: small files put beside a message (or a ticket), kept here so
-- they are in every backup and nobody else's file list. One nobody has sent
-- (`used` false) is dropped after a day.

CREATE TABLE public.staff_conversations (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  -- A group's name; empty for two people, or a group nobody named.
  name text NOT NULL DEFAULT '' CONSTRAINT staff_conversations_name CHECK (char_length(name) <= 100),
  -- Two people have one conversation: their IDs in order. Null for a group.
  pair text,
  last_seq integer NOT NULL DEFAULT 0,
  last_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, pair)
);

CREATE TABLE public.staff_conversation_people (
  organization_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users (id),
  read_through integer NOT NULL DEFAULT 0,
  emailed_through integer NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, conversation_id, user_id),
  FOREIGN KEY (organization_id, conversation_id)
    REFERENCES public.staff_conversations (organization_id, id)
);
CREATE INDEX staff_conversation_people_user
  ON public.staff_conversation_people (organization_id, user_id);

CREATE TABLE public.staff_messages (
  organization_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  -- 1, 2, 3 in each conversation.
  seq integer NOT NULL CONSTRAINT staff_messages_seq CHECK (seq >= 1),
  author_id uuid NOT NULL REFERENCES public.users (id),
  body text NOT NULL CONSTRAINT staff_messages_body CHECK (char_length(body) <= 10000),
  records uuid[] NOT NULL DEFAULT '{}',
  files uuid[] NOT NULL DEFAULT '{}',
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, conversation_id, seq),
  FOREIGN KEY (organization_id, conversation_id)
    REFERENCES public.staff_conversations (organization_id, id)
);
CREATE INDEX staff_messages_files ON public.staff_messages USING gin (files);

CREATE TABLE public.staff_files (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  added_by uuid NOT NULL REFERENCES public.users (id),
  name text NOT NULL CONSTRAINT staff_files_name CHECK (char_length(name) BETWEEN 1 AND 200),
  bytes bytea NOT NULL CONSTRAINT staff_files_bytes CHECK (octet_length(bytes) BETWEEN 1 AND 5242880),
  used boolean NOT NULL DEFAULT false,
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);
-- Pictures and PDFs are packed already.
ALTER TABLE public.staff_files ALTER COLUMN bytes SET STORAGE EXTERNAL;
CREATE INDEX staff_files_unused ON public.staff_files (organization_id, added_by) WHERE NOT used;

-- What a person is emailed about. Someone with no row here is emailed.
CREATE TABLE public.staff_mail_choices (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  user_id uuid NOT NULL REFERENCES public.users (id),
  messages boolean NOT NULL DEFAULT true,
  PRIMARY KEY (organization_id, user_id)
);

CREATE TRIGGER staff_messages_append_only BEFORE UPDATE OR DELETE ON public.staff_messages
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_messages ENABLE ALWAYS TRIGGER staff_messages_append_only;
CREATE TRIGGER staff_messages_no_truncate BEFORE TRUNCATE ON public.staff_messages
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_messages ENABLE ALWAYS TRIGGER staff_messages_no_truncate;
