/**
 * Scheduled backups over HTTP (T-130a, D-284), mounted by `staffApiRoutes`.
 * System managers only (`system.settings`, as for updates); changing the
 * schedule or asking for a backup also needs the password and second step
 * entered in the last 10 minutes (`403 reauthentication_required`).
 *
 * - `GET /api/system/backups`: the schedule (`settings`, with `version`),
 *   when the next backup is due (`next`), the latest runs, the size of a
 *   download's parts on this server (`partBytes`, S-227), and whether
 *   backups can run here (`config`: the folder or its problem, and whether
 *   a connection for backups is set).
 *   With `?estimate=full` (T-130c), also `estimate`: how big a full backup
 *   would be now (the database's size and every stored file's) and the
 *   free space in the backup folder, so the tab can say it before one runs.
 * - `PUT /api/system/backups` `{ enabled, frequency, weekday, minuteOfDay,
 *   timeZone, keep, kind }`, with `If-Match: "v<version>"`; a schedule never
 *   saved (version 0) is saved without `If-Match`.
 * - `PUT /api/system/backups/owner-sign-in` `{}` or `{ owner, password }`
 *   (S-3750, D-1509): backups use the database owner's sign-in saved on this
 *   server, or the one given, checked against the database and saved first;
 *   `DELETE` stops that (no fresh entry: stopping only lowers the risk).
 *   `config.owner` says what is saved, never the password.
 * - `POST /api/system/backups/run` `{ kind }`: "Back up now". The background
 *   job makes it within a few minutes; a backup never runs inside a request.
 * - `DELETE /api/system/backups/run` (S-3190): takes back a "Back up now"
 *   the background job hasn't started.
 * - `POST /api/system/backups/:id/ask` `{"action": "pause" | "resume" | "stop"}`
 *   (S-3190): asks the background job to do that to the backup being made;
 *   409 `not_running` when it has ended, `cannot_pause` for a database backup.
 * - `POST /api/system/backups/:id/link` `{}` (T-130b, D-285): a download link
 *   for one kept backup. Only for a system manager who signed in again with
 *   their two-step code in the last 10 minutes (one with no two-step method
 *   in use is refused, `two_step_required`). The link works only in the
 *   session that made it; it must be first used within 15 minutes and then
 *   lasts 6 hours; it lists the backup's parts (409 `too_many_parts` past
 *   100,000).
 * - `GET /api/system/backups/download/:token/:part`: one part of that
 *   backup, as a download. The link must be first used within 15 minutes
 *   and then lasts 6 hours; each part may be started 3 times (a part cut
 *   off is asked for again); past that it is `410 Gone`. Another person or
 *   session finds nothing (`404`). In one-request mode a part is small
 *   enough for PHP's memory (`partBytesFor`).
 */
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { open, statfs, type FileHandle } from "node:fs/promises";
import type { Readable } from "node:stream";
import { isUserId, type UserId } from "@oculus/core";
import {
  askBackupRun,
  insertBackupEvent,
  insertOwnerSignInEvent,
  withdrawBackupRequest,
  backupSettingsProblem,
  BACKUP_KINDS,
  estimateFullBackup,
  sql,
  createBackupLink,
  hasActiveSecondFactor,
  recordBackupDownload,
  startBackupPart,
  readBackupRun,
  useBackupLink,
  listBackupRuns,
  nextScheduledAt,
  readBackupSettings,
  requestBackup,
  writeBackupSettings,
  type BackupKind,
  type BackupRun,
  type BackupSettings,
  type BackupDb,
  type SavedBackupSettings,
} from "@oculus/db";
import type { OwnerCheck } from "@oculus/db/owner-check";
import type { PeopleContext, RecordService, ServiceContext } from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { fileReply } from "./file-replies.js";
import {
  backupConfig,
  backupConnectionFromEnv,
  backupPlace,
  keptBackupPath,
  withSavedSignIn,
} from "./scheduled-backups.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  redactedError,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

