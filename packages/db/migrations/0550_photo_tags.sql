-- People tagged in a photo (T-195, D-471; core: photo-tags.ts). Numbered
-- 0550, in N8's round-3 range.
--
-- photo_tags: a box on one stored file (one page of it, for a document),
-- in fractions of the image, naming an agent record (`person_id`), a plain
-- name, or nobody known yet (`unidentified`, with a note such as "man,
-- second from left"): exactly one of the three. `staff_only` keeps a tag
-- off every public read. A tag goes with its file (ON DELETE CASCADE); an
-- agent still tagged can't be deleted (record-delete.ts says so first, the
-- foreign key refuses too). `version` counts the saves.
--
-- photo_tag_events: the change log, insert only: who added, changed or
-- removed which tag, and the tag as it was after (or, removed, before).
--
-- Public reads go through two SECURITY DEFINER functions, as 0076's
-- `public_record_files`, owned by the migrating owner, search_path pinned,
-- EXECUTE left to PUBLIC (D-064) and listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS. They answer only tags that aren't staff-only, on
-- files public_record_files would give out (a published asset public on
-- the site, not hidden, the file not held), naming an agent only when that
-- agent is public on the site too (a tag naming any other record is left
-- out whole). A note goes out only on an unidentified tag.
--
-- The writer may INSERT, UPDATE and DELETE tags and INSERT events
-- (roles.ts). Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.photo_tags (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT photo_tags_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  file_id uuid NOT NULL,
  page integer CONSTRAINT photo_tags_page CHECK (page BETWEEN 1 AND 10000),
  x double precision NOT NULL CHECK (x >= 0 AND x <= 1),
  y double precision NOT NULL CHECK (y >= 0 AND y <= 1),
  w double precision NOT NULL CHECK (w > 0 AND w <= 1),
  h double precision NOT NULL CHECK (h > 0 AND h <= 1),
  person_id uuid,
  name text CONSTRAINT photo_tags_name
    CHECK (char_length(name) BETWEEN 1 AND 200 AND name !~ '[\x01-\x1f\x7f]'),
  unidentified boolean NOT NULL DEFAULT false,
  note text CONSTRAINT photo_tags_note
    CHECK (char_length(note) BETWEEN 1 AND 500 AND note !~ '[\x01-\x1f\x7f]'),
  staff_only boolean NOT NULL,
  version integer NOT NULL CONSTRAINT photo_tags_version_range CHECK (version >= 1),
  updated_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT photo_tags_one_subject
    CHECK ((person_id IS NOT NULL)::integer + (name IS NOT NULL)::integer + unidentified::integer = 1),
  CONSTRAINT photo_tags_inside CHECK (x + w <= 1.0000001 AND y + h <= 1.0000001),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, person_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX photo_tags_file ON public.photo_tags (organization_id, file_id);
CREATE INDEX photo_tags_person ON public.photo_tags (organization_id, person_id)
  WHERE person_id IS NOT NULL;

-- A tag names an agent record, never any other kind.
CREATE FUNCTION public.photo_tags_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.person_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.person_id AND r.kind = 'agent'
  ) THEN
    RAISE EXCEPTION 'A tag names a person, family or organization record.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'photo_tags_agent';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.organization_id, NEW.id, NEW.file_id, NEW.created_at)
       IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.file_id, OLD.created_at) THEN
      RAISE EXCEPTION 'A tag keeps its organization, ID, file and creation time.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'photo_tags_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Each save of a tag is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'photo_tags_version';
    END IF;
    NEW.updated_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER photo_tags_check BEFORE INSERT OR UPDATE ON public.photo_tags
  FOR EACH ROW EXECUTE FUNCTION public.photo_tags_check();
ALTER TABLE public.photo_tags ENABLE ALWAYS TRIGGER photo_tags_check;

CREATE TABLE public.photo_tag_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  tag_id uuid NOT NULL,
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('added', 'changed', 'removed')),
  actor_id uuid REFERENCES public.users (id),
  tag jsonb NOT NULL CHECK (jsonb_typeof(tag) = 'object' AND octet_length(tag::text) <= 8192),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX photo_tag_events_record
  ON public.photo_tag_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.photo_tag_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'photo_tag_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER photo_tag_events_check_new
  BEFORE INSERT ON public.photo_tag_events
  FOR EACH ROW EXECUTE FUNCTION public.photo_tag_events_check_new();
