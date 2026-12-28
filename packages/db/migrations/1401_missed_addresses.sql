-- Addresses people tried on a site that nothing answered (S-2860), so its
-- managers can send the old ones on.
--
-- usage_counts (0622) counts them by day as kind `missed`: the address as
-- typed, without its query, how many times, and never who, as every other
-- count. The check is wider: every row the narrower one (0816) let in passes.
--
-- site_ignored_addresses: those a manager said aren't worth fixing, left out
-- of the list. Nothing else reads it.

ALTER TABLE public.usage_counts
  DROP CONSTRAINT usage_counts_kind;

ALTER TABLE public.usage_counts
  ADD CONSTRAINT usage_counts_kind
    CHECK (kind IN ('view', 'download', 'search', 'search_empty', 'referrer', 'scan', 'page',
                    'missed'));

CREATE TABLE public.site_ignored_addresses (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  address text NOT NULL CONSTRAINT site_ignored_addresses_address
    CHECK (char_length(address) <= 120 AND address ~ '^/[A-Za-z0-9._~/-]+$'),
  PRIMARY KEY (organization_id, site_id, address),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);
