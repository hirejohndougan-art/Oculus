-- Signed deed forms (T-067b, D-151, on D-150). Built as 0089; numbered
-- 0205, above every migration on main, as reserved for MT1 in
-- docs/SPRINT.md, after T-069f's 0204.
--
-- deed_submissions: one row per form a donor signed online, STAFF ONLY: it
-- holds donors' names, addresses, phone numbers, email and signatures, and
-- the public reader can read none of it (D-150). What was signed never
-- changes: the site it came from, the template and the approved version
-- shown (a foreign key to that version), the merge fields as filled in, the
-- answers (signatures included), the consent wording agreed to, the
-- server's time, the client address and user agent, and the SHA-256 digest
-- of the signed content (core's deedSubmissionDigest). Only its review
-- moves: waiting for staff review, then reviewed (with the accession it
-- belongs to) or rejected, by whom and when. The writer may insert and
-- update, never delete; a trigger keeps the signed content as it was.

CREATE TABLE public.deed_submissions (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  template_id uuid NOT NULL,
  template_version integer NOT NULL,
  merged jsonb NOT NULL CHECK (jsonb_typeof(merged) = 'object'),
  answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
  consent_text text NOT NULL CHECK (length(consent_text) <= 10000),
  signed_at timestamptz NOT NULL,
  client_address text CHECK (client_address IS NULL OR length(client_address) <= 64),
  user_agent text CHECK (user_agent IS NULL OR length(user_agent) <= 500),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  state text NOT NULL DEFAULT 'waiting_review'
    CHECK (state IN ('waiting_review', 'reviewed', 'rejected')),
  accession_id uuid,
  reviewed_by uuid REFERENCES public.users (id),
  reviewed_at timestamptz,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, template_id, template_version)
    REFERENCES public.deed_template_versions (organization_id, template_id, version),
  FOREIGN KEY (organization_id, accession_id) REFERENCES public.accessions (organization_id, id),
  CHECK ((state = 'waiting_review') = (reviewed_by IS NULL)),
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CHECK (state <> 'reviewed' OR accession_id IS NOT NULL)
);

CREATE INDEX deed_submissions_recent ON public.deed_submissions (organization_id, signed_at DESC, id);

-- The signed content never changes, by anyone the triggers apply to.
CREATE FUNCTION public.deed_submissions_keep_signed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.template_id, NEW.template_version,
      NEW.merged, NEW.answers, NEW.consent_text, NEW.signed_at, NEW.client_address,
      NEW.user_agent, NEW.digest)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.site_id, OLD.template_id, OLD.template_version,
      OLD.merged, OLD.answers, OLD.consent_text, OLD.signed_at, OLD.client_address,
      OLD.user_agent, OLD.digest) THEN
    RAISE EXCEPTION 'What a donor signed doesn''t change.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'deed_submissions_signed';
  END IF;
  IF OLD.state <> 'waiting_review' THEN
    RAISE EXCEPTION 'A reviewed deed submission doesn''t change.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'deed_submissions_reviewed';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER deed_submissions_keep_signed BEFORE UPDATE ON public.deed_submissions
  FOR EACH ROW EXECUTE FUNCTION public.deed_submissions_keep_signed();
ALTER TABLE public.deed_submissions ENABLE ALWAYS TRIGGER deed_submissions_keep_signed;
