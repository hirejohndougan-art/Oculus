-- When a Claude connection's tokens were last replaced (S-1411): the answer
-- with the new ones can be lost on its way, and the app then asks again with
-- the refresh token it still has. For a minute after the replacement, and
-- once, that gets new tokens instead of ending the connection.
--
-- NULL (every stored row, and after such a second answer): no such minute,
-- so a replaced token presented again ends the connection, as before.

ALTER TABLE public.connector_grants ADD COLUMN refreshed_at timestamptz;
