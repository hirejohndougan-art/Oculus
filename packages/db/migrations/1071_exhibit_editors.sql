-- A person may be given one exhibit, or several, to edit and nothing else of
-- the site (T-207f, D-1061), and sends it to a site manager to be published.
--
-- site_exhibit_editors: who may edit which exhibit. Only a member of the
-- organization, only an exhibit the site has: both keys go with it, so taking
-- an exhibit off the site takes its editors off too. Holding one is no role:
-- it gives nothing anywhere else.
-- site_exhibit_reviews: where an exhibit's review stands, one row at most:
-- sent by an editor, or sent back by a site manager with a note. Gone once
-- the exhibit is published or its draft is thrown away.
-- Nothing that is there changes. Safe to run again.
CREATE TABLE IF NOT EXISTS public.site_exhibit_editors (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  exhibit_id uuid NOT NULL,
  user_id uuid NOT NULL,
  granted_by uuid NOT NULL REFERENCES public.users (id),
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, exhibit_id, user_id),
  FOREIGN KEY (organization_id, site_id, exhibit_id)
    REFERENCES public.site_page_parts (organization_id, site_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, user_id)
    REFERENCES public.organization_members (organization_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS site_exhibit_editors_person
  ON public.site_exhibit_editors (organization_id, user_id);

CREATE TABLE IF NOT EXISTS public.site_exhibit_reviews (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  exhibit_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('sent', 'returned')),
  by_user uuid NOT NULL REFERENCES public.users (id),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  note text CHECK (note IS NULL OR (note <> '' AND length(note) <= 2000)),
  -- What of the exhibit was sent, so a change made since shows.
  tag text NOT NULL CHECK (length(tag) <= 100),
  PRIMARY KEY (organization_id, site_id, exhibit_id),
  FOREIGN KEY (organization_id, site_id, exhibit_id)
    REFERENCES public.site_page_parts (organization_id, site_id, id) ON DELETE CASCADE
);
