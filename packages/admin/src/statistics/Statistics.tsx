/**
 * `/sites/:siteId/statistics` (T-151, D-631): the site's usage, counted
 * without tracking visitors (no cookies, no addresses kept, known bots left
 * out): item page views (collections included), views of the home page,
 * browse and the site's own pages (S-626), downloads, searches and
 * those that found nothing, the most viewed and downloaded items, and
 * referring sites, by day, month or year, with a CSV download. For the
 * site's managers and system managers; anyone else's answer is 404 and the
 * screen says so. Loaded on first use (`lazy.tsx`).
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import styles from "../records/Records.module.css";
import { StatisticsNav } from "./StatisticsNav";

type Unit = "day" | "month" | "year";

interface Top {
  readonly recordId: string;
  readonly title: string | null;
  /** For the code of a page or exhibit (T-207r): where it is; "" while it isn't published. */
  readonly address?: string;
  readonly count: number;
}

export interface UsageReply {
  readonly from: string;
  readonly to: string;
  readonly unit: Unit;
  readonly periods: readonly {
    readonly period: string;
    readonly views: number;
    readonly downloads: number;
    readonly searches: number;
    readonly emptySearches: number;
    readonly scans: number;
    readonly pages: number;
  }[];
  readonly totals: {
    readonly views: number;
    readonly downloads: number;
    readonly searches: number;
    readonly emptySearches: number;
    readonly scans: number;
    readonly pages: number;
  };
  /** The home page, browse and the site's own pages (S-626), by address. */
  readonly topPages: readonly {
    readonly address: string;
    readonly title: string | null;
    readonly count: number;
  }[];
  readonly topItems: readonly Top[];
  readonly topDownloads: readonly Top[];
  readonly topScans: readonly Top[];
  readonly topSearches: readonly { readonly words: string; readonly count: number }[];
  readonly emptySearches: readonly { readonly words: string; readonly count: number }[];
  readonly referrers: readonly { readonly host: string; readonly count: number }[];
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The first day of the month a year ago, to today: the screen's first span. */
export function defaultSpan(now: number): { from: string; to: string } {
  const d = new Date(now);
  const from = new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth() + 1, 1));
  return { from: day(from.getTime()), to: day(now) };
}