ALTER TABLE public.photo_tag_events ENABLE ALWAYS TRIGGER photo_tag_events_check_new;

CREATE FUNCTION public.photo_tag_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'photo_tag_events_append_only';
END
$$;

CREATE TRIGGER photo_tag_events_append_only
  BEFORE UPDATE OR DELETE ON public.photo_tag_events
  FOR EACH ROW EXECUTE FUNCTION public.photo_tag_events_append_only();
ALTER TABLE public.photo_tag_events ENABLE ALWAYS TRIGGER photo_tag_events_append_only;

CREATE TRIGGER photo_tag_events_no_truncate
  BEFORE TRUNCATE ON public.photo_tag_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.photo_tag_events_append_only();
ALTER TABLE public.photo_tag_events ENABLE ALWAYS TRIGGER photo_tag_events_no_truncate;

-- The public tags on the files of a record: its own files when it is a
-- digital asset public on the site, and those of the public digital assets
-- that represent it. As public_record_files: not hidden, the file not held.
CREATE FUNCTION public.public_photo_tags(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', t.id::text,
           'assetId', a.id::text,
           'fileId', f.id::text,
           'page', t.page,
           'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h,
           'personId', p.id::text,
           'personTitle', p.title,
           'name', t.name,
           'unidentified', CASE WHEN t.unidentified THEN true END,
           'note', CASE WHEN t.unidentified THEN t.note END))
         ORDER BY a.title COLLATE "C", a.created_at, a.id, f.created_at, f.id, t.page NULLS FIRST,
                  t.x, t.y, t.id), '[]'::jsonb)
  FROM public.records a
  JOIN public.stored_files f ON f.organization_id = a.organization_id AND f.record_id = a.id
  JOIN public.photo_tags t ON t.organization_id = f.organization_id AND t.file_id = f.id
  LEFT JOIN public.records p ON p.organization_id = t.organization_id AND p.id = t.person_id
  WHERE a.organization_id = p_org AND a.kind = 'digital_asset'
    AND (a.id = p_record OR a.represents_id = p_record)
    AND public.record_public_on_site(a, p_site)
    AND NOT t.staff_only
    AND (t.person_id IS NULL OR public.record_public_on_site(p, p_site))
    AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                    WHERE h.organization_id = a.organization_id AND h.record_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                    WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                      AND h.change = 'attach' AND h.state <> 'approved')
$$;

-- The public photos an agent public on the site is tagged in, a page at a
-- time (at most 100), newest asset last: the asset, the record it shows
-- when that is public on the site too, the file and the box.
CREATE FUNCTION public.public_photos_of_person(
  p_org uuid, p_site uuid, p_person uuid, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(x.row) ORDER BY x.n), '[]'::jsonb)
  FROM (
    SELECT jsonb_build_object(
             'tagId', t.id::text,
             'assetId', a.id::text,
             'assetTitle', a.title,
             'itemId', CASE WHEN i.id IS NOT NULL AND public.record_public_on_site(i, p_site)
                            THEN i.id::text END,
             'fileId', f.id::text,
             'page', t.page,
             'x', t.x, 'y', t.y, 'w', t.w, 'h', t.h) AS row,
           row_number() OVER (ORDER BY a.title COLLATE "C", a.created_at, a.id, t.id) AS n
    FROM public.records p
    JOIN public.photo_tags t ON t.organization_id = p.organization_id AND t.person_id = p.id
    JOIN public.stored_files f ON f.organization_id = t.organization_id AND f.id = t.file_id
    JOIN public.records a ON a.organization_id = f.organization_id AND a.id = f.record_id
    LEFT JOIN public.records i ON i.organization_id = a.organization_id AND i.id = a.represents_id
    WHERE p.organization_id = p_org AND p.id = p_person AND p.kind = 'agent'
      AND public.record_public_on_site(p, p_site)
      AND public.record_public_on_site(a, p_site)
      AND NOT t.staff_only
      AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                      WHERE h.organization_id = a.organization_id AND h.record_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                      WHERE h.organization_id = f.organization_id AND h.file_id = f.id
                        AND h.change = 'attach' AND h.state <> 'approved')
    ORDER BY n
    OFFSET greatest(p_offset, 0) LIMIT least(greatest(p_limit, 0), 100)
  ) x
$$;
