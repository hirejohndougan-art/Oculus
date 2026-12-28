/**
 * Visitor analytics on the public sites (T-203, D-970): what a page carries
 * at its end, the messages its script sends, and the click map. Loaded only
 * for a site that counts something (public-pages.ts), never at start-up.
 *
 * - **Off until a site manager turns it on.** A site that counts nothing and
 *   names no Google Analytics ID sends exactly the pages it did before.
 * - **Who a visitor is:** a random ID in a cookie of that site's own that no
 *   script can read, kept a year at most and never lengthened, signed, so
 *   only an ID this server gave out is counted. The database holds a keyed
 *   hash of it. No name, address, IP address or user agent is stored.
 * - **Who isn't counted:** someone who declined; before they accept, where
 *   the site asks first; Do Not Track and Global Privacy Control (the script
 *   sends nothing); known bots; staff with the edit bar.
 * - **Pages that carry nothing:** a visitor's account and lists, every form's
 *   page (`/site/…`, deeds of gift), and anything but a page that was found.
 * - **A message is believed only so far:** its page and layout are signed by
 *   the page itself, an address sends a limited number, and the tables stop
 *   growing at a daily limit, so a script can inflate a count but not fill
 *   the database.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { PublicSiteInsights } from "@oculus/db";
import type { Heatmap, HeatmapPage, InsightKind, InsightVisit } from "@oculus/db/insights";
import { CLICK_KINDS, INSIGHT_DEVICES } from "@oculus/db/insights";
import { HEATMAP_CSS, HEATMAP_SCRIPT, INSIGHTS_SCRIPT } from "./insights-script.js";
import { html, pageReply, scriptAsset, type PageReply, type SafeHtml } from "./pages.js";
import { pt } from "./public-words.js";
import { assetVersion } from "./static-cache.js";

export const INSIGHTS_ASSET = scriptAsset(INSIGHTS_SCRIPT);
export const HEATMAP_ASSET = scriptAsset(HEATMAP_SCRIPT);
export const HEATMAP_STYLE = HEATMAP_CSS;
const INSIGHTS_VERSION = assetVersion(INSIGHTS_SCRIPT);
const HEATMAP_VERSION = assetVersion(HEATMAP_SCRIPT);
const HEATMAP_CSS_VERSION = assetVersion(HEATMAP_CSS);

/** The width a click map shows a page at, for each kind of device. */
const WIDTHS = { desktop: 1280, tablet: 820, phone: 390 } as const;

