-- The search rebuild refuses what it would silently drop (S-014, from the
-- second T-028 review; D-066). Numbered 0074, reserved for S-014 in
-- docs/SPRINT.md above main's 0058 and every number reserved on branches.
--
-- public.rebuild_search_documents() (0007) drops and re-adds
-- records.search_document with its GIN index. PostgreSQL drops whatever
-- else is built on the column with it, without a word: another index on it
-- (or a partial index whose WHERE names it), an extended statistics object,
-- a column-specific trigger. A view or rule on it would stop the DROP with
-- an error, and a policy would be dropped too. So the rebuild now first
-- reads pg_depend and refuses, changing nothing, when anything but the
-- column's own generation expression and its records_search index depends
-- on it, naming each object (SQLSTATE 2BP01, dependent_objects_still_exist).
-- Recreate such an object after the rebuild, or drop it first on purpose.
-- (The column's own NOT NULL, a constraint row from PostgreSQL 18 on, is
-- remade with it and isn't counted.) Not caught, because nothing records
-- them in pg_depend: a column-level GRANT, a comment or a statistics target
-- set on search_document itself; none is made by Oculus, and they are lost.
--
-- It also refuses, before it drops anything, when records has 10 or fewer
-- column numbers left (below).
--
-- How to run it (as before, as the role that owns public.records, the
-- migrations' role; anyone else gets SQLSTATE 42501: "permission denied for
-- table records" without the app's grants, or "must be owner of index
-- records_search" with them; nothing changes either way):
--
--   psql "$OCULUS_DATABASE_URL" <<'SQL'
--   BEGIN;
--   SET LOCAL lock_timeout = '5s';
--   SELECT public.rebuild_search_documents();
--   COMMIT;
--   ANALYZE public.records;
--   SQL
--
-- * lock_timeout: the rebuild takes an ACCESS EXCLUSIVE lock on records.
--   Waiting for it behind a long-running read would hold every other read
--   and write of records in a queue behind the wait, so the whole admin
--   would stall. With a lock timeout the rebuild gives up instead (SQLSTATE
--   55P03, lock_not_available) and changes nothing: try again in a quieter
--   moment.
-- * ANALYZE afterwards: the new column has no planner statistics until
--   autovacuum gets to the table, so searches may be planned badly until
--   then. Run inside the rebuild it would only hold the exclusive lock
--   longer; run it once the rebuild has committed.
--
-- Column slots: PostgreSQL never reuses a dropped column's number, and a
-- table has at most 1,600, dropped ones included. Each rebuild uses one, so
-- records allows about 1,570 rebuilds in its life (a few a decade are
-- expected: after major upgrades and locale changes). The rebuild refuses
-- (SQLSTATE 54011, too_many_columns) when 10 or fewer are left, before it
-- drops anything; a dump and restore (D-064's backup and restore) renumbers
-- the columns and frees them all.

CREATE OR REPLACE FUNCTION public.rebuild_search_documents() RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  column_number smallint;
  last_number smallint;
  others text;
BEGIN
  LOCK TABLE public.records IN ACCESS EXCLUSIVE MODE;
  SELECT attnum INTO column_number
  FROM pg_attribute
  WHERE attrelid = 'public.records'::regclass AND attname = 'search_document' AND NOT attisdropped;
  IF column_number IS NOT NULL THEN
    -- Everything built on the column, but its own generation expression
    -- (the column's default, deptype 'i'), its own NOT NULL (a pg_constraint
    -- row of type 'n' from PostgreSQL 18 on, which depends on the column)
    -- and the index this rebuilds.
    SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', '
                      ORDER BY pg_describe_object(d.classid, d.objid, d.objsubid))
    INTO others
    FROM pg_depend d
    WHERE d.refclassid = 'pg_class'::regclass
      AND d.refobjid = 'public.records'::regclass
      AND d.refobjsubid = column_number
      AND NOT (d.classid = 'pg_attrdef'::regclass AND d.deptype = 'i')
      AND NOT (d.classid = 'pg_constraint'::regclass
               AND EXISTS (SELECT 1 FROM pg_constraint c
                           WHERE c.oid = d.objid AND c.contype = 'n'
                             AND c.conrelid = 'public.records'::regclass))
      AND NOT (d.classid = 'pg_class'::regclass
               AND d.objid = to_regclass('public.records_search'));
    IF others IS NOT NULL THEN
      RAISE EXCEPTION 'rebuild_search_documents would drop what depends on records.search_document: %. Recreate it after the rebuild (or drop it first); nothing was changed.', others
        USING ERRCODE = 'dependent_objects_still_exist';
    END IF;
  END IF;
  SELECT max(attnum) INTO last_number
  FROM pg_attribute
  WHERE attrelid = 'public.records'::regclass AND attnum > 0;
  IF last_number >= 1590 THEN
    RAISE EXCEPTION 'records has used % of its 1,600 column numbers (each search rebuild uses one); dump and restore the database (npm run db:backup, then db:restore into a new database) to free them. Nothing was changed.', last_number
      USING ERRCODE = 'too_many_columns';
  END IF;
  -- Searched with @@ and the organization in the same WHERE (searchRecords,
  -- search.ts): the index is shared, the organization filter never optional.
  DROP INDEX IF EXISTS public.records_search;
  ALTER TABLE public.records DROP COLUMN IF EXISTS search_document;
  ALTER TABLE public.records
    ADD COLUMN search_document tsvector NOT NULL
      GENERATED ALWAYS AS (public.record_search_document(title, fields)) STORED;
  CREATE INDEX records_search ON public.records USING gin (search_document);
END
$$;
