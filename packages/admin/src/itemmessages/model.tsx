/** What the Item messages screen and the Visitors tab in Messages (S-3360) share. */
import { api } from "../api";
import { t } from "../i18n";
import styles from "../submissions/Submissions.module.css";

export type ItemMessageState = "new" | "read" | "answered" | "closed";
export type ItemMessageKind = "know_more" | "wrong" | "broken" | "harmful" | "privacy";

export interface ItemMessage {
  readonly id: string;
  readonly siteId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly kind: ItemMessageKind;
  readonly urgent: boolean;
  readonly senderName: string;
  readonly senderEmail: string;
  readonly senderPhone: string | null;
  readonly message: string;
  readonly howKnown: string | null;
  readonly receivedAt: string;
  readonly state: ItemMessageState;
  readonly stateChangedAt: string | null;
  readonly note: string | null;
  readonly noteAt: string | null;
  /** When its sender proved their address, and why it is in Junk (S-3360). */
  readonly confirmedAt?: string | null;
  readonly junk?: "link" | "repeated" | "sender" | "staff" | null;
  /** A photo or document the visitor sent with it (T-196c2), staff only. */
  readonly file?: ItemMessageFile | null;
}

export interface ItemMessageFile {
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly scan: string;
}

/** A file's size in words: KB under a megabyte, else MB with one decimal. */
function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? t("itemmessages.file_size_kb", { n: Math.max(1, Math.round(bytes / 1024)) })
    : t("itemmessages.file_size_mb", { n: (bytes / (1024 * 1024)).toFixed(1) });
}

/** The visitor's file: a download, or why it can't be downloaded yet (its virus scan). */
export function FileLine({ siteId, message }: { siteId: string; message: ItemMessage }) {
  const file = message.file;
  if (file === undefined || file === null) return null;
  const words =
    file.scan === "pending"
      ? "itemmessages.file_scan_pending"
      : file.scan === "infected"
        ? "itemmessages.file_quarantined"
        : file.scan === "failed"
          ? "itemmessages.file_scan_failed"
          : undefined;
  return (
    <div className={styles.answer}>
      <dt>{t("itemmessages.file")}</dt>
      <dd>
        {words === undefined ? (
          <a
            href={`/api/sites/${encodeURIComponent(siteId)}/item-messages/${encodeURIComponent(message.id)}/file`}
            download
          >
            {t("itemmessages.file_download", { name: file.name, size: fileSize(file.size) })}
          </a>
        ) : (
          t(words, { name: file.name })
        )}
      </dd>
    </div>
  );
}

/** "30 Nov 2026, 10:05": in the browser's own time. */
export function whenText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/**
 * A report about privacy, a takedown or harmful content: the item off the
 * public sites in one step while staff look into it (Unpublish, in the
 * record's change log with the reason). False when it wasn't published.
 */
export async function takeOffPublicSites(siteId: string, message: ItemMessage): Promise<boolean> {
  const record = `/api/records/${encodeURIComponent(message.recordId)}`;
  const now = await api<{ version: number; state: string }>(record);
  if (now.state !== "published") return false;
  await api(`${record}/withdraw`, {
    method: "POST",
    ifMatch: now.version,
    body: {
      reason: t("itemmessages.hide_reason", { kind: t(`itemmessages.kind.${message.kind}`) }),
    },
    site: siteId,
  });
  return true;
}
