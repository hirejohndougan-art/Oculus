-- An EAD import's original also kept in the files store, so the virus scan
-- queue scans it and scans it again after a signature update, like every
-- other upload (S-075, D-142 amended; John, 2026-11-30). Numbered 0090 as
-- reserved in docs/SPRINT.md.
--
-- `in_store` says the original's bytes were also placed in the
-- organization's files store under their SHA-256 (the service does it in
-- the import's transaction, under the organization's file lock, when a
-- store is set up). The row keeps its own copy (`content`) as before. Such
-- a content then counts as any other for what the file jobs read by
-- content (0075's views, on T-066a's deed scans): the organization's total
-- counts it once, the scan queue scans it (and scans it again on "Scan
-- every file again"), and the purge never takes it
-- (`stored_content_kept`). An original found infected later is quarantined
-- by the scan (file_scans), and the service then refuses to hand it out.

ALTER TABLE public.ead_imports ADD COLUMN in_store boolean NOT NULL DEFAULT false;

CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size::bigint FROM public.ead_imports WHERE in_store;

-- ($1 and $2 in the ead_imports test: ead_imports has a column called content.)
CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, content text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stored_files f
                 WHERE f.organization_id = organization AND f.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.accession_files a
                 WHERE a.organization_id = organization AND a.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.ead_imports e
                 WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;
