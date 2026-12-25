-- Each of a site's pages, global blocks and exhibits in a row of its own
-- (T-208a, D-1030), live and draft, in place of one JSON document per site,
-- so a site can hold as many as its people want and a save, a publish or a
-- visit reads only what it is about.
--
-- site_page_parts: one row per page, global block or exhibit.
--   live            it as published, or NULL while it never was;
--   draft           it as the site's design draft has it, or NULL when the
--                   draft leaves it as it is live. `next` below means what it
--                   would be with everything published: draft, else live;
--   draft_removed   the draft takes it off the site;
--   *_position      its place in the site's order of its kind;
--   version         raised by 1 by every change of `next` (an edit names the
--                   version it started from, so no one's change is ever
--                   written over unseen); live_version by every publish of it;
--   draft_based_on  the live version its draft started from;
--   check_*         that `live` passed core's checks, by which version of
--                   them, and the mark the public host trusts it by (D-761).
-- The other columns are worked out from the documents by the database, so
-- they can't disagree with them: addresses, names, and every ID named in
-- them (`*_refs`: pages, global blocks, records, media), indexed, so what
-- uses a page or a record is found without reading every page.
--
-- An address is one page's only, over live and draft alike: among what is
-- live, and among what would be. Both keys are checked at the end of each
-- statement, so two pages can swap addresses in one save.
--
-- site_exhibit_pages: which pages an exhibit leads through, live and next,
-- its cover first (position 0): a page is in one exhibit at most.
--
-- site_pages stays, one row per site that ever published: its version and
-- which standard pages it hides (`hidden`). The draft's own row (part
-- `pages` of site_design_drafts) keeps its version and `hidden` the same way.
--
-- What was there is moved, not changed: site_pages_before_1040 keeps every
-- document exactly as it was (nothing reads it), and `whole` says whether
-- the rows give it back exactly. Core has always refused a document with
-- two pages at one address, or one with no ID, so that is false only for
-- one changed by hand. The file runs in one transaction: if it stops
-- partway, nothing of it happened and it can be run again.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

