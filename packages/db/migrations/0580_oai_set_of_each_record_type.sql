-- Each stored OAI-PMH datestamp row's record type (S-298, D-478; builds on
-- D-345's collection_id).
--
-- record_type_key: the record type the record had when the background pass
-- last saw it shown (records.record_type_key, NULL when it has none). The
-- pass writes it once per pass, so a header can name its `type:<key>` set
-- without a join per record, and a change of type moves the record's
-- datestamp, so an incremental harvest of the type's set sees it arrive. A
-- row marked deleted keeps the type it had when it was last shown.
--
-- Written by the background pass (public-subjects.ts) on the staff role,
-- which already holds INSERT and UPDATE on the table (roles.ts). No foreign
-- key, as for record_id and collection_id: the mark of a deleted record
-- survives it.

ALTER TABLE public.oai_datestamps
  ADD COLUMN record_type_key text
    CHECK (record_type_key ~ '^[a-z][a-z0-9_-]{0,63}$');

-- A type set's list pages by (stamp, record_id) among the rows of that type.
CREATE INDEX oai_datestamps_by_record_type
  ON public.oai_datestamps (organization_id, site_id, record_type_key, stamp, record_id)
  WHERE record_type_key IS NOT NULL;
