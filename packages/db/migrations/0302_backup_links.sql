-- Download links for backups (T-130b, D-285; L1). Built as 0296; numbered
-- 0302 at the merge.
--
-- A system manager who signed in again with their two-step code in the last
-- 10 minutes gets a link for one backup: a random token (only its SHA-256
-- is stored), bound to them and to the session that made it. It must be
-- first used within 15 minutes (`expires_at`); once used it lasts until
-- `used_until` (6 hours after the first use, for a large backup over a slow
-- line). A backup downloads in parts (each a request of its own, so shared
-- hosts' request and time limits don't cut it off); each start of a part is
-- appended to `part_tries`, and a part may be started at most 3 times (a
-- part cut off can be asked for again, but the link can't be used to hand
-- the backup out again and again). `first_used_at` is when the first part
-- was sent (the change log's `backup_downloaded`). Rows are never deleted
-- by the writer.

CREATE TABLE public.backup_links (
  id uuid PRIMARY KEY,
  token_hash bytea NOT NULL UNIQUE
    CONSTRAINT backup_links_token_hash_size CHECK (octet_length(token_hash) = 32),
  run_id uuid NOT NULL REFERENCES public.backup_runs (id),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.sessions (id) ON DELETE CASCADE,
  byte_count bigint NOT NULL CONSTRAINT backup_links_bytes_range CHECK (byte_count >= 0),
  part_bytes bigint NOT NULL CONSTRAINT backup_links_part_range CHECK (part_bytes >= 1048576),
  part_count integer NOT NULL
    CONSTRAINT backup_links_part_count_range CHECK (part_count BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  first_used_at timestamptz,
  used_until timestamptz,
  part_tries integer[] NOT NULL DEFAULT '{}',
  CONSTRAINT backup_links_lifetime CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '15 minutes'),
  CONSTRAINT backup_links_use_shape CHECK (
    (first_used_at IS NULL) = (used_until IS NULL)
    AND (used_until IS NULL OR used_until <= first_used_at + interval '6 hours')),
  CONSTRAINT backup_links_tries_size CHECK (cardinality(part_tries) <= 3 * part_count)
);

CREATE INDEX backup_links_run ON public.backup_links (run_id);
CREATE INDEX backup_links_user ON public.backup_links (user_id);