-- Every ID (UUID, version 4) written anywhere in a document, each once.
CREATE FUNCTION public.site_part_ids(p_doc jsonb) RETURNS uuid[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(array_agg(DISTINCT f.m[1]::uuid), '{}'::uuid[])
  FROM regexp_matches(p_doc::text,
         '([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})', 'g') AS f(m)
$$;

CREATE TABLE public.site_page_parts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT site_page_parts_kind CHECK (kind IN ('page', 'global', 'exhibit')),
  live jsonb CHECK (jsonb_typeof(live) = 'object'),
  draft jsonb CHECK (jsonb_typeof(draft) = 'object'),
  draft_removed boolean NOT NULL DEFAULT false,
  live_position integer,
  next_position integer NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  live_version integer NOT NULL DEFAULT 0 CHECK (live_version >= 0),
  draft_based_on integer CHECK (draft_based_on >= 0),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  live_changed_by uuid REFERENCES public.users (id),
  live_changed_at timestamptz,
  check_version text CHECK (check_version ~ '^[0-9a-f]{16,64}$'),
  check_mark text CHECK (check_mark ~ '^[A-Za-z0-9_-]{43}$'),
  live_address text GENERATED ALWAYS AS
    (CASE WHEN kind = 'page' THEN live ->> 'address' END) STORED,
  next_address text GENERATED ALWAYS AS
    (CASE WHEN kind = 'page' AND NOT draft_removed THEN coalesce(draft, live) ->> 'address' END)
    STORED,
  live_name text GENERATED ALWAYS AS
    (CASE WHEN kind = 'global' THEN live ->> 'name' ELSE live ->> 'title' END) STORED,
  next_name text GENERATED ALWAYS AS
    (CASE WHEN kind = 'global' THEN coalesce(draft, live) ->> 'name'
          ELSE coalesce(draft, live) ->> 'title' END) STORED,
  next_global_name text GENERATED ALWAYS AS
    (CASE WHEN kind = 'global' AND NOT draft_removed
          THEN lower((coalesce(draft, live) ->> 'name') COLLATE "C") END) STORED,
  -- A page marked as not ready: publishing leaves it out (T-205b).
  waiting boolean GENERATED ALWAYS AS (coalesce(draft -> 'draft' = 'true'::jsonb, false)) STORED,
  -- A live page still kept the way the builders before today's kept it (S-999).
  live_older boolean GENERATED ALWAYS AS
    (kind = 'page' AND coalesce(NOT live ? 'blueprint', false)) STORED,
  live_print text GENERATED ALWAYS AS (md5(live::text)) STORED,
  live_refs uuid[] GENERATED ALWAYS AS (public.site_part_ids(live)) STORED,
  next_refs uuid[] GENERATED ALWAYS AS
    (public.site_part_ids(CASE WHEN draft_removed THEN NULL ELSE coalesce(draft, live) END)) STORED,
  PRIMARY KEY (organization_id, site_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  -- A row is something live, something drafted, or both.
  CONSTRAINT site_page_parts_something CHECK (live IS NOT NULL OR draft IS NOT NULL),
  CONSTRAINT site_page_parts_live CHECK (
    (live IS NULL) = (live_position IS NULL) AND (live IS NULL) = (live_changed_by IS NULL)
    AND (live IS NULL) = (live_changed_at IS NULL)
    AND (live IS NOT NULL OR (check_version IS NULL AND check_mark IS NULL))),
  CONSTRAINT site_page_parts_draft CHECK (
    NOT (draft_removed AND draft IS NOT NULL) AND (NOT draft_removed OR live IS NOT NULL)
    AND (draft_based_on IS NULL) = (draft IS NULL AND NOT draft_removed)),
  CONSTRAINT site_page_parts_id CHECK (
    coalesce(live ->> 'id' = id::text, true) AND coalesce(draft ->> 'id' = id::text, true))
);

CREATE TABLE public.site_exhibit_pages (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  -- True: as published. False: as it would be with everything published.
  live boolean NOT NULL,
  page_id uuid NOT NULL,
  exhibit_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  PRIMARY KEY (organization_id, site_id, live, page_id),
  CONSTRAINT site_exhibit_pages_place UNIQUE (organization_id, site_id, live, exhibit_id, position),
  FOREIGN KEY (organization_id, site_id, page_id)
    REFERENCES public.site_page_parts (organization_id, site_id, id),
  FOREIGN KEY (organization_id, site_id, exhibit_id)
    REFERENCES public.site_page_parts (organization_id, site_id, id)
);

-- A site's pages as one document again, live or next, in the site's order:
-- `{ pages, globals?, exhibits?, hidden? }` as core's validateSitePages
-- reads it. For what must see them all at once; nothing a visitor's page
-- or a single save reads.
CREATE FUNCTION public.site_pages_whole(p_org uuid, p_site uuid, p_live boolean)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH parts AS (
    SELECT s.id, s.kind,
           CASE WHEN p_live THEN s.live ELSE coalesce(s.draft, s.live) END AS doc,
           CASE WHEN p_live THEN s.live_position ELSE s.next_position END AS place
    FROM public.site_page_parts s
    WHERE s.organization_id = p_org AND s.site_id = p_site
      AND CASE WHEN p_live THEN s.live IS NOT NULL ELSE NOT s.draft_removed END
  )
  SELECT jsonb_build_object('pages', (
           SELECT coalesce(jsonb_agg(p.doc ORDER BY p.place, p.id), '[]'::jsonb)
           FROM parts p WHERE p.kind = 'page'))
    || coalesce((SELECT jsonb_build_object('globals', jsonb_agg(p.doc ORDER BY p.place, p.id))
                 FROM parts p WHERE p.kind = 'global' HAVING count(*) > 0), '{}'::jsonb)
    || coalesce((SELECT jsonb_build_object('exhibits', jsonb_agg(
                          p.doc || jsonb_build_object(
                            'coverPageId', m.ids -> 0,
                            'pageIds', coalesce(m.ids - 0, '[]'::jsonb))
                          ORDER BY p.place, p.id))
                 FROM parts p
                 LEFT JOIN LATERAL (
                   SELECT jsonb_agg(e.page_id ORDER BY e.position) AS ids
                   FROM public.site_exhibit_pages e
                   WHERE e.organization_id = p_org AND e.site_id = p_site
                     AND e.live = p_live AND e.exhibit_id = p.id) m ON true
                 WHERE p.kind = 'exhibit' HAVING count(*) > 0), '{}'::jsonb)
    || coalesce((SELECT jsonb_build_object('hidden', h.hidden)
                 FROM (SELECT CASE WHEN p_live THEN
                         (SELECT sp.pages -> 'hidden' FROM public.site_pages sp
                          WHERE sp.organization_id = p_org AND sp.site_id = p_site)
                       ELSE
                         -- No draft: next is what is live.
                         (SELECT CASE WHEN d.part IS NULL THEN sp.pages -> 'hidden'
                                      ELSE d.document -> 'hidden' END
                          FROM public.sites s
                          LEFT JOIN public.site_pages sp
                            ON sp.organization_id = s.organization_id AND sp.site_id = s.id
                          LEFT JOIN public.site_design_drafts d
                            ON d.organization_id = s.organization_id AND d.site_id = s.id
                           AND d.part = 'pages'
                          WHERE s.organization_id = p_org AND s.id = p_site)
                       END AS hidden) h
                 WHERE h.hidden IS NOT NULL), '{}'::jsonb)
$$;

-- ---------------------------------------------------------------------------
-- Moving what is there.

CREATE TABLE public.site_pages_before_1040 (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  live boolean NOT NULL,
  document jsonb NOT NULL,
  whole boolean,
  PRIMARY KEY (organization_id, site_id, live)
);

INSERT INTO public.site_pages_before_1040 (organization_id, site_id, live, document)
SELECT organization_id, site_id, true, pages FROM public.site_pages
UNION ALL
SELECT organization_id, site_id, false, document FROM public.site_design_drafts WHERE part = 'pages';

-- Each page, global block and exhibit of those documents, once: one with an
-- ID, and not an address or a global block's name an earlier one has.
CREATE TEMPORARY TABLE moving ON COMMIT DROP AS
WITH each AS (
  SELECT b.organization_id, b.site_id, b.live, k.kind, k.nth, e.doc, e.place::integer AS place,
         CASE k.kind WHEN 'page' THEN e.doc ->> 'address'
                     WHEN 'global' THEN lower((e.doc ->> 'name') COLLATE "C") END AS single
  FROM public.site_pages_before_1040 b
  CROSS JOIN (VALUES ('page', 'pages', 1), ('global', 'globals', 2), ('exhibit', 'exhibits', 3))
    AS k(kind, list, nth)
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(b.document -> k.list) = 'array' THEN b.document -> k.list
         ELSE '[]'::jsonb END) WITH ORDINALITY AS e(doc, place)
  WHERE jsonb_typeof(e.doc) = 'object' AND jsonb_typeof(e.doc -> 'id') = 'string'
    AND e.doc ->> 'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
), numbered AS (
  SELECT each.*,
         row_number() OVER (PARTITION BY organization_id, site_id, live, doc ->> 'id'
                            ORDER BY nth, place) AS same_id,
         row_number() OVER (PARTITION BY organization_id, site_id, live, kind, single
                            ORDER BY place) AS same_single
  FROM each
)
SELECT organization_id, site_id, live, kind, place, (doc ->> 'id')::uuid AS id, doc,
       CASE WHEN kind = 'exhibit' THEN doc - 'coverPageId' - 'pageIds' ELSE doc END AS own
