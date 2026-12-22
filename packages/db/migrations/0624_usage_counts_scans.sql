-- Migration 0624 (next above main's 0623; no held branch in docs/HELD.md
-- holds a migration). Label scans in the usage statistics (T-166, D-498,
-- D-631): a visitor opening a label's QR code address `/r/<record id>` is
-- counted as kind `scan` with the record ID as its subject, how many and
-- never who, as every other count. The check is wider: every row the
-- narrower check let in passes.

ALTER TABLE public.usage_counts
  DROP CONSTRAINT usage_counts_kind;

ALTER TABLE public.usage_counts
  ADD CONSTRAINT usage_counts_kind
    CHECK (kind IN ('view', 'download', 'search', 'search_empty', 'referrer', 'scan'));
