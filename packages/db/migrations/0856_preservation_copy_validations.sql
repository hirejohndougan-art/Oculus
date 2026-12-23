-- What the operator's JHOVE said of each preservation copy (S-538, D-774):
-- one row a copy, by the copy's SHA-256. A verdict also goes in the copy's
-- preservation history as a PREMIS `validation` event (0565, D-545); this
-- table is what the background job reads to know which copies are still to
-- be checked. `not_checked`: JHOVE failed or gave no verdict, tried again at
-- `retry_at` (an hour, doubling to a week). The row goes with the copy.
-- STAFF ONLY.
CREATE TABLE public.preservation_copy_validations (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT preservation_copy_validations_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  verdict text NOT NULL CONSTRAINT preservation_copy_validations_verdict
    CHECK (verdict IN ('valid', 'not_valid', 'not_well_formed', 'not_checked')),
  -- The program and version that said so: "jhove 1.28.0". Printable ASCII.
  validator text NOT NULL CONSTRAINT preservation_copy_validations_validator_format
    CHECK (validator ~ '^[ -~]{1,120}$' AND validator = btrim(validator)),
  attempts integer NOT NULL DEFAULT 1 CONSTRAINT preservation_copy_validations_attempts
    CHECK (attempts BETWEEN 1 AND 1000000),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retry_at timestamptz,
  PRIMARY KEY (organization_id, sha256),
  CONSTRAINT preservation_copy_validations_retry
    CHECK ((verdict = 'not_checked') = (retry_at IS NOT NULL))
);
