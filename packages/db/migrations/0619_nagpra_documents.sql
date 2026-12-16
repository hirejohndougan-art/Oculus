-- NAGPRA summaries and inventories (T-171c1, D-607; core: `@oculus/core/nagpra`).
-- Built as 0619 (above main's highest, 0618), not in N12's 0600 to 0609: a
-- number below main's highest stops migrate on any database past it.
--
-- nagpra_documents: a summary (43 CFR 10.9: unassociated funerary objects,
-- sacred objects, objects of cultural patrimony) or an inventory (10.10:
-- human remains and associated funerary objects) of one site's holdings:
-- its fields (description, geographical location, acquisition history,
-- hazardous substance treatment, other information), what started the clock
-- and on what day, its deadline (worked out by core, set by staff, or moved
-- by a granted extension) and the day it was completed. Never deleted: it is
-- the museum's record of its duty.
--
-- nagpra_document_items: the marked records it covers, each with its counts
-- (individuals and associated funerary objects for an inventory, the
-- estimated number for a summary) and, in an inventory, its determination.
-- No foreign key to the record: an entry stays when its record goes.
--
-- nagpra_document_extensions: an extension asked for before the deadline,
-- with the consulting parties who agreed in writing, the plan and the
-- funding proposal; then granted (with its new deadline) or denied, once.
--
-- nagpra_document_events: every change, append-only, kept for good.
--
-- STAFF ONLY: nothing public reads these tables, and each record listed is
-- marked (0595), so never public. Reading needs `nagpra.view`, changing
-- `nagpra.edit`, both for the site's whole catalog (the service checks).

CREATE TABLE public.nagpra_documents (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('summary', 'inventory')),
  title text NOT NULL
    CHECK (char_length(title) BETWEEN 1 AND 300 AND title !~ '[\x01-\x1f\x7f]'),
  situation text NOT NULL
    CHECK (situation IN ('acquired', 'located', 'federal_funds', 'submitted_before_2024')),
  situation_on date,
  due_on date NOT NULL,
  due_source text NOT NULL CHECK (due_source IN ('worked_out', 'staff', 'extension')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 4000),
  acquisition text NOT NULL DEFAULT '' CHECK (char_length(acquisition) <= 4000),
  hazards text NOT NULL DEFAULT '' CHECK (char_length(hazards) <= 4000),
  other text NOT NULL DEFAULT '' CHECK (char_length(other) <= 4000),
  completed_on date,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT nagpra_documents_situation_shape
    CHECK ((situation = 'submitted_before_2024') = (situation_on IS NULL)
           AND (situation <> 'submitted_before_2024' OR kind = 'inventory'))
);

CREATE INDEX nagpra_documents_site
  ON public.nagpra_documents (organization_id, site_id, due_on);

CREATE TABLE public.nagpra_document_items (
  organization_id uuid NOT NULL,
  document_id uuid NOT NULL,
  record_id uuid NOT NULL,
  -- Individuals: an inventory's entries only (null in a summary's).
  individuals integer CHECK (individuals BETWEEN 0 AND 1000000),
  objects integer NOT NULL DEFAULT 0 CHECK (objects BETWEEN 0 AND 1000000),
  determination text CHECK (determination IN (
    'lineal_descendant', 'clearly_identified', 'reasonably_identified', 'none')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 4000),
  added_by uuid NOT NULL REFERENCES public.users (id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, document_id, record_id),
  FOREIGN KEY (organization_id, document_id)
    REFERENCES public.nagpra_documents (organization_id, id),
  CONSTRAINT nagpra_document_items_summary_shape
    CHECK ((individuals IS NULL) <= (determination IS NULL))
);

CREATE INDEX nagpra_document_items_record
  ON public.nagpra_document_items (organization_id, record_id);

CREATE TABLE public.nagpra_document_extensions (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  document_id uuid NOT NULL,
  requested_on date NOT NULL,
  agreed_by text[] NOT NULL
    CHECK (cardinality(agreed_by) BETWEEN 1 AND 50
           AND array_position(agreed_by, NULL) IS NULL
           AND array_ndims(agreed_by) = 1),
  plan text NOT NULL CHECK (char_length(plan) BETWEEN 1 AND 4000),
  funding text NOT NULL DEFAULT '' CHECK (char_length(funding) <= 4000),
  -- The deadline when it was asked for, kept as evidence.
  due_before date NOT NULL CHECK (requested_on <= due_before),
  outcome text NOT NULL DEFAULT 'requested' CHECK (outcome IN ('requested', 'granted', 'denied')),
  decided_on date,
  new_due_on date,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, document_id)
    REFERENCES public.nagpra_documents (organization_id, id),
  CONSTRAINT nagpra_document_extensions_outcome_shape
    CHECK ((outcome = 'requested') = (decided_on IS NULL AND decided_by IS NULL)
           AND (outcome = 'granted') = (new_due_on IS NOT NULL)
           AND (decided_on IS NULL OR decided_on >= requested_on)
           AND (new_due_on IS NULL OR new_due_on > due_before))
);

