-- Insurance policies may name loans (T-170c2a, D-469; core: treatments.ts).
--
-- A policy names objects and units (`recordIds`, 0 to 500) and loans in or
-- out (`loanIds`, 0 to 200), at least one of the two. Every record a named
-- loan names counts as named for who may read and save the policy; the
-- service checks that. The table keeps the shape for every writer.

ALTER TABLE public.insurance_policies DROP CONSTRAINT insurance_policies_records;

ALTER TABLE public.insurance_policies ADD CONSTRAINT insurance_policies_records CHECK (
  jsonb_typeof(definition -> 'recordIds') = 'array'
  AND jsonb_array_length(definition -> 'recordIds') <= 500
  AND (NOT definition ? 'loanIds' OR (
    jsonb_typeof(definition -> 'loanIds') = 'array'
    AND jsonb_array_length(definition -> 'loanIds') <= 200))
  AND jsonb_array_length(definition -> 'recordIds')
      + CASE WHEN jsonb_typeof(definition -> 'loanIds') = 'array'
             THEN jsonb_array_length(definition -> 'loanIds') ELSE 0 END >= 1);

-- The policies naming a loan (any version), for its screen.
CREATE INDEX insurance_policies_loans_named ON public.insurance_policies
  USING gin ((definition -> 'loanIds'));
