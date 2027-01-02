/**
 * Cached public Subjects counts (S-038, D-106, on T-034d's D-095).
 *
 * `publicTermCounts` reads every record public on a site, so no public
 * request ever runs it. `PublicSubjects` works the counts out in the
 * background, one site at a time, on a connection pool of its own (the
 * server's staff role, as D-095 requires, but a separate small pool, so
 * staff saves never wait behind it), and keeps the last good result for
 * each public site. `GET /subjects` on a public host answers from that
 * result, never counting: it only asks, at each request, what is public now
 * (`now`, S-1310, on the server's own pool), so a record withdrawn or held
 * back since the pass is out of the list and its counts at once.
 *
 * Refreshing: every `checkEveryMs` (default a minute) the cache reads, once
 * per organization, a marker of what public output depends on
 * (`publicOutputMarker`: record versions and identifiers, mappings,
 * templates, identifier types). When it moved since the counts served were
 * made, the site is counted again, at most once every `minGapMs` (default
 * five minutes, so busy cataloguing doesn't mean back-to-back recounts);
 * without a change, once the counts are `maxAgeMs` old (default an hour).
 * Meanwhile the last good result is served, but only for `staleMs` (default
 * 30 minutes) after a change it doesn't reflect, and never past a day: a
 * withdrawn record's subject mustn't stay up because recounts keep being
 * refused. A recount whose public result is unchanged keeps its `asOf`, so
 * the public can't watch staff work. `stop()` stops a count at its next
 * record.
 *
 * One-request mode (S-447, D-560): there each request is a process of its
 * own, so the counts kept in memory are gone before the next request. The
 * host's cron run counts (`mode: "store"`) and keeps the last good counts in
 * the database (`public_subject_counts`), with when it last read the marker
 * and when it first saw a change they don't reflect; requests
 * (`mode: "read"`) count nothing and serve the stored counts under the same
 * rules: never a day old, nor more than `staleMs` after a change they don't
 * reflect. A request can't see a change made since the pass last read the
 * marker, so it counts any such change as made then: stored counts the pass
 * hasn't vouched for within `staleMs` aren't shown either. The cron run
 * starts from the stored counts, so a recount that changes nothing public
 * keeps their `asOf` there too.
 *
 * Staff see, through `/api/sites/:id/public-subjects` (staff-api.ts), when
 * the counts were made and how many of the site's public records were left
 * out of them and why, by refusal code. That never reaches a public host.
 */
import {
  publicOutputMarker,
  publicTermCountsForStaff,
  readStoredPublicSubjects,
  storePublicSubjects,
  writeOaiStamps,
  writeSitemapDays,
  writePublicSearchDocuments,
  type Database,
  type PublicTermCount,
  type StoredPublicSubjects,
} from "@oculus/db";
import type { SubjectsNow } from "@oculus/db/browse-filters";
import { Refusal } from "./errors.js";
import { wantsPage, type PageReply } from "./pages.js";
import { clientKey, originOf } from "./public-api.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusRequest, OculusRoute } from "./routes.js";
import type { ApiLogRecord } from "./staff-api.js";

/** The Dublin Core term a Subjects page counts. */
export const SUBJECT_TERMS: readonly string[] = Object.freeze(["subject"]);

