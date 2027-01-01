/**
 * `/sites/:siteId/statistics/visitors` (T-203, D-970): who visits the public
 * site, as counted by its own notice and cookie: visitors and those who came
 * back, page views, clicks and forms, against the same number of days before;
 * a chart by day; and the pages, links, sources, campaigns and devices, with
 * a CSV. For the site's managers; anyone else's answer is 404.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { usePhone } from "../inventories/usePhone";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { StatisticsNav } from "./StatisticsNav";
import styles from "./Insights.module.css";

interface Totals {
  readonly visitors: number;
  readonly returning: number;
  readonly views: number;
  readonly clicks: number;
  readonly forms: number;
}

export interface InsightsReply {
  readonly from: string;
  readonly to: string;
  readonly counting: boolean;
  readonly totals: Totals;
  readonly previous: Totals;
  readonly daily: readonly {
    readonly day: string;
    readonly visitors: number;
    readonly views: number;
  }[];
  readonly pages: readonly {
    readonly address: string;
    readonly title: string | null;
    readonly count: number;
  }[];
  readonly links: readonly {
    readonly kind: string;
    readonly target: string;
    readonly label: string;
    readonly count: number;
  }[];
  readonly forms: readonly { readonly address: string; readonly count: number }[];
  readonly sources: readonly { readonly source: string; readonly count: number }[];
  readonly campaigns: readonly {
    readonly campaign: string;
    readonly source: string;
    readonly count: number;
  }[];
  readonly devices: readonly { readonly device: string; readonly count: number }[];
}

const RANGES = [7, 30, 90, 365] as const;
const dayAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const spanOf = (days: number) => ({
  from: dayAt(Date.now() - (days - 1) * 86_400_000),
  to: dayAt(Date.now()),
});
const count = (n: number) => n.toLocaleString();

export function Visitors() {
  const { siteId = "" } = useParams();
  const [asked, setAsked] = useState(() => spanOf(30));
  const [from, setFrom] = useState(asked.from);
  const [to, setTo] = useState(asked.to);
  const [problem, setProblem] = useState<string | null>(null);
  const path = `/api/sites/${encodeURIComponent(siteId)}/insights`;
  const query = `from=${encodeURIComponent(asked.from)}&to=${encodeURIComponent(asked.to)}`;
  const report = useQuery({
    queryKey: ["site", siteId, "insights", asked],
    queryFn: () => api<InsightsReply>(`${path}?${query}`, { site: siteId }),
    retry: false,
  });

  function show(span: { from: string; to: string }) {
    setFrom(span.from);
    setTo(span.to);
    setAsked(span);
  }
  async function download() {
    setProblem(null);
    try {
      const blob = await apiFile(`${path}?${query}&format=csv`, { type: "text/csv", site: siteId });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `visitors-${asked.from}-to-${asked.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(problemText(error));
    }
  }

  if (report.error instanceof ApiError && report.error.status === 404) {
    return (
      <section aria-labelledby="visitors-title">
        <h1 id="visitors-title">{t("insights.visitors.title")}</h1>
        <Note tone="amber">{t("statistics.not_yours")}</Note>
      </section>
    );
  }
  const data = report.data;
  return (
    <section aria-labelledby="visitors-title">
      <h1 id="visitors-title">{t("insights.visitors.title")}</h1>
      <StatisticsNav siteId={siteId} />
      <p className={records.meta}>{t("insights.visitors.lead")}</p>
      {data?.counting === false ? (
        <Note tone="blue">
          {t("insights.off")}{" "}
          <TextLink href={`/sites/${siteId}/statistics/settings`}>{t("insights.turn_on")}</TextLink>
        </Note>
      ) : null}
      <div className={styles.ranges} role="group" aria-label={t("statistics.span")}>
        {RANGES.map((days) => (
          <Button
            key={days}
            variant="secondary"
            onPress={() => {
              show(spanOf(days));
            }}
          >
            {t("insights.last_days", { days })}
          </Button>
        ))}
      </div>
      <form
        className={styles.ranges}
        aria-label={t("statistics.span")}
        onSubmit={(event) => {
          event.preventDefault();
          setAsked({ from, to });
        }}
      >
        <TextInput day label={t("statistics.from")} value={from} onChange={setFrom} name="from" />
        <TextInput day label={t("statistics.to")} value={to} onChange={setTo} name="to" />
        <Button type="submit" variant="primary">
          {t("statistics.show")}
        </Button>
        <Button variant="secondary" onPress={() => void download()} isDisabled={data === undefined}>
          {t("statistics.csv")}
        </Button>
      </form>
      {problem === null && report.error === null ? null : (
        <Note tone="amber" alert>
          {problem ?? problemText(report.error)}
        </Note>
      )}
      {data === undefined ? null : <Report data={data} />}
    </section>
  );
}

function change(now: number, before: number): string {
  if (before === 0) return t("insights.no_before");
  const percent = Math.round((100 * (now - before)) / before);
  if (percent === 0) return t("insights.same");
  return percent > 0
    ? t("insights.up", { percent })
    : t("insights.down", { percent: Math.abs(percent) });
}

function Report(props: { readonly data: InsightsReply }) {
  const { totals, previous, daily } = props.data;
  const d = props.data;
  const back = totals.visitors === 0 ? 0 : Math.round((100 * totals.returning) / totals.visitors);
  const tiles = [
    [
      t("insights.visitors.title"),
      count(totals.visitors),
      change(totals.visitors, previous.visitors),
    ],
    [t("insights.views"), count(totals.views), change(totals.views, previous.views)],
    [
      t("insights.returned"),
      `${String(back)}%`,
      t("insights.returning", { count: count(totals.returning) }),
    ],
    [t("insights.clicks"), count(totals.clicks), change(totals.clicks, previous.clicks)],
    [t("insights.forms"), count(totals.forms), change(totals.forms, previous.forms)],
  ] as const;
  return (
    <>
      <ul className={styles.tiles}>
        {tiles.map(([label, value, note]) => (
          <li key={label} className={styles.tile}>
            <span>{label}</span>
            <strong>{value}</strong>
            <span className={styles.small}>{note}</span>
          </li>
        ))}
      </ul>
      {totals.views === 0 ? (
        <p className={records.meta}>{t("insights.none")}</p>
      ) : (
        <>
          <Chart daily={daily} />
          <div className={styles.lists}>
            <Table
              title={t("insights.pages")}
              unit={t("insights.views")}
              rows={d.pages.map((p) => ({
                key: p.address,
                name: p.address === "/" ? t("statistics.home_page") : (p.title ?? p.address),
                more: p.title === null ? "" : p.address,
                n: p.count,
              }))}
            />
            <Table
              title={t("insights.links")}
              unit={t("insights.clicks")}
              rows={d.links.map((l) => ({
                key: `${l.kind} ${l.target}`,
                name: l.label === "" ? l.target : l.label,
                more: `${kindWords(l.kind)}${l.label === "" || l.label === l.target ? "" : ` · ${l.target}`}`,
                n: l.count,
              }))}
            />
            <Table
              title={t("insights.sources")}
              unit={t("insights.visits")}
              rows={d.sources.map((s) => ({
                key: s.source,
                name: s.source === "" ? t("insights.direct") : s.source,
                more: "",
                n: s.count,
              }))}
            />
            <Table
              title={t("insights.devices")}
              unit={t("insights.visits")}
              rows={d.devices.map((v) => ({
                key: v.device,
                name: deviceWords(v.device),
                more: "",
                n: v.count,
              }))}
            />
            <Table
              title={t("insights.campaigns")}
              unit={t("insights.visits")}
              rows={d.campaigns.map((c) => ({
                key: `${c.campaign} ${c.source}`,
                name: c.campaign,
                more: c.source,
                n: c.count,
              }))}
            />
            <Table
              title={t("insights.forms")}
              unit={t("insights.sent")}
              rows={d.forms.map((f) => ({ key: f.address, name: f.address, more: "", n: f.count }))}
            />
          </div>
        </>
      )}
      <p className={styles.small}>{t("insights.foot")}</p>
    </>
  );
}

function kindWords(kind: string): string {
  switch (kind) {
    case "out":
      return t("insights.kind.out");
    case "file":
      return t("insights.kind.file");
    case "email":
      return t("insights.kind.email");
    case "phone":
      return t("insights.kind.phone");
    case "button":
      return t("insights.kind.button");
    default:
      return t("insights.kind.page");
  }
}

export function deviceWords(device: string): string {
  if (device === "phone") return t("insights.device.phone");
  return device === "tablet" ? t("insights.device.tablet") : t("insights.device.desktop");
}

/** A round number at or above the busiest day, in four even steps. */
export function axisTop(max: number): number {
  if (max <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 4, 8, 10, 20]) {
    if (max <= m * power && (m * power) % 4 === 0) return m * power;
  }
  return 20 * power;
}

