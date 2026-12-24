-- What a deletion took with it (S-929, D-930): the scans deleted with an
-- item, and the files taken off each record as it was deleted, so that a
-- restore brings back exactly those (deletion-files.ts).
--
-- deletion_sets: one row for each scan deleted together with the item it
-- showed, naming both deletion versions.
--
-- deletion_files: one row for each file a deletion took. While that deletion
-- can still be undone (it is its record's latest version and isn't marked
-- final, 0616) the content is kept: stored_content_kept, below, so the
-- clean-up of removed files (0049) never takes it. Once the deletion is final,
-- or undone, the row keeps nothing and the file is a removed file like any.
--
-- Both are append-only, as 0039's tables, and hold only true deletions.
--
-- deletion_file_parts: what people and machines had added to a file taken by
-- a deletion (page texts and their word boxes, captions, picture adjustments,
-- people tagged), which goes with the file's row (ON DELETE CASCADE): kept as
-- it was, and put back with the file. Emptied when the file is back or the
-- deletion is final, so nothing of it outlives the days.

CREATE TABLE public.deletion_sets (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  item_id uuid NOT NULL,
  item_version integer NOT NULL,
  scan_id uuid NOT NULL,
  scan_version integer NOT NULL,
  PRIMARY KEY (organization_id, scan_id, scan_version)
  -- No foreign keys to record_versions, as final_deletions has none (0616).
);

CREATE INDEX deletion_sets_item
  ON public.deletion_sets (organization_id, item_id, item_version);

CREATE TABLE public.deletion_files (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  record_id uuid NOT NULL,
  deletion_version integer NOT NULL,
  -- The removed row's ID, as removed_files (0617) kept it.
  file_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT deletion_files_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (organization_id, file_id)
);

CREATE INDEX deletion_files_record
  ON public.deletion_files (organization_id, record_id, deletion_version);
CREATE INDEX deletion_files_content ON public.deletion_files (organization_id, sha256);

CREATE TABLE public.deletion_file_parts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  file_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('text', 'words', 'track', 'adjustment', 'tag')),
  part integer NOT NULL,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  PRIMARY KEY (organization_id, file_id, kind, part)
);

-- Only what a deletion made in this moment took: the version named is the
-- record's latest and its deletion, and the file was that record's.
CREATE FUNCTION public.deletion_files_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM public.record_versions v
       WHERE v.organization_id = NEW.organization_id AND v.record_id = NEW.record_id
         AND v.version = NEW.deletion_version AND v.action = 'delete')
     OR EXISTS (
       SELECT 1 FROM public.record_versions v
       WHERE v.organization_id = NEW.organization_id AND v.record_id = NEW.record_id
         AND v.version > NEW.deletion_version)
     OR NOT EXISTS (
       SELECT 1 FROM public.removed_files r
       WHERE r.organization_id = NEW.organization_id AND r.file_id = NEW.file_id
         AND r.record_id = NEW.record_id AND r.sha256 = NEW.sha256) THEN
    RAISE EXCEPTION 'Only a file taken by its record''s deletion is kept for it.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_files_true';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.deletion_sets_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM public.record_versions v
       WHERE v.organization_id = NEW.organization_id AND v.record_id = NEW.item_id
         AND v.version = NEW.item_version AND v.action = 'delete')
     OR NOT EXISTS (
       SELECT 1 FROM public.record_versions v
       WHERE v.organization_id = NEW.organization_id AND v.record_id = NEW.scan_id
         AND v.version = NEW.scan_version AND v.action = 'delete'
         AND v.record ->> 'represents' = NEW.item_id::text) THEN
    RAISE EXCEPTION 'Only a scan deleted with the item it showed is tied to its deletion.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_sets_true';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER deletion_files_check BEFORE INSERT ON public.deletion_files
  FOR EACH ROW EXECUTE FUNCTION public.deletion_files_check();
CREATE TRIGGER deletion_files_append_only BEFORE UPDATE OR DELETE ON public.deletion_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER deletion_files_no_truncate BEFORE TRUNCATE ON public.deletion_files
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER deletion_sets_check BEFORE INSERT ON public.deletion_sets
  FOR EACH ROW EXECUTE FUNCTION public.deletion_sets_check();
CREATE TRIGGER deletion_sets_append_only BEFORE UPDATE OR DELETE ON public.deletion_sets
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER deletion_sets_no_truncate BEFORE TRUNCATE ON public.deletion_sets
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.deletion_files ENABLE ALWAYS TRIGGER deletion_files_check;
ALTER TABLE public.deletion_files ENABLE ALWAYS TRIGGER deletion_files_append_only;
ALTER TABLE public.deletion_files ENABLE ALWAYS TRIGGER deletion_files_no_truncate;
ALTER TABLE public.deletion_sets ENABLE ALWAYS TRIGGER deletion_sets_check;
ALTER TABLE public.deletion_sets ENABLE ALWAYS TRIGGER deletion_sets_append_only;
ALTER TABLE public.deletion_sets ENABLE ALWAYS TRIGGER deletion_sets_no_truncate;

-- 0812's, and a content a deletion took is kept while that deletion can be undone.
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
      OR EXISTS (SELECT 1 FROM public.deed_form_files d
                 WHERE d.organization_id = organization AND d.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_media m
                 WHERE m.organization_id = organization AND m.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.preservation_copies p
                 WHERE p.organization_id = organization AND p.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.item_message_files i
                 WHERE i.organization_id = organization AND i.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.nagpra_consultation_files n
                 WHERE n.organization_id = organization AND n.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.report_share_reply_files r
                 WHERE r.organization_id = organization AND r.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
      OR EXISTS (SELECT 1 FROM public.deletion_files x
                 WHERE x.organization_id = organization AND x.sha256 = content
                   AND NOT EXISTS (SELECT 1 FROM public.final_deletions d
                                   WHERE d.organization_id = x.organization_id
                                     AND d.record_id = x.record_id
                                     AND d.deletion_version = x.deletion_version)
                   AND NOT EXISTS (SELECT 1 FROM public.record_versions v
                                   WHERE v.organization_id = x.organization_id
                                     AND v.record_id = x.record_id
                                     AND v.version > x.deletion_version))
$$;

-- 0546's, without its FOR SHARE on stored_files: that lock needs the UPDATE
-- privilege, which the plain writer role never has there (a stored file's row
-- never changes, D-086), so adjusting a picture, or putting its adjustment
-- back with a restored file, was refused for a real server. The foreign key
-- already holds the row until COMMIT.
CREATE OR REPLACE FUNCTION public.image_adjustments_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found_record uuid;
  found_type text;
  found_kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.file_id IS DISTINCT FROM OLD.file_id
      OR NEW.record_id IS DISTINCT FROM OLD.record_id) THEN
    RAISE EXCEPTION 'An adjustment stays with its file.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'image_adjustments_identity';
  END IF;
  IF NEW.adjusted_at < now() OR NEW.adjusted_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An image is adjusted when it is adjusted.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'image_adjustments_now';
  END IF;
  SELECT f.record_id, f.media_type INTO found_record, found_type FROM public.stored_files f
    WHERE f.organization_id = NEW.organization_id AND f.id = NEW.file_id;
  SELECT r.kind INTO found_kind FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = found_record;
  IF found_record IS DISTINCT FROM NEW.record_id OR found_kind IS DISTINCT FROM 'digital_asset'
     OR found_type NOT IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp') THEN
    RAISE EXCEPTION 'Only an image file of a digital asset is adjusted.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'image_adjustments_image_file';
  END IF;
  RETURN NEW;
END
$$;
