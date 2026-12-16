-- Single sign-on with the organization's own accounts: OpenID Connect
-- (T-156a, D-417). Amends D-052's first step: a provider a system manager
-- set up may stand in for the password; Oculus's own second step is
-- unchanged and still asked for.
--
-- 1. sign_in_providers: the install's providers (users are one sign-in
--    across every organization, so providers are the install's, like the
--    sign-in rules). Each names its issuer (https only), the client ID and
--    the client secret, stored only sealed with OCULUS_SECRET_KEY
--    (secret-key.ts; the additional data names the provider) with its last
--    four characters to show, and the email domains whose accounts may use
--    it. Off until a system manager turns it on.
-- 2. sign_in_provider_states: one row per sign-in started with a provider.
--    The state sent to the provider is stored only as SHA-256; the PKCE
--    challenge (RFC 7636, S256) is stored as it is, and its verifier lives
--    only in the browser's own cookie, so whoever reads this table can't
--    finish someone's sign-in, and a callback from another browser fails.
--    Good for 10 minutes, used once (a used row can't be used again or
--    changed back).
-- 3. sign_in_provider_accounts: which account at the provider (its `sub`)
--    each Oculus account signed in as, recorded at the first sign-in with
--    the provider: afterwards that account at the provider signs in only
--    that person, and that person only by that account (the address alone,
--    which some providers let their own users change, isn't enough).
-- 4. sign_in_provider_events: every change of a provider, who made it and
--    when, never the secret. Append-only.
--
-- What this can't keep (D-417): the server checks the provider's answer, so
-- whoever holds the writer role can make a session waiting for its second
-- step for anyone, as it already could (it can set a password, D-068). The
-- second step stays Oculus's own and the database's (0014, D-077).

-- Whether a list of email domains is 1 to 50 lower-case DNS names of two
-- labels or more, no blanks and no repeats.
CREATE FUNCTION public.sign_in_domains_ok(domains text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT cardinality(domains) BETWEEN 1 AND 50
    AND array_position(domains, NULL) IS NULL
    AND (SELECT count(DISTINCT d) FROM unnest(domains) d) = cardinality(domains)
    AND NOT EXISTS (
      SELECT 1 FROM unnest(domains) d
      WHERE length(d) > 253
         OR d !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$')
$$;

CREATE TABLE public.sign_in_providers (
  id uuid PRIMARY KEY,
  label text NOT NULL
    CONSTRAINT sign_in_providers_label
    CHECK (length(label) BETWEEN 1 AND 80 AND label = btrim(label) AND label !~ '[[:cntrl:]]'),
  kind text NOT NULL DEFAULT 'oidc' CONSTRAINT sign_in_providers_kind CHECK (kind = 'oidc'),
  issuer text NOT NULL
    CONSTRAINT sign_in_providers_issuer
    CHECK (length(issuer) BETWEEN 9 AND 500 AND issuer ~ '^https://[!-~]+$'
           AND issuer !~ '[#?]'),
  client_id text NOT NULL
    CONSTRAINT sign_in_providers_client_id
    CHECK (length(client_id) BETWEEN 1 AND 500 AND client_id ~ '^[!-~]+$'),
  client_secret_sealed bytea NOT NULL
    CONSTRAINT sign_in_providers_secret_size
    CHECK (octet_length(client_secret_sealed) BETWEEN 53 AND 2048),
  client_secret_hint text NOT NULL
    CONSTRAINT sign_in_providers_secret_hint CHECK (client_secret_hint ~ '^[!-~]{4}$'),
  email_domains text[] NOT NULL
    CONSTRAINT sign_in_providers_domains
    CHECK (public.sign_in_domains_ok(email_domains)),
  -- Whether the provider's `email` is taken without its `email_verified`
  -- (Microsoft Entra ID sends none): only for an issuer whose addresses the
  -- organization manages itself. The domains still apply.
  trust_unverified_email boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CONSTRAINT sign_in_providers_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX sign_in_providers_one_per_client
  ON public.sign_in_providers (issuer, client_id);

CREATE TABLE public.sign_in_provider_states (
  state_hash bytea PRIMARY KEY
    CONSTRAINT sign_in_provider_states_hash CHECK (octet_length(state_hash) = 32),
  provider_id uuid NOT NULL REFERENCES public.sign_in_providers (id) ON DELETE CASCADE,
  -- base64url(SHA-256(verifier)): the browser's cookie holds the verifier.
  code_challenge text NOT NULL
    CONSTRAINT sign_in_provider_states_challenge CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  nonce text NOT NULL CONSTRAINT sign_in_provider_states_nonce CHECK (nonce ~ '^[A-Za-z0-9_-]{43}$'),
  -- The callback address sent, sent again with the code (RFC 6749 4.1.3).
  redirect_uri text NOT NULL
    CONSTRAINT sign_in_provider_states_redirect
    CHECK (length(redirect_uri) <= 600 AND redirect_uri ~ '^https?://[!-~]+$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CONSTRAINT sign_in_provider_states_life
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  CONSTRAINT sign_in_provider_states_used CHECK (used_at IS NULL OR used_at >= created_at)
);
CREATE INDEX sign_in_provider_states_by_time ON public.sign_in_provider_states (expires_at);

-- A state is made unused and in its life, used once, and never changed
-- otherwise (only `used_at`, from NULL to now, before it runs out).
CREATE FUNCTION public.sign_in_provider_states_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.created_at > clock_timestamp() + interval '1 second'
       OR NEW.created_at < clock_timestamp() - interval '1 minute' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_states_new',
        MESSAGE = 'A sign-in state starts unused, now.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.used_at IS NOT NULL OR NEW.used_at IS NULL
     OR NEW.state_hash IS DISTINCT FROM OLD.state_hash
     OR NEW.provider_id IS DISTINCT FROM OLD.provider_id
     OR NEW.code_challenge IS DISTINCT FROM OLD.code_challenge
     OR NEW.nonce IS DISTINCT FROM OLD.nonce
     OR NEW.redirect_uri IS DISTINCT FROM OLD.redirect_uri
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR OLD.expires_at <= clock_timestamp()
     OR NEW.used_at < clock_timestamp() - interval '1 second' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_states_once',
      MESSAGE = 'A sign-in state is used once, before it runs out.';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER sign_in_provider_states_guard
  BEFORE INSERT OR UPDATE ON public.sign_in_provider_states
  FOR EACH ROW EXECUTE FUNCTION public.sign_in_provider_states_guard();
ALTER TABLE public.sign_in_provider_states ENABLE ALWAYS TRIGGER sign_in_provider_states_guard;

CREATE TABLE public.sign_in_provider_accounts (
  provider_id uuid NOT NULL REFERENCES public.sign_in_providers (id) ON DELETE CASCADE,
  subject text NOT NULL
    CONSTRAINT sign_in_provider_accounts_subject CHECK (subject ~ '^[!-~]{1,255}$'),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (provider_id, subject),
  CONSTRAINT sign_in_provider_accounts_one_per_person UNIQUE (provider_id, user_id)
);

CREATE TABLE public.sign_in_provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- No foreign key: a removed provider keeps its history.
  provider_id uuid NOT NULL,
  -- added, changed (label, issuer, client ID, domains, the email rule),
  -- secret_changed (never its value), turned_on, turned_off, removed.
  kind text NOT NULL
    CONSTRAINT sign_in_provider_events_kind
    CHECK (kind IN ('added', 'changed', 'secret_changed', 'turned_on', 'turned_off', 'removed')),
  -- The provider after the change, without the secret.
  after jsonb NOT NULL
    CONSTRAINT sign_in_provider_events_after_size CHECK (pg_column_size(after) <= 16384),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX sign_in_provider_events_by_time
  ON public.sign_in_provider_events (changed_at DESC, id);

CREATE TRIGGER sign_in_provider_events_append_only
  BEFORE UPDATE OR DELETE ON public.sign_in_provider_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER sign_in_provider_events_no_truncate BEFORE TRUNCATE ON public.sign_in_provider_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.sign_in_provider_events ENABLE ALWAYS TRIGGER sign_in_provider_events_append_only;
ALTER TABLE public.sign_in_provider_events ENABLE ALWAYS TRIGGER sign_in_provider_events_no_truncate;
