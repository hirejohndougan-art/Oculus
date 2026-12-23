-- A conservator's reply to a shared report (T-176c, D-682): what the person
-- with a link (0691) sends back, waiting for staff to accept or dismiss.
-- Numbered after 0627, so it writes out again, whole, every view and check
-- the file jobs read (D-171's note; api/stored-content-kinds.test.ts).
--
-- STAFF ONLY: the public reader has no privilege here. What is sent changes
-- nothing on the record until someone accepts it.
--
-- 1. A link takes replies only when it was made to.
ALTER TABLE public.report_shares ADD COLUMN allow_reply boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.report_shares_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'A report''s link is never deleted: revoke it instead.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_shares_kept';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new link is open.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_shares_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL
     OR (NEW.organization_id, NEW.id, NEW.kind, NEW.report_id, NEW.record_id, NEW.location_id,
         NEW.token_hash, NEW.note, NEW.created_by, NEW.created_at, NEW.expires_at,
         NEW.allow_reply)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.kind, OLD.report_id, OLD.record_id, OLD.location_id,
         OLD.token_hash, OLD.note, OLD.created_by, OLD.created_at, OLD.expires_at,
         OLD.allow_reply) THEN
    RAISE EXCEPTION 'A link never changes, except to be revoked once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_shares_kept';
  END IF;
  RETURN NEW;
END
$$;

-- 2. report_share_replies: what was sent, by whom (the name they gave), and
--    what staff did with it: once accepted, the report it became. What was
--    sent never changes, and none is deleted.
CREATE TABLE public.report_share_replies (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  share_id uuid NOT NULL,
  sender_name text NOT NULL CHECK (char_length(sender_name) BETWEEN 1 AND 200
    AND sender_name !~ '[\x01-\x1f\x7f-\x9f]'),
  recommendations text NOT NULL CHECK (char_length(recommendations) BETWEEN 1 AND 2000),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'accepted', 'dismissed')),
  decided_by uuid REFERENCES public.users (id),
  decided_at timestamptz,
  became_kind text CHECK (became_kind IN ('condition_check', 'treatment', 'assessment')),
  became_id uuid,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, share_id) REFERENCES public.report_shares (organization_id, id),
  CONSTRAINT report_share_replies_decided CHECK (
    (state = 'waiting') = (decided_by IS NULL) AND (decided_by IS NULL) = (decided_at IS NULL)
    AND (state = 'accepted') = (became_kind IS NOT NULL)
    AND (became_kind IS NULL) = (became_id IS NULL))
);

CREATE INDEX report_share_replies_share
  ON public.report_share_replies (organization_id, share_id, received_at DESC);

CREATE FUNCTION public.report_share_replies_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  link public.report_shares;
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'A reply to a shared report is never deleted: dismiss it instead.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_share_replies_kept';
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Whatever the service checked: only an open link made to take replies.
    SELECT * INTO link FROM public.report_shares s
    WHERE s.organization_id = NEW.organization_id AND s.id = NEW.share_id
    FOR SHARE;
    IF link.id IS NOT NULL AND (NOT link.allow_reply OR link.revoked_at IS NOT NULL
        OR link.expires_at <= clock_timestamp()) THEN
      RAISE EXCEPTION 'This link doesn''t take replies.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'report_share_replies_open_link';
    END IF;
    IF NEW.state <> 'waiting' THEN
      RAISE EXCEPTION 'A new reply waits for staff.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'report_share_replies_kept';
    END IF;
    NEW.received_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF OLD.state <> 'waiting'
     OR (NEW.organization_id, NEW.id, NEW.share_id, NEW.sender_name, NEW.recommendations,
         NEW.received_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.share_id, OLD.sender_name, OLD.recommendations,
         OLD.received_at) THEN
    RAISE EXCEPTION 'What was sent never changes, and a reply is decided once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_share_replies_kept';
  END IF;
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER report_share_replies_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.report_share_replies
  FOR EACH ROW EXECUTE FUNCTION public.report_share_replies_guard();
