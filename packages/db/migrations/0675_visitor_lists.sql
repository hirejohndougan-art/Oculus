-- Visitors' favourites and saved lists (T-172e, D-667). Numbered from
-- T-172e's own range in docs/BUILD-LEAN.md (0675 to 0679).
--
-- visitor_lists: the lists a signed-in visitor (0660) keeps on a site. One
-- without a name is their favourites, at most one each; every other has a
-- name of its own among theirs. A list is its visitor's alone: it is
-- deleted with their account, and nothing on the staff's side reads it.
--
-- visitor_list_records: the records in a list, by ID only: never a title or
-- anything else of the record. What a list shows is read again through the
-- public reader, as that visitor, each time, so a record hidden from them
-- is not in what they see from their next request on. A deleted record
-- leaves every list.

CREATE TABLE public.visitor_lists (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  visitor_id uuid NOT NULL,
  -- Null: the visitor's favourites.
  name text CHECK (char_length(name) BETWEEN 1 AND 100 AND name = btrim(name)
                   AND name !~ '[[:cntrl:]]'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, visitor_id, site_id)
    REFERENCES public.visitor_accounts (organization_id, id, site_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX visitor_lists_favourites
  ON public.visitor_lists (organization_id, visitor_id) WHERE name IS NULL;
CREATE UNIQUE INDEX visitor_lists_name
  ON public.visitor_lists (organization_id, visitor_id, lower(name)) WHERE name IS NOT NULL;

CREATE TABLE public.visitor_list_records (
  organization_id uuid NOT NULL,
  list_id uuid NOT NULL,
  record_id uuid NOT NULL,
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, list_id, record_id),
  FOREIGN KEY (organization_id, list_id)
    REFERENCES public.visitor_lists (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

-- A deleted record's places in lists.
CREATE INDEX visitor_list_records_record
  ON public.visitor_list_records (organization_id, record_id);

-- A list keeps its visitor and site: only a named list's name changes, to
-- another name. So no list is ever handed to someone else.
CREATE FUNCTION public.visitor_lists_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF to_jsonb(NEW) - 'name' IS DISTINCT FROM to_jsonb(OLD) - 'name'
     OR (NEW.name IS NULL) <> (OLD.name IS NULL) THEN
    RAISE EXCEPTION 'A visitor''s list keeps its visitor; only its name changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'visitor_lists_fixed';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER visitor_lists_fixed BEFORE UPDATE ON public.visitor_lists
  FOR EACH ROW EXECUTE FUNCTION public.visitor_lists_fixed();
ALTER TABLE public.visitor_lists ENABLE ALWAYS TRIGGER visitor_lists_fixed;
