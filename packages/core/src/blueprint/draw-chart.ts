/**
 * Blueprint's chart as a drawing the server makes (T-200e), with no script:
 * SVG in two shapes, for a wide place and a narrow one, so its words stay
 * readable on a phone. Each mark says its figure when pointed at, and every
 * figure is in a table below it, which is what a screen reader reads.
 */
import { text } from "./css.js";
import { entries } from "./draw-content.js";
import { escapeText, oneOf, yes, type Draw } from "./draw-parts.js";
import { csvRows } from "./draw-pressed.js";
import type { Settings } from "./types.js";

/** Colours in their fixed order; a set or slice past them is folded or left to the table. */
const MOST_SETS = 8;
const MOST_LABELS = 200;

interface Series {
  readonly label: string;
  readonly values: readonly (number | undefined)[];
  /** Its colour's class, and its entry's, which may set another. */
  readonly mark: string;
}

const numberOf = (typed: string): number | undefined => {
  const plain = typed
    .replace(/[\s\u00a0$€£%]/g, "")
    .replace("\u2212", "-")
    // Thousands with commas between, as a spreadsheet writes them in quotes: "12,500".
    .replace(/^([+-]?\d{1,3})((?:,\d{3})+)(?=$|\.)/, (_all, first: string, rest: string) =>
      first.concat(rest.replaceAll(",", "")),
    );
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : undefined;
};
const parts = (list: unknown): readonly string[] =>
  text(list)
    .split(",")
    .map((v) => v.trim());

/** The labels along the chart, and each set's figures. */
export function chartData(s: Settings): {
  readonly labels: readonly string[];
  readonly sets: readonly Series[];
} {
  const mark = (i: number) => `bpb-chart__c--${String(i + 1)}`;
  if (s.source === "csv") {
    const csv = text(s.csv_text);
    const first = csv.trim().split("\n")[0] ?? "";
    const between =
      first.split(";").length > first.split(",").length ? ";" : first.includes("\t") ? "\t" : ",";
    const [head = [], ...rows] = csvRows(csv, between);
    const kept = rows.filter((r) => r.some((c) => c.trim() !== "")).slice(0, MOST_LABELS);
    return {
      labels: kept.map((r) => (r[0] ?? "").trim()),
      sets: head.slice(1, MOST_SETS + 1).map((label, i) => ({
        label: label.trim(),
        values: kept.map((r) => numberOf(r[i + 1] ?? "")),
        mark: mark(i),
      })),
    };
  }
  const labels = parts(s.labels)
    .filter((l) => l !== "")
    .slice(0, MOST_LABELS);
  return {
    labels,
    sets: entries(s.datasets)
      .slice(0, MOST_SETS)
      .map((entry, i) => {
        const values = parts(entry.values).map(numberOf);
        return {
          label: text(entry.label).trim(),
          values: labels.map((_l, n) => values[n]),
          mark: `${mark(i)} bpb-item-${text(entry._id)}`,
        };
      }),
  };
}

const at = (n: number): string => String(Math.round(n * 10) / 10);
const figure = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
/** An axis's figure: 12,000 as 12K. */
const short = (n: number, largest: number): string =>
  largest >= 10_000
    ? n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })
    : figure(n);

/** Round steps from below the least to above the most, four or five of them. */
export function ticksOf(least: number, most: number): readonly number[] {
  const span = most - least || Math.abs(most) || 1;
  const rough = span / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
  const from = Math.floor(least / step + 1e-9);
  const to = Math.ceil(most / step - 1e-9);
  return Array.from({ length: Math.max(1, to - from) + 1 }, (_v, i) =>
    Number(((from + i) * step).toPrecision(12)),
  );
}

/** About how wide words are at the chart's own size of letter. */
const LETTER = 6.6;
const wide = (words: string): number => Array.from(words).length * LETTER;
const fitted = (words: string, room: number): string => {
  const letters = Array.from(words);
  const most = Math.max(1, Math.floor(room / LETTER));
  return letters.length <= most ? words : `${letters.slice(0, Math.max(1, most - 1)).join("")}…`;
};

