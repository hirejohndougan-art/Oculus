-- Single sign-on on a shared host (S-443, D-741; amends D-417): what an
-- OpenID Connect issuer publishes (its addresses and its public keys), kept
-- for about an hour, so a sign-in needn't fetch them each time.
--
-- Nothing here is secret or about anyone. Whoever holds the writer role could
-- put a key of their own here, and with it make a session waiting for its
-- second step; it could already make one (0569's note). Oculus's own code
-- stays the database's.

CREATE TABLE public.sign_in_provider_documents (
  issuer text PRIMARY KEY
    CONSTRAINT sign_in_provider_documents_issuer
    CHECK (length(issuer) BETWEEN 9 AND 500 AND issuer ~ '^https://[!-~]+$'),
  -- The addresses from its discovery document, as checked.
  metadata jsonb NOT NULL
    CONSTRAINT sign_in_provider_documents_metadata
    CHECK (jsonb_typeof(metadata) = 'object' AND pg_column_size(metadata) <= 16384),
  metadata_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Its key set (public keys only), once one was needed.
  keys jsonb
    CONSTRAINT sign_in_provider_documents_keys
    CHECK (jsonb_typeof(keys) = 'array' AND pg_column_size(keys) <= 524288),
  keys_at timestamptz,
  CONSTRAINT sign_in_provider_documents_keys_at CHECK ((keys IS NULL) = (keys_at IS NULL))
);
