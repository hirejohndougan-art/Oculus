-- Each stored OAI-PMH datestamp row's kind of record (S-501; the stored-kind
-- route S-396 left open).
--
-- kind: the record's kind (records.kind, which never changes, 0005). The
-- public site's /people and /places list only agents or only places among
-- what the site shows; with the kind here, and an index on it, they read
-- those rows alone instead of asking the records table about every row the
-- site shows.
--
-- Rows already here get their record's kind now; a deleted record's mark has
-- none (NULL). Written by the background pass on the staff role, which
-- already holds INSERT and UPDATE on the table (roles.ts); the pass also
-- gives a kind to any row still without one, and never moves a datestamp
-- for it: what the public sees didn't change.

ALTER TABLE public.oai_datestamps
  ADD COLUMN kind text
    CHECK (kind IN ('object', 'archival_unit', 'digital_asset', 'agent', 'place', 'event'));

UPDATE public.oai_datestamps d
SET kind = r.kind
FROM public.records r
WHERE r.organization_id = d.organization_id AND r.id = d.record_id;

-- A page of one kind, newest change first, and its count.
CREATE INDEX oai_datestamps_by_kind
  ON public.oai_datestamps (organization_id, site_id, kind, stamp, record_id)
  WHERE NOT deleted;
