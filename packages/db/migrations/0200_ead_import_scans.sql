-- The original EAD file's virus scan (S-074, D-142 amended; John,
-- 2026-11-30: scanned like any other upload). Built as 0088; numbered 0200,
-- above every migration on main, as reserved for MT1 in
-- docs/SPRINT.md.
--
-- With a scanner set up (S-040, D-113), the service scans an EAD file
-- before it imports anything from it: an infected file is refused and
-- never stored; a file the scanner couldn't answer for is refused too (try
-- again). So every original an import keeps was either found clean, or
-- kept while no scanner was set up (`not_scanned`, as other files stored
-- then, D-113). `scan` says which, with the scanner's time.
--
-- The columns are part of the row 0127 keeps fixed (only the top unit may
-- go to NULL), so a scan result can't be changed afterwards.

ALTER TABLE public.ead_imports ADD COLUMN scan text NOT NULL DEFAULT 'not_scanned'
  CONSTRAINT ead_imports_scan_known CHECK (scan IN ('clean', 'not_scanned'));
ALTER TABLE public.ead_imports ADD COLUMN scanned_at timestamptz
  CONSTRAINT ead_imports_scanned_when CHECK ((scan = 'clean') = (scanned_at IS NOT NULL));
