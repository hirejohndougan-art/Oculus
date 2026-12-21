-- Migration 0622 (next above main's 0621; SPRINT.md lists numbers up to 0610
-- as given out, and no builder branch merged here holds a higher one).
-- Usage statistics without tracking visitors (T-151, D-631).
--
-- One counter per site, day, kind and subject: page views of an item (its
-- record ID, collections included), downloads of an item's files, searches
-- (the words, lower-cased and trimmed) and searches that found nothing,
-- and referring sites (the host name only). No visitor is identified: no
-- address, cookie, session or user agent is kept, only how many. Known bots
-- are left out before counting (the server's own word list). Counts are
-- added in batches (one statement for many), never a row per visit.

CREATE TABLE public.usage_counts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  day date NOT NULL,
  kind text NOT NULL CONSTRAINT usage_counts_kind
    CHECK (kind IN ('view', 'download', 'search', 'search_empty', 'referrer')),
  -- A record ID for views and downloads, the words for searches, a host
  -- name for referrers.
  subject text NOT NULL CONSTRAINT usage_counts_subject
    CHECK (char_length(subject) <= 200 AND subject !~ '[[:cntrl:]]'),
  count bigint NOT NULL CONSTRAINT usage_counts_positive CHECK (count > 0),
  PRIMARY KEY (organization_id, site_id, day, kind, subject),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

-- The Statistics screen asks by site and a span of days, one kind at a time.
CREATE INDEX usage_counts_site_kind_day
  ON public.usage_counts (organization_id, site_id, kind, day);