FROM numbered
WHERE same_id = 1 AND (single IS NULL OR same_single = 1);

-- An ID that is one kind live and another in the draft: the live one's.
DELETE FROM moving d USING moving l
WHERE NOT d.live AND l.live AND d.organization_id = l.organization_id AND d.site_id = l.site_id
  AND d.id = l.id AND d.kind <> l.kind;

INSERT INTO public.site_page_parts
  (organization_id, site_id, id, kind, live, draft, draft_removed, live_position, next_position,
   version, live_version, draft_based_on, changed_by, changed_at, live_changed_by, live_changed_at)
SELECT p.organization_id, p.site_id, p.id, p.kind, p.live, p.draft, p.removed,
       p.live_place, p.next_place, 1, CASE WHEN p.live IS NULL THEN 0 ELSE 1 END,
       CASE WHEN p.draft IS NULL AND NOT p.removed THEN NULL WHEN p.live IS NULL THEN 0 ELSE 1 END,
       CASE WHEN p.draft IS NULL AND NOT p.removed THEN sp.changed_by ELSE d.changed_by END,
       CASE WHEN p.draft IS NULL AND NOT p.removed THEN sp.changed_at ELSE d.changed_at END,
       CASE WHEN p.live IS NOT NULL THEN sp.changed_by END,
       CASE WHEN p.live IS NOT NULL THEN sp.changed_at END
