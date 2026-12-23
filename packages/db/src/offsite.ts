/**
 * Off-site copies (S-594, D-781; migration 0791): each organization's own
 * S3-compatible storage. Its settings (the secret sealed), what the job last
 * found, one row per object sent, and who asked for what. Read and written
 * by the background pass (packages/api's offsite-pass.ts) and the settings
 * screen. STAFF ONLY: the public reader has no privilege on these tables.
 * Loaded on demand, never at start-up.
 *
 * **What waits to be sent** is read from the kept fixity queue (S-537): one
 * row for each content the files folder holds. A copy whose last check
 * failed is never sent, nor a file the virus scan found infected.
 *
 * **What is kept only off-site** is a copied file no record or register
 * holds here any more. It stays until a person chooses to delete it.
 */
import { randomUUID } from "node:crypto";
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sweepFixityDue } from "./file-fixity.js";
import { sql, type Sql } from "./sql.js";

/** A run's claim on one object, renewed as parts are sent. */
export const OFFSITE_CLAIM_SECONDS = 20 * 60;
/** A copy is asked about again after this many days. */
export const OFFSITE_CHECK_DAYS = 90;
/** The most rows a list on the screen holds. */
export const MAX_OFFSITE_LIST = 200;

const AT = (column: Sql): Sql =>
  sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** What the secret's seal is bound to. */
export function offsiteSecretContext(organizationId: string): string {
  return `offsite:${organizationId}`;
}

/** Where a content is kept off-site, as in the files folder (so it can be copied back). */
export function offsiteFileKey(organizationId: string, sha256: string): string {
  return `${organizationId}/sha256/${sha256.slice(0, 2)}/${sha256}`;
}
/** Where a bag is kept off-site. */
export function offsiteBagKey(organizationId: string, name: string): string {
  return `${organizationId}/bags/${name}.tar`;
}

export interface OffsiteSettings {
  readonly enabled: boolean;
  readonly address: string;
  readonly region: string;
  readonly keyId: string;
  /** The secret's last four characters; never the secret. */
  readonly secretHint: string;
  readonly bags: boolean;
  /** 0 when never saved. */
  readonly version: number;
  readonly changedAt: string | null;
}

/** The settings with the sealed secret, for the pass. */
export interface OffsiteConnection extends OffsiteSettings {
  readonly organizationId: OrganizationId;
  readonly secretSealed: Buffer;
  readonly targetId: string;
  readonly takeOver: boolean;
}

export interface OffsiteSettingsInput {
  readonly enabled: boolean;
  readonly address: string;
  readonly region: string;
  readonly keyId: string;
  /** null keeps the one saved. */
  readonly secret: { readonly sealed: Buffer; readonly hint: string } | null;
  readonly bags: boolean;
  readonly takeOver: boolean;
}

const NEVER_SAVED: OffsiteSettings = Object.freeze({
  enabled: false,
  address: "",
  region: "us-east-1",
  keyId: "",
  secretHint: "",
  bags: false,
  version: 0,
  changedAt: null,
});

interface SettingsRow {
  organization_id: string;
  enabled: boolean;
  address: string;
  region: string;
  key_id: string;
  secret_sealed: Buffer;
  secret_hint: string;
  bags: boolean;
  target_id: string;
  take_over: boolean;
  version: number;
  changed_at: string;
}

const SETTINGS_COLUMNS = sql`s.organization_id::text AS organization_id, s.enabled, s.address,
  s.region, s.key_id, s.secret_sealed, s.secret_hint, s.bags, s.target_id::text AS target_id,
  s.take_over, s.version, ${AT(sql`s.changed_at`)} AS changed_at`;

