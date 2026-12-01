-- Problems Oculus finds in itself (T-107d, D-212). Numbered 0262, reserved
-- in docs/ROADMAP.md.
--
-- One row per kind of problem (its fingerprint), counted each time it
-- happens again: server errors the service or the HTTP layer met, the
-- admin's own errors in a browser, background jobs that failed, and checks
-- Oculus ran on itself. Install-wide, like the server: only system managers
-- read and change them (the service checks).
--
-- **No private data.** Only fixed-shape facts are stored: where (the
-- operation, route or screen), the error's class name and code, the top
-- frames of its stack as code locations (file:line, from Oculus's own
-- code), counts and times. Never an error's message, a request's body or
-- query, a record's content or a person's details: the writer stores what
-- the recorder (packages/api problems.ts) has already reduced to that.
--
-- The writer inserts and updates (counts, state, a note); nothing deletes.

CREATE TABLE public.system_problems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL UNIQUE CONSTRAINT system_problems_fingerprint
    CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  source text NOT NULL CONSTRAINT system_problems_source
    CHECK (source IN ('server', 'request', 'admin', 'job', 'check')),
  -- The operation, route pattern, screen, job or check: code names only.
  place text NOT NULL CONSTRAINT system_problems_place
    CHECK (place ~ '^[A-Za-z0-9_./:@ -]{1,200}$'),
  error_name text CONSTRAINT system_problems_error_name
    CHECK (error_name ~ '^[A-Za-z0-9_.-]{1,80}$'),
  error_code text CONSTRAINT system_problems_error_code
    CHECK (error_code ~ '^[A-Za-z0-9_.-]{1,80}$'),
  -- Up to 8 code locations, each `path:line[:column]`.
  frames text[] NOT NULL DEFAULT '{}' CONSTRAINT system_problems_frames
    CHECK (cardinality(frames) <= 8 AND array_position(frames, NULL) IS NULL),
  -- The Oculus version it happened in (the last time).
  oculus_version text CONSTRAINT system_problems_version
    CHECK (oculus_version ~ '^[A-Za-z0-9.+-]{1,40}$'),
  occurrences bigint NOT NULL DEFAULT 1 CONSTRAINT system_problems_occurrences
    CHECK (occurrences >= 1),
  first_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- open: new or back again; diagnosed: someone found the cause; fixed:
  -- someone fixed it (it opens again if it happens again); ignored: not
  -- worth fixing (stays ignored, still counted).
  state text NOT NULL DEFAULT 'open' CONSTRAINT system_problems_state
    CHECK (state IN ('open', 'diagnosed', 'fixed', 'ignored')),
  -- A system manager's (or Claude's, for them) note: what it is, what was done.
  note text CONSTRAINT system_problems_note
    CHECK (char_length(note) <= 8000),
  changed_by uuid REFERENCES public.users (id),
  changed_at timestamptz,
  version integer NOT NULL DEFAULT 1 CONSTRAINT system_problems_row_version CHECK (version >= 1)
);
CREATE INDEX system_problems_by_state ON public.system_problems (state, last_seen DESC, id);
