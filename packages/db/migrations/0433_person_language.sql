-- A person's own language in the admin (T-139a4, D-406).
--
-- NULL (the default) follows the browser's languages; otherwise a language
-- tag as core keeps it (languages.ts `languageTag`: lowercase, a primary
-- subtag and up to two more). Which tags may be chosen (the languages
-- Oculus has a catalog for) is core's, checked before the write; this
-- check only keeps the column a tag. Changed by the person alone, through
-- `PUT /api/me/language`.

ALTER TABLE public.users
  ADD COLUMN language text
    CONSTRAINT users_language_tag CHECK (language ~ '^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$');
