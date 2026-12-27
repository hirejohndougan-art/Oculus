-- The organization a person worked in last (S-2210): where a system
-- manager's next sign-in opens, so they aren't asked to choose one each time.
--
-- Set when a session becomes full and when it moves to another organization.
-- NULL until then. It gives no right: whether the person may work there is
-- checked by session_access_ok at every sign-in, as for one they choose.

ALTER TABLE public.users
  ADD COLUMN last_organization_id uuid REFERENCES public.organizations (id) ON DELETE SET NULL;
