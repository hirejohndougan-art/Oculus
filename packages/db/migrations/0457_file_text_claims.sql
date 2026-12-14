-- OCR on more than one server (S-415, D-443; notes are 0435's
-- file_text_wanted).
--
-- 1. A claim on a note: the pass takes its notes with FOR UPDATE SKIP
--    LOCKED and sets `claimed_until` (a lease) in the same statement, so a
--    second server on a port passes over notes another is reading. A lease,
--    not a lock held while reading: a server that stops mid-read leaves a
--    claim that runs out by itself. Marking, dropping or a person's new
--    request clears it.
-- 2. The look every minute stays cheap: a partial index over only the notes
--    the pass may read (never tried, or failed or too slow), so notes that
--    wait for a person (too large, unreadable, no language) aren't walked.

ALTER TABLE public.file_text_wanted ADD COLUMN claimed_until timestamptz;

CREATE INDEX file_text_wanted_readable ON public.file_text_wanted
  (requested_at, organization_id, file_id)
  WHERE problem IS NULL OR problem IN ('failed', 'timeout');