function connectionOf(row: SettingsRow): OffsiteConnection {
  return Object.freeze({
    organizationId: row.organization_id as OrganizationId,
    enabled: row.enabled,
    address: row.address,
    region: row.region,
    keyId: row.key_id,
    secretSealed: Buffer.from(row.secret_sealed),
    secretHint: row.secret_hint,
    bags: row.bags,
    targetId: row.target_id,
    takeOver: row.take_over,
    version: row.version,
    changedAt: row.changed_at,
  });
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("Not an organization ID.");
}

/** The settings with the sealed secret; undefined when never saved. */
export async function readOffsiteConnection(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<OffsiteConnection | undefined> {
  org(organizationId);
  const rows = await q.rows<SettingsRow>(sql`
    SELECT ${SETTINGS_COLUMNS} FROM public.offsite_settings s
    WHERE s.organization_id = ${organizationId}::uuid`);
  return rows[0] === undefined ? undefined : connectionOf(rows[0]);
}

/** The settings as the screen sees them: off and empty until saved, never the secret. */
export async function readOffsiteSettings(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<OffsiteSettings> {
  const row = await readOffsiteConnection(q, organizationId);
  if (row === undefined) return NEVER_SAVED;
  const { enabled, address, region, keyId, secretHint, bags, version, changedAt } = row;
  return Object.freeze({
    enabled,
    address,
    region,
    keyId,
    secretHint,
    bags,
    version,
    changedAt,
  });
}

/**
 * Saves the settings when `version` is the one saved now (0: never saved);
 * "conflict" otherwise, "secret_required" with no secret the first time. A
 * changed address is another storage: its copies are all still to be made.
 */
export async function writeOffsiteSettings(
  q: Queryable,
  organizationId: OrganizationId,
  input: OffsiteSettingsInput,
  version: number,
  actor: string,
): Promise<OffsiteSettings | "conflict" | "secret_required"> {
  const now = await readOffsiteConnection(q, organizationId);
  if ((now?.version ?? 0) !== version) return "conflict";
  let changed: number;
  if (now === undefined) {
    if (input.secret === null) return "secret_required";
    changed = await q.execute(sql`
      INSERT INTO public.offsite_settings (organization_id, enabled, address, region, key_id,
        secret_sealed, secret_hint, bags, target_id, take_over, version, changed_by)
      VALUES (${organizationId}::uuid, ${input.enabled}, ${input.address}, ${input.region},
        ${input.keyId}, ${input.secret.sealed}, ${input.secret.hint}, ${input.bags},
        ${randomUUID()}::uuid, ${input.takeOver}, 1, ${actor})
      ON CONFLICT (organization_id) DO NOTHING`);
  } else {
    changed = await q.execute(sql`
      UPDATE public.offsite_settings
      SET enabled = ${input.enabled}, address = ${input.address}, region = ${input.region},
          key_id = ${input.keyId},
          secret_sealed = coalesce(${input.secret?.sealed ?? null}::bytea, secret_sealed),
          secret_hint = coalesce(${input.secret?.hint ?? null}::text, secret_hint),
          bags = ${input.bags}, take_over = ${input.takeOver},
          target_id = CASE WHEN address = ${input.address} THEN target_id
                           ELSE ${randomUUID()}::uuid END,
          version = version + 1, changed_by = ${actor}, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND version = ${version}`);
  }
  if (changed !== 1) return "conflict";
  // What the job found with the settings before says nothing about these.
  await q.execute(sql`
    UPDATE public.offsite_state SET problem = NULL, problem_since = NULL
    WHERE organization_id = ${organizationId}::uuid`);
  await q.execute(sql`
    INSERT INTO public.offsite_events (organization_id, kind, detail, actor)
    VALUES (${organizationId}::uuid, 'settings_changed', ${input.enabled ? "on" : "off"}, ${actor})`);
  return readOffsiteSettings(q, organizationId);
}

/** The storage took the mark: a take-over asked for is done. */
export async function clearOffsiteTakeOver(
  q: Queryable,
  organizationId: OrganizationId,
  targetId: string,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.offsite_settings SET take_over = false
    WHERE organization_id = ${organizationId}::uuid AND target_id = ${targetId}::uuid AND take_over`);
}

/** The organizations with off-site copies on, the one looked at longest ago first. */
export async function offsiteOrganizations(q: Queryable): Promise<readonly OffsiteConnection[]> {
  const rows = await q.rows<SettingsRow>(sql`
    SELECT ${SETTINGS_COLUMNS} FROM public.offsite_settings s
    LEFT JOIN public.offsite_state t ON t.organization_id = s.organization_id
    WHERE s.enabled
    ORDER BY t.looked_at NULLS FIRST, s.organization_id`);
  return Object.freeze(rows.map(connectionOf));
}

/** What the pass found when it looked: a problem's code, or null when the storage answered. */
export async function saveOffsiteState(
  q: Queryable,
  organizationId: OrganizationId,
  problem: string | null,
): Promise<void> {
  await q.execute(sql`
    INSERT INTO public.offsite_state AS t
      (organization_id, looked_at, reached_at, problem, problem_since)
    VALUES (${organizationId}::uuid, clock_timestamp(),
            ${problem === null ? sql`clock_timestamp()` : sql`NULL`}, ${problem},
            ${problem === null ? sql`NULL` : sql`clock_timestamp()`})
    ON CONFLICT (organization_id) DO UPDATE SET
      looked_at = EXCLUDED.looked_at, reached_at = coalesce(EXCLUDED.reached_at, t.reached_at),
      problem = EXCLUDED.problem,
      problem_since = CASE WHEN t.problem = EXCLUDED.problem THEN t.problem_since
                           ELSE EXCLUDED.problem_since END`);
}

/** An object to send. */
export interface OffsiteItem {
  readonly key: string;
  readonly kind: "file" | "bag";
  /** A file's; null for a bag (read as it is sent). */
  readonly sha256: string | null;
  readonly bytes: number;
  /** A bag's name; null for a file. */
  readonly bagName: string | null;
}

/** Not sent now: never, or a failure's wait is over, or a run died holding it. */
const FREE = sql`(o.object_key IS NULL
  OR (o.state IN ('sending', 'waiting') AND o.claimed_until < clock_timestamp()
      AND (o.retry_at IS NULL OR o.retry_at < clock_timestamp())))`;

/** Every content the files folder holds for the organization, beside its copy in this storage. */
const heldFiles = (organizationId: string, targetId: string): Sql => sql`
  public.file_fixity_due d
  LEFT JOIN public.offsite_copies o
    ON o.organization_id = d.organization_id AND o.target_id = ${targetId}::uuid
   AND o.object_key = d.organization_id::text || '/sha256/' || left(d.sha256, 2) || '/' || d.sha256
  WHERE d.organization_id = ${organizationId}::uuid AND d.location = 'primary'
    AND d.byte_size > 0`;

/** A file the virus scan found infected isn't sent anywhere. */
const NOT_INFECTED = sql`NOT EXISTS (SELECT 1 FROM public.file_scans v
  WHERE v.organization_id = d.organization_id AND v.sha256 = d.sha256 AND v.state = 'infected')`;

/** Runs `work` with each statement limited to `timeoutMs`. */
async function timed<T>(
  db: Database,
  timeoutMs: number,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT set_config('statement_timeout', ${String(Math.max(1, Math.trunc(timeoutMs)))}, true)`,
    );
    return work(tx);
  });
}

