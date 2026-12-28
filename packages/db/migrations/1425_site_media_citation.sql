-- Where a site's own picture came from (S-2760; John, 2026-12-27: "when you
-- upload an image from elsewhere during the import it needs to ask you for
-- citation and sources and everything"), kept with the picture (0232).
--
-- 1. Its citation, each part one line of plain words and none required, and
--    the answer to "May we show it?". NULL there: nobody was asked, as for
--    every picture added before this, so it shows as it always did.
ALTER TABLE public.site_media
  ADD COLUMN title text CONSTRAINT site_media_title
    CHECK (char_length(title) BETWEEN 1 AND 250 AND title !~ '[\x01-\x1f\x7f-\x9f]'),
  ADD COLUMN creator text CONSTRAINT site_media_creator
    CHECK (char_length(creator) BETWEEN 1 AND 250 AND creator !~ '[\x01-\x1f\x7f-\x9f]'),
  ADD COLUMN made text CONSTRAINT site_media_made
    CHECK (char_length(made) BETWEEN 1 AND 100 AND made !~ '[\x01-\x1f\x7f-\x9f]'),
  ADD COLUMN holder text CONSTRAINT site_media_holder
    CHECK (char_length(holder) BETWEEN 1 AND 250 AND holder !~ '[\x01-\x1f\x7f-\x9f]'),
  ADD COLUMN source_url text CONSTRAINT site_media_source_url
    CHECK (char_length(source_url) BETWEEN 1 AND 1000 AND source_url ~* '^https?://[^[:space:]"<>]+$'),
  ADD COLUMN credit_line text CONSTRAINT site_media_credit_line
    CHECK (char_length(credit_line) BETWEEN 1 AND 500 AND credit_line !~ '[\x01-\x1f\x7f-\x9f]'),
  ADD COLUMN permission text CONSTRAINT site_media_permission
    CHECK (permission IN ('out_of_copyright', 'permission', 'credit', 'unsure'));

-- 2. What the public reader is given (0235, whole again): the citation too;
--    whether its content was released from quarantine, as the logo's has it
--    (0150), without which one waiting for a scan read as released; and nothing at all of a picture nobody is sure may be shown, so it is on
--    no live page, in no header and at no address until someone answers.
CREATE OR REPLACE FUNCTION public.public_site_media(p_org uuid, p_site uuid, p_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'sha256', m.sha256,
    'size', m.byte_size,
    'mediaType', m.media_type,
    'width', m.width,
    'height', m.height,
    'description', m.description,
    'version', m.version,
    'scanState', fs.state,
    'scanFailure', fs.failure,
    'scanQueued', fs.next_attempt_at IS NOT NULL,
    'rescanRequested', fs.rescan_requested_at IS NOT NULL,
    'released', fs.released_at IS NOT NULL,
    'citation', jsonb_strip_nulls(jsonb_build_object(
      'title', m.title,
      'creator', m.creator,
      'date', m.made,
      'holder', m.holder,
      'url', m.source_url,
      'credit', m.credit_line)))
  FROM public.site_media m
  LEFT JOIN public.file_scans fs ON fs.organization_id = m.organization_id AND fs.sha256 = m.sha256
  WHERE m.organization_id = p_org AND m.site_id = p_site AND m.id = p_id
    AND m.permission IS DISTINCT FROM 'unsure'
$$;
