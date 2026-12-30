/**
 * The missing flag in the record list (S-501, T-148), in a file of its own:
 * the list is in the admin's first load, and marking one missing
 * (MissingNote.tsx) isn't.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { missingKey, type MissingRecord } from "./queries";

/** The site's missing records by ID, for the record list's flags; empty when unread. */
export function useMissingIndex(siteId: string): ReadonlyMap<string, MissingRecord> {
  const read = useQuery({
    queryKey: missingKey(siteId),
    queryFn: async () =>
      (await api<{ missing: MissingRecord[] }>("/api/missing-records", { site: siteId })).missing,
    staleTime: 60_000,
    retry: false,
  });
  return new Map((read.data ?? []).map((m) => [m.recordId, m]));
}

/** The record list's small flag. */
export function MissingPill(props: { readonly flag: MissingRecord }) {
  return (
    <span className={styles.meta}>
      {t("inventory.missing_pill", { day: localDayOf(props.flag.since) })}
    </span>
  );
}