const words = (x: number, y: number, said: string, anchor = "middle", more = ""): string =>
  `<text class="bpb-chart__words${more}" x="${at(x)}" y="${at(y)}" text-anchor="${anchor}">${escapeText(said)}</text>`;
const line = (x1: number, y1: number, x2: number, y2: number, name: string): string =>
  `<line class="${name}" x1="${at(x1)}" y1="${at(y1)}" x2="${at(x2)}" y2="${at(y2)}"/>`;

/** A bar from its base to its end, the end's corners rounded; `along` is up (or down) or sideways. */
function bar(
  base: number,
  end: number,
  side: number,
  thick: number,
  sideways: boolean,
  mark: string,
  said: string,
  round: boolean,
): string {
  const way = end < base ? -1 : 1;
  const r = round ? Math.min(4, thick / 2, Math.abs(end - base)) : 0;
  const near = end - way * r;
  const point = (along: number, across: number) =>
    sideways ? `${at(along)} ${at(across)}` : `${at(across)} ${at(along)}`;
  const d =
    `M${point(base, side)}L${point(near, side)}` +
    (r > 0 ? `Q${point(end, side)} ${point(end, side + r)}` : "") +
    (r > 0
      ? `L${point(end, side + thick - r)}Q${point(end, side + thick)} ${point(near, side + thick)}`
      : `L${point(end, side + thick)}`) +
    `L${point(base, side + thick)}Z`;
  return `<path class="bpb-chart__mark ${mark}" d="${d}"><title>${escapeText(said)}</title></path>`;
}

interface Shape {
  readonly width: number;
  readonly height: number;
}

interface Chart {
  readonly type: string;
  readonly labels: readonly string[];
  readonly sets: readonly Series[];
  readonly stacked: boolean;
  readonly zero: boolean;
  readonly grid: boolean;
  readonly xTitle: string;
  readonly yTitle: string;
  readonly said: (n: number) => string;
  readonly other: string;
}

/** What a mark says when pointed at. */
const saying = (c: Chart, set: Series, i: number, v: number): string =>
  [set.label, c.labels[i]].filter((w) => w).join(", ") + `: ${c.said(v)}`;