export interface PublicSubjectsOptions {
  /** A pool of its own on the staff role (one connection is enough), never the public reader. */
  readonly db: Database;
  readonly sites: readonly PublicSite[];
  /**
   * Where the counts live (S-447, D-560): `count` (the default) counts in the
   * background and keeps them in memory; `store` also keeps the last good
   * counts in the database (one-request mode's cron run); `read` counts
   * nothing and serves those stored counts (one-request mode's requests).
   */
  readonly mode?: "count" | "store" | "read";
  readonly log?: (record: ApiLogRecord) => void;
  readonly clock?: () => number;
  /** How often to look for changes (default 60 000 ms). */
  readonly checkEveryMs?: number;
  /** At most one count per site this often, changes or not (default 300 000 ms). */
  readonly minGapMs?: number;
  /** Count again after this long even without a change (default 3 600 000 ms). */
  readonly maxAgeMs?: number;
  /**
   * Stop showing counts a change has made out of date after this long
   * without a good recount (default 1 800 000 ms); then `/subjects` is 503.
   */
  readonly staleMs?: number;
  /** Each count's time limit (default 120 000 ms; `publicTermCounts`' ceiling is 300 000). */
  readonly timeLimitMs?: number;
  /**
   * Also store each site's OAI-PMH datestamps from the same pass (S-041,
   * D-108): `buildAdminServer` turns this on when OAI-PMH is served.
   */
  readonly oaiStamps?: boolean;
  /**
   * Also replace each site's public search index from the same pass
   * (T-080d2, D-153): the words of each shown record's public output only.
   * `buildAdminServer` turns this on with the public pages.
   */
  readonly searchIndex?: boolean;
  /**
   * Told when a pass changed what the public lists are drawn from (S-1060):
   * a copy of Browse saved since the change itself still has the values and
   * counts from before it, so the saved pages go then too.
   */
  readonly onListsChanged?: () => void;
  /**
   * Records the OAI-PMH lists stepped past as too slow that have read again
   * since (S-105; the server's `SlowReads`): with `oaiStamps`, each pass
   * gives them a new datestamp, so a harvester asking with `from` meets them.
   */
  readonly recovered?: {
    pending(site: { readonly organizationId: string; readonly siteId: string }): boolean;
    take(site: { readonly organizationId: string; readonly siteId: string }): string[];
    putBack(
      site: { readonly organizationId: string; readonly siteId: string },
      ids: readonly string[],
    ): void;
    /** Where another process learned of them (S-1469): read before, written after. Never throw. */
    load?(site: PublicSite): Promise<void>;
    save?(site: PublicSite): Promise<void>;
  };
}

/** What a public site shows. */
export interface PublicSubjectsResult {
  readonly counts: readonly PublicTermCount[];
  readonly recordsCounted: number;
  /** When the counts were made (ISO, to the second). */
  readonly asOf: string;
}

/** What staff see of a public site's counts. */
export interface PublicSubjectsStatus {
  /** Since when the counts served have been the same (what the public sees), or null before the first. */
  readonly asOf: string | null;
  /** When they were last counted. */
  readonly lastCounted: string | null;
  readonly recordsCounted: number | null;
  /** Records public on the site that were left out, in all and by refusal code. */
  readonly recordsLeftOut: number | null;
  readonly leftOut: Readonly<Record<string, number>>;
  /** The last count that didn't finish, if it came after the counts served. */
  readonly lastProblem: { readonly code: string; readonly at: string } | null;
  readonly counting: boolean;
  /** Whether a public host shows the counts now (false: none yet, or too far out of date). */
  readonly shown: boolean;
  /** When OAI-PMH's datestamps were last brought up to date (null: never, or OAI-PMH off). */
  readonly oaiStampedAt: string | null;
  /** The last datestamp write that failed, if it came after the last that worked. */
  readonly oaiProblem: { readonly code: string; readonly at: string } | null;
}

interface Good extends PublicSubjectsResult {
  readonly at: number;
  /** The marker the counts were made at. */
  readonly marker: string;
  readonly leftOut: Readonly<Record<string, number>>;
  readonly recordsLeftOut: number;
  /** The IDs of the records counted: those public on the site (T-088c4a's sitemap), sorted. */
  readonly shown: readonly string[];
}

interface SiteState {
  readonly site: PublicSite;
  good?: Good | undefined;
  /** The last count attempted, good or not. */
  lastAttempt?: number | undefined;
  /** When a change the counts served don't reflect was first seen. */
  changedSince?: number | undefined;
  problem?: { code: string; at: number } | undefined;
  /** When the OAI-PMH datestamps were last written (S-041), and the last write that failed. */
  oaiStamped?: number | undefined;
  oaiProblem?: { code: string; at: number } | undefined;
  /** The marker the last refused count was tried at: not tried again at it until maxAgeMs. */
  refusedAt?: string | undefined;
  /**
   * The marker whose counts are good but whose search index, datestamps or
   * sitemap days couldn't be written (S-1585): counted once more after
   * `minGapMs`, instead of at the hourly recount.
   */
  rewrite?: string | undefined;
  /** The marker that second go was used for: one each, so a write that always fails costs no more. */
  rewritten?: string | undefined;
  counting: boolean;
  /** `store` mode: whether the stored counts were read in (S-447). */
  seeded?: boolean;
}

