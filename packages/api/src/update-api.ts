/**
 * Software updates over HTTP (T-060, D-092), mounted by `staffApiRoutes`
 * behind the same session, CSRF, origin, size, type and per-session rules
 * as every staff route (D-079). Every route asks the service first
 * (`authorizeSystemUpdate`): system managers only, and installing or
 * rolling back also needs the password and second step entered in the last
 * 10 minutes (`403 reauthentication_required`; `POST /api/reauthenticate`).
 *
 * A package arrives in parts of `partBytes` raw bytes, each sent as base64
 * in an ordinary JSON body, so the HTTP layer's limits and parsers stay as
 * they are (no new content type, no larger body limit, no longer timeout).
 *
 * - `GET /api/system/update`: the status (update-manager.ts `UpdateStatus`),
 *   or `{ configured: false, … }` when `OCULUS_UPDATE_DIR` isn't set; then
 *   `gitUpdates` is what shared hosting's update script did last
 *   (update-git-status.ts, D-229), or `null` when the server isn't told
 *   where it writes that.
 * - `POST /api/system/update/uploads` `{ size }`: 201 `{ uploadId, partBytes }`.
 * - `PUT /api/system/update/uploads/:id/parts/:index` `{ data }`: `{ received }`.
 * - `POST /api/system/update/uploads/:id/finish`: 202; the package is checked
 *   in the background (poll the status).
 * - `DELETE /api/system/update/uploads/:id`: stops an upload.
 * - `DELETE /api/system/update/pending`: removes the waiting update.
 * - `POST /api/system/update/install` `{ version }`: 202 (fresh entry).
 * - `POST /api/system/update/rollback` `{ version }`: 202 (fresh entry).
 *
 * Updates from GitHub (T-106, D-207), when a checker is set up:
 * - the status's `github`: the last check (`update-github.ts` `CheckState`),
 *   or `null` when checking is off or no update keys are set.
 * - `POST /api/system/update/check`: checks now (at most once a minute).
 * - `POST /api/system/update/git-check` (shared hosting's git pull, T-129):
 *   asks the update script to check at its next run; the status's
 *   `gitCheckRequestedAt` says when, until it has.
 * - `POST /api/system/update/git-check-now` (T-125a, D-431): asks GitHub at
 *   once for the newest commit on the branch the site follows (at most once
 *   a minute for the server: a second ask gets the kept answer); answers
 *   `{ gitCheckNow, fresh }`, and the status's `gitCheckNow` keeps it.
 * - `POST /api/system/update/download` `{ version }`: 202; the available
 *   release is downloaded and checked as an upload is (poll the status).
 * - `GET /api/system/update/notice`: `{ notice }`, the newer signed release
 *   for this system manager, or `null`. Nobody else may read it.
 * - `POST /api/system/update/notice/dismiss` `{ version }`: hides that
 *   version's notice for this person.
 *
 * Installing a waiting database update from the tab on shared hosting
 * (T-126, D-308; update-owner-handoff.ts), when the server is told where the
 * update script writes:
 * - the status's `dbUpdate`: `{ request, progress }`, the request waiting
 *   for the script (`mine` when this person made it) and what the last
 *   install from the tab did (with the backup's name).
 * - `POST /api/system/update/git-database` `{ commit, hostBackupConfirmed, skipBackup? }`
 *   (`skipBackup`, S-365: no backup by Oculus first; only with `hostBackupConfirmed`)
 *   (fresh entry): asks for the install of the held commit; answers a
 *   one-time `ticket` that only this browser gets.
 * - `POST /api/system/update/git-database/password` `{ ticket, owner,
 *   password }`: hands the owner's password to the update run waiting for
 *   it (never stored, logged or answered); `409 update_job_not_waiting`
 *   until the run is listening.
 * - the status's `dbUpdate.ownerRole`: the database owner's user name from
 *   `OCULUS_OWNER_ROLE` (S-263), or null, for the form to fill in; the tab
 *   still lets it be changed. The owner's password is never kept anywhere.
 * - `DELETE /api/system/update/git-database`: withdraws the request.
 *
 * The owner's sign-in saved on the server, as an option (S-598, D-557;
 * update-owner-saved.ts), off until a system manager saves it:
 * - the status's `dbUpdate.saved`: `{ owner, savedAt, mine, opens }` or
 *   null; never the password.
 * - `PUT /api/system/update/owner-sign-in` `{ owner, password }` (fresh
 *   entry): checked against the database as the owner, then saved sealed
 *   with the server's secret key.
 * - `DELETE /api/system/update/owner-sign-in`: forgets it (any system
 *   manager, no fresh entry needed).
 * - `POST /api/system/update/git-database` with `useSaved: true`: the
 *   install uses the saved sign-in; nothing more is sent from the tab, and
 *   the update job is started at once where the host lets it.
 *
 * Automatic updates (T-106b, D-208), when the updates folder and the check
 * are both set up: the status's `automatic` (settings and the last step),
 * the notice's `automatic` (the last automatic step for that version), and
 * `PUT /api/system/update/automatic` `{ enabled, windowStart, windowEnd }`
 * (fresh entry, as installing).
 */
