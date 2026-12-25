-- What volunteers typed up comes back with a restored record and its files
-- (S-953, D-991; the rest of S-942 and S-929; widens 0950, amends 0590).
--
-- 1. deletion_file_parts also keeps the transcriptions of a file a deletion
--    took, and where its pages stood (0554).
-- 2. deletion_record_parts keeps what goes with the record's own row: that
--    it was open for transcription, and the transcriptions sent for it on
--    files that stay (the scans kept when an item is deleted). Emptied when
--    the record is back or its deletion is final, as 0950's.
-- 3. What is kept is only ever what was there: a kept part must be the
--    living row as it is, and changes only by a volunteer's address erased
--    (S-507). transcriptions_check takes a transcription that isn't a new
--    arrival only when it is one that was kept, unchanged but for its new
--    file or record.

ALTER TABLE public.deletion_file_parts DROP CONSTRAINT deletion_file_parts_kind_check;
ALTER TABLE public.deletion_file_parts ADD CONSTRAINT deletion_file_parts_kind_check
  CHECK (kind IN ('text', 'words', 'track', 'adjustment', 'tag', 'transcription', 'progress'));
CREATE INDEX deletion_file_parts_transcription
  ON public.deletion_file_parts (organization_id, (content ->> 'id')) WHERE kind = 'transcription';

-- No foreign key to records: the row is gone while these are kept.
CREATE TABLE public.deletion_record_parts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  record_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('opening', 'transcription', 'progress')),
  part integer NOT NULL,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  PRIMARY KEY (organization_id, record_id, kind, part)
);
CREATE INDEX deletion_record_parts_transcription
  ON public.deletion_record_parts (organization_id, (content ->> 'id'))
  WHERE kind = 'transcription';

-- A kept part is the living row, and only a volunteer's address leaves it.
CREATE FUNCTION public.deletion_parts_true() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  sent public.transcriptions;
  living boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.kind <> 'transcription'
       OR (to_jsonb(NEW) - 'content') IS DISTINCT FROM (to_jsonb(OLD) - 'content')
       OR NEW.content IS DISTINCT FROM (OLD.content || '{"volunteer_email": null}'::jsonb) THEN
      RAISE EXCEPTION 'What a deletion kept never changes, but for an address erased.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_parts_as_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.kind = 'transcription' THEN
    sent := jsonb_populate_record(NULL::public.transcriptions, NEW.content);
    SELECT t IS NOT DISTINCT FROM sent INTO living FROM public.transcriptions t
      WHERE t.organization_id = NEW.organization_id AND t.id = sent.id;
    IF living IS NOT TRUE THEN
      RAISE EXCEPTION 'Only a transcription as it is can be kept for a restore.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_parts_true';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER deletion_parts_true BEFORE INSERT OR UPDATE ON public.deletion_file_parts
  FOR EACH ROW EXECUTE FUNCTION public.deletion_parts_true();
CREATE TRIGGER deletion_parts_true BEFORE INSERT OR UPDATE ON public.deletion_record_parts
  FOR EACH ROW EXECUTE FUNCTION public.deletion_parts_true();
ALTER TABLE public.deletion_file_parts ENABLE ALWAYS TRIGGER deletion_parts_true;
ALTER TABLE public.deletion_record_parts ENABLE ALWAYS TRIGGER deletion_parts_true;

-- 0590's check, with a kept transcription put back.
CREATE OR REPLACE FUNCTION public.transcriptions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  kept jsonb;
  was public.transcriptions;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' OR NEW.received_at < now() OR NEW.volunteer_email IS NULL THEN
      SELECT p.content INTO kept FROM (
        SELECT f.organization_id, f.kind, f.content FROM public.deletion_file_parts f
          WHERE f.organization_id = NEW.organization_id AND f.kind = 'transcription'
            AND f.content ->> 'id' = NEW.id::text
        UNION ALL
        SELECT r.organization_id, r.kind, r.content FROM public.deletion_record_parts r
          WHERE r.organization_id = NEW.organization_id AND r.kind = 'transcription'
            AND r.content ->> 'id' = NEW.id::text) AS p
        LIMIT 1;
      IF kept IS NOT NULL THEN
        was := jsonb_populate_record(NULL::public.transcriptions, kept);
        -- On the file attached again, or the record it is on now.
        was.file_id := NEW.file_id;
        was.record_id := NEW.record_id;
        IF was IS NOT DISTINCT FROM NEW THEN
          RETURN NEW;
        END IF;
      END IF;
    END IF;
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'A transcription arrives waiting for review.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_pending';
    END IF;
    IF NEW.received_at < now() OR NEW.received_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A transcription is received when it is received.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_now';
    END IF;
    -- S-507: it arrives with an address.
    IF NEW.volunteer_email IS NULL THEN
      RAISE EXCEPTION 'A transcription arrives with the volunteer''s address.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_as_sent';
    END IF;
    RETURN NEW;
  END IF;
  -- S-507: the address erased, and nothing else changed, in any state.
  IF NEW.volunteer_email IS NULL AND OLD.volunteer_email IS NOT NULL THEN
    IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.record_id, NEW.file_id, NEW.page, NEW.text,
        NEW.volunteer_name, NEW.credit, NEW.received_at, NEW.table_data, NEW.state,
        NEW.reviewed_by, NEW.reviewed_at, NEW.review_note)
       IS DISTINCT FROM
       (OLD.organization_id, OLD.id, OLD.site_id, OLD.record_id, OLD.file_id, OLD.page, OLD.text,
        OLD.volunteer_name, OLD.credit, OLD.received_at, OLD.table_data, OLD.state,
        OLD.reviewed_by, OLD.reviewed_at, OLD.review_note) THEN
      RAISE EXCEPTION 'An address is erased on its own.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_as_sent';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.record_id, NEW.file_id, NEW.page, NEW.text,
      NEW.volunteer_name, NEW.volunteer_email, NEW.credit, NEW.received_at, NEW.table_data)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.record_id, OLD.file_id, OLD.page, OLD.text,
      OLD.volunteer_name, OLD.volunteer_email, OLD.credit, OLD.received_at, OLD.table_data) THEN
    RAISE EXCEPTION 'What a volunteer sent never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_as_sent';
  END IF;
  IF OLD.state <> 'pending' THEN
    RAISE EXCEPTION 'A transcription is reviewed once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_reviewed_once';
  END IF;
  IF NEW.reviewed_at < now() OR NEW.reviewed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A transcription is reviewed when it is reviewed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_review_now';
  END IF;
  RETURN NEW;
END
$$;
