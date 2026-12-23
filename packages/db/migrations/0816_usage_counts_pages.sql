-- S-626: the home page, browse and the site's own pages in the usage
-- statistics (T-151, D-631): a page drawn for a visitor is counted as kind
-- `page` with its address (a path the site answers, never its query) as its
-- subject, how many and never who, as every other count. The check is
-- wider: every row the narrower check (0624) let in passes.

ALTER TABLE public.usage_counts
  DROP CONSTRAINT usage_counts_kind;

ALTER TABLE public.usage_counts
  ADD CONSTRAINT usage_counts_kind
    CHECK (kind IN ('view', 'download', 'search', 'search_empty', 'referrer', 'scan', 'page'));
