/**
 * Running a sync with another install (T-162c3, D-488; D-346, D-359): the
 * background job takes one due link at a time (`claimDueSyncLink`), lists
 * the link's set on both installs, plans with core's `planSync`, and applies
 * one batch of copies each way: pulled copies through this install's
 * checked save as the local key's maker (`applySyncCopyHere`, the same path
 * the sync PUT route takes), pushed copies through the other install's PUT
 * route with its key. Never in a web request: the cron run in one-request
 * mode, a timer on a server that stays up. Loaded only then.
 *
 * Every rule of D-359 for appliers: a copy is applied at the version it was
 * planned from (a record changed meanwhile is left for the next run);
 * `create` only creates; the agreed hash is written only when the
 * receiver's own hash of what it now holds equals the plan's (else the
 * record is held as a conflict); a `left` record keeps its agreed entry; a
 * deletion that arrives is a withdrawal, never a purge; a copy that failed
 * three runs in a row is passed in `exclude` so the rest move on.
 *
 * A digital asset's files travel in its content by SHA-256 (T-162c4a,
 * D-490): a pulled copy's missing files are fetched from the other install
 * and attached here by the ordinary attach (virus-scanned as any upload); a
 * pushed copy's are sent to it, one request each. A copy whose files didn't
 * all arrive is left part-way (`sync_partial_copies`): not a conflict, but
 * finished by the next run while the receiver still holds just what it
 * left, a failure counted meanwhile. A run that stops half-way (the line
 * drops, the server stops) still keeps what it did: what landed, what was
 * left part-way, and which copy it stopped at (S-1830).
 *
 * A copy the receiving organization reviews before the public sees it is
 * proposed there and waits (S-497, D-750, `sync_reviews`): not a failure, and
 * agreed only once it is approved and both sides hold the same. Rejected, the
 * two versions are shown as a conflict for a person; neither overwrites.
 *
 * Nothing runs unless the link is on, its host is in `OCULUS_SYNC_HOSTS`,
 * the secret key opens its sealed key, and this install's key it acts as
 * is live (the service then checks its maker still may). The report keeps
 * counts and one reason word only: never content, addresses or keys.
 */
import type { RecordId } from "@oculus/core";
import {
  DEFAULT_SYNC_BATCH,
  DELETED_HASH,
  planSync,
  readSyncFiles,
  type SyncCopy,
} from "@oculus/core/sync-plan";
import type { Database, SecretKeyring } from "@oculus/db";
import {
  claimDueSyncLink,
  clearSyncFailures,
  dropSyncResolutions,
  finishSyncRun,
  noteSyncFailure,
  openSecret,
  readSyncAgreed,
  readSyncFailures,
  readSyncPartials,
  readSyncResolutions,
  readSyncReviews,
  replaceSyncConflicts,
  syncLinkKeyContext,
  writeSyncAgreed,
  writeSyncPartials,
  writeSyncReviews,
  type ClaimedSyncLink,
  type SyncPartialCopy,
  type SyncReview,
} from "@oculus/db/on-demand";
import type { FileStore, RecordService, SyncFileEntry } from "@oculus/service";
import { clearCardCopiesFromEnv } from "./static-cache.js";
import { applySyncCopyHere } from "./sync-apply.js";
import {
  SyncTransportError,
  httpsSyncFileTransport,
  httpsSyncTransport,
  syncHostAllowed,
  syncHostsAllowed,
  type SyncFileTransport,
  type SyncTransport,
} from "./sync-transport.js";

/** A copy that failed this many runs in a row is left out until a person looks (D-359). */
export const SYNC_FAILURES_BEFORE_EXCLUDED = 3;
/** How many copies held for review one run asks about again (S-497). */
export const SYNC_REVIEWS_ASKED = 20;
/** The most pages of a set's list read from either side (500 each: D-359's 100,000). */
const MAX_PAGES = 200;
/** Content asked for at once (the sync contents route's limit, S-365). */
const CONTENT_BATCH = 100;