/**
 * What waits to be sent, at most `limit`: finished bags first when they are
 * asked for (they are kept here only two weeks), then files, the smallest
 * first, so one large file never holds up the rest. The first call takes
 * files attached and removed since into the queue (S-537).
 */
export async function offsiteWaiting(
  db: Database,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId" | "bags">,
  limit: number,
  options: { readonly timeoutMs: number; readonly after?: OffsiteItem },
): Promise<readonly OffsiteItem[]> {
  const n = Math.max(1, Math.min(500, Math.trunc(limit)));
  const { organizationId, targetId, bags } = connection;
  const started = Date.now();
  const { after } = options;
  if (after === undefined) {
    await sweepFixityDue(db, { budgetMs: options.timeoutMs / 3, timeoutMs: options.timeoutMs });
  }
  const timeoutMs = options.timeoutMs - (Date.now() - started);
  const out: OffsiteItem[] = [];
  if (bags && after === undefined) {
    const rows = await timed(db, timeoutMs, (tx) =>
      tx.rows<{ key: string; bytes: string; name: string }>(sql`
        SELECT b.organization_id::text || '/bags/' || b.name || '.tar' AS key,
               b.bytes::text AS bytes, b.name
        FROM public.bag_exports b
        LEFT JOIN public.offsite_copies o
          ON o.organization_id = b.organization_id AND o.target_id = ${targetId}::uuid
         AND o.object_key = b.organization_id::text || '/bags/' || b.name || '.tar'
        WHERE b.organization_id = ${organizationId}::uuid AND b.state = 'done' AND b.bytes > 0
          AND ${FREE}
        ORDER BY b.finished_at, b.id LIMIT ${n}`),
    );
    for (const r of rows) {
      out.push(
        Object.freeze({
          key: r.key,
          kind: "bag" as const,
          sha256: null,
          bytes: Number(r.bytes),
          bagName: r.name,
        }),
      );
    }
    if (out.length > 0) return Object.freeze(out);
  }
  const next =
    after?.kind === "file"
      ? sql`AND (d.byte_size, d.sha256) > (${after.bytes}::bigint, ${after.sha256})`
      : sql``;
  const rows = await timed(db, timeoutMs, (tx) =>
    tx.rows<{ sha256: string; bytes: string }>(sql`
      SELECT d.sha256, d.byte_size::text AS bytes
      FROM ${heldFiles(organizationId, targetId)}
        AND NOT d.failing AND (${FREE} OR o.state = 'removed') AND ${NOT_INFECTED} ${next}
      ORDER BY d.byte_size, d.sha256 LIMIT ${n}`),
  );
  for (const r of rows) {
    out.push(
      Object.freeze({
        key: offsiteFileKey(organizationId, r.sha256),
        kind: "file" as const,
        sha256: r.sha256,
        bytes: Number(r.bytes),
        bagName: null,
      }),
    );
  }
  return Object.freeze(out);
}

