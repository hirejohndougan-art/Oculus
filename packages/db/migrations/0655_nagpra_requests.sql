-- NAGPRA repatriation requests (T-171e, D-655; core:
-- `@oculus/core/nagpra-requests`).
--
-- nagpra_documents gains the days of an inventory's notice of inventory
-- completion (43 CFR 10.10(e)): submitted, returned, published. A request for
-- an inventory's items is answered only after its publication (10.10(g)). A
-- summary has none: its notice of intended repatriation belongs to a request.
--
-- nagpra_requests: one written request for repatriation of some of a
-- summary's or inventory's entries (10.9(d), 10.10(f)): the day received,
-- who asks (consulting parties of the document; several are one joint
-- request), the records asked for, the information given in support and what
-- the requestor asked to keep from the public. Changed only before its first
-- step (the service checks); never deleted.
--
-- nagpra_request_steps: what happened to it, in order: the answer, the letter
-- on competing requests and the decision, the notice of intended
-- repatriation, a stay and its end, the repatriation statement, the transfer
-- (with its object exit, 0392) and a withdrawal. Never changed or deleted: a
-- step recorded wrongly is taken back once, with a reason, and stays on
-- record. Core checks every step's days and order before it is kept.
--
-- STAFF ONLY, as 0619's tables: nothing public reads these, reading needs
-- `nagpra.view`, changing `nagpra.edit`, both for the site's whole catalog
-- (the service checks).

ALTER TABLE public.nagpra_documents
  ADD COLUMN notice_submitted_on date,
  ADD COLUMN notice_returned_on date,
  ADD COLUMN notice_published_on date,
  ADD CONSTRAINT nagpra_documents_notice_shape CHECK (
    (notice_submitted_on IS NULL AND notice_returned_on IS NULL AND notice_published_on IS NULL)
    OR (notice_submitted_on IS NOT NULL AND kind = 'inventory' AND completed_on IS NOT NULL
        AND notice_submitted_on >= completed_on
        AND (notice_returned_on IS NULL OR notice_returned_on >= notice_submitted_on)
        AND (notice_published_on IS NULL OR notice_published_on >= notice_submitted_on)
        AND (notice_returned_on IS NULL OR notice_published_on IS NULL)));

CREATE TABLE public.nagpra_requests (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  document_id uuid NOT NULL,
  received_on date NOT NULL,
  parties uuid[] NOT NULL
    CHECK (cardinality(parties) BETWEEN 1 AND 50
           AND array_position(parties, NULL) IS NULL
           AND array_ndims(parties) = 1),
  records uuid[] NOT NULL
    CHECK (cardinality(records) BETWEEN 1 AND 500
           AND array_position(records, NULL) IS NULL
           AND array_ndims(records) = 1),
  support text NOT NULL DEFAULT '' CHECK (char_length(support) <= 4000),
  sensitive text NOT NULL DEFAULT '' CHECK (char_length(sensitive) <= 4000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, document_id)
    REFERENCES public.nagpra_documents (organization_id, id)
);

CREATE INDEX nagpra_requests_document
  ON public.nagpra_requests (organization_id, document_id, received_on);

CREATE TABLE public.nagpra_request_steps (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  request_id uuid NOT NULL,
  seq integer NOT NULL CHECK (seq BETWEEN 1 AND 200),
  kind text NOT NULL,
  outcome text,
  done_on date NOT NULL,
  resolved_on date CHECK (resolved_on <= done_on),
  text text NOT NULL DEFAULT '' CHECK (char_length(text) <= 4000),
  late_reason text NOT NULL DEFAULT '' CHECK (char_length(late_reason) <= 4000),
  exit_id uuid,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  taken_back_by uuid REFERENCES public.users (id),
  taken_back_at timestamptz,
  taken_back_reason text CHECK (char_length(taken_back_reason) BETWEEN 1 AND 4000),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, request_id)
    REFERENCES public.nagpra_requests (organization_id, id),
  FOREIGN KEY (organization_id, exit_id) REFERENCES public.exits (organization_id, id),
  CONSTRAINT nagpra_request_steps_seq_unique UNIQUE (organization_id, request_id, seq),
  CONSTRAINT nagpra_request_steps_exit_unique UNIQUE (organization_id, exit_id),
  CONSTRAINT nagpra_request_steps_outcome CHECK (
    CASE kind
      WHEN 'answer' THEN outcome IN ('meets', 'not_met', 'right_of_possession', 'competing')
      WHEN 'determination' THEN outcome IN ('chosen', 'not_chosen', 'undetermined')
      WHEN 'stay' THEN outcome IN ('court', 'study')
      WHEN 'resolution' THEN outcome IN ('favoured', 'not_favoured', 'study_ended')
      WHEN 'competing_letter' THEN outcome IS NULL
      WHEN 'notice_submitted' THEN outcome IS NULL
      WHEN 'notice_returned' THEN outcome IS NULL
      WHEN 'notice_published' THEN outcome IS NULL
      WHEN 'statement' THEN outcome IS NULL
      WHEN 'transfer' THEN outcome IS NULL
      WHEN 'withdrawn' THEN outcome IS NULL
      ELSE false
    END IS TRUE),
  CONSTRAINT nagpra_request_steps_resolved CHECK ((kind = 'resolution') = (resolved_on IS NOT NULL)),
  CONSTRAINT nagpra_request_steps_exit CHECK ((kind = 'transfer') = (exit_id IS NOT NULL)),
  CONSTRAINT nagpra_request_steps_taken_back CHECK (
    (taken_back_by IS NULL) = (taken_back_at IS NULL)
    AND (taken_back_by IS NULL) = (taken_back_reason IS NULL))
);

