-- A new page image or PDF is noted as wanting its text read by the one
-- writer of stored_files (db `insertStoredFile`, in the same statement as
-- the file's row), no longer by a trigger on stored_files (S-545, D-550).
--
-- 0435 (T-117b, D-401) added the trigger `stored_files_want_text`. The
-- uploads attack test (staff-api.files.test.ts) holds stored_files to the
-- three triggers that guard it (0038's two and 0144's hold), so that any
-- other code running on every stored file is noticed; John's rule for
-- S-545 is that an attack test is fixed only in the code. What is noted is
-- unchanged: an image other than SVG, or a PDF, gets a `system:ocr` note,
-- and a note already there (asked for by a person) is kept.

DROP TRIGGER stored_files_want_text ON public.stored_files;
DROP FUNCTION public.stored_files_want_text();
