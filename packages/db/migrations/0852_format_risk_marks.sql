-- The organization's own risk marks on file formats (S-590, D-770): what a
-- system manager says of a format, over Oculus's starting list (core
-- format-registry.ts). One row per format, by its PRONOM identifier or,
-- where it has none, its media type: the same key as
-- `coalesce(file_formats.puid, file_formats.media_type)`. A format result's
-- own `risk` (0534) stays as identified; the mark is read over it, so
-- changing or removing a mark touches no file's row. A file that wasn't
-- identified can't be marked. STAFF ONLY: the public reader has no
-- privilege here.
CREATE TABLE public.format_risk_marks (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  format_key text NOT NULL CONSTRAINT format_risk_marks_key_format
    CHECK (format_key ~ '^(x-)?fmt/[0-9]{1,5}$'
           OR format_key ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  -- The format's name when it was marked, shown when nothing holds it any more.
  format_name text NOT NULL CONSTRAINT format_risk_marks_name_format
    CHECK (char_length(format_name) BETWEEN 1 AND 200 AND format_name !~ '[\x01-\x1f\x7f-\x9f]'),
  risk text NOT NULL CONSTRAINT format_risk_marks_risk
    CHECK (risk IN ('preferred', 'acceptable', 'at_risk')),
  reason text NOT NULL CONSTRAINT format_risk_marks_reason_format
    CHECK (char_length(reason) BETWEEN 1 AND 500 AND reason = btrim(reason)
           AND reason !~ '[\x01-\x1f\x7f-\x9f]'),
  marked_by text NOT NULL CONSTRAINT format_risk_marks_marked_by_format
    CHECK (marked_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, format_key)
);
