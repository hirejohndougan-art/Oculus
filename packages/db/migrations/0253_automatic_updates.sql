-- Automatic updates in the change log (T-106b, D-208; O6). Numbered 0253
-- above main's 0251 and every reservation (SPRINT.md: up to 0252).
--
-- system_events (0030, 0049, 0117) gets four kinds:
-- - update_downloaded: a release from GitHub downloaded and checked by
--   automatic updates (its version; the running one as from_version), when
--   it changes the database and so waits for the command on the server;
-- - update_failed: an automatic download, check or install that failed
--   (its version);
-- - automatic_updates_on / automatic_updates_off: a system manager turned
--   automatic updates on or off (no version).
-- and the source `automatic` (no actor) for what Oculus did by itself:
-- update_installed, update_downloaded and update_failed. The first two new
-- kinds are written only with that source; the last two only with an actor.
-- As for every row here, the database can't check the change described
-- happened (D-104).

ALTER TABLE public.system_events DROP CONSTRAINT system_events_kind_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_kind_known
  CHECK (kind IN ('update_installed', 'update_rolled_back',
                  'files_trashed', 'files_deleted', 'files_restored',
                  'second_factors_key_lost',
                  'update_downloaded', 'update_failed',
                  'automatic_updates_on', 'automatic_updates_off'));

ALTER TABLE public.system_events DROP CONSTRAINT system_events_source_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_source_known
  CHECK (source IS NULL
    OR (source IN ('timer', 'lease') AND actor_id IS NULL
        AND kind IN ('files_trashed', 'files_deleted', 'files_restored'))
    OR (source = 'automatic' AND actor_id IS NULL
        AND kind IN ('update_installed', 'update_downloaded', 'update_failed')));

ALTER TABLE public.system_events DROP CONSTRAINT system_events_shape;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_shape
  CHECK (CASE WHEN kind IN ('update_installed', 'update_rolled_back')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL
              WHEN kind IN ('update_downloaded', 'update_failed')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL AND source IS NOT DISTINCT FROM 'automatic'
              WHEN kind IN ('automatic_updates_on', 'automatic_updates_off')
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NULL AND actor_id IS NOT NULL
              WHEN kind = 'second_factors_key_lost'
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NOT NULL AND actor_id IS NULL
              ELSE version IS NULL AND from_version IS NULL
                AND file_count IS NOT NULL AND byte_count IS NOT NULL
                AND factor_count IS NULL END);
