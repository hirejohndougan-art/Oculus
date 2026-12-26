-- A preview link that expires (T-207l, D-1080): it shows an exhibit as it
-- would be with its draft published, to anyone who has the address, until
-- its end date or until it is turned off.
--
-- exhibit_previews: one row a link. Its secret is never stored, only its
-- SHA-256, so this table can't be used to open an exhibit. A link ends at
-- most 30 days after it was made and may be turned off once; nothing else
-- of it ever changes, and none is deleted. One at a time for an exhibit:
-- making another turns the one before off. `exhibit_id` isn't a foreign key,
-- so an exhibit can still be thrown away; its links then show nothing.
--
-- The public reader still reads no table (D-080). It opens a link through
-- two SECURITY DEFINER functions (D-064, listed in roles.ts), each given the
-- secret's hash and answering nothing for one that is unknown, ended or
-- turned off, or another site's:
--
-- public_exhibit_preview(org, site, hash, address): the exhibit's page at
--   that address (NULL: its main page) in the same shape as
--   public_site_page, so it is drawn by the same code: the exhibit and its
--   own pages as their drafts have them, everything else as visitors see it
--   now. A page of the site or of another exhibit that isn't live is never
--   named, a global block is the published one, and a record that isn't
--   public on the site stays out. A page still marked as a draft is left
--   out, as publishing would leave it; with the main page marked so there
--   is nothing to show.
-- public_exhibit_preview_records(org, site, hash, ids): as 1080's
--   public_site_borrowed_records, for what the exhibit's draft names.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.exhibit_previews (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  exhibit_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, site_id, id),
  CONSTRAINT exhibit_previews_token_unique UNIQUE (token_hash),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT exhibit_previews_lifetime
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days'),
  CONSTRAINT exhibit_previews_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX exhibit_previews_one
  ON public.exhibit_previews (organization_id, site_id, exhibit_id) WHERE revoked_at IS NULL;

CREATE FUNCTION public.exhibit_previews_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'A preview link is never deleted: turn it off instead.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'exhibit_previews_kept';
  END IF;
  IF OLD.revoked_at IS NOT NULL
     OR (NEW.organization_id, NEW.site_id, NEW.id, NEW.exhibit_id, NEW.token_hash,
         NEW.created_by, NEW.created_at, NEW.expires_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.site_id, OLD.id, OLD.exhibit_id, OLD.token_hash,
         OLD.created_by, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'A preview link never changes, except to be turned off once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'exhibit_previews_kept';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER exhibit_previews_guard BEFORE UPDATE OR DELETE ON public.exhibit_previews
  FOR EACH ROW EXECUTE FUNCTION public.exhibit_previews_guard();
CREATE TRIGGER exhibit_previews_no_truncate BEFORE TRUNCATE ON public.exhibit_previews
  FOR EACH STATEMENT EXECUTE FUNCTION public.exhibit_previews_guard();
ALTER TABLE public.exhibit_previews ENABLE ALWAYS TRIGGER exhibit_previews_guard;
ALTER TABLE public.exhibit_previews ENABLE ALWAYS TRIGGER exhibit_previews_no_truncate;

CREATE FUNCTION public.public_exhibit_preview(p_org uuid, p_site uuid, p_hash text, p_address text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH shown AS (
    SELECT e.id, coalesce(e.draft, e.live) AS exhibit, e.next_refs AS refs, l.expires_at
    FROM public.exhibit_previews l
    JOIN public.site_page_parts e
      ON e.organization_id = p_org AND e.site_id = p_site AND e.id = l.exhibit_id
    WHERE l.token_hash = p_hash AND l.organization_id = p_org AND l.site_id = p_site
      AND l.revoked_at IS NULL AND l.expires_at > clock_timestamp()
      AND e.kind = 'exhibit' AND NOT e.draft_removed
  ),
  -- Its pages as they would be, but for those still marked as drafts.
  own AS (
    SELECT p.id, coalesce(p.draft, p.live) AS page, p.next_address AS address,
           p.next_name AS name, p.next_refs AS refs, x.position
    FROM shown s
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = p_site AND NOT x.live AND x.exhibit_id = s.id
    JOIN public.site_page_parts p
      ON p.organization_id = p_org AND p.site_id = p_site AND p.id = x.page_id
    WHERE p.kind = 'page' AND NOT p.draft_removed AND NOT p.waiting
  ),
  wanted AS (
    SELECT o.* FROM own o
    WHERE EXISTS (SELECT 1 FROM own c WHERE c.position = 0)
      AND CASE WHEN p_address IS NULL THEN o.position = 0 ELSE o.address = p_address END
  ),
  -- The published global blocks it places, found as public_site_page finds them.
  placed AS (
    SELECT g.id, g.live AS global, g.live_refs AS refs
    FROM wanted w
    JOIN public.site_page_parts g
      ON g.organization_id = p_org AND g.site_id = p_site AND g.id = ANY (w.refs)
    WHERE g.kind = 'global' AND g.live IS NOT NULL
      AND g.id::text IN (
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
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.layout.**.settings.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string'
        UNION
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.blueprint.**.settings.block.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string')
  ),
  named AS (
    SELECT array(SELECT DISTINCT i.id
                 FROM (SELECT unnest(w.refs) AS id FROM wanted w
                       UNION ALL
                       SELECT unnest(placed.refs) FROM placed) i) AS ids
  ),
  -- What a link may lead to: the exhibit's own pages, and what is live of the rest.
  reach AS (
    SELECT o.id, o.address, o.name FROM own o
    UNION ALL
    SELECT p.id, p.live_address, p.live_name
    FROM public.site_page_parts p
    WHERE p.organization_id = p_org AND p.site_id = p_site AND p.live_address IS NOT NULL
      -- One this exhibit has, or takes off, is only ever as its draft has it.
      AND NOT EXISTS (
        SELECT 1 FROM shown s
        JOIN public.site_exhibit_pages x
          ON x.organization_id = p_org AND x.site_id = p_site AND x.exhibit_id = s.id
        WHERE x.page_id = p.id)
      AND (p.id = ANY ((SELECT named.ids FROM named)::uuid[])
           OR p.id = ANY ((SELECT s.refs FROM shown s)::uuid[])
           OR p.live_address = ANY (array(
             SELECT array_to_string((string_to_array(w.address, '/'))[1:n], '/')
             FROM wanted w,
                  generate_series(2, cardinality(string_to_array(w.address, '/')) - 1) AS n)))
  )
  SELECT jsonb_build_object(
    'page', w.page,
    -- Nothing of a draft has a mark of the checks: the public host checks it as it is read.
    'checks', '[]'::jsonb,
    'expiresAt', to_char(s.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'globals', (SELECT coalesce(jsonb_object_agg(placed.id, placed.global), '{}'::jsonb)
                FROM placed),
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(r.id, r.address), '{}'::jsonb)
      FROM reach r WHERE r.id = ANY ((SELECT named.ids FROM named)::uuid[])),
    'pages', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('title', r.name, 'address', r.address)
                                ORDER BY r.address), '[]'::jsonb)
      FROM reach r
      WHERE r.address = ANY (array(
        SELECT array_to_string((string_to_array(w.address, '/'))[1:n], '/')
        FROM generate_series(2, cardinality(string_to_array(w.address, '/')) - 1) AS n))),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = p_org AND r.id = ANY ((SELECT named.ids FROM named)::uuid[])
        AND public.record_public_on_site(r, p_site)),
    'exhibit', jsonb_build_object(
      'exhibit', s.exhibit,
      'own', CASE WHEN s.exhibit ? 'header' THEN jsonb_build_object(
        'exhibit', s.exhibit,
        'checks', '[]'::jsonb,
        'cover', (SELECT jsonb_build_object('title', c.name, 'address', c.address)
                  FROM own c WHERE c.position = 0),
        'pageAddresses', (
          SELECT coalesce(jsonb_object_agg(r.id, r.address), '{}'::jsonb)
          FROM reach r WHERE r.id = ANY (s.refs)),
        'publicRecords', (
          SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
          FROM public.records r
          WHERE r.organization_id = p_org AND r.id = ANY (s.refs)
            AND public.record_public_on_site(r, p_site))) END,
      'at', (SELECT count(*) FROM own o WHERE o.position < w.position),
      'of', (SELECT count(*) - 1 FROM own),
      'parts', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.name,
                                                     'address', p.address)
                                  ORDER BY p.position), '[]'::jsonb)
        FROM (
          SELECT o.id, o.name, o.address, o.position FROM own o
          WHERE w.position = 0 OR o.position = 0
          UNION
          (SELECT o.id, o.name, o.address, o.position FROM own o
           WHERE o.position < w.position ORDER BY o.position DESC LIMIT 1)
          UNION
          (SELECT o.id, o.name, o.address, o.position FROM own o
           WHERE o.position > w.position ORDER BY o.position LIMIT 1)) p)))
  FROM wanted w CROSS JOIN shown s
