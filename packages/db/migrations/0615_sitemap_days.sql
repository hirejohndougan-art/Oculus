-- The day each sitemap address last changed, day only (S-440d, D-564;
-- amends D-169 and D-428). Numbered 0615, above main's highest and the
-- numbers docs/SPRINT.md lists as given out (to 0610) and N18's 0611 to 0614.
--
-- sitemap_days: for each public site, one row per record the background
-- pass saw shown there and per live page of the site: a SHA-256 of what the
-- public page shows (a record's public view and its public files; a page's
-- live content) and the day, in the organization's time zone, that it last
-- changed. The day moves only when the fingerprint does, so staff-only
-- edits, notes, holds, recounts and saves that change nothing public never
-- move it; the sitemap shows no time of day, so it never tells when staff
-- worked. A record seen for the first time takes the day of its OAI
-- datestamp (when it was first shown, or its public record last changed);
-- a page takes the day its live version was published (site_pages'
-- changed_at). A record no longer shown, or a page no longer live, loses its
-- row, so one that comes back takes a new day.
--
-- Written by the server's background pass (public-subjects.ts) on the staff
-- role: INSERT, UPDATE and DELETE (roles.ts). Read by the sitemap route.
-- No foreign key to records or pages, as oai_datestamps.

CREATE TABLE public.sitemap_days (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  item_kind text NOT NULL CONSTRAINT sitemap_days_kind CHECK (item_kind IN ('record', 'page')),
  item_id uuid NOT NULL CONSTRAINT sitemap_days_item
    CHECK (item_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  fingerprint text NOT NULL CONSTRAINT sitemap_days_fingerprint CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  day date NOT NULL CONSTRAINT sitemap_days_day CHECK (day >= DATE '2000-01-01'),
  PRIMARY KEY (organization_id, site_id, item_kind, item_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);
