-- Unfinished wizards (T-179, D-385; core: wizard-drafts.ts). Migration 0416,
-- reserved for batch O4 in docs/SPRINT.md.
--
-- wizard_drafts: what a guided wizard has been told so far, saved after each
-- step so its person can stop and pick it up later. A draft is its owner's
-- alone, on one site: nobody else reads it, not even a system manager
-- through the service, as it may hold staff-only answers typed before any
-- record exists. Nothing here is a record: the record is saved at the end
-- through the ordinary save, with its checks, approval step and change log.
--
-- `contents` is core's WizardDraftContents: the step reached, the answers as
-- the admin's form keeps them, and the questions answered "not sure". A
-- draft goes when its owner deletes it, finishes the wizard, or is deleted;
-- and when its site is deleted. `version` counts the owner's saves.
--
-- STAFF ONLY: nothing public reads this table. The writer may INSERT, UPDATE
-- and DELETE (roles.ts). Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.wizard_drafts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT wizard_drafts_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  owner_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  site_id uuid NOT NULL,
  wizard text NOT NULL CONSTRAINT wizard_drafts_wizard_shape
    CHECK (wizard ~ '^[a-z][a-z0-9-]{0,39}$'),
  label text NOT NULL CONSTRAINT wizard_drafts_label_shape
    CHECK (char_length(label) BETWEEN 1 AND 200 AND label !~ '[\x01-\x1f\x7f]'),
  contents jsonb NOT NULL CONSTRAINT wizard_drafts_contents_shape
    CHECK (jsonb_typeof(contents) = 'object'
           AND jsonb_typeof(contents -> 'answers') = 'object'
           AND jsonb_typeof(contents -> 'notSure') = 'array'
           AND octet_length(contents::text) <= 400000),
  version integer NOT NULL CONSTRAINT wizard_drafts_version_range CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX wizard_drafts_owner ON public.wizard_drafts (organization_id, owner_id, site_id);

CREATE FUNCTION public.wizard_drafts_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.owner_id, NEW.site_id, NEW.wizard, NEW.created_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.owner_id, OLD.site_id, OLD.wizard, OLD.created_at) THEN
    RAISE EXCEPTION 'A wizard draft keeps its organization, ID, owner, site, wizard and creation time.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'wizard_drafts_identity';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each save of a wizard draft is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'wizard_drafts_version';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER wizard_drafts_guard BEFORE UPDATE ON public.wizard_drafts
  FOR EACH ROW EXECUTE FUNCTION public.wizard_drafts_guard();
ALTER TABLE public.wizard_drafts ENABLE ALWAYS TRIGGER wizard_drafts_guard;
