/**
 * A file's preservation history in the admin (T-144b3, D-545): its format
 * as identified (PRONOM's ID and the risk class), when its stored copy was
 * last read again and found unchanged, and every event the server keeps
 * for it (attached, scanned for viruses, format identified, fixity
 * checked…), newest first, with a download of the same history as PREMIS
 * 3.0 XML. The routes are `/api/records/:id/files/:fileId/history` and
 * `…/premis.xml`; the server decides who may see them. A file whose format
 * was at risk may have a preservation copy (T-144b4, D-546), a baseline
 * TIFF, downloaded from `…/preservation-copy`.
 *
 * It never says a file is "preserved" or "safe" (D-542): only what was
 * checked, and when. Loaded only when a file's history is opened (its own
 * chunk).
 */
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { sizeText, type StoredFileEntry } from "./FilesPanel";
import { whenText } from "./model";
import styles from "./Records.module.css";
import { TechnicalDetails } from "./TechnicalDetails";

type Outcome = "success" | "failure" | "error";

export interface HistoryEventEntry {
  readonly id: string;
  readonly type: string;
  readonly at: string;
  readonly outcome: Outcome;
  readonly agent: string;
  readonly agentName: string | null;
  readonly code: string | null;
  readonly location: string | null;
  readonly signature: string | null;
  readonly format: {
    readonly puid: string | null;
    readonly name: string;
    readonly version: string | null;
    readonly risk: string;
  } | null;
  readonly relatedSha256: string | null;
  readonly note: string | null;
}

interface HistoryCopy {
  readonly sha256: string;
  readonly size: number;
  /** Pixels; null for a document (a PDF/A). */
  readonly width: number | null;
  readonly height: number | null;
  readonly madeAt: string;
}

export interface FileHistoryReply {
  readonly file: { readonly sha256: string };
  readonly format: {
    readonly puid: string | null;
    readonly name: string;
    readonly version: string | null;
    readonly risk: string;
    readonly identifier: string;
    readonly identifiedAt: string;
  } | null;
  readonly fixity: {
    readonly outcome: string;
    readonly checkedAt: string;
    readonly lastOkAt: string | null;
  } | null;
  /** Its copy in the second storage location (T-144b7, D-549), if one was ever made. */
  readonly secondFixity?: {
    readonly outcome: string;
    readonly checkedAt: string;
    readonly lastOkAt: string | null;
  } | null;
  /** The baseline TIFF made from it (T-144b4, D-546), if one was. */
  readonly preservationCopy?: HistoryCopy | null;
  /** The smaller copy to look at (S-592), if one was made. */
  readonly accessCopy?: HistoryCopy | null;
  /** What the organization's Archivematica keeps of it (T-144b6, D-548). */
  readonly archivematica?: readonly {
    readonly aipUuid: string;
    readonly fileUuid: string;
    readonly dipUuid: string | null;
    readonly linkedAt: string;
  }[];
  readonly events: readonly HistoryEventEntry[];
  readonly more: boolean;
}

const base = (recordId: string, fileId: string) =>
  `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}`;

/** Who or what did it, in words. */
export function agentText(e: HistoryEventEntry): string {
  if (e.agent.startsWith("user:")) return e.agentName ?? t("preservation.history.agent.person");
  if (e.agent.startsWith("system:")) return t("preservation.history.agent.oculus");
  return e.agent;
}

/** What the event found, in words, or nothing to add. */
export function findingText(e: HistoryEventEntry): string {
  const parts: string[] = [];
  if (e.format !== null) {
    parts.push(
      t("preservation.history.found_format", {
        name: [e.format.name, e.format.version ?? ""].filter((p) => p !== "").join(" "),
        puid: e.format.puid ?? t("preservation.formats.no_puid"),
        risk: e.format.risk,
      }),
    );
  }
  if (e.type === "fixity check" && e.code !== null) {
    parts.push(
      t("preservation.history.fixity_failure", {
        failure: e.code,
        location: e.location ?? "primary",
      }),
    );
  }
  if (e.signature !== null) {
    parts.push(t("preservation.history.signature", { signature: e.signature }));
  } else if (e.type === "virus check" && e.code !== null) {
    parts.push(t("preservation.history.scan_failure", { failure: e.code }));
  }
  if (e.relatedSha256 !== null) {
    parts.push(t("preservation.history.related", { content: e.relatedSha256.slice(0, 12) }));
  }
  if (e.note !== null) parts.push(e.note);
  return parts.join(" ");
}

/** What a copy is, in a line. */
function copyLine(role: "preservation" | "access", copy: HistoryCopy): string {
  const { width, height } = copy;
  const about = { size: sizeText(copy.size), when: new Date(copy.madeAt) };
  if (width === null || height === null) return t("preservation.rules.document_copy", about);
  return role === "preservation"
    ? t("preservation.history.copy", { width, height, ...about })
    : t("preservation.rules.access_copy", { width, height, ...about });
}

