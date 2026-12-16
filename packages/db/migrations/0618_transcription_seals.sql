-- Volunteer transcription on the public item page (T-140c, D-606): the
-- transcription form's seals are spent in the database with the page they
-- carried, beside the site forms', the deed form's and the item message
-- form's (S-399, D-400), so a seal posted twice (another process, a reload)
-- adds nothing. The check is widened, never narrowed: every stored seal
-- passes it.
ALTER TABLE public.spent_form_seals DROP CONSTRAINT spent_form_seals_form_check;
ALTER TABLE public.spent_form_seals ADD CONSTRAINT spent_form_seals_form_check
  CHECK (form IN ('site_form', 'deed_form', 'item_message', 'transcription'));
