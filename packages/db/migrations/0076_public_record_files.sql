-- A published record's files for the public sites (T-058a, D-131).
-- Numbered 0076, reserved in docs/SPRINT.md above main's 0058 and every
-- reservation listed there.
--
-- The public sites served no files at all (D-097). Q-12 (John, 2026-11-24):
-- everything published is shared full size. The public reader can read no
-- table (D-080), so it reads a record's files through this one function,
-- like public_record_snapshot (0017): SECURITY DEFINER, owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left
-- to PUBLIC (a revoke from PUBLIC is one a backup won't restore, D-064);
-- PUBLIC_READER_FUNCTIONS in roles.ts lists it.
--
-- It answers, for digital asset p_record of organization p_org, only while
-- the record is public on site p_site (record_public_on_site: published,
-- and p_site its home site), each stored file's ID, content hash, size,
-- sniffed media type and virus scan result (D-113), oldest first; and an
-- empty array for anything else (not public, not an asset, another
-- organization's or site's, no such record), so nothing about an
-- unpublished record can be told from it. Never the file's original name,
-- who added it or when: those are staff data. The caller (public-api.ts)
-- reads the record's public output first, which applies every other rule
-- (holds, D-114; output refused), and serves a file only after both.
CREATE FUNCTION public.public_record_files(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id::text,
           'sha256', f.sha256,
           'size', f.byte_size,
           'mediaType', f.media_type,
           'scanState', s.state,
           'scanFailure', s.failure,
           'scanQueued', s.next_attempt_at IS NOT NULL,
           'rescanRequested', s.rescan_requested_at IS NOT NULL)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
  LEFT JOIN public.file_scans s ON s.organization_id = f.organization_id AND s.sha256 = f.sha256
  WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'digital_asset'
    AND public.record_public_on_site(r, p_site)
$$;