const second = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

export class PublicSubjects {
  private readonly states: ReadonlyMap<string, SiteState>;
  private readonly byOrigin: ReadonlyMap<string, SiteState>;
  private readonly log: (record: ApiLogRecord) => void;
  private readonly clock: () => number;
  private readonly checkEveryMs: number;
  private readonly minGapMs: number;
  private readonly maxAgeMs: number;
  private readonly staleMs: number;
  private readonly timeLimitMs: number;
  private readonly mode: "count" | "store" | "read";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private stopped = false;

  constructor(private readonly options: PublicSubjectsOptions) {
    const states = new Map<string, SiteState>();
    const byOrigin = new Map<string, SiteState>();
    for (const site of options.sites) {
      const state = states.get(site.siteId) ?? { site, counting: false };
      states.set(site.siteId, state);
      byOrigin.set(site.origin, state);
    }
    this.states = states;
    this.byOrigin = byOrigin;
    this.log = options.log ?? (() => undefined);
    this.clock = options.clock ?? Date.now;
    this.mode = options.mode ?? "count";
    this.checkEveryMs = whole(options.checkEveryMs ?? 60_000, 1000, 86_400_000, "checkEveryMs");
    this.minGapMs = whole(options.minGapMs ?? 300_000, 0, 86_400_000, "minGapMs");
    this.maxAgeMs = whole(options.maxAgeMs ?? 3_600_000, 1000, 604_800_000, "maxAgeMs");
    this.staleMs = whole(options.staleMs ?? 1_800_000, 1000, 86_400_000, "staleMs");
    this.timeLimitMs = whole(options.timeLimitMs ?? 120_000, 1, 300_000, "timeLimitMs");
    if (this.staleMs < this.minGapMs + this.checkEveryMs) {
      throw new RangeError("staleMs must be at least minGapMs + checkEveryMs");
    }
  }

  /** Starts the background checks (the first at once). */
  start(): void {
    if (this.stopped || this.timer !== undefined || this.mode === "read") return;
    const loop = (): void => {
      this.running = this.check()
        .catch(() => undefined)
        .finally(() => {
          this.running = undefined;
          if (!this.stopped) {
            this.timer = setTimeout(loop, this.checkEveryMs);
            this.timer.unref();
          }
        });
    };
    this.timer = setTimeout(loop, 0);
    this.timer.unref();
  }

  /**
   * Resolves once the pass running now (if any) has finished, without
   * stopping it (S-178): the shared-hosting cron run waits here before it
   * closes, so a count that takes longer than its stay still stores the
   * datestamps and search index the public pages read. If no pass has
   * started yet (a stay shorter than the first check's timer), one runs now.
   */
  async settled(): Promise<void> {
    if (!this.stopped && !this.passStarted) await this.check();
    await this.running;
    await Promise.all([...this.inFlight]);
  }

  /**
   * Stops the checks: a count in progress stops at its next record, and no
   * check starts again. Resolves once nothing runs on the pool.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
    await Promise.all([...this.inFlight]);
  }

  private readonly inFlight = new Set<Promise<void>>();
  /** Whether a pass has started since this was made (for `settled`). */
  private passStarted = false;

  /** Whether a pass is at work now (S-3810). */
  get working(): boolean {
    return this.inFlight.size > 0;
  }

  /** One pass: the marker once per organization, then each site that needs a count. */
  async check(): Promise<void> {
    if (this.stopped || this.mode === "read") return;
    // One pass at a time: a second call waits for the one running.
    const running = [...this.inFlight][0];
    if (running !== undefined) return running;
    this.passStarted = true;
    const pass = this.pass();
    this.inFlight.add(pass);
    try {
      await pass;
    } finally {
      this.inFlight.delete(pass);
    }
  }

