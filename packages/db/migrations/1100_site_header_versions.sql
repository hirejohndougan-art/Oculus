-- Every version of a header and its menus that visitors ever saw (T-209b,
-- D-1093). Numbered 1100, in group G11's range (docs/BUILD-LEAN.md).
--
-- site_header_versions: one row each time what is live of a header or its
-- menus changed: the site's own (`owner_id` is the site's ID), or one
-- exhibit's (the exhibit's ID). `document` is `{ header, menus }` as
-- published: menus `{ main, footer?, more? }`. Numbered from 1 for each
-- owner; who published it and when. Kept for good: never changed, never
-- deleted, however many. An exhibit taken off the site keeps its versions.
-- Not read by the public host.
--
-- Whatever is live when this runs is each owner's version 1, with who
-- changed it last and when, so nothing there today is lost by the next
-- change. Safe to run again after stopping partway: it is one transaction.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_header_versions (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  document jsonb NOT NULL CONSTRAINT site_header_versions_document
    CHECK (jsonb_typeof(document) = 'object' AND document ?& ARRAY['header', 'menus']),
  published_by uuid NOT NULL REFERENCES public.users (id),
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, owner_id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_header_versions_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A version of a header is never changed or deleted.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_header_versions_fixed';
END
$$;

CREATE TRIGGER site_header_versions_fixed BEFORE UPDATE OR DELETE ON public.site_header_versions
  FOR EACH ROW EXECUTE FUNCTION public.site_header_versions_fixed();
CREATE TRIGGER site_header_versions_no_truncate BEFORE TRUNCATE ON public.site_header_versions
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_header_versions_fixed();
ALTER TABLE public.site_header_versions ENABLE ALWAYS TRIGGER site_header_versions_fixed;
ALTER TABLE public.site_header_versions ENABLE ALWAYS TRIGGER site_header_versions_no_truncate;

-- What is live of an owner's header and menus, as a version keeps it; no row
-- for a site that never published either, or an exhibit with none of its own.
CREATE FUNCTION public.site_live_header(p_org uuid, p_site uuid, p_owner uuid)
RETURNS TABLE (document jsonb, changed_by uuid, changed_at timestamptz)
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
           'header', coalesce(hf.document -> 'header', '{"blocks": []}'::jsonb),
           'menus', coalesce(sm.menus, '{"main": [], "footer": []}'::jsonb)),
         CASE WHEN hf.changed_at IS NULL OR sm.changed_at > hf.changed_at THEN sm.changed_by
              ELSE hf.changed_by END,
         greatest(sm.changed_at, hf.changed_at)
  FROM public.sites s
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  LEFT JOIN public.site_header_footers hf
    ON hf.organization_id = s.organization_id AND hf.site_id = s.id
  WHERE s.organization_id = p_org AND s.id = p_site AND p_owner = p_site
    AND (sm.site_id IS NOT NULL OR hf.site_id IS NOT NULL)
  UNION ALL
  SELECT jsonb_build_object(
           'header', e.live -> 'header',
           'menus', jsonb_build_object('main', coalesce(e.live -> 'menu', '[]'::jsonb))
                    || CASE WHEN e.live ? 'more' THEN jsonb_build_object('more', e.live -> 'more')
                            ELSE '{}'::jsonb END),
         e.live_changed_by, e.live_changed_at
  FROM public.site_page_parts e
  WHERE e.organization_id = p_org AND e.site_id = p_site AND e.id = p_owner
    AND e.kind = 'exhibit' AND e.live ? 'header'
$$;

INSERT INTO public.site_header_versions
  (organization_id, site_id, owner_id, version, document, published_by, published_at)
SELECT o.organization_id, o.site_id, o.owner_id, 1, l.document, l.changed_by, l.changed_at
FROM (SELECT organization_id, id AS site_id, id AS owner_id FROM public.sites
      UNION ALL
      SELECT organization_id, site_id, id FROM public.site_page_parts WHERE kind = 'exhibit') o
CROSS JOIN LATERAL public.site_live_header(o.organization_id, o.site_id, o.owner_id) l;
