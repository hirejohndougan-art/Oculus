/**
 * Settings › Storage health (S-595, D-782; system managers): every stored
 * file counted by how many good copies it has and by what needs attention
 * (failing or late checks, a format at risk, no off-site copy, never
 * scanned), each count a link to the files behind it, kept in the address so
 * it can be sent to someone. The server decides everything. Fetched when
 * opened (StorageHealthLazy).
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import styles from "../people/People.module.css";
import { recordPath } from "../records/model";
import { size } from "./Preservation";

export const HEALTH_KEY = ["system", "preservation", "health"] as const;

/** The lists behind the counts, in the order shown; the words are the catalog's. */
const ATTENTION = [
  "no_good_copy",
  "one_copy",
  "failing",
  "overdue",
  "never_checked",
  "at_risk",
  "no_offsite",
  "never_scanned",
  "all",
] as const;
type List = (typeof ATTENTION)[number];

interface Count {
  readonly files: number;
  readonly bytes: number;
}

export interface HealthReport {
  readonly counts: Readonly<Record<List, Count>>;
  readonly copies: readonly number[];
  readonly lastCheckedAt: string | null;
  readonly cycleDays: number;
  readonly secondLocation: boolean;
  readonly offsite: { readonly enabled: boolean; readonly problem: string | null };
}

interface HealthFile {
  readonly sha256: string;
  readonly bytes: number;
  readonly name: string | null;
  readonly recordId: string | null;
  readonly recordTitle: string | null;
  readonly siteId: string | null;
  readonly copies: number;
  readonly outcome: string | null;
  readonly checkedAt: string | null;
  readonly okAt: string | null;
  readonly secondOutcome: string | null;
  readonly offsiteAt: string | null;
  readonly format: string | null;
  readonly risk: string | null;
  readonly scannedAt: string | null;
  readonly infected: boolean;
}

interface FilesPage {
  readonly files: readonly HealthFile[];
  readonly next: string | null;
}

const listText = (list: List): string => t(`storage_health.list.${list}`);

/** A count, linked to its files unless there are none. */
function CountLink(props: { readonly list: List; readonly count: number }) {
  if (props.count === 0) return <>0</>;
  return (
    <Link
      to={`?list=${props.list}`}
      aria-label={t("storage_health.see", { count: props.count, what: listText(props.list) })}
    >
      {props.count}
    </Link>
  );
}

function FileName(props: { readonly file: HealthFile }) {
  const { name, recordId, recordTitle, siteId } = props.file;
  if (name === null || recordId === null) return <>{t("storage_health.other_kind")}</>;
  const title = t("storage_health.record", {
    title: recordTitle === null || recordTitle === "" ? recordId : recordTitle,
  });
  const href = siteId === null ? undefined : recordPath(siteId, recordId);
  return (
    <>
      {name} {href === undefined ? title : <TextLink href={href}>{title}</TextLink>}
    </>
  );
}

function checkText(file: HealthFile): string {
  const parts = [
    t("storage_health.check", {
      outcome: file.outcome ?? "none",
      when: new Date(file.checkedAt ?? 0),
    }),
  ];
  if (file.outcome !== null && file.outcome !== "ok" && file.okAt !== null) {
    parts.push(t("storage_health.last_good", { when: new Date(file.okAt) }));
  }
  if (file.secondOutcome !== null && file.secondOutcome !== "ok") {
    parts.push(t("storage_health.second_failing", { outcome: file.secondOutcome }));
  }
  return parts.join("; ");
}

