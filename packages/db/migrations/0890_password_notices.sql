-- When a person whose password is still stored the old way was told that
-- it will stop working (S-139, D-870).
--
-- Passwords hashed with scrypt (before 0252) are replaced at the person's
-- next sign-in. The update that stops accepting them (0891) is installed
-- only after everyone who still has one was emailed; this is when, so each
-- person is told once (packages/db/src/password-notices.ts). NULL for
-- everyone else.
ALTER TABLE public.users ADD COLUMN password_notice_at timestamptz;
