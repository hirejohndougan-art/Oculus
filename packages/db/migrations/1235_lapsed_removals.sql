-- A request to remove a system manager that nobody confirmed in its seven
-- days can be closed by the next one (S-1612; full review run F12). Amends
-- 0339.
--
-- A lapsed request can't be confirmed and is no longer listed, but 0339's
-- one-open-request index still counted it, so nobody could ask again, ever.
-- Asking again now closes it first (people.ts `insertRemovalRequest`, as
-- 0428's requests to make one). The one who asks may be the person it was
-- about, asking to step down themselves: 0339 lets nobody cancel a request
-- somebody else made about them, which still holds while it is open for
-- confirming, and no longer once it has lapsed.

ALTER TABLE public.system_manager_removals
  DROP CONSTRAINT system_manager_removals_check4;
ALTER TABLE public.system_manager_removals
  ADD CONSTRAINT system_manager_removals_own_cancel
    CHECK (cancelled_by IS NULL OR cancelled_by <> user_id OR cancelled_by = requested_by
           OR cancelled_at >= requested_at + interval '7 days');
