-- An item marked missing, or found again, outside an inventory (B31, S-3210).
--
-- Until now an item was flagged missing only by a finished inventory. A mark
-- says the same of one item when someone notices it: from the item's own
-- page, or from a damage and loss incident that says it is missing
-- (`incident_id`). `missing` false says it was found again. The flag itself is
-- still worked out, never stored: the latest of an item's marks and finished
-- inventories, until a storage move after it (inventories.ts).
--
-- No foreign key to the record, the place or the incident, as an inventory's
-- entries have none: a mark stays as written when a record is deleted, and
-- one put back is still flagged.
--
-- STAFF ONLY: nothing public reads this. Only ever added to: a mark made by
-- mistake is answered by the next one.

CREATE TABLE public.missing_marks (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL,
  record_id uuid NOT NULL,
  missing boolean NOT NULL,
  -- Where storage had it when it was missed.
  expected_location_id uuid,
  note text CONSTRAINT missing_marks_note
    CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 2000 AND note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  incident_id uuid,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT missing_marks_place_shape CHECK (missing OR expected_location_id IS NULL)
);

CREATE INDEX missing_marks_record
  ON public.missing_marks (organization_id, record_id, recorded_at DESC);

CREATE TRIGGER missing_marks_stamp BEFORE INSERT ON public.missing_marks
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.missing_marks ENABLE ALWAYS TRIGGER missing_marks_stamp;
CREATE TRIGGER missing_marks_append_only BEFORE UPDATE OR DELETE ON public.missing_marks
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.missing_marks ENABLE ALWAYS TRIGGER missing_marks_append_only;
CREATE TRIGGER missing_marks_no_truncate BEFORE TRUNCATE ON public.missing_marks
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.missing_marks ENABLE ALWAYS TRIGGER missing_marks_no_truncate;
