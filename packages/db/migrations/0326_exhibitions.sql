-- Physical exhibitions (T-154a, D-316; core: exhibitions.ts). Numbered 0326
-- (built as 0312): above main's highest and every number reserved in
-- SPRINT.md when it merged.
--
-- STAFF ONLY: exhibitions name curators and hold notes, cases and
-- positions. The public reader (D-080) has no privilege on any table here,
-- and nothing public reads them.
--
-- exhibitions: one row per exhibition, the core Exhibition as `definition`,
-- checked by core before every save. `number_key` is core's fold of the
-- number, unique per organization. `version` goes up by one on every
-- update; who made and last changed it, and when, are stamped here.
-- Exhibitions are never deleted (one that didn't happen is cancelled).
--
-- exhibition_records: the objects shown and the curators, kept by a
-- trigger from the definition (the writer has no privilege on it), with
-- foreign keys to records: a record shown or named as a curator can't be
-- deleted, and each object's exhibition history is found from it.
--
-- exhibition_versions: every definition saved, with who and when, written
-- by a trigger (insert only).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.exhibitions (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  number_key text NOT NULL CHECK (length(number_key) BETWEEN 1 AND 1000),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT exhibitions_number_unique UNIQUE (organization_id, number_key),
  CONSTRAINT exhibitions_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT exhibitions_objects_list CHECK (jsonb_typeof(definition -> 'objects') = 'array'),
  CONSTRAINT exhibitions_curators_list CHECK (jsonb_typeof(definition -> 'curatorIds') = 'array')
);

CREATE TABLE public.exhibition_records (
  organization_id uuid NOT NULL,
  exhibition_id uuid NOT NULL,
  record_id uuid NOT NULL,
  -- `object` for an object shown, `curator` for an agent named as curator.
  role text NOT NULL CHECK (role IN ('object', 'curator')),
  PRIMARY KEY (organization_id, exhibition_id, record_id, role),
  FOREIGN KEY (organization_id, exhibition_id) REFERENCES public.exhibitions (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX exhibition_records_record ON public.exhibition_records (organization_id, record_id);

CREATE TABLE public.exhibition_versions (
  organization_id uuid NOT NULL,
  exhibition_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, exhibition_id, version),
  FOREIGN KEY (organization_id, exhibition_id) REFERENCES public.exhibitions (organization_id, id)
);

-- Identity and creation never change; the version goes up by exactly one;
-- the change is stamped now.
CREATE FUNCTION public.exhibitions_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new exhibition starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an exhibition''s identity and creation never change' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'an exhibition''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER exhibitions_guard BEFORE INSERT OR UPDATE ON public.exhibitions
  FOR EACH ROW EXECUTE FUNCTION public.exhibitions_guard();
ALTER TABLE public.exhibitions ENABLE ALWAYS TRIGGER exhibitions_guard;

-- The records named and the history, from the saved row (as the owner:
-- the writer can't write either table itself).
CREATE FUNCTION public.exhibitions_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  DELETE FROM public.exhibition_records
  WHERE organization_id = NEW.organization_id AND exhibition_id = NEW.id;
  INSERT INTO public.exhibition_records (organization_id, exhibition_id, record_id, role)
  SELECT DISTINCT NEW.organization_id, NEW.id, (item.value ->> 'recordId')::uuid, 'object'
  FROM jsonb_array_elements(NEW.definition -> 'objects') AS item(value);
  INSERT INTO public.exhibition_records (organization_id, exhibition_id, record_id, role)
  SELECT DISTINCT NEW.organization_id, NEW.id, (curator.value #>> '{}')::uuid, 'curator'
  FROM jsonb_array_elements(NEW.definition -> 'curatorIds') AS curator(value);
  INSERT INTO public.exhibition_versions
    (organization_id, exhibition_id, version, definition, saved_by, saved_at)
  VALUES (NEW.organization_id, NEW.id, NEW.version, NEW.definition, NEW.updated_by,
          NEW.updated_at);
  RETURN NULL;
END
$$;

CREATE TRIGGER exhibitions_after AFTER INSERT OR UPDATE ON public.exhibitions
  FOR EACH ROW EXECUTE FUNCTION public.exhibitions_after();
ALTER TABLE public.exhibitions ENABLE ALWAYS TRIGGER exhibitions_after;
