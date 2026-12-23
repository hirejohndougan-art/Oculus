-- Technical metadata of every stored file (S-591, D-771): an image's size,
-- colour and bit depth with the EXIF, IPTC and XMP written in it, a
-- document's page count and version, a recording's length and codecs, in one
-- structured field a content (core technical-metadata.ts). Filled by the
-- background job, a small batch a pass, once the content's format is known
-- (0534). One row per organization and SHA-256, as its format.
--
-- What people wrote into a file can name people and places, so unlike a
-- format result a row goes when no record file holds the content any more
-- (the pass deletes it). STAFF ONLY: the public reader has no privilege here.
--
-- `tried`: every reader the pass had when it read the file, by name, whether
-- or not it had anything to say; a file is read again when the server has a
-- reader it wasn't tried with (exiftool installed later, a newer built-in
-- reader) or its format was identified differently since.
CREATE TABLE public.file_technical_metadata (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_technical_metadata_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- As identified when it was read.
  media_type text NOT NULL CONSTRAINT file_technical_metadata_media_type_format
    CHECK (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  metadata jsonb NOT NULL CONSTRAINT file_technical_metadata_shape
    CHECK (jsonb_typeof(metadata) = 'object' AND jsonb_typeof(metadata -> 'unread') = 'array'
           AND octet_length(metadata::text) <= 131072),
  -- The readers that answered, as they name themselves: "exiftool 12.76".
  readers text[] NOT NULL CONSTRAINT file_technical_metadata_readers
    CHECK (cardinality(readers) BETWEEN 1 AND 8
           AND array_to_string(readers, ',', '*') ~ '^[ -~]+$'
           AND octet_length(array_to_string(readers, ',', '*')) <= 400),
  tried text[] NOT NULL CONSTRAINT file_technical_metadata_tried
    CHECK (cardinality(tried) BETWEEN 1 AND 8
           AND array_to_string(tried, ',', '*') ~ '^[ -~]+$'
           AND octet_length(array_to_string(tried, ',', '*')) <= 400),
  read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, sha256)
);

-- A content whose stored copy couldn't be read, tried again after an hour,
-- doubling to a week, as 0534's waits.
CREATE TABLE public.file_technical_waits (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  sha256 text NOT NULL CONSTRAINT file_technical_waits_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL DEFAULT 1 CONSTRAINT file_technical_waits_attempts_range
    CHECK (attempts BETWEEN 1 AND 1000000),
  retry_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, sha256)
);