import { issue, type UserId } from "@oculus/core";
import {
  insertOwnerSignInEvent,
  insertSystemEvent,
  type Queryable,
  type SecretKeyring,
} from "@oculus/db";
import type { PeopleContext, RecordService, ServiceContext, ServiceResult } from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  redactedError,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";
import {
  RUNNING_ROOT,
  UPDATE_BACKUP_ENV,
  UPDATE_DIR_ENV,
  UPDATE_KEYS_ENV,
  UPDATE_RESTART_ENV,
  UPLOAD_PART_BYTES,
  UpdateRefusal,
  type UpdateManager,
} from "./update-manager.js";
import { runningVersionOf, type UpdateChecker } from "./update-github.js";
import {
  readGitUpdateRequest,
  setUpdatesInstallThemselves,
  updatesInstallThemselves,
  readGitUpdateStatus,
  requestGitUpdateCheck,
} from "./update-git-status.js";
import type { AutomaticUpdates } from "./update-automatic.js";
// Types only: the module itself is loaded when first used (checkNowModule).
import type { GitHeadSource } from "./update-git-now.js";
/**
 * T-126's hand-over, loaded when first used: one-request mode starts every
 * request, and only the Updates tab needs it (D-273's start-up budget).
 */
const handoff = () => import("./update-owner-handoff.js");
/** S-330's courier, readable versions and install notice, loaded the same way. */
const courierModule = () => import("./update-courier.js");
const versionsModule = () => import("./update-versions.js");
/** S-598's saved owner sign-in, loaded the same way. */
const savedModule = () => import("./update-owner-saved.js");
/** T-125a's "Check now", loaded the same way. */
const checkNowModule = () => import("./update-git-now.js");

/** A run whose heartbeat has been silent this long has stopped partway (T-125b). */
export const STOPPED_MS = 5 * 60 * 1000;

export interface UpdateApiOptions {
  /** `undefined` when updates aren't set up: the status says how, every change answers 503. */
  readonly manager: UpdateManager | undefined;
  /** The running code's root, for the version when not set up (default `RUNNING_ROOT`). */
  readonly runningRoot?: string;
  /** Updates from GitHub (T-106); `undefined` when checking is off or no keys are set. */
  readonly checker?: UpdateChecker;
  /** Automatic updates (T-106b); only with a manager and a checker. */
  readonly automatic?: AutomaticUpdates;
  /**
   * Where shared hosting's update script writes its status
   * (`OCULUS_GIT_UPDATES_STATUS`, D-229); shown when there's no manager.
   */
  readonly gitStatusFile?: string;
  /**
   * Sends the day's email about a stopped update job, if it is due (T-127):
   * given on one-request hosting, where the background job that sends it is
   * the host's cron too and may have stopped with it (notification-updates.ts).
   */
  readonly emailJobStopped?: (statusFile: string) => Promise<unknown>;
  /**
   * Where "Check now" asks GitHub (T-125a): the update source's repository
   * (`OCULUS_UPDATE_SOURCE`, and its token for a private fork); absent when
   * checking is off.
   */
  readonly gitSource?: GitHeadSource;
  /**
   * The database owner's user name from the server's settings
   * (`OCULUS_OWNER_ROLE`, S-263): shown pre-filled on the Updates tab's
   * form. A user name only, never the password. A value that is not a
   * database user name is ignored.
   */
  readonly ownerRole?: string;
  /**
   * The server's secret keyring (`OCULUS_SECRET_KEY`): seals the owner's
   * sign-in when a system manager saves it (S-598, D-557). Without it the
   * option isn't offered.
   */
  readonly keyring?: SecretKeyring;
  /**
   * The site's own database setting (`OCULUS_DATABASE_URL`, the writer's):
   * the owner's connection string is made from it (only the user and
   * password change) to check a sign-in before it is saved.
   */
  readonly writerUrl?: string;
  /** Signs in as the owner once (tests replace it); default `checkOwnerConnection`. */
  readonly checkOwner?: (
    ownerUrl: string,
  ) => Promise<"ok" | "wrong_password" | "not_owner" | "unreachable">;
  /**
   * Starts the courier that holds the owner's password until the update job
   * listens (S-330, D-349); tests replace it. Default: a detached process.
   */
  /**
   * Starts the update job at once after "Update now" or "Check for updates
   * now" (T-125b, D-435): `true` when it started. Absent (turned off with
   * `OCULUS_UPDATE_START_NOW=off`, or in tests): the request waits for cron.
   */
  readonly startJobNow?: (statusFile: string) => Promise<boolean>;
  readonly startCourier?: (
    statusFile: string,
    message: { ticket: string; by: string; owner: string; password: string },
  ) => Promise<{
    readonly state: string;
    readonly reason: string | null;
    readonly startedAt: string;
  } | null>;
}

