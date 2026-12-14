-- Running a sync between two installs (T-162c3, D-488; D-346, D-359, D-361,
-- D-365, D-399). Numbered 0494 (N10's range, SPRINT.md round 3).
--
-- sync_links: one per other install a system manager connects this one to.
-- It names the other install (the change log's "Copied from <name>"), its
-- address (https only; the host must also be in OCULUS_SYNC_HOSTS for a run
-- to reach it), the other install's sync key for its set (sealed with
-- OCULUS_SECRET_KEY, never kept in clear; the last four characters as a
-- hint), and this install's own live sync key whose set and maker the run
-- acts as here (so a run here can do exactly what the other install could
-- do with that key, and stops when the key is revoked or its maker loses
-- the right). The direction, how often, whether it runs, and what the last
-- run did. A link is removed by deleting it (its agreed state goes with it).
--
-- sync_agreed: per link and record, the content hash both installs held
-- after the last sync that settled it (D-359's `agreed`).
-- sync_failures: per link and record, copies that failed in a row; after
-- three the record is passed in the plan's `exclude` so the rest move on.
-- sync_conflicts: the plan's conflicts as the last run found them, for a
-- person (T-162d shows and settles them); replaced on every run.
--
-- The writer may INSERT, UPDATE and DELETE these (roles.ts); the public
-- reader reads nothing here.

CREATE TABLE public.sync_links (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL
    CHECK (length(name) BETWEEN 1 AND 100 AND btrim(name) = name AND name !~ '[[:cntrl:]]'),
  base_url text NOT NULL
    CHECK (length(base_url) <= 300 AND base_url ~ '^https://[a-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$'),
  remote_key_box bytea NOT NULL CHECK (length(remote_key_box) BETWEEN 30 AND 300),
  remote_key_hint text NOT NULL CHECK (remote_key_hint ~ '^[A-Za-z0-9_-]{4}$'),
  sync_key_id uuid NOT NULL,
  direction text NOT NULL CHECK (direction IN ('both', 'pull', 'push')),
  every_minutes integer NOT NULL CHECK (every_minutes BETWEEN 15 AND 10080),
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_run_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Taken by a run until then (a run that died leaves it to expire).
  running_until timestamptz,
  last_run_at timestamptz,
  last_outcome text CHECK (last_outcome IN ('done', 'more', 'failed')),
  -- What the last run did, in counts and one reason word (never content).
  last_report jsonb CHECK (last_report IS NULL OR jsonb_typeof(last_report) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, sync_key_id) REFERENCES public.sync_keys (organization_id, id)
);

CREATE INDEX sync_links_due ON public.sync_links (next_run_at) WHERE enabled;

CREATE TABLE public.sync_agreed (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  hash text NOT NULL CHECK (hash = 'deleted' OR hash ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE public.sync_failures (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  failures integer NOT NULL CHECK (failures >= 1),
  code text NOT NULL CHECK (code ~ '^[a-z0-9_]{1,60}$'),
  failed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE public.sync_conflicts (
  organization_id uuid NOT NULL,
  link_id uuid NOT NULL,
  record_id uuid NOT NULL,
  local_version integer NOT NULL CHECK (local_version >= 1),
  local_hash text NOT NULL CHECK (local_hash = 'deleted' OR local_hash ~ '^[0-9a-f]{64}$'),
  remote_version integer NOT NULL CHECK (remote_version >= 1),
  remote_hash text NOT NULL CHECK (remote_hash = 'deleted' OR remote_hash ~ '^[0-9a-f]{64}$'),
  agreed_hash text CHECK (agreed_hash IS NULL OR agreed_hash = 'deleted' OR agreed_hash ~ '^[0-9a-f]{64}$'),
  found_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, link_id, record_id),
  FOREIGN KEY (organization_id, link_id)
    REFERENCES public.sync_links (organization_id, id) ON DELETE CASCADE
);
