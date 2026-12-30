-- Deleting a site (S-3350, D-1506; John, 2026-12-29: a site manager asks, a
-- system manager approves, then 30 days in the trash). On 0013 (sites),
-- 1504 (is_site_manager) and 0152 (public access).
--
-- site_deletions: one row for each time it was asked for, never deleted. It
-- is `asked` (by a site manager of it), then `trash` (a system manager said
-- yes, or asked themselves), `refused` or `cancelled`; from the trash it is
-- `restored`. At most one is open (asked or trash) for a site. Reasons and
-- names are staff only.
--
-- In the trash a site is closed to everyone but system managers: db
-- loadAccess drops every grant on it, and its public access is `restricted`
-- (`access_before` is put back with it). NOTHING IS ERASED here: a site in
-- the trash keeps every row it had, for at least 30 days (`trashed_at`), and
-- no statement in Oculus deletes a site.
--
-- STAFF ONLY. Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.site_deletions (
  organization_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  state text NOT NULL CONSTRAINT site_deletions_state
    CHECK (state IN ('asked', 'trash', 'refused', 'cancelled', 'restored')),
  reason text NOT NULL CONSTRAINT site_deletions_reason
    CHECK (char_length(reason) BETWEEN 1 AND 1000 AND reason !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  asked_by uuid NOT NULL REFERENCES public.users (id),
  asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Who said yes or no, or took the request back.
  decided_by uuid REFERENCES public.users (id),
  decided_at timestamptz,
  trashed_at timestamptz,
  access_before text CONSTRAINT site_deletions_access_before
    CHECK (access_before IN ('open', 'password', 'restricted')),
  restored_by uuid REFERENCES public.users (id),
  restored_at timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT site_deletions_shape CHECK (
    (state = 'asked') = (decided_by IS NULL)
    AND (decided_by IS NULL) = (decided_at IS NULL)
    AND (state IN ('trash', 'restored')) = (trashed_at IS NOT NULL)
    AND (trashed_at IS NULL) = (access_before IS NULL)
    AND (state = 'restored') = (restored_by IS NOT NULL)
    AND (restored_by IS NULL) = (restored_at IS NULL))
);
CREATE UNIQUE INDEX site_deletions_one_open ON public.site_deletions (organization_id, site_id)
  WHERE state IN ('asked', 'trash');
CREATE INDEX site_deletions_site ON public.site_deletions (organization_id, site_id, asked_at DESC);

CREATE FUNCTION public.site_deletions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  who uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'What was asked about deleting a site is kept.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_kept';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state NOT IN ('asked', 'trash')
       OR NEW.asked_at < now() OR NEW.asked_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A deletion is asked for when it is asked for.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_new';
    END IF;
    IF NOT (public.is_active_system_admin(NEW.asked_by)
            OR public.is_site_manager(NEW.organization_id, NEW.asked_by, NEW.site_id)) THEN
      RAISE EXCEPTION 'Only a manager of the site asks for it to be deleted.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_asked_by';
    END IF;
  ELSE
    IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.reason, NEW.asked_by, NEW.asked_at)
       IS DISTINCT FROM
       (OLD.organization_id, OLD.id, OLD.site_id, OLD.reason, OLD.asked_by, OLD.asked_at)
       OR NOT ((OLD.state = 'asked' AND NEW.state IN ('trash', 'refused', 'cancelled'))
               OR (OLD.state = 'trash' AND NEW.state = 'restored'
                   AND (NEW.decided_by, NEW.decided_at, NEW.trashed_at, NEW.access_before)
                       IS NOT DISTINCT FROM
                       (OLD.decided_by, OLD.decided_at, OLD.trashed_at, OLD.access_before))) THEN
      RAISE EXCEPTION 'A deletion goes from asked to an answer, and from the trash back.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_order';
    END IF;
  END IF;
  -- Into the trash, and saying no: a system manager. Taking it back, and
  -- putting the site back: a system manager or a manager of the site.
  IF NEW.state IN ('trash', 'refused') AND NOT public.is_active_system_admin(NEW.decided_by) THEN
    RAISE EXCEPTION 'Only a system manager answers.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_approved_by';
  END IF;
  who := CASE NEW.state WHEN 'cancelled' THEN NEW.decided_by WHEN 'restored' THEN NEW.restored_by END;
  IF who IS NOT NULL AND NOT (public.is_active_system_admin(who)
      OR public.is_site_manager(NEW.organization_id, who, NEW.site_id)) THEN
    RAISE EXCEPTION 'Only a manager of the site does that.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_ended_by';
  END IF;
  IF NEW.trashed_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.trashed_at IS NULL)
     AND (NEW.trashed_at < now() OR NEW.trashed_at > clock_timestamp()) THEN
    RAISE EXCEPTION 'A site is in the trash from when it is put there.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_deletions_trashed_now';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER site_deletions_check BEFORE INSERT OR UPDATE OR DELETE ON public.site_deletions
  FOR EACH ROW EXECUTE FUNCTION public.site_deletions_check();
ALTER TABLE public.site_deletions ENABLE ALWAYS TRIGGER site_deletions_check;

-- A site in the trash stays closed to visitors until it is put back.
CREATE FUNCTION public.site_public_access_trash() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.access <> 'restricted' AND EXISTS (
    SELECT 1 FROM public.site_deletions d
    WHERE d.organization_id = NEW.organization_id AND d.site_id = NEW.site_id
      AND d.state = 'trash') THEN
    RAISE EXCEPTION 'A site in the trash stays closed until it is put back.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_public_access_trash';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER site_public_access_trash BEFORE INSERT OR UPDATE ON public.site_public_access
  FOR EACH ROW EXECUTE FUNCTION public.site_public_access_trash();
ALTER TABLE public.site_public_access ENABLE ALWAYS TRIGGER site_public_access_trash;
