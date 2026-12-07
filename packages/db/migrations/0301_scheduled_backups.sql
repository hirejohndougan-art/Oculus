-- Scheduled backups (T-130a, D-284; L1). Built as 0295; numbered 0301 at
-- the merge, above main's 0298 and every reservation.
--
-- backup_settings: one row (id 1), written by system managers from the
-- Backups tab: on or off, daily or weekly (and the weekday, 0 = Sunday),
-- the time of day as a minute (0 to 1439) in an IANA time zone, how many
-- backups to keep (the oldest are deleted), what each backup holds
-- (`database`; `full`, the database and every stored file, T-130c), and
-- `requested_at`, a "Back up now" waiting for the background job (a backup
-- never runs inside a web request). `changed_at` is when the schedule was
-- last saved: times before it are never counted as due or missed.
--
-- backup_runs: one row per run, scheduled (`scheduled_for`, the time it was
-- due) or asked for (`scheduled_for` NULL). At most one run is unfinished at
-- a time (the partial unique index), so two cron runs can't both start one;
-- a run left unfinished by a process that died is closed as `interrupted`
-- by the next claim. `file_name` is only ever a name Oculus made, never a
-- path; `removed_at` is when the file was deleted because newer ones are
-- kept. Only fixed error codes are stored, never messages.
--
-- system_events (0030, 0049, 0117, 0263) gets three kinds, each with the
-- system manager as actor: backups_changed (the schedule saved, or a
-- backup asked for), backup_link_made (a download link made for one backup;
-- byte_count its size) and backup_downloaded (that link used; byte_count
-- its size). T-130b writes the last two.

CREATE TABLE public.backup_settings (
  id smallint PRIMARY KEY DEFAULT 1 CONSTRAINT backup_settings_one_row CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  frequency text NOT NULL DEFAULT 'daily'
    CONSTRAINT backup_settings_frequency_known CHECK (frequency IN ('daily', 'weekly')),
  weekday smallint NOT NULL DEFAULT 0
    CONSTRAINT backup_settings_weekday_range CHECK (weekday BETWEEN 0 AND 6),
  minute_of_day smallint NOT NULL DEFAULT 120
    CONSTRAINT backup_settings_minute_range CHECK (minute_of_day BETWEEN 0 AND 1439),
  time_zone text NOT NULL DEFAULT 'UTC'
    CONSTRAINT backup_settings_time_zone_shape CHECK (time_zone ~ '^[A-Za-z][A-Za-z0-9_+/-]{0,63}$'),
  keep smallint NOT NULL DEFAULT 7
    CONSTRAINT backup_settings_keep_range CHECK (keep BETWEEN 1 AND 60),
  kind text NOT NULL DEFAULT 'database'
    CONSTRAINT backup_settings_kind_known CHECK (kind IN ('database', 'full')),
  requested_at timestamptz,
  requested_kind text
    CONSTRAINT backup_settings_requested_kind_known CHECK (requested_kind IN ('database', 'full')),
  changed_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CONSTRAINT backup_settings_version_positive CHECK (version > 0),
  CONSTRAINT backup_settings_request_shape CHECK ((requested_at IS NULL) = (requested_kind IS NULL))
);

CREATE TABLE public.backup_runs (
  id uuid PRIMARY KEY,
  kind text NOT NULL CONSTRAINT backup_runs_kind_known CHECK (kind IN ('database', 'full')),
  scheduled_for timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  outcome text CONSTRAINT backup_runs_outcome_known
    CHECK (outcome IN ('ok', 'failed', 'interrupted')),
  file_name text CONSTRAINT backup_runs_file_name_shape
    CHECK (file_name ~ '^oculus-(database|full)-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}\.(oculus-backup|oculus-full\.tar)$'),
  byte_count bigint CONSTRAINT backup_runs_bytes_range CHECK (byte_count >= 0),
  error_code text CONSTRAINT backup_runs_error_code_shape CHECK (error_code ~ '^[a-z_]{1,40}$'),
  removed_at timestamptz,
  CONSTRAINT backup_runs_finished_shape CHECK ((outcome IS NULL) = (finished_at IS NULL)),
  CONSTRAINT backup_runs_ok_shape CHECK (
    outcome IS DISTINCT FROM 'ok' OR (file_name IS NOT NULL AND byte_count IS NOT NULL)),
  CONSTRAINT backup_runs_removed_shape CHECK (removed_at IS NULL OR outcome = 'ok')
);

CREATE UNIQUE INDEX backup_runs_one_unfinished ON public.backup_runs ((true))
  WHERE finished_at IS NULL;
CREATE UNIQUE INDEX backup_runs_file_name_unique ON public.backup_runs (file_name);
CREATE INDEX backup_runs_started ON public.backup_runs (started_at DESC);
CREATE INDEX backup_runs_scheduled ON public.backup_runs (scheduled_for)
  WHERE scheduled_for IS NOT NULL;

ALTER TABLE public.system_events DROP CONSTRAINT system_events_kind_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_kind_known
  CHECK (kind IN ('update_installed', 'update_rolled_back',
                  'files_trashed', 'files_deleted', 'files_restored',
                  'second_factors_key_lost',
                  'update_downloaded', 'update_failed',
                  'automatic_updates_on', 'automatic_updates_off',
                  'backups_changed', 'backup_link_made', 'backup_downloaded'));

ALTER TABLE public.system_events DROP CONSTRAINT system_events_shape;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_shape
  CHECK (CASE WHEN kind IN ('update_installed', 'update_rolled_back')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL
              WHEN kind IN ('update_downloaded', 'update_failed')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL AND source IS NOT DISTINCT FROM 'automatic'
              WHEN kind IN ('automatic_updates_on', 'automatic_updates_off', 'backups_changed')
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NULL AND actor_id IS NOT NULL
              WHEN kind IN ('backup_link_made', 'backup_downloaded')
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NOT NULL AND factor_count IS NULL AND actor_id IS NOT NULL
                AND source IS NULL
              WHEN kind = 'second_factors_key_lost'
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NOT NULL AND actor_id IS NULL
              ELSE version IS NULL AND from_version IS NULL
                AND file_count IS NOT NULL AND byte_count IS NOT NULL
                AND factor_count IS NULL END);