/** How far a large object got, for a run that takes it up. */
export interface OffsiteProgress {
  readonly doneBytes: number;
  readonly hashState: string | null;
  readonly parts: number;
}

/** Claims an object for one run; null when another holds it, or it needs no sending any more. */
export async function claimOffsiteCopy(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  item: OffsiteItem,
  token: string,
): Promise<OffsiteProgress | null> {
  const rows = await q.rows<{ done_bytes: string; hash_state: string | null; parts: number }>(sql`
    INSERT INTO public.offsite_copies AS o
      (organization_id, target_id, object_key, kind, sha256, byte_size, state, claim_token,
       claimed_until)
    VALUES (${connection.organizationId}::uuid, ${connection.targetId}::uuid, ${item.key},
            ${item.kind}, ${item.sha256}, ${item.bytes}, 'sending', ${token}::uuid,
            clock_timestamp() + make_interval(secs => ${OFFSITE_CLAIM_SECONDS}))
    ON CONFLICT (organization_id, target_id, object_key) DO UPDATE SET
      state = 'sending', claim_token = EXCLUDED.claim_token, claimed_until = EXCLUDED.claimed_until,
      byte_size = EXCLUDED.byte_size, removal_asked_by = NULL, removal_asked_at = NULL,
      removed_at = NULL, copied_at = NULL
      WHERE (o.state IN ('sending', 'waiting') AND o.claimed_until < clock_timestamp())
         OR (o.state = 'removed' AND o.kind = 'file')
    RETURNING done_bytes::text AS done_bytes, hash_state, parts`);
  const row = rows[0];
  if (row === undefined) return null;
  return Object.freeze({
    doneBytes: Number(row.done_bytes),
    hashState: row.hash_state,
    parts: row.parts,
  });
}