export interface BackupsApiOptions {
  /** The settings the backups read (`OCULUS_BACKUP_DIR` and the connection); default the process's. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Oculus's own code folder, which backups may not be written into (tests). */
  readonly appDir?: string;
  /** The clock for `next` (tests). */
  readonly now?: () => Date;
  /** The size of a download's parts; default `BACKUP_PART_BYTES` (tests: smaller). */
  readonly partBytes?: number;
  /** Asks the database whether a sign-in is the owner's (S-3750; tests). */
  readonly checkOwner?: (url: string) => Promise<OwnerCheck>;
}

/** The saved owner's sign-in for backups (S-3750), loaded when first used (D-273). */
const ownerModule = () => import("./backup-owner.js");

/**
 * A download's part: small enough for one request on shared hosting (PHP's
 * and the proxy's time limits), large enough that a big backup isn't
 * thousands of parts.
 */
export const BACKUP_PART_BYTES = 128 * 1024 * 1024;

/**
 * The most stored files the size estimate lists inside a web request; past
 * it, the estimate says "at least" (`partial`).
 */
export const ESTIMATE_MAX_FILES = 200_000;

/** A link's token: 32 random bytes, base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PART = /^[1-9][0-9]{0,5}$/;

/**
 * The size of a download's parts for this server: in one-request mode
 * index.php holds a reply several times over in memory (the base64 text,
 * its JSON, the decoded bytes: about five copies), so a part is what fits
 * in `memory_limit` that way, between 1 MiB and `BACKUP_PART_BYTES`; 16 MiB
 * when PHP's limit isn't known, 64 MiB when PHP sets none.
 */
export function partBytesFor(
  servingMode: string | undefined,
  memoryLimitBytes: number | undefined,
): number {
  if (servingMode !== "one-request") return BACKUP_PART_BYTES;
  if (memoryLimitBytes === undefined) return 16 * 1024 * 1024;
  if (memoryLimitBytes < 0) return 64 * 1024 * 1024;
  const fits = Math.floor((memoryLimitBytes - 8 * 1024 * 1024) / 5);
  const mib = 1024 * 1024;
  return Math.max(mib, Math.min(BACKUP_PART_BYTES, Math.floor(fits / mib) * mib));
}

/** The name a part downloads as: the backup's own name, with the part for one of several. */
export function partFileName(fileName: string, part: number, count: number): string {
  if (count === 1) return fileName;
  const width = Math.max(3, String(count).length);
  return `${fileName}.part-${String(part).padStart(width, "0")}-of-${String(count).padStart(width, "0")}`;
}

