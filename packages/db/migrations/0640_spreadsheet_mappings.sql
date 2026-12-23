-- Spreadsheet import's saved columns and its updates (T-116, D-646).
--
-- spreadsheet_mappings: which column fills what, saved under a name so the
-- next spreadsheet of the same shape needs no matching. Shared by everyone
-- who imports on the site. `contents` is core's SheetMapping (headings and
-- targets only, never a cell).
--
-- spreadsheet_updates: each time records were updated from a spreadsheet,
-- what the update did to each record, so it can be undone later. `steps` is
-- the service's list of SheetUpdateStep: record IDs, version numbers, and a
-- position or place before; never a field's value (those are in the
-- record's own versions). One is its maker's alone; the service keeps the
-- newest few of each person's.
--
-- STAFF ONLY: nothing public reads either. Both go with their site.

CREATE TABLE public.spreadsheet_mappings (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT spreadsheet_mappings_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL CONSTRAINT spreadsheet_mappings_name
    CHECK (char_length(name) BETWEEN 1 AND 100 AND name !~ '[\x01-\x1f\x7f]'),
  template_key text NOT NULL CONSTRAINT spreadsheet_mappings_template
    CHECK (char_length(template_key) BETWEEN 1 AND 200),
  contents jsonb NOT NULL CONSTRAINT spreadsheet_mappings_contents
    CHECK (jsonb_typeof(contents) = 'object'
           AND jsonb_typeof(contents -> 'columns') = 'object'
           AND octet_length(contents::text) <= 200000),
  version integer NOT NULL CONSTRAINT spreadsheet_mappings_version CHECK (version >= 1),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX spreadsheet_mappings_one_name
  ON public.spreadsheet_mappings (organization_id, site_id, lower(name));

CREATE TABLE public.spreadsheet_updates (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT spreadsheet_updates_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  made_by uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  file_name text NOT NULL CONSTRAINT spreadsheet_updates_file_name
    CHECK (char_length(file_name) BETWEEN 1 AND 255 AND file_name !~ '[\x01-\x1f\x7f]'),
  steps jsonb NOT NULL CONSTRAINT spreadsheet_updates_steps
    CHECK (jsonb_typeof(steps) = 'array' AND octet_length(steps::text) <= 8000000),
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE INDEX spreadsheet_updates_own
  ON public.spreadsheet_updates (organization_id, site_id, made_by, made_at DESC);
