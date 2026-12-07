-- Download links for backups (T-130b, D-285; L1).
--
-- A system manager who signed in again with their two-step code in the last
-- 10 minutes gets a link for one backup: a random token (only its SHA-256
-- is stored), bound to them and to the session that made it, for at most
-- 15 minutes. A backup downloads in parts (each a request of its own, so
-- shared hosts' request and time limits don't cut it off); a part that was
-- sent whole is in `parts_sent` and is never sent again, and once every
-- part has been sent the link is `finished_at` and refused from then on. A
-- part cut off in the middle can be asked for again while the link lasts.
-- `first_used_at` is when the first part started (the change log's
-- `backup_downloaded`). Rows are never deleted by the writer.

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
  parts_sent integer[] NOT NULL DEFAULT '{}',
  finished_at timestamptz,
  CONSTRAINT backup_links_lifetime CHECK (
    expires_at > created_at AND expires_at <= created_at + interval '15 minutes'),
  CONSTRAINT backup_links_finished_shape CHECK (finished_at IS NULL OR first_used_at IS NOT NULL)
);

CREATE INDEX backup_links_run ON public.backup_links (run_id);
CREATE INDEX backup_links_user ON public.backup_links (user_id);
