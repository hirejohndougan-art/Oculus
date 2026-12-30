-- Tickets: what the people who sign in tell the system managers (S-3310,
-- D-1502; core: `@oculus/core/staff-tickets`; service: staff-tickets.ts).
--
-- A ticket about something broken, or an idea, is read by everyone who signs
-- in (its title and words; not where it happened, the technical details or
-- the files). Any other is read by whoever sent it and system managers.
-- staff_ticket_posts holds everything said and done, in order, and is never
-- changed; a `note` is for system managers alone. staff_ticket_people holds
-- those who sent it, want it too or handle it, with how far each has read
-- and been emailed.

CREATE TABLE public.staff_tickets (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  number integer NOT NULL CONSTRAINT staff_tickets_number CHECK (number >= 1),
  kind text NOT NULL CONSTRAINT staff_tickets_kind
    CHECK (kind IN ('broken', 'idea', 'record', 'access', 'other')),
  title text NOT NULL CONSTRAINT staff_tickets_title CHECK (char_length(title) BETWEEN 1 AND 150),
  state text NOT NULL DEFAULT 'new' CONSTRAINT staff_tickets_state
    CHECK (state IN ('new', 'looking', 'waiting', 'planned', 'done', 'declined')),
  weight text CONSTRAINT staff_tickets_weight CHECK (weight IN ('stops', 'slows', 'small')),
  place text NOT NULL DEFAULT '' CONSTRAINT staff_tickets_place CHECK (char_length(place) <= 200),
  technical text NOT NULL DEFAULT '' CONSTRAINT staff_tickets_technical
    CHECK (char_length(technical) <= 500),
  reporter_id uuid NOT NULL REFERENCES public.users (id),
  handler_id uuid REFERENCES public.users (id),
  last_seq integer NOT NULL DEFAULT 0,
  -- Whether the system managers have been emailed that it is here.
  announced boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, number)
);

CREATE TABLE public.staff_ticket_posts (
  organization_id uuid NOT NULL,
  number integer NOT NULL,
  seq integer NOT NULL CONSTRAINT staff_ticket_posts_seq CHECK (seq >= 1),
  author_id uuid NOT NULL REFERENCES public.users (id),
  kind text NOT NULL CONSTRAINT staff_ticket_posts_kind
    CHECK (kind IN ('words', 'note', 'state', 'handler', 'passed')),
  body text NOT NULL DEFAULT '' CONSTRAINT staff_ticket_posts_body CHECK (char_length(body) <= 10000),
  records uuid[] NOT NULL DEFAULT '{}',
  files uuid[] NOT NULL DEFAULT '{}',
  -- The state it was given, or who was to handle it (empty: nobody).
  value text NOT NULL DEFAULT '' CONSTRAINT staff_ticket_posts_value CHECK (char_length(value) <= 40),
  posted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, number, seq),
  FOREIGN KEY (organization_id, number) REFERENCES public.staff_tickets (organization_id, number)
);
CREATE INDEX staff_ticket_posts_files ON public.staff_ticket_posts USING gin (files);

CREATE TABLE public.staff_ticket_people (
  organization_id uuid NOT NULL,
  number integer NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users (id),
  -- "Me too", or "I want this too".
  joined boolean NOT NULL DEFAULT false,
  read_through integer NOT NULL DEFAULT 0,
  emailed_through integer NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, number, user_id),
  FOREIGN KEY (organization_id, number) REFERENCES public.staff_tickets (organization_id, number)
);
CREATE INDEX staff_ticket_people_user ON public.staff_ticket_people (organization_id, user_id);

ALTER TABLE public.staff_mail_choices ADD COLUMN tickets boolean NOT NULL DEFAULT true;

CREATE TRIGGER staff_ticket_posts_append_only BEFORE UPDATE OR DELETE ON public.staff_ticket_posts
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_ticket_posts ENABLE ALWAYS TRIGGER staff_ticket_posts_append_only;
CREATE TRIGGER staff_ticket_posts_no_truncate BEFORE TRUNCATE ON public.staff_ticket_posts
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.staff_ticket_posts ENABLE ALWAYS TRIGGER staff_ticket_posts_no_truncate;
