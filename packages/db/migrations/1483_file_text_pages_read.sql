-- A long scanned book is read once, not over and over (S-1721; full review
-- run F23). Notes are 0435's file_text_wanted, claims 0457's.
--
-- The OCR pass kept a file's pages only when all of them had been read. A
-- scanned book of hundreds of pages takes longer than a pass's claim on its
-- note (30 minutes), and often longer than a shared host lets the background
-- job run: the next run then read it again from page 1, and nothing of it was
-- ever kept. `pages_read` is how many of the file's pages, from the first,
-- the pass has dealt with for this note (saved, or found to have no text), so
-- the next run goes on from there. A new request starts again at 0.

ALTER TABLE public.file_text_wanted
  ADD COLUMN pages_read integer NOT NULL DEFAULT 0
    CONSTRAINT file_text_wanted_pages_read CHECK (pages_read BETWEEN 0 AND 10000);
