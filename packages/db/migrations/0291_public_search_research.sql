-- The public search's Research view and fine-tuning (S-203, D-268).
--
-- Each public search document (0154, 0155) also keeps, from the record's
-- public Dublin Core only, as its words and facets already are:
--   - places: its public `spatial` and `coverage` values (at most 50);
--   - collections: its public `isPartOf` values (at most 50);
--   - has_image: whether the site serves an image of it (its own public
--     image file, or a published scan's), as the background pass found;
--   - sort_title, sort_identifier: its first public title and identifier,
--     lower-cased, for sorting (at most 200 characters, cut);
--   - year_from, year_to: the earliest and latest four-digit years in its
--     public `date`, `created` and `temporal` values, for sorting by date and
--     the From/To filter;
--   - title_words … identifier_words: the words of one part of its public
--     output each, for "Look in" (title, description, creator, subject,
--     identifier). They have no index of their own: a search that looks in
--     one part also matches `document` (0154's GIN index), so these only
--     narrow rows the index already found.
-- Rows written before this migration have none of these until the
-- background pass writes them again (its next pass rewrites any row whose
-- values differ).

ALTER TABLE public.public_search_documents
  ADD COLUMN places text[] NOT NULL DEFAULT '{}' CHECK (cardinality(places) <= 50),
  ADD COLUMN collections text[] NOT NULL DEFAULT '{}' CHECK (cardinality(collections) <= 50),
  ADD COLUMN has_image boolean NOT NULL DEFAULT false,
  ADD COLUMN sort_title text CHECK (char_length(sort_title) <= 200),
  ADD COLUMN sort_identifier text CHECK (char_length(sort_identifier) <= 200),
  ADD COLUMN year_from integer CHECK (year_from BETWEEN 0 AND 9999),
  ADD COLUMN year_to integer CHECK (year_to BETWEEN 0 AND 9999),
  ADD CONSTRAINT public_search_documents_years CHECK (year_to >= year_from),
  ADD COLUMN title_words tsvector NOT NULL DEFAULT ''::tsvector,
  ADD COLUMN description_words tsvector NOT NULL DEFAULT ''::tsvector,
  ADD COLUMN creator_words tsvector NOT NULL DEFAULT ''::tsvector,
  ADD COLUMN subject_words tsvector NOT NULL DEFAULT ''::tsvector,
  ADD COLUMN identifier_words tsvector NOT NULL DEFAULT ''::tsvector;
