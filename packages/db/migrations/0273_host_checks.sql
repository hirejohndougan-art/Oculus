-- The host check's last results (T-111d, D-239). Numbered 0273, reserved in
-- docs/SPRINT.md.
--
-- One row per feature the host check (D-234) looked at: its plain result
-- (never a setting's value: the probes never carry one), when it was last
-- checked and by which Oculus version, and, when its result changed from
-- the check before (a plan upgrade, a move to another host), what it was
-- and when it changed. Install-wide, like system_problems. Each check
-- replaces the set.

CREATE TABLE public.host_checks (
  feature text PRIMARY KEY CHECK (feature ~ '^[a-z][a-z_]{1,30}$'),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 99),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  status text NOT NULL CHECK (status IN ('ok', 'fallback', 'warning', 'stop')),
  using_text text NOT NULL CHECK (char_length(using_text) BETWEEN 1 AND 200),
  detail text NOT NULL CHECK (char_length(detail) <= 1000),
  fix text CHECK (fix IS NULL OR char_length(fix) <= 1000),
  previous_status text CHECK (previous_status IN ('ok', 'fallback', 'warning', 'stop')),
  previous_using text CHECK (previous_using IS NULL OR char_length(previous_using) <= 200),
  changed_at timestamptz,
  checked_at timestamptz NOT NULL,
  version text NOT NULL CHECK (version ~ '^[0-9A-Za-z.+-]{1,64}$'),
  CHECK ((previous_status IS NULL) = (changed_at IS NULL))
);