const mine = (
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
  token: string,
): Sql => sql`organization_id = ${connection.organizationId}::uuid
  AND target_id = ${connection.targetId}::uuid AND object_key = ${key}
  AND state = 'sending' AND claim_token = ${token}::uuid`;

/** Saves the parts sent so far; `hold` keeps the claim for more. False when the claim was lost. */
export async function saveOffsiteProgress(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
  token: string,
  progress: OffsiteProgress,
  hold: boolean,
): Promise<boolean> {
  const n = await q.execute(sql`
    UPDATE public.offsite_copies
    SET done_bytes = ${progress.doneBytes}, hash_state = ${progress.hashState},
        parts = ${progress.parts}, attempts = 0, failure = NULL, retry_at = NULL,
        claimed_until = ${hold ? sql`clock_timestamp() + make_interval(secs => ${OFFSITE_CLAIM_SECONDS})` : sql`'-infinity'`}
    WHERE ${mine(connection, key, token)}`);
  return n === 1;
}

/**
 * Records an object found whole in the storage, with a PREMIS "replication"
 * event for a file (D-545). One transaction.
 */
export async function finishOffsiteCopy(
  db: Database,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  item: OffsiteItem,
  token: string,
  sha256: string,
  note: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const n = await tx.execute(sql`
      UPDATE public.offsite_copies
      SET state = 'copied', sha256 = ${sha256}, copied_at = clock_timestamp(),
          checked_at = clock_timestamp(), done_bytes = 0, hash_state = NULL, parts = 0,
          attempts = 0, failure = NULL, retry_at = NULL, claim_token = NULL,
          claimed_until = '-infinity'
      WHERE ${mine(connection, item.key, token)}`);
    if (n !== 1) return false;
    if (item.kind === "file") {
      await tx.execute(sql`
        INSERT INTO public.file_preservation_events
          (organization_id, sha256, event_type, outcome, agent, note)
        VALUES (${connection.organizationId}::uuid, ${sha256}, 'replication', 'success',
                'system:offsite-copy', ${note.slice(0, 500)})`);
    }
    return true;
  });
}

/**
 * An object that couldn't be sent waits, a quarter of an hour at first and
 * twice as long each time, at most a day. What was sent of it is forgotten
 * unless `keepParts`.
 */
export async function failOffsiteCopy(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
  token: string,
  failure: string,
  keepParts = false,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.offsite_copies
    SET state = 'waiting', failure = ${failure}, attempts = attempts + 1,
        retry_at = clock_timestamp()
          + least(interval '1 day', interval '15 minutes' * power(2, least(attempts, 10))),
        ${keepParts ? sql`` : sql`done_bytes = 0, hash_state = NULL, parts = 0,`}
        claim_token = NULL, claimed_until = '-infinity'
    WHERE ${mine(connection, key, token)}`);
}

/** Lets an object go that needs no sending any more (its file is no longer held). */
export async function dropOffsiteClaim(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
  token: string,
): Promise<void> {
  await failOffsiteCopy(q, connection, key, token, "not_held");
}

/** Whether anything is recorded as in this storage (a lost mark is then a problem, D-630). */
export async function anyOffsiteCopies(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
): Promise<boolean> {
  const rows = await q.rows<{ any: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.offsite_copies
      WHERE organization_id = ${connection.organizationId}::uuid
        AND target_id = ${connection.targetId}::uuid AND state = 'copied') AS any`);
  return rows[0]?.any === true;
}

