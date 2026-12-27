-- Emails whose first try failed where each request is its own process
-- (S-1412, D-1190): the outbox ends with the process, so they are kept here
-- for the next run of the background jobs, which takes a row out before it
-- tries again.
--
-- sealed is the whole message (its address and any link in it included),
-- encrypted with the server's own key, which is never in the database. A
-- restored backup sends none of them.

CREATE TABLE public.unsent_mail (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sealed bytea NOT NULL CHECK (octet_length(sealed) BETWEEN 38 AND 12000000),
  -- How often it has been tried.
  attempts smallint NOT NULL CHECK (attempts BETWEEN 0 AND 20),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_at timestamptz NOT NULL,
  -- When sending it is pointless (its link has expired).
  not_after timestamptz NOT NULL
);

CREATE INDEX unsent_mail_next ON public.unsent_mail (next_at);
