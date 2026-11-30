-- Facets for the public search (T-080d3, D-155).
--
-- Each public search document (0094) also keeps the values a visitor can
-- narrow a search by, taken from the record's public output only, as its
-- words are: its Dublin Core `type` and `subject` values, and the decades
-- of the years in its `date` values. At most 50 of each (D-155's limits).
-- Rows written before this migration have none until the background pass
-- writes them again (its next pass rewrites any row whose values differ).

ALTER TABLE public.public_search_documents
  ADD COLUMN types text[] NOT NULL DEFAULT '{}' CHECK (cardinality(types) <= 50),
  ADD COLUMN subjects text[] NOT NULL DEFAULT '{}' CHECK (cardinality(subjects) <= 50),
  ADD COLUMN decades integer[] NOT NULL DEFAULT '{}' CHECK (cardinality(decades) <= 50);
