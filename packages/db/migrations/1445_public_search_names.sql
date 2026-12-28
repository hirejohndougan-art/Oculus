-- What the public "People and places" pages count (S-2900, S-2910): for each
-- row of the public search index, the record's own public title as it is
-- written, and the records of the organization its public output links to.
--
-- Written by the background pass from public output only, like the rest of
-- the table (0154): a link in a staff-only field is never here. The readers
-- of it (packages/db/src/public-lists.ts) ask the records themselves which
-- are public now, on both sides of a link, so neither column says anything
-- of a record hidden since. The next pass fills them in.
ALTER TABLE public.public_search_documents
  ADD COLUMN heading text CHECK (char_length(heading) <= 200),
  ADD COLUMN names uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(names) <= 200);