interface Shared {
  /** The change log (S-599). */
  readonly db: Queryable;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Strict base64: canonical, padded, at most `max` bytes. 400 otherwise. */
export function decodePart(text: unknown, max: number): Buffer {
  if (typeof text !== "string" || text.length % 4 !== 0 || !BASE64.test(text)) {
    throw new Refusal(400, "bad_body");
  }
  if ((text.length / 4) * 3 > max + 2) throw new Refusal(400, "bad_body");
  const data = Buffer.from(text, "base64");
  if (data.length > max || data.toString("base64") !== text) throw new Refusal(400, "bad_body");
  return data;
}

export function updateApiRoutes(options: UpdateApiOptions, shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;

  /**
   * The saved owner's sign-in in both logs (S-598; S-599, D-751): who and
   * what, never the user name or the password. A change log that can't be
   * written never undoes what was done: the server's log has the line.
   */
  async function noteOwnerSignIn(
    kind: "owner_sign_in_saved" | "owner_sign_in_used" | "owner_sign_in_forgotten",
    userId: string,
  ): Promise<void> {
    log({ event: "update_event", operation: kind, code: userId });
    try {
      await insertOwnerSignInEvent(shared.db, { actorId: userId as UserId, kind });
    } catch (error) {
      log({ event: "service_error", operation: "ownerSignInLog", ...redactedError(error) });
    }
  }

  const manager = options.manager;
  const checker = options.checker;
  const github = async () => (checker === undefined ? null : await checker.state());
  const automatic = options.automatic;
  const automaticStatus = async () => (automatic === undefined ? null : await automatic.status());

  function updateContext(request: OculusRequest, context: ServiceContext): PeopleContext {
    const token = request.cookies[OCULUS_COOKIES.session];
    if (token === undefined) throw new Refusal(401, "unauthenticated");
    return { ...context, sessionToken: token };
  }

  /** The service's answer: the person's ID, or the reply to send. */
  async function allowed(
    request: OculusRequest,
    reply: OculusReply,
    context: ServiceContext,
    fresh: boolean,
  ): Promise<{ readonly userId: string } | { readonly refusal: unknown }> {
    const result: ServiceResult<{ readonly userId: string }> = await service.authorizeSystemUpdate(
      updateContext(request, context),
      { fresh },
    );
    if (result.ok) return { userId: result.value.userId };
    const codes = new Set(result.issues.map((i) => i.code));
    if (codes.has("reauthentication_required")) throw new Refusal(403, "reauthentication_required");
    if (codes.has("no_session")) throw new Refusal(401, "unauthenticated");
    return { refusal: refused(result, reply, log) };
  }

  function configured(): UpdateManager {
    if (manager === undefined) throw new Refusal(503, "updates_not_configured");
    return manager;
  }

  /** An `UpdateRefusal` becomes its status and code, with its fixed message as an issue. */
  async function answer(reply: OculusReply, work: () => Promise<unknown>): Promise<unknown> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof UpdateRefusal) {
        reply.status(error.status);
        return { error: error.code, issues: [issue([], error.code, error.message)] };
      }
      log({ event: "service_error", operation: "update", name: "update_failed" });
      throw new Refusal(500, "internal_error");
    }
  }

  /** A JSON body with only `keys`; the 422 reply when it has others. */
  function body(
    request: OculusRequest,
    reply: OculusReply,
    keys: readonly string[],
  ): { readonly value: Readonly<Record<string, unknown>> } | { readonly refusal: unknown } {
    if (request.body === undefined && keys.length === 0) return { value: {} };
    const value = objectBody(request);
    const extra = onlyKeys(value, keys, reply);
    return extra === undefined ? { value } : { refusal: extra };
  }

  const uploadId = (request: OculusRequest): string => request.params.id ?? "";

  /** The tab's view of an install from the admin (T-126): never the ticket or its hash. */
  async function dbUpdateStatus(file: string, userId: string) {
    const h = await handoff();
    const waiting = await h.readDbUpdateRequest(file);
    const ownerRole = options.ownerRole?.trim();
    return {
      // The saved owner user name, to pre-fill the form (S-263); null when
      // none is set or it isn't a database user name. Never a password.
      ownerRole: ownerRole !== undefined && h.OWNER_ROLE.test(ownerRole) ? ownerRole : null,
      request:
        waiting === null
          ? null
          : {
              at: waiting.at,
              expiresAt: waiting.expiresAt,
              commit: waiting.commit,
              hostBackupConfirmed: waiting.hostBackupConfirmed,
              mine: waiting.by === userId,
            },
      progress: await shownProgress(file),
      courier: await shownCourier(file, waiting?.commit ?? null),
      saved: await shownSaved(file, userId),
      // Whether the option to save the owner's sign-in is offered (S-598).
      canSave: options.keyring !== undefined && options.writerUrl !== undefined,
    };
  }

  /**
   * The owner's sign-in saved on the server (S-598): who saved it and when,
   * and whether it still opens with this server's key. Never the password.
   */
  async function shownSaved(file: string, userId: string) {
    const m = await savedModule();
    const info = await m.readSavedOwner(file);
    if (info === null) return null;
    const keyring = options.keyring;
    const opens = keyring !== undefined && (await m.openSavedOwner(file, keyring)) !== null;
    return { owner: info.owner, savedAt: info.savedAt, mine: info.savedBy === userId, opens };
  }

  /**
   * The courier holding the owner's password for the job (S-330): only while
   * it is for the request waiting (or just ended), never anything secret.
   */
  async function shownCourier(file: string, commit: string | null) {
    const c = await (await courierModule()).readCourierState(file);
    if (c === null || c.state === "unavailable") return null;
    // An old courier's word is only news while it is recent.
    if (c.state !== "holding" && Date.now() - Date.parse(c.at) > 60 * 60 * 1000) return null;
    if (c.state === "holding" && c.commit !== commit) return null;
    return { state: c.state, at: c.at, startedAt: c.startedAt, reason: c.reason, stale: c.stale };
  }

  /**
   * The progress, with `stale` when a run says it is still working but is
   * older than the update lock's two hours: it died without saying so (killed,
   * or the host stopped it), so the tab offers the install again.
   */
  async function shownProgress(file: string) {
    const h = await handoff();
    const p = await h.readDbUpdateProgress(file);
    if (p === null) return null;
    const working = ["waiting_for_password", "building", "backing_up", "migrating", "switching"];
    const busy = working.includes(p.state);
    const lastSign = Math.max(
      Date.parse(p.at),
      p.heartbeatAt === null ? 0 : Date.parse(p.heartbeatAt),
    );
    return {
      ...p,
      stale: busy && Date.now() - Date.parse(p.at) > 2 * 60 * 60 * 1000,
      // S-330: a run that keeps a heartbeat (it lists its steps) but hasn't
      // touched the file for 90 seconds may have stopped; the tab says so.
      quiet: busy && p.steps.length > 0 && Date.now() - lastSign > 90_000,
      // T-125b: quiet for 5 minutes (twenty heartbeats missed), it has
      // stopped partway (the host ended it): the site stays on its version,
      // and the next run takes over its lock.
      stopped: busy && p.steps.length > 0 && Date.now() - lastSign > STOPPED_MS,
    };
  }

  function gitFile(): string {
    if (options.gitStatusFile === undefined || manager !== undefined) {
      throw new Refusal(503, "update_check_off");
    }
    return options.gitStatusFile;
  }

  /** The handoff's refusals, as the tab shows them (never echoing the password). */
  const HANDOFF_REFUSALS: Readonly<Record<string, readonly [number, string]>> = {
    ticket: [403, "update_ticket_invalid"],
    wrong_password: [422, "owner_password_wrong"],
    not_owner: [422, "not_database_owner"],
    unreachable: [503, "database_unreachable"],
    bad_message: [400, "bad_body"],
    busy: [409, "update_job_busy"],
    too_many_tries: [409, "too_many_tries"],
  };

  return [
    {
      method: "GET",
      path: "/api/system/update",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        if (manager === undefined) {
          const asked =
            options.gitStatusFile === undefined
              ? null
              : await readGitUpdateRequest(options.gitStatusFile);
          return {
            configured: false,
            // Shown only: a copy run from the repository (shared hosting's git
            // pull, the desktop) says its package.json version, as the GitHub
            // check does (D-209), instead of "a development build" (D-229).
            runningVersion: await runningVersionOf(options.runningRoot ?? RUNNING_ROOT),
            variables: [UPDATE_DIR_ENV, UPDATE_KEYS_ENV, UPDATE_RESTART_ENV, UPDATE_BACKUP_ENV],
            github: await github(),
            gitUpdates:
              options.gitStatusFile === undefined
                ? null
                : await readGitUpdateStatus(options.gitStatusFile),
            // "Check for updates" (`gitCheckOnly`) or Update, not taken by the job yet.
            gitCheckRequestedAt: asked?.at ?? null,
            gitCheckOnly: asked?.check ?? false,
            // S-3130: whether updates install by themselves, and the last ones.
            gitAutomatic:
              options.gitStatusFile === undefined
                ? null
                : await updatesInstallThemselves(options.gitStatusFile),
            gitHistory:
              options.gitStatusFile === undefined
                ? null
                : ((await (await versionsModule()).readUpdateHistory(options.gitStatusFile))
                    ?.updates ?? []),
            // The last "Check now" (T-125a).
            gitCheckNow:
              options.gitStatusFile === undefined
                ? null
                : await (await checkNowModule()).readGitCheckNow(options.gitStatusFile),
            dbUpdate:
              options.gitStatusFile === undefined
                ? null
                : await dbUpdateStatus(options.gitStatusFile, who.userId),
            // Readable versions and what the update brings (S-330).
            gitVersions:
              options.gitStatusFile === undefined
                ? null
                : await (await versionsModule()).readUpdateVersions(options.gitStatusFile),
          };
        }
        return answer(reply, async () => ({
          ...(await manager.status()),
          github: await github(),
          automatic: await automaticStatus(),
        }));
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/check",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, []);
        if ("refusal" in read) return read.refusal;
        if (checker === undefined) throw new Refusal(503, "update_check_off");
        return answer(reply, async () => ({ github: await checker.checkNow() }));
      }),
    },
    {
      // "Check for updates now" on shared hosting (T-129): leaves a request
      // the update script takes at its next run (cron, every 5 minutes).
      method: "POST",
      path: "/api/system/update/git-check",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["backup", "check"]);
        if ("refusal" in read) return read.refusal;
        // Only looks, installing nothing (S-3130).
        const check = read.value.check ?? false;
        // Install asks whether to back up first (S-365): for an update with
        // no database changes, the job then backs up before switching.
        const backup = read.value.backup ?? false;
        if (typeof backup !== "boolean" || typeof check !== "boolean") {
          throw new Refusal(400, "bad_body");
        }
        const file = options.gitStatusFile;
        if (file === undefined) throw new Refusal(503, "update_check_off");
        const gitCheckRequestedAt = await requestGitUpdateCheck(file, Date.now(), {
          backup,
          check,
        });
        // Started at once where the host lets it (T-125b); cron takes it otherwise.
        const startedNow =
          options.startJobNow === undefined
            ? false
            : await options.startJobNow(file).catch(() => false);
        return { gitCheckRequestedAt, startedNow };
      }),
    },
    {
      // Updates install by themselves, or every one waits for a person (S-3130).
      method: "PUT",
      path: "/api/system/update/git-automatic",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        // Turning them on or off needs the password and a fresh code (D-084).
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["enabled"]);
        if ("refusal" in read) return read.refusal;
        const { enabled } = read.value;
        if (typeof enabled !== "boolean") throw new Refusal(400, "bad_body");
        const file = gitFile();
        await setUpdatesInstallThemselves(file, enabled);
        try {
          await insertSystemEvent(shared.db, {
            actorId: who.userId as UserId,
            kind: enabled ? "automatic_updates_on" : "automatic_updates_off",
          });
        } catch (error) {
          log({ event: "service_error", operation: "updateChoiceLog", ...redactedError(error) });
        }
        return { gitAutomatic: enabled };
      }),
    },
    {
      // "Check now" (T-125a, D-431): GitHub asked at once, once a minute at most.
      method: "POST",
      path: "/api/system/update/git-check-now",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const file = options.gitStatusFile;
        const source = options.gitSource;
        if (file === undefined || source === undefined) throw new Refusal(503, "update_check_off");
        const answer = await (await checkNowModule()).checkGitNow(file, source);
        return { gitCheckNow: answer.check, fresh: answer.fresh };
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/git-database",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        // Signed in again with the password and two-step code (T-126).
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, [
          "commit",
          "hostBackupConfirmed",
          "skipBackup",
          "useSaved",
        ]);
        if ("refusal" in read) return read.refusal;
        const file = gitFile();
        const h = await handoff();
        const { commit, hostBackupConfirmed } = read.value;
        // Install asks whether to back up first (S-365): no backup only with
        // the host's own, confirmed.
        const skipBackup = read.value.skipBackup ?? false;
        // The owner's sign-in saved on the server (S-598).
        const useSaved = read.value.useSaved ?? false;
        if (
          typeof commit !== "string" ||
          typeof hostBackupConfirmed !== "boolean" ||
          typeof skipBackup !== "boolean" ||
          typeof useSaved !== "boolean"
        ) {
          throw new Refusal(400, "bad_body");
        }
        if (useSaved) {
          const keyring = options.keyring;
          const opened =
            keyring === undefined
              ? null
              : await (await savedModule()).openSavedOwner(file, keyring);
          if (opened === null) throw new Refusal(409, "owner_sign_in_not_saved");
        }
        if (skipBackup && !hostBackupConfirmed) throw new Refusal(400, "host_backup_needed");
        const git = await readGitUpdateStatus(file);
        // Held, or an install of it failed (the person may ask again at once).
        const waiting = git.state === "held" || (git.state === "failed" && git.migrations > 0);
        if (!waiting || git.latest !== commit) {
          throw new Refusal(409, "no_database_update_waiting");
        }
        const asked = await h.writeDbUpdateRequest(file, {
          by: who.userId,
          commit,
          hostBackupConfirmed,
          skipBackup,
          useSaved,
        });
        if (!useSaved) return { ticket: asked.ticket, at: asked.at, expiresAt: asked.expiresAt };
        await noteOwnerSignIn("owner_sign_in_used", who.userId);
        // Nothing more comes from the tab: start the job now where the host
        // lets it (T-125b); cron takes it within 5 minutes otherwise.
        const startedNow =
          options.startJobNow === undefined
            ? false
            : await options.startJobNow(file).catch(() => false);
        return {
          ticket: asked.ticket,
          at: asked.at,
          expiresAt: asked.expiresAt,
          useSaved: true,
          startedNow,
        };
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/git-database/password",
      handler: signedIn("credentials", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["ticket", "owner", "password"]);
        if ("refusal" in read) return read.refusal;
        const file = gitFile();
        const h = await handoff();
        const { ticket, owner, password } = read.value;
        if (typeof owner !== "string" || !h.OWNER_ROLE.test(owner)) {
          throw new Refusal(422, "owner_role_invalid");
        }
        if (!h.passwordAcceptable(password)) throw new Refusal(422, "owner_password_invalid");
        const waiting = await h.readDbUpdateRequest(file);
        if (waiting === null) throw new Refusal(409, "no_database_update_request");
        if (!h.ticketMatches(waiting, ticket, who.userId)) {
          throw new Refusal(403, "update_ticket_invalid");
        }
        const message = { ticket: ticket as string, by: who.userId, owner, password };
        const answered = await h.deliverOwnerPassword(file, message);
        if (answered !== "not_waiting") {
          if (answered.ok) return { accepted: true };
          const [status, code] = HANDOFF_REFUSALS[answered.reason] ?? [500, "internal_error"];
          throw new Refusal(status, code);
        }
        // The job isn't listening yet (it starts within 5 minutes): a courier
        // holds the password in memory until it is (S-330, D-349), so the
        // person may leave the page. One courier per request.
        const c = await courierModule();
        const live = await c.readCourierState(file);
        const mine = live?.request === c.requestKey(waiting.ticketHash) ? live : null;
        if (mine?.state === "holding" && !mine.stale) {
          throw new Refusal(409, "update_password_held");
        }
        // A courier couldn't be started for this request: not again (the
        // browser keeps offering, and the tab says to keep the page open).
        if (mine?.state === "unavailable") throw new Refusal(409, "update_job_not_waiting");
        const started = await (options.startCourier ?? c.startCourier)(file, message);
        if (started === null) throw new Refusal(409, "update_job_not_waiting");
        if (started.state === "holding") {
          reply.status(202);
          return { accepted: false, held: true, courierStartedAt: started.startedAt };
        }
        if (started.state === "delivered") return { accepted: true };
        if (started.state === "refused") {
          const [status, code] = HANDOFF_REFUSALS[started.reason ?? ""] ?? [500, "internal_error"];
          throw new Refusal(status, code);
        }
        throw new Refusal(409, "no_database_update_request");
      }),
    },
    {
      // Saves the owner's sign-in on the server (S-598, D-557): signed in
      // again, checked against the database as the owner, then sealed.
      method: "PUT",
      path: "/api/system/update/owner-sign-in",
      handler: signedIn("credentials", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["owner", "password"]);
        if ("refusal" in read) return read.refusal;
        const file = gitFile();
        const keyring = options.keyring;
        const writerUrl = options.writerUrl;
        if (keyring === undefined || writerUrl === undefined) {
          throw new Refusal(503, "owner_sign_in_unavailable");
        }
        const h = await handoff();
        const { owner, password } = read.value;
        if (typeof owner !== "string" || !h.OWNER_ROLE.test(owner)) {
          throw new Refusal(422, "owner_role_invalid");
        }
        if (!h.passwordAcceptable(password)) throw new Refusal(422, "owner_password_invalid");
        const m = await savedModule();
        // At most 5 wrong owner passwords, then an hour's wait (S-598's
        // review): the save is never a way to guess the owner's password.
        if (await m.saveLocked(file)) throw new Refusal(429, "too_many_tries");
        let checked: "ok" | "wrong_password" | "not_owner" | "unreachable";
        try {
          const ownerUrl = h.ownerUrlFrom(writerUrl, owner, password);
          checked = await (
            options.checkOwner ??
            (async (url: string) =>
              (await import("@oculus/db/owner-check")).checkOwnerConnection(url))
          )(ownerUrl);
        } catch {
          checked = "unreachable";
        }
        if (checked !== "ok") {
          if (checked !== "unreachable") await m.countWrongSave(file);
          log({ event: "update_event", operation: "owner_sign_in_refused", code: who.userId });
          const [status, code] = HANDOFF_REFUSALS[checked] ?? [500, "internal_error"];
          throw new Refusal(status, code);
        }
        await m.clearWrongSaves(file);
        const saved = await m.saveOwnerSignIn(file, keyring, {
          owner,
          password,
          by: who.userId,
        });
        await noteOwnerSignIn("owner_sign_in_saved", who.userId);
        return { saved: { owner: saved.owner, savedAt: saved.savedAt, mine: true, opens: true } };
      }),
    },
    {
      // Forgets the saved owner's sign-in (S-598): any system manager, no
      // fresh entry (forgetting only lowers the risk).
      method: "DELETE",
      path: "/api/system/update/owner-sign-in",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const had = await (await savedModule()).forgetOwnerSignIn(gitFile());
        if (had) await noteOwnerSignIn("owner_sign_in_forgotten", who.userId);
        return { forgotten: true };
      }),
    },
    {
      method: "DELETE",
      path: "/api/system/update/git-database",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, []);
        if ("refusal" in read) return read.refusal;
        await (await handoff()).cancelDbUpdateRequest(gitFile());
        return { withdrawn: true };
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/download",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["version"]);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        if (checker === undefined) throw new Refusal(503, "update_check_off");
        return answer(reply, async () => {
          await checker.startDownload(m, read.value.version);
          reply.status(202);
          return { ...(await m.status()), github: await github() };
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/system/update/automatic",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        // Turning automatic updates on or off needs the password and a fresh code (D-084).
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["enabled", "windowStart", "windowEnd"]);
        if ("refusal" in read) return read.refusal;
        if (automatic === undefined) throw new Refusal(503, "automatic_updates_unavailable");
        return answer(reply, async () => ({
          automatic: await automatic.set(who.userId, read.value),
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/system/update/notice",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        // A finished install from the Updates tab, until each system
        // manager closes it (S-330): shared hosting's updates by git pull.
        const install =
          options.gitStatusFile === undefined || manager !== undefined
            ? null
            : await (await versionsModule()).installNotice(options.gitStatusFile, who.userId);
        const extra = install === null ? {} : { install };
        if (checker === undefined) return { notice: null, ...extra };
        return answer(reply, async () => {
          const notice = await checker.notice(who.userId);
          if (notice === null) return { notice: null, ...extra };
          const pending = manager === undefined ? null : (await manager.status()).pending;
          return {
            notice: {
              ...notice,
              downloaded: pending?.version === notice.version,
              // Whether the downloaded package itself changes the database (D-207's review).
              ...(pending?.version === notice.version
                ? { changesDatabase: pending.newMigrations.length > 0 }
                : {}),
              automatic: automatic === undefined ? null : await automatic.lastFor(notice.version),
            },
            ...extra,
          };
        });
      }),
    },
    {
      // Closes the notice of a finished install for this person (S-330).
      method: "POST",
      path: "/api/system/update/notice/install-seen",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["at"]);
        if ("refusal" in read) return read.refusal;
        const { at } = read.value;
        if (typeof at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(at)) {
          throw new Refusal(400, "bad_body");
        }
        const file = gitFile();
        await (await versionsModule()).markInstallSeen(file, who.userId, at);
        return { seen: true };
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/notice/dismiss",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["version"]);
        if ("refusal" in read) return read.refusal;
        if (checker === undefined) throw new Refusal(503, "update_check_off");
        return answer(reply, async () => {
          await checker.dismiss(who.userId, read.value.version);
          return { dismissed: true };
        });
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/uploads",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["size"]);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        return answer(reply, async () => {
          const started = await m.startUpload(read.value.size);
          reply.status(201);
          return started;
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/system/update/uploads/:id/parts/:index",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["data"]);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        const indexText = request.params.index ?? "";
        if (!/^(0|[1-9][0-9]{0,5})$/.test(indexText)) throw new Refusal(404, "not_found");
        const data = decodePart(read.value.data, UPLOAD_PART_BYTES);
        return answer(reply, () => m.addPart(uploadId(request), Number(indexText), data));
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/uploads/:id/finish",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, []);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        return answer(reply, async () => {
          m.finishUpload(uploadId(request));
          reply.status(202);
          return m.status();
        });
      }),
    },
    {
      method: "DELETE",
      path: "/api/system/update/uploads/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const m = configured();
        return answer(reply, async () => {
          await m.cancelUpload(uploadId(request));
          return { cancelled: true };
        });
      }),
    },
    {
      method: "DELETE",
      path: "/api/system/update/pending",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, false);
        if ("refusal" in who) return who.refusal;
        const m = configured();
        return answer(reply, async () => {
          await m.discardPending();
          return m.status();
        });
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/install",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["version"]);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        return answer(reply, async () => {
          m.startInstall(read.value.version, who.userId);
          reply.status(202);
          return m.status();
        });
      }),
    },
    {
      method: "POST",
      path: "/api/system/update/rollback",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const who = await allowed(request, reply, context, true);
        if ("refusal" in who) return who.refusal;
        const read = body(request, reply, ["version"]);
        if ("refusal" in read) return read.refusal;
        const m = configured();
        return answer(reply, async () => {
          m.startRollback(read.value.version, who.userId);
          reply.status(202);
          return m.status();
        });
      }),
    },
  ];
}
