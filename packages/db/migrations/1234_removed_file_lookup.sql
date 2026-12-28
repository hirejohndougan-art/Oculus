-- Which record a removed file was on, found by the file (S-1611; full review
-- run F12).
--
-- When a file is removed, the log of each of its pages' text (0456) and of
-- each of its captions (0404) asks the files' own log which record it was
-- on. That log had no index by file, so each page read back through the
-- organization's whole log of files: removing one scanned book of 200 pages
-- read it 200 times. Only the `attached` lines are asked for, one a file, so
-- only they are in the index.

CREATE INDEX stored_file_events_attached
  ON public.stored_file_events (organization_id, file_id, occurred_at)
  WHERE kind = 'attached';
