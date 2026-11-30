-- Releasing a false positive (S-040a, D-124). Numbered 0142, reserved in
-- docs/SPRINT.md above main's highest (0137) and every reservation listed
-- there (built as 0071; renumbered 0118, 0125 and 0135 in the Stage 2
-- review, each time main had passed it).
--
-- Until now an infected content was quarantined for good: 0048's guard
-- refuses any change of an infected row, and an operator clearing a scanner's
-- mistake did it by hand, as the owner, with nothing logged. A system manager
-- can now release one, through one dedicated function the guard allows:
--
--   public.release_file_quarantine(organization, sha256, signature, actor, reason)
--
-- It takes the row only while it is still infected with the signature the
-- caller saw (so a stale screen can't release a newer verdict), logs a
-- `released` event with the signature, the reason and who, and puts the
-- content back to `pending` with a new generation: not served until a fresh
-- scan finds it clean, and quarantined again if the scanner still finds
-- something. Nothing else may take a row out of `infected`.
--
-- How the guard knows: the function sets the transaction-local settings
-- `oculus.file_scan_release` (the content's `<organization>/<sha256>`),
-- `oculus.file_scan_release_actor` and `oculus.file_scan_release_reason`
-- just for its one UPDATE, and the guard lets an infected row leave
-- quarantine only when the first names it and the new row has the release's
-- exact shape (pending, nothing found, queued now, a new generation). The
-- guard itself writes the `released` event (the signature, the reason, who)
-- from those settings, in the same transaction, so no way out of quarantine
-- is ever silent: without a valid reason and actor the event's checks
-- refuse it and the release with it. Like 0048's triggers this guards
-- against bugs in Oculus's own code, not against a hostile writer (D-113,
-- review L-c): a writer with direct SQL could set the settings itself, but
-- only by writing the event too. The function is not SECURITY DEFINER: it
-- runs with the caller's privileges (the writer's INSERT and UPDATE), so
-- PUBLIC being able to call it gives the public reader nothing (D-080).
--
-- The reason is kept in the event: 1 to 1000 characters, no control
-- characters, not only spaces.
--
-- Released, not yet found clean (S-040a's review, W14): `released_at` is
-- set by the guard on a release and cleared by it when a scan finds the
-- content clean; nothing else changes it. A server with no scanner serves
-- `pending` and `failed` contents as not scanned (D-113), so without this
-- mark a released content whose fresh scan never ran (the scanner down,
-- then turned off, or a second server without one) would be served never
-- having been found clean. The service refuses to read a content while the
-- mark is set, scanner or not.

ALTER TABLE public.file_scans ADD COLUMN released_at timestamptz
  CONSTRAINT file_scans_released_not_clean CHECK (released_at IS NULL OR state <> 'clean');

ALTER TABLE public.file_scan_events ADD COLUMN reason text
  CONSTRAINT file_scan_events_reason_format
    CHECK (char_length(reason) BETWEEN 1 AND 1000
      AND reason !~ '[\x01-\x1f\x7f-\x9f]' AND btrim(reason) <> '');

ALTER TABLE public.file_scan_events DROP CONSTRAINT file_scan_events_kind;
ALTER TABLE public.file_scan_events ADD CONSTRAINT file_scan_events_kind
  CHECK (kind IN ('clean', 'infected', 'failed', 'rescan', 'released'));

ALTER TABLE public.file_scan_events DROP CONSTRAINT file_scan_events_shape;
ALTER TABLE public.file_scan_events ADD CONSTRAINT file_scan_events_shape CHECK (
  (kind = 'rescan' AND sha256 IS NULL AND queued IS NOT NULL AND signature IS NULL
    AND failure IS NULL AND reason IS NULL)
  OR (kind = 'clean' AND sha256 IS NOT NULL AND queued IS NULL AND signature IS NULL
    AND failure IS NULL AND reason IS NULL)
  OR (kind = 'infected' AND sha256 IS NOT NULL AND queued IS NULL AND signature IS NOT NULL
    AND failure IS NULL AND reason IS NULL)
  OR (kind = 'failed' AND sha256 IS NOT NULL AND queued IS NULL AND signature IS NULL
    AND failure IS NOT NULL AND reason IS NULL)
  -- The signature released, why, and (actor) who.
  OR (kind = 'released' AND sha256 IS NOT NULL AND queued IS NULL AND signature IS NOT NULL
    AND failure IS NULL AND reason IS NOT NULL));

-- 0048's guard, with the one way out of quarantine.
CREATE OR REPLACE FUNCTION public.file_scans_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'file_scans rows are never removed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_scans_kept';
  END IF;
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256 THEN
    RAISE EXCEPTION 'A scan result stays with its content.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_scans_fixed_key';
  END IF;
  IF OLD.state = 'infected' AND (NEW.state <> 'infected'
     OR NEW.quarantined_at IS DISTINCT FROM OLD.quarantined_at
     OR NEW.signature IS DISTINCT FROM OLD.signature) THEN
    -- Released by release_file_quarantine (S-040a): only as it does it,
    -- and logged here, so a release always leaves its event.
    IF NOT (coalesce(current_setting('oculus.file_scan_release', true), '')
              = OLD.organization_id::text || '/' || OLD.sha256
            AND NEW.state = 'pending' AND NEW.signature IS NULL
            AND NEW.quarantined_at IS NULL AND NEW.failure IS NULL
            AND NEW.scanned_at IS NULL AND NEW.attempts = 0
            AND NEW.rescan_requested_at IS NULL AND NEW.leased_until IS NULL
            AND NEW.next_attempt_at IS NOT NULL
            AND NEW.generation IS DISTINCT FROM OLD.generation) THEN
      RAISE EXCEPTION 'An infected file stays quarantined.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'file_scans_quarantine_holds';
    END IF;
    INSERT INTO public.file_scan_events
      (organization_id, id, kind, sha256, signature, reason, actor)
    VALUES (OLD.organization_id, gen_random_uuid(), 'released', OLD.sha256, OLD.signature,
      nullif(current_setting('oculus.file_scan_release_reason', true), ''),
      coalesce(current_setting('oculus.file_scan_release_actor', true), ''));
    NEW.released_at := clock_timestamp();
  ELSIF NEW.state = 'clean' THEN
    -- A scan found it clean: no longer waiting after a release.
    NEW.released_at := NULL;
  ELSE
    -- Only the guard sets or clears the mark.
    NEW.released_at := OLD.released_at;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

-- Releases one quarantined content as a false positive. 'released' when it
-- did; 'not_quarantined' when the content has no row or isn't infected
-- (released already, say); 'changed' when it is infected with another
-- signature than the caller saw. Run inside the caller's transaction; the
-- row is locked first, so two releases of one content can't both log. The
-- guard writes the event; a bad reason or actor fails the whole call.
CREATE FUNCTION public.release_file_quarantine(
  org uuid, content text, seen_signature text, who text, why text
) RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  current_state text;
  current_signature text;
BEGIN
  SELECT s.state, s.signature INTO current_state, current_signature
  FROM public.file_scans s
  WHERE s.organization_id = org AND s.sha256 = content
  FOR UPDATE;
  IF NOT FOUND OR current_state <> 'infected' THEN
    RETURN 'not_quarantined';
  END IF;
  IF current_signature IS DISTINCT FROM seen_signature THEN
    RETURN 'changed';
  END IF;
  PERFORM set_config('oculus.file_scan_release', org::text || '/' || content, true),
    set_config('oculus.file_scan_release_actor', who, true),
    set_config('oculus.file_scan_release_reason', why, true);
  UPDATE public.file_scans s
  SET state = 'pending', signature = NULL, quarantined_at = NULL, failure = NULL,
    scanned_at = NULL, attempts = 0, rescan_requested_at = NULL, leased_until = NULL,
    next_attempt_at = clock_timestamp(),
    generation = CASE WHEN s.generation >= 2147483647 THEN 0 ELSE s.generation + 1 END
  WHERE s.organization_id = org AND s.sha256 = content;
  PERFORM set_config('oculus.file_scan_release', '', true),
    set_config('oculus.file_scan_release_actor', '', true),
    set_config('oculus.file_scan_release_reason', '', true);
  RETURN 'released';
END
$$;

-- The public sites' file list (0076, T-058a) carries the released mark, so
-- the public host refuses a released content not yet found clean exactly
-- as the staff side does, also where no scanner is set up. Otherwise 0076's
-- function unchanged: CREATE OR REPLACE keeps its owner and its grants.
CREATE OR REPLACE FUNCTION public.public_record_files(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id::text,
           'sha256', f.sha256,
           'size', f.byte_size,
           'mediaType', f.media_type,
           'scanState', s.state,
           'scanFailure', s.failure,
           'scanQueued', s.next_attempt_at IS NOT NULL,
           'rescanRequested', s.rescan_requested_at IS NOT NULL,
           'released', s.released_at IS NOT NULL)
         ORDER BY f.created_at, f.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.stored_files f ON f.organization_id = r.organization_id AND f.record_id = r.id
  LEFT JOIN public.file_scans s ON s.organization_id = f.organization_id AND s.sha256 = f.sha256
  WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'digital_asset'
    AND public.record_public_on_site(r, p_site)
$$;
