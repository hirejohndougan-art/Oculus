-- PastPerfect imports (S-554, D-720): what each import made, so it can go on
-- after a pause and be undone.
--
-- pastperfect_imports: one import of a set of files on a site, by the
-- files' SHA-256. pastperfect_import_steps: one row for each thing it made
-- or matched, by `key`: the table and row it came from (`objects:12`), or a
-- hash for a name that has no row of its own. Never a cell's words: only
-- IDs, so no donor's name or amount is kept twice.
--
-- STAFF ONLY: nothing public reads either. Both go with their site.

CREATE TABLE public.pastperfect_imports (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT pastperfect_imports_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  made_by uuid NOT NULL REFERENCES public.users (id),
  sha256 text NOT NULL CONSTRAINT pastperfect_imports_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Set when an undo begins: nothing more is brought in under it.
  undone_at timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE INDEX pastperfect_imports_site
  ON public.pastperfect_imports (organization_id, site_id, started_at DESC);

CREATE TABLE public.pastperfect_import_steps (
  organization_id uuid NOT NULL,
  import_id uuid NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  key text NOT NULL CONSTRAINT pastperfect_import_steps_key
    CHECK (key ~ '^[a-z_]+(:[a-z0-9_]+){1,3}$' AND char_length(key) <= 120),
  thing text NOT NULL CONSTRAINT pastperfect_import_steps_thing
    CHECK (thing ~ '^[a-z_]{1,40}$'),
  -- What it made or matched; a valuation's or a move's is the record it is of.
  target_id uuid,
  -- False when it was here before the import, which an undo leaves alone.
  made boolean NOT NULL,
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone text CONSTRAINT pastperfect_import_steps_undone CHECK (undone IN ('undone', 'left')),
  PRIMARY KEY (organization_id, import_id, key),
  FOREIGN KEY (organization_id, import_id)
    REFERENCES public.pastperfect_imports (organization_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX pastperfect_import_steps_order
  ON public.pastperfect_import_steps (organization_id, import_id, seq);
