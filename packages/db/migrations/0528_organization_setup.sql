-- The organization's postal address and contact email, and whether its
-- system setup is finished (T-189b, D-534; builds on D-407).
--
-- "Check my setup" asks for the organization's address and a contact email
-- on its organization step (T-189's list: name, address, contact email,
-- time zone). Both are optional and may be cleared again: NULL when not
-- given. The address is up to 500 characters on at most 8 lines, no other
-- control characters; the contact email is stored in lower case with the
-- same shape check as a person's address (0009).
--
-- setup_finished_at is set when a system manager presses "Finish" on the
-- check's last step: until then the admin offers the check to system
-- managers above every screen. Pressing "Finish" again keeps the first
-- time. Who changed the contact details and who finished, and when, are
-- kept beside them, as the time zone's are (0029).

ALTER TABLE public.organizations
  ADD COLUMN contact_address text
    CHECK (contact_address IS NULL OR (
      char_length(contact_address) BETWEEN 1 AND 500
      AND btrim(contact_address) = contact_address
      AND contact_address !~ '[\x01-\x09\x0b-\x1f\x7f]'
      AND array_length(string_to_array(contact_address, E'\n'), 1) <= 8)),
  ADD COLUMN contact_email text
    CHECK (contact_email IS NULL OR (
      length(contact_email) BETWEEN 3 AND 254 AND contact_email = lower(contact_email)
      AND contact_email ~ '^[!-?A-~]+@[a-z0-9.-]+$')),
  ADD COLUMN contact_changed_by uuid REFERENCES public.users (id),
  ADD COLUMN contact_changed_at timestamptz,
  ADD COLUMN setup_finished_by uuid REFERENCES public.users (id),
  ADD COLUMN setup_finished_at timestamptz,
  ADD CONSTRAINT organizations_setup_finished_pair
    CHECK ((setup_finished_at IS NULL) = (setup_finished_by IS NULL));
