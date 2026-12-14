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
 * Nothing runs unless the link is on, its host is in `OCULUS_SYNC_HOSTS`,
 * the secret key opens its sealed key, and this install's key it acts as
 * is live (the service then checks its maker still may). The report keeps
 * counts and one reason word only: never content, addresses or keys.
 */
import type { RecordId } from "@oculus/core";
import { DEFAULT_SYNC_BATCH, planSync, type SyncCopy } from "@oculus/core/sync-plan";
import type { Database, SecretKeyring } from "@oculus/db";
import {
  claimDueSyncLink,
  clearSyncFailures,
  finishSyncRun,
  noteSyncFailure,
  openSecret,
  readSyncAgreed,
  readSyncFailures,
  replaceSyncConflicts,
  writeSyncAgreed,
  type ClaimedSyncLink,
} from "@oculus/db/on-demand";
import type { RecordService } from "@oculus/service";
import { applySyncCopyHere } from "./sync-apply.js";
import {
  SyncTransportError,
  httpsSyncTransport,
  syncHostAllowed,
  syncHostsAllowed,
  type SyncTransport,
} from "./sync-transport.js";

/** A copy that failed this many runs in a row is left out until a person looks (D-359). */
export const SYNC_FAILURES_BEFORE_EXCLUDED = 3;
/** The most pages of a set's list read from either side (500 each: D-359's 100,000). */
const MAX_PAGES = 200;
/** Content asked for at once (the sync contents route's limit, S-365). */
const CONTENT_BATCH = 100;
/** The service's own seal context for a link (kept in step with sync-links.ts). */
const sealContext = (org: string, id: string) => `oculus sync link ${org} ${id}`;

export interface SyncRunDeps {
  readonly db: Database;
  readonly service: RecordService;
  readonly keyring: SecretKeyring | undefined;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly transport?: SyncTransport;
  readonly signal?: AbortSignal;
}

export interface SyncRunReport {
  readonly pulled: number;
  readonly pushed: number;
  readonly settled: number;
  readonly conflicts: number;
  readonly left: number;
  readonly skipped: number;
  readonly failed: number;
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
    outcome = done.more ? "more" : "done";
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

/** One run of one link: one planned batch each way. */
export async function runSyncLink(
  deps: SyncRunDeps,
  link: ClaimedSyncLink,
): Promise<{ readonly report: SyncRunReport; readonly more: boolean }> {
  const { db, service } = deps;
  const signal = deps.signal ?? new AbortController().signal;
  const transport = deps.transport ?? httpsSyncTransport;
  if (link.localKey === undefined) throw new Stop("local_key_revoked");
  const base = new URL(`${link.baseUrl}/`);
  if (!syncHostAllowed(base, syncHostsAllowed(deps.env))) throw new Stop("host_not_allowed");
  if (deps.keyring === undefined) throw new Stop("no_secret_key");
  const opened = openSecret(
    deps.keyring,
    link.remoteKeyBox,
    sealContext(link.organizationId, link.id),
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
  const agreed = await readSyncAgreed(db, org, link.id);
  const failures = await readSyncFailures(db, org, link.id);
  const exclude = new Set<string>([...local.unreadable, ...other.unreadable]);
  for (const [id, n] of failures) if (n >= SYNC_FAILURES_BEFORE_EXCLUDED) exclude.add(id);
  const planned = planSync({
    local: local.records,
    remote: other.records,
    agreed: [...agreed],
    direction: link.direction,
    batch: DEFAULT_SYNC_BATCH,
    exclude: [...exclude].filter((id) => /^[0-9a-f-]{36}$/.test(id)),
  });
  if (!planned.ok) throw new Stop("plan_refused");
  const plan = planned.value;
  await writeSyncAgreed(db, org, link.id, plan.settled);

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
    await noteSyncFailure(db, org, link.id, id, code);
  };
  /** After a copy: agree only on what the receiver now holds (D-359). */
  const landed = (copy: SyncCopy, hash: string, version: number, here: boolean) => {
    succeeded.push(copy.id);
    if (hash === copy.hash) {
      agreedNow.push({ id: copy.id, hash });
      return;
    }
    conflicts.push({
      id: copy.id,
      localVersion: here ? version : (copy.overVersion ?? copy.fromVersion),
      localHash: here ? hash : copy.hash,
      remoteVersion: here ? copy.fromVersion : version,
      remoteHash: here ? copy.hash : hash,
      agreedHash: null,
    });
  };

  // 3. Pulled: remote → here.
  let pulled = 0;
  for (let i = 0; i < plan.pull.length; i += CONTENT_BATCH) {
    const batch = plan.pull.slice(i, i + CONTENT_BATCH);
    const wanted = batch.filter((c) => c.action === "copy").map((c) => c.id);
    const contents = new Map<string, { version: number; hash: string; content: unknown }>();
    if (wanted.length > 0) {
      const got = await remote("GET", `api/sync/contents?ids=${wanted.join(",")}`);
      if (got.status === 401) throw new Stop("remote_key_refused");
      if (got.status !== 200 || !plain(got.json) || !Array.isArray(got.json.records)) {
        throw new Stop("remote_contents");
      }
      for (const r of got.json.records as unknown[]) {
        if (plain(r) && typeof r.id === "string" && typeof r.version === "number") {
          contents.set(r.id, {
            version: r.version,
            hash: typeof r.hash === "string" ? r.hash : "",
            content: r.content,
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
      }
      const applied = await applySyncCopyHere(service, context, setId, link.name, copy.id, input);
      if (!applied.ok) {
        const code = applied.issues[0]?.code ?? "refused";
        if (code === "not_permitted") throw new Stop("local_key_not_permitted");
        // Changed here meanwhile: planned again next run, not a failure.
        if (code !== "version_conflict") await fail(copy.id, code);
        continue;
      }
      pulled++;
      landed(copy, applied.value.hash, applied.value.version, true);
    }
  }

  // 4. Pushed: here → remote.
  let pushed = 0;
  for (let i = 0; i < plan.push.length; i += CONTENT_BATCH) {
    const batch = plan.push.slice(i, i + CONTENT_BATCH);
    const wanted = batch.filter((c) => c.action === "copy").map((c) => c.id);
    const contents = new Map<string, { version: number; hash: string; content: unknown }>();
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
      }
      const got = await remote("PUT", `api/sync/records/${copy.id}`, { copy: input });
      if (got.status === 401) throw new Stop("remote_key_refused");
      if (got.status !== 200 || !plain(got.json)) {
        const code = replyCode(got.status, got.json);
        if (code !== "version_conflict") await fail(copy.id, code);
        continue;
      }
      const hash = got.json.hash;
      const version = got.json.version;
      if (typeof hash !== "string" || typeof version !== "number") {
        await fail(copy.id, "remote_reply");
        continue;
      }
      pushed++;
      landed(copy, hash, version, false);
    }
  }

  await writeSyncAgreed(db, org, link.id, agreedNow);
  await clearSyncFailures(db, org, link.id, succeeded);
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
    },
    more: plan.more,
  };
}