FROM (
  SELECT coalesce(l.organization_id, n.organization_id) AS organization_id,
         coalesce(l.site_id, n.site_id) AS site_id, coalesce(l.id, n.id) AS id,
         coalesce(l.kind, n.kind) AS kind, l.own AS live,
         -- An exhibit whose pages differ is drafted even when nothing else of it does.
         CASE WHEN n.id IS NOT NULL AND n.doc IS DISTINCT FROM l.doc THEN n.own END AS draft,
         n.id IS NULL AND EXISTS (
           SELECT 1 FROM public.site_pages_before_1040 b
           WHERE b.organization_id = l.organization_id AND b.site_id = l.site_id
             AND NOT b.live) AS removed,
         l.place AS live_place, coalesce(n.place, l.place) AS next_place
  FROM (SELECT * FROM moving WHERE live) l
  FULL JOIN (SELECT * FROM moving WHERE NOT live) n
    ON n.organization_id = l.organization_id AND n.site_id = l.site_id AND n.id = l.id
) p
LEFT JOIN public.site_pages sp
  ON sp.organization_id = p.organization_id AND sp.site_id = p.site_id
LEFT JOIN public.site_design_drafts d
  ON d.organization_id = p.organization_id AND d.site_id = p.site_id AND d.part = 'pages';

-- An exhibit's cover and pages, in order; with no draft, next is what is live.
INSERT INTO public.site_exhibit_pages
  (organization_id, site_id, live, page_id, exhibit_id, position)
SELECT DISTINCT ON (m.organization_id, m.site_id, a.live, o.page)
       m.organization_id, m.site_id, a.live, o.page::uuid, m.id, (o.place - 1)::integer
FROM moving m
CROSS JOIN (VALUES (true), (false)) AS a(live)
CROSS JOIN LATERAL jsonb_array_elements_text(
  jsonb_build_array(m.doc -> 'coverPageId')
  || CASE WHEN jsonb_typeof(m.doc -> 'pageIds') = 'array' THEN m.doc -> 'pageIds'
          ELSE '[]'::jsonb END) WITH ORDINALITY AS o(page, place)
WHERE m.kind = 'exhibit'
  AND (m.live = a.live
       OR (m.live AND NOT EXISTS (
             SELECT 1 FROM public.site_pages_before_1040 b
             WHERE b.organization_id = m.organization_id AND b.site_id = m.site_id
               AND NOT b.live)))
  AND EXISTS (SELECT 1 FROM moving g
              WHERE g.organization_id = m.organization_id AND g.site_id = m.site_id
                AND g.live = m.live AND g.kind = 'page' AND g.id::text = o.page)
ORDER BY m.organization_id, m.site_id, a.live, o.page, m.place, o.place;

-- What is left in the two documents: which standard pages are hidden. Their
-- versions, and who changed them and when, stay as they were.
ALTER TABLE public.site_pages DISABLE TRIGGER site_pages_step;
UPDATE public.site_pages
SET pages = CASE WHEN pages ? 'hidden' THEN jsonb_build_object('hidden', pages -> 'hidden')
                 ELSE '{}'::jsonb END;
ALTER TABLE public.site_pages ENABLE ALWAYS TRIGGER site_pages_step;
ALTER TABLE public.site_design_drafts DISABLE TRIGGER site_design_drafts_step;
UPDATE public.site_design_drafts
SET document = CASE WHEN document ? 'hidden' THEN jsonb_build_object('hidden', document -> 'hidden')
                    ELSE '{}'::jsonb END
WHERE part = 'pages';
ALTER TABLE public.site_design_drafts ENABLE ALWAYS TRIGGER site_design_drafts_step;

UPDATE public.site_pages_before_1040 b
SET whole = (b.document = public.site_pages_whole(b.organization_id, b.site_id, b.live));

