-- Each "Check my setup" test message in the change log (S-418, D-563): who
-- asked and when, never the address. Amends 0301's checks of system_events.

ALTER TABLE public.system_events DROP CONSTRAINT system_events_kind_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_kind_known
  CHECK (kind IN ('update_installed', 'update_rolled_back',
                  'files_trashed', 'files_deleted', 'files_restored',
                  'second_factors_key_lost',
                  'update_downloaded', 'update_failed',
                  'automatic_updates_on', 'automatic_updates_off',
                  'backups_changed', 'backup_link_made', 'backup_downloaded',
                  'setup_test_mail'));

ALTER TABLE public.system_events DROP CONSTRAINT system_events_shape;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_shape
  CHECK (CASE WHEN kind IN ('update_installed', 'update_rolled_back')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL
              WHEN kind IN ('update_downloaded', 'update_failed')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL AND source IS NOT DISTINCT FROM 'automatic'
              WHEN kind IN ('automatic_updates_on', 'automatic_updates_off', 'backups_changed',
                            'setup_test_mail')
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
