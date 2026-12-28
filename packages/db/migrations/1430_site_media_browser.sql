-- The media browser (S-2810; John, 2026-12-27: "the media part needs to have
-- a media browser"): folders for a site's pictures, the archive's own
-- pictures kept in the same place, and a picture replaced where it is.
--
-- 1. A site's folders: names only. A folder never changes a picture's
--    address, nor makes it private.
CREATE TABLE public.site_media_folders (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT site_media_folders_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL CONSTRAINT site_media_folders_name
    CHECK (char_length(name) BETWEEN 1 AND 60 AND name !~ '[\x01-\x1f\x7f-\x9f]' AND btrim(name) = name),
  PRIMARY KEY (organization_id, site_id, id),
  CONSTRAINT site_media_folders_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id)
);
CREATE UNIQUE INDEX site_media_folders_one_name
  ON public.site_media_folders (organization_id, site_id, lower(name));

-- 2. The folder a picture is in, of its own site; none until someone files it.
ALTER TABLE public.site_media
  ADD COLUMN folder_id uuid,
  ADD CONSTRAINT site_media_folder FOREIGN KEY (organization_id, site_id, folder_id)
    REFERENCES public.site_media_folders (organization_id, site_id, id);

-- 3. Pictures of the archive kept beside them: the record's ID alone. The
--    picture stays the record's, so it is seen only where the record is, and
--    goes with it.
CREATE TABLE public.site_archive_pictures (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  record_id uuid NOT NULL,
  folder_id uuid,
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, record_id),
  CONSTRAINT site_archive_pictures_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id),
  CONSTRAINT site_archive_pictures_record FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT site_archive_pictures_folder FOREIGN KEY (organization_id, site_id, folder_id)
    REFERENCES public.site_media_folders (organization_id, site_id, id)
);
CREATE INDEX site_archive_pictures_record_index
  ON public.site_archive_pictures (organization_id, record_id);

-- 4. 0232's check, whole again: a picture may now be replaced in place, as
--    its next version, so every page that shows it shows the new one. Its
--    site and ID never change, and its new content has the size every other
--    holder of it has.
CREATE OR REPLACE FUNCTION public.site_media_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'New site media starts at version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_first_version';
    END IF;
  ELSE
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Site media never changes its site or ID.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_fixed_image';
    END IF;
    IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
      RAISE EXCEPTION 'A change of site media is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_next_version';
    END IF;
    IF NEW.sha256 IS NOT DISTINCT FROM OLD.sha256
       AND (NEW.byte_size, NEW.media_type, NEW.width, NEW.height)
         IS DISTINCT FROM (OLD.byte_size, OLD.media_type, OLD.width, OLD.height) THEN
      RAISE EXCEPTION 'The size of site media never changes in place: put another image there.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_same_size';
    END IF;
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.sha256 IS DISTINCT FROM OLD.sha256)
     AND NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_same_size';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.set_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
