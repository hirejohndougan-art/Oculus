-- Partner collections (T-216, D-1470): other organizations' records, collected
-- by OAI-PMH with their written permission, for one site's own area. Nothing
-- that is there changes, and nothing here is ever one of the site's records.
--
-- partners: who, where their records are asked for, their written permission
-- (who gave it, when, which document) and whether they are on. The database
-- refuses one that is on without a permission. The rest is how far collecting
-- has got: `next_at` is when it is due (empty while off), `claim` whose turn
-- it is, `run_id` the pass going on, `token` where that pass goes on from,
-- `collected_until` the partner's own time the next pass asks from.
--
-- partner_records: what was collected, by the partner's own identifier. Every
-- row goes with its partner. `seen_run` is the last pass it was in, so a
-- whole pass can tell what is gone at the source.
--
-- partner_events: who added, changed, turned on or off, or removed one. Kept
-- after the partner is gone, by its name then.

CREATE TABLE public.partners (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL,
  name text NOT NULL CONSTRAINT partners_name CHECK (char_length(name) BETWEEN 1 AND 200),
  home_url text NOT NULL CONSTRAINT partners_home
    CHECK (char_length(home_url) <= 2000 AND home_url ~ '^https?://'),
  base_url text NOT NULL CONSTRAINT partners_base
    CHECK (char_length(base_url) <= 2000 AND base_url ~ '^https://'),
  set_spec text CONSTRAINT partners_set CHECK (char_length(set_spec) BETWEEN 1 AND 500),
  about text CONSTRAINT partners_about CHECK (char_length(about) BETWEEN 1 AND 2000),
  credit text NOT NULL CONSTRAINT partners_credit CHECK (char_length(credit) BETWEEN 1 AND 500),
  permission_by text CONSTRAINT partners_permission_by
    CHECK (char_length(permission_by) BETWEEN 1 AND 200),
  permission_on date,
  permission_document text CONSTRAINT partners_permission_document
    CHECK (char_length(permission_document) BETWEEN 1 AND 500),
  permission_record uuid,
  enabled boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CONSTRAINT partners_version CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_at timestamptz,
  claim uuid,
  run_id uuid,
  run_full boolean NOT NULL DEFAULT false,
  run_started text CONSTRAINT partners_run_started CHECK (char_length(run_started) <= 40),
  run_pages integer NOT NULL DEFAULT 0 CONSTRAINT partners_run_pages CHECK (run_pages >= 0),
  token text CONSTRAINT partners_token CHECK (char_length(token) BETWEEN 1 AND 4000),
  collected_until text CONSTRAINT partners_until CHECK (char_length(collected_until) <= 40),
  whole_at timestamptz,
  finished_at timestamptz,
  failures integer NOT NULL DEFAULT 0 CONSTRAINT partners_failures CHECK (failures >= 0),
  problem text CONSTRAINT partners_problem CHECK (problem IN
    ('no_answer', 'not_found', 'server_error', 'not_oai', 'refused', 'busy', 'too_large')),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, site_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT partners_permission_whole CHECK (
    (permission_by IS NULL) = (permission_on IS NULL)
    AND (permission_by IS NULL) = (permission_document IS NULL)
    AND (permission_record IS NULL OR permission_by IS NOT NULL)),
  CONSTRAINT partners_on_needs_permission CHECK (NOT enabled OR permission_by IS NOT NULL),
  CONSTRAINT partners_due_when_on CHECK (enabled = (next_at IS NOT NULL))
);
CREATE INDEX partners_due ON public.partners (next_at) WHERE enabled;

CREATE TABLE public.partner_records (
  organization_id uuid NOT NULL,
  partner_id uuid NOT NULL,
  source_hash text NOT NULL CONSTRAINT partner_records_hash CHECK (source_hash ~ '^[0-9a-f]{64}$'),
  source_id text NOT NULL CONSTRAINT partner_records_source
    CHECK (char_length(source_id) BETWEEN 1 AND 1000),
  title text NOT NULL CONSTRAINT partner_records_title CHECK (char_length(title) BETWEEN 1 AND 500),
  url text CONSTRAINT partner_records_url
    CHECK (char_length(url) <= 2000 AND url ~ '^https?://'),
  details jsonb NOT NULL CONSTRAINT partner_records_details
    CHECK (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 100000),
  words tsvector NOT NULL,
  seen_run uuid NOT NULL,
  collected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, partner_id, source_hash),
  FOREIGN KEY (organization_id, partner_id) REFERENCES public.partners (organization_id, id)
    ON DELETE CASCADE
);
CREATE INDEX partner_records_by_title
  ON public.partner_records (organization_id, partner_id, title, source_hash);
CREATE INDEX partner_records_words ON public.partner_records USING gin (words);

CREATE TABLE public.partner_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL,
  site_id uuid NOT NULL,
  partner_id uuid NOT NULL,
  partner_name text NOT NULL CONSTRAINT partner_events_name
    CHECK (char_length(partner_name) BETWEEN 1 AND 200),
  kind text NOT NULL CONSTRAINT partner_events_kind
    CHECK (kind IN ('added', 'changed', 'turned_on', 'turned_off', 'removed')),
  permission jsonb,
  actor_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (actor_id) REFERENCES public.users (id)
);
CREATE INDEX partner_events_by_site ON public.partner_events (organization_id, site_id, at DESC);

-- What a site's visitors may read of its partners: those that are on, and
-- nothing of the permission or of how collecting goes. SECURITY DEFINER as
-- public_site_places (1173); listed in PUBLIC_READER_FUNCTIONS (roles.ts).
CREATE FUNCTION public.public_partners(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', p.id::text, 'name', p.name, 'home', p.home_url, 'about', p.about,
           'credit', p.credit,
           'records', (SELECT count(*) FROM public.partner_records r
                       WHERE r.organization_id = p.organization_id AND r.partner_id = p.id)))
           ORDER BY lower(p.name), p.id), '[]'::jsonb)
  FROM public.partners p
  WHERE p.organization_id = p_org AND p.site_id = p_site AND p.enabled
$$;

-- One page of their records, of one partner or of all, that hold every word
-- of `p_words` (a text search query made by the caller; none: all of them).
CREATE FUNCTION public.public_partner_records(
  p_org uuid, p_site uuid, p_partner uuid, p_words text, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH found AS (
    SELECT r.partner_id, r.title, r.url, r.details, r.source_hash
    FROM public.partner_records r
    JOIN public.partners p ON p.organization_id = r.organization_id AND p.id = r.partner_id
    WHERE p.organization_id = p_org AND p.site_id = p_site AND p.enabled
      AND (p_partner IS NULL OR p.id = p_partner)
      AND (p_words IS NULL OR r.words @@ to_tsquery('pg_catalog.simple', p_words)))
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM found),
    'records', coalesce((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'partner', f.partner_id::text, 'title', f.title, 'url', f.url,
               'details', f.details)) ORDER BY f.title, f.source_hash)
      FROM (SELECT * FROM found ORDER BY title, source_hash
            LIMIT least(greatest(p_limit, 0), 100) OFFSET greatest(p_offset, 0)) f), '[]'::jsonb))
$$;
