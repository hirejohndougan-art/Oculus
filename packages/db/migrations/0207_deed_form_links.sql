-- Links that open the online deed form for one donor (T-067d1, D-160, on
-- D-150 and D-151). Built as 0099 on T-067c2c1's branch (0097); numbered
-- 0207, as reserved for MT1 in docs/SPRINT.md, after T-067c2c1's 0206.
--
-- deed_form_links: one row per link staff made. STAFF ONLY: the public
-- reader has no privilege here. The link's secret is never stored, only
-- its SHA-256 (token_hash), so this table can't be used to open a form.
-- A link names one approved template and the site whose host serves it,
-- carries an optional staff note (whom it is for), and expires at most 30
-- days after it was made. It is used once: sending the form records the
-- signed form it became (submission_id) and the time, after which it opens
-- nothing; staff may revoke an unused link. Nothing else ever changes.
CREATE TABLE public.deed_form_links (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT deed_form_links_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  template_id uuid NOT NULL,
  token_hash text NOT NULL CONSTRAINT deed_form_links_token_hash
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  note text CONSTRAINT deed_form_links_note
    CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 200
      AND note !~ '[\x01-\x1f\x7f-\x9f]' AND btrim(note) <> '')),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  submission_id uuid,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT deed_form_links_token_unique UNIQUE (token_hash),
  CONSTRAINT deed_form_links_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id),
  CONSTRAINT deed_form_links_template FOREIGN KEY (organization_id, template_id)
    REFERENCES public.deed_templates (organization_id, id),
  CONSTRAINT deed_form_links_submission FOREIGN KEY (organization_id, submission_id)
    REFERENCES public.deed_submissions (organization_id, id),
  CONSTRAINT deed_form_links_lifetime
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days'),
  CONSTRAINT deed_form_links_used CHECK ((used_at IS NULL) = (submission_id IS NULL)),
  CONSTRAINT deed_form_links_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT deed_form_links_used_or_revoked CHECK (used_at IS NULL OR revoked_at IS NULL)
);

CREATE INDEX deed_form_links_recent ON public.deed_form_links (organization_id, created_at DESC, id);

-- A link only moves on once: from open to used, or from open to revoked.
CREATE FUNCTION public.deed_form_links_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new link is open.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_open';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.template_id, NEW.token_hash, NEW.note,
      NEW.created_by, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.template_id, OLD.token_hash, OLD.note,
      OLD.created_by, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'A link never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_fixed';
  END IF;
  IF OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'A used or revoked link doesn''t change.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_links_closed';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER deed_form_links_check BEFORE INSERT OR UPDATE ON public.deed_form_links
  FOR EACH ROW EXECUTE FUNCTION public.deed_form_links_check();
ALTER TABLE public.deed_form_links ENABLE ALWAYS TRIGGER deed_form_links_check;