export function PreservationPanel(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly file: StoredFileEntry;
  readonly onClose: () => void;
}) {
  const { siteId, recordId, file } = props;
  const history = useQuery({
    queryKey: ["file-history", recordId, file.id],
    queryFn: () => api<FileHistoryReply>(`${base(recordId, file.id)}/history`, { site: siteId }),
    retry: false,
  });
  const h = history.data;
  const titleId = `history-${file.id}`;
  // Opened from a file's row: the focus moves to the panel's title.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <h3 id={titleId} ref={title} tabIndex={-1} className={styles.sectionTitle}>
        {t("preservation.history.title", { name: file.name })}
      </h3>
      <p className={styles.meta}>{t("preservation.history.lead")}</p>
      <div className={styles.actions}>
        <a className={styles.downloadLink} href={`${base(recordId, file.id)}/premis.xml`} download>
          {t("preservation.history.premis")}
        </a>
        <Button variant="secondary" onPress={props.onClose}>
          {t("preservation.history.close")}
        </Button>
      </div>
      {history.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : history.isError || h === undefined ? (
        <Note tone="amber" alert>
          {t("preservation.history.unreadable", { problem: problemText(history.error) })}
        </Note>
      ) : (
        <>
          <ul>
            <li>
              {h.format === null
                ? t("preservation.history.format_none")
                : t("preservation.history.format", {
                    name: [h.format.name, h.format.version ?? ""].filter((p) => p !== "").join(" "),
                    puid: h.format.puid ?? t("preservation.formats.no_puid"),
                    risk: h.format.risk,
                    when: new Date(h.format.identifiedAt),
                  })}
            </li>
            <li>
              {h.fixity === null
                ? t("preservation.history.fixity_none")
                : h.fixity.outcome === "ok"
                  ? t("preservation.history.fixity_ok", { when: new Date(h.fixity.checkedAt) })
                  : t("preservation.history.fixity_failed", {
                      failure: h.fixity.outcome,
                      when: new Date(h.fixity.checkedAt),
                    })}
            </li>
            {h.secondFixity === undefined || h.secondFixity === null ? null : (
              <li>
                {h.secondFixity.outcome === "ok"
                  ? t("preservation.history.second_ok", {
                      when: new Date(h.secondFixity.checkedAt),
                    })
                  : t("preservation.history.second_failed", {
                      failure: h.secondFixity.outcome,
                      when: new Date(h.secondFixity.checkedAt),
                    })}
              </li>
            )}
            <li>
              {t("preservation.history.checksum")} <code>{h.file.sha256}</code>
            </li>
            {(["preservation", "access"] as const).map((role) => {
              const copy = role === "preservation" ? h.preservationCopy : h.accessCopy;
              if (copy === undefined || copy === null) return null;
              return (
                <li key={role}>
                  {copyLine(role, copy)}{" "}
                  {file.nagpraKept === true ? (
                    // Kept under the NAGPRA mark (T-171b3b, D-605): the server refuses it.
                    <span>{t("nagpra.files.kept")}</span>
                  ) : (
                    <a
                      className={styles.downloadLink}
                      href={`${base(recordId, file.id)}/${role}-copy`}
                      download
                    >
                      {role === "preservation"
                        ? t("preservation.history.copy_download")
                        : t("preservation.rules.download")}
                    </a>
                  )}
                </li>
              );
            })}
            {(h.archivematica ?? []).map((a) => (
              <li key={`${a.aipUuid}:${a.fileUuid}`}>
                {t("preservation.history.archivematica", {
                  aip: a.aipUuid,
                  file: a.fileUuid,
                  when: new Date(a.linkedAt),
                })}
                {a.dipUuid === null
                  ? ""
                  : ` ${t("preservation.history.archivematica_dip", { dip: a.dipUuid })}`}
              </li>
            ))}
          </ul>
          {h.fixity !== null && h.fixity.outcome !== "ok" ? (
            <Note tone="amber">{t("preservation.fixity.repair_help")}</Note>
          ) : null}
          <TechnicalDetails siteId={siteId} recordId={recordId} fileId={file.id} />
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>{t("preservation.history.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("preservation.history.col.when")}</th>
                  <th scope="col">{t("preservation.history.col.event")}</th>
                  <th scope="col">{t("preservation.history.col.outcome")}</th>
                  <th scope="col">{t("preservation.history.col.by")}</th>
                  <th scope="col">{t("preservation.history.col.found")}</th>
                </tr>
              </thead>
              <tbody>
                {h.events.map((e) => (
                  <tr key={e.id}>
                    <td>{whenText(e.at)}</td>
                    <td>{t("preservation.history.type", { type: e.type.replace(/ /g, "_") })}</td>
                    <td>{t("preservation.history.outcome", { outcome: e.outcome })}</td>
                    <td>{agentText(e)}</td>
                    <td>{findingText(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {h.more ? <p className={styles.meta}>{t("preservation.history.more")}</p> : null}
        </>
      )}
    </section>
  );
}

export default PreservationPanel;
