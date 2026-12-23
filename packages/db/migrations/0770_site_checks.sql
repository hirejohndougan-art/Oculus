-- Marks that a site's live pages, header and footer passed Oculus's checks
-- (S-551, D-761). Numbered 0770, chat L10's range (docs/BUILD-LEAN.md).
--
-- site_checks: one row per site and document (`pages`, `header_footer`),
-- written by the service right after its full check of that document: the
-- version of the checks it passed (core's SITE_CHECK_VERSION) and one mark
-- per part of it (a page, a global block, an exhibit, the header and
-- footer), each a SHA-256 of the part's exact contents, its kind and that
-- version. The public host works out the same hash of what it was given and
-- trusts a part only when its mark is here; anything else (a part changed
-- by hand, restored from elsewhere or checked by older rules) is checked in
-- full again before it is drawn. So a row can be missing, old or for
-- another version of the document without harm, and holds no version to
-- conflict with. A database that is updated starts with no rows; the
-- background job writes them.
--
-- public_site_checks(org, site) is what the public host reads: every mark
-- of the site, or an empty object. The public reader can read no table
-- (D-080), so it is a SECURITY DEFINER function owned by the migrating
-- owner, search_path pinned, every name qualified, EXECUTE left to PUBLIC
-- (D-064), listed in roles.ts's PUBLIC_READER_FUNCTIONS. Hashes only: never
-- who, when or what.

CREATE TABLE public.site_checks (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  part text NOT NULL CHECK (part IN ('pages', 'header_footer')),
  check_version text NOT NULL CHECK (check_version ~ '^[0-9a-f]{16,64}$'),
  marks jsonb NOT NULL
    CHECK (jsonb_typeof(marks) = 'array' AND jsonb_array_length(marks) <= 200),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, part),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.public_site_checks(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(
    jsonb_object_agg(c.part, jsonb_build_object('version', c.check_version, 'marks', c.marks)),
    '{}'::jsonb)
  FROM public.site_checks c
  WHERE c.organization_id = p_org AND c.site_id = p_site
$$;