/** Copies to ask the storage about again, the longest ago first. */
export async function offsiteCopiesToCheck(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  limit: number,
): Promise<readonly { readonly key: string; readonly sha256: string; readonly bytes: number }[]> {
  const rows = await q.rows<{ key: string; sha256: string; bytes: string }>(sql`
    SELECT object_key AS key, sha256, byte_size::text AS bytes FROM public.offsite_copies
    WHERE organization_id = ${connection.organizationId}::uuid
      AND target_id = ${connection.targetId}::uuid AND state = 'copied'
      AND checked_at < clock_timestamp() - make_interval(days => ${OFFSITE_CHECK_DAYS})
    ORDER BY checked_at, object_key LIMIT ${Math.max(1, Math.min(500, Math.trunc(limit)))}`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ key: r.key, sha256: r.sha256, bytes: Number(r.bytes) })),
  );
}

/** Saves what the storage answered about a copy: right, or a failure (it is then sent again). */
export async function saveOffsiteCheck(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
  failure: "missing" | "changed" | null,
): Promise<void> {
  const where = sql`organization_id = ${connection.organizationId}::uuid
    AND target_id = ${connection.targetId}::uuid AND object_key = ${key} AND state = 'copied'`;
  await q.execute(
    failure === null
      ? sql`UPDATE public.offsite_copies SET checked_at = clock_timestamp() WHERE ${where}`
      : sql`UPDATE public.offsite_copies
            SET state = 'waiting', failure = ${failure}, attempts = 0, retry_at = NULL
            WHERE ${where}`,
  );
}

/** The copied files no record or register holds here any more, and every bag. */
const REMOVABLE = sql`o.state = 'copied' AND (o.kind = 'bag' OR (
  NOT EXISTS (SELECT 1 FROM public.file_fixity_due d
              WHERE d.organization_id = o.organization_id AND d.sha256 = o.sha256
                AND d.location = 'primary')
  AND NOT public.stored_content_kept(o.organization_id, o.sha256)))`;

/**
 * Asks for copies to be deleted from the storage: those named, or every
 * file kept only there (`"files"`). Only what may go is taken: a file still
 * held here is left. How many were asked for.
 */
export async function askOffsiteRemoval(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  what: "files" | readonly string[],
  actor: string,
): Promise<number> {
  const n = await q.execute(sql`
    UPDATE public.offsite_copies o
    SET removal_asked_by = ${actor}, removal_asked_at = clock_timestamp()
    WHERE o.organization_id = ${connection.organizationId}::uuid
      AND o.target_id = ${connection.targetId}::uuid AND o.removal_asked_at IS NULL
      AND ${what === "files" ? sql`o.kind = 'file'` : sql`o.object_key = ANY(${[...what]}::text[])`}
      AND ${REMOVABLE}`);
  if (n > 0) {
    await q.execute(sql`
      INSERT INTO public.offsite_events (organization_id, kind, detail, copies, actor)
      VALUES (${connection.organizationId}::uuid, 'removal_asked',
              ${what === "files" ? "all_files" : "chosen"}, ${n}, ${actor})`);
  }
  return n;
}

/** The copies a person asked to be deleted. */
export async function offsiteCopiesToRemove(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  limit: number,
): Promise<readonly string[]> {
  const rows = await q.rows<{ key: string }>(sql`
    SELECT object_key AS key FROM public.offsite_copies
    WHERE organization_id = ${connection.organizationId}::uuid
      AND target_id = ${connection.targetId}::uuid AND state = 'copied'
      AND removal_asked_at IS NOT NULL
    ORDER BY removal_asked_at, object_key LIMIT ${Math.max(1, Math.min(500, Math.trunc(limit)))}`);
  return Object.freeze(rows.map((r) => r.key));
}

/**
 * Marks a copy removed just before it is deleted, only while it still may
 * go; a file held here again since is kept, and the asking undone. False then.
 */