/** Visitors a day as a line; each day's numbers on hover, and all of them in the table under it. */
function Chart(props: { readonly daily: InsightsReply["daily"] }) {
  const { daily } = props;
  // Drawn near its own size on a phone, or its words shrink with it (S-3650).
  const phone = usePhone();
  const [w, h, left, right, top, bottom] = [phone ? 330 : 760, 220, phone ? 34 : 46, 12, 12, 26];
  const max = axisTop(Math.max(...daily.map((d) => d.visitors)));
  const step = (w - left - right) / Math.max(1, daily.length - 1);
  const x = (i: number) => (daily.length === 1 ? (left + w - right) / 2 : left + i * step);
  const y = (v: number) => h - bottom - ((h - top - bottom) * v) / max;
  const points = daily.map((d, i) => `${x(i).toFixed(1)},${y(d.visitors).toFixed(1)}`);
  const parts = phone ? 2 : 4;
  const ticks = [
    ...new Set(
      [0, 1, 2, 3, 4].map((k) => Math.round((Math.min(k, parts) * (daily.length - 1)) / parts)),
    ),
  ];
  const said = (d: InsightsReply["daily"][number]) =>
    t("insights.day", { day: d.day, visitors: count(d.visitors), views: count(d.views) });
  return (
    <figure className={styles.chart}>
      <figcaption>{t("insights.by_day")}</figcaption>
      <svg viewBox={`0 0 ${String(w)} ${String(h)}`} aria-hidden="true">
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line
              className={styles.gridline}
              x1={left}
              x2={w - right}
              y1={y((max * k) / 4)}
              y2={y((max * k) / 4)}
            />
            <text className={styles.tick} x={left - 8} y={y((max * k) / 4) + 4} textAnchor="end">
              {count((max * k) / 4)}
            </text>
          </g>
        ))}
        {ticks.map((i) => (
          <text
            key={i}
            className={styles.tick}
            x={x(i)}
            y={h - 6}
            textAnchor={
              daily.length === 1
                ? "middle"
                : i === 0
                  ? "start"
                  : i === daily.length - 1
                    ? "end"
                    : "middle"
            }
          >
            {daily[i]?.day}
          </text>
        ))}
        <polygon
          className={styles.area}
          points={`${String(x(0))},${String(y(0))} ${points.join(" ")} ${String(x(daily.length - 1))},${String(y(0))}`}
        />
        <polyline className={styles.line} points={points.join(" ")} />
        {daily.map((d, i) => (
          <rect
            key={d.day}
            className={styles.dot}
            x={x(i) - step / 2}
            y={top}
            width={Math.max(1, step)}
            height={h - top - bottom}
          >
            <title>{said(d)}</title>
          </rect>
        ))}
      </svg>
      <details>
        <summary>{t("insights.day_table")}</summary>
        <div className={records.tableWrap}>
          <table className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("statistics.col.period")}</th>
                <th scope="col">{t("insights.visitors.title")}</th>
                <th scope="col">{t("insights.views")}</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.day}>
                  <th scope="row">{d.day}</th>
                  <td>{count(d.visitors)}</td>
                  <td>{count(d.views)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function Table(props: {
  readonly title: string;
  readonly unit: string;
  readonly rows: readonly {
    readonly key: string;
    readonly name: string;
    readonly more: string;
    readonly n: number;
  }[];
}) {
  if (props.rows.length === 0) return null;
  return (
    <div className={records.tableWrap}>
      <table className={records.table}>
        <caption>{props.title}</caption>
        <thead>
          <tr>
            <th scope="col">{t("insights.name")}</th>
            <th scope="col">{props.unit}</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className={styles.words}>
                {r.name}
                {r.more === "" ? null : <div className={styles.small}>{r.more}</div>}
              </th>
              <td>{count(r.n)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
