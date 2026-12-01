-- Which fields a site's public pages leave out (T-082a, D-164, D-026).
-- Numbered 0161, reserved in docs/SPRINT.md.
--
-- site_field_displays: one row per site whose field toggles were ever
-- published: `{ hidden: { <template key>: [<field key>, ...] } }` as core's
-- validateSiteFieldDisplay accepts it (checked whole by the service before
-- it writes, and again when read), a version every change raises by 1, who
-- changed it and when. Never deleted (hiding nothing is `{ "hidden": {} }`).
-- The draft is the `page_templates` part of site_design_drafts (0156).
--
-- public_site_hidden_fields(org, site, template) is what the public output
-- reads (T-082b): the field keys the live document hides for records of
-- that template on that site, as a JSON array of strings ('[]' when none).
-- The public reader can read no table (D-080), so it is a SECURITY DEFINER
-- function owned by the migrating owner, search_path pinned, every name
-- qualified, EXECUTE left to PUBLIC (D-064), listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS. It returns field keys only: never a draft, never
-- who changed what or when. Hiding only narrows what a site sends, so the
-- worst a wrong answer can do is show less.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_field_displays (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_field_displays_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s field display is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_field_displays_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first field display is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_field_displays_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A field display never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_field_displays_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a field display is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_field_displays_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_field_displays_step BEFORE INSERT OR UPDATE ON public.site_field_displays
  FOR EACH ROW EXECUTE FUNCTION public.site_field_displays_step();

ALTER TABLE public.site_field_displays ENABLE ALWAYS TRIGGER site_field_displays_step;

CREATE FUNCTION public.public_site_hidden_fields(p_org uuid, p_site uuid, p_template text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT jsonb_agg(f.value ORDER BY f.value #>> '{}')
    FROM public.site_field_displays d
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(d.document -> 'hidden' -> p_template) = 'array'
           THEN d.document -> 'hidden' -> p_template
           ELSE '[]'::jsonb END) AS f(value)
    WHERE d.organization_id = p_org AND d.site_id = p_site
      AND jsonb_typeof(d.document -> 'hidden') = 'object'
      AND jsonb_typeof(f.value) = 'string'), '[]'::jsonb)
$$;
