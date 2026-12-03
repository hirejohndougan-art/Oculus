-- Request counts kept in the database (T-111b, D-236). Numbered 0272,
-- reserved in docs/SPRINT.md.
--
-- In one-request mode (SH-1, shared hosting) each request is a new process,
-- so the per-address limits kept in memory (rate-limit.ts) start empty every
-- time and don't hold. There, the limits that must hold across requests
-- (sign-in, code, set-up and password-reset posts per address and per IPv6
-- /48; the online deed form's sends per address and per site) are counted
-- here instead: one row per bucket and key, a fixed window that starts at
-- the first request after the last one ended. Keys are SHA-256 hashes (the
-- address is never stored here). Install-wide, like sign_in_throttles.
-- The cleanup deletes windows that ended two days ago.

CREATE TABLE public.request_counts (
  bucket text NOT NULL CHECK (bucket ~ '^[a-z][A-Za-z]{1,39}$'),
  key text NOT NULL CHECK (key ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL,
  count integer NOT NULL CHECK (count BETWEEN 1 AND 1000001),
  PRIMARY KEY (bucket, key)
);

CREATE INDEX request_counts_window ON public.request_counts (window_start);
