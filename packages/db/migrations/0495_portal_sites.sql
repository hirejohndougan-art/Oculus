-- A shared portal across organizations (T-161, D-489). Numbered 0495
-- (N10's range, SPRINT.md round 3).
--
-- One install can serve a portal: a public site (named by the install's
-- settings, OCULUS_PORTAL_SITE) that searches the published records of the
-- sites other organizations on the install opt in, each record linking to
-- its own site and naming its holding organization and site. A row here is
-- one organization's choice to put one of its sites in the portal, made by
-- one of its system managers; deleting it takes the site out. Nothing else
-- of the organization is read: the portal lists candidates from the public
-- search index (what the background pass built from public output) and
-- reads every one again through the public reader for its own site before
-- showing anything (D-080, D-153).
--
-- The writer may INSERT and DELETE rows (roles.ts); the public reader reads
-- nothing here.

CREATE TABLE public.portal_sites (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  joined_by uuid NOT NULL REFERENCES public.users (id),
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);
