-- Visitors sign in with a Google or Microsoft account (S-655, D-801), beside
-- 0660's emailed code. Numbered from chat L14's own range in
-- docs/BUILD-LEAN.md (0810 to 0819).
--
-- Nothing here is the staff's single sign-on (0569): no table refers to
-- `users` but for who on the staff changed a setting, and no staff sign-in
-- reads any of these.
--
-- visitor_providers: an organization's own app at Google or at Microsoft:
-- its client ID, and its client secret sealed with OCULUS_SECRET_KEY
-- (secret-key.ts; the additional data names the organization and the
-- provider) with its last four characters to show. The providers are the two
-- named here and no others: their addresses are in the code, never typed.
--
-- visitor_provider_sites: whether a site offers one. No row, or `enabled`
-- false: it doesn't. It counts only while the site lets visitors sign in.
--
-- visitor_provider_states: a sign-in started in one browser, for at most 10
-- minutes, kept as 0569's: the state only as its SHA-256, the PKCE challenge
-- (the verifier is only in that browser's cookie), the nonce and the address
-- the provider sends back to. Used by deleting it, so once.
--
-- visitor_provider_accounts: which account at the provider a visitor signed
-- in with: from then on that account signs in only that visitor, and that
-- visitor only with that account.
--
-- visitor_sessions.provider: which provider a sign-in came by (null: an
-- emailed code), so turning one off ends its sign-ins too.
--
-- visitor_provider_events: the change log, append-only, never a secret.

CREATE TABLE public.visitor_providers (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  provider text NOT NULL CONSTRAINT visitor_providers_provider
    CHECK (provider IN ('google', 'microsoft')),
  client_id text NOT NULL CONSTRAINT visitor_providers_client_id
    CHECK (char_length(client_id) BETWEEN 1 AND 200 AND client_id ~ '^[!-~]+$'),
  client_secret_sealed bytea NOT NULL CONSTRAINT visitor_providers_secret_size
    CHECK (octet_length(client_secret_sealed) BETWEEN 53 AND 2048),
  client_secret_hint text NOT NULL CONSTRAINT visitor_providers_secret_hint
    CHECK (client_secret_hint ~ '^[!-~]{4}$'),
  version integer NOT NULL DEFAULT 1 CONSTRAINT visitor_providers_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, provider)
);

CREATE TABLE public.visitor_provider_sites (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  provider text NOT NULL,
  enabled boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, provider),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, provider)
    REFERENCES public.visitor_providers (organization_id, provider) ON DELETE CASCADE
);

CREATE INDEX visitor_provider_sites_provider
  ON public.visitor_provider_sites (organization_id, provider);

CREATE TABLE public.visitor_provider_states (
  state_hash text PRIMARY KEY CHECK (state_hash ~ '^[0-9a-f]{64}$'),
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  provider text NOT NULL,
  code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  nonce text NOT NULL CHECK (nonce ~ '^[A-Za-z0-9_-]{43}$'),
  -- The site's own address, sent again with the code (RFC 6749 4.1.3).
  redirect_uri text NOT NULL
    CHECK (char_length(redirect_uri) <= 600 AND redirect_uri ~ '^https?://[!-~]+$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  FOREIGN KEY (organization_id, site_id, provider)
    REFERENCES public.visitor_provider_sites (organization_id, site_id, provider) ON DELETE CASCADE
);

CREATE INDEX visitor_provider_states_site
  ON public.visitor_provider_states (organization_id, site_id, provider);
CREATE INDEX visitor_provider_states_expiry ON public.visitor_provider_states (expires_at);

CREATE TABLE public.visitor_provider_accounts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  provider text NOT NULL,
  -- A `sub` is unique only within its issuer (each Microsoft tenant is one).
  issuer text NOT NULL
    CHECK (char_length(issuer) <= 500 AND issuer ~ '^https://[!-~]+$'),
  subject text NOT NULL CHECK (subject ~ '^[!-~]{1,255}$'),
  visitor_id uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, provider, issuer, subject),
  CONSTRAINT visitor_provider_accounts_one_each UNIQUE (organization_id, visitor_id, provider),
  FOREIGN KEY (organization_id, visitor_id, site_id)
    REFERENCES public.visitor_accounts (organization_id, id, site_id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, provider)
    REFERENCES public.visitor_providers (organization_id, provider) ON DELETE CASCADE
);

CREATE INDEX visitor_provider_accounts_provider
  ON public.visitor_provider_accounts (organization_id, provider);

ALTER TABLE public.visitor_sessions
  ADD COLUMN provider text CONSTRAINT visitor_sessions_provider
    CHECK (provider IN ('google', 'microsoft'));

CREATE TABLE public.visitor_provider_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Null for a change of the organization's own details.
  site_id uuid,
  provider text NOT NULL CHECK (provider IN ('google', 'microsoft')),
  action text NOT NULL
    CHECK (action IN ('provider_saved', 'provider_removed', 'provider_on', 'provider_off')),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id),
  CHECK ((site_id IS NULL) = (action IN ('provider_saved', 'provider_removed')))
);

CREATE INDEX visitor_provider_events_time
  ON public.visitor_provider_events (organization_id, occurred_at DESC, id DESC);

-- A started sign-in and a tie are made and deleted, never changed (0660's
-- function refuses any change of a table it doesn't name).
CREATE TRIGGER visitor_provider_states_fixed BEFORE UPDATE ON public.visitor_provider_states
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();
CREATE TRIGGER visitor_provider_accounts_fixed BEFORE UPDATE ON public.visitor_provider_accounts
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();
-- The log, as 0660's.
CREATE TRIGGER visitor_provider_events_check_new
  BEFORE INSERT ON public.visitor_provider_events
  FOR EACH ROW EXECUTE FUNCTION public.visitor_group_events_check_new();
CREATE TRIGGER visitor_provider_events_append_only
  BEFORE UPDATE OR DELETE ON public.visitor_provider_events
  FOR EACH ROW EXECUTE FUNCTION public.visitor_group_events_append_only();
CREATE TRIGGER visitor_provider_events_no_truncate
  BEFORE TRUNCATE ON public.visitor_provider_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.visitor_group_events_append_only();

ALTER TABLE public.visitor_provider_states ENABLE ALWAYS TRIGGER visitor_provider_states_fixed;
ALTER TABLE public.visitor_provider_accounts ENABLE ALWAYS TRIGGER visitor_provider_accounts_fixed;
ALTER TABLE public.visitor_provider_events ENABLE ALWAYS TRIGGER visitor_provider_events_check_new;
ALTER TABLE public.visitor_provider_events ENABLE ALWAYS TRIGGER visitor_provider_events_append_only;
ALTER TABLE public.visitor_provider_events ENABLE ALWAYS TRIGGER visitor_provider_events_no_truncate;
