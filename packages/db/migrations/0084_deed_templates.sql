-- Deed of gift templates (T-069c, D-145, on D-139's format). Numbered 0084,
-- reserved for T-069c in docs/SPRINT.md above main's 0058 and every number
-- reserved on branches.
--
-- deed_templates: one row per template of an organization: its status
-- (draft, approved, retired), its current version, the version approved
-- (what donors are sent, T-067; a later save makes a new current version
-- and leaves the approved one as it was until it is approved again), and
-- what it was copied from (a starter's key or another template's ID).
--
-- deed_template_versions: every saved version, append-only (the writer may
-- only insert): the JSON core's validateDeedTemplate accepted. A signed
-- deed names the version it was signed on (T-067), so it always reads
-- that exact wording.
--
-- deed_template_events: who created, saved, approved and retired which
-- template version, when; append-only. Approving is in the change log
-- (DEED_TEMPLATES.md §1).
--
-- deed_template_sites: which of its organization's templates each site
-- offers (a site may offer several; T-067 opens only approved ones).
--
-- Nothing here is public: the public reader reads none of these tables
-- (T-067 adds what a donor's form needs).

CREATE TABLE public.deed_templates (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  status text NOT NULL CHECK (status IN ('draft', 'approved', 'retired')),
  current_version integer NOT NULL CHECK (current_version >= 1),
  approved_version integer
    CHECK (approved_version IS NULL OR (approved_version >= 1 AND approved_version <= current_version)),
  copied_from text CHECK (copied_from IS NULL OR (copied_from <> '' AND length(copied_from) <= 100)),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id),
  CHECK (status <> 'approved' OR approved_version IS NOT NULL),
  CHECK (status <> 'draft' OR approved_version IS NULL)
);

CREATE TRIGGER zzzz_deed_templates_keep_identity BEFORE UPDATE ON public.deed_templates
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity('organization_id', 'id');
ALTER TABLE public.deed_templates ENABLE ALWAYS TRIGGER zzzz_deed_templates_keep_identity;

-- A change moves the current version on by one or keeps it; a retired
-- template stays retired (deeds signed on it keep it); an approved version
-- only moves forward.
CREATE FUNCTION public.deed_templates_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.current_version NOT IN (OLD.current_version, OLD.current_version + 1) THEN
    RAISE EXCEPTION 'A deed template''s save is its next version.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'deed_templates_next_version';
  END IF;
  IF OLD.status = 'retired' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'A retired deed template doesn''t change.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'deed_templates_retired';
  END IF;
  IF OLD.approved_version IS NOT NULL
     AND (NEW.approved_version IS NULL OR NEW.approved_version < OLD.approved_version) THEN
    RAISE EXCEPTION 'An approved deed template''s approved version only moves forward.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'deed_templates_approved_forward';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER deed_templates_check_change BEFORE UPDATE ON public.deed_templates
  FOR EACH ROW EXECUTE FUNCTION public.deed_templates_check_change();
ALTER TABLE public.deed_templates ENABLE ALWAYS TRIGGER deed_templates_check_change;

CREATE TABLE public.deed_template_versions (
  organization_id uuid NOT NULL,
  template_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL
    CHECK (jsonb_typeof(definition) = 'object'
           AND definition ->> 'format' = 'oculus-deed-template'),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, template_id, version),
  FOREIGN KEY (organization_id, template_id) REFERENCES public.deed_templates (organization_id, id)
);

CREATE TABLE public.deed_template_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL,
  template_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('created', 'saved', 'approved', 'retired')),
  version integer NOT NULL CHECK (version >= 1),
  actor uuid NOT NULL REFERENCES public.users (id),
  at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, template_id, version)
    REFERENCES public.deed_template_versions (organization_id, template_id, version)
);

CREATE INDEX deed_template_events_template
  ON public.deed_template_events (organization_id, template_id, id);

CREATE TABLE public.deed_template_sites (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  template_id uuid NOT NULL,
  PRIMARY KEY (organization_id, site_id, template_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, template_id) REFERENCES public.deed_templates (organization_id, id)
);
