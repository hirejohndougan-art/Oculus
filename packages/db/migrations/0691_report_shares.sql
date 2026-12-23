-- Links that show one condition, treatment or assessment report to someone
-- without an account (T-176b2, D-681; core: `@oculus/core/report-shares`,
-- D-466; service: report-shares.ts).
--
-- STAFF ONLY: the public reader has no privilege here. The page a link
-- opens finds it by its secret's hash, through the service.
--
-- report_shares: one row a link. Its secret is never stored, only its
-- SHA-256, so this table can't be used to open a report. A link names one
-- report and what the report is about (a record, or a container for an
-- assessment of one), expires at most 30 days after it was made, and may be
-- revoked once. Nothing else ever changes, and none is deleted.
--
-- report_share_events: that a link was made, opened, its PDF taken, or
-- revoked, and when. Who opened it is never kept (no address, no browser).
-- Insert only. An opening within an hour of the last one isn't written
-- again (the service).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.report_shares (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CHECK (kind IN ('condition_check', 'treatment', 'assessment')),
  report_id uuid NOT NULL,
  record_id uuid,
  location_id uuid,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  note text CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 200
    AND note !~ '[\x01-\x1f\x7f-\x9f]' AND btrim(note) <> '')),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT report_shares_token_unique UNIQUE (token_hash),
  CONSTRAINT report_shares_about CHECK (
    (record_id IS NOT NULL AND location_id IS NULL)
    OR (record_id IS NULL AND location_id IS NOT NULL AND kind = 'assessment')),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, location_id)
    REFERENCES public.storage_locations (organization_id, id),
  CONSTRAINT report_shares_lifetime
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '30 days'),
  CONSTRAINT report_shares_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE INDEX report_shares_record ON public.report_shares (organization_id, record_id)
  WHERE record_id IS NOT NULL;
CREATE INDEX report_shares_location ON public.report_shares (organization_id, location_id)
  WHERE location_id IS NOT NULL;

CREATE FUNCTION public.report_shares_guard() RETURNS trigger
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
         NEW.token_hash, NEW.note, NEW.created_by, NEW.created_at, NEW.expires_at)
        IS DISTINCT FROM
        (OLD.organization_id, OLD.id, OLD.kind, OLD.report_id, OLD.record_id, OLD.location_id,
         OLD.token_hash, OLD.note, OLD.created_by, OLD.created_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'A link never changes, except to be revoked once.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'report_shares_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER report_shares_guard BEFORE INSERT OR UPDATE OR DELETE ON public.report_shares
  FOR EACH ROW EXECUTE FUNCTION public.report_shares_guard();
ALTER TABLE public.report_shares ENABLE ALWAYS TRIGGER report_shares_guard;
CREATE TRIGGER report_shares_no_truncate BEFORE TRUNCATE ON public.report_shares
  FOR EACH STATEMENT EXECUTE FUNCTION public.report_shares_guard();
ALTER TABLE public.report_shares ENABLE ALWAYS TRIGGER report_shares_no_truncate;

CREATE TABLE public.report_share_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  share_id uuid NOT NULL,
  what text NOT NULL CHECK (what IN ('made', 'opened', 'downloaded', 'revoked')),
  -- The member of staff who made or revoked it; never who opened it.
  by_user uuid REFERENCES public.users (id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, share_id) REFERENCES public.report_shares (organization_id, id),
  CONSTRAINT report_share_events_by
    CHECK ((what IN ('made', 'revoked')) = (by_user IS NOT NULL))
);

CREATE INDEX report_share_events_share
  ON public.report_share_events (organization_id, share_id, at DESC);

CREATE FUNCTION public.report_share_events_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER report_share_events_stamp BEFORE INSERT ON public.report_share_events
  FOR EACH ROW EXECUTE FUNCTION public.report_share_events_stamp();
ALTER TABLE public.report_share_events ENABLE ALWAYS TRIGGER report_share_events_stamp;
CREATE TRIGGER report_share_events_append_only BEFORE UPDATE OR DELETE ON public.report_share_events
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.report_share_events ENABLE ALWAYS TRIGGER report_share_events_append_only;
CREATE TRIGGER report_share_events_no_truncate BEFORE TRUNCATE ON public.report_share_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.report_share_events ENABLE ALWAYS TRIGGER report_share_events_no_truncate;
