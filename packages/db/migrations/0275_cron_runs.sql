-- When the host's cron last ran Oculus's background jobs (T-111e, D-242).
-- Numbered 0275, reserved in docs/SPRINT.md.
--
-- In one-request mode (SH-1) nothing runs between requests: the cleanup,
-- the alert notices, automatic updates and the daily host check run only
-- when the host's cron starts `cgi-cron.js`. If that cron line is missing,
-- wrong or stopped, nothing says so. One row, install-wide: when the last
-- run started, when the last run that got to its end finished and how it
-- ended, and how many runs have started. Times are the database's clock,
-- so the web server's and cron's clocks can't disagree. No setting's value
-- and no error text is kept.

CREATE TABLE public.cron_runs (
  id smallint PRIMARY KEY CHECK (id = 1),
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  outcome text CHECK (outcome IN ('ok', 'failed')),
  runs bigint NOT NULL DEFAULT 1 CHECK (runs >= 1),
  CHECK ((finished_at IS NULL) = (outcome IS NULL))
);
