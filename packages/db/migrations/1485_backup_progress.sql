-- A backup that shows how far it is, and can be paused, carried on and
-- stopped (S-3190).
--
-- backup_runs gains, for the run being made:
--   step, files_done/files_total, bytes_done/bytes_total: how far it is,
--     written every few seconds by the background job;
--   asked: what a system manager asked for and the job hasn't done yet
--     (`pause`, `stop`), or that a paused run is to be carried on (`resume`);
--   paused_at: set while the run is paused. It is still the one unfinished
--     run, but its heartbeat isn't looked at;
--   attempt: 1, and one more each time the run is carried on, so a process
--     that was taken for dead can't write over the one that carried on;
--   resumed_bytes: how far it was when it was last carried on, so a run the
--     host keeps ending is given up only when it gets no further;
--   partial_kept: whether the backup folder may hold the run's unfinished
--     file, to be deleted once the run has ended.
-- A run a person stopped ends as `cancelled`. Existing rows need no change.

ALTER TABLE public.backup_runs
  ADD COLUMN step text
    CONSTRAINT backup_runs_step_known CHECK (step IN ('database', 'files', 'finishing')),
  ADD COLUMN files_done integer CONSTRAINT backup_runs_files_done_range CHECK (files_done >= 0),
  ADD COLUMN files_total integer CONSTRAINT backup_runs_files_total_range CHECK (files_total >= 0),
  ADD COLUMN bytes_done bigint CONSTRAINT backup_runs_bytes_done_range CHECK (bytes_done >= 0),
  ADD COLUMN bytes_total bigint CONSTRAINT backup_runs_bytes_total_range CHECK (bytes_total >= 0),
  ADD COLUMN asked text
    CONSTRAINT backup_runs_asked_known CHECK (asked IN ('pause', 'stop', 'resume')),
  ADD COLUMN paused_at timestamptz,
  ADD COLUMN attempt smallint NOT NULL DEFAULT 1
    CONSTRAINT backup_runs_attempt_range CHECK (attempt BETWEEN 1 AND 1000),
  ADD COLUMN resumed_bytes bigint
    CONSTRAINT backup_runs_resumed_bytes_range CHECK (resumed_bytes >= 0),
  ADD COLUMN partial_kept boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT backup_runs_open_shape
    CHECK (finished_at IS NULL OR (asked IS NULL AND paused_at IS NULL)),
  ADD CONSTRAINT backup_runs_resume_shape
    CHECK (asked IS NULL OR (asked = 'resume') = (paused_at IS NOT NULL));

ALTER TABLE public.backup_runs DROP CONSTRAINT backup_runs_outcome_known;
ALTER TABLE public.backup_runs ADD CONSTRAINT backup_runs_outcome_known
  CHECK (outcome IN ('ok', 'failed', 'interrupted', 'cancelled'));
