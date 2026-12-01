-- A site's redirects from old links (T-088a, D-167). Numbered 0233,
-- reserved in docs/SPRINT.md.
--
-- site_redirects: one row per old path of a site's public host, sent on to
-- a path on the same site with a permanent redirect when nothing else
-- answers that path. Live as soon as saved (not drafted with the design,
-- D-149): a redirect only acts on links that would otherwise be "page not
-- found". The service checks both paths with core (validateSiteRedirect)
-- before writing; the checks here hold the same line in the database:
-- `from_path` is a path other than `/`; `to_path` is printable ASCII
-- starting with one `/` (never `//` or `/\`, which a browser would take to
-- another host), and never the same as `from_path`.
--
-- public_site_redirect(org, site, path) is the target for one old path, or
-- NULL: SECURITY DEFINER, owned by the migrating owner, search_path pinned,
-- every name qualified, EXECUTE left to PUBLIC (D-064, like 0159's);
-- PUBLIC_READER_FUNCTIONS in roles.ts lists it. It returns the target only,
-- never who made the redirect or when.

CREATE TABLE public.site_redirects (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  from_path text NOT NULL CHECK (
    from_path LIKE '/_%' AND char_length(from_path) <= 500 AND from_path !~ '[[:cntrl:]\\]'),
  to_path text NOT NULL CHECK (
    to_path ~ '^/[!-~]*$' AND to_path !~ '^/[/\\]' AND to_path !~ '\\'
    AND char_length(to_path) <= 500),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, from_path),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CHECK (to_path <> from_path)
);

CREATE FUNCTION public.public_site_redirect(p_org uuid, p_site uuid, p_path text)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.to_path
  FROM public.site_redirects r
  WHERE r.organization_id = p_org AND r.site_id = p_site AND r.from_path = p_path
$$;