DO $$
DECLARE
  odd record;
BEGIN
  FOR odd IN SELECT site_id, live FROM public.site_pages_before_1040 WHERE NOT whole LOOP
    RAISE WARNING 'The % pages of site % held something Oculus never accepts, which could not be moved; site_pages_before_1040 keeps them as they were.',
      CASE WHEN odd.live THEN 'live' ELSE 'draft' END, odd.site_id;
  END LOOP;
END
$$;

-- The marks of a page's checks are on its row now; the background job
-- checks each again, and until then the public host checks it as it is read.
DELETE FROM public.site_checks WHERE part = 'pages';

ALTER TABLE public.site_page_parts
  ADD CONSTRAINT site_page_parts_live_address
    UNIQUE (organization_id, site_id, live_address) DEFERRABLE INITIALLY IMMEDIATE,
  ADD CONSTRAINT site_page_parts_next_address
    UNIQUE (organization_id, site_id, next_address) DEFERRABLE INITIALLY IMMEDIATE,
  ADD CONSTRAINT site_page_parts_global_name
    UNIQUE (organization_id, site_id, next_global_name) DEFERRABLE INITIALLY IMMEDIATE;
CREATE INDEX site_page_parts_live_refs ON public.site_page_parts USING gin (live_refs);
CREATE INDEX site_page_parts_next_refs ON public.site_page_parts USING gin (next_refs);
CREATE INDEX site_page_parts_changed ON public.site_page_parts (organization_id, site_id)
  WHERE draft IS NOT NULL OR draft_removed;
CREATE INDEX site_page_parts_older ON public.site_page_parts (organization_id, site_id)
  WHERE live_older;
CREATE INDEX site_exhibit_pages_page
  ON public.site_exhibit_pages (organization_id, site_id, page_id);

-- ---------------------------------------------------------------------------
-- What a row's changes must be.

CREATE FUNCTION public.site_page_parts_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  live_moved boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 OR NEW.live_version <> (CASE WHEN NEW.live IS NULL THEN 0 ELSE 1 END) THEN
      RAISE EXCEPTION 'A new page, global block or exhibit is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_page_parts_version';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id
     OR NEW.id <> OLD.id OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'A page, global block or exhibit keeps its site and ID.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_page_parts_identity';
  END IF;
  -- What it would be with everything published: a change of it is the next version.
  IF NEW.version NOT IN (OLD.version, OLD.version + 1)
     OR (NEW.version = OLD.version
         AND (NEW.draft_removed <> OLD.draft_removed
              OR coalesce(NEW.draft, NEW.live) IS DISTINCT FROM coalesce(OLD.draft, OLD.live))) THEN
    RAISE EXCEPTION 'Every change of a page, global block or exhibit is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_page_parts_version';
  END IF;
  live_moved := NEW.live IS DISTINCT FROM OLD.live;
  IF NEW.live_version NOT IN (OLD.live_version, OLD.live_version + 1)
     OR (live_moved AND NEW.live_version = OLD.live_version) THEN
    RAISE EXCEPTION 'Every change of what is live is its next live version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_page_parts_live_version';
  END IF;
  -- A mark is of what was checked: it goes when that changes, unless a new one comes with it.
  IF live_moved AND NEW.check_mark IS NOT DISTINCT FROM OLD.check_mark THEN
    NEW.check_version := NULL;
    NEW.check_mark := NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_page_parts_step BEFORE INSERT OR UPDATE ON public.site_page_parts
  FOR EACH ROW EXECUTE FUNCTION public.site_page_parts_step();
ALTER TABLE public.site_page_parts ENABLE ALWAYS TRIGGER site_page_parts_step;

-- ---------------------------------------------------------------------------
-- The day each page last changed (0596): by what the page draws, its own
-- content, the global blocks it places and its exhibit, never the whole
-- site's. The days already kept stay: each print is taken over in the new
-- form where it still was the page's.