ALTER TABLE public.report_share_replies ENABLE ALWAYS TRIGGER report_share_replies_guard;
CREATE TRIGGER report_share_replies_no_truncate BEFORE TRUNCATE ON public.report_share_replies
  FOR EACH STATEMENT EXECUTE FUNCTION public.report_share_replies_guard();
ALTER TABLE public.report_share_replies ENABLE ALWAYS TRIGGER report_share_replies_no_truncate;

-- 3. report_share_reply_files: its photographs (JPEG or PNG by their bytes,
--    at most 10 MiB and four a reply), the organization's content-addressed
--    copies like any other (M-002, D-086): counted in its quota, scanned for
--    viruses (S-040), checked by the fixity pass and freed only by the
--    purge. A row never changes; it goes when the reply is accepted (its
--    copy is then a record's file) or dismissed, `removed` logged first.
CREATE TABLE public.report_share_reply_files (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  reply_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 4),
  sha256 text NOT NULL CONSTRAINT report_share_reply_files_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT report_share_reply_files_byte_size_range
    CHECK (byte_size BETWEEN 1 AND 10485760),
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png')),
  original_name text NOT NULL CHECK (char_length(original_name) BETWEEN 1 AND 255
    AND original_name !~ '[\x01-\x1f\x7f-\x9f/\\]'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT report_share_reply_files_place UNIQUE (organization_id, reply_id, position),
  FOREIGN KEY (organization_id, reply_id)
    REFERENCES public.report_share_replies (organization_id, id)
);

CREATE INDEX report_share_reply_files_content
  ON public.report_share_reply_files (organization_id, sha256);

CREATE FUNCTION public.report_share_reply_files_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A photograph sent with a reply never changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'report_share_reply_files_fixed';
  END IF;
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'report_share_reply_files_same_size';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER report_share_reply_files_check
  BEFORE INSERT OR UPDATE ON public.report_share_reply_files
  FOR EACH ROW EXECUTE FUNCTION public.report_share_reply_files_check();
ALTER TABLE public.report_share_reply_files
  ENABLE ALWAYS TRIGGER report_share_reply_files_check;

-- 4. report_share_reply_file_events: what happened to a photograph's copy,
--    append-only, the same kinds and columns as 0593's, for the purge.
CREATE TABLE public.report_share_reply_file_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign key: a removed photograph's row is gone, and the log outlives it.
  file_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT report_share_reply_file_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT report_share_reply_file_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT report_share_reply_file_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT report_share_reply_file_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX report_share_reply_file_events_content
  ON public.report_share_reply_file_events (organization_id, sha256, occurred_at);

CREATE TRIGGER report_share_reply_file_events_stamp
  BEFORE INSERT ON public.report_share_reply_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER report_share_reply_file_events_append_only
  BEFORE UPDATE OR DELETE ON public.report_share_reply_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER report_share_reply_file_events_no_truncate
  BEFORE TRUNCATE ON public.report_share_reply_file_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.report_share_reply_file_events
  ENABLE ALWAYS TRIGGER report_share_reply_file_events_stamp;
ALTER TABLE public.report_share_reply_file_events
  ENABLE ALWAYS TRIGGER report_share_reply_file_events_append_only;
ALTER TABLE public.report_share_reply_file_events
  ENABLE ALWAYS TRIGGER report_share_reply_file_events_no_truncate;

-- 5. The file jobs' views and checks, with these photographs beside the
--    other kinds: every kind written out again, whole, as 0627 did.
CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_logos
  UNION ALL
  SELECT organization_id, sha256, byte_size::bigint FROM public.ead_imports WHERE in_store
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.deed_form_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_media
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.preservation_copies
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.item_message_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.nagpra_consultation_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.report_share_reply_files;

CREATE OR REPLACE VIEW public.stored_content_events AS
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.stored_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.accession_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.site_logo_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.deed_form_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.ead_import_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.site_media_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.preservation_copy_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.item_message_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.nagpra_consultation_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.report_share_reply_file_events;

CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, content text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stored_files f
                 WHERE f.organization_id = organization AND f.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.accession_files a
                 WHERE a.organization_id = organization AND a.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_logos l
                 WHERE l.organization_id = organization AND l.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.ead_imports e
                 WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store)
      OR EXISTS (SELECT 1 FROM public.deed_form_files d
                 WHERE d.organization_id = organization AND d.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_media m
                 WHERE m.organization_id = organization AND m.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.preservation_copies p
                 WHERE p.organization_id = organization AND p.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.item_message_files i
                 WHERE i.organization_id = organization AND i.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.nagpra_consultation_files n
                 WHERE n.organization_id = organization AND n.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.report_share_reply_files r
                 WHERE r.organization_id = organization AND r.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;

CREATE OR REPLACE FUNCTION public.stored_content_same_size(organization uuid, content text,
  bytes bigint)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.stored_files f
                     WHERE f.organization_id = organization AND f.sha256 = content
                       AND f.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.accession_files a
                     WHERE a.organization_id = organization AND a.sha256 = content
                       AND a.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.site_logos l
                     WHERE l.organization_id = organization AND l.sha256 = content
                       AND l.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.ead_imports e
                     WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store
                       AND e.byte_size <> $3)
     AND NOT EXISTS (SELECT 1 FROM public.deed_form_files d
                     WHERE d.organization_id = organization AND d.sha256 = content
                       AND d.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.site_media m
                     WHERE m.organization_id = organization AND m.sha256 = content
                       AND m.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.preservation_copies p
                     WHERE p.organization_id = organization AND p.sha256 = content
                       AND p.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.item_message_files i
                     WHERE i.organization_id = organization AND i.sha256 = content
                       AND i.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.nagpra_consultation_files n
                     WHERE n.organization_id = organization AND n.sha256 = content
                       AND n.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.report_share_reply_files r
                     WHERE r.organization_id = organization AND r.sha256 = content
                       AND r.byte_size <> bytes)
