/**
 * Scheduled backups over HTTP (T-130a, D-284), mounted by `staffApiRoutes`.
 * System managers only (`system.settings`, as for updates); changing the
 * schedule or asking for a backup also needs the password and second step
 * entered in the last 10 minutes (`403 reauthentication_required`).
 *
 * - `GET /api/system/backups`: the schedule (`settings`, with `version`),
 *   when the next backup is due (`next`), the latest runs, and whether
 *   backups can run here (`config`: the folder or its problem, and whether
 *   a connection for backups is set).
 * - `PUT /api/system/backups` `{ enabled, frequency, weekday, minuteOfDay,
 *   timeZone, keep, kind }`, with `If-Match: "v<version>"`; a schedule never
 *   saved (version 0) is saved without `If-Match`.
 * - `POST /api/system/backups/run` `{ kind }`: "Back up now". The background
 *   job makes it within a few minutes; a backup never runs inside a request.
 */
import { isUserId, type UserId } from "@oculus/core";
import {
  backupSettingsProblem,
  BACKUP_KINDS,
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
import type { PeopleContext, RecordService, ServiceContext } from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { backupConfig } from "./scheduled-backups.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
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
  return [
    {
      method: "GET",
      path: "/api/system/backups",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const settings = await readBackupSettings(db);
        const runs = await listBackupRuns(db, 50);
        const config = backupConfig(env, configOptions);
        const next = settings.enabled
          ? nextScheduledAt(settings, options.now?.() ?? new Date())
          : undefined;
        reply.header("etag", `"v${String(settings.version)}"`);
        return {
          settings: settingsJson(settings),
          next: next?.toISOString() ?? null,
          runs: runs.map(runJson),
          config: {
            dir: config.place.dir,
            folderProblem: "problem" in config.place ? config.place.problem : null,
            connection: config.connection,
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
      method: "POST",
      path: "/api/system/backups/run",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await systemManager(service, log, request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind"], reply);
        if (extra !== undefined) return extra;
        const kind = body.kind ?? "database";
        if (!(BACKUP_KINDS as readonly unknown[]).includes(kind)) {
          throw new Refusal(400, "bad_kind");
        }
        const settings = await requestBackup(db, kind as BackupKind, who.userId);
        reply.status(202);
        return { settings: settingsJson(settings) };
      }),
    },
  ];
}
