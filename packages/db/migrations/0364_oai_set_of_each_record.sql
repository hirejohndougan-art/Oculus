-- Each stored OAI-PMH datestamp row's set (S-299, D-345; amends D-336).
--
-- collection_id: the collection set (`collection:<record ID>`) the record
-- was in when the background pass last saw it shown: the top-level
-- archival unit it sits under on the site, through records the site shows
-- (D-336's rule), or NULL when it is in none. The pass works it out once
-- per pass, so a header carries its setSpec without a walk up the tree per
-- record, and a change of set moves the record's datestamp. A row marked
-- deleted keeps the set it was in when it was last shown.
--
-- former_collection_id: the set the record was last moved out of while
-- shown, so that set's list gives it a deleted header (an incremental
-- harvest of the set alone sees it leave). Only the latest one is kept.
--
-- Written by the background pass (public-subjects.ts) on the staff role,
-- which already holds INSERT and UPDATE on the table (roles.ts). No foreign
-- keys, as for record_id: the mark of a deleted record survives it.

ALTER TABLE public.oai_datestamps
  ADD COLUMN collection_id uuid
    CHECK (collection_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  ADD COLUMN former_collection_id uuid
    CHECK (former_collection_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

-- A set's list pages by (stamp, record_id) among the rows in it or that left it.
CREATE INDEX oai_datestamps_by_collection
  ON public.oai_datestamps (organization_id, site_id, collection_id, stamp, record_id)
  WHERE collection_id IS NOT NULL;
CREATE INDEX oai_datestamps_by_former_collection
  ON public.oai_datestamps (organization_id, site_id, former_collection_id, stamp, record_id)
  WHERE former_collection_id IS NOT NULL;
