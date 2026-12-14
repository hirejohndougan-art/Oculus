-- A shared item from a home site that is locked or restricted (S-271,
-- D-424, on D-111, D-128, D-152, D-314). Numbered 0444: round 3's range for
-- N2 (docs/SPRINT.md).
--
-- A site whose public access is `password` or `restricted` (0152) withholds
-- its whole public site on its own host; an item it shared into another
-- site (0036) showed there anyway, with its files and scans (0322), and no
-- password. John (2026-12-07): sharing may show such an item publicly, but
-- only after the person sharing it acknowledged that it (and its scans)
-- will be shown publicly on the receiving site; without that, a locked or
-- restricted home site's items and scans stay off other sites while it is
-- locked.
--
-- record_shares.shown_while_locked: the acknowledgement, given with the
-- offer by the person offering it (offered_by) and never changed after: a
-- new acknowledgement is a new offer (withdraw and offer again).
--
-- shared_record_home (0036) answers NULL, as for an unshared item, while
-- the item's home site has public access `password` or `restricted` and
-- the share wasn't acknowledged. Every public read of a shared item goes
-- through it: the item's output and files, and its scans (shared_scan_home,
-- 0322, calls it), so they all leave the receiving site together, at once,
-- and come back when the home site opens again. Its signature, owner and
-- grants are kept (CREATE OR REPLACE), so PUBLIC_READER_FUNCTIONS is
-- unchanged.

ALTER TABLE public.record_shares
  ADD COLUMN shown_while_locked boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.record_shares_acknowledgement_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.shown_while_locked IS DISTINCT FROM OLD.shown_while_locked THEN
    RAISE EXCEPTION 'A share''s acknowledgement is given with its offer and never changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_shares_acknowledgement';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_shares_acknowledgement_kept
  BEFORE UPDATE ON public.record_shares
  FOR EACH ROW EXECUTE FUNCTION public.record_shares_acknowledgement_kept();

ALTER TABLE public.record_shares ENABLE ALWAYS TRIGGER record_shares_acknowledgement_kept;

CREATE OR REPLACE FUNCTION public.shared_record_home(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH found AS (
    SELECT jsonb_build_object(
             'organizationId', r.organization_id::text,
             'siteId', r.site_id::text,
             'organizationName', o.name,
             'siteName', st.name) AS home
    FROM public.record_shares sh
    JOIN public.records r
      ON r.organization_id = sh.organization_id AND r.id = sh.record_id
    JOIN public.organizations o ON o.id = r.organization_id
    JOIN public.sites st ON st.organization_id = r.organization_id AND st.id = r.site_id
    WHERE sh.target_organization_id = p_org
      AND sh.target_site_id = p_site
      AND sh.record_id = p_record
      AND sh.state = 'accepted'
      AND public.record_public_on_site(r, r.site_id)
      AND NOT (r.organization_id = p_org AND r.site_id = p_site)
      -- S-271: a locked or restricted home site's item only when the share
      -- was acknowledged as shown publicly anyway.
      AND (sh.shown_while_locked
           OR NOT EXISTS (SELECT 1 FROM public.site_public_access a
                          WHERE a.organization_id = r.organization_id
                            AND a.site_id = r.site_id
                            AND a.access IN ('password', 'restricted')))
  )
  SELECT CASE
    WHEN (SELECT count(*) FROM found) = 1
     AND NOT EXISTS (SELECT 1 FROM public.records own
                     WHERE own.organization_id = p_org AND own.id = p_record
                       AND own.site_id = p_site)
    THEN (SELECT home FROM found)
  END
$$;
