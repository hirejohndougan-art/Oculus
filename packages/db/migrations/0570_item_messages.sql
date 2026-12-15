-- Messages from the public about an item (T-196a, D-474's T-196 bullets).
-- Built as 0482 (N8's range in docs/SPRINT.md); renumbered 0570 by train-M3-9,
-- above main's highest (0565).
--
-- "Do you know more about this item? · Report a problem": a visitor sends a
-- site's managers what they know (who is in a photo, a date, a place, a
-- story), a correction, a broken image or link, harmful content, or a
-- privacy or takedown request, about one record public on that site.
--
-- item_messages: one row per message: the site and record it is about, its
-- kind (urgent for `harmful` and `privacy`, stored so lists sort on it), the
-- sender's name, email address and optional phone (STAFF ONLY, never in any
-- public read), the message and "how do you know this?", when it came, and
-- staff's side: new, read, answered or closed (who and when), and a note.
-- What the visitor sent never changes; a message arrives new. Staff may
-- delete one (its contact details go with it). A message goes with its
-- record.
--
-- spent_form_seals takes `item_message`: the message form's seal is spent in
-- the same transaction as the message it carried (S-399, D-400).
--
-- STAFF ONLY: the public reader (D-080) has no privilege here; the public
-- host sends through the service. Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.item_messages (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('know_more', 'wrong', 'broken', 'harmful', 'privacy')),
  urgent boolean NOT NULL,
  sender_name text NOT NULL
    CHECK (char_length(sender_name) BETWEEN 1 AND 100 AND sender_name !~ '[\x01-\x1f\x7f]'),
  sender_email text NOT NULL
    CHECK (char_length(sender_email) BETWEEN 3 AND 254 AND sender_email ~ '^[^@\s]+@[^@\s]+$'),
  sender_phone text CHECK (sender_phone ~ '^[0-9+().\- ]{3,40}$'),
  message text NOT NULL
    CHECK (char_length(message) BETWEEN 1 AND 5000 AND message !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  how_known text
    CHECK (char_length(how_known) BETWEEN 1 AND 2000 AND how_known !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'read', 'answered', 'closed')),
  state_changed_by uuid REFERENCES public.users (id),
  state_changed_at timestamptz,
  note text CHECK (char_length(note) BETWEEN 1 AND 2000 AND note !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  note_by uuid REFERENCES public.users (id),
  note_at timestamptz,
  CONSTRAINT item_messages_urgent CHECK (urgent = (kind IN ('harmful', 'privacy'))),
  CONSTRAINT item_messages_state_by
    CHECK ((state_changed_by IS NULL) = (state_changed_at IS NULL)),
  CONSTRAINT item_messages_note_by CHECK ((note_by IS NULL) = (note_at IS NULL)),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- The inbox: urgent first, then newest; and a record's messages.
CREATE INDEX item_messages_inbox
  ON public.item_messages (organization_id, site_id, urgent DESC, received_at DESC, id);
CREATE INDEX item_messages_record
  ON public.item_messages (organization_id, record_id, received_at DESC);

-- What a visitor sent never changes; a message arrives new, now.
CREATE FUNCTION public.item_messages_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'new' OR NEW.state_changed_by IS NOT NULL OR NEW.note IS NOT NULL THEN
      RAISE EXCEPTION 'A message arrives new.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_messages_new';
    END IF;
    IF NEW.received_at < now() OR NEW.received_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A message is received when it is received.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_messages_now';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.record_id, NEW.kind, NEW.urgent,
      NEW.sender_name, NEW.sender_email, NEW.sender_phone, NEW.message, NEW.how_known,
      NEW.received_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.record_id, OLD.kind, OLD.urgent,
      OLD.sender_name, OLD.sender_email, OLD.sender_phone, OLD.message, OLD.how_known,
      OLD.received_at) THEN
    RAISE EXCEPTION 'What a visitor sent never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_messages_as_sent';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER item_messages_check
  BEFORE INSERT OR UPDATE ON public.item_messages
  FOR EACH ROW EXECUTE FUNCTION public.item_messages_check();

ALTER TABLE public.item_messages ENABLE ALWAYS TRIGGER item_messages_check;

-- The message form's seals are spent beside the site forms' and the deed form's.
ALTER TABLE public.spent_form_seals DROP CONSTRAINT spent_form_seals_form_check;
ALTER TABLE public.spent_form_seals ADD CONSTRAINT spent_form_seals_form_check
  CHECK (form IN ('site_form', 'deed_form', 'item_message'));