  private async pass(): Promise<void> {
    const markers = new Map<string, string | Error>();
    // When each organization's marker was read (S-447: what the stored counts are vouched for as of).
    const readAt = new Map<string, number>();
    for (const state of this.states.values()) {
      if (this.stopped) return;
      const org = state.site.organizationId;
      if (!markers.has(org)) {
        readAt.set(org, this.clock());
        try {
          markers.set(org, await publicOutputMarker(this.options.db, org, MARKER_TIME_LIMIT_MS));
        } catch (error) {
          markers.set(org, error instanceof Error ? error : new Error("unknown"));
        }
      }
      const marker = markers.get(org);
      if (marker instanceof Error || marker === undefined) {
        this.failed(state, marker);
        continue;
      }
      await this.checkSite(state, marker, readAt.get(org) ?? this.clock());
    }
  }

  private failed(state: SiteState, error: Error | undefined): void {
    const now = this.clock();
    state.problem = { code: "unavailable", at: now };
    state.lastAttempt = now;
    // Whether anything changed is unknown now: treat it as changed, so the
    // counts aren't served stale forever.
    state.changedSince ??= now;
    this.log({
      event: "service_error",
      operation: "publicSubjects",
      name: error?.constructor.name.slice(0, 40) ?? "unknown",
    });
  }

  private async checkSite(state: SiteState, marker: string, readAt: number): Promise<void> {
    if (state.counting || this.stopped) return;
    if (this.mode === "store" && state.seeded !== true) await this.seed(state);
    await this.countSite(state, marker);
    if (this.mode === "store") await this.store(state, readAt);
  }

  /** `store` mode: starts a site from its stored counts (S-447), once. */
  private async seed(state: SiteState): Promise<void> {
    const { organizationId, siteId } = state.site;
    let stored: StoredPublicSubjects | undefined;
    try {
      stored = await readStoredPublicSubjects(this.options.db, organizationId, siteId);
    } catch (error) {
      this.logError("publicSubjectsStore", error);
      return;
    }
    state.seeded = true;
    if (stored === undefined || state.good !== undefined) return;
    const again = stored.marker.startsWith(REWRITE);
    const marker = again ? stored.marker.slice(REWRITE.length) : stored.marker;
    if (again) state.rewrite = marker;
    state.good = Object.freeze({
      counts: stored.counts,
      recordsCounted: stored.recordsCounted,
      asOf: stored.asOf,
      at: stored.countedAt,
      marker,
      leftOut: stored.leftOut,
      recordsLeftOut: stored.recordsLeftOut,
      // Not stored: only the in-process sitemap fallback reads it.
      shown: Object.freeze([]),
    });
    if (stored.changedSince !== null) state.changedSince = stored.changedSince;
  }

  /** `store` mode: keeps a site's last good counts, and how fresh they are, in the database. */
  private async store(state: SiteState, readAt: number): Promise<void> {
    const good = state.good;
    if (good === undefined || this.stopped) return;
    const { organizationId, siteId } = state.site;
    try {
      await storePublicSubjects(this.options.db, organizationId, siteId, {
        counts: good.counts,
        recordsCounted: good.recordsCounted,
        recordsLeftOut: good.recordsLeftOut,
        leftOut: good.leftOut,
        asOf: good.asOf,
        countedAt: good.at,
        // The next cron run is another process: it is told here (S-1585).
        marker: state.rewrite === good.marker ? `${REWRITE}${good.marker}` : good.marker,
        checkedAt: readAt,
        changedSince: state.changedSince ?? null,
      });
    } catch (error) {
      this.logError("publicSubjectsStore", error);
    }
  }

  private logError(operation: string, error: unknown): void {
    this.log({
      event: "service_error",
      operation,
      name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
    });
  }