function axisChart(c: Chart, { width, height: tall }: Shape): string {
  const sideways = c.type === "horizontalBar";
  const bars = sideways || c.type === "bar";
  const stacked = c.stacked && bars;
  const n = c.labels.length;
  const m = c.sets.length;
  const sums = c.labels.map((_l, i) => {
    const values = c.sets.map((set) => set.values[i] ?? 0);
    return [
      values.filter((v) => v < 0).reduce((a, b) => a + b, 0),
      values.filter((v) => v > 0).reduce((a, b) => a + b, 0),
    ];
  });
  const all = stacked
    ? sums.flat()
    : c.sets.flatMap((set) => set.values.filter((v): v is number => v !== undefined));
  // A bar's length is its figure, so bars always start at zero.
  const zero = bars || c.zero;
  const ticks = ticksOf(
    Math.min(...all, ...(zero ? [0] : [])),
    Math.max(...all, ...(zero ? [0] : [])),
  );
  const [low, high] = [ticks[0] ?? 0, ticks.at(-1) ?? 1];
  const largest = Math.max(Math.abs(low), Math.abs(high));
  const tickWords = ticks.map((t) => c.said(t).replace(figure(t), short(t, largest)));
  // Bars on their side take the height their number asks for.
  const thickness = sideways ? Math.min(20, Math.max(8, 48 / (stacked ? 1 : m))) : 0;
  const row = (stacked ? 1 : m) * (thickness + 2) + 14;
  const top = 12;
  const under = 26 + (c.xTitle ? 20 : 0);
  const height = sideways ? top + n * row + under : tall;
  const side = sideways
    ? Math.min(width * 0.36, Math.max(...c.labels.map(wide)) + 10)
    : Math.max(...tickWords.map(wide)) + 10;
  const left = 4 + side + (c.yTitle ? 20 : 0);
  // The last figure along the bottom is centred on the plot's edge.
  const right = sideways ? Math.max(12, wide(tickWords.at(-1) ?? "") / 2 + 2) : 8;
  const [plotW, plotH] = [width - left - right, height - top - under];
  const along = (v: number): number => {
    const part = (v - low) / (high - low || 1);
    return sideways ? left + part * plotW : top + plotH - part * plotH;
  };
  const band = (sideways ? plotH : plotW) / n;
  const start = (i: number): number => (sideways ? top : left) + i * band;
  const out: string[] = [];
  ticks.forEach((t, i) => {
    const p = along(t);
    if (c.grid || t === 0)
      out.push(
        sideways
          ? line(p, top, p, top + plotH, t === 0 ? "bpb-chart__axis" : "bpb-chart__grid")
          : line(left, p, left + plotW, p, t === 0 ? "bpb-chart__axis" : "bpb-chart__grid"),
      );
    // Every other figure along the bottom where they would run together.
    if (
      sideways &&
      i % 2 === 1 &&
      Math.max(...tickWords.map(wide)) + 8 > plotW / (ticks.length - 1)
    )
      return;
    out.push(
      sideways
        ? words(p, top + plotH + 18, tickWords[i] ?? "")
        : words(left - 8, p + 4, tickWords[i] ?? "", "end"),
    );
  });
  // Labels along the bottom: as many as fit without touching.
  const longest = Math.min(Math.max(...c.labels.map(wide)), width / 3);
  const every = sideways ? 1 : Math.max(1, Math.ceil((longest + 8) / band));
  c.labels.forEach((l, i) => {
    if (i % every !== 0) return;
    out.push(
      sideways
        ? words(left - 8, start(i) + band / 2 + 4, fitted(l, side - 6), "end")
        : words(start(i) + band / 2, top + plotH + 18, fitted(l, Math.max(band * every - 6, 20))),
    );
  });
  if (c.xTitle) out.push(words(left + plotW / 2, height - 6, fitted(c.xTitle, plotW)));
  if (c.yTitle)
    out.push(
      `<g transform="translate(14 ${at(top + plotH / 2)}) rotate(-90)">${words(0, 0, fitted(c.yTitle, plotH))}</g>`,
    );
  if (bars) {
    const each = stacked ? 1 : m;
    const thick = sideways
      ? thickness
      : Math.max(1, Math.min(24, (band * 0.72 - 2 * (each - 1)) / each));
    const group = each * thick + 2 * (each - 1);
    c.labels.forEach((_l, i) => {
      const from = start(i) + (band - group) / 2;
      let [down, up] = [0, 0];
      c.sets.forEach((set, k) => {
        const v = set.values[i];
        if (v === undefined || v === 0) return;
        const base = stacked ? (v < 0 ? down : up) : 0;
        const end = base + v;
        if (v < 0) down = end;
        else up = end;
        const total = sums[i] ?? [0, 0];
        const last = !stacked || end === (v < 0 ? total[0] : total[1]);
        const [a, b] = [along(base), along(end)];
        // Two units of the page show between the parts of a stack.
        const gap = stacked && base !== 0 && Math.abs(b - a) > 4 ? (b < a ? -2 : 2) : 0;
        out.push(
          bar(
            a + gap,
            b,
            from + (stacked ? 0 : k * (thick + 2)),
            thick,
            sideways,
            set.mark,
            saying(c, set, i, v),
            last,
          ),
        );
        // One set's few bars say their own figures.
        const figureWords = c.said(v);
        if (m !== 1) return;
        if (sideways) {
          const inside = b + 6 + wide(figureWords) > width;
          if (v > 0 && !inside) out.push(words(b + 6, from + thick / 2 + 4, figureWords, "start"));
        } else if (v > 0 && wide(figureWords) + 4 <= band && b - 6 > 10)
          out.push(words(from + thick / 2, b - 6, figureWords));
      });
    });
    return svg(width, height, out);
  }
  c.sets.forEach((set) => {
    const points = set.values.flatMap((v, i) =>
      v === undefined ? [] : [{ i, v, x: start(i) + band / 2, y: along(v) }],
    );
    // A figure that is missing breaks the line.
    const runs: (typeof points)[] = [];
    for (const p of points) {
      const run = runs.at(-1);
      if (run && run.at(-1)?.i === p.i - 1) run.push(p);
      else runs.push([p]);
    }
    for (const run of runs) {
      const path = run.map((p) => `${at(p.x)} ${at(p.y)}`).join("L");
      const [first, last] = [run[0], run.at(-1)];
      if (c.type === "area" && first && last) {
        const floor = along(Math.min(Math.max(0, low), high));
        out.push(
          `<path class="bpb-chart__area ${set.mark}" d="M${at(first.x)} ${at(floor)}L${path}L${at(last.x)} ${at(floor)}Z"/>`,
        );
      }
      out.push(`<path class="bpb-chart__line ${set.mark}" d="M${path}"/>`);
    }
    // Dots while there is room for them; a larger ring round each is what is pointed at.
    const dots = band >= 14;
    for (const p of points) {
      const [x, y] = [at(p.x), at(p.y)];
      const alone = runs.some((run) => run.length === 1 && run[0] === p);
      out.push(
        `<g class="bpb-chart__point">${dots || alone ? `<circle class="bpb-chart__dot ${set.mark}" cx="${x}" cy="${y}" r="4"/>` : ""}<circle class="bpb-chart__near" cx="${x}" cy="${y}" r="${at(Math.min(12, Math.max(4, band / 2)))}"><title>${escapeText(saying(c, set, p.i, p.v))}</title></circle></g>`,
      );
    }
  });
  return svg(width, height, out);
}