export interface SyncRunDeps {
  readonly db: Database;
  readonly service: RecordService;
  readonly keyring: SecretKeyring | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly transport?: SyncTransport;
  /** The files folder here (T-162c4a); without one, files neither go nor come. */
  readonly files?: FileStore;
  readonly fileTransport?: SyncFileTransport;
  readonly signal?: AbortSignal;
  /** How many copies held for review a run asks about again (for tests). */
  readonly reviewsAsked?: number;
}

export interface SyncRunReport {
  readonly pulled: number;
  readonly pushed: number;
  readonly settled: number;
  readonly conflicts: number;
  readonly left: number;
  readonly skipped: number;
  readonly failed: number;
  /** Conflicts a person settled that this run's plan acted on (T-162d). */
  readonly chosen?: number;
  /** Copies waiting for a reviewer on either side (S-497). */
  readonly reviewing?: number;
  /** Why the run stopped, when it did (a word). */
  readonly stopped?: string;
}

/** Why a whole run stopped. */
class Stop extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

interface Entry {
  readonly id: RecordId;
  readonly version: number;
  readonly hash: string;
  readonly deleted: boolean;
}

interface Listed {
  format: string;
  readonly records: Entry[];
  readonly unreadable: Set<string>;
}

function plain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A word from the other install's refusal (`error`), or the status. */
function replyCode(status: number, json: unknown): string {
  const word = plain(json) ? json.error : undefined;
  return typeof word === "string" && /^[a-z0-9_]{1,60}$/.test(word)
    ? word
    : `http_${String(status)}`;
}

/**
 * Runs the link that has waited longest past its time, if any. Returns its
 * report, or undefined when no link was due.
 */
export async function runDueSync(
  deps: SyncRunDeps,
): Promise<{ readonly linkId: string; readonly report: SyncRunReport } | undefined> {
  const link = await claimDueSyncLink(deps.db);
  if (link === undefined) return undefined;
  let report: SyncRunReport;
  let outcome: "done" | "more" | "failed";
  try {
    const done = await runSyncLink(deps, link);
    report = done.report;
    outcome = report.stopped !== undefined ? "failed" : done.more ? "more" : "done";
  } catch (error) {
    const code =
      error instanceof Stop || error instanceof SyncTransportError ? error.code : "failed";
    report = {
      pulled: 0,
      pushed: 0,
      settled: 0,
      conflicts: 0,
      left: 0,
      skipped: 0,
      failed: 0,
      stopped: code,
    };
    outcome = "failed";
  }
  await finishSyncRun(deps.db, link.organizationId, link.id, outcome, { ...report });
  return { linkId: link.id, report };
}

/**
 * One run of one link: one planned batch each way. Stopped before any copy it
 * throws; stopped among the copies, it answers what was done, with `stopped`.
 */