function Files(props: { readonly list: List }) {
  const { list } = props;
  const pages = useInfiniteQuery({
    queryKey: [...HEALTH_KEY, "files", list],
    queryFn: ({ pageParam }) =>
      api<FilesPage>(
        `/api/system/preservation/health/files?list=${list}${pageParam === null ? "" : `&after=${pageParam}`}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    retry: false,
  });
  const files = pages.data?.pages.flatMap((p) => p.files) ?? [];
  return (
    <section aria-labelledby="health-files-title">
      <h3 id="health-files-title">{listText(list)}</h3>
      <p>
        <Link to="?">{t("storage_health.close")}</Link>
      </p>
      {pages.error !== null && pages.data === undefined ? (
        <Note tone="amber" alert>
          {problemText(pages.error)}
        </Note>
      ) : pages.data === undefined ? (
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      ) : files.length === 0 ? (
        <p>{t("storage_health.list_none")}</p>
      ) : (
        <>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption>{listText(list)}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("storage_health.col_file")}</th>
                  <th scope="col">{t("storage_health.col_size")}</th>
                  <th scope="col">{t("storage_health.col_copies")}</th>
                  <th scope="col">{t("storage_health.col_check")}</th>
                  <th scope="col">{t("storage_health.col_offsite")}</th>
                  <th scope="col">{t("storage_health.col_format")}</th>
                  <th scope="col">{t("storage_health.col_scan")}</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.sha256}>
                    <td>
                      <FileName file={f} />
                    </td>
                    <td>{size(f.bytes)}</td>
                    <td>{f.copies}</td>
                    <td>{checkText(f)}</td>
                    <td>
                      {f.offsiteAt === null
                        ? t("storage_health.no")
                        : t("storage_health.offsite_yes", { when: new Date(f.offsiteAt) })}
                    </td>
                    <td>
                      {f.format === null
                        ? t("storage_health.format_unknown")
                        : f.risk === "at_risk"
                          ? t("storage_health.risk", { format: f.format })
                          : f.format}
                    </td>
                    <td>
                      {f.infected
                        ? t("storage_health.infected")
                        : f.scannedAt === null
                          ? t("storage_health.not_scanned")
                          : t("storage_health.scanned", { when: new Date(f.scannedAt) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages.hasNextPage ? (
            <Button
              variant="secondary"
              isDisabled={pages.isFetchingNextPage}
              onPress={() => void pages.fetchNextPage()}
            >
              {t("storage_health.more")}
            </Button>
          ) : null}
          {/* The next page's: what was read stays, and it can be asked for again (S-1887). */}
          <div aria-live="polite">
            {pages.error === null ? null : <Note tone="amber">{problemText(pages.error)}</Note>}
          </div>
        </>
      )}
    </section>
  );
}

export function StorageHealth() {
  const [params] = useSearchParams();
  const wanted = params.get("list");
  const list = ATTENTION.find((l) => l === wanted);
  const report = useQuery({
    queryKey: HEALTH_KEY,
    queryFn: () => api<HealthReport>("/api/system/preservation/health"),
    retry: false,
  });
  const title = (
    <SettingsTitle className={styles.panelTitle}>{t("storage_health.title")}</SettingsTitle>
  );
  if (report.error !== null) {
    const refused = report.error instanceof ApiError && report.error.code === "not_permitted";
    return (
      <>
        {title}
        <Note tone="amber" alert={!refused}>
          {refused
            ? t("storage_health.not_permitted")
            : t("storage_health.unreadable", { problem: problemText(report.error) })}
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
  const { counts } = r;
  if (counts.all.files === 0) {
    return (
      <>
        {title}
        <p>{t("storage_health.lead")}</p>
        <p>{t("storage_health.none")}</p>
      </>
    );
  }
  const good = counts.failing.files === 0 && counts.overdue.files === 0;
  return (
    <>
      {title}
      <p>{t("storage_health.lead")}</p>
      {counts.failing.files > 0 ? (
        <Note tone="amber">{t("storage_health.attention", { count: counts.failing.files })}</Note>
      ) : null}
      {counts.overdue.files > 0 ? (
        <Note tone="amber">
          {t("storage_health.late", { count: counts.overdue.files, days: r.cycleDays })}
        </Note>
      ) : null}
      {good ? <Note tone="green">{t("storage_health.good")}</Note> : null}
      <p className={styles.muted}>
        {r.lastCheckedAt === null
          ? t("storage_health.never")
          : t("storage_health.last", { when: new Date(r.lastCheckedAt) })}
      </p>
      <h3>{t("storage_health.copies_title")}</h3>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <caption>{t("storage_health.copies_caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("storage_health.copies_col")}</th>
              <th scope="col">{t("storage_health.col_files")}</th>
            </tr>
          </thead>
          <tbody>
            {[3, 2, 1, 0].map((n) => (
              <tr key={n}>
                <th scope="row">{t("storage_health.copies", { count: n })}</th>
                <td>
                  {n > 1 ? (
                    (r.copies[n] ?? 0)
                  ) : (
                    <CountLink
                      list={n === 1 ? "one_copy" : "no_good_copy"}
                      count={r.copies[n] ?? 0}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.muted}>
        {t("storage_health.copies_help", {
          places: t("storage_health.places", {
            second: r.secondLocation ? "yes" : "no",
            offsite: !r.offsite.enabled ? "off" : r.offsite.problem === null ? "on" : "problem",
          }),
        })}
      </p>
      <h3>{t("storage_health.checks_title")}</h3>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <caption>{t("storage_health.checks_caption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("storage_health.col_what")}</th>
              <th scope="col">{t("storage_health.col_files")}</th>
              <th scope="col">{t("storage_health.col_size")}</th>
            </tr>
          </thead>
          <tbody>
            {ATTENTION.map((l) => (
              <tr key={l}>
                <th scope="row">{listText(l)}</th>
                <td>
                  <CountLink list={l} count={counts[l].files} />
                </td>
                <td>{counts[l].files === 0 ? "" : size(counts[l].bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list === undefined ? null : <Files list={list} />}
    </>
  );
}
