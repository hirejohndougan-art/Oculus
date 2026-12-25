-- Visitor analytics, heatmaps and Google Analytics (T-203, D-970). Numbered
-- from T-203's own range (0980 to 0989).
--
-- site_insights: a site's choices. Nothing is counted until `counting` is
-- turned on. `google_id` is the site's own Google Analytics measurement ID,
-- beside the one every site shares (organization_google_analytics).
--
-- insight_visits: one row per visitor, site and day. The visitor is a keyed
-- hash of a random ID in a cookie on that site only: no name, address, IP
-- address or user agent is kept, and no row says which pages one visitor saw
-- beyond the first of the day.
--
-- insight_counts: totals per site, day, page and what was opened or sent.
-- insight_spots: clicks per spot (a 40 by 40 grid on the part clicked), and
-- how far down a page views got (part 'scroll', y 1 to 10), for one layout
-- of a page: a changed page starts a new map. Neither holds a visitor.

CREATE TABLE public.organization_google_analytics (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id),
  google_id text CONSTRAINT organization_google_analytics_id
    CHECK (google_id ~ '^G-[A-Z0-9]{4,20}$'),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.site_insights (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  counting boolean NOT NULL,
  heatmaps boolean NOT NULL,
  -- 'notice': counted unless they decline; 'ask': only once they accept.
  notice text NOT NULL CONSTRAINT site_insights_notice CHECK (notice IN ('notice', 'ask')),
  -- The site's own words for the notice; NULL for Oculus's, in the visitor's language.
  words text CONSTRAINT site_insights_words
    CHECK (char_length(words) BETWEEN 1 AND 600 AND words !~ '[[:cntrl:]]'),
  keep_days integer NOT NULL CONSTRAINT site_insights_keep CHECK (keep_days IN (90, 180, 400, 800)),
  google_id text CONSTRAINT site_insights_google CHECK (google_id ~ '^G-[A-Z0-9]{4,20}$'),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.insight_visits (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  day date NOT NULL,
  visitor text NOT NULL CONSTRAINT insight_visits_visitor CHECK (visitor ~ '^[0-9a-f]{32}$'),
  is_new boolean NOT NULL,
  device smallint NOT NULL CONSTRAINT insight_visits_device CHECK (device BETWEEN 0 AND 2),
  source text NOT NULL CONSTRAINT insight_visits_source
    CHECK (char_length(source) <= 100 AND source !~ '[[:cntrl:]]'),
  campaign text NOT NULL CONSTRAINT insight_visits_campaign
    CHECK (char_length(campaign) <= 100 AND campaign !~ '[[:cntrl:]]'),
  entry text NOT NULL CONSTRAINT insight_visits_entry
    CHECK (char_length(entry) <= 200 AND entry !~ '[[:cntrl:]]'),
  views integer NOT NULL CONSTRAINT insight_visits_views CHECK (views > 0),
  PRIMARY KEY (organization_id, site_id, day, visitor),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.insight_counts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  day date NOT NULL,
  kind text NOT NULL CONSTRAINT insight_counts_kind
    CHECK (kind IN ('view', 'page', 'button', 'file', 'out', 'email', 'phone', 'form')),
  page text NOT NULL CONSTRAINT insight_counts_page
    CHECK (char_length(page) <= 200 AND page !~ '[[:cntrl:]]'),
  target text NOT NULL CONSTRAINT insight_counts_target
    CHECK (char_length(target) <= 200 AND target !~ '[[:cntrl:]]'),
  label text NOT NULL CONSTRAINT insight_counts_label
    CHECK (char_length(label) <= 100 AND label !~ '[[:cntrl:]]'),
  count integer NOT NULL CONSTRAINT insight_counts_positive CHECK (count > 0),
  PRIMARY KEY (organization_id, site_id, day, kind, page, target),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

CREATE TABLE public.insight_spots (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  page text NOT NULL CONSTRAINT insight_spots_page
    CHECK (char_length(page) <= 200 AND page !~ '[[:cntrl:]]'),
  layout text NOT NULL CONSTRAINT insight_spots_layout CHECK (layout ~ '^[0-9a-f]{16}$'),
  device smallint NOT NULL CONSTRAINT insight_spots_device CHECK (device BETWEEN 0 AND 2),
  part text NOT NULL CONSTRAINT insight_spots_part
    CHECK (part = 'scroll'
           OR (char_length(part) <= 160 AND part ~ '^(main|header|footer)(/[0-9]{1,4})*$')),
  x smallint NOT NULL CONSTRAINT insight_spots_x CHECK (x BETWEEN 0 AND 39),
  y smallint NOT NULL CONSTRAINT insight_spots_y CHECK (y BETWEEN 0 AND 39),
  count integer NOT NULL CONSTRAINT insight_spots_positive CHECK (count > 0),
  last_day date NOT NULL,
  PRIMARY KEY (organization_id, site_id, page, layout, device, part, x, y),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

-- What a site's public pages need: NULL when nothing is on. The measurement
-- IDs are on every page Google counts, so they are no secret.
CREATE FUNCTION public.public_site_insights(p_org uuid, p_site uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'counting', coalesce(i.counting, false),
    'heatmaps', coalesce(i.counting AND i.heatmaps, false),
    'ask', coalesce(i.notice = 'ask', false),
    'words', i.words,
    'google', to_jsonb(array_remove(ARRAY[g.google_id, nullif(i.google_id, g.google_id)], NULL)))
  FROM public.sites s
  LEFT JOIN public.site_insights i ON i.organization_id = s.organization_id AND i.site_id = s.id
  LEFT JOIN public.organization_google_analytics g ON g.organization_id = s.organization_id
  WHERE s.organization_id = p_org AND s.id = p_site
    AND (i.counting OR i.google_id IS NOT NULL OR g.google_id IS NOT NULL)
$$;