export async function markOffsiteRemoved(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
): Promise<boolean> {
  const where = sql`o.organization_id = ${connection.organizationId}::uuid
    AND o.target_id = ${connection.targetId}::uuid AND o.object_key = ${key}
    AND o.state = 'copied' AND o.removal_asked_at IS NOT NULL`;
  const n = await q.execute(sql`
    UPDATE public.offsite_copies o SET state = 'removed', removed_at = clock_timestamp()
    WHERE ${where} AND (o.kind = 'bag' OR NOT public.stored_content_kept(o.organization_id, o.sha256))`);
  if (n === 1) return true;
  await q.execute(sql`
    UPDATE public.offsite_copies o SET removal_asked_by = NULL, removal_asked_at = NULL
    WHERE ${where}`);
  return false;
}

/** Puts a removal back: the storage didn't delete it, so it is still there. */
export async function undoOffsiteRemoved(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
  key: string,
): Promise<void> {
  await q.execute(sql`
    UPDATE public.offsite_copies SET state = 'copied', removed_at = NULL
    WHERE organization_id = ${connection.organizationId}::uuid
      AND target_id = ${connection.targetId}::uuid AND object_key = ${key} AND state = 'removed'`);
}

/** The off-site totals for one organization. */
export interface OffsiteSummary {
  /** Files held here with a copy in the storage. */
  readonly copied: number;
  readonly copiedBytes: number;
  /** Files held here with none yet, those that failed included. */
  readonly waiting: number;
  readonly waitingBytes: number;
  /** Of those waiting, whose last try failed. */
  readonly failing: number;
  /** Files never sent: the copy here failed its check, or the virus scan found it infected. */
  readonly heldBack: number;
  /** Copied files nothing here holds any more. */
  readonly onlyOffsite: number;
  readonly onlyOffsiteBytes: number;
  readonly lastCopiedAt: string | null;
}

export async function offsiteSummary(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
): Promise<OffsiteSummary> {
  const { organizationId, targetId } = connection;
  const rows = await q.rows<Record<string, string | null>>(sql`
    SELECT h.*, g.*,
      (SELECT ${AT(sql`max(copied_at)`)} FROM public.offsite_copies
       WHERE organization_id = ${organizationId}::uuid AND target_id = ${targetId}::uuid) AS last
    FROM (
      SELECT count(*) FILTER (WHERE x.done)::text AS copied,
             coalesce(sum(x.byte_size) FILTER (WHERE x.done), 0)::text AS copied_bytes,
             count(*) FILTER (WHERE NOT x.done AND x.may)::text AS waiting,
             coalesce(sum(x.byte_size) FILTER (WHERE NOT x.done AND x.may), 0)::text AS waiting_bytes,
             count(*) FILTER (WHERE NOT x.done AND x.may AND x.failure IS NOT NULL)::text AS failing,
             count(*) FILTER (WHERE NOT x.done AND NOT x.may)::text AS held_back
      FROM (SELECT d.byte_size, coalesce(o.state = 'copied', false) AS done, o.failure,
                   NOT d.failing AND ${NOT_INFECTED} AS may
            FROM ${heldFiles(organizationId, targetId)}) x) h,
      (SELECT count(*)::text AS only_offsite, coalesce(sum(o.byte_size), 0)::text AS only_bytes
       FROM public.offsite_copies o
       WHERE o.organization_id = ${organizationId}::uuid AND o.target_id = ${targetId}::uuid
         AND o.kind = 'file' AND ${REMOVABLE}) g`);
  const r = rows[0] ?? {};
  return Object.freeze({
    copied: Number(r.copied ?? 0),
    copiedBytes: Number(r.copied_bytes ?? 0),
    waiting: Number(r.waiting ?? 0),
    waitingBytes: Number(r.waiting_bytes ?? 0),
    failing: Number(r.failing ?? 0),
    heldBack: Number(r.held_back ?? 0),
    onlyOffsite: Number(r.only_offsite ?? 0),
    onlyOffsiteBytes: Number(r.only_bytes ?? 0),
    lastCopiedAt: r.last ?? null,
  });
}

