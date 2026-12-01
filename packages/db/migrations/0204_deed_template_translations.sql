-- Deed template translations (T-069f, D-146, on D-145). Built as 0085;
-- numbered 0204, above every migration on main, as reserved for MT1 in
-- docs/SPRINT.md, after T-069c's 0203.
--
-- A translation is a template of its own (its own versions, its own
-- approval: DEED_TEMPLATES.md §1, "each language version is approved on
-- its own") in the same family as the template it translates. family_id
-- names the family's first template; a family has at most one template per
-- language. A template's language is fixed (language, kept equal to its
-- versions' "language" by the service); another language is a translation.
-- Neither column ever changes.

ALTER TABLE public.deed_templates ADD COLUMN family_id uuid;
ALTER TABLE public.deed_templates ADD COLUMN language text;

-- Templates made before this migration are each a family of one, in the
-- language of their current version. The change check (0203) refuses any
-- change to a retired row, so it is off for this one statement.
ALTER TABLE public.deed_templates DISABLE TRIGGER deed_templates_check_change;
UPDATE public.deed_templates t
SET family_id = t.id,
    language = (SELECT v.definition ->> 'language' FROM public.deed_template_versions v
                WHERE v.organization_id = t.organization_id AND v.template_id = t.id
                  AND v.version = t.current_version);
ALTER TABLE public.deed_templates ENABLE ALWAYS TRIGGER deed_templates_check_change;

ALTER TABLE public.deed_templates ALTER COLUMN family_id SET NOT NULL;
ALTER TABLE public.deed_templates ALTER COLUMN language SET NOT NULL;
ALTER TABLE public.deed_templates
  ADD CONSTRAINT deed_templates_language CHECK (language ~ '^[a-z]{2,3}(-[A-Z]{2})?$');
ALTER TABLE public.deed_templates
  ADD CONSTRAINT deed_templates_family
    FOREIGN KEY (organization_id, family_id) REFERENCES public.deed_templates (organization_id, id);
ALTER TABLE public.deed_templates
  ADD CONSTRAINT deed_templates_one_per_language UNIQUE (organization_id, family_id, language);

DROP TRIGGER zzzz_deed_templates_keep_identity ON public.deed_templates;
CREATE TRIGGER zzzz_deed_templates_keep_identity BEFORE UPDATE ON public.deed_templates
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity('organization_id', 'id', 'family_id', 'language');
ALTER TABLE public.deed_templates ENABLE ALWAYS TRIGGER zzzz_deed_templates_keep_identity;
