-- Structured transcription (T-140b, D-509), as Omeka's DataScribe: a
-- ledger, a register or a census sheet typed up as rows and columns.
--
-- transcription_openings.columns: the column names a record is opened with
-- (a JSON array of 1 to 30 strings), or NULL for free text. The writer may
-- now change them while the record stays open (UPDATE).
--
-- transcriptions.table_data: what a volunteer sent for such a record, kept
-- as a table: { "columns": [...], "rows": [[...], ...] } with the columns as
-- they were when it was sent. Its text column holds the same table as text
-- (the column names on the first line, a tab between cells), which is what
-- approving writes as the page's text. NULL for free text. Like the rest of
-- what was sent, it never changes.

ALTER TABLE public.transcription_openings
  ADD COLUMN columns jsonb
    CONSTRAINT transcription_openings_columns
    CHECK (columns IS NULL
           OR (jsonb_typeof(columns) = 'array'
               AND jsonb_array_length(columns) BETWEEN 1 AND 30));

ALTER TABLE public.transcriptions
  ADD COLUMN table_data jsonb
    CONSTRAINT transcriptions_table_data
    CHECK (table_data IS NULL
           OR (jsonb_typeof(table_data) = 'object'
               AND jsonb_typeof(table_data -> 'columns') = 'array'
               AND jsonb_array_length(table_data -> 'columns') BETWEEN 1 AND 30
               AND jsonb_typeof(table_data -> 'rows') = 'array'
               AND jsonb_array_length(table_data -> 'rows') BETWEEN 1 AND 500));

-- 0554's check, with the table among what never changes.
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
