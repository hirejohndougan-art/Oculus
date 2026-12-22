-- The same spreadsheet saved twice (T-116 part, D-378): each file whose
-- rows were saved as drafts on a site, by its SHA-256, with how many drafts
-- it made, who saved it first and when, and when last. Saving it again on
-- that site is refused until the person says it is meant (the API's
-- `again=1`). Numbered above every number on main and the held branches
-- (T-171d's 0625).
--
-- STAFF ONLY: nothing public reads it. No file content is kept, only its
-- hash; the row goes with its site.

CREATE TABLE public.spreadsheet_import_files (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT spreadsheet_import_files_sha256
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created integer NOT NULL CONSTRAINT spreadsheet_import_files_created
    CHECK (created >= 0),
  times integer NOT NULL DEFAULT 1 CONSTRAINT spreadsheet_import_files_times CHECK (times >= 1),
  first_saved_by uuid NOT NULL REFERENCES public.users (id),
  first_saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, sha256),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);
