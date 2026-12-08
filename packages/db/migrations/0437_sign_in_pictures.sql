-- An organization's own pictures on the sign-in screens (T-124k, D-409):
-- a system manager chooses up to 12 published digital assets of the
-- collection, each with a credit line, and the sign-in screens (which have
-- no organization yet) show them in turn in place of the falling icons,
-- which stay the default. A row names the asset; its picture is read, when
-- shown, through `public_record_files` for the asset's own site, so an
-- asset that is withdrawn, hidden from the public (0425), held, or whose file
-- isn't found clean is simply left out, and deleting the asset drops the row.
--
-- Choosing and taking away are logged (sign_in_picture_events, append-only).
-- Who may choose is the service's decision (system managers); the database
-- keeps a row only for a digital asset, at most 12 per organization, and a
-- credit line of 1 to 200 characters on one line.

CREATE TABLE public.sign_in_pictures (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  credit text NOT NULL
    CHECK (char_length(credit) BETWEEN 1 AND 200 AND btrim(credit) <> ''
           AND credit !~ '[\x01-\x1f\x7f]'),
  chosen_by uuid NOT NULL REFERENCES public.users (id),
  chosen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX sign_in_pictures_order ON public.sign_in_pictures (chosen_at, organization_id, record_id);

CREATE FUNCTION public.sign_in_pictures_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found_kind text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
                           OR NEW.record_id IS DISTINCT FROM OLD.record_id
                           OR NEW.chosen_by IS DISTINCT FROM OLD.chosen_by
                           OR NEW.chosen_at IS DISTINCT FROM OLD.chosen_at) THEN
    RAISE EXCEPTION 'Only a sign-in picture''s credit line changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'sign_in_pictures_identity';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.chosen_at < now() OR NEW.chosen_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A picture is chosen when it is chosen.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sign_in_pictures_now';
    END IF;
    SELECT r.kind INTO found_kind FROM public.records r
      WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id FOR SHARE;
    IF found_kind IS DISTINCT FROM 'digital_asset' THEN
      RAISE EXCEPTION 'Only a digital asset is a sign-in picture.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'sign_in_pictures_digital_asset';
    END IF;
    -- One count at a time per organization: two choices can't both pass it.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('sign_in_pictures:' || NEW.organization_id::text, 0));
    IF (SELECT count(*) FROM public.sign_in_pictures p
        WHERE p.organization_id = NEW.organization_id) >= 12 THEN
      RAISE EXCEPTION 'An organization has at most 12 sign-in pictures.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'sign_in_pictures_limit';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER sign_in_pictures_check
  BEFORE INSERT OR UPDATE ON public.sign_in_pictures
  FOR EACH ROW EXECUTE FUNCTION public.sign_in_pictures_check();

CREATE TABLE public.sign_in_picture_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('chosen', 'credit_changed', 'removed')),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX sign_in_picture_events_time
  ON public.sign_in_picture_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.sign_in_picture_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'sign_in_picture_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER sign_in_picture_events_check_new
  BEFORE INSERT ON public.sign_in_picture_events
  FOR EACH ROW EXECUTE FUNCTION public.sign_in_picture_events_check_new();

CREATE FUNCTION public.sign_in_picture_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'sign_in_picture_events_append_only';
END
$$;

CREATE TRIGGER sign_in_picture_events_append_only
  BEFORE UPDATE OR DELETE ON public.sign_in_picture_events
  FOR EACH ROW EXECUTE FUNCTION public.sign_in_picture_events_append_only();

CREATE TRIGGER sign_in_picture_events_no_truncate
  BEFORE TRUNCATE ON public.sign_in_picture_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.sign_in_picture_events_append_only();

ALTER TABLE public.sign_in_pictures ENABLE ALWAYS TRIGGER sign_in_pictures_check;
ALTER TABLE public.sign_in_picture_events ENABLE ALWAYS TRIGGER sign_in_picture_events_check_new;
ALTER TABLE public.sign_in_picture_events ENABLE ALWAYS TRIGGER sign_in_picture_events_append_only;
ALTER TABLE public.sign_in_picture_events ENABLE ALWAYS TRIGGER sign_in_picture_events_no_truncate;
