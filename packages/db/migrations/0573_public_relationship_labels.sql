-- A published record link's relationship labels for the public pages
-- (T-155b3b, D-524). The public reader can read no table (D-080), and
-- relationship_types (0331) is read by the writer only, so the public host
-- asks this function for the labels of the relationship types its public
-- output names (`PublicOutput.relations`, only on links the output already
-- writes, D-045): `{ key: [label, inverseLabel] }` for those keys only, at
-- most 50 of them. Never a type's note, kinds, version or who changed it.
-- The labels are written to be read on public pages ("photographed",
-- "photographed by").
--
-- SECURITY DEFINER, owned by the migrating owner, search_path pinned, every
-- name qualified, EXECUTE left to PUBLIC (D-064), and listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS.
CREATE FUNCTION public.public_relationship_labels(p_org uuid, p_keys text[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(t.key, jsonb_build_array(
           t.definition ->> 'label', t.definition ->> 'inverseLabel')), '{}'::jsonb)
  FROM public.relationship_types t
  WHERE t.organization_id = p_org
    AND pg_catalog.cardinality(p_keys) <= 50
    AND t.key = ANY (p_keys)
    AND jsonb_typeof(t.definition -> 'label') = 'string'
    AND jsonb_typeof(t.definition -> 'inverseLabel') = 'string'
$$;
