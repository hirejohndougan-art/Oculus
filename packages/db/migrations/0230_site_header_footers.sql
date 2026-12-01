-- A site's header and footer, live (T-084f1, D-161). Numbered 0230, reserved
-- in docs/SPRINT.md.
--
-- site_header_footers: one row per site whose header and footer were ever
-- published: `{ header: { blocks }, footer: { blocks } }` as core's
-- validateSiteHeaderFooter accepts it (checked whole by the service before
-- it writes, and again when read), a version every change raises by 1, who
-- changed it and when. Never deleted. The draft is the `header_footer` part
-- of site_design_drafts (0156).
--
-- public_site_look (0150, 0159) gains `headerFooter`, the live document as
-- stored, and its `publicRecords` now also covers the records the header
-- and footer link to; the public pages draw them (T-084f2).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_header_footers (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_header_footers_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of the header and footer is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_header_footers_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first header and footer are version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_header_footers_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A header and footer never move to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_header_footers_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of the header and footer is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_header_footers_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_header_footers_step BEFORE INSERT OR UPDATE ON public.site_header_footers
  FOR EACH ROW EXECUTE FUNCTION public.site_header_footers_step();

ALTER TABLE public.site_header_footers ENABLE ALWAYS TRIGGER site_header_footers_step;

CREATE OR REPLACE FUNCTION public.public_site_look(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'siteName', s.name,
    'theme', t.theme,
    'adjustments', st.adjustments,
    'logo', CASE WHEN l.site_id IS NULL THEN NULL ELSE jsonb_build_object(
      'sha256', l.sha256,
      'size', l.byte_size,
      'mediaType', l.media_type,
      'width', l.width,
      'height', l.height,
      'description', l.description,
      'version', l.version,
      'scanState', fs.state,
      'scanFailure', fs.failure,
      'scanQueued', fs.next_attempt_at IS NOT NULL,
      'rescanRequested', fs.rescan_requested_at IS NOT NULL,
      'released', fs.released_at IS NOT NULL) END,
    'menus', sm.menus,
    'headerFooter', hf.document,
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
             ELSE '[]'::jsonb END) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = s.organization_id
        AND public.record_public_on_site(r, s.id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(
            jsonb_build_array(coalesce(sm.menus, '{}'::jsonb), coalesce(hf.document, '{}'::jsonb)),
            'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')))
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  LEFT JOIN public.site_pages sp ON sp.organization_id = s.organization_id AND sp.site_id = s.id
  LEFT JOIN public.site_header_footers hf
    ON hf.organization_id = s.organization_id AND hf.site_id = s.id
  WHERE s.organization_id = p_org AND s.id = p_site
$$;
