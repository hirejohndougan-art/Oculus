-- NAGPRA consultation (T-171d1, D-635; core: `@oculus/core/nagpra`). Numbered
-- above every number on main and on the held branches (T-166's 0624).
--
-- nagpra_document_parties: the consulting parties of one summary or
-- inventory (0619), each an agent authority record (T-138: a person, family
-- or organization) with its kind under 43 CFR 10.1: an Indian Tribe, a
-- Native Hawaiian organization or a lineal descendant. No foreign key to the
-- record: a party stays named when its record goes. A party named by a
-- consultation can't be taken off (the service checks).
--
-- nagpra_consultations: the museum's record of consultation (10.9(b),
-- 10.10(b)): the day a communication was sent or a meeting held, how (email
-- with proof of receipt, personal delivery, a private delivery service,
-- certified mail, a meeting, a call), the parties it went to, who was
-- present, the proof of receipt and the day it was received, the days given
-- for an answer and the answer's due day (counted by core from the day sent,
-- past a weekend or Federal holiday: 10.1(f)), and the outcome
-- (concurrence, disagreement, nonresponse, or not yet known). Changed, with
-- every change logged; never deleted or emptied.
--
-- STAFF ONLY, as 0619's tables: nothing public reads these, reading needs
-- `nagpra.view`, changing `nagpra.edit`, both for the site's whole catalog
-- (the service checks).

CREATE TABLE public.nagpra_document_parties (
  organization_id uuid NOT NULL,
  document_id uuid NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL
    CHECK (kind IN ('indian_tribe', 'native_hawaiian_organization', 'lineal_descendant')),
  added_by uuid NOT NULL REFERENCES public.users (id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, document_id, record_id),
  FOREIGN KEY (organization_id, document_id)
    REFERENCES public.nagpra_documents (organization_id, id)
);

CREATE INDEX nagpra_document_parties_record
  ON public.nagpra_document_parties (organization_id, record_id);

CREATE TABLE public.nagpra_consultations (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  document_id uuid NOT NULL,
  held_on date NOT NULL,
  method text NOT NULL CHECK (method IN (
    'email', 'personal_delivery', 'delivery_service', 'certified_mail',
    'meeting', 'phone', 'video', 'other')),
  subject text NOT NULL
    CHECK (char_length(subject) BETWEEN 1 AND 300 AND subject !~ '[\x01-\x1f\x7f]'),
  parties uuid[] NOT NULL
    CHECK (cardinality(parties) BETWEEN 1 AND 50
           AND array_position(parties, NULL) IS NULL
           AND array_ndims(parties) = 1),
  present text NOT NULL DEFAULT '' CHECK (char_length(present) <= 4000),
  proof text NOT NULL DEFAULT '' CHECK (char_length(proof) <= 1000),
  received_on date CHECK (received_on >= held_on),
  response_days integer CHECK (response_days BETWEEN 1 AND 365),
  response_due_on date,
  outcome text NOT NULL DEFAULT 'pending'
    CHECK (outcome IN ('pending', 'concurrence', 'disagreement', 'nonresponse')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, document_id)
    REFERENCES public.nagpra_documents (organization_id, id),
  CONSTRAINT nagpra_consultations_due_shape
    CHECK ((response_days IS NULL) = (response_due_on IS NULL)
           AND (response_due_on IS NULL OR response_due_on > held_on))
);

CREATE INDEX nagpra_consultations_document
  ON public.nagpra_consultations (organization_id, document_id, held_on DESC);

CREATE FUNCTION public.nagpra_consultations_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The record of consultation is never deleted or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'nagpra_consultations_kept';
END
$$;

CREATE TRIGGER nagpra_consultations_no_delete
  BEFORE DELETE ON public.nagpra_consultations
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_consultations_kept();

CREATE TRIGGER nagpra_consultations_no_truncate
  BEFORE TRUNCATE ON public.nagpra_consultations
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_consultations_kept();

-- Who it was with, when, and by whom it was first recorded never change.
CREATE FUNCTION public.nagpra_consultations_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.document_id, NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.document_id, OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'A consultation stays with its document and who recorded it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_consultations_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_consultations_guard
  BEFORE UPDATE ON public.nagpra_consultations
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_consultations_guard();

ALTER TABLE public.nagpra_consultations ENABLE ALWAYS TRIGGER nagpra_consultations_no_delete;
ALTER TABLE public.nagpra_consultations ENABLE ALWAYS TRIGGER nagpra_consultations_no_truncate;
ALTER TABLE public.nagpra_consultations ENABLE ALWAYS TRIGGER nagpra_consultations_guard;

-- The document's log takes the new changes.
ALTER TABLE public.nagpra_document_events
  DROP CONSTRAINT nagpra_document_events_action_check;
ALTER TABLE public.nagpra_document_events
  ADD CONSTRAINT nagpra_document_events_action_check CHECK (action IN (
    'created', 'changed', 'item_added', 'item_changed', 'item_removed',
    'extension_requested', 'extension_decided',
    'party_added', 'party_changed', 'party_removed',
    'consultation_recorded', 'consultation_changed'));