$$;

-- 6. The fixity pass checks these photographs too: 0627's view written out
--    again, whole, with them added.
CREATE OR REPLACE VIEW public.fixity_contents AS
  WITH held AS (
    SELECT organization_id, sha256, byte_size, created_at AS held_at FROM public.stored_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.accession_files
    UNION ALL
    -- A logo's or picture's set_at moves when its description changes (no
    -- bytes read): its last attach comes from its own log (second review).
    SELECT l.organization_id, l.sha256, l.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_logo_events e
                     WHERE e.organization_id = l.organization_id AND e.sha256 = l.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_logos l
    UNION ALL
    SELECT organization_id, sha256, byte_size::bigint, created_at FROM public.ead_imports
    WHERE in_store
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.deed_form_files
    UNION ALL
    SELECT m.organization_id, m.sha256, m.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_media_events e
                     WHERE e.organization_id = m.organization_id AND e.sha256 = m.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_media m
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.item_message_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.nagpra_consultation_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.report_share_reply_files),
  contents AS (
    SELECT organization_id, sha256, max(byte_size) AS byte_size, max(held_at) AS stored_at
    FROM held
    GROUP BY organization_id, sha256)
  SELECT c.organization_id, c.sha256, c.byte_size, c.stored_at,
         CASE WHEN x.checked_at > c.stored_at THEN x.outcome END AS outcome,
         CASE WHEN x.checked_at > c.stored_at THEN x.checked_at END AS checked_at,
         greatest(x.last_ok_at, c.stored_at) AS good_at
  FROM contents c
  LEFT JOIN public.file_fixity x
    ON x.organization_id = c.organization_id AND x.sha256 = c.sha256 AND x.location = 'primary';
