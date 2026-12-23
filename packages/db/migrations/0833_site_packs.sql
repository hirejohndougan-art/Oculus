-- Which installed packs a site's page builder offers (S-520, D-283,
-- D-731). Numbered from chat L7's own range in docs/BUILD-LEAN.md (0740 to
-- 0749).
--
-- One row per pack a site's manager has chosen; none, and the site offers
-- none. It goes with the pack when a system manager removes it, so a pack
-- installed again is offered only where it is chosen again. Nothing public
-- reads this: a preset is copied into a page's draft (D-283).

CREATE TABLE public.site_packs (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  pack_key text NOT NULL REFERENCES public.packs (key) ON DELETE CASCADE,
  offered_by uuid NOT NULL REFERENCES public.users (id),
  offered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, site_id, pack_key),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_packs_pack ON public.site_packs (pack_key);
