-- What a removed file was, kept when it is taken off its asset (S-582, D-591).
--
-- Numbered 0617, after N15's 0616 (main's highest is 0591; SPRINT.md lists
-- numbers up to 0615 as given out).
--
-- A record is deleted only after its files are removed (record-delete.ts),
-- and a removal deletes the file's row (0038): the log (0039) keeps its
-- content, size and record, but not its name, media type or who attached
-- it. So that a restored record can be offered the files removed from it in
-- the days before its deletion (while S-052's purge hasn't taken their
-- copies), each removal from now on keeps the row as it was here, written by
-- the database itself as the row goes. Only grows (0039's guard); the
-- writer may only read it.

CREATE TABLE public.removed_files (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  -- The removed row's own ID: no foreign keys, as the row is gone.
  file_id uuid NOT NULL,
  record_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT removed_files_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL,
  media_type text NOT NULL,
  claimed_type text,
  original_name text NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL,
  -- The database's clock, never the caller's.
  removed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id)
);

CREATE INDEX removed_files_record ON public.removed_files (organization_id, record_id, removed_at);

-- Written as the row goes, with the definer's rights: the writer never
-- inserts here itself, so what is kept is the row as it was.
CREATE FUNCTION public.stored_files_keep_removed() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.removed_files (organization_id, file_id, record_id, sha256, byte_size,
    media_type, claimed_type, original_name, created_by, created_at)
  VALUES (OLD.organization_id, OLD.id, OLD.record_id, OLD.sha256, OLD.byte_size, OLD.media_type,
    OLD.claimed_type, OLD.original_name, OLD.created_by, OLD.created_at)
  ON CONFLICT (organization_id, file_id) DO NOTHING;
  RETURN OLD;
END
$$;
-- No REVOKE: a trigger function can't be called on its own, and Oculus's
-- backups expect no function revocations (backup.ts, --no-privileges; train-M3-20).

CREATE TRIGGER stored_files_keep_removed AFTER DELETE ON public.stored_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_keep_removed();

CREATE TRIGGER removed_files_append_only BEFORE UPDATE OR DELETE ON public.removed_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER removed_files_no_truncate BEFORE TRUNCATE ON public.removed_files
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.stored_files ENABLE ALWAYS TRIGGER stored_files_keep_removed;
ALTER TABLE public.removed_files ENABLE ALWAYS TRIGGER removed_files_append_only;
ALTER TABLE public.removed_files ENABLE ALWAYS TRIGGER removed_files_no_truncate;
