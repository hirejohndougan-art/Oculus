-- The Collections screen's top-level list (S-310, D-341; S2). Built as 0336 and
-- renumbered 0358 at the merge (main reached 0355, and 0356 and 0357 are reserved). Its page reads
-- a site's archival units filed in nothing; without this index that read
-- went through `records_site` and filtered every record of the site, which a
-- shared host pays for on every page (independent review of S-310). This
-- partial index holds only those units, so a page reads them alone.

CREATE INDEX records_top_units ON public.records (organization_id, site_id)
  WHERE kind = 'archival_unit' AND parent_id IS NULL;
