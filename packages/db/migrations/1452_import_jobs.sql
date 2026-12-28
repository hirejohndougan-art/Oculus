-- Long imports on a host that runs Oculus once for each request (S-1468).
--
-- A finding aid over 5,000 units, a newspaper batch and the Omeka S import
-- run after the answer to whoever starts them. A server that stays up does
-- that itself, in its memory (D-197, D-528, D-614). Where the process ends
-- with its answer, the import is kept here and the host's background job
-- does it, a part at a time.
--
-- import_jobs: `what` is what only one of can be waiting or at work for an
-- organization (the partial unique index); `kind` says which import it is.
-- `actor`, `site_id` and `session_id` are the request's own: the job is done
-- as the person who asked, with their rights as they are at each part.
-- `input` is what was asked, `content` a finding aid's file and `sealed` an
-- Omeka S key, sealed with the install's secret key; both go when the job
-- ends. `claim` is the part at work, until `claimed_until`, held again as it
-- goes: past that it was cut off, and the next part goes on from `progress`.
-- `tries` counts parts in a row that got nowhere. Ended rows are removed
-- after 30 days by the next job.
--
-- STAFF ONLY: no public role reads this.
CREATE TABLE public.import_jobs (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL,
  what text NOT NULL CHECK (what IN ('ead', 'newspaper', 'omeka')),
  kind text NOT NULL CONSTRAINT import_jobs_kind CHECK (CASE what
    WHEN 'omeka' THEN kind IN ('read', 'upload', 'import') ELSE kind = 'import' END),
  site_id uuid,
  actor text NOT NULL CHECK (char_length(actor) <= 100),
  session_id uuid,
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object'),
  content bytea,
  sealed bytea,
  state text NOT NULL DEFAULT 'waiting'
    CHECK (state IN ('waiting', 'done', 'stopped', 'failed')),
  stopping boolean NOT NULL DEFAULT false,
  done integer NOT NULL DEFAULT 0 CHECK (done >= 0),
  total integer NOT NULL DEFAULT 0 CHECK (total >= 0),
  progress jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(progress) = 'object'),
  code text CHECK (char_length(code) <= 100),
  result jsonb,
  tries integer NOT NULL DEFAULT 0 CHECK (tries >= 0),
  claim uuid,
  claimed_until timestamptz,
  turn_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at timestamptz,
  finished_at timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT import_jobs_claimed CHECK ((claim IS NULL) = (claimed_until IS NULL)),
  CONSTRAINT import_jobs_finished CHECK ((state = 'waiting') = (finished_at IS NULL)
    AND (finished_at IS NULL OR (content IS NULL AND sealed IS NULL AND claim IS NULL)))
);

CREATE UNIQUE INDEX import_jobs_one_waiting ON public.import_jobs (organization_id, what)
  WHERE finished_at IS NULL;
CREATE INDEX import_jobs_newest ON public.import_jobs (organization_id, what, created_at DESC);
