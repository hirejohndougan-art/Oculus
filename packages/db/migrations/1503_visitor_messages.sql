-- What visitors send about items, read in Messages (S-3360, D-1503; core:
-- `@oculus/core/item-messages`; service: item-messages.ts).
--
-- item_messages takes: the language of the page it was written on (a reply
-- and the code go in it), a hash of its words (the same words sent about
-- several items), when its sender proved their address, and Junk. `junk` is
-- why it is there: `link` (a web link, and the address not proved yet),
-- `repeated`, `sender` (staff put one from this address in Junk) or `staff`.
-- `junk_at` is when it was put there or taken out, and `junk_by` who did, for
-- staff. Junk is erased 30 days after it was put there (db
-- `eraseOldItemMessageJunk`), its file's removal logged for the purge.
--
-- item_message_codes: the six digits a sender proves their address with, one
-- row a message, hashed with the message's ID, tried a few times only.
-- item_message_replies: what staff answered by email. Never changed; both go
-- with the message.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here.

ALTER TABLE public.item_messages
  ADD COLUMN language text
    CONSTRAINT item_messages_language CHECK (language ~ '^[A-Za-z0-9-]{2,35}$'),
  ADD COLUMN words_hash text
    CONSTRAINT item_messages_words_hash CHECK (words_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN confirmed_at timestamptz,
  ADD COLUMN junk text
    CONSTRAINT item_messages_junk CHECK (junk IN ('link', 'repeated', 'sender', 'staff')),
  ADD COLUMN junk_by uuid REFERENCES public.users (id),
  ADD COLUMN junk_at timestamptz,
  ADD CONSTRAINT item_messages_junk_when CHECK (junk_at IS NOT NULL OR (junk IS NULL AND junk_by IS NULL)),
  ADD CONSTRAINT item_messages_junk_by CHECK (junk IS DISTINCT FROM 'staff' OR junk_by IS NOT NULL);

CREATE INDEX item_messages_junk_old ON public.item_messages (junk_at) WHERE junk IS NOT NULL;
CREATE INDEX item_messages_words
  ON public.item_messages (organization_id, site_id, words_hash, received_at)
  WHERE words_hash IS NOT NULL;
CREATE INDEX item_messages_sender
  ON public.item_messages (organization_id, site_id, sender_email, junk_at);

-- 0570's check, with what is kept of the page and the words beside what was sent.
CREATE OR REPLACE FUNCTION public.item_messages_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'new' OR NEW.state_changed_by IS NOT NULL OR NEW.note IS NOT NULL
       OR NEW.confirmed_at IS NOT NULL OR NEW.junk_by IS NOT NULL THEN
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
      NEW.received_at, NEW.language, NEW.words_hash)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.record_id, OLD.kind, OLD.urgent,
      OLD.sender_name, OLD.sender_email, OLD.sender_phone, OLD.message, OLD.how_known,
      OLD.received_at, OLD.language, OLD.words_hash) THEN
    RAISE EXCEPTION 'What a visitor sent never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_messages_as_sent';
  END IF;
  RETURN NEW;
END
$$;

CREATE TABLE public.item_message_codes (
  organization_id uuid NOT NULL,
  message_id uuid NOT NULL,
  code_hash text NOT NULL CONSTRAINT item_message_codes_hash CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  tries integer NOT NULL DEFAULT 0 CONSTRAINT item_message_codes_tries CHECK (tries BETWEEN 0 AND 5),
  sent integer NOT NULL DEFAULT 1 CONSTRAINT item_message_codes_sent CHECK (sent BETWEEN 1 AND 3),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, message_id),
  FOREIGN KEY (organization_id, message_id)
    REFERENCES public.item_messages (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE public.item_message_replies (
  organization_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL,
  author_id uuid NOT NULL REFERENCES public.users (id),
  body text NOT NULL CONSTRAINT item_message_replies_body
    CHECK (char_length(body) BETWEEN 1 AND 5000 AND body !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, message_id)
    REFERENCES public.item_messages (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX item_message_replies_message
  ON public.item_message_replies (organization_id, message_id, sent_at);
CREATE TRIGGER item_message_replies_as_sent BEFORE UPDATE ON public.item_message_replies
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.item_message_replies ENABLE ALWAYS TRIGGER item_message_replies_as_sent;
