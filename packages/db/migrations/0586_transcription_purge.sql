-- Volunteer transcription: a volunteer's email address erased on request,
-- and rejected sends deleted after three months (S-507, D-562; filed from
-- T-140a's review). Amends 0554 and 0557.
--
-- 1. `volunteer_email` may be NULL: erased at the volunteer's request,
--    keeping the text, the review, the name and the credit. A send still
--    arrives with an address; an erased one never comes back.
-- 2. The writer may DELETE a send only when it was rejected more than 90
--    days ago (the hourly cleanup); a send deleted with its record or file
--    (the foreign keys' cascade) still goes.

ALTER TABLE public.transcriptions ALTER COLUMN volunteer_email DROP NOT NULL;

-- 0557's check, with an address erased on its own (marked).
CREATE OR REPLACE FUNCTION public.transcriptions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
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

-- 2. Deleted only when rejected three months ago, or with its record or
-- file (a cascade runs inside the foreign key's own trigger).
CREATE FUNCTION public.transcriptions_check_delete() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF pg_catalog.pg_trigger_depth() > 1
     OR (OLD.state = 'rejected' AND OLD.reviewed_at < clock_timestamp() - interval '90 days') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Transcriptions are kept with their record and file.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_kept';
END
$$;

CREATE TRIGGER transcriptions_check_delete
  BEFORE DELETE ON public.transcriptions
  FOR EACH ROW EXECUTE FUNCTION public.transcriptions_check_delete();

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.transcriptions ENABLE ALWAYS TRIGGER transcriptions_check_delete;
