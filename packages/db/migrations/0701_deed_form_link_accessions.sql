-- A donor's link is made for an accession, and says when it was opened
-- (S-617, D-692; on 0207). Chat L3's own number (BUILD-LEAN.md).
--
-- accession_id: the accession the deed is for; donor_id: the donor that
-- accession named when the link was made. Both fixed for the link's life
-- (the staff note may say anything, and the accession may be renumbered or
-- its donor changed), except that a donor's record deleted later leaves
-- NULL. A link made without an accession (Donor links) has neither, as every
-- link made before this did.
--
-- opened_at: the first time an open link showed its form, stamped once. It
-- says the page was opened, not by whom: a mail scanner may open it too.
--
-- STAFF ONLY, as the rest of the table.
ALTER TABLE public.deed_form_links
  ADD COLUMN accession_id uuid,
  ADD COLUMN donor_id uuid,
  ADD COLUMN opened_at timestamptz,
  ADD CONSTRAINT deed_form_links_accession FOREIGN KEY (organization_id, accession_id)
    REFERENCES public.accessions (organization_id, id),
  ADD CONSTRAINT deed_form_links_donor FOREIGN KEY (organization_id, donor_id)
    REFERENCES public.records (organization_id, id) ON DELETE SET NULL (donor_id),
  ADD CONSTRAINT deed_form_links_donor_of CHECK (donor_id IS NULL OR accession_id IS NOT NULL);

CREATE INDEX deed_form_links_by_accession
  ON public.deed_form_links (organization_id, accession_id, created_at DESC)
  WHERE accession_id IS NOT NULL;
CREATE INDEX deed_form_links_by_donor
  ON public.deed_form_links (organization_id, donor_id) WHERE donor_id IS NOT NULL;

-- As 0207's, with the accession fixed, the donor only ever cleared, and the
-- first opening stamped once while the link is open.
CREATE OR REPLACE FUNCTION public.deed_form_links_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.revoked_at IS NOT NULL OR NEW.opened_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new link is open.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_open';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.template_id, NEW.token_hash, NEW.note,
      NEW.created_by, NEW.created_at, NEW.expires_at, NEW.accession_id)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.template_id, OLD.token_hash, OLD.note,
      OLD.created_by, OLD.created_at, OLD.expires_at, OLD.accession_id)
     OR (NEW.donor_id IS DISTINCT FROM OLD.donor_id AND NEW.donor_id IS NOT NULL)
     OR (OLD.opened_at IS NOT NULL AND NEW.opened_at IS DISTINCT FROM OLD.opened_at) THEN
    RAISE EXCEPTION 'A link never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_fixed';
  END IF;
  IF (OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL)
     AND (NEW.used_at, NEW.submission_id, NEW.revoked_at, NEW.revoked_by, NEW.opened_at)
         IS DISTINCT FROM
         (OLD.used_at, OLD.submission_id, OLD.revoked_at, OLD.revoked_by, OLD.opened_at) THEN
    RAISE EXCEPTION 'A used or revoked link doesn''t change.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_closed';
  END IF;
  RETURN NEW;
END
$$;