interface Slice {
  readonly label: string;
  readonly value: number;
  readonly mark: string;
}

/** The first set's parts of the whole, those past the colours together. */
function slicesOf(c: Chart): readonly Slice[] {
  const all = (c.sets[0]?.values ?? []).flatMap((value, i) =>
    value !== undefined && value > 0 ? [{ label: c.labels[i] ?? "", value }] : [],
  );
  const shown = all.length > MOST_SETS ? all.slice(0, MOST_SETS - 1) : all;
  const rest = all.slice(shown.length).reduce((sum, s) => sum + s.value, 0);
  return [...shown, ...(rest > 0 ? [{ label: c.other, value: rest }] : [])].map((s, i) => ({
    ...s,
    mark: `bpb-chart__c--${String(i + 1)}`,
  }));
}

function roundChart(c: Chart, slices: readonly Slice[], size: number): string {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const [middle, outer] = [size / 2, size / 2 - 6];
  const inner = c.type === "doughnut" ? outer * 0.6 : 0;
  const point = (r: number, turn: number) =>
    `${at(middle + r * Math.sin(turn * 2 * Math.PI))} ${at(middle - r * Math.cos(turn * 2 * Math.PI))}`;
  let from = 0;
  const out = slices.flatMap((slice) => {
    const part = slice.value / total;
    const to = from + part;
    const big = part > 0.5 ? 1 : 0;
    // A whole circle is two halves: an arc can't end where it starts.
    const arc = (r: number, a: number, b: number, way: 0 | 1) =>
      part > 0.999
        ? `A${at(r)} ${at(r)} 0 0 ${String(way)} ${point(r, (a + b) / 2)}A${at(r)} ${at(r)} 0 0 ${String(way)} ${point(r, b)}`
        : `A${at(r)} ${at(r)} 0 ${String(big)} ${String(way)} ${point(r, b)}`;
    const d =
      `M${point(outer, from)}${arc(outer, from, to, 1)}` +
      (inner > 0
        ? `L${point(inner, to)}${arc(inner, to, from, 0)}Z`
        : `L${at(middle)} ${at(middle)}Z`);
    const share = `${figure(Math.round(part * 1000) / 10)}%`;
    const half = (from + to) / 2;
    from = to;
    const [x = "0", y = "0"] = point(inner > 0 ? (inner + outer) / 2 : outer * 0.68, half).split(
      " ",
    );
    return [
      `<path class="bpb-chart__slice ${slice.mark}" d="${d}"><title>${escapeText(`${slice.label}: ${c.said(slice.value)} (${share})`)}</title></path>`,
      part >= 0.08
        ? words(
            Number(x),
            Number(y) + 4,
            `${String(Math.round(part * 100))}%`,
            "middle",
            ` bpb-chart__on ${slice.mark}`,
          )
        : "",
    ];
  });
  return svg(size, size, out);
}

