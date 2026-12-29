/**
 * The missing flag (S-501, T-148, D-501) on a record's own screen and in the
 * record list: a record the latest finished inventory found missing says so
 * until a later move or inventory finds it (`GET /api/missing-records`).
 * Nothing shows when the read fails: the flag is a reminder, not a gate.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { missingKey, type MissingRecord } from "./queries";

const enc = encodeURIComponent;

/** One record's flag, or none. */
export function MissingNote(props: { readonly siteId: string; readonly recordId: string }) {
  const { siteId, recordId } = props;
  const read = useQuery({
    queryKey: ["inventories-missing-record", siteId, recordId],
    queryFn: async () =>
      (
        await api<{ missing: MissingRecord[] }>(`/api/missing-records?record=${enc(recordId)}`, {
          site: siteId,
        })
      ).missing,
    retry: false,
  });
  const flag = read.data?.find((m) => m.recordId === recordId);
  if (flag === undefined) return null;
  return (
    <Note tone="amber">
      {t("inventory.missing_flag", { day: localDayOf(flag.since) })}{" "}
      <TextLink href={`/sites/${enc(siteId)}/inventories/${enc(flag.inventoryId)}`}>
        {flag.inventoryName}
      </TextLink>
      .
      {flag.expectedLabel === null
        ? null
        : ` ${t("inventory.missing_flag_place", { place: flag.expectedLabel })}`}{" "}
      {t("inventory.missing_flag_until")}
    </Note>
  );
}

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