CREATE INDEX nagpra_document_extensions_document
  ON public.nagpra_document_extensions (organization_id, document_id, requested_on);

-- One extension waits for an answer at a time.
CREATE UNIQUE INDEX nagpra_document_extensions_one_waiting
  ON public.nagpra_document_extensions (organization_id, document_id)
  WHERE outcome = 'requested';

-- An extension is decided once: only its outcome, day, new deadline and who
-- decided change, from requested; never deleted.
CREATE FUNCTION public.nagpra_document_extensions_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'An extension is never deleted.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_document_extensions_kept';
  END IF;
  IF OLD.outcome <> 'requested'
     OR (NEW.organization_id, NEW.id, NEW.document_id, NEW.requested_on, NEW.agreed_by,
         NEW.plan, NEW.funding, NEW.due_before, NEW.recorded_by, NEW.recorded_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.document_id, OLD.requested_on, OLD.agreed_by,
         OLD.plan, OLD.funding, OLD.due_before, OLD.recorded_by, OLD.recorded_at) THEN
    RAISE EXCEPTION 'An extension is decided once and never changed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_document_extensions_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_document_extensions_guard
  BEFORE UPDATE OR DELETE ON public.nagpra_document_extensions
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_document_extensions_guard();

CREATE TABLE public.nagpra_document_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  -- No foreign key: the log is kept for good.
  document_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  action text NOT NULL CHECK (action IN (
    'created', 'changed', 'item_added', 'item_changed', 'item_removed',
    'extension_requested', 'extension_decided')),
  -- What changed, as the service wrote it (at most a few kilobytes).
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(detail) = 'object' AND octet_length(detail::text) <= 20000),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX nagpra_document_events_document
  ON public.nagpra_document_events (organization_id, document_id, occurred_at DESC);

CREATE FUNCTION public.nagpra_document_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_document_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_document_events_check_new
  BEFORE INSERT ON public.nagpra_document_events
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_document_events_check_new();

CREATE FUNCTION public.nagpra_document_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'nagpra_document_events_append_only';
END
$$;

CREATE TRIGGER nagpra_document_events_append_only
  BEFORE UPDATE OR DELETE ON public.nagpra_document_events
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_document_events_append_only();

CREATE TRIGGER nagpra_document_events_no_truncate
  BEFORE TRUNCATE ON public.nagpra_document_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_document_events_append_only();

-- Summaries, inventories and their extensions are never emptied either.
CREATE FUNCTION public.nagpra_documents_no_truncate() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'NAGPRA summaries and inventories are never emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'nagpra_documents_kept';
END
$$;

CREATE TRIGGER nagpra_documents_no_truncate
  BEFORE TRUNCATE ON public.nagpra_documents
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_documents_no_truncate();

CREATE TRIGGER nagpra_document_extensions_no_truncate
  BEFORE TRUNCATE ON public.nagpra_document_extensions
  FOR EACH STATEMENT EXECUTE FUNCTION public.nagpra_documents_no_truncate();

ALTER TABLE public.nagpra_document_extensions
  ENABLE ALWAYS TRIGGER nagpra_document_extensions_guard;
ALTER TABLE public.nagpra_document_extensions
  ENABLE ALWAYS TRIGGER nagpra_document_extensions_no_truncate;
ALTER TABLE public.nagpra_document_events ENABLE ALWAYS TRIGGER nagpra_document_events_check_new;
ALTER TABLE public.nagpra_document_events ENABLE ALWAYS TRIGGER nagpra_document_events_append_only;
ALTER TABLE public.nagpra_document_events ENABLE ALWAYS TRIGGER nagpra_document_events_no_truncate;
ALTER TABLE public.nagpra_documents ENABLE ALWAYS TRIGGER nagpra_documents_no_truncate;
