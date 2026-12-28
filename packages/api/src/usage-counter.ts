/**
 * Usage statistics (T-151, D-631): the public server counts page views of
 * items (collections included), of the home page, browse and the site's own
 * pages by their address (S-626), downloads, searches (and those that found
 * nothing) and referring sites, without tracking anyone: nothing that
 * identifies a visitor is read into a count (no address, cookie or user
 * agent is kept), and known bots and link previews are left out. Counts
 * are kept in memory and added to the database in one statement now and
 * then (every 30 seconds on a server that stays up; when a one-request
 * answer's server closes), so a page never waits on them.
 */
import type { UsageCount } from "@oculus/db/on-demand";

export interface UsageHit {
  readonly organizationId: string;
  readonly siteId: string;
  readonly kind: "view" | "download" | "search" | "search_empty" | "scan" | "page" | "missed";
  /** A record ID (a view, download or label scan), the words searched, or an address. */
  readonly subject: string;
}

/** What of a request the counter looks at: never its address. */
export interface UsageRequest {
  readonly method?: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

export interface UsageCounterOptions {
  /** Adds the counts (`addUsageCounts` on the writer's pool). */
  readonly write: (rows: readonly UsageCount[]) => Promise<unknown>;
  /** How often counts are written on a server that stays up (default 30 s); 0: only by `flush`. */
  readonly flushMs?: number;
  /** The most different counters held between writes (default 10,000): more are dropped. */
  readonly maxKeys?: number;
  readonly now?: () => number;
  /** Told when a write fails (the counts are dropped, never retried for ever). */
  readonly onError?: (error: unknown) => void;
}

/** User agents of crawlers, link previews, monitors and scripts: not visitors. */
export const BOT_AGENT =
  /bot\b|bot\/|crawl|spider|slurp|archiver|curl\/|wget\/|python|httpclient|http-client|headless|phantomjs|facebookexternalhit|embedly|preview|monitor|pingdom|uptime|scan|feedfetcher|java\/|go-http-client|okhttp|axios|node-fetch|undici|lighthouse|semrush|ahrefs|mj12|yandex|baidu|bingpreview|petalbot|bytespider|gptbot|ccbot|claudebot|perplexity/i;

/** Whether a request is a person's browser, as far as can be told without tracking. */
export function isVisitor(request: UsageRequest): boolean {
  if (request.method !== undefined && request.method !== "GET") return false;
  const agent = request.headers["user-agent"];
  if (typeof agent !== "string" || agent.trim() === "" || BOT_AGENT.test(agent)) return false;
  // A page fetched ahead of time (link prefetch) isn't a visit.
  const purpose = request.headers["sec-purpose"] ?? request.headers.purpose;
  if (typeof purpose === "string" && /prefetch|prerender/i.test(purpose)) return false;
  return true;
}

/** The words searched as counted: lower case, spaces collapsed, at most 100 characters; "" for none. */
export function searchWords(query: string): string {
  return query
    .normalize("NFKC")
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .trim();
}

/** The referring site's host name, when it is another site's (else undefined). */
export function referrerHost(referer: unknown, siteOrigin: string | undefined): string | undefined {
  if (typeof referer !== "string" || referer.length > 2048) return undefined;
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "" || host.length > 200 || !/^[a-z0-9.:[\]-]+$/.test(host)) return undefined;
  if (siteOrigin !== undefined) {
    try {
      if (new URL(siteOrigin).hostname.toLowerCase().replace(/^www\./, "") === host) {
        return undefined;
      }
    } catch {
      // Not an origin: compared with nothing.
    }
  }
  return host;
}

const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export class UsageCounter {
  private pending = new Map<string, UsageCount>();
  private timer: NodeJS.Timeout | undefined;
  private writing: Promise<void> = Promise.resolve();
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(private readonly options: UsageCounterOptions) {
    this.now = options.now ?? Date.now;
    this.maxKeys = options.maxKeys ?? 10_000;
  }

  /** Counts one hit (and, for a page, a referring site), if the request is a visitor's. */
  count(request: UsageRequest, hit: UsageHit, siteOrigin?: string): void {
    if (!isVisitor(request)) return;
    const subject =
      hit.kind === "search" || hit.kind === "search_empty" ? searchWords(hit.subject) : hit.subject;
    if ((hit.kind === "search" || hit.kind === "search_empty") && subject === "") return;
    const day = dayOf(this.now());
    this.add({ ...hit, subject, day });
    if (hit.kind === "view" || hit.kind === "page") {
      const host = referrerHost(request.headers.referer, siteOrigin);
      if (host !== undefined) this.add({ ...hit, kind: "referrer", subject: host, day });
    }
  }

  private add(row: Omit<UsageCount, "count">): void {
    const key = `${row.organizationId}\u0000${row.siteId}\u0000${row.day}\u0000${row.kind}\u0000${row.subject}`;
    const held = this.pending.get(key);
    if (held !== undefined) {
      this.pending.set(key, { ...held, count: held.count + 1 });
      return;
    }
    if (this.pending.size >= this.maxKeys) return;
    this.pending.set(key, { ...row, count: 1 });
  }

  /** How many different counters wait to be written (tests). */
  get waiting(): number {
    return this.pending.size;
  }

  /** Writes what is counted so far (one write at a time; a failed write's counts are dropped). */
  flush(): Promise<void> {
    this.writing = this.writing.then(async () => {
      if (this.pending.size === 0) return;
      const rows = [...this.pending.values()];
      this.pending = new Map();
      try {
        await this.options.write(rows);
      } catch (error) {
        this.options.onError?.(error);
      }
    });
    return this.writing;
  }

  /** Starts writing every `flushMs` (a server that stays up). */
  start(): void {
    const every = this.options.flushMs ?? 30_000;
    if (every <= 0 || this.timer !== undefined) return;
    this.timer = setInterval(() => void this.flush(), every);
    this.timer.unref();
  }

  /** Stops the timer and writes what is left. */
  async stop(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }
}