/** What the job last found. */
export interface OffsiteState {
  readonly lookedAt: string | null;
  readonly reachedAt: string | null;
  readonly problem: string | null;
  readonly problemSince: string | null;
}

export async function readOffsiteState(
  q: Queryable,
  organizationId: OrganizationId,
): Promise<OffsiteState> {
  const rows = await q.rows<{
    looked: string | null;
    reached: string | null;
    problem: string | null;
    since: string | null;
  }>(sql`
    SELECT ${AT(sql`looked_at`)} AS looked, ${AT(sql`reached_at`)} AS reached, problem,
           ${AT(sql`problem_since`)} AS since
    FROM public.offsite_state WHERE organization_id = ${organizationId}::uuid`);
  const r = rows[0];
  return Object.freeze({
    lookedAt: r?.looked ?? null,
    reachedAt: r?.reached ?? null,
    problem: r?.problem ?? null,
    problemSince: r?.since ?? null,
  });
}

/** A copy a person may delete, or one that couldn't be sent, as the screen lists it. */
export interface OffsiteListed {
  readonly key: string;
  readonly kind: "file" | "bag";
  /** A file's name when it was last held (or is held), or a bag's; null when none is known. */
  readonly name: string | null;
  readonly bytes: number;
  readonly copiedAt: string | null;
  readonly failure: string | null;
  readonly removalAsked: boolean;
}

/**
 * The copies kept only off-site (files, then bags), and those whose last try
 * failed; at most `MAX_OFFSITE_LIST` of each, the newest first.
 */
export async function offsiteLists(
  q: Queryable,
  connection: Pick<OffsiteConnection, "organizationId" | "targetId">,
): Promise<{
  readonly files: readonly OffsiteListed[];
  readonly bags: readonly OffsiteListed[];
  readonly failing: readonly OffsiteListed[];
}> {
  const list = async (where: Sql): Promise<readonly OffsiteListed[]> => {
    const rows = await q.rows<{
      key: string;
      kind: "file" | "bag";
      name: string | null;
      bytes: string;
      copied: string | null;
      failure: string | null;
      asked: boolean;
    }>(sql`
      SELECT o.object_key AS key, o.kind, o.byte_size::text AS bytes,
             ${AT(sql`o.copied_at`)} AS copied, o.failure, o.removal_asked_at IS NOT NULL AS asked,
             CASE WHEN o.kind = 'bag' THEN split_part(o.object_key, '/', 3) ELSE coalesce(
               (SELECT f.original_name FROM public.stored_files f
                WHERE f.organization_id = o.organization_id AND f.sha256 = o.sha256
                ORDER BY f.created_at, f.id LIMIT 1),
               (SELECT r.original_name FROM public.removed_files r
                WHERE r.organization_id = o.organization_id AND r.sha256 = o.sha256
                ORDER BY r.removed_at DESC LIMIT 1)) END AS name
      FROM public.offsite_copies o
      WHERE o.organization_id = ${connection.organizationId}::uuid
        AND o.target_id = ${connection.targetId}::uuid AND ${where}
      ORDER BY o.copied_at DESC NULLS LAST, o.object_key LIMIT ${MAX_OFFSITE_LIST}`);
    return Object.freeze(
      rows.map((r) =>
        Object.freeze({
          key: r.key,
          kind: r.kind,
          name: r.name,
          bytes: Number(r.bytes),
          copiedAt: r.copied,
          failure: r.failure,
          removalAsked: r.asked,
        }),
      ),
    );
  };
  return Object.freeze({
    files: await list(sql`o.kind = 'file' AND ${REMOVABLE}`),
    bags: await list(sql`o.kind = 'bag' AND o.state = 'copied'`),
    failing: await list(sql`o.state = 'waiting' AND o.failure <> 'not_held'`),
  });
}
