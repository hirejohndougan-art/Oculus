-- Records too slow for a harvest, on a host that runs Oculus once for each
-- request (S-1469).
--
-- OAI-PMH's lists step past a record whose public read ran out of time twice,
-- and give it a new datestamp once it reads again (S-043b, S-105). Both were
-- remembered in the server's memory, which a one-request process doesn't
-- keep, so a harvest was told "busy" at that record for good. Such a process
-- reads this before a harvest's request and writes back what changed.
--
-- strikes: the timeouts at the larger limit that counted, the last at
-- struck_at. seen_at: the last timeout. stepped_past: left out of the lists
-- since; read_again: it answered after that, and waits for its new datestamp.
-- Only a site's and a record's ID are kept, and no more than is remembered in
-- memory; nothing here is shown to anyone.
CREATE TABLE public.slow_records (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  record_id uuid NOT NULL,
  slow boolean NOT NULL,
  strikes integer NOT NULL CHECK (strikes >= 0),
  struck_at timestamptz,
  seen_at timestamptz NOT NULL,
  stepped_past boolean NOT NULL,
  read_again boolean NOT NULL,
  PRIMARY KEY (organization_id, site_id, record_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);
