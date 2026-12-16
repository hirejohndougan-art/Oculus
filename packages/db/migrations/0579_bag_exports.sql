-- BagIt export (T-144b5, D-547): bags (RFC 8493) of a record, a collection
-- or a whole site, built by the background job in resumable steps into a
-- private folder beside the backups, never inside a request. N17's range
-- (round 3); built as 0538 while main was past it; renumbered 0579 by
-- train-M3-12, above main's highest (as 0536 and 0537 were).
--
-- 1. bag_settings: whether the organization allows full bags (John's
--    answer 6: bags hold public data only unless the organization turns
--    full bags on). One row per organization once saved; no row is off.
CREATE TABLE public.bag_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  full_bags boolean NOT NULL,
  version integer NOT NULL CONSTRAINT bag_settings_version CHECK (version >= 1),
  changed_by text NOT NULL CONSTRAINT bag_settings_changed_by_format
    CHECK (changed_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 2. bag_exports: one row per bag asked for. `written_bytes` is how much of
--    the unfinished tar file is committed: a run that resumes cuts the file
--    back to it, so a step a killed run left half-written is written again.
CREATE TABLE public.bag_exports (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT bag_exports_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  scope text NOT NULL CONSTRAINT bag_exports_scope CHECK (scope IN ('record', 'collection', 'site')),
  -- The record or collection (an archival unit) it is of; none for a site.
  -- No foreign key: a bag outlives a record deleted later.
  record_id uuid CONSTRAINT bag_exports_record_v4
    CHECK (record_id IS NULL OR record_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  -- The public site whose view a public bag holds; none for a full bag.
  site_id uuid,
  contents text NOT NULL CONSTRAINT bag_exports_contents CHECK (contents IN ('public', 'full')),
  state text NOT NULL DEFAULT 'waiting'
    CONSTRAINT bag_exports_state CHECK (state IN ('waiting', 'building', 'done', 'failed', 'removed')),
  name text NOT NULL CONSTRAINT bag_exports_name_format
    CHECK (name ~ '^oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$'),
  asked_by text NOT NULL CONSTRAINT bag_exports_asked_by_format
    CHECK (asked_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at timestamptz,
  -- Until when the run building it holds it (renewed as it goes): another
  -- run takes a bag up only once this has passed (a killed run's bag waits
  -- at most this long).
  lease_until timestamptz,
  -- The run holding it now (a random token each claim): every write of a
  -- run names it, so a run whose lease ran out can't commit or finish.
  lease_token uuid,
  -- When a run last took it up (bags of several organizations take turns),
  -- and how many runs in a row took it up without committing a record: past
  -- a few, the bag fails (`no_progress`) instead of being tried for ever.
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CONSTRAINT bag_exports_attempts CHECK (attempts >= 0),
  finished_at timestamptz,
  records integer NOT NULL DEFAULT 0 CONSTRAINT bag_exports_records CHECK (records >= 0),
  payload_files integer NOT NULL DEFAULT 0
    CONSTRAINT bag_exports_payload_files CHECK (payload_files >= 0),
  payload_bytes bigint NOT NULL DEFAULT 0
    CONSTRAINT bag_exports_payload_bytes CHECK (payload_bytes >= 0),
  written_bytes bigint NOT NULL DEFAULT 0
    CONSTRAINT bag_exports_written_bytes CHECK (written_bytes >= 0),
  -- The finished tar file's size.
  bytes bigint CONSTRAINT bag_exports_bytes CHECK (bytes IS NULL OR bytes > 0),
  failure text CONSTRAINT bag_exports_failure_format CHECK (failure ~ '^[a-z][a-z_]{0,63}$'),
  removed_at timestamptz,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT bag_exports_name_unique UNIQUE (name),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT bag_exports_scope_record CHECK ((scope = 'site') = (record_id IS NULL)),
  CONSTRAINT bag_exports_public_site CHECK ((contents = 'public') = (site_id IS NOT NULL)),
  CONSTRAINT bag_exports_done CHECK (
    state NOT IN ('done', 'removed') OR (bytes IS NOT NULL AND finished_at IS NOT NULL)),
  CONSTRAINT bag_exports_failed CHECK ((state = 'failed') = (failure IS NOT NULL)),
  CONSTRAINT bag_exports_removed CHECK ((state = 'removed') = (removed_at IS NOT NULL))
);

-- One unfinished bag per organization at a time: a bag is heavy work on a
-- shared host, and a second waits to be asked for until the first is done.
CREATE UNIQUE INDEX bag_exports_one_unfinished ON public.bag_exports (organization_id)
  WHERE state IN ('waiting', 'building');
CREATE INDEX bag_exports_unfinished ON public.bag_exports (asked_at)
  WHERE state IN ('waiting', 'building');

-- 3. bag_export_items: the records a bag holds, listed when it starts, each
--    marked done in the same transaction that commits its entries.
CREATE TABLE public.bag_export_items (
  organization_id uuid NOT NULL,
  bag_id uuid NOT NULL,
  position integer NOT NULL CONSTRAINT bag_export_items_position CHECK (position >= 1),
  record_id uuid NOT NULL,
  done boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, bag_id, position),
  CONSTRAINT bag_export_items_record_once UNIQUE (organization_id, bag_id, record_id),
  FOREIGN KEY (organization_id, bag_id) REFERENCES public.bag_exports (organization_id, id)
    ON DELETE CASCADE
);
CREATE INDEX bag_export_items_waiting ON public.bag_export_items (organization_id, bag_id, position)
  WHERE NOT done;

-- 4. bag_export_entries: every file written into the bag, with both
--    checksums, from which the manifests are written at the end. Deleted
--    once the bag is finished (the manifests in the bag keep them).
CREATE TABLE public.bag_export_entries (
  organization_id uuid NOT NULL,
  bag_id uuid NOT NULL,
  -- Bytewise (C) order, as the manifests are written from it page by page.
  path text COLLATE "C" NOT NULL CONSTRAINT bag_export_entries_path_format
    CHECK (path ~ '^data(/[A-Za-z0-9_][A-Za-z0-9._-]{0,127})+$' AND path !~ '/\.\.?(/|$)'
           AND length(path) <= 200),
  byte_size bigint NOT NULL CONSTRAINT bag_export_entries_byte_size CHECK (byte_size >= 0),
  sha256 text NOT NULL CONSTRAINT bag_export_entries_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  sha512 text NOT NULL CONSTRAINT bag_export_entries_sha512 CHECK (sha512 ~ '^[0-9a-f]{128}$'),
  PRIMARY KEY (organization_id, bag_id, path),
  FOREIGN KEY (organization_id, bag_id) REFERENCES public.bag_exports (organization_id, id)
    ON DELETE CASCADE
);

-- 5. bag_export_events: who asked for a bag, downloaded it or changed the
--    setting, and when the job let a bag go. Append-only.
CREATE TABLE public.bag_export_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT bag_export_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  bag_id uuid,
  kind text NOT NULL CONSTRAINT bag_export_events_kind
    CHECK (kind IN ('asked', 'downloaded', 'removed', 'full_bags_on', 'full_bags_off')),
  actor text NOT NULL CONSTRAINT bag_export_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT bag_export_events_bag CHECK ((bag_id IS NULL) = (kind IN ('full_bags_on', 'full_bags_off')))
);
CREATE INDEX bag_export_events_bag ON public.bag_export_events (organization_id, bag_id);

CREATE TRIGGER bag_export_events_append_only
  BEFORE UPDATE OR DELETE ON public.bag_export_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER bag_export_events_no_truncate
  BEFORE TRUNCATE ON public.bag_export_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.bag_export_events ENABLE ALWAYS TRIGGER bag_export_events_append_only;
ALTER TABLE public.bag_export_events ENABLE ALWAYS TRIGGER bag_export_events_no_truncate;