CREATE FUNCTION public.site_page_prints(p_org uuid, p_site uuid)
RETURNS TABLE (id uuid, print text)
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH exhibits AS (
    SELECT e.id, md5(e.live_print || '|' || string_agg(
             concat_ws(':', x.position, p.id, p.live_address, p.live_name), '|'
             ORDER BY x.position)) AS print
    FROM public.site_page_parts e
    JOIN public.site_exhibit_pages x
      ON x.organization_id = e.organization_id AND x.site_id = e.site_id AND x.live
     AND x.exhibit_id = e.id
    JOIN public.site_page_parts p
      ON p.organization_id = x.organization_id AND p.site_id = x.site_id AND p.id = x.page_id
    WHERE e.organization_id = p_org AND e.site_id = p_site AND e.kind = 'exhibit'
      AND e.live IS NOT NULL
    GROUP BY e.id, e.live_print
  ), placed AS (
    SELECT p.id, string_agg(g.live_print, '|' ORDER BY g.id) AS print
    FROM public.site_page_parts g
    JOIN public.site_page_parts p
      ON p.organization_id = p_org AND p.site_id = p_site AND p.kind = 'page'
     AND p.live_refs @> ARRAY[g.id]
    WHERE g.organization_id = p_org AND g.site_id = p_site AND g.kind = 'global'
      AND g.live IS NOT NULL
    GROUP BY p.id
  )
  SELECT p.id, encode(sha256(convert_to(concat_ws('|', p.live_print, coalesce(placed.print, ''),
                                                  coalesce(exhibits.print, '')), 'UTF8')), 'hex')
  FROM public.site_page_parts p
  LEFT JOIN placed ON placed.id = p.id
  LEFT JOIN public.site_exhibit_pages x
    ON x.organization_id = p_org AND x.site_id = p_site AND x.live AND x.page_id = p.id
  LEFT JOIN exhibits ON exhibits.id = x.exhibit_id
  WHERE p.organization_id = p_org AND p.site_id = p_site AND p.kind = 'page'
    AND p.live IS NOT NULL AND p.live_address IS NOT NULL
$$;

UPDATE public.sitemap_days d
SET fingerprint = n.print
FROM public.site_pages_before_1040 b
CROSS JOIN LATERAL public.site_page_prints(b.organization_id, b.site_id) AS n
JOIN public.site_page_parts p ON p.id = n.id
WHERE b.live AND p.organization_id = b.organization_id AND p.site_id = b.site_id
  AND d.organization_id = b.organization_id AND d.site_id = b.site_id
  AND d.item_kind = 'page' AND d.item_id = n.id
  AND d.fingerprint = encode(sha256(convert_to(p.live::text || '|'
        || coalesce(b.document -> 'globals', 'null'::jsonb)::text || '|'
        || coalesce(b.document -> 'exhibits', 'null'::jsonb)::text, 'UTF8')), 'hex');

-- ---------------------------------------------------------------------------
-- The public reads (D-080), from the rows. They return what they did.

CREATE OR REPLACE FUNCTION public.public_site_look(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'siteName', s.name,
    'theme', t.theme,
    'adjustments', st.adjustments,
    'logo', CASE WHEN l.site_id IS NULL THEN NULL ELSE jsonb_build_object(
      'sha256', l.sha256,
      'size', l.byte_size,
      'mediaType', l.media_type,
      'width', l.width,
      'height', l.height,
      'description', l.description,
      'version', l.version,
      'scanState', fs.state,
      'scanFailure', fs.failure,
      'scanQueued', fs.next_attempt_at IS NOT NULL,
      'rescanRequested', fs.rescan_requested_at IS NOT NULL,
      'released', fs.released_at IS NOT NULL) END,
    'menus', sm.menus,
    'headerFooter', hf.document,
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
             ELSE '[]'::jsonb END) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'hiddenPages', CASE WHEN jsonb_typeof(sp.pages -> 'hidden') = 'array' THEN sp.pages -> 'hidden'
                        ELSE '[]'::jsonb END,
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = s.organization_id
        AND public.record_public_on_site(r, s.id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(
            jsonb_build_array(coalesce(sm.menus, '{}'::jsonb), coalesce(hf.document, '{}'::jsonb)),
            'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')))
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  CROSS JOIN LATERAL (SELECT public.site_pages_whole(s.organization_id, s.id, true) AS pages) sp
  LEFT JOIN public.site_header_footers hf
    ON hf.organization_id = s.organization_id AND hf.site_id = s.id
  WHERE s.organization_id = p_org AND s.id = p_site
$$;

