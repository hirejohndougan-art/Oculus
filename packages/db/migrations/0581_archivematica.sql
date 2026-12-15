-- Two-way Archivematica (T-144b6, D-548): an organization's own
-- Archivematica receives Oculus's bags as zipped-bag transfers, and Oculus
-- links each file it sent to the file Archivematica preserved (the AIP's
-- UUID and the file's), and to the access package (DIP) when there is one.
-- N17's range (round 3); built as 0539 while main was past it, so the merge
-- train renumbered it above main's highest: 0581 (train-M3-14; 0580 went to the OAI sets renumbering).
--
-- 1. archivematica_settings: where the organization's Archivematica is and
--    the two API keys, sealed with OCULUS_SECRET_KEY (D-140's sealing),
--    each bound to the organization and which key it is. One row per
--    organization once saved; no row is off.
CREATE TABLE public.archivematica_settings (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  enabled boolean NOT NULL,
  dashboard_url text NOT NULL CONSTRAINT archivematica_settings_dashboard_url
    CHECK (dashboard_url ~ '^https://[^\s/?#@\\]+(/[A-Za-z0-9._~-]+)*$' AND length(dashboard_url) <= 300),
  dashboard_user text NOT NULL CONSTRAINT archivematica_settings_dashboard_user
    CHECK (dashboard_user ~ '^[A-Za-z0-9@.+_-]{1,150}$'),
  dashboard_key_sealed bytea NOT NULL
    CONSTRAINT archivematica_settings_dashboard_key CHECK (octet_length(dashboard_key_sealed) BETWEEN 40 AND 1024),
  dashboard_key_hint text NOT NULL CONSTRAINT archivematica_settings_dashboard_hint
    CHECK (dashboard_key_hint ~ '^[A-Za-z0-9._-]{1,4}$'),
  storage_url text NOT NULL CONSTRAINT archivematica_settings_storage_url
    CHECK (storage_url ~ '^https://[^\s/?#@\\]+(/[A-Za-z0-9._~-]+)*$' AND length(storage_url) <= 300),
  storage_user text NOT NULL CONSTRAINT archivematica_settings_storage_user
    CHECK (storage_user ~ '^[A-Za-z0-9@.+_-]{1,150}$'),
  storage_key_sealed bytea NOT NULL
    CONSTRAINT archivematica_settings_storage_key CHECK (octet_length(storage_key_sealed) BETWEEN 40 AND 1024),
  storage_key_hint text NOT NULL CONSTRAINT archivematica_settings_storage_hint
    CHECK (storage_key_hint ~ '^[A-Za-z0-9._-]{1,4}$'),
  -- The transfer source location Archivematica reads Oculus's transfer
  -- folder through, and that folder's path inside it ('' when it is the
  -- location itself).
  location_uuid uuid NOT NULL,
  location_path text NOT NULL CONSTRAINT archivematica_settings_location_path
    CHECK (location_path = '' OR (location_path ~ '^[A-Za-z0-9_][A-Za-z0-9._-]*(/[A-Za-z0-9_][A-Za-z0-9._-]*)*$'
           AND length(location_path) <= 200)),
  processing_config text NOT NULL CONSTRAINT archivematica_settings_processing_config
    CHECK (processing_config ~ '^[A-Za-z0-9_-]{1,64}$'),
  version integer NOT NULL CONSTRAINT archivematica_settings_version CHECK (version >= 1),
  changed_by text NOT NULL CONSTRAINT archivematica_settings_changed_by_format
    CHECK (changed_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 2. archivematica_transfers: one row per bag sent. `zip_bytes` and
--    `tar_offset` are how far the transfer file (a ZIP copied from the
--    bag's tar) is committed: a run that resumes cuts the file back to
--    `zip_bytes` and reads the tar again from `tar_offset`.
CREATE TABLE public.archivematica_transfers (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT archivematica_transfers_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  bag_id uuid NOT NULL,
  -- The bag's name (also the transfer's name and the ZIP's, `<name>.zip`).
  bag_name text NOT NULL CONSTRAINT archivematica_transfers_bag_name
    CHECK (bag_name ~ '^oculus-bag-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$'),
  contents text NOT NULL CONSTRAINT archivematica_transfers_contents CHECK (contents IN ('public', 'full')),
  state text NOT NULL DEFAULT 'copying' CONSTRAINT archivematica_transfers_state
    CHECK (state IN ('copying', 'sending', 'transferring', 'ingesting', 'linking', 'done', 'failed')),
  -- Archivematica asks a person on its dashboard before it goes on.
  waiting_for_person boolean NOT NULL DEFAULT false,
  asked_by text NOT NULL CONSTRAINT archivematica_transfers_asked_by_format
    CHECK (asked_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz,
  lease_token uuid,
  claimed_at timestamptz,
  -- Runs in a row that took it up without moving it on.
  attempts integer NOT NULL DEFAULT 0 CONSTRAINT archivematica_transfers_attempts CHECK (attempts >= 0),
  -- When it is next looked at (Archivematica is asked at most this often).
  next_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  tar_offset bigint NOT NULL DEFAULT 0 CONSTRAINT archivematica_transfers_tar_offset CHECK (tar_offset >= 0),
  zip_bytes bigint NOT NULL DEFAULT 0 CONSTRAINT archivematica_transfers_zip_bytes CHECK (zip_bytes >= 0),
  entries integer NOT NULL DEFAULT 0 CONSTRAINT archivematica_transfers_entries CHECK (entries >= 0),
  -- The send was tried: a run that finds this without a transfer UUID
  -- doesn't send again (Archivematica may have it already).
  send_tried_at timestamptz,
  sent_at timestamptz,
  transfer_uuid uuid,
  -- The SIP's UUID, which is also the AIP's.
  aip_uuid uuid,
  stored_at timestamptz,
  dip_uuid uuid,
  -- Until when the Storage Service is asked for a DIP after the files were linked.
  dip_until timestamptz,
  linked_files integer CONSTRAINT archivematica_transfers_linked CHECK (linked_files IS NULL OR linked_files >= 0),
  sent_files integer CONSTRAINT archivematica_transfers_sent CHECK (sent_files IS NULL OR sent_files >= 0),
  finished_at timestamptz,
  -- When the transfer file was deleted from the transfer folder: once the
  -- AIP is stored, at once when a transfer fails before it was sent, and
  -- 14 days after one fails once a send was tried (Archivematica may still
  -- be copying it).
  file_removed_at timestamptz,
  failure text CONSTRAINT archivematica_transfers_failure_format CHECK (failure ~ '^[a-z][a-z0-9_]{0,63}$'),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, bag_id) REFERENCES public.bag_exports (organization_id, id),
  CONSTRAINT archivematica_transfers_failed CHECK ((state = 'failed') = (failure IS NOT NULL)),
  CONSTRAINT archivematica_transfers_finished CHECK (
    (state IN ('done', 'failed')) = (finished_at IS NOT NULL)),
  CONSTRAINT archivematica_transfers_sent_uuid CHECK (
    state IN ('copying', 'sending', 'failed') OR transfer_uuid IS NOT NULL),
  CONSTRAINT archivematica_transfers_aip CHECK (
    state NOT IN ('ingesting', 'linking', 'done') OR aip_uuid IS NOT NULL)
);

-- One unfinished transfer per organization at a time: copying a bag is
-- heavy work on a shared host, and Archivematica takes transfers in turn.
CREATE UNIQUE INDEX archivematica_transfers_one_unfinished ON public.archivematica_transfers (organization_id)
  WHERE state NOT IN ('done', 'failed');
-- What the pass looks at: unfinished ones, and finished ones still waiting for a DIP
-- (while `dip_until` hasn't passed: the query checks the time).
CREATE INDEX archivematica_transfers_due ON public.archivematica_transfers (next_at)
  WHERE state NOT IN ('done', 'failed') OR (state = 'done' AND dip_uuid IS NULL AND dip_until IS NOT NULL);
-- Finished transfers whose file is still in the transfer folder.
CREATE INDEX archivematica_transfers_file_kept ON public.archivematica_transfers (finished_at)
  WHERE state IN ('done', 'failed') AND file_removed_at IS NULL;

-- 3. archivematica_transfer_files: every entry written into the transfer
--    file, for its central directory, and the payload files' SHA-256 and
--    place, for linking. Deleted once the transfer is finished.
CREATE TABLE public.archivematica_transfer_files (
  organization_id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  position integer NOT NULL CONSTRAINT archivematica_transfer_files_position CHECK (position >= 1),
  name text NOT NULL CONSTRAINT archivematica_transfer_files_name
    CHECK (length(name) BETWEEN 1 AND 300 AND name !~ '(^|/)\.\.?(/|$)' AND name !~ '^/'),
  local_offset bigint NOT NULL CONSTRAINT archivematica_transfer_files_offset CHECK (local_offset >= 0),
  byte_size bigint NOT NULL CONSTRAINT archivematica_transfer_files_size CHECK (byte_size >= 0),
  crc32 bigint NOT NULL CONSTRAINT archivematica_transfer_files_crc CHECK (crc32 BETWEEN 0 AND 4294967295),
  -- A record's file in the payload: `<record ID>/files/<name>`, its record and SHA-256.
  payload_path text CONSTRAINT archivematica_transfer_files_payload
    CHECK (payload_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/files/[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$'),
  record_id uuid,
  sha256 text CONSTRAINT archivematica_transfer_files_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (organization_id, transfer_id, position),
  FOREIGN KEY (organization_id, transfer_id) REFERENCES public.archivematica_transfers (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT archivematica_transfer_files_payload_whole CHECK (
    (payload_path IS NULL) = (record_id IS NULL) AND (payload_path IS NULL) = (sha256 IS NULL))
);
CREATE INDEX archivematica_transfer_files_payload ON public.archivematica_transfer_files
  (organization_id, transfer_id) WHERE payload_path IS NOT NULL;

-- 4. archivematica_links: a record's file (by its content) and the file
--    Archivematica preserved from it. Kept; a later transfer of the same
--    file adds a link of its own.
CREATE TABLE public.archivematica_links (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  record_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT archivematica_links_sha256 CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  aip_uuid uuid NOT NULL,
  file_uuid uuid NOT NULL,
  dip_uuid uuid,
  transfer_id uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, sha256, aip_uuid),
  FOREIGN KEY (organization_id, transfer_id) REFERENCES public.archivematica_transfers (organization_id, id)
);
CREATE INDEX archivematica_links_transfer ON public.archivematica_links (organization_id, transfer_id);

-- 5. archivematica_events: who changed the settings or sent a bag, and
--    what became of each transfer. Append-only.
CREATE TABLE public.archivematica_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT archivematica_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  transfer_id uuid,
  kind text NOT NULL CONSTRAINT archivematica_events_kind
    CHECK (kind IN ('settings_changed', 'asked', 'sent', 'stored', 'linked', 'dip_found', 'failed')),
  detail text CONSTRAINT archivematica_events_detail CHECK (detail ~ '^[a-z][a-z0-9_]{0,63}$'),
  actor text NOT NULL CONSTRAINT archivematica_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT archivematica_events_transfer CHECK ((transfer_id IS NULL) = (kind = 'settings_changed'))
);
CREATE INDEX archivematica_events_transfer ON public.archivematica_events (organization_id, transfer_id);

CREATE TRIGGER archivematica_events_append_only
  BEFORE UPDATE OR DELETE ON public.archivematica_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER archivematica_events_no_truncate
  BEFORE TRUNCATE ON public.archivematica_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.archivematica_events ENABLE ALWAYS TRIGGER archivematica_events_append_only;
ALTER TABLE public.archivematica_events ENABLE ALWAYS TRIGGER archivematica_events_no_truncate;
