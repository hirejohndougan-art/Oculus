-- Untying a person's account at a sign-in provider (S-444, D-742): two more
-- kinds in the change logs, wider than the checks they replace (0428, 0569).

ALTER TABLE public.people_events DROP CONSTRAINT people_events_kind_known;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_kind_known
  CHECK (kind IN ('invited', 'account_disabled', 'account_enabled', 'role_granted',
                  'role_revoked', 'second_factor_reset', 'password_reset_sent',
                  'sessions_ended', 'system_manager_made',
                  'system_manager_removal_asked', 'system_manager_removal_cancelled',
                  'system_manager_demoted',
                  'system_manager_grant_asked', 'system_manager_grant_cancelled',
                  'provider_account_untied'));

ALTER TABLE public.sign_in_provider_events DROP CONSTRAINT sign_in_provider_events_kind;
ALTER TABLE public.sign_in_provider_events ADD CONSTRAINT sign_in_provider_events_kind
  CHECK (kind IN ('added', 'changed', 'secret_changed', 'turned_on', 'turned_off', 'removed',
                  -- `after` then names the provider and the person, never the account there.
                  'account_untied'));
