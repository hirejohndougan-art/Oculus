-- Normalization rules, PDF/A masters and access copies (S-592, D-772).
--
-- 1. normalization_rules: what a system manager chose for a format, by the
--    registry's key (0780: a PRONOM identifier, else a media type): which
--    preservation copy (`master`) and which access copy are made from it.
--    A format with no row follows Oculus's own rule: a baseline TIFF from an
--    image whose format counts as at risk (T-144b4, John's answer 5), no
--    access copy. STAFF ONLY.
CREATE TABLE public.normalization_rules (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  format_key text NOT NULL CONSTRAINT normalization_rules_key_format
    CHECK (format_key ~ '^(x-)?fmt/[0-9]{1,5}$'
           OR format_key ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  master text NOT NULL CONSTRAINT normalization_rules_master
    CHECK (master IN ('none', 'tiff', 'pdfa')),
  access text NOT NULL CONSTRAINT normalization_rules_access
    CHECK (access IN ('none', 'jpeg', 'webp')),
  set_by text NOT NULL CONSTRAINT normalization_rules_set_by_format
    CHECK (set_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, format_key)
);

-- 2. preservation_copies (0574) holds both: one copy for each original and
--    role. Every file job reads the table already (its views name no column
--    changed here), so an access copy is counted, scanned, checked and freed
--    as a preservation copy is.
ALTER TABLE public.preservation_copies
  ADD COLUMN role text NOT NULL DEFAULT 'preservation'
    CONSTRAINT preservation_copies_role CHECK (role IN ('preservation', 'access'));
ALTER TABLE public.preservation_copies DROP CONSTRAINT preservation_copies_pkey;
ALTER TABLE public.preservation_copies
  ADD CONSTRAINT preservation_copies_pkey PRIMARY KEY (organization_id, source_sha256, role);
ALTER TABLE public.preservation_copies DROP CONSTRAINT preservation_copies_media_type;
ALTER TABLE public.preservation_copies
  ADD CONSTRAINT preservation_copies_media_type CHECK (
    (role = 'preservation' AND media_type IN ('image/tiff', 'application/pdf'))
    OR (role = 'access' AND media_type IN ('image/jpeg', 'image/webp')));
-- A document has pages, not pixels.
ALTER TABLE public.preservation_copies ALTER COLUMN width DROP NOT NULL;
ALTER TABLE public.preservation_copies ALTER COLUMN height DROP NOT NULL;
ALTER TABLE public.preservation_copies
  ADD CONSTRAINT preservation_copies_size_shape CHECK (
    (media_type = 'application/pdf') = (width IS NULL AND height IS NULL)
    AND (width IS NULL) = (height IS NULL));

-- 3. preservation_copy_waits (0574): one for each original and role, for
--    the kind of copy it was tried as, with two more reasons: `no_tool` (the
--    server has no program that makes it) and `tool_failed`.
ALTER TABLE public.preservation_copy_waits
  ADD COLUMN role text NOT NULL DEFAULT 'preservation'
    CONSTRAINT preservation_copy_waits_role CHECK (role IN ('preservation', 'access')),
  ADD COLUMN target text NOT NULL DEFAULT 'tiff'
    CONSTRAINT preservation_copy_waits_target
      CHECK ((role = 'preservation' AND target IN ('tiff', 'pdfa'))
             OR (role = 'access' AND target IN ('jpeg', 'webp')));
ALTER TABLE public.preservation_copy_waits DROP CONSTRAINT preservation_copy_waits_pkey;
ALTER TABLE public.preservation_copy_waits
  ADD CONSTRAINT preservation_copy_waits_pkey PRIMARY KEY (organization_id, source_sha256, role);
ALTER TABLE public.preservation_copy_waits DROP CONSTRAINT preservation_copy_waits_reason;
ALTER TABLE public.preservation_copy_waits
  ADD CONSTRAINT preservation_copy_waits_reason
    CHECK (reason IN ('unsupported', 'too_large', 'damaged', 'unreadable', 'no_room', 'no_tool',
                      'tool_failed'));
