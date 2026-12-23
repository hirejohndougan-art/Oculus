/**
 * Settings › File formats (T-144b1, D-543; system managers): the format of
 * every stored file as the background job identified it, counted by format
 * and risk class, the files at risk or not identified by name, and "Identify
 * all again" (after Siegfried was installed, say). The server decides
 * everything; this screen shows its answers. It never says a file is
 * "preserved" or "safe" (D-542): only what was identified, and when.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { recordPath } from "../records/model";
import styles from "../people/People.module.css";

export const FORMATS_KEY = ["system", "preservation", "formats"] as const;

type Risk = "preferred" | "acceptable" | "at_risk" | "unidentified";

interface FormatCount {
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly risk: Risk;
  readonly contents: number;
  readonly bytes: number;
}

interface ContentAtRisk {
  readonly sha256: string;
  readonly puid: string | null;
  readonly name: string;
  readonly version: string | null;
  readonly risk: Risk;
  readonly recordId: string;
  readonly siteId: string | null;
  readonly fileName: string;
  readonly files: number;
}

export interface FormatReport {
  readonly formats: readonly FormatCount[];
  readonly waiting: number;
  readonly lastIdentifiedAt: string | null;
  readonly atRisk: readonly ContentAtRisk[];
  /** Preservation copies (T-144b4, D-546); absent from an older server. */
  readonly copies?: {
    readonly copies: number;
    readonly bytes: number;
    readonly waiting: Readonly<Record<string, number>>;
  };
}

/** The most files the server lists by name (MAX_FORMAT_LIST). */
const LISTED = 200;

const RISK_KEYS: Readonly<Record<Risk, string>> = {
  preferred: "preservation.formats.risk.preferred",
  acceptable: "preservation.formats.risk.acceptable",
  at_risk: "preservation.formats.risk.at_risk",
  unidentified: "preservation.formats.risk.unidentified",
};

function riskText(risk: Risk): string {
  return t(Object.hasOwn(RISK_KEYS, risk) ? RISK_KEYS[risk] : RISK_KEYS.unidentified);
}

function formatName(f: { readonly name: string; readonly version: string | null }): string {
  return f.version === null ? f.name : `${f.name} ${f.version}`;
}

function size(bytes: number): string {
  if (bytes < 1024 * 1024)
    return t("admin.settings.preservation.value_kb", {
      value: Math.max(1, Math.round(bytes / 1024)),
    });
  if (bytes < 1024 * 1024 * 1024)
    return t("admin.settings.preservation.to_fixed_mb", {
      toFixed: (bytes / (1024 * 1024)).toFixed(1),
    });
  return t("admin.settings.preservation.to_fixed_gb", {
    toFixed: (bytes / (1024 * 1024 * 1024)).toFixed(1),
  });
}

export function PreservationFormats() {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "green" | "amber"; text: string }>();
  const report = useQuery({
    queryKey: FORMATS_KEY,
    queryFn: () => api<FormatReport>("/api/system/preservation/formats"),
    retry: false,
  });

  const title = <h2 className={styles.panelTitle}>{t("preservation.formats.title")}</h2>;
  if (report.error instanceof ApiError && report.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("preservation.formats.not_permitted")}</Note>
      </>
    );
  }
  if (report.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("preservation.formats.unreadable", { problem: problemText(report.error) })}
        </Note>
      </>
    );
  }
  const r = report.data;
  if (r === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }

  async function again() {
    setBusy(true);
    setMessage(undefined);
    try {
      const done = await api<{ asked: number }>("/api/system/preservation/formats/identify-again", {
        body: {},
      });
      setMessage({
        tone: "green",
        text: t("preservation.formats.again_done", { count: done.asked }),
      });
    } catch (error) {
      setMessage({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
      await queries.invalidateQueries({ queryKey: FORMATS_KEY });
    }
  }

  return (
    <>
      {title}
      <p>{t("preservation.formats.lead")}</p>
      <p className={styles.muted}>
        {t("preservation.formats.waiting", { count: r.waiting })}{" "}
        {r.lastIdentifiedAt === null
          ? t("preservation.formats.never")
          : t("preservation.formats.last", { when: new Date(r.lastIdentifiedAt) })}
      </p>
      {r.copies === undefined ? null : (
        <p className={styles.muted}>
          {t("preservation.formats.copies", {
            count: r.copies.copies,
            size: size(r.copies.bytes),
            unsupported: r.copies.waiting.unsupported ?? 0,
            large: r.copies.waiting.too_large ?? 0,
            damaged: r.copies.waiting.damaged ?? 0,
            later: (r.copies.waiting.unreadable ?? 0) + (r.copies.waiting.no_room ?? 0),
          })}
        </p>
      )}
      {r.formats.length === 0 ? (
        <p>{t("preservation.formats.empty")}</p>
      ) : (
        <table className={styles.table}>
          <caption>{t("preservation.formats.caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("preservation.formats.col.format")}</th>
              <th scope="col">{t("preservation.formats.col.puid")}</th>
              <th scope="col">{t("preservation.formats.col.risk")}</th>
              <th scope="col">{t("preservation.formats.col.files")}</th>
              <th scope="col">{t("preservation.formats.col.size")}</th>
            </tr>
          </thead>
          <tbody>
            {r.formats.map((f) => (
              <tr key={`${f.puid ?? ""}|${f.name}|${f.version ?? ""}|${f.risk}`}>
                <td>{formatName(f)}</td>
                <td>{f.puid ?? t("preservation.formats.no_puid")}</td>
                <td>{riskText(f.risk)}</td>
                <td>{f.contents}</td>
                <td>{size(f.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>{t("preservation.formats.at_risk_title")}</h3>
      {r.atRisk.length === 0 ? (
        <p>{t("preservation.formats.at_risk_none")}</p>
      ) : (
        <>
          <ul>
            {r.atRisk.map((c) => {
              const href = c.siteId === null ? undefined : recordPath(c.siteId, c.recordId);
              return (
                <li key={c.sha256}>
                  {href === undefined ? c.fileName : <TextLink href={href}>{c.fileName}</TextLink>}
                  {": "}
                  {formatName(c)} ({riskText(c.risk)}
                  {c.files > 1 ? `, ${t("preservation.formats.held_by", { count: c.files })}` : ""})
                </li>
              );
            })}
          </ul>
          {r.atRisk.length >= LISTED ? (
            <p className={styles.muted}>
              {t("preservation.formats.at_risk_more", { count: LISTED })}
            </p>
          ) : null}
        </>
      )}
      <p className={styles.muted}>{t("preservation.formats.again_help")}</p>
      <div aria-live="polite">
        {message === undefined ? null : <Note tone={message.tone}>{message.text}</Note>}
      </div>
      <p>
        <Button isDisabled={busy} onPress={() => void again()}>
          {t("preservation.formats.again")}
        </Button>
      </p>
    </>
  );
}