  private async countSite(state: SiteState, marker: string): Promise<void> {
    const now = this.clock();
    const good = state.good;
    await this.options.recovered?.load?.(state.site);
    // S-105: a record waiting for its new datestamp is a change to store too.
    const restampWaiting =
      this.options.oaiStamps === true && (this.options.recovered?.pending(state.site) ?? false);
    if (good?.marker === marker && !restampWaiting) {
      state.changedSince = undefined;
    } else {
      state.changedSince ??= now;
    }
    const since = now - (state.lastAttempt ?? -Infinity);
    const due =
      good === undefined
        ? // No counts yet: try at once, then every minGap (a refusal at the
          // same marker: every maxAgeMs).
          state.lastAttempt === undefined ||
          since >= (state.refusedAt === marker ? this.maxAgeMs : this.minGapMs)
        : state.changedSince !== undefined
          ? // A change: count again, at most once every minGap, but a count
            // refused at this same marker only once it is maxAgeMs old.
            since >= (state.refusedAt === marker ? this.maxAgeMs : this.minGapMs)
          : // No change: only once the counts are old, or what a write lost is due again.
            since >= this.minGapMs &&
            (now - good.at >= this.maxAgeMs ||
              (state.rewrite === marker && now - good.at >= this.minGapMs));
    if (!due) return;
    state.counting = true;
    state.lastAttempt = now;
    const { organizationId, siteId, origin } = state.site;
    try {
      const result = await publicTermCountsForStaff(
        this.options.db,
        organizationId,
        siteId,
        { baseUrl: `${origin}/records/`, terms: SUBJECT_TERMS, timeLimitMs: this.timeLimitMs },
        { shouldStop: () => this.stopped },
      );
      const done = this.clock();
      if (!result.ok) {
        state.problem = { code: result.issues[0]?.code ?? "refused", at: done };
        if (result.issues[0]?.code !== "stopped") state.refusedAt = marker;
        return;
      }
      let moved = 0;
      let lost = false;
      if (this.options.oaiStamps === true) {
        // From the same snapshot the counts came from: a record whose
        // oai_dc changed gets a new datestamp, one no longer shown is marked.
        // A failed write is its own problem: the counts are still kept.
        // S-105: records the lists stepped past that read again get the time now.
        const restamp = this.options.recovered?.take(state.site) ?? [];
        try {
          moved += await writeOaiStamps(
            this.options.db,
            organizationId,
            siteId,
            result.value.fingerprints,
            restamp,
          );
          state.oaiStamped = done;
          await this.options.recovered?.save?.(state.site);
        } catch (error) {
          lost = true;
          this.options.recovered?.putBack(state.site, restamp);
          state.oaiProblem = { code: "unavailable", at: this.clock() };
          this.log({
            event: "service_error",
            operation: "oaiStamps",
            name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
          });
        }
        // S-440d (D-564): the day each sitemap address last changed, after
        // the datestamps (a record seen for the first time takes its
        // datestamp's day). A failed write leaves the last days.
        try {
          await writeSitemapDays(this.options.db, organizationId, siteId, result.value.pagePrints);
        } catch (error) {
          lost = true;
          this.log({
            event: "service_error",
            operation: "sitemapDays",
            name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
          });
        }
      }
      if (this.options.searchIndex === true) {
        // The same snapshot again; a failed write leaves the last set, which
        // the search page only ever uses as a list of IDs to read again
        // through the public reader.
        try {
          moved += await writePublicSearchDocuments(
            this.options.db,
            organizationId,
            siteId,
            result.value.searchDocuments,
          );
        } catch (error) {
          lost = true;
          this.log({
            event: "service_error",
            operation: "publicSearchIndex",
            name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
          });
        }
      }
      if (moved > 0) this.options.onListsChanged?.();
      const counts = result.value.counts;
      // The same public result keeps its asOf: a recount after staff work
      // that changed nothing public shows nothing (review of S-038).
      const same =
        good?.recordsCounted === counts.recordsCounted &&
        JSON.stringify(good.counts) === JSON.stringify(counts.counts);
      state.good = Object.freeze({
        counts: counts.counts,
        recordsCounted: counts.recordsCounted,
        asOf: same ? good.asOf : second(done),
        at: done,
        marker,
        leftOut: result.value.leftOut,
        recordsLeftOut: result.value.recordsLeftOut,
        shown: Object.freeze([...result.value.fingerprints.keys()].sort()),
      });
      state.rewrite =
        lost && state.rewrite !== marker && state.rewritten !== marker ? marker : undefined;
      if (lost) state.rewritten = marker;
      state.problem = undefined;
      state.refusedAt = undefined;
      state.changedSince = undefined;
    } catch (error) {
      this.failed(state, error instanceof Error ? error : undefined);
    } finally {
      state.counting = false;
    }
  }

