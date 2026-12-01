-- An EAD import's original also kept in the files store, so the virus scan
-- queue scans it and scans it again after a signature update, like every
-- other upload (S-075, D-142 amended; John, 2026-11-30). Built as 0090;
-- numbered 0201, above every migration on main, as reserved for MT1 in
-- docs/SPRINT.md, after S-074's 0200.
--
-- `in_store` says the original's bytes were also placed in the
-- organization's files store under their SHA-256 (the service does it in
-- the import's transaction, under the organization's file lock, when a
-- store is set up). The row keeps its own copy (`content`) as before. Such
-- a content then counts as any other for what the file jobs read by
-- content (0133's views and functions, last written out by 0137 for site
-- logos; D-180): the organization's total counts it once, the scan queue
-- scans it (and scans it again on "Scan every file again"), the purge never
-- takes it (`stored_content_kept`), and it has the one size every other
-- holder of the content has (`stored_content_same_size`). An original found
-- infected later is quarantined by the scan (file_scans), and the service
-- then refuses to hand it out.
--
-- Originals have no log of their own (`stored_content_events` is as 0137
-- left it): an import's row is never removed (0127), so there is no
-- removal for the purge to read, and the row alone keeps the content.
--
-- The column is part of the row 0127 keeps fixed.

ALTER TABLE public.ead_imports ADD COLUMN in_store boolean NOT NULL DEFAULT false;

-- 1. Every holder of stored content, whole (0137's list and originals in the store).
CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_logos
  UNION ALL
  SELECT organization_id, sha256, byte_size::bigint FROM public.ead_imports WHERE in_store;

-- 2. A content an original in the store names is kept (0049 section 4).
--    ($1 and $2 where ead_imports is read: it has a column called content.)
CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, content text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stored_files f
                 WHERE f.organization_id = organization AND f.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.accession_files a
                 WHERE a.organization_id = organization AND a.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_logos l
                 WHERE l.organization_id = organization AND l.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.ead_imports e
                 WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;

-- 3. One content has one size across every kind of file (0133's rule, now
--    with originals in the store; an original's size is its bytes' own,
--    0127's `ead_imports_content_size`).
CREATE OR REPLACE FUNCTION public.stored_content_same_size(organization uuid, content text,
  bytes bigint)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.stored_files f
                     WHERE f.organization_id = organization AND f.sha256 = content
                       AND f.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.accession_files a
                     WHERE a.organization_id = organization AND a.sha256 = content
                       AND a.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.site_logos l
                     WHERE l.organization_id = organization AND l.sha256 = content
                       AND l.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.ead_imports e
                     WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store
                       AND e.byte_size <> $3)
$$;

-- 4. An original that goes into the store has the size every other holder
--    of its content has, checked for every writer, in replica mode too
--    (the trigger is ENABLE ALWAYS since 0127). The rest is 0127's, unchanged.
CREATE OR REPLACE FUNCTION public.ead_imports_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.created_at < now() OR NEW.created_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An import is recorded when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_now';
  END IF;
  IF NEW.sha256 IS DISTINCT FROM encode(sha256(NEW.content), 'hex') THEN
    RAISE EXCEPTION 'The import''s SHA-256 is not its content''s.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_sha256_content';
  END IF;
  IF NEW.top_record_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.records r
      WHERE r.organization_id = NEW.organization_id AND r.id = NEW.top_record_id
        AND r.kind = 'archival_unit' AND r.parent_id IS NULL) THEN
    RAISE EXCEPTION 'An import''s top unit is a top-level archival unit.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_top_unit';
  END IF;
  IF NEW.in_store
     AND NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_same_size';
  END IF;
  RETURN NEW;
END
$$;
