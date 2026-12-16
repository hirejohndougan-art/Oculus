-- Nomenclature 4.0's terms and hierarchy, for the object name picker
-- (S-558a, D-588). Numbered 0587 (built as 0585; renumbered after main took 0584 and 0585).
--
-- Install-wide, as Nomenclature is one published vocabulary: loaded from a
-- file the organization downloads (`npm run nomenclature:load`, run as the
-- database owner, which replaces every row in one transaction), read by the
-- server's writer role (SELECT on every table, D-067) when someone searches,
-- never at start-up. A term's parent is in the table, at a level above it
-- (core's file reader checks the levels; the foreign key keeps the tree
-- whole). The record keeps the term's URI and label as any term (T-009a);
-- nothing points at these rows, so a new load never breaks a record.

CREATE TABLE public.nomenclature_terms (
  id integer PRIMARY KEY CHECK (id > 0),
  label text NOT NULL CHECK (label <> '' AND length(label) <= 500 AND btrim(label) = label),
  parent_id integer REFERENCES public.nomenclature_terms (id) DEFERRABLE INITIALLY DEFERRED,
  level text NOT NULL
    CHECK (level IN ('category', 'class', 'sub-class', 'primary', 'secondary', 'tertiary')),
  CONSTRAINT nomenclature_terms_category_top CHECK ((level = 'category') = (parent_id IS NULL))
);

CREATE INDEX nomenclature_terms_parent ON public.nomenclature_terms (parent_id);
CREATE INDEX nomenclature_terms_label ON public.nomenclature_terms (lower(label) text_pattern_ops);

-- Each load: which file (as the person named it), when, how many terms.
CREATE TABLE public.nomenclature_loads (
  loaded_at timestamptz PRIMARY KEY DEFAULT clock_timestamp(),
  source text NOT NULL CHECK (source <> '' AND length(source) <= 200),
  term_count integer NOT NULL CHECK (term_count >= 0)
);
