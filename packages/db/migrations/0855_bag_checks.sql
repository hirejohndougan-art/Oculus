-- Checking a finished bag (S-593, D-773): whether its tar file is still a
-- complete, unchanged BagIt bag whose METS and PREMIS files follow their
-- schemas. Asked for on the Bags screen, done by the background job a piece
-- at a time (`done_pieces`), so a large bag is checked over several runs.
-- One row a bag, its latest check; the row goes with the bag's. STAFF ONLY.
CREATE TABLE public.bag_checks (
  organization_id uuid NOT NULL,
  bag_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'waiting' CONSTRAINT bag_checks_state
    CHECK (state IN ('waiting', 'passed', 'problems', 'failed')),
  asked_by text NOT NULL CONSTRAINT bag_checks_asked_by_format
    CHECK (asked_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  done_pieces integer NOT NULL DEFAULT 0 CONSTRAINT bag_checks_done_pieces CHECK (done_pieces >= 0),
  total_pieces integer NOT NULL DEFAULT 0
    CONSTRAINT bag_checks_total_pieces CHECK (total_pieces >= 0),
  -- The first problems found, by name, and how many there are in all.
  problems jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT bag_checks_problems
    CHECK (jsonb_typeof(problems) = 'array' AND jsonb_array_length(problems) <= 100),
  problem_count integer NOT NULL DEFAULT 0
    CONSTRAINT bag_checks_problem_count CHECK (problem_count >= 0),
  -- Metadata files too large to check against their schema.
  too_large integer NOT NULL DEFAULT 0 CONSTRAINT bag_checks_too_large CHECK (too_large >= 0),
  -- Why the check itself couldn't be done (`bag_gone`, `broken_archive`…).
  failure text CONSTRAINT bag_checks_failure_format CHECK (failure ~ '^[a-z][a-z_]{0,63}$'),
  -- The run holding it, as a bag's (0579), and runs in a row that got nowhere.
  lease_until timestamptz,
  lease_token uuid,
  attempts integer NOT NULL DEFAULT 0 CONSTRAINT bag_checks_attempts CHECK (attempts >= 0),
  PRIMARY KEY (organization_id, bag_id),
  FOREIGN KEY (organization_id, bag_id) REFERENCES public.bag_exports (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT bag_checks_finished CHECK ((state = 'waiting') = (finished_at IS NULL)),
  CONSTRAINT bag_checks_failed CHECK ((state = 'failed') = (failure IS NOT NULL)),
  CONSTRAINT bag_checks_found CHECK (state <> 'passed' OR problem_count = 0)
);
CREATE INDEX bag_checks_waiting ON public.bag_checks (asked_at) WHERE state = 'waiting';
