-- Archivematica: a transfer folder of each organization's own, and a bag
-- sent before (S-540, D-752; D-548). Built with chat L9's numbers (0760 to
-- 0769); renumber above main's highest at the merge.
--
-- own_folder: the transfer's file is in the organization's own transfer
-- folder (OCULUS_ARCHIVEMATICA_TRANSFER_DIRS), not in its folder inside the
-- one every organization shares. Fixed when the transfer is asked for, so a
-- setting changed while one is under way never moves or loses its file.
-- Every transfer before this used the shared folder.
ALTER TABLE public.archivematica_transfers
  ADD COLUMN own_folder boolean NOT NULL DEFAULT false;

-- Whether a bag was sent before.
CREATE INDEX archivematica_transfers_bag
  ON public.archivematica_transfers (organization_id, bag_id);
