-- A public record's TK and BC Labels and Notices for the public sites
-- (T-173b, D-600; the Labels themselves are 0572's, T-173a).
--
-- public_record_labels: the Labels and Notices of a record public on the
-- site, in the order the record shows them: Oculus's code, the community
-- that applied it, the community's own wording and its language. Nothing
-- for a record that isn't public there (or doesn't exist, or is another
-- organization's): the public reader can't tell these apart. The Hub
-- project ID, who set the list and when stay staff-only.
--
-- SECURITY DEFINER like the other public reader functions (S-019, D-080),
-- so the public reader needs no privilege on record_cultural_labels.

CREATE FUNCTION public.public_record_labels(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'code', l.code,
           'community', l.community,
           'text', l.label_text,
           'language', l.language)
         ORDER BY l.position), '[]'::jsonb)
  FROM public.records r
  JOIN public.record_cultural_labels l
    ON l.organization_id = r.organization_id AND l.record_id = r.id
  WHERE r.organization_id = p_org AND r.id = p_record
    AND public.record_public_on_site(r, p_site)
$$;
