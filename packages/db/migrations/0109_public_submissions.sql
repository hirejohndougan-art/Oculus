-- What visitors send through a site's forms: Public submissions (T-088h1,
-- D-173). Numbered 0109, reserved in docs/SPRINT.md.
--
-- public_submissions: one row per form sent on a site's public host: the
-- site and the page whose form it came through, the form's kind, the
-- answers as core's validateFormAnswers kept them (checked by the service
-- before writing, and again when read), when it arrived, and where staff
-- have got to with it (new, read, archived; who and when). Staff only: no
-- public reader function reads it, and nothing in it reaches public output
-- (D-034, D-080, D-173). The answers, kind, site, page and time never change
-- after the row is made; only the status does. Rows are never deleted here
-- (removal on request is a follow-up with its own rules).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.public_submissions (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  page_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('contact', 'research_request', 'donation_offer')),
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived')),
  status_changed_by uuid REFERENCES public.users (id),
  status_changed_at timestamptz,
  CHECK ((status_changed_by IS NULL) = (status_changed_at IS NULL)),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- A site's submissions, newest first, and the daily count for its cap.
CREATE INDEX public_submissions_site_received
  ON public.public_submissions (organization_id, site_id, received_at DESC, id DESC);

CREATE FUNCTION public.public_submissions_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.received_at < now() OR NEW.received_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A submission is stamped when it arrives.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'public_submissions_now';
    END IF;
    IF NEW.status <> 'new' OR NEW.status_changed_by IS NOT NULL THEN
      RAISE EXCEPTION 'A submission arrives new.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'public_submissions_new';
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.organization_id <> OLD.organization_id
       OR NEW.site_id <> OLD.site_id OR NEW.page_id <> OLD.page_id OR NEW.kind <> OLD.kind
       OR NEW.answers IS DISTINCT FROM OLD.answers OR NEW.received_at <> OLD.received_at THEN
      RAISE EXCEPTION 'What a visitor sent never changes; only its status does.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'public_submissions_fixed';
    END IF;
    IF NEW.status_changed_by IS NULL OR NEW.status_changed_at < now()
       OR NEW.status_changed_at > clock_timestamp() THEN
      RAISE EXCEPTION 'A change of status names who made it, when it is made.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'public_submissions_who';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER public_submissions_step BEFORE INSERT OR UPDATE ON public.public_submissions
  FOR EACH ROW EXECUTE FUNCTION public.public_submissions_step();

ALTER TABLE public.public_submissions ENABLE ALWAYS TRIGGER public_submissions_step;
