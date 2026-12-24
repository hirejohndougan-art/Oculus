-- Whether Claude's connector may read the server's log files (S-952, D-940):
-- the organization's switch, off until a system manager turns it on. The log
-- files themselves are never stored here.

ALTER TABLE public.assistant_settings
  ADD COLUMN server_logs boolean NOT NULL DEFAULT false;
