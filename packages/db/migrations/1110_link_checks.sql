-- The weekly check for broken links (T-209c, D-1101). Numbered from group
-- G12's range (1110 to 1119). Nothing that is there changes.
--
-- site_link_sweeps: how far reading a site's published pages for their links
-- has got. `started_at` marks the sweep; `after_part` the last page read;
-- `finished_at` is empty while it goes on. A site with no row was never read.
--
-- site_links: every link the last sweep found, one row per place and where
-- the link goes. `place` is a page or global block (`page/<id>`,
-- `global/<id>`), a menu (`menu/main`), the `header`, the `footer`, or a page
-- Oculus draws (`arranged/item`). `target` is a web address, or the ID of the
-- record or page it goes to.
--
-- site_link_checks: what each web address answered, once per site whatever
-- the number of places. `failures` counts checks in a row that failed: one is
-- told of from the second. `next_at` is when it is due; a run claims one by
-- moving that on, so a run that dies leaves it for a later one.

CREATE TABLE public.site_link_sweeps (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  started_at timestamptz NOT NULL,
  after_part uuid,
  finished_at timestamptz,
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT site_link_sweeps_order CHECK (finished_at >= started_at)
);

CREATE TABLE public.site_links (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  place text NOT NULL CONSTRAINT site_links_place
    CHECK (place ~ '^(?:(?:page|global)/[0-9a-f-]{36}|(?:menu|arranged)/[A-Za-z0-9_-]{1,80}|header|footer)$'),
  kind text NOT NULL CONSTRAINT site_links_kind CHECK (kind IN ('url', 'record', 'page')),
  target text NOT NULL CONSTRAINT site_links_target CHECK (char_length(target) BETWEEN 1 AND 2000),
  target_hash text NOT NULL CONSTRAINT site_links_hash CHECK (target_hash ~ '^[0-9a-f]{64}$'),
  label text NOT NULL CONSTRAINT site_links_label CHECK (char_length(label) <= 200),
  sweep timestamptz NOT NULL,
  PRIMARY KEY (organization_id, site_id, place, target_hash),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);
CREATE INDEX site_links_by_target ON public.site_links (organization_id, site_id, target_hash);

CREATE TABLE public.site_link_checks (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  target_hash text NOT NULL CONSTRAINT site_link_checks_hash CHECK (target_hash ~ '^[0-9a-f]{64}$'),
  url text NOT NULL CONSTRAINT site_link_checks_url CHECK (char_length(url) BETWEEN 1 AND 2000),
  next_at timestamptz NOT NULL,
  checked_at timestamptz,
  failures integer NOT NULL DEFAULT 0 CONSTRAINT site_link_checks_failures CHECK (failures >= 0),
  problem text CONSTRAINT site_link_checks_problem
    CHECK (problem IN ('not_found', 'server_error', 'no_answer', 'certificate', 'redirects')),
  failed_since timestamptz,
  PRIMARY KEY (organization_id, site_id, target_hash),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT site_link_checks_failing CHECK (
    (failures = 0) = (problem IS NULL) AND (failures = 0) = (failed_since IS NULL))
);
CREATE INDEX site_link_checks_due ON public.site_link_checks (next_at);