export function Statistics() {
  const { siteId = "" } = useParams();
  const [first] = useState(() => defaultSpan(Date.now()));
  const [from, setFrom] = useState(first.from);
  const [to, setTo] = useState(first.to);
  const [unit, setUnit] = useState<Unit>("month");
  const [asked, setAsked] = useState({ from: first.from, to: first.to, unit: "month" as Unit });
  const [problem, setProblem] = useState<string | null>(null);
  const query = `from=${encodeURIComponent(asked.from)}&to=${encodeURIComponent(asked.to)}&unit=${asked.unit}`;
  const path = `/api/sites/${encodeURIComponent(siteId)}/statistics`;
  const report = useQuery({
    queryKey: ["site", siteId, "statistics", asked],
    queryFn: () => api<UsageReply>(`${path}?${query}`, { site: siteId }),
    retry: false,
  });

  async function download() {
    setProblem(null);
    try {
      const blob = await apiFile(`${path}?${query}&format=csv`, { type: "text/csv", site: siteId });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `statistics-${asked.from}-to-${asked.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(problemText(error));
    }
  }

  if (report.error instanceof ApiError && report.error.status === 404) {
    return (
      <section className={styles.stack} aria-labelledby="statistics-title">
        <h1 id="statistics-title" className={styles.pageTitle}>
          {t("statistics.title")}
        </h1>
        <Note tone="amber">{t("statistics.not_yours")}</Note>
      </section>
    );
  }
  const data = report.data;
  const count = (n: number) => n.toLocaleString();
  return (
    <section className={styles.stack} aria-labelledby="statistics-title">
      <h1 id="statistics-title" className={styles.pageTitle}>
        {t("statistics.title")}
      </h1>
      <StatisticsNav siteId={siteId} />
      <p className={styles.meta}>{t("statistics.lead")}</p>
      <form
        className={styles.filters}
        aria-label={t("statistics.span")}
        onSubmit={(event) => {
          event.preventDefault();
          setAsked({ from, to, unit });
        }}
      >
        <TextInput day label={t("statistics.from")} value={from} onChange={setFrom} name="from" />
        <TextInput day label={t("statistics.to")} value={to} onChange={setTo} name="to" />
        <Choice
          label={t("statistics.by")}
          value={unit}
          options={[
            { id: "day", label: t("statistics.by_day") },
            { id: "month", label: t("statistics.by_month") },
            { id: "year", label: t("statistics.by_year") },
          ]}
          onChange={(v) => {
            setUnit(v === "day" || v === "year" ? v : "month");
          }}
        />
        <div className={styles.actions}>
          <Button type="submit" variant="primary">
            {t("statistics.show")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => void download()}
            isDisabled={data === undefined}
          >
            {t("statistics.csv")}
          </Button>
        </div>
      </form>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {report.error !== null ? (
        <Note tone="amber" alert>
          {problemText(report.error)}
        </Note>
      ) : null}
      {data === undefined ? null : (
        <>
          <p>
            {t("statistics.totals", {
              views: count(data.totals.views),
              downloads: count(data.totals.downloads),
              searches: count(data.totals.searches),
              empty: count(data.totals.emptySearches),
            })}
          </p>
          <p>
            {t("statistics.pages_total", {
              pages: count(data.totals.pages),
              all: count(data.totals.pages + data.totals.views),
            })}
          </p>
          <p>{t("statistics.scans_total", { scans: count(data.totals.scans) })}</p>
          {data.periods.length === 0 ? (
            <p className={styles.meta}>{t("statistics.none")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <CardTable className={styles.table}>
                <caption>{t("statistics.by_period")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("statistics.col.period")}</th>
                    <th scope="col">{t("statistics.col.views")}</th>
                    <th scope="col">{t("statistics.col.pages")}</th>
                    <th scope="col">{t("statistics.col.downloads")}</th>
                    <th scope="col">{t("statistics.col.searches")}</th>
                    <th scope="col">{t("statistics.col.empty")}</th>
                    <th scope="col">{t("statistics.col.scans")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.periods.map((p) => (
                    <tr key={p.period}>
                      <th scope="row">
                        {data.unit === "year"
                          ? p.period.slice(0, 4)
                          : data.unit === "month"
                            ? p.period.slice(0, 7)
                            : p.period}
                      </th>
                      <td>{count(p.views)}</td>
                      <td>{count(p.pages)}</td>
                      <td>{count(p.downloads)}</td>
                      <td>{count(p.searches)}</td>
                      <td>{count(p.emptySearches)}</td>
                      <td>{count(p.scans)}</td>
                    </tr>
                  ))}
                </tbody>
              </CardTable>
            </div>
          )}
          <Words
            title={t("statistics.top_pages")}
            rows={data.topPages.map((r) => ({ words: pageName(r), count: r.count }))}
          />
          <TopItems siteId={siteId} title={t("statistics.top_items")} rows={data.topItems} />
          <TopItems
            siteId={siteId}
            title={t("statistics.top_downloads")}
            rows={data.topDownloads}
          />
          <TopItems siteId={siteId} title={t("statistics.top_scans")} rows={data.topScans} />
          <Words title={t("statistics.top_searches")} rows={data.topSearches} />
          <Words title={t("statistics.empty_searches")} rows={data.emptySearches} />
          <Words
            title={t("statistics.referrers")}
            rows={data.referrers.map((r) => ({ words: r.host, count: r.count }))}
          />
        </>
      )}
    </section>
  );
}

/** A page by its title and address; one with no page of its own there by what Oculus draws at it. */
function pageName(page: { readonly address: string; readonly title: string | null }): string {
  const title =
    page.title ??
    (page.address === "/"
      ? t("statistics.home_page")
      : page.address === "/browse"
        ? t("statistics.browse_page")
        : null);
  return title === null ? page.address : t("statistics.page", { title, address: page.address });
}

function TopItems(props: {
  readonly siteId: string;
  readonly title: string;
  readonly rows: readonly Top[];
}) {
  if (props.rows.length === 0) return null;
  return (
    <section>
      <h2>{props.title}</h2>
      <ol>
        {props.rows.map((r) => (
          <li key={r.recordId}>
            {r.title === null ? (
              t("statistics.deleted_item")
            ) : r.address !== undefined ? (
              r.address === "" ? (
                r.title
              ) : (
                t("statistics.page", { title: r.title, address: r.address })
              )
            ) : (
              <TextLink href={recordPath(props.siteId, r.recordId) ?? "#"}>{r.title}</TextLink>
            )}{" "}
            · {r.count.toLocaleString()}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Words(props: {
  readonly title: string;
  readonly rows: readonly { readonly words: string; readonly count: number }[];
}) {
  if (props.rows.length === 0) return null;
  return (
    <section>
      <h2>{props.title}</h2>
      <ol>
        {props.rows.map((r) => (
          <li key={r.words}>
            {r.words} · {r.count.toLocaleString()}
          </li>
        ))}
      </ol>
    </section>
  );
}
