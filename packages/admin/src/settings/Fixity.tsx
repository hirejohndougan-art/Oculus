/**
 * Settings › Fixity checks (T-144b2, D-544; system managers): how many
 * stored files the background job has read again and found unchanged within
 * the cycle, how many are overdue, and the files whose last check failed,
 * by name, with when each was last found right. The server decides
 * everything; this screen shows its answers. It never says a file is
 * "preserved" or "safe" (D-542): only what was checked, and when. Nothing
 * here repairs a file: that is a person's job, from a copy known to be good.
 */
import { useQuery } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { recordPath } from "../records/model";
import styles from "../people/People.module.css";

export const FIXITY_KEY = ["system", "preservation", "fixity"] as const;

type Failure = "mismatch" | "missing" | "unreadable";

interface FailingFile {
  readonly sha256: string;
  readonly outcome: Failure;
  readonly checkedAt: string;
  readonly lastOkAt: string;
  readonly failures: number;
  readonly recordId: string | null;
  readonly siteId: string | null;
  readonly fileName: string | null;
  readonly files: number;
}

export interface FixityReport {
  readonly contents: number;
  readonly current: number;
  readonly neverChecked: number;
  readonly overdue: number;
  readonly failing: number;
  readonly lastCheckedAt: string | null;
  readonly cycleDays: number;
  readonly failingFiles: readonly FailingFile[];
}

/** The most files the server lists by name (MAX_FIXITY_LIST). */
const LISTED = 200;

export function PreservationFixity() {
  const report = useQuery({
    queryKey: FIXITY_KEY,
    queryFn: () => api<FixityReport>("/api/system/preservation/fixity"),
    retry: false,
  });

  const title = <h2 className={styles.panelTitle}>{t("preservation.fixity.title")}</h2>;
  if (report.error instanceof ApiError && report.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("preservation.fixity.not_permitted")}</Note>
      </>
    );
  }
  if (report.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("preservation.fixity.unreadable", { problem: problemText(report.error) })}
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

  return (
    <>
      {title}
      <p>{t("preservation.fixity.lead", { days: r.cycleDays })}</p>
      {r.failing > 0 ? (
        <Note tone="amber" alert>
          {t("preservation.fixity.failing", { count: r.failing })}
        </Note>
      ) : null}
      {r.overdue > 0 ? (
        <Note tone="amber">
          {t("preservation.fixity.overdue", { count: r.overdue, days: r.cycleDays })}
        </Note>
      ) : null}
      <ul>
        <li>{t("preservation.fixity.contents", { count: r.contents })}</li>
        <li>{t("preservation.fixity.current", { count: r.current, days: r.cycleDays })}</li>
        <li>{t("preservation.fixity.never_checked", { count: r.neverChecked })}</li>
      </ul>
      <p className={styles.muted}>
        {r.lastCheckedAt === null
          ? t("preservation.fixity.never")
          : t("preservation.fixity.last", { when: new Date(r.lastCheckedAt) })}
      </p>
      <h3>{t("preservation.fixity.failing_title")}</h3>
      {r.failingFiles.length === 0 ? (
        <p>{t("preservation.fixity.failing_none")}</p>
      ) : (
        <>
          <ul>
            {r.failingFiles.map((f) => {
              const href =
                f.siteId === null || f.recordId === null
                  ? undefined
                  : recordPath(f.siteId, f.recordId);
              const name =
                f.fileName ??
                t("preservation.fixity.other_file", { content: f.sha256.slice(0, 12) });
              return (
                <li key={f.sha256}>
                  {href === undefined ? name : <TextLink href={href}>{name}</TextLink>}
                  {": "}
                  {t("preservation.fixity.row", {
                    failure: f.outcome,
                    when: new Date(f.checkedAt),
                    ok: new Date(f.lastOkAt),
                  })}
                  {f.files > 1 ? ` ${t("preservation.fixity.held_by", { count: f.files })}` : ""}
                  {f.failures > 1
                    ? ` ${t("preservation.fixity.failures", { count: f.failures })}`
                    : ""}
                </li>
              );
            })}
          </ul>
          {r.failingFiles.length >= LISTED ? (
            <p className={styles.muted}>
              {t("preservation.fixity.failing_more", { count: LISTED })}
            </p>
          ) : null}
          <p className={styles.muted}>{t("preservation.fixity.repair_help")}</p>
        </>
      )}
    </>
  );
}
