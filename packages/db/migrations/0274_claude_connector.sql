-- The Claude connector (T-128, D-240). Numbered 0274, reserved in
-- docs/SPRINT.md.
--
-- Oculus as an MCP server that Claude (claude.ai, the desktop app, Claude
-- Code) adds as a connector, signed in with "Sign in with Oculus" (OAuth
-- 2.1: dynamic client registration, PKCE S256, short-lived access tokens
-- and rotating refresh tokens). No key is ever put in an address and no
-- Anthropic API key is needed: Claude's own app does the thinking.
--
-- 1. assistant_settings.connector: the organization's switch for the
--    connector, separate from the Claude panel's (`enabled`, which needs
--    an API key; this doesn't).
-- 2. connector_clients: the apps that registered themselves (RFC 7591),
--    install-wide: a name and the addresses Oculus may send a person back
--    to. Never a secret (public clients, PKCE).
-- 3. connector_requests: one "Allow Claude?" in progress, for ten minutes:
--    what the app asked for, then who allowed it, at what access, and the
--    one-time code's hash.
-- 4. connector_grants: one connection a person allowed: whose, which app,
--    at what access (read, build or full), and the hashes of its current
--    access and refresh tokens (SHA-256; the tokens themselves are never
--    stored). A grant ends when the person or a system manager disconnects
--    it, or when the person's sessions would end (session_access_ok: a
--    password change, the account disabled, the membership removed).
--
-- The writer inserts, updates and deletes all three tables (roles.ts,
-- CONNECTOR_TABLE_PRIVILEGES). The public reader reads none of it (D-080).

ALTER TABLE public.assistant_settings
  ADD COLUMN connector boolean NOT NULL DEFAULT false;

CREATE TABLE public.connector_clients (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  redirect_uris text[] NOT NULL
    CHECK (cardinality(redirect_uris) BETWEEN 1 AND 5
           AND array_position(redirect_uris, NULL) IS NULL),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_used_at timestamptz
);
CREATE INDEX connector_clients_created ON public.connector_clients (created_at);

CREATE TABLE public.connector_requests (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  client_id uuid NOT NULL REFERENCES public.connector_clients (id) ON DELETE CASCADE,
  redirect_uri text NOT NULL CHECK (char_length(redirect_uri) BETWEEN 1 AND 500),
  state text CHECK (state IS NULL OR char_length(state) BETWEEN 1 AND 500),
  code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  resource text NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  -- Set together when the person allows it.
  user_id uuid REFERENCES public.users (id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations (id) ON DELETE CASCADE,
  access text CHECK (access IN ('read', 'build', 'full')),
  code_hash bytea UNIQUE CHECK (octet_length(code_hash) = 32),
  allowed_at timestamptz,
  CHECK ((user_id IS NULL) = (organization_id IS NULL)
     AND (user_id IS NULL) = (access IS NULL)
     AND (user_id IS NULL) = (code_hash IS NULL)
     AND (user_id IS NULL) = (allowed_at IS NULL))
);
CREATE INDEX connector_requests_expires ON public.connector_requests (expires_at);

CREATE TABLE public.connector_grants (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  organization_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.connector_clients (id) ON DELETE CASCADE,
  access text NOT NULL CHECK (access IN ('read', 'build', 'full')),
  resource text NOT NULL CHECK (char_length(resource) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_used_at timestamptz,
  access_hash bytea NOT NULL UNIQUE CHECK (octet_length(access_hash) = 32),
  access_expires_at timestamptz NOT NULL,
  refresh_hash bytea NOT NULL UNIQUE CHECK (octet_length(refresh_hash) = 32),
  refresh_expires_at timestamptz NOT NULL,
  -- The refresh token this one replaced: presented again, it was copied,
  -- and the grant ends (OAuth 2.1 §4.3.1, refresh token reuse).
  old_refresh_hash bytea CHECK (old_refresh_hash IS NULL OR octet_length(old_refresh_hash) = 32),
  ended_at timestamptz,
  ended_by uuid REFERENCES public.users (id) ON DELETE SET NULL
);
CREATE INDEX connector_grants_by_person
  ON public.connector_grants (organization_id, user_id, created_at DESC);
CREATE INDEX connector_grants_old_refresh ON public.connector_grants (old_refresh_hash)
  WHERE old_refresh_hash IS NOT NULL;
CREATE INDEX connector_grants_ended ON public.connector_grants (ended_at)
  WHERE ended_at IS NOT NULL;