export interface BackupsShared {
  readonly db: BackupDb;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** Plain JSON for a run. */
export function runJson(run: BackupRun): Record<string, unknown> {
  return {
    id: run.id,
    kind: run.kind,
    scheduledFor: run.scheduledFor?.toISOString() ?? null,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    outcome: run.outcome ?? null,
    fileName: run.fileName ?? null,
    bytes: run.bytes ?? null,
    errorCode: run.errorCode ?? null,
    removedAt: run.removedAt?.toISOString() ?? null,
    // How far an unfinished one is, and what was asked of it (S-3190).
    progress:
      run.progress === undefined
        ? null
        : {
            step: run.progress.step,
            filesDone: run.progress.filesDone,
            filesTotal: run.progress.filesTotal ?? null,
            bytesDone: run.progress.bytesDone,
            bytesTotal: run.progress.bytesTotal ?? null,
          },
    asked: run.asked ?? null,
    pausedAt: run.pausedAt?.toISOString() ?? null,
  };
}

function settingsJson(s: SavedBackupSettings): Record<string, unknown> {
  return {
    enabled: s.enabled,
    frequency: s.frequency,
    weekday: s.weekday,
    minuteOfDay: s.minuteOfDay,
    timeZone: s.timeZone,
    keep: s.keep,
    kind: s.kind,
    requestedAt: s.requestedAt?.toISOString() ?? null,
    requestedKind: s.requestedKind ?? null,
    version: s.version,
  };
}

/**
 * The person, when they are a system manager (and, with `fresh`, signed in
 * again in the last 10 minutes); otherwise the refusal to answer with.
 */
export async function systemManager(
  service: RecordService,
  log: (record: ApiLogRecord) => void,
  request: OculusRequest,
  reply: OculusReply,
  context: ServiceContext,
  fresh: boolean,
): Promise<{ readonly userId: UserId } | { readonly refusal: unknown }> {
  const token = request.cookies[OCULUS_COOKIES.session];
  if (token === undefined) throw new Refusal(401, "unauthenticated");
  const people: PeopleContext = { ...context, sessionToken: token };
  const result = await service.authorizeSystemUpdate(people, { fresh });
  if (result.ok) {
    if (!isUserId(result.value.userId)) throw new Refusal(403, "not_permitted");
    return { userId: result.value.userId };
  }
  const codes = new Set(result.issues.map((i) => i.code));
  if (codes.has("reauthentication_required")) throw new Refusal(403, "reauthentication_required");
  if (codes.has("no_session")) throw new Refusal(401, "unauthenticated");
  return { refusal: refused(result, reply, log) };
}

const SETTINGS_KEYS = [
  "enabled",
  "frequency",
  "weekday",
  "minuteOfDay",
  "timeZone",
  "keep",
  "kind",
] as const;

export function backupsApiRoutes(options: BackupsApiOptions, shared: BackupsShared): OculusRoute[] {
  const { db, service, log, signedIn } = shared;
  const env = options.env ?? process.env;
  const configOptions = options.appDir === undefined ? {} : { appDir: options.appDir };
  const partBytes = options.partBytes ?? BACKUP_PART_BYTES;
  /** Parts being sent now in this process, so one part isn't sent twice at once. */
  const sending = new Set<string>();

  /** The change log's line; one that couldn't be written never undoes what was done. */
  async function noted(
    kind: "backups_changed" | "owner_sign_in_saved" | "owner_sign_in_forgotten",
    actorId: UserId,
  ): Promise<void> {
    try {
      if (kind === "backups_changed") await insertBackupEvent(db, { kind, actorId });
      else await insertOwnerSignInEvent(db, { kind, actorId });
    } catch (error) {
      log({ event: "service_error", operation: "ownerSignInLog", ...redactedError(error) });
    }
  }

  /** The kept backup's file, opened without following a link; its size checked. */
  async function openKept(fileName: string): Promise<{ handle: FileHandle; size: number }> {
    const place = backupPlace(env, { ...configOptions, make: false });
    if ("problem" in place) throw new Refusal(409, place.problem);
    const path = await keptBackupPath(place.dir, fileName);
    if (path === undefined) throw new Refusal(410, "removed");
    const handle = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Refusal(410, "removed");
      return { handle, size: stat.size };
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  return [
    {
      method: "GET",
      path: "/api/system/backups",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const settings = await readBackupSettings(db);
        const runs = await listBackupRuns(db, 50);
        const config = backupConfig((await withSavedSignIn(env)).env, configOptions);
        // Nothing to offer where the server's own setting comes first.
        const owner =
          backupConnectionFromEnv(env) === undefined
            ? await (await ownerModule()).backupOwnerView(env)
            : null;
        const next = settings.enabled
          ? nextScheduledAt(settings, options.now?.() ?? new Date())
          : undefined;
        let estimate: Record<string, number | null> | undefined;
        if (request.query.estimate === "full") {
          const sizes = await db.rows<{ n: string }>(
            sql`SELECT pg_catalog.pg_database_size(pg_catalog.current_database())::text AS n`,
          );
          const filesDir = env.OCULUS_FILES_DIR?.trim() ?? "";
          const full = await estimateFullBackup(
            undefined,
            filesDir === "" ? undefined : filesDir,
            Number(sizes[0]?.n ?? "0"),
            ESTIMATE_MAX_FILES,
          );
          let free: number | null = null;
          if (!("problem" in config.place)) {
            const disk = await statfs(config.place.dir).catch(() => undefined);
            if (disk !== undefined) free = disk.bavail * disk.bsize;
          }
          estimate = {
            bytes: full.bytes,
            files: full.files,
            freeBytes: free,
            partial: full.partial === true ? 1 : 0,
          };
        }
        reply.header("etag", `"v${String(settings.version)}"`);
        return {
          ...(estimate === undefined ? {} : { estimate }),
          settings: settingsJson(settings),
          next: next?.toISOString() ?? null,
          runs: runs.map(runJson),
          // A download's part size here, so the tab says how many parts a
          // backup is before its link is made (S-227).
          partBytes,
          config: {
            dir: config.place.dir,
            folderProblem: "problem" in config.place ? config.place.problem : null,
            connection: config.connection,
            owner,
          },
        };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/backups",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const expectedVersion =
          request.headers["if-match"] === undefined ? 0 : ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, [...SETTINGS_KEYS], reply);
        if (extra !== undefined) return extra;
        const problem = backupSettingsProblem(body);
        if (problem !== undefined) throw new Refusal(400, problem);
        const result = await writeBackupSettings(
          db,
          body as unknown as BackupSettings,
          expectedVersion,
          who.userId,
        );
        if (!result.ok) {
          throw new Refusal(result.code === "version_conflict" ? 412 : 400, result.code);
        }
        reply.header("etag", `"v${String(result.settings.version)}"`);
        return { settings: settingsJson(result.settings) };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/backups/owner-sign-in",
      handler: signedIn("credentials", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const body = objectBody(request);
        const extra = onlyKeys(body, ["owner", "password"], reply);
        if (extra !== undefined) return extra;
        if (backupConnectionFromEnv(env) !== undefined) {
          throw new Refusal(409, "backup_connection_set");
        }
        const m = await ownerModule();
        const given =
          "owner" in body || "password" in body
            ? { owner: body.owner, password: body.password }
            : undefined;
        const result = await m.useSavedForBackups(env, who.userId, given, options.checkOwner);
        if (!result.ok) {
          if (result.refused === true) {
            log({ event: "update_event", operation: "owner_sign_in_refused", code: who.userId });
          }
          throw new Refusal(result.status, result.code);
        }
        if (result.savedNow) await noted("owner_sign_in_saved", who.userId);
        await noted("backups_changed", who.userId);
        return { owner: await m.backupOwnerView(env) };
      }),
    },
    {
      // Any system manager, no fresh entry: as the Updates tab's Forget (D-557).
      method: "DELETE",
      path: "/api/system/backups/owner-sign-in",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const m = await ownerModule();
        const stopped = await m.stopSavedForBackups(env);
        if (stopped.forgotten) await noted("owner_sign_in_forgotten", who.userId);
        if (stopped.was) await noted("backups_changed", who.userId);
        return { owner: await m.backupOwnerView(env) };
      }),
    },
    {
      method: "POST",
      path: "/api/system/backups/run",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind"], reply);
        if (extra !== undefined) return extra;
        const kind = body.kind ?? "full";
        if (!(BACKUP_KINDS as readonly unknown[]).includes(kind)) {
          throw new Refusal(400, "bad_kind");
        }
        const settings = await requestBackup(db, kind as BackupKind, who.userId);
        reply.status(202);
        return { settings: settingsJson(settings) };
      }),
    },
    {
      // Takes back a "Back up now" that hasn't started (S-3190).
      method: "DELETE",
      path: "/api/system/backups/run",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        return { withdrawn: await withdrawBackupRequest(db, who.userId) };
      }),
    },
    {
      // Pauses, carries on or stops the backup being made (S-3190). The
      // background job does it: this only asks.
      method: "POST",
      path: "/api/system/backups/:id/ask",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const body = objectBody(request);
        const extra = onlyKeys(body, ["action"], reply);
        if (extra !== undefined) return extra;
        const { action } = body;
        if (action !== "pause" && action !== "resume" && action !== "stop") {
          throw new Refusal(400, "bad_action");
        }
        const result = await askBackupRun(db, request.params.id ?? "", action, who.userId);
        if (!result.ok) {
          throw new Refusal(result.code === "not_found" ? 404 : 409, result.code);
        }
        reply.status(202);
        return { run: runJson(result.run) };
      }),
    },
    {
      method: "POST",
      path: "/api/system/backups/:id/link",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        if (request.body !== undefined) {
          const extra = onlyKeys(objectBody(request), [], reply);
          if (extra !== undefined) return extra;
        }
        // Signed in again "with their two-step code": someone with no
        // two-step method in use signed in again with a password only.
        if (!(await hasActiveSecondFactor(db, who.userId))) {
          throw new Refusal(403, "two_step_required");
        }
        const id = request.params.id ?? "";
        if (!isUserId(id)) throw new Refusal(404, "not_found");
        const run = await readBackupRun(db, id);
        if (run?.outcome !== "ok" || run.fileName === undefined) {
          throw new Refusal(404, "not_found");
        }
        if (run.removedAt !== undefined) throw new Refusal(410, "removed");
        const kept = await openKept(run.fileName);
        await kept.handle.close();
        const token = randomBytes(32).toString("base64url");
        const made = await createBackupLink(db, {
          runId: run.id,
          userId: who.userId,
          sessionId: session.sessionId,
          tokenHash: createHash("sha256").update(token).digest(),
          bytes: kept.size,
          partBytes,
        });
        if (!made.ok) {
          throw new Refusal(
            made.code === "not_found" ? 404 : made.code === "removed" ? 410 : 409,
            made.code,
          );
        }
        reply.status(201);
        return {
          expiresAt: made.expiresAt.toISOString(),
          bytes: kept.size,
          parts: Array.from({ length: made.partCount }, (_, i) => ({
            part: i + 1,
            url: `/api/system/backups/download/${token}/${String(i + 1)}`,
            fileName: partFileName(made.fileName, i + 1, made.partCount),
            bytes: Math.min(partBytes, kept.size - i * partBytes),
          })),
        };
      }),
    },
    {
      method: "GET",
      path: "/api/system/backups/download/:token/:part",
      handler: signedIn("read", false, async (request, reply, { session, context }) => {
        const token = request.params.token ?? "";
        const partText = request.params.part ?? "";
        if (!TOKEN.test(token) || !PART.test(partText)) throw new Refusal(404, "not_found");
        // Still a system manager now, not only when the link was made.
        const who = await systemManager(service, log, request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const part = Number(partText);
        const use = await useBackupLink(
          db,
          createHash("sha256").update(token).digest(),
          { userId: who.userId, sessionId: session.sessionId },
          part,
        );
        if (!use.ok) {
          throw new Refusal(
            use.code === "not_found" || use.code === "bad_part" ? 404 : 410,
            use.code,
          );
        }
        const key = `${use.linkId}:${String(part)}`;
        if (sending.has(key)) throw new Refusal(409, "part_in_progress");
        const kept = await openKept(use.fileName);
        if (kept.size !== use.bytes) {
          await kept.handle.close();
          throw new Refusal(409, "changed");
        }
        try {
          // Counted only now, when the file is found and about to go out.
          if (!(await startBackupPart(db, use.linkId, part))) {
            throw new Refusal(410, "too_many_tries");
          }
          // The change log's download: when the file is found and starts going out.
          if (use.firstUse) await recordBackupDownload(db, use.linkId, who.userId);
        } catch (error) {
          // Refused, or the database didn't answer: the file isn't left open (S-1856).
          await kept.handle.close();
          throw error;
        }
        sending.add(key);
        let opened = false;
        return fileReply({
          fileName: partFileName(use.fileName, part, use.partCount),
          mediaType: "application/octet-stream",
          disposition: "attachment",
          size: use.length,
          body: (): Readable => {
            opened = true;
            return kept.handle.createReadStream({
              start: use.from,
              end: use.from + Math.max(0, use.length - 1),
              autoClose: true,
            });
          },
          ended: () => {
            sending.delete(key);
            if (!opened) void kept.handle.close().catch(() => undefined);
          },
        });
      }),
    },
  ];
}
