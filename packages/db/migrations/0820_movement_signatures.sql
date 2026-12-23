-- Terms and signatures at entry and exit (S-631, D-712; core:
-- `@oculus/core/movement-signatures`; service: movement-signatures.ts).
--
-- STAFF ONLY: names and signatures are donor data. The public reader (D-080)
-- has no privilege here, and nothing public reads it.
--
-- entry_terms: the words a site asks people to accept when they leave
-- things, one row per saved version, the newest the current one.
--
-- movement_signatures: a depositor's signature on an intake or a receiver's
-- on an exit, drawn (strokes as numbers) or typed, with the terms as they
-- were shown, the SHA-256 of what was signed (core's `signedDigest`), the
-- version signed, when, and who was with them. Insert only: a changed intake
-- is signed again.
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.entry_terms (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 10000),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE TRIGGER entry_terms_stamp BEFORE INSERT ON public.entry_terms
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.entry_terms ENABLE ALWAYS TRIGGER entry_terms_stamp;
CREATE TRIGGER entry_terms_append_only BEFORE UPDATE OR DELETE ON public.entry_terms
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.entry_terms ENABLE ALWAYS TRIGGER entry_terms_append_only;
CREATE TRIGGER entry_terms_no_truncate BEFORE TRUNCATE ON public.entry_terms
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.entry_terms ENABLE ALWAYS TRIGGER entry_terms_no_truncate;

CREATE TABLE public.movement_signatures (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  intake_id uuid,
  exit_id uuid,
  -- The version of the intake or exit that was shown.
  version integer NOT NULL CHECK (version >= 1),
  signer_name text NOT NULL CHECK (char_length(signer_name) BETWEEN 1 AND 200),
  signature jsonb NOT NULL CHECK (jsonb_typeof(signature) = 'object'),
  terms text NOT NULL DEFAULT '' CHECK (char_length(terms) <= 10000),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  taken_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT movement_signatures_one CHECK (num_nonnulls(intake_id, exit_id) = 1),
  FOREIGN KEY (organization_id, intake_id) REFERENCES public.intakes (organization_id, id),
  FOREIGN KEY (organization_id, exit_id) REFERENCES public.exits (organization_id, id)
);

CREATE INDEX movement_signatures_intake ON public.movement_signatures (organization_id, intake_id)
  WHERE intake_id IS NOT NULL;
CREATE INDEX movement_signatures_exit ON public.movement_signatures (organization_id, exit_id)
  WHERE exit_id IS NOT NULL;

CREATE TRIGGER movement_signatures_stamp BEFORE INSERT ON public.movement_signatures
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.movement_signatures ENABLE ALWAYS TRIGGER movement_signatures_stamp;
CREATE TRIGGER movement_signatures_append_only
  BEFORE UPDATE OR DELETE ON public.movement_signatures
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.movement_signatures ENABLE ALWAYS TRIGGER movement_signatures_append_only;
CREATE TRIGGER movement_signatures_no_truncate BEFORE TRUNCATE ON public.movement_signatures
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.movement_signatures ENABLE ALWAYS TRIGGER movement_signatures_no_truncate;