-- One statement and one transfer that stand, at most.
CREATE UNIQUE INDEX nagpra_request_steps_once
  ON public.nagpra_request_steps (organization_id, request_id, kind)
  WHERE kind IN ('statement', 'transfer') AND taken_back_at IS NULL;

CREATE FUNCTION public.nagpra_requests_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A repatriation request and its steps are never deleted or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'nagpra_requests_kept';
END
$$;

CREATE TRIGGER nagpra_requests_no_delete
  BEFORE DELETE ON public.nagpra_requests
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_requests_kept();
CREATE TRIGGER nagpra_requests_no_truncate
  BEFORE TRUNCATE ON public.nagpra_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_requests_kept();
CREATE TRIGGER nagpra_request_steps_no_delete
  BEFORE DELETE ON public.nagpra_request_steps
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_requests_kept();
CREATE TRIGGER nagpra_request_steps_no_truncate
  BEFORE TRUNCATE ON public.nagpra_request_steps
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_requests_kept();

CREATE FUNCTION public.nagpra_requests_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.document_id, NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.document_id, OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'A request stays with its document and who recorded it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_requests_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_requests_guard
  BEFORE UPDATE ON public.nagpra_requests
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_requests_guard();

-- A step is only ever taken back, once: everything else in it stays.
CREATE FUNCTION public.nagpra_request_steps_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.taken_back_at IS NOT NULL OR NEW.taken_back_at IS NULL
     OR (NEW.organization_id, NEW.id, NEW.request_id, NEW.seq, NEW.kind, NEW.outcome,
         NEW.done_on, NEW.resolved_on, NEW.text, NEW.late_reason, NEW.exit_id,
         NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.request_id, OLD.seq, OLD.kind, OLD.outcome,
         OLD.done_on, OLD.resolved_on, OLD.text, OLD.late_reason, OLD.exit_id,
         OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'A step of a repatriation request is only taken back, once.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_requests_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_request_steps_guard
  BEFORE UPDATE ON public.nagpra_request_steps
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_request_steps_guard();

ALTER TABLE public.nagpra_requests ENABLE ALWAYS TRIGGER nagpra_requests_no_delete;
ALTER TABLE public.nagpra_requests ENABLE ALWAYS TRIGGER nagpra_requests_no_truncate;
ALTER TABLE public.nagpra_requests ENABLE ALWAYS TRIGGER nagpra_requests_guard;
ALTER TABLE public.nagpra_request_steps ENABLE ALWAYS TRIGGER nagpra_request_steps_no_delete;
ALTER TABLE public.nagpra_request_steps ENABLE ALWAYS TRIGGER nagpra_request_steps_no_truncate;
ALTER TABLE public.nagpra_request_steps ENABLE ALWAYS TRIGGER nagpra_request_steps_guard;

-- The document's log takes the new changes.
ALTER TABLE public.nagpra_document_events
  DROP CONSTRAINT nagpra_document_events_action_check;
ALTER TABLE public.nagpra_document_events
  ADD CONSTRAINT nagpra_document_events_action_check CHECK (action IN (
    'created', 'changed', 'item_added', 'item_changed', 'item_removed',
    'extension_requested', 'extension_decided',
    'party_added', 'party_changed', 'party_removed',
    'consultation_recorded', 'consultation_changed',
    'consultation_file_added', 'consultation_file_removed',
    'notice_changed', 'request_recorded', 'request_changed',
    'request_step_recorded', 'request_step_taken_back'));
