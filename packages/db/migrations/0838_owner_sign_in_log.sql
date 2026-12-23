-- The database owner's sign-in saved on the server, in the change log
-- (S-599, D-751; D-557). Built with chat L9's numbers (0760 to 0769);
-- renumber above main's highest at the merge.
--
-- system_events (0030, last amended by 0591) gets three kinds: a system
-- manager saved the sign-in, asked for an install that uses it, or forgot
-- it; and, with the source `automatic` and no actor, the update job forgot
-- it because the database refused it. Who and when only: never the owner's
-- user name or password. As for every row here, the database can't check
-- the change described happened (D-104).

ALTER TABLE public.system_events DROP CONSTRAINT system_events_kind_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_kind_known
  CHECK (kind IN ('update_installed', 'update_rolled_back',
                  'files_trashed', 'files_deleted', 'files_restored',
                  'second_factors_key_lost',
                  'update_downloaded', 'update_failed',
                  'automatic_updates_on', 'automatic_updates_off',
                  'backups_changed', 'backup_link_made', 'backup_downloaded',
                  'setup_test_mail',
                  'owner_sign_in_saved', 'owner_sign_in_used', 'owner_sign_in_forgotten'));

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
              WHEN kind IN ('owner_sign_in_saved', 'owner_sign_in_used', 'owner_sign_in_forgotten')
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NULL
                AND (actor_id IS NOT NULL)
                    <> (source IS NOT NULL AND kind = 'owner_sign_in_forgotten')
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

ALTER TABLE public.system_events DROP CONSTRAINT system_events_source_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_source_known
  CHECK (source IS NULL
    OR (source IN ('timer', 'lease') AND actor_id IS NULL
        AND kind IN ('files_trashed', 'files_deleted', 'files_restored'))
    OR (source = 'automatic' AND actor_id IS NULL
        AND kind IN ('update_installed', 'update_downloaded', 'update_failed',
                     'owner_sign_in_forgotten')));
