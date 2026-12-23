-- Community records under their own protocol, for signed-in visitors (S-658,
-- D-800). Numbered from chat L14's own range in docs/BUILD-LEAN.md (0810 to
-- 0819).
--
-- 0665 showed a community record under a protocol only when the protocol was
-- open and in its time of year, because nobody could sign in yet. Now its own
-- protocol lets through whoever 0553's rule lets past a record's: a signed-in
-- visitor of the protocol's own site whom 0660's visitor_sees_protocol
-- answers for (their live session, named by this transaction only, and their
-- groups now), never outside the protocol's time of year. Every read that
-- names no such session (anyone's, all the staff's) answers as before: these
-- functions take the place of 0665's and change no table.

CREATE OR REPLACE FUNCTION public.community_record_shown(c public.community_records)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.state = 'published'
     AND (c.protocol_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.cultural_protocols p
            JOIN public.organizations o ON o.id = p.organization_id
            CROSS JOIN LATERAL (SELECT to_char(now() AT TIME ZONE o.time_zone, 'MM-DD') AS day) t
            WHERE p.organization_id = c.organization_id AND p.id = c.protocol_id
              AND (p.season_from IS NULL
                   OR CASE WHEN p.season_from <= p.season_to
                           THEN t.day BETWEEN p.season_from AND p.season_to
                           ELSE t.day >= p.season_from OR t.day <= p.season_to END)
              AND (p.access = 'open'
                   OR public.visitor_sees_protocol(p.organization_id, p.id))))
$$;

-- As 0665's, with `membersOnly`: whether its protocol keeps it from anyone
-- who isn't signed in, so the page can say so to those it is shown to.
CREATE OR REPLACE FUNCTION public.public_community_records(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'voice', c.voice,
           'credit', c.credit,
           'author', c.author,
           'title', c.title,
           'description', c.description,
           'dates', c.dates,
           'names', c.names,
           'language', c.language,
           'membersOnly', EXISTS (
             SELECT 1 FROM public.cultural_protocols p
             WHERE p.organization_id = c.organization_id AND p.id = c.protocol_id
               AND p.access <> 'open'))
         ORDER BY c.made_at, c.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.community_records c
    ON c.organization_id = r.organization_id AND c.record_id = r.id
  WHERE r.organization_id = p_org AND r.id = p_record
    AND public.record_public_on_site(r, p_site)
    AND public.community_record_shown(c)
$$;
