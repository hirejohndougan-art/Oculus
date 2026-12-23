-- The published functions an agent carried out, for its public EAC-CPF file
-- (S-635, D-683). Numbered 0693, from chat L2's numbers.
--
-- The public reader can read no table (D-080). Like public_records_naming
-- (0153): SECURITY DEFINER, owned by the migrating owner, search_path
-- pinned, every name qualified, EXECUTE left to PUBLIC (D-064), listed in
-- PUBLIC_READER_FUNCTIONS (roles.ts).
--
-- For agent p_record while it is public on site p_site: the IDs of the
-- events public there whose `carried_out_by` field links to it (an ISDF
-- function, D-633), ordered by title then ID, at most p_limit (at most 100).
-- NULL for anything else. IDs only: the field can be staff only or not
-- mapped, so the caller reads each event's public output and names it only
-- when that output itself links to the agent.
CREATE FUNCTION public.public_agent_functions(p_org uuid, p_site uuid, p_record uuid,
  p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
      SELECT jsonb_agg(f.id::text ORDER BY f.title, f.id)
      FROM (
        SELECT c.id, c.title FROM public.records c
        WHERE c.organization_id = p_org AND c.kind = 'event'
          AND jsonb_path_exists(c.fields, 'lax $.carried_out_by[*] ? (@.recordId == $id)',
                                jsonb_build_object('id', t.id::text))
          AND public.record_public_on_site(c, p_site)
        ORDER BY c.title, c.id
        LIMIT least(greatest(coalesce(p_limit, 0), 0), 100)
      ) f), '[]'::jsonb)
  FROM public.records t
  WHERE t.organization_id = p_org AND t.id = p_record AND t.kind = 'agent'
    AND public.record_public_on_site(t, p_site)
$$;
