-- Removing an installed pack (S-519, D-283). Numbered from chat L7's own
-- range in docs/BUILD-LEAN.md (0740 to 0749).
--
-- Deleting a pack's row touches no page: a preset is copied into a page
-- when it is used (D-283), so nothing refers to the pack afterwards.
--
-- The change log (0058, D-117) learns the action `deleted`, for the subject
-- `pack` alone: no other definition is ever deleted. Its `before` is the
-- row as an install logs it (key, name, version, SHA-256 and revision,
-- never the pack's whole JSON) and its `after` is empty. A deleted row
-- can't say who deletes it, so the actor is the transaction's
-- `oculus.actor`, which the service sets.
--
-- Installed again, a pack is new: revision 1.

ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_action_known;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_action_known
  CHECK (action IN ('created', 'changed') OR (action = 'deleted' AND subject = 'pack'));

CREATE FUNCTION public.packs_log_removal() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.definition_events
    (organization_id, actor, subject, subject_key, action, before, after)
  VALUES (NULL, nullif(current_setting('oculus.actor', true), ''), 'pack', OLD.key, 'deleted',
          to_jsonb(OLD) - ARRAY['installed_at', 'installed_by', 'pack'], '{}'::jsonb);
  RETURN NULL;
END
$$;

CREATE TRIGGER packs_log_removal AFTER DELETE ON public.packs
  FOR EACH ROW EXECUTE FUNCTION public.packs_log_removal();
ALTER TABLE public.packs ENABLE ALWAYS TRIGGER packs_log_removal;
