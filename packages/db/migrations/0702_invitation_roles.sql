-- The role an invitation gives when it is accepted (S-473, D-693; on 0009
-- and 0018). Chat L3's own number (BUILD-LEAN.md).
--
-- invitation_roles: at most one row per invitation: the role, the site
-- (NULL: every site) and the unit it is limited to (NULL: the whole
-- catalog), as role_assignments keeps them. It is written in the transaction
-- that makes the invitation and never changes: a role can't be hung on an
-- invitation already sent, by any writer. Replacing or withdrawing the
-- invitation leaves it unused.
--
-- Accepting gives the role in the same transaction as the membership, as
-- granted by the inviter, through role_assignments' own triggers: if the
-- inviter may no longer give it (disabled, or no longer a system manager),
-- or the role or the unit is gone, the person joins without it and someone
-- gives them a role by hand.
--
-- The unit has no foreign key: a pending invitation never keeps a record
-- from being deleted.
--
-- STAFF ONLY. Every trigger here is ENABLE ALWAYS (D-067).
CREATE TABLE public.invitation_roles (
  organization_id uuid NOT NULL,
  invitation_id uuid NOT NULL,
  role text NOT NULL CHECK (role ~ '^[a-z][a-z_]{0,39}$'),
  site_id uuid,
  scope_record_id uuid
    CHECK (scope_record_id IS NULL
           OR scope_record_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  PRIMARY KEY (organization_id, invitation_id),
  FOREIGN KEY (organization_id, invitation_id)
    REFERENCES public.invitations (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.invitation_roles_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'The role an invitation gives never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_fixed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.invitations i
    WHERE i.organization_id = NEW.organization_id AND i.id = NEW.invitation_id
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.created_at >= now()
  ) THEN
    RAISE EXCEPTION 'A role is given to an invitation as it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_new';
  END IF;
  IF public.role_permissions(NEW.organization_id, NEW.role) IS NULL THEN
    RAISE EXCEPTION 'There is no such role in this organization.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_known';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER invitation_roles_check BEFORE INSERT OR UPDATE OR DELETE ON public.invitation_roles
  FOR EACH ROW EXECUTE FUNCTION public.invitation_roles_check();
ALTER TABLE public.invitation_roles ENABLE ALWAYS TRIGGER invitation_roles_check;