const svg = (width: number, height: number, inside: readonly string[]): string =>
  `<svg viewBox="0 0 ${at(width)} ${at(height)}" aria-hidden="true" focusable="false">${inside.join("")}</svg>`;

export const CHART_DRAWS: Readonly<Record<string, Draw>> = {
  chart(s, site) {
    const { labels, sets } = chartData(s);
    const some = sets.some((set) => set.values.some((v) => v !== undefined));
    if (labels.length === 0 || !some)
      return site.editor
        ? `<div class="bpb-chart__empty">${escapeText(site.words.noFigures)}</div>`
        : "";
    const type = oneOf(s.type, ["line", "area", "bar", "horizontalBar", "pie", "doughnut"], "bar");
    const [before, after] = [text(s.value_prefix), text(s.value_suffix)];
    const chart: Chart = {
      type,
      labels,
      sets,
      stacked: yes(s, "stacked") && sets.length > 1,
      zero: yes(s, "begin_zero"),
      grid: yes(s, "grid"),
      xTitle: text(s.x_title).trim(),
      yTitle: text(s.y_title).trim(),
      said: (n) => `${n < 0 ? "−" : ""}${before}${figure(Math.abs(n))}${after}`,
      other: site.words.other,
    };
    const round = type === "pie" || type === "doughnut";
    const slices = round ? slicesOf(chart) : [];
    if (round && slices.length === 0) return "";
    const title = text(s.title).trim();
    const about = text(s.aria_label).trim();
    const names = sets.map((set) => set.label).filter((l) => l !== "");
    const drawn = round
      ? `<div class="bpb-chart__round">${roundChart(chart, slices, 320)}</div>`
      : `<div class="bpb-chart__wide">${axisChart(chart, { width: 680, height: 360 })}</div><div class="bpb-chart__narrow">${axisChart(chart, { width: 340, height: 300 })}</div>`;
    const keys = round ? slices : sets.length > 1 ? sets : [];
    const legend =
      keys.length === 0
        ? ""
        : `<ul class="bpb-chart__legend" aria-hidden="true">${keys
            .map(
              (key) =>
                `<li><span class="bpb-chart__key ${key.mark}"></span>${escapeText(key.label)}</li>`,
            )
            .join("")}</ul>`;
    const below = s.legend === "bottom";
    const cells = labels
      .map(
        (label, i) =>
          `<tr><th scope="row">${escapeText(label)}</th>${sets
            .map((set) => {
              const v = set.values[i];
              return `<td>${v === undefined ? "" : escapeText(chart.said(v))}</td>`;
            })
            .join("")}</tr>`,
      )
      .join("");
    const caption = title || about || names.join(", ") || site.words.figures;
    const table = `<div class="bpb-chart__table-wrap" tabindex="0" role="region" aria-label="${escapeText(caption)}"><table class="bpb-chart__table"><caption>${escapeText(caption)}</caption><thead><tr><td></td>${sets
      .map((set) => `<th scope="col">${escapeText(set.label)}</th>`)
      .join("")}</tr></thead><tbody>${cells}</tbody></table></div>`;
    return (
      `<figure class="bpb-chart bpb-chart--${round ? "round" : "axes"}">` +
      (title ? `<figcaption class="bpb-chart__title">${escapeText(title)}</figcaption>` : "") +
      (below ? "" : legend) +
      // What it shows, in words; the figures themselves are the table's.
      `<div class="bpb-chart__canvas" role="img" aria-label="${escapeText(site.words.chart(about || caption))}">${drawn}</div>` +
      (below ? legend : "") +
      (yes(s, "show_table")
        ? table
        : `<details class="bpb-chart__more"><summary>${escapeText(site.words.figures)}</summary>${table}</details>`) +
      "</figure>"
    );
  },
};
