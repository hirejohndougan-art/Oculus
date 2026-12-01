-- Argon2id password hashes (U-004, D-202). Numbered 0252, reserved in
-- docs/SPRINT.md above main's highest and every reservation.
--
-- New hashes are Argon2id at OWASP's m=19456 KiB, t=2, p=1 (core's
-- passwords.ts): `$argon2id$v=19$m=19456,t=2,p=1$<22 base64>$<43 base64>`.
-- Every hash made before this is scrypt at ln=14, r=8, p=5 and stays
-- valid: a person's is replaced by an Argon2id hash at their next
-- successful sign-in (accounts.ts `signIn`, only if the row still holds the
-- hash that was checked).
--
-- password_hash_ok (0009) allows exactly the settings core accepts
-- (ALLOWED_ARGON2ID_SETTINGS and ALLOWED_SCRYPT_SETTINGS), nothing looser:
-- a hash with any other settings can't be stored, as before. Replacing the
-- function doesn't re-check existing rows; every one of them is a 0009
-- scrypt hash, which the new function still allows.
CREATE OR REPLACE FUNCTION public.password_hash_ok(h text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT h ~ '^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
      OR h ~ '^\$scrypt\$ln=14,r=8,p=5\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
$$;

-- Site passwords (0072): the CHECK allowed only `$scrypt$` hashes. A site
-- password set from now on is Argon2id. A site's stored scrypt hash is NOT
-- re-hashed at an unlock (D-202): every change to the row must raise its
-- version (site_passwords_version_step), which ends every unlock of that
-- site, and allowing a hash-only change without one would let the writer
-- swap a site's password silently. Settings › Sites shows such a hash as
-- `outdated` (S-091) and asks a system manager to set the password again;
-- until then it keeps unlocking the site.
--
-- The check stays as loose as 0072's on purpose (the algorithm and a
-- length), so no row stored under it fails here; core decides which
-- settings it will run, and a hash it won't is `unusable`.
ALTER TABLE public.site_passwords DROP CONSTRAINT site_passwords_password_hash_check;
ALTER TABLE public.site_passwords ADD CONSTRAINT site_passwords_password_hash_check
  CHECK (password_hash IS NULL
         OR (password_hash ~ '^\$(scrypt|argon2id)\$' AND length(password_hash) <= 400));