CREATE OR REPLACE FUNCTION public.public_site_page(p_org uuid, p_site uuid, p_address text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH live AS (
    SELECT p_org AS organization_id, p_site AS site_id, sp.whole -> 'pages' AS pages,
           coalesce(sp.whole -> 'globals', '[]'::jsonb) AS globals,
           coalesce(sp.whole -> 'exhibits', '[]'::jsonb) AS exhibits
    FROM (SELECT public.site_pages_whole(p_org, p_site, true) AS whole) sp
  ),
  wanted AS (
    SELECT live.organization_id, live.site_id, live.globals, p.value AS page
    FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
    WHERE p.value ->> 'address' = p_address
    LIMIT 1
  ),
  placed AS (
    SELECT g.value AS global
    FROM wanted w CROSS JOIN LATERAL jsonb_array_elements(w.globals) AS g(value)
    WHERE jsonb_typeof(g.value -> 'id') = 'string'
      AND g.value ->> 'id' IN (
        SELECT b.value ->> 'globalId'
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(w.page -> 'blocks') = 'array' THEN w.page -> 'blocks'
               ELSE '[]'::jsonb END) AS b(value)
        WHERE b.value ->> 'type' = 'global'
          AND jsonb_typeof(b.value -> 'globalId') = 'string'
        UNION
        SELECT w.page #>> '{popup,globalId}'
        WHERE jsonb_typeof(w.page #> '{popup,globalId}') = 'string'
        UNION
        -- A builder page's global widgets (T-131d): anywhere in its layout.
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.layout.**.settings.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string'
        UNION
        -- A page of Blueprint's editor (T-199d): in a block it kept whole.
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.blueprint.**.settings.block.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string')
  )
  SELECT jsonb_build_object(
    'page', w.page,
    -- The marks of the checks the page, the global blocks and its exhibit passed.
    'checks', (
      SELECT coalesce(jsonb_agg(jsonb_build_array(c.check_version, c.check_mark)), '[]'::jsonb)
      FROM public.site_page_parts c
      WHERE c.organization_id = p_org AND c.site_id = p_site AND c.check_mark IS NOT NULL
        AND (c.id::text = w.page ->> 'id' OR c.kind <> 'page')),
    'globals', (SELECT coalesce(jsonb_object_agg(placed.global ->> 'id', placed.global), '{}'::jsonb)
                FROM placed),
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'pages', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'title', p.value ->> 'title',
               'address', p.value ->> 'address') ORDER BY p.n), '[]'::jsonb)
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages)
             WITH ORDINALITY AS p(value, n)
      WHERE jsonb_typeof(p.value -> 'title') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = w.organization_id
        AND public.record_public_on_site(r, w.site_id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(w.page, 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string'
          UNION
          SELECT v #>> '{}'
          FROM placed CROSS JOIN LATERAL jsonb_path_query(placed.global, 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')),
    'exhibit', (
      SELECT jsonb_build_object(
        'exhibit', e.value,
        'parts', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'id', p.value ->> 'id',
                   'title', p.value ->> 'title',
                   'address', p.value ->> 'address') ORDER BY o.n), '[]'::jsonb)
          FROM jsonb_array_elements(
                 jsonb_build_array(e.value -> 'coverPageId')
                 || CASE WHEN jsonb_typeof(e.value -> 'pageIds') = 'array'
                         THEN e.value -> 'pageIds' ELSE '[]'::jsonb END)
               WITH ORDINALITY AS o(id, n)
          JOIN live l2 ON true
          CROSS JOIN LATERAL jsonb_array_elements(l2.pages) AS p(value)
          WHERE jsonb_typeof(o.id) = 'string'
            AND p.value ->> 'id' = o.id #>> '{}'
            AND jsonb_typeof(p.value -> 'title') = 'string'
            AND jsonb_typeof(p.value -> 'address') = 'string'))
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.exhibits) AS e(value)
      WHERE jsonb_typeof(e.value) = 'object'
        AND (e.value ->> 'coverPageId' = w.page ->> 'id'
             OR (jsonb_typeof(e.value -> 'pageIds') = 'array'
                 AND e.value -> 'pageIds' @> jsonb_build_array(w.page ->> 'id')))
      LIMIT 1))
  FROM wanted w
$$;