  /**
   * What a public host's Subjects page shows; null when there are no counts
   * to show: none yet, or the ones made have been out of step with a change
   * for longer than `staleMs` (a withdrawn record's subject mustn't stay up
   * because recounts keep failing), or are a day old.
   */
  forOrigin(origin: string): PublicSubjectsResult | null | undefined {
    const state = this.byOrigin.get(origin);
    if (state === undefined) return undefined;
    const good = state.good;
    if (good === undefined) return null;
    const now = this.clock();
    if (state.changedSince !== undefined && now - state.changedSince > this.staleMs) return null;
    if (now - good.at > MAX_SERVED_MS) return null;
    return { counts: good.counts, recordsCounted: good.recordsCounted, asOf: good.asOf };
  }

  /** Whether the host is one of the public sites' (S-447). */
  has(origin: string): boolean {
    return this.byOrigin.has(origin);
  }

  /**
   * What a public host's Subjects page shows, as `forOrigin`; in `read` mode
   * the stored counts (S-447), under the same rules, counting a change made
   * since the pass last read the marker as made then. Null also when they
   * can't be read.
   */
  async servedFor(origin: string): Promise<PublicSubjectsResult | null | undefined> {
    if (this.mode !== "read") return this.forOrigin(origin);
    const state = this.byOrigin.get(origin);
    if (state === undefined) return undefined;
    const stored = await this.readStored(state);
    if (stored === undefined || !this.storedShown(stored)) return null;
    return { counts: stored.counts, recordsCounted: stored.recordsCounted, asOf: stored.asOf };
  }

  /**
   * What staff see of a site's counts, as `statusFor`; in `read` mode from
   * the stored counts (S-447).
   */
  async statusNow(
    organizationId: string,
    siteId: string,
  ): Promise<PublicSubjectsStatus | undefined> {
    if (this.mode !== "read") return this.statusFor(organizationId, siteId);
    const state = this.states.get(siteId);
    if (state?.site.organizationId !== organizationId) return undefined;
    const stored = await this.readStored(state);
    return {
      asOf: stored?.asOf ?? null,
      lastCounted: stored === undefined ? null : second(stored.countedAt),
      recordsCounted: stored?.recordsCounted ?? null,
      recordsLeftOut: stored?.recordsLeftOut ?? null,
      leftOut: stored?.leftOut ?? {},
      lastProblem: null,
      counting: false,
      shown: stored !== undefined && this.storedShown(stored),
      oaiStampedAt: null,
      oaiProblem: null,
    };
  }

  private async readStored(state: SiteState): Promise<StoredPublicSubjects | undefined> {
    try {
      return await readStoredPublicSubjects(
        this.options.db,
        state.site.organizationId,
        state.site.siteId,
      );
    } catch (error) {
      this.logError("publicSubjectsStore", error);
      return undefined;
    }
  }

  /** `forOrigin`'s rules for stored counts. */
  private storedShown(stored: StoredPublicSubjects): boolean {
    const now = this.clock();
    if (now - stored.countedAt > MAX_SERVED_MS) return false;
    return now - (stored.changedSince ?? stored.checkedAt) <= this.staleMs;
  }

  /**
   * The records public on a site as of its last good count (T-088c4a,
   * D-169), for its sitemap, under exactly the rules `forOrigin` follows
   * (null when out of step with a change for longer than `staleMs`, or a
   * day old, or none yet), so a withdrawn record leaves the sitemap no later
   * than its subjects leave the Subjects page. Undefined for a host that
   * isn't a public site's.
   */
  shownFor(origin: string): readonly string[] | null | undefined {
    const counts = this.forOrigin(origin);
    if (counts === undefined || counts === null) return counts;
    return this.byOrigin.get(origin)?.good?.shown ?? null;
  }