const mac = (key: Uint8Array, ...parts: readonly string[]): string =>
  createHmac("sha256", key).update(parts.join("\u0000")).digest("base64url").slice(0, 22);

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A page's address as counted: its path alone; undefined for a page that is never counted. */
export function countedAddress(url: string | undefined): string | undefined {
  let path = /^[^?#]*/.exec(url ?? "")?.[0] ?? "";
  // One by one: a pattern's cost grows with the square of an address's slashes (S-1500).
  let end = path.length;
  while (end > 1 && path[end - 1] === "/") end -= 1;
  path = path.slice(0, end);
  if (!/^\/[\x21-\x7e]*$/.test(path) || path.length > 200) return undefined;
  if (/^\/(?:site|deed-of-gift)(?:\/|$)/.test(path)) return undefined;
  return path;
}

/** Whether the address's query changes what the page shows (then its clicks aren't put on a map). */
function changesPage(url: string): boolean {
  const query = /\?([^#]*)/.exec(url)?.[1] ?? "";
  return [...new URLSearchParams(query).keys()].some(
    (k) => !/^(?:utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|msclkid|oculus-map)$/.test(k),
  );
}

/** The shape of a page: which elements its main part has, whatever they say. */
export function layoutOf(body: string): string {
  const main = body
    .slice(Math.max(0, body.indexOf("<main ")), body.lastIndexOf("</main>"))
    // The unseen records a saved page picks others from (S-1004): not the page's shape.
    .replace(/<template data-random-more>[\s\S]*?<\/template\s*>\s*<script\b[^>]*><\/script>/g, "")
    // A card is a card, with a picture and a date or without (S-1340): the ones
    // picked at random differ at each visit, which split the page's clicks
    // between as many maps.
    .replace(/<ul class="home-cards">[\s\S]*?<\/ul\s*>/g, (cards) =>
      cards.replace(/<li\b[\s\S]*?<\/li\s*>/g, "<li>"),
    );
  const tags = main.replace(/<svg\b[\s\S]*?<\/svg>/g, "").match(/<\/?[a-z][a-z0-9]*/g) ?? [];
  return createHash("sha256").update(tags.join("")).digest("hex").slice(0, 16);
}

const NOTICE = {
  counting: "public.insights.notice",
  google: "public.insights.notice_google",
  both: "public.insights.notice_both",
} as const;

/** What a counted page ends with: the notice until they answer it, and the script. */
export function insightsTail(input: {
  readonly insights: PublicSiteInsights;
  readonly key: Uint8Array;
  readonly siteId: string;
  readonly url: string;
  readonly body: string;
  /** Their answer to the notice, from its cookie. */
  readonly choice: string | undefined;
  readonly language: string | undefined;
}): SafeHtml | undefined {
  const { insights, language } = input;
  const page = countedAddress(input.url);
  if (page === undefined || (!insights.counting && insights.google.length === 0)) return undefined;
  const choice = input.choice === "all" || input.choice === "essential" ? input.choice : "";
  // They declined: nothing to load at all.
  if (choice === "essential") return undefined;
  const layout = layoutOf(input.body);
  const heat = insights.counting && insights.heatmaps && !changesPage(input.url);
  const said =
    insights.words ??
    pt(
      language,
      NOTICE[!insights.counting ? "google" : insights.google.length === 0 ? "counting" : "both"],
    );
  return html`${
      choice === ""
        ? html`<aside
            class="site-popup"
            id="oculus-notice"
            hidden
            aria-label="${pt(language, "public.insights.label")}"
          >
            <p>${said}</p>
            <button type="button" data-choice="all">
              ${pt(language, insights.ask ? "public.insights.accept" : "public.insights.ok")}
            </button>
            <button type="button" data-choice="essential">
              ${pt(language, "public.insights.decline")}
            </button>
          </aside>`
        : ""
    }
    <script
      src="/site/insights.js?v=${INSIGHTS_VERSION}"
      data-page="${page}"
      data-layout="${layout}"
      data-token="${mac(input.key, "page", input.siteId, page, layout)}"
      data-count="${insights.counting ? "1" : ""}"
      data-heat="${heat ? "1" : ""}"
      data-ask="${insights.ask ? "1" : ""}"
      data-choice="${choice}"
      data-google="${insights.google.join(" ")}"
    ></script>`;
}

/** What a page shown inside the click map ends with: its shape, and nothing that counts. */
export function mapTail(body: string): SafeHtml {
  return html`<template id="oculus-map" data-layout="${layoutOf(body)}"></template>`;
}

const SOURCES: readonly (readonly [RegExp, string])[] = [
  [/(^|\.)google\.[a-z.]{2,6}$/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yahoo\.[a-z.]{2,6}$/, "Yahoo"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "Facebook"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(twitter\.com|t\.co|x\.com)$/, "X (Twitter)"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "LinkedIn"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)(pinterest\.[a-z.]{2,6}|pin\.it)$/, "Pinterest"],
  [/(^|\.)nextdoor\.com$/, "Nextdoor"],
];

/** Text as stored: one line, no control characters, at most `max` characters. */
const line = (value: unknown, max: number): string =>
  typeof value === "string"
    ? Array.from(
        value
          .normalize("NFC")
          .replace(/[\p{C}\s]+/gu, " ")
          .trim(),
      )
        .slice(0, max)
        .join("")
        .trim()
    : "";

/** A campaign's name, unless it looks like someone's email address or phone number. */
const campaignOf = (value: unknown, max: number): string => {
  const text = line(value, max);
  return /@|%40|(?<!\d)\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}(?!\d)/i.test(text) ? "" : text;
};

/** Where a visit came from: a campaign's source, a known site, another site's host, or "". */
export function sourceOf(host: string, campaignSource: string, ownHost: string): string {
  if (campaignSource !== "") {
    const known = SOURCES.find(([p]) => p.test(`${campaignSource.toLowerCase()}.com`));
    return known?.[1] ?? campaignSource;
  }
  const from = host.toLowerCase().replace(/^www\./, "");
  if (!/^[a-z0-9.-]{1,100}$/.test(from) || from === ownHost.toLowerCase().replace(/^www\./, "")) {
    return "";
  }
  return SOURCES.find(([p]) => p.test(from))?.[1] ?? from;
}

/** IDs and secrets in a form's or page's address are left out of what a form is counted as. */
const formAddress = (path: string): string =>
  path.replace(/[?#].*$/s, "").replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}(?=\/|$)/g, "");

function clickOf(event: readonly unknown[]): InsightVisit["clicks"][number] | undefined {
  if (event[0] === "f") {
    const target = line(formAddress(line(event[1], 1000)), 200);
    // The forms people fill in for the site, never their account, a choice or a search.
    return /^\/(?:site\/(?:forms|messages|transcribe|community-record)|deed-of-gift)(?:\/|$)/.test(
      target,
    )
      ? { kind: "form", target, label: "" }
      : undefined;
  }
  const kind = event[1] as InsightKind;
  if (!(CLICK_KINDS as readonly unknown[]).includes(kind)) return undefined;
  const raw = line(event[2], 1000);
  const label = line(event[3], 80);
  let target: string;
  if (kind === "button") target = line(raw, 100);
  else if (kind === "phone") target = raw.replace(/[^0-9+*#,;]/g, "").slice(0, 40);
  else if (kind === "email") {
    target = /^[^\s@,]{1,64}@[^\s@,]{1,190}$/.test(raw) ? raw.toLowerCase().slice(0, 200) : "";
  } else target = line(raw.replace(/[?#].*$/s, ""), 200);
  if (kind === "page" && (!target.startsWith("/") || /^\/site\/(?!images\/)/.test(target))) {
    return undefined;
  }
  return target === "" ? undefined : { kind, target, label };
}

const PART = /^(?:main|header|footer)(?:\/\d{1,4})*$/;
const isSpot = (n: unknown): n is number => Number.isInteger(n) && Number(n) >= 0 && Number(n) < 40;

export interface HitAnswer {
  /** What to add, or undefined for a message that isn't believed. */
  readonly visit?: InsightVisit;
  /** A new visitor's cookie. */
  readonly cookie?: string;
}

/** Reads a page's message (`POST /site/insights/hit`). */
export async function readHit(input: {
  readonly body: unknown;
  readonly key: Uint8Array;
  readonly site: { readonly organizationId: string; readonly siteId: string };
  readonly ownHost: string;
  readonly insights: PublicSiteInsights;
  readonly cookie: string | undefined;
  readonly now: number;
  /** Whether this address may still add a visitor today. */
  readonly mayBeNew: () => Promise<boolean>;
}): Promise<HitAnswer> {
  const { key, site, insights } = input;
  if (typeof input.body !== "object" || input.body === null) return {};
  const b = input.body as Readonly<Record<string, unknown>>;
  const { page, layout, token, device } = b;
  if (
    typeof page !== "string" ||
    typeof layout !== "string" ||
    typeof token !== "string" ||
    !same(token, mac(key, "page", site.siteId, page, layout)) ||
    (device !== 0 && device !== 1 && device !== 2)
  ) {
    return {};
  }
  const events = (Array.isArray(b.events) ? b.events : [])
    .slice(0, 50)
    .filter((e): e is unknown[] => Array.isArray(e));
  const clicks = events
    .filter((e) => e[0] === "c" || e[0] === "f")
    .map(clickOf)
    .filter((c) => c !== undefined);
  const spots: { part: string; x: number; y: number }[] = [];
  if (insights.heatmaps) {
    for (const [type, part, x, y] of events) {
      if (type !== "h" || typeof part !== "string" || part.length > 160 || !PART.test(part)) {
        continue;
      }
      if (isSpot(x) && isSpot(y)) spots.push({ part, x, y });
    }
    const depth = b.depth;
    if (typeof depth === "number" && Number.isInteger(depth) && depth >= 1 && depth <= 10) {
      spots.push({ part: "scroll", x: 0, y: depth });
    }
  }
  let cookie: string | undefined;
  let view: InsightVisit["view"];
  if (b.view === true) {
    const from = {
      source: sourceOf(line(b.from, 100), campaignOf(b.source, 60), input.ownHost),
      campaign: campaignOf(b.campaign, 100),
    };
    const held = /^([A-Za-z0-9_-]{22})([A-Za-z0-9_-]{22})$/.exec(input.cookie ?? "");
    let id =
      held !== null && same(held[2] ?? "", mac(key, "visitor", site.siteId, held[1] ?? ""))
        ? held[1]
        : undefined;
    const isNew = id === undefined;
    if (id === undefined && b.cookies === true && (await input.mayBeNew())) {
      id = randomBytes(16).toString("base64url");
      cookie = id + mac(key, "visitor", site.siteId, id);
    }
    view = {
      ...(id === undefined
        ? {}
        : {
            visitor: createHmac("sha256", key)
              .update(`hash\u0000${site.siteId}\u0000${id}`)
              .digest("hex")
              .slice(0, 32),
          }),
      isNew,
      ...from,
    };
  }
  if (view === undefined && clicks.length === 0 && spots.length === 0) return {};
  return {
    visit: {
      organizationId: site.organizationId,
      siteId: site.siteId,
      day: new Date(input.now).toISOString().slice(0, 10),
      page,
      layout,
      device,
      ...(view === undefined ? {} : { view }),
      clicks,
      spots,
    },
    ...(cookie === undefined ? {} : { cookie }),
  };
}

export type MapDevice = keyof typeof WIDTHS;
export const isMapDevice = (value: unknown): value is MapDevice =>
  (INSIGHT_DEVICES as readonly unknown[]).includes(value);

/** What the click map's script asks for. */
export function mapAnswer(map: Heatmap): Heatmap {
  return {
    layout: map.layout,
    clicks: map.clicks,
    spots: map.spots.slice(0, 6000),
    scroll: map.scroll,
  };
}

/** The click map's page: the site's page in a frame, and how far down people get. */
export function heatmapPage(input: {
  readonly siteName: string;
  readonly language: string | undefined;
  readonly pages: readonly HeatmapPage[];
  readonly page: string;
  readonly device: MapDevice;
}): PageReply {
  const { language, page, device } = input;
  const w = (key: Parameters<typeof pt>[1]) => pt(language, key);
  const choices = input.pages.some((p) => p.address === page)
    ? input.pages
    : [{ address: page, title: null, count: 0 }, ...input.pages];
  const names = { desktop: "computer", tablet: "tablet", phone: "phone" } as const;
  const chosen = (yes: boolean) => (yes ? html` selected` : "");
  const depths = [
    [3, "public.heatmap.third"],
    [5, "public.heatmap.half"],
    [8, "public.heatmap.most"],
    [10, "public.heatmap.end"],
  ] as const;
  return pageReply(
    200,
    html`<!doctype html>
      <html lang="${language ?? "en"}">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>${w("public.heatmap.title")} · ${input.siteName}</title>
          <link rel="stylesheet" href="/site/heatmap.css?v=${HEATMAP_CSS_VERSION}" />
        </head>
        <body>
          <a class="skip" href="#map">${w("public.skip")}</a>
          <main class="map-page" id="map" tabindex="-1">
            <h1>${w("public.heatmap.title")}</h1>
            <p>${w("public.heatmap.lead")}</p>
            <form class="map-form" method="get" action="/site/heatmap">
              <label
                >${w("public.heatmap.page")}
                <select name="page">
                  ${choices.map(
                    (p) =>
                      html`<option value="${p.address}" ${chosen(p.address === page)}>
                        ${p.title ?? p.address} (${p.count})
                      </option>`,
                  )}
                </select></label
              >
              <label
                >${w("public.heatmap.device")}
                <select name="device">
                  ${INSIGHT_DEVICES.map(
                    (id) =>
                      html`<option value="${id}" ${chosen(id === device)}>
                        ${w(`public.heatmap.${names[id]}`)}
                      </option>`,
                  )}
                </select></label
              >
              <button type="submit">${w("public.heatmap.show")}</button>
            </form>
            <p
              class="map-note"
              id="map-note"
              role="status"
              hidden
              data-older="${w("public.heatmap.older")}"
              data-failed="${w("public.heatmap.failed")}"
            ></p>
            <div class="map-grid">
              <div id="map-box">
                <iframe
                  id="map-frame"
                  title="${w("public.heatmap.frame")}"
                  width="${WIDTHS[device]}"
                  height="900"
                  data-page="${page}"
                  data-device="${device}"
                  inert
                  aria-hidden="true"
                ></iframe>
              </div>
              <aside class="map-side">
                <h2>${w("public.heatmap.clicks")}</h2>
                <p id="map-clicks">…</p>
                <h2>${w("public.heatmap.scroll")}</h2>
                <table>
                  <tbody>
                    ${depths.map(
                      ([tenth, key]) =>
                        html`<tr>
                          <th scope="row">${w(key)}</th>
                          <td data-reached="${tenth}">…</td>
                        </tr>`,
                    )}
                  </tbody>
                </table>
              </aside>
            </div>
          </main>
          <script src="/site/heatmap.js?v=${HEATMAP_VERSION}"></script>
        </body>
      </html>`,
    { script: true, ownFrames: true },
  );
}