export async function runSyncLink(
  deps: SyncRunDeps,
  link: ClaimedSyncLink,
): Promise<{ readonly report: SyncRunReport; readonly more: boolean }> {
  const { db, service } = deps;
  const signal = deps.signal ?? new AbortController().signal;
  const transport = deps.transport ?? httpsSyncTransport;
  const fileTransport = deps.fileTransport ?? httpsSyncFileTransport;
  if (link.localKey === undefined) throw new Stop("local_key_revoked");
  const base = new URL(`${link.baseUrl}/`);
  if (!syncHostAllowed(base, syncHostsAllowed(deps.env))) throw new Stop("host_not_allowed");
  if (deps.keyring === undefined) throw new Stop("no_secret_key");
  const opened = openSecret(
    deps.keyring,
    link.remoteKeyBox,
    syncLinkKeyContext(link.organizationId, link.id),
  );
  if (opened === undefined) throw new Stop("key_unreadable");
  const remoteKey = opened.toString("utf8");
  const org = link.organizationId;
  const context = { organizationId: org, actor: `user:${link.localKey.createdBy}` };
  const setId = link.localKey.setId;

  const remote = async (
    method: "GET" | "PUT",
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: unknown }> => {
    if (signal.aborted) throw new Stop("stopped");
    const url = new URL(path, base);
    // Never anywhere but the link's own host (a path can't change it, but check).
    if (url.host !== base.host || url.protocol !== "https:") throw new Stop("host_not_allowed");
    return transport(method, url, { "x-oculus-sync-key": remoteKey }, body, signal);
  };
  /** The address of one file on the other install (T-162c4a), on the link's host only. */
  const fileUrl = (id: string, sha256: string): URL => {
    if (signal.aborted) throw new Stop("stopped");
    const url = new URL(`api/sync/records/${id}/files/${sha256}`, base);
    if (url.host !== base.host || url.protocol !== "https:") throw new Stop("host_not_allowed");
    return url;
  };

  // 1. Both lists.
  const local: Listed = { format: "", records: [], unreadable: new Set() };
  let after: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new Stop("too_many_records");
    const got = await service.syncSetRecords(context, setId, after === undefined ? {} : { after });
    if (!got.ok) {
      throw new Stop(
        got.issues.some((i) => i.code === "not_permitted")
          ? "local_key_not_permitted"
          : "local_list",
      );
    }
    local.format = got.value.format;
    local.records.push(...got.value.records);
    for (const id of got.value.unreadable) local.unreadable.add(id);
    if (got.value.next === null) break;
    after = got.value.next;
  }
  const other: Listed = { format: "", records: [], unreadable: new Set() };
  after = undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new Stop("too_many_records");
    const query = after === undefined ? "" : `?after=${encodeURIComponent(after)}`;
    const got = await remote("GET", `api/sync/records${query}`);
    if (got.status === 401) throw new Stop("remote_key_refused");
    if (got.status !== 200 || !plain(got.json) || !Array.isArray(got.json.records)) {
      throw new Stop("remote_list");
    }
    const json = got.json;
    other.format = typeof json.format === "string" ? json.format : "";
    // planSync checks every entry's shape; anything else is dropped there.
    other.records.push(...(json.records as Entry[]));
    if (Array.isArray(json.unreadable)) {
      for (const id of json.unreadable) if (typeof id === "string") other.unreadable.add(id);
    }
    if (json.next === null || json.next === undefined) break;
    if (typeof json.next !== "string") throw new Stop("remote_list");
    after = json.next;
  }
  if (local.format === "" || local.format !== other.format) throw new Stop("format_differs");

  // 2. The plan.
  const agreed = new Map((await readSyncAgreed(db, org, link.id)).map((a) => [a.id, a.hash]));
  const failures = await readSyncFailures(db, org, link.id);
  // Copies left part-way while their files arrived (T-162c4a, D-490): taken
  // as agreed on what the receiver was left holding, only while it still
  // holds exactly that, so the copy is finished, not seen as a change on
  // both sides. A receiver changed since: forgotten, and the plan sees it.
  const partialsDone: string[] = [];
  const partialsNoted: SyncPartialCopy[] = [];
  const localById = new Map(local.records.map((r) => [r.id as string, r]));
  const otherById = new Map(other.records.map((r) => [r.id as string, r]));
  for (const p of await readSyncPartials(db, org, link.id)) {
    const receiver = (p.side === "here" ? localById : otherById).get(p.id);
    if (receiver !== undefined && !receiver.deleted && receiver.hash === p.hash) {
      agreed.set(p.id, p.hash);
    } else {
      partialsDone.push(p.id);
    }
  }
  // Conflicts a person settled (T-162d, D-492): while both sides still hold
  // exactly what the person chose between, the losing side's state is taken
  // as agreed, so the plan copies the kept version over it by the ordinary
  // path. Anything else held now: the choice no longer applies, dropped.
  const stateOf = (e: Entry | undefined) =>
    e === undefined ? undefined : e.deleted ? DELETED_HASH : e.hash;
  // Copies held for review on the side that receives them (S-497, D-750):
  // while both sides still hold what they held when one was asked about,
  // it is only asked about again now and then (the longest unasked first),
  // so a long queue there never fills every run. Anything else held now:
  // approved, or changed since, and the plan decides.
  const reviews = new Map<string, SyncReview>();
  const reviewsGone: string[] = [];
  for (const r of await readSyncReviews(db, org, link.id)) {
    if (
      stateOf(localById.get(r.id)) === r.localHash &&
      stateOf(otherById.get(r.id)) === r.remoteHash
    ) {
      reviews.set(r.id, r);
    } else {
      reviewsGone.push(r.id);
    }
  }
  const staleChoices: string[] = [];
  let chosen = 0;
  for (const r of await readSyncResolutions(db, org, link.id)) {
    if (
      stateOf(localById.get(r.id)) === r.localHash &&
      stateOf(otherById.get(r.id)) === r.remoteHash
    ) {
      agreed.set(r.id, r.keep === "here" ? r.remoteHash : r.localHash);
      chosen++;
      // A person settled a rejected copy by keeping the version of the side
      // that rejected it: that one goes the other way now.
      const review = reviews.get(r.id);
      if (review?.state === "rejected" && review.side === r.keep) {
        reviews.delete(r.id);
        reviewsGone.push(r.id);
      }
    } else {
      staleChoices.push(r.id);
    }
  }
  await dropSyncResolutions(db, org, link.id, staleChoices);
  const exclude = new Set<string>([...local.unreadable, ...other.unreadable]);
  for (const [id, n] of failures) if (n >= SYNC_FAILURES_BEFORE_EXCLUDED) exclude.add(id);
  for (const id of [...reviews.keys()].slice(deps.reviewsAsked ?? SYNC_REVIEWS_ASKED))
    exclude.add(id);
  const planned = planSync({
    local: local.records,
    remote: other.records,
    agreed: [...agreed].map(([id, hash]) => ({ id, hash })),
    direction: link.direction,
    batch: DEFAULT_SYNC_BATCH,
    exclude: [...exclude].filter((id) => /^[0-9a-f-]{36}$/.test(id)),
  });
  if (!planned.ok) throw new Stop("plan_refused");
  const plan = planned.value;
  await writeSyncAgreed(db, org, link.id, plan.settled);
  for (const s of plan.settled) partialsDone.push(s.id);

  const conflicts = plan.conflicts.map((c) => ({
    id: c.id,
    localVersion: c.local.version,
    localHash: c.local.deleted ? "deleted" : c.local.hash,
    remoteVersion: c.remote.version,
    remoteHash: c.remote.deleted ? "deleted" : c.remote.hash,
    agreedHash: c.agreed ?? null,
  }));
  const agreedNow: { id: string; hash: string }[] = [];
  const succeeded: string[] = [];
  let failed = 0;
  const fail = async (id: string, code: string) => {
    failed++;
    reviewsGone.push(id);
    await noteSyncFailure(db, org, link.id, id, code);
  };
  const reviewsNoted: Omit<SyncReview, "firstAt">[] = [];
  /** A copy its receiver holds for review (S-497): neither landed nor failing. */
  const heldThere = async (copy: SyncCopy, state: SyncReview["state"], here: boolean) => {
    const localHash = stateOf(localById.get(copy.id));
    const remoteHash = stateOf(otherById.get(copy.id));
    if (localHash === undefined || remoteHash === undefined) return;
    succeeded.push(copy.id);
    const side = here ? "here" : "there";
    reviewsNoted.push({ id: copy.id, side, state, localHash, remoteHash });
    // Rejected: a choice that led to it is spent; the two versions are shown
    // as a conflict again (below).
    if (state === "rejected") await dropSyncResolutions(db, org, link.id, [copy.id]);
  };
  /**
   * A copy whose files didn't all arrive (T-162c4a): left part-way, a
   * failure counted, finished next run. True when that is what happened.
   */
  const partWay = async (
    copy: SyncCopy,
    hash: string,
    missing: readonly unknown[],
    here: boolean,
    paused = false,
  ): Promise<boolean> => {
    if (hash === copy.hash || missing.length === 0 || !/^[0-9a-f]{64}$/.test(hash)) return false;
    partialsNoted.push({ id: copy.id, side: here ? "here" : "there", hash });
    if (paused) reviewsGone.push(copy.id);
    else await fail(copy.id, "files_missing");
    return true;
  };
  /** After a copy: agree only on what the receiver now holds (D-359). */
  const landed = (copy: SyncCopy, hash: string, version: number, here: boolean) => {
    succeeded.push(copy.id);
    reviewsGone.push(copy.id);
    partialsDone.push(copy.id);
    if (hash === copy.hash) {
      agreedNow.push({ id: copy.id, hash });
      return;
    }
    conflicts.push({
      id: copy.id,
      localVersion: here ? version : copy.fromVersion,
      localHash: here ? hash : copy.hash,
      remoteVersion: here ? copy.fromVersion : version,
      remoteHash: here ? copy.hash : hash,
      agreedHash: null,
    });
  };

  /**
   * The contents of these records there. A reply too large to read is asked
   * for in halves, and a single record's counted against it, so a few heavy
   * records never stop the rest (S-1830).
   */
  const contentsThere = async (ids: readonly string[]): Promise<unknown[]> => {
    let got: { status: number; json: unknown };
    try {
      got = await remote("GET", `api/sync/contents?ids=${ids.join(",")}`);
    } catch (error) {
      if (!(error instanceof SyncTransportError) || error.code !== "reply_too_large") throw error;
      const [only] = ids;
      if (ids.length === 1 && only !== undefined) {
        await fail(only, error.code);
        return [];
      }
      const half = Math.ceil(ids.length / 2);
      return [
        ...(await contentsThere(ids.slice(0, half))),
        ...(await contentsThere(ids.slice(half))),
      ];
    }
    if (got.status === 401) throw new Stop("remote_key_refused");
    if (got.status !== 200 || !plain(got.json) || !Array.isArray(got.json.records)) {
      throw new Stop("remote_contents");
    }
    return got.json.records as unknown[];
  };

  // 3. Pulled: remote → here.
  let pulled = 0;
  const here = { touched: false };
  const pullAll = async (): Promise<void> => {
    for (let i = 0; i < plan.pull.length; i += CONTENT_BATCH) {
      const batch = plan.pull.slice(i, i + CONTENT_BATCH);
      const wanted = batch.filter((c) => c.action === "copy").map((c) => c.id);
      const contents = new Map<
        string,
        { version: number; hash: string; content: unknown; terms?: unknown }
      >();
      if (wanted.length > 0) {
        for (const r of await contentsThere(wanted)) {
          if (plain(r) && typeof r.id === "string" && typeof r.version === "number") {
            contents.set(r.id, {
              version: r.version,
              hash: typeof r.hash === "string" ? r.hash : "",
              content: r.content,
              // The stored terms it uses there, by ID (T-162c4b): checked when applied.
              ...(r.terms === undefined ? {} : { terms: r.terms }),
            });
          }
        }
      }
      for (const copy of batch) {
        let input: Record<string, unknown>;
        if (copy.action === "delete") {
          if (copy.overVersion === undefined) continue;
          input = { version: copy.overVersion, content: null };
        } else {
          const r = contents.get(copy.id);
          // Changed there since it was listed: planned again next run.
          if (r?.version !== copy.fromVersion || r.hash !== copy.hash) continue;
          input = copy.create
            ? { create: true, content: r.content }
            : { version: copy.overVersion, content: r.content };
          if (r.terms !== undefined) input.terms = r.terms;
        }
        here.touched = true;
        const applied = await applySyncCopyHere(
          service,
          context,
          setId,
          link.name,
          copy.id,
          input,
          {
            store: deps.files,
            signal,
            // A file this side lacks, from the other install (T-162c4a).
            source: async (file) => {
              const got = await fileTransport.get(
                fileUrl(copy.id, file.sha256),
                { "x-oculus-sync-key": remoteKey },
                signal,
              );
              return got.status === 200 ? got.chunks : undefined;
            },
          },
        );
        if (!applied.ok) {
          const code = applied.issues[0]?.code ?? "refused";
          if (code === "not_permitted") throw new Stop("local_key_not_permitted");
          // Changed here meanwhile: planned again next run, not a failure.
          if (code !== "version_conflict") await fail(copy.id, code);
          continue;
        }
        if (applied.value.applied === "review") {
          await heldThere(copy, applied.value.review ?? "waiting", true);
          continue;
        }
        pulled++;
        if (await partWay(copy, applied.value.hash, applied.value.missingFiles, true)) continue;
        landed(copy, applied.value.hash, applied.value.version, true);
      }
    }
  };

  /** Sends one file's bytes to the other install; its record's hash and version there after. */
  const sendFile = async (
    id: string,
    file: SyncFileEntry,
  ): Promise<{ hash: string; version: number } | "rate_limited" | undefined> => {
    const place = await service.syncFilePlace(context, setId, id, file.sha256);
    if (!place.ok || place.value.fileId === null) return undefined;
    const read = await service.fileContent(context, place.value.id, place.value.fileId, "download");
    if (!read.ok || read.value.file.size !== file.size) return undefined;
    const open = read.value.open;
    const got = await fileTransport.put(
      fileUrl(id, file.sha256),
      { "x-oculus-sync-key": remoteKey, "x-oculus-file-name": encodeURIComponent(file.name) },
      () => open(),
      file.size,
      signal,
    );
    if (got.status === 401) throw new Stop("remote_key_refused");
    if (got.status === 429) return "rate_limited";
    if (got.status !== 200 || !plain(got.json)) return undefined;
    const { hash, version } = got.json;
    return typeof hash === "string" && typeof version === "number" ? { hash, version } : undefined;
  };

  // 4. Pushed: here → remote.
  let pushed = 0;
  /** The other install asked for a pause (S-1830): the rest goes next run, no failure. */
  let paused = false;
  const pushAll = async (): Promise<void> => {
    for (let i = 0; i < plan.push.length && !paused; i += CONTENT_BATCH) {
      const batch = plan.push.slice(i, i + CONTENT_BATCH);
      const wanted = batch.filter((c) => c.action === "copy").map((c) => c.id);
      const contents = new Map<
        string,
        { version: number; hash: string; content: unknown; terms?: readonly unknown[] }
      >();
      if (wanted.length > 0) {
        const got = await service.syncRecordContents(context, setId, wanted);
        if (!got.ok) {
          throw new Stop(
            got.issues.some((x) => x.code === "not_permitted")
              ? "local_key_not_permitted"
              : "local_contents",
          );
        }
        for (const r of got.value.records) contents.set(r.id, r);
      }
      for (const copy of batch) {
        let input: Record<string, unknown>;
        if (copy.action === "delete") {
          if (copy.overVersion === undefined) continue;
          input = { version: copy.overVersion, content: null };
        } else {
          const r = contents.get(copy.id);
          if (r?.version !== copy.fromVersion || r.hash !== copy.hash) continue;
          input = copy.create
            ? { create: true, content: r.content }
            : { version: copy.overVersion, content: r.content };
          // The stored terms it uses here, by ID (T-162c4b, D-491).
          if (r.terms !== undefined && r.terms.length > 0) input.terms = r.terms;
        }
        let got: { status: number; json: unknown };
        try {
          got = await remote("PUT", `api/sync/records/${copy.id}`, { copy: input });
        } catch (error) {
          if (!(error instanceof SyncTransportError)) throw error;
          // This server is stopping: no fault of the copy's.
          if (signal.aborted) throw new Stop("stopped");
          // Counted against this copy, so one that can never be sent is left
          // out after three runs and the rest move on (D-359, S-1830).
          await fail(copy.id, error.code);
          if (error.code === "too_large_to_send") continue;
          throw error;
        }
        if (got.status === 401) throw new Stop("remote_key_refused");
        if (got.status === 429) {
          paused = true;
          return;
        }
        if (got.status !== 200 || !plain(got.json)) {
          const code = replyCode(got.status, got.json);
          const review =
            code === "review_required" && plain(got.json) ? got.json.review : undefined;
          if (review === "waiting" || review === "rejected" || review === "busy") {
            await heldThere(copy, review, false);
            continue;
          }
          if (code !== "version_conflict") await fail(copy.id, code);
          continue;
        }
        const replied = { hash: got.json.hash, version: got.json.version };
        if (typeof replied.hash !== "string" || typeof replied.version !== "number") {
          await fail(copy.id, "remote_reply");
          continue;
        }
        let hash: string = replied.hash;
        let version: number = replied.version;
        // The files the other install lacks (T-162c4a): only ones this copy
        // lists, each sent from the store here.
        const sentContent = contents.get(copy.id)?.content;
        const ours = readSyncFiles(plain(sentContent) ? sentContent.files : undefined) ?? [];
        const asked = readSyncFiles(got.json.missingFiles) ?? [];
        const missing: SyncFileEntry[] = ours.filter((f) =>
          asked.some((a) => a.sha256 === f.sha256),
        );
        let stopped: { readonly why: unknown } | undefined;
        for (const file of [...missing]) {
          let sent: Awaited<ReturnType<typeof sendFile>>;
          try {
            sent = await sendFile(copy.id, file);
          } catch (error) {
            // Not sent this time: left part-way, as one the other side refused.
            if (error instanceof SyncTransportError) continue;
            stopped = { why: error };
            break;
          }
          if (sent === "rate_limited") {
            paused = true;
            break;
          }
          if (sent === undefined) continue;
          missing.splice(missing.indexOf(file), 1);
          ({ hash, version } = sent);
        }
        pushed++;
        if (!(await partWay(copy, hash, missing, false, paused)))
          landed(copy, hash, version, false);
        if (stopped !== undefined) throw stopped.why;
        if (paused) return;
      }
    }
  };

  // What was done is kept whatever stops the copies (S-1830): without it, a
  // copy left part-way would come back as a change on both sides.
  let stopped: string | undefined;
  try {
    await pullAll();
    await pushAll();
  } catch (error) {
    stopped = error instanceof Stop || error instanceof SyncTransportError ? error.code : "failed";
  } finally {
    // No request made these changes, so the saved public pages go here
    // (S-1004); a run that changed nothing here leaves them (S-1830).
    if (here.touched) clearCardCopiesFromEnv(deps.env);
  }

  // What is held for review once this run is done; a copy rejected there
  // is a difference a person settles, listed with the conflicts.
  for (const id of reviewsGone) reviews.delete(id);
  for (const n of reviewsNoted) {
    reviews.set(n.id, { ...n, firstAt: reviews.get(n.id)?.firstAt ?? "" });
  }
  const listed = new Set(conflicts.map((c) => c.id as string));
  for (const [id, r] of reviews) {
    const [l, o] = [localById.get(id), otherById.get(id)];
    if (r.state !== "rejected" || listed.has(id) || l === undefined || o === undefined) continue;
    conflicts.push({
      id: l.id,
      localVersion: l.version,
      localHash: r.localHash,
      remoteVersion: o.version,
      remoteHash: r.remoteHash,
      agreedHash: null,
    });
  }
  const reviewing = [...reviews.values()].filter((r) => r.state !== "rejected").length;
  await writeSyncReviews(db, org, link.id, reviewsNoted, reviewsGone);
  await writeSyncAgreed(db, org, link.id, agreedNow);
  await clearSyncFailures(db, org, link.id, succeeded);
  await writeSyncPartials(db, org, link.id, partialsNoted, partialsDone);
  await replaceSyncConflicts(db, org, link.id, conflicts);
  return {
    report: {
      pulled,
      pushed,
      settled: plan.settled.length,
      conflicts: conflicts.length,
      left: plan.left.length,
      skipped: plan.skipped.length,
      failed,
      ...(chosen > 0 ? { chosen } : {}),
      ...(reviewing > 0 ? { reviewing } : {}),
      ...(stopped === undefined ? {} : { stopped }),
    },
    more: plan.more || paused,
  };
}
