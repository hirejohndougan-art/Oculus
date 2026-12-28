-- A reply to a shared report is accepted once (S-1463).
--
-- Accepting one (0812) saves its photographs, then the check, assessment or
-- treatment it becomes, then marks it accepted, each by itself. Two people at
-- once, or a second try after a stop partway, kept them twice.
--
-- report_reply_acceptances: one row while a reply is being accepted, or was
-- and stopped. `claim` is the try at work, until `claimed_until`; another
-- waits for that. What the reply becomes has its IDs before any of it is
-- saved (its photographs' records in their order, and the check's or
-- assessment's), so the next try carries on from what is there, and the same
-- thing can't be saved twice. `treatment_version` is the treatment's before
-- the reply was added to it. The row goes when the reply is decided.
--
-- STAFF ONLY, as 0812.
CREATE TABLE public.report_reply_acceptances (
  organization_id uuid NOT NULL,
  reply_id uuid NOT NULL,
  claim uuid NOT NULL,
  claimed_until timestamptz NOT NULL,
  photo_ids uuid[] NOT NULL CHECK (cardinality(photo_ids) <= 4),
  became_id uuid NOT NULL,
  treatment_version integer CHECK (treatment_version >= 1),
  PRIMARY KEY (organization_id, reply_id),
  FOREIGN KEY (organization_id, reply_id)
    REFERENCES public.report_share_replies (organization_id, id)
);
