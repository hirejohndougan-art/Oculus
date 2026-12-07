-- Sorting the public search by a template's sortable date fields (S-214, D-304).
--
-- Each public search document also keeps, for each field its template marks
-- `sortable` (a public `date` field only, core's templates.ts), the EDTF
-- sort key of the record's earliest value (`parseEdtf`'s `sortKey`, the
-- earliest day as year*10000 + month*100 + day), keyed by the field's key.
-- Only what the site's public output shows goes in: a field that isn't
-- public, isn't in the site's Dublin Core mapping or is hidden on the site
-- (T-082) puts nothing here. At most ten keys. Rows written before this
-- migration have none until the background pass writes them again.

ALTER TABLE public.public_search_documents
  ADD COLUMN sort_fields jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(sort_fields) = 'object');
