-- Which hidden assets stand for a page of cards, in one call (S-416, on
-- T-132c, D-404). Numbered 0445: round 3's range for N2 (docs/SPRINT.md).
--
-- Each picture-less card on Browse, search and the home page asked
-- public_hidden_asset_for (0436) once: one more read-only transaction per
-- card. public_hidden_assets_for answers a list of record IDs at once, by
-- the very same rule (it calls public_hidden_asset_for for each): a row
-- (record_id, asset_id) for each record a hidden, published asset stands
-- for, none for the rest. At most the first 100 IDs are looked at (a page
-- of cards is 24 to 48); NULLs and repeats are ignored.
--
-- SECURITY DEFINER, owned by the migrating owner, search_path pinned, every
-- name qualified, EXECUTE left to PUBLIC (D-064), listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS, as 0436's. The public pages read an asset other
-- than the record itself through `readPublicRecord` before drawing anything.

CREATE FUNCTION public.public_hidden_assets_for(p_org uuid, p_site uuid, p_records uuid[])
RETURNS TABLE (record_id uuid, asset_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT x.record_id, x.asset_id
  FROM (
    SELECT r.id AS record_id, public.public_hidden_asset_for(p_org, p_site, r.id) AS asset_id
    FROM (SELECT DISTINCT u.id
          FROM pg_catalog.unnest(p_records[1:100]) AS u(id)
          WHERE u.id IS NOT NULL) r
  ) x
  WHERE x.asset_id IS NOT NULL
$$;
