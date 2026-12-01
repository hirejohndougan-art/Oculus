-- A site logo's descriptions over time (S-108, from T-079c's Stage 2
-- review; a note under D-138). Numbered 0147, reserved in docs/SPRINT.md;
-- after 0137 (site_logos).
--
-- 0137 keeps only the logo's last description, who set it and when: one
-- edit of the words loses who uploaded the image and what it was described
-- as before. This log keeps every description a logo has had: one row when
-- a logo is set and one for each change of its words, written by a trigger
-- on site_logos, so no writer can change a description without it.
--
-- It is its own table, not more kinds in site_logo_events: that log is read
-- by the purge and the quota through 0133's content views, where every row
-- is about a copy of the bytes. Append-only, as the other logs are.
CREATE TABLE public.site_logo_descriptions (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid() CONSTRAINT site_logo_descriptions_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  -- No foreign keys to the logo: a replaced logo's row is gone, and the log outlives it.
  site_id uuid NOT NULL,
  logo_id uuid NOT NULL,
  -- The logo's version with these words: never repeated for a site (0137).
  version integer NOT NULL CONSTRAINT site_logo_descriptions_version CHECK (version >= 1),
  description text NOT NULL CONSTRAINT site_logo_descriptions_description
    CHECK (char_length(description) BETWEEN 1 AND 250),
  actor text NOT NULL CONSTRAINT site_logo_descriptions_actor_format
    CHECK (actor ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT site_logo_descriptions_once UNIQUE (organization_id, site_id, version)
);

-- The time is the database's, whatever the writer gave.
CREATE FUNCTION public.site_logo_descriptions_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER site_logo_descriptions_stamp BEFORE INSERT ON public.site_logo_descriptions
  FOR EACH ROW EXECUTE FUNCTION public.site_logo_descriptions_stamp();
CREATE TRIGGER site_logo_descriptions_append_only BEFORE UPDATE OR DELETE
  ON public.site_logo_descriptions
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER site_logo_descriptions_no_truncate BEFORE TRUNCATE
  ON public.site_logo_descriptions
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.site_logo_descriptions ENABLE ALWAYS TRIGGER site_logo_descriptions_stamp;
ALTER TABLE public.site_logo_descriptions
  ENABLE ALWAYS TRIGGER site_logo_descriptions_append_only;
ALTER TABLE public.site_logo_descriptions ENABLE ALWAYS TRIGGER site_logo_descriptions_no_truncate;

-- The logos that exist now start the log with the words they have.
INSERT INTO public.site_logo_descriptions
  (organization_id, site_id, logo_id, version, description, actor)
SELECT organization_id, site_id, id, version, description, set_by FROM public.site_logos;

-- Every logo set and every change of its words, logged with the row (the
-- writer's own privilege: it holds INSERT on the log and nothing else).
CREATE FUNCTION public.site_logos_log_description() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.site_logo_descriptions
    (organization_id, site_id, logo_id, version, description, actor)
  VALUES (NEW.organization_id, NEW.site_id, NEW.id, NEW.version, NEW.description, NEW.set_by);
  RETURN NULL;
END
$$;

CREATE TRIGGER site_logos_log_description AFTER INSERT OR UPDATE ON public.site_logos
  FOR EACH ROW EXECUTE FUNCTION public.site_logos_log_description();
ALTER TABLE public.site_logos ENABLE ALWAYS TRIGGER site_logos_log_description;
