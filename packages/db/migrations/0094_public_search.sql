-- The public search index (T-080d2, D-153).
--
-- public_search_documents: for each public site, one row per record the
-- site shows, holding the words of its public output only (its Dublin Core
-- values, as the background pass read them through the public rules), never
-- a staff-only field. The staff search index (record_term_index) can't serve
-- a public search: it holds every field. A record that stops being shown
-- loses its row at the next pass; the public page reads every hit again
-- through the public reader before showing it, so a record that stopped
-- being public since the last pass is never listed.
--
-- Written by the server's background pass (public-subjects.ts), on the staff
-- role: INSERT, UPDATE and DELETE (roles.ts). Read on the staff role by the
-- public search page, which shows only what the public reader gives back.
-- No foreign key to records: a record's row goes at the next pass.

CREATE TABLE public.public_search_documents (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  record_id uuid NOT NULL
    CHECK (record_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  document tsvector NOT NULL,
  PRIMARY KEY (organization_id, site_id, record_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX public_search_documents_words
  ON public.public_search_documents USING gin (document);