$$;

CREATE FUNCTION public.public_exhibit_preview_records(
  p_org uuid, p_site uuid, p_hash text, p_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH shown AS (
    SELECT l.exhibit_id AS id
    FROM public.exhibit_previews l
    JOIN public.site_page_parts e
      ON e.organization_id = p_org AND e.site_id = p_site AND e.id = l.exhibit_id
    WHERE l.token_hash = p_hash AND l.organization_id = p_org AND l.site_id = p_site
      AND l.revoked_at IS NULL AND l.expires_at > clock_timestamp()
      AND e.kind = 'exhibit' AND NOT e.draft_removed
  ),
  own AS (
    SELECT p.next_refs AS refs
    FROM shown s
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = p_site AND NOT x.live AND x.exhibit_id = s.id
    JOIN public.site_page_parts p
      ON p.organization_id = p_org AND p.site_id = p_site AND p.id = x.page_id
    WHERE p.kind = 'page' AND NOT p.draft_removed AND NOT p.waiting
  ),
  places AS (
    SELECT own.refs FROM own
    UNION ALL
    SELECT e.next_refs FROM shown s
    JOIN public.site_page_parts e
      ON e.organization_id = p_org AND e.site_id = p_site AND e.id = s.id
    UNION ALL
    SELECT g.live_refs FROM own
    JOIN public.site_page_parts g
      ON g.organization_id = p_org AND g.site_id = p_site AND g.id = ANY (own.refs)
    WHERE g.kind = 'global' AND g.live IS NOT NULL
  )
  SELECT coalesce(jsonb_object_agg(r.id, r.site_id), '{}'::jsonb)
  FROM public.records r
  WHERE r.organization_id = p_org AND r.id = ANY (p_ids)
    AND r.site_id IS NOT NULL AND r.site_id <> p_site
    AND EXISTS (SELECT 1 FROM places WHERE places.refs @> ARRAY[r.id])
    AND NOT public.record_public_on_site(r, p_site)
    AND public.record_public_on_site(r, r.site_id)
$$;