  /** What staff see of a site's counts; undefined unless it is one of the organization's public sites. */
  statusFor(organizationId: string, siteId: string): PublicSubjectsStatus | undefined {
    const state = this.states.get(siteId);
    if (state?.site.organizationId !== organizationId) return undefined;
    const good = state.good;
    const problem =
      state.problem !== undefined && (good === undefined || state.problem.at >= good.at)
        ? { code: state.problem.code, at: second(state.problem.at) }
        : null;
    return {
      asOf: good?.asOf ?? null,
      lastCounted: good === undefined ? null : second(good.at),
      recordsCounted: good?.recordsCounted ?? null,
      recordsLeftOut: good?.recordsLeftOut ?? null,
      leftOut: good?.leftOut ?? {},
      lastProblem: problem,
      counting: state.counting,
      shown: this.forOrigin(state.site.origin) !== null,
      // OAI-PMH's datestamps come from these counts (S-041): a site that
      // can't be counted (too many records, too slow) keeps old ones.
      oaiStampedAt:
        this.options.oaiStamps === true && state.oaiStamped !== undefined
          ? second(state.oaiStamped)
          : null,
      oaiProblem:
        state.oaiProblem !== undefined &&
        (state.oaiStamped === undefined || state.oaiProblem.at >= state.oaiStamped)
          ? { code: state.oaiProblem.code, at: second(state.oaiProblem.at) }
          : null,
    };
  }
}

/** The marker's own time limit (it is cheap; past this something holds it up). */
const MARKER_TIME_LIMIT_MS = 30_000;

/** Before a stored marker whose lists couldn't all be written (S-1585). */
const REWRITE = "again:";

/** Counts older than this are never shown, whatever happened since (a day). */
const MAX_SERVED_MS = 86_400_000;

function whole(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a whole number from ${String(min)} to ${String(max)}`);
  }
  return value;
}

/** `GET /subjects` on a public host: the cached counts, less what isn't public any more (S-1310). */
export function publicSubjectsRoutes(options: {
  readonly subjects: PublicSubjects;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /**
   * What the site's search index says of its subjects now (S-1310), read at
   * each request; undefined when it can't be read now, and then no counts
   * are shown. Left out only where the site keeps no search index.
   */
  readonly now?: (origin: string) => Promise<SubjectsNow | undefined>;
  /** The Subjects page for a visitor's browser (T-205e); anything else gets the counts as JSON. */
  readonly page?: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly query: OculusRequest["query"];
    },
    subjects: readonly { readonly label: string; readonly records: number }[] | null,
  ) => Promise<PageReply | undefined>;
}): OculusRoute[] {
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );
  return [
    {
      method: "GET",
      path: "/subjects",
      handler: async (request, reply) => {
        const origin = originOf(request);
        if (origin === undefined || !options.subjects.has(origin)) {
          throw new Refusal(404, "not_found");
        }
        if (!limiter.take(clientKey(request.ip), "public")) {
          throw new Refusal(429, "rate_limited");
        }
        let result = await options.subjects.servedFor(origin);
        if (result !== null && result !== undefined && options.now !== undefined) {
          const now = await options.now(origin);
          if (now === undefined) result = null;
          else {
            const { countsNow } = await import("@oculus/db/browse-filters");
            result = { ...countsNow(result, now), asOf: result.asOf };
          }
        }
        if (result === undefined) throw new Refusal(404, "not_found");
        if (options.page !== undefined && wantsPage(request.headers.accept)) {
          const drawn = await options.page(
            { protocol: request.protocol, host: request.host, query: request.query },
            result?.counts ?? null,
          );
          if (drawn === undefined) throw new Refusal(404, "not_found");
          return drawn;
        }
        if (result === null) {
          reply.status(503).header("retry-after", "30");
          return { error: "not_ready" };
        }
        return {
          subjects: result.counts.map((c) => ({
            label: c.label,
            ...(c.uri === undefined ? {} : { uri: c.uri }),
            records: c.records,
          })),
          recordsCounted: result.recordsCounted,
          asOf: result.asOf,
        };
      },
    },
  ];
}
