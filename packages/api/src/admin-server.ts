/**
 * The admin's server as one piece (T-045, D-081): the staff API (D-079),
 * the sign-in routes (sign-in-api.ts) and the built admin (admin-files.ts)
 * on the Fastify server of D-051/D-058, with the startup checks D-068 and
 * D-077 ask for. `buildAdminServer` **refuses to start** (throws, naming the
 * variable but never its value) when:
 *
 * - `OCULUS_SECRET_KEY` is missing, malformed or weak (`loadSecretKeyring`,
 *   D-077): two-step sign-in can't work without it;
 * - in production, the client address can't be told apart: no
 *   `OCULUS_TRUSTED_PROXY` is set and `OCULUS_CLIENT_ADDRESS` isn't
 *   `direct` (D-068: behind a proxy not configured as trusted, every client
 *   has the proxy's address and shares one throttle counter, so 20 wrong
 *   passwords by anyone make everyone wait). In development (`NODE_ENV`
 *   `development` or `test`) the server runs on localhost, where one
 *   address is expected;
 * - no mail sender can be made (`mailerFromEnv`, mail.ts, D-085): in
 *   production SMTP must be configured (`OCULUS_SMTP_HOST`,
 *   `OCULUS_MAIL_FROM`, `OCULUS_ADMIN_ORIGIN`) and the development
 *   sender's variables must not be set. In development without SMTP, the
 *   development sender logs only the message's kind, never the token or
 *   the address (D-068's secrecy rule). A `mailer` or `deliverReset` passed
 *   in is used as it is;
 * - `OCULUS_ADMIN_ORIGIN` is set but isn't one of `OCULUS_ORIGINS`, or the
 *   admin build can't be read; in production, it isn't set (T-050a, D-090:
 *   the staff API is then answered on the admin's host only);
 * - `OCULUS_PUBLIC_SITES` is wrong (public-sites.ts), names a site that
 *   doesn't exist, or is set without a public reader connection
 *   (`publicDb`); or that connection, whenever one is given, could read more
 *   than the public read path (`checkPublicReaderConnection`, D-080);
 * - `OCULUS_FILES_DIR` (M-002, D-086) is missing, not an absolute path, or
 *   not an existing writable directory, or the caps `OCULUS_FILE_MAX_MIB`
 *   (default 2048) or `OCULUS_FILES_TOTAL_MAX_MIB` (per organization,
 *   default 20480) or the free-space floor `OCULUS_FILES_MIN_FREE_MIB`
 *   (default: 5% of the disk or 2 GiB, whichever is smaller) aren't whole
 *   numbers in range, or `OCULUS_FILES_AUTO_PURGE` is anything but `on` or
 *   `off`. Stale temporary files are swept at startup and every 15
 *   minutes. Removed files are purged only by a system manager's button or
 *   `npm run files:purge`, unless `OCULUS_FILES_AUTO_PURGE=on` (default
 *   off), which runs one purge step every 25 hours (S-052: a day and an
 *   hour, so a second step due a day after the first is never just missed);
 * - `OCULUS_PUBLIC_DOWNLOADS_PER_ADDRESS` (D-182: files one client address
 *   may be downloading from the public sites at once, default 8) isn't a
 *   whole number from 1 to 256;
 * - the database carries the mark of a restore that didn't finish
 *   (S-094a, D-183; `restoreUnfinished`): sign-ins and reset links from the
 *   backup may still work in it;
 * - `OCULUS_PUBLIC_DOWNLOADS_TOTAL` (S-101b: files being downloaded from the
 *   public sites at once, whatever their address, default 64) isn't a whole
 *   number from 1 to 4096;
 * - the virus scanner's settings (`OCULUS_CLAMD_*`, file-scanning.ts,
 *   S-040, D-113) are malformed. None set is fine: files are then
 *   `not_scanned` and served as before; in production that is logged as a
 *   `startup_warning` (`files_not_scanned`) and said in plain words on
 *   standard error (`SCANNING_OFF_WARNING`; John, 2026-11-30, S-040b: warn
 *   and keep running, never refuse to start), and a scanner set up but not
 *   answering as `clamd_unreachable` (it is tried again by the queue).
 *
 * Once built, it also runs the background jobs every install needs (S-063),
 * stopped when the server closes: the cleanup of ended sessions, old
 * counters and reset links (cleanup-runner.ts, hourly) and the two-step
 * alert notices (alert-notices.ts, every minute, through the mailer; only
 * when SMTP is set up, since the development sender tells no one). `housekeeping: false` turns both off (tests). The desktop
 * launcher and `npm run admin` both start the server here, so both run them.
 *
 * It warns loudly (a `startup_warning` log record) when the database
 * server's `log_parameter_max_length_on_error` is above 0, since pg's
 * error `where` then carries bound values (D-068); Oculus's own logs never
 * write `where` (`redactedError`), but the database's own log would.
 *
 * Production is anything but `NODE_ENV=development` or `test`, so a missing
 * `NODE_ENV` gets the strict checks.
 */
import { UsageCounter } from "./usage-counter.js";
import { cardCopiesDir, clearCardCopies, savedPagesState, setSavedPages } from "./static-cache.js";
import { authorityLookupsEnabled } from "./authority-lookup-api.js";
import { OCULUS_COOKIES, readOculusCookie } from "./cookies.js";
import { PATH_SITE_HOST_SUFFIX, pathSiteSettings } from "./path-sites.js";
import type { ToolSetting } from "./assistant-tools.js";
import { createAgent, type ClaudeTransport } from "./assistant-agent.js";
import { createProblemRecorder, errorFacts, framesOf, jobProblemLogger } from "./problems.js";
import { fileURLToPath } from "node:url";
import { accessSync, constants as fsConstants, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  databaseIdentity,
  hostCheckDue,
  hostWriterCreateFrom,
  loadSecretKeyring,
  RESTORE_UNFINISHED_MESSAGE,
  sealKeyFor,
  readHostChecks,
  readPublicRecord,
  readTheme,
  restoreUnfinished,
  visitorReads,
  saveHostChecks,
  sql,
  type Database,
  type EnrolmentDelivery,
  type InvitationDelivery,
  type PasswordResetDelivery,
  type SavedHostCheck,
  languageOfAddress,
  millisecondsSincePurge,
} from "@oculus/db";
import {
  AUTOMATIC_PURGE_EVERY_MS,
  clamdScanner,
  createService,
  createChosenRenderer,
  createInProcessRenderer,
  createThumbnailRenderer,
  makeWantedThumbnails,
  type ImageWork,
  type ThumbnailRenderer,
  FILE_LEASE_RENEW_MS,
  pingClamd,
  openFileStore,
  type FileStore,
  type FileStoreProblem,
} from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { ADMIN_ORIGIN_ENV, loadAdminFiles, type AdminFiles } from "./admin-files.js";
import { EditorPasses } from "./editor-bar.js";
import type { PublicShowing } from "./themes-api.js";
import type { RecordId } from "@oculus/core";
import { FormSeal } from "./deed-form-page.js";
import { SubmissionSeal } from "./site-form-page.js";
import { startAlertNotices, type AlertNoticeRunner } from "./alert-notices.js";
import type { UpdateJobNoticeRunner } from "./update-job-notice.js";
import type { FixityAlertRunner } from "./fixity-alerts.js";
import type { ItemMessageAlertRunner } from "./item-message-alerts.js";
import { startCleanup } from "./cleanup-runner.js";
import { backupPlace, startBackupJob, type BackupJob } from "./scheduled-backups.js";
import { partBytesFor } from "./backups-api.js";
import { scannerFromEnv } from "./file-scanning.js";
import { originsFromEnv } from "./origin.js";
import { isProduction } from "./environment.js";
import { mailerFromEnv, type Mailer } from "./mail.js";
import type { SystemManagerNotice } from "./people-api.js";
import { trustedProxyFromEnv } from "./proxy.js";
import {
  OAI_ADMIN_EMAIL_ENV,
  OAI_KEEP_NAMES_ENV,
  oaiAdminEmail,
  oaiKeepNames,
  oaiPmhRoutes,
} from "./oai-pmh.js";
import {
  PUBLIC_POOL_SIZE,
  ApiKeyBook,
  publicApiRoutes,
  publicDownloadsFromEnv,
  publicDownloadsTotalFromEnv,
  ReadSlots,
  SlowReads,
} from "./public-api.js";
import { MAX_LOOK_CACHE_MS, PUBLIC_LOOK_CACHE_MS, publicPages } from "./public-pages.js";
import {
  DEFAULT_RATE_LIMITS,
  SessionRateLimiter,
  databaseCounts,
  type RateBucket,
} from "./rate-limit.js";
import { PublicSubjects, publicSubjectsRoutes } from "./public-subjects.js";
import {
  PUBLIC_DATABASE_URL_ENV,
  checkPublicSites,
  publicOriginKey,
  publicOriginsBySite,
  publicSitesFromEnv,
  type PublicSite,
} from "./public-sites.js";
import { Refusal } from "./errors.js";
import type { OculusRoute } from "./routes.js";
import { UPLOAD_TIMEOUTS, buildServer, type ServerOptions } from "./server.js";
import { signInRoutes, type SignInApiOptions } from "./sign-in-api.js";
import {
  redactedError,
  serviceErrorLogger,
  staffApiRoutes,
  type ApiLogRecord,
} from "./staff-api.js";
import { automaticChangeLog, updateChangeLog } from "./update-change-log.js";
import { AutomaticUpdates } from "./update-automatic.js";
import {
  GIT_UPDATES_STATUS_ENV,
  gitUpdateSelfCheck,
  readGitUpdateStatus,
} from "./update-git-status.js";
import {
  HEALTHY_START_MS,
  RUNNING_ROOT,
  updateManagerFromEnv,
  updateKeysFromEnv,
  type UpdateManager,
} from "./update-manager.js";
import {
  githubSourceFromEnv,
  runningVersionOf,
  updateCheckerFromEnv,
  type UpdateChecker,
} from "./update-github.js";
import type { DirectoryReader } from "./directory.js";
import { phpUploadBytes, type PhpLimits } from "./php-limits.js";
import { runDownloadJob } from "./connector-uploads.js";
import { DownloadQueue, downloadQueueDir, startDownloadWorker } from "./download-queue.js";
import {
  hostSelfCheck,
  jobsProbe,
  liveJobsOver,
  alwaysOnProbe,
  uploadsProbe,
  IMAGES_IN_PROCESS,
  imageWorkFromEnv,
  runHostCheck,
  type HostProbe,
  type ServingMode,
} from "./host-check.js";
import { DEFAULT_ZIP_LIMITS } from "./update-zip.js";

export { isProduction };

export const CLIENT_ADDRESS_ENV = "OCULUS_CLIENT_ADDRESS";
export const FILES_DIR_ENV = "OCULUS_FILES_DIR";
export const FILE_MAX_ENV = "OCULUS_FILE_MAX_MIB";
export const FILES_TOTAL_MAX_ENV = "OCULUS_FILES_TOTAL_MAX_MIB";
export const FILES_MIN_FREE_ENV = "OCULUS_FILES_MIN_FREE_MIB";
/** `on` runs one purge step every 25 hours (S-052); default `off`: nothing purges on a timer. */
export const FILES_AUTO_PURGE_ENV = "OCULUS_FILES_AUTO_PURGE";

/** How long the public pages keep a site's look, in milliseconds (S-113). */
export const PUBLIC_LOOK_CACHE_ENV = "OCULUS_PUBLIC_LOOK_CACHE_MS";

/**
 * `OCULUS_PUBLIC_LOOK_CACHE_MS`: how long a site's look answers the public
 * requests that follow one read of it (`PUBLIC_LOOK_CACHE_MS`, two seconds,
 * when unset; 0 reads it every time; at most `MAX_LOOK_CACHE_MS`). A theme,
 * logo or site name change shows on the public site within this long.
 * Anything else refuses to start, naming the variable.
 */
export interface ImportFolder {
  /** The folder, when it may be used. */
  readonly dir?: string;
  /** Why it may not: it is in the files folder, or holds it. */
  readonly problem?: "in_files";
}

/** A path with its links followed; what doesn't exist yet stays as written. */
function realPath(path: string): string {
  let at = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(at), ...rest);
    } catch {
      const up = dirname(at);
      if (up === at) return resolve(path);
      rest.unshift(relative(up, at));
      at = up;
    }
  }
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Folders a web server may hand out as they are: an import's files are never put in one. */
const WEB_FOLDERS = new Set(["public_html", "www", "htdocs", "httpdocs", "wwwroot"]);

/**
 * An import's folder when none is set: `<files folder>-imports/omeka` or
 * `/newspapers`. Beside the files folder, so it is on the same disk, apart
 * from it, and never another install's. The import makes it when first
 * opened. None when the files folder is in a website's own folder, or
 * nothing can be made beside it: the screen then says what to set.
 */
function ownImportFolder(
  env: Readonly<Record<string, string | undefined>>,
  name: "OCULUS_OMEKA_DIR" | "OCULUS_NEWSPAPER_DIR",
): string | undefined {
  const files = (env.OCULUS_FILES_DIR ?? "").trim();
  if (files === "" || !isAbsolute(files)) return undefined;
  const at = resolve(files);
  // The top of a disk has nothing beside it.
  if (dirname(at) === at) return undefined;
  if (
    realPath(at)
      .split(/[\\/]+/)
      .some((part) => WEB_FOLDERS.has(part))
  )
    return undefined;
  if (at.split(/[\\/]+/).some((part) => WEB_FOLDERS.has(part))) return undefined;
  const parent = `${at}-imports`;
  const dir = join(parent, name === "OCULUS_OMEKA_DIR" ? "omeka" : "newspapers");
  for (const place of [dir, parent, dirname(at)]) {
    try {
      accessSync(place, fsConstants.W_OK | fsConstants.X_OK);
      return dir;
    } catch (error) {
      // Not made yet: the one above it decides.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return undefined;
    }
  }
  return undefined;
}

/**
 * The folder an import reads from, as a variable names it: absolute, and
 * apart from the files folder (S-602). One in the files folder, or holding
 * it, is refused: every file there is Oculus's own, named by its content,
 * and the clean-up and the checks walk it. Compared with links followed, as
 * far as the paths exist.
 *
 * Unset, Oculus takes one of its own beside the files folder (S-3420, John,
 * 2026-12-30: no one should have to set it): `ownImportFolder`.
 */
export function importFolderFrom(
  env: Readonly<Record<string, string | undefined>>,
  name: "OCULUS_OMEKA_DIR" | "OCULUS_NEWSPAPER_DIR",
): ImportFolder {
  const set = (env[name] ?? "").trim();
  const dir = set === "" ? ownImportFolder(env, name) : set;
  if (dir === undefined || !isAbsolute(dir)) return {};
  const files = (env.OCULUS_FILES_DIR ?? "").trim();
  if (files !== "" && isAbsolute(files)) {
    const [a, b] = [realPath(files), realPath(dir)];
    if (inside(a, b) || inside(b, a)) return { problem: "in_files" };
  }
  return { dir };
}

/**
 * The Omeka S import's folder (T-099b, D-528): `OCULUS_OMEKA_DIR`, an
 * absolute path outside the files folder; relative or in it (S-602), the
 * import isn't offered; unset, one beside the files folder (S-3420).
 */
export function omekaDirFrom(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  return importFolderFrom(env, "OCULUS_OMEKA_DIR").dir;
}

/**
 * The newspaper batch import's folder (T-118b2, D-614): `OCULUS_NEWSPAPER_DIR`,
 * an absolute path outside the files folder; relative or in it (S-602), the
 * import isn't offered; unset, one beside the files folder (S-3420).
 */
export function newspaperDirFrom(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  return importFolderFrom(env, "OCULUS_NEWSPAPER_DIR").dir;
}

export function lookCacheFromEnv(env: Readonly<Record<string, string | undefined>>): number {
  const value = env[PUBLIC_LOOK_CACHE_ENV]?.trim() ?? "";
  if (value === "") return PUBLIC_LOOK_CACHE_MS;
  const ms = /^(0|[1-9][0-9]{0,4})$/.test(value) ? Number(value) : -1;
  if (ms < 0 || ms > MAX_LOOK_CACHE_MS) {
    throw new Error(
      `refusing to start: ${PUBLIC_LOOK_CACHE_ENV} must be a whole number of milliseconds from 0 to ${String(MAX_LOOK_CACHE_MS)}.`,
    );
  }
  return ms;
}

/**
 * Whether the automatic purge is turned on: only `on` turns it on; unset,
 * empty or `off` leaves it off; anything else refuses to start.
 */
export function automaticPurgeFromEnv(env: Readonly<Record<string, string | undefined>>): boolean {
  const value = env[FILES_AUTO_PURGE_ENV]?.trim() ?? "";
  if (value === "" || value === "off") return false;
  if (value === "on") return true;
  throw new Error(`refusing to start: ${FILES_AUTO_PURGE_ENV} must be on or off.`);
}

/** Why the files folder was refused, as the startup error says it (never the path). */
const FILE_STORE_PROBLEMS: Readonly<Record<FileStoreProblem, string>> = {
  no_store: "no files folder is configured.",
  other_install:
    "the folder belongs to another Oculus install (its .oculus-store-id names another database). Give this install a folder of its own.",
  marker_missing:
    "this database has used a files folder before, and this folder has no .oculus-store-id. Set OCULUS_FILES_DIR to the folder this database used (restore that folder from backup if it was lost).",
  not_empty:
    "the folder isn't empty and has no .oculus-store-id. Give Oculus an empty folder of its own.",
};

/** Temporary upload files older than this are swept: twice an upload's whole limit. */
export const INCOMING_MAX_AGE_MS = 2 * UPLOAD_TIMEOUTS.request;
/** How often the folder's lease moves on (D-086: at most this long until a shared folder shows). */
export const FILE_LEASE_EVERY_MS = FILE_LEASE_RENEW_MS;

/**
 * What a server uses the files folder for: the database's identity, its
 * name and the server's port, so two servers of one database agree and two
 * databases never do. Read before the folder is bound, so nothing in it
 * depends on the binding.
 */
async function serverKey(db: Database): Promise<string> {
  const rows = await db.rows<{ name: string; port: number | null }>(
    sql`SELECT current_database() AS name, inet_server_port() AS port`,
  );
  const identity = await databaseIdentity(db);
  return encodeURIComponent(`${identity}|${rows[0]?.name ?? "-"}|${String(rows[0]?.port ?? "-")}`);
}

/** How often the scan queue looks for due scans (and once at startup; uploads kick it too). */
export const FILE_SCAN_EVERY_MS = 60_000;

/** How often a server on a port looks for queued connector downloads (it is also kicked). */
export const DOWNLOADS_EVERY_MS = 10_000;

/** The processor time a cron run spends before it takes on no more downloads or pictures. */
const CRON_CPU_MS = 75_000;
/** How often a server that stays up looks whether an automatic purge is due. */
export const PURGE_LOOK_EVERY_MS = 60 * 60_000;
/** The longest a cron run's automatic purge goes on; the rest waits for the next. */
const CRON_PURGE_MS = 3 * 60_000;
/** How often a server on a port makes the public cards' wanted pictures (S-194). */
export const CARD_PICTURES_EVERY_MS = 60_000;
/** How often a server on a port reads page images' text (T-117b). */
export const OCR_EVERY_MS = 60_000;
/** The install's portal site (T-161, D-489): one of the public sites' IDs. */
export const PORTAL_SITE_ENV = "OCULUS_PORTAL_SITE";
/** How often a server on a port looks for a sync link that is due (T-162c3). */
export const SYNC_EVERY_MS = 60_000;
/** How often a server on a port asks some of the links that are due (T-209c). */
export const LINKS_EVERY_MS = 5 * 60_000;
/** How often partners' records are looked at (T-216). */
export const PARTNERS_EVERY_MS = 5 * 60_000;
/** How often a server that stays up looks for a date to publish on (T-207m); cron does at each run. */
const DATES_EVERY_MS = 60_000;
/** How often a server that stays up identifies stored files' formats (T-144b1). */
export const FORMAT_EVERY_MS = 300_000;
/** How long that server's pass may spend: it shares its event loop with visitors. */
const FORMAT_PASS_ALWAYS_ON_MS = 5_000;
/** How often a server that stays up checks stored files' fixity (T-144b2): as cron does. */
export const FIXITY_EVERY_MS = 300_000;
/** How often a server that stays up copies stored files to the second location (T-144b7): as cron does. */
export const SECOND_COPY_EVERY_MS = 300_000;
/** How often a server that stays up makes preservation copies (T-144b4): as cron does. */
export const COPY_EVERY_MS = 300_000;
/** How long that server's pass may spend: it shares its event loop with visitors. */
const COPY_PASS_ALWAYS_ON_MS = 5_000;
/** The same in a cron run (preservation-copies.ts's own usual time). */
const COPY_PASS_CRON_MS = 10_000;
/** How often a server that stays up builds bags (T-144b5): as cron does. */
export const BAG_EVERY_MS = 300_000;
/** How long that server's pass may spend. */
const BAG_PASS_ALWAYS_ON_MS = 5_000;
/** How often a server that stays up sends and follows Archivematica transfers (T-144b6). */
export const ARCHIVEMATICA_EVERY_MS = 300_000;
/** How often a server that stays up sends files off-site (S-594). */
export const OFFSITE_EVERY_MS = 300_000;
/** How long that server's pass may spend. */
const ARCHIVEMATICA_PASS_ALWAYS_ON_MS = 5_000;
/** How often the OCR pass asks the command for its version and languages again. */
const OCR_FIND_EVERY_MS = 600_000;

/** How many it makes a minute for an organization there when images are made in its own process. */
export const CARD_PICTURES_IN_PROCESS = 4;

/** How often the file sweep runs (and once at startup). */
export const FILE_SWEEP_EVERY_MS = 15 * 60_000;

/** A cap in MiB from the environment, as bytes; throws naming the variable, never the value. */
function mibFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): number | undefined {
  const text = env[name];
  if (text === undefined || text.trim() === "") return undefined;
  if (!/^[1-9][0-9]{0,6}$/.test(text.trim())) {
    throw new Error(`refusing to start: ${name} must be a whole number of MiB from 1 to 1048576.`);
  }
  const mib = Number(text.trim());
  if (mib > 1_048_576) {
    throw new Error(`refusing to start: ${name} must be a whole number of MiB from 1 to 1048576.`);
  }
  return mib * 1024 * 1024;
}

/**
 * The file store from `OCULUS_FILES_DIR` and the two caps (D-086). Refuses
 * (throws) without the folder: uploads are part of the admin.
 */
export async function fileStoreFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Promise<FileStore> {
  const dir = env[FILES_DIR_ENV];
  if (dir === undefined || dir.trim() === "") {
    throw new Error(`refusing to start: ${FILES_DIR_ENV} must name the folder files are kept in.`);
  }
  const maxFileBytes = mibFromEnv(env, FILE_MAX_ENV);
  const maxOrganizationBytes = mibFromEnv(env, FILES_TOTAL_MAX_ENV);
  const minFree = env[FILES_MIN_FREE_ENV];
  let minFreeBytes: number | undefined;
  if (minFree !== undefined && minFree.trim() !== "") {
    if (!/^(0|[1-9][0-9]{0,6})$/.test(minFree.trim())) {
      throw new Error(`refusing to start: ${FILES_MIN_FREE_ENV} must be a whole number of MiB.`);
    }
    minFreeBytes = Number(minFree.trim()) * 1024 * 1024;
  }
  try {
    return await openFileStore({
      dir,
      ...(maxFileBytes === undefined ? {} : { maxFileBytes }),
      ...(maxOrganizationBytes === undefined ? {} : { maxOrganizationBytes }),
      ...(minFreeBytes === undefined ? {} : { minFreeBytes }),
    });
  } catch (error) {
    // openFileStore's messages name no path.
    throw new Error(
      `refusing to start: ${FILES_DIR_ENV}: ${error instanceof Error ? error.message : "unusable"}`,
      { cause: error },
    );
  }
}

/** Where the admin build is, from this file (dist or src, both two levels under the repo's packages). */
export const DEFAULT_ADMIN_DIR = join(
  fileURLToPath(new URL(".", import.meta.url)),
  "..",
  "..",
  "admin",
  "dist",
);

/** The plain-language start-up line when no virus scanner is set up (S-040b). */
export const SCANNING_OFF_WARNING =
  "Oculus warning: no virus scanner is set up (OCULUS_CLAMD_SOCKET or OCULUS_CLAMD_HOST), so uploaded files are served without being scanned for viruses. Oculus keeps running; install ClamAV and set one of them to turn scanning on.";

function warnOnStderr(line: string): void {
  try {
    process.stderr.write(`${line}\n`);
  } catch {
    // A warning can't stop the start.
  }
}

export interface AdminServerOptions {
  /**
   * Where plain-language start-up warnings for people go (S-040b); default:
   * standard error. Fixed-shape records still go to `log`.
   */
  readonly warn?: (line: string) => void;
  /**
   * The address visitors use for a public site's origin, where it differs
   * (D-230: a site at a path on the admin's host, served on a stand-in
   * origin): used for addresses that leave by email. Default: the origin.
   */
  readonly publicAddress?: (origin: string) => string;
  /** The writer's pool (D-067). */
  readonly db: Database;
  /**
   * The public sites' pool, connected as a public reader role (D-080,
   * T-050a): checked at startup; required when `OCULUS_PUBLIC_SITES` lists
   * any. Never used for anything else.
   */
  readonly publicDb?: Database;
  /**
   * A small pool of its own on the staff role (S-038): the public Subjects
   * counts are worked out on it in the background. Left out, `/subjects`
   * isn't served.
   */
  readonly countsDb?: Database;
  /**
   * OAI-PMH's own small pool on the staff role (S-051, `oaiPoolOptions`):
   * its list and datestamp reads wait a bounded time for a connection.
   * Left out (tests), they use `db`.
   */
  readonly oaiDb?: Database;
  /** Defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * The mail sender (mail.ts, D-085); default: `mailerFromEnv(env)`. Whoever
   * passes one closes it.
   */
  readonly mailer?: Mailer;
  /** Reaches Google and Microsoft for visitors' sign-ins (S-655) in place of `fetch` (tests). */
  readonly visitorProviderFetch?: typeof fetch;
  /** Sends password reset links in place of the mailer's (tests). */
  readonly deliverReset?: PasswordResetDelivery;
  /**
   * Send invitations and the set-up token after a reset of two-step sign-in
   * in place of the mailer's (tests). By default the mailer's (D-085). A
   * test that passes only `deliverReset` gets no mailer, and the matching
   * people route then answers 503 `delivery_unavailable`.
   */
  readonly deliverInvitation?: InvitationDelivery;
  readonly deliverEnrolment?: EnrolmentDelivery;
  /** The admin build's folder (default: packages/admin/dist). */
  readonly adminDir?: string;
  /**
   * How this server is run, for the host check (T-111a): `port` (default),
   * or `one-request` from cgi.ts and cgi-cron.ts.
   */
  readonly servingMode?: ServingMode;
  /** The process ends once it has answered (cgi.ts): nothing can go on after (S-1462). */
  readonly endsWithAnswer?: boolean;
  /** The one address this server will be asked for, in one-request mode (S-1423): `ServerOptions.onlyFor`. */
  readonly onlyFor?: string;
  /**
   * PHP's limits as index.php read them for this request (one-request mode,
   * T-111g, D-245): the largest body PHP lets through caps one request,
   * and a record's larger files arrive in pieces (S-3110).
   */
  readonly phpLimits?: PhpLimits;
  /** Already-loaded admin files (tests). */
  readonly adminFiles?: AdminFiles;
  /** Fixed-shape log records; default: one JSON line on standard error. */
  readonly log?: (record: ApiLogRecord) => void;
  /** Fastify's request log (method and path only, D-058). */
  readonly logger?: ServerOptions["logger"];
  /** Routes of the program that starts the server (the desktop launcher's instance check, D-088). */
  readonly extraRoutes?: readonly OculusRoute[];
  /**
   * Server-side thumbnails (M-003, T-072, D-097): on by default; `false`
   * turns them off, and `GET .../thumbnail` then answers `422 no_thumbnail`.
   */
  readonly thumbnails?: boolean;
  /** The public record routes' and public pages' shared per-client limits (tests). */
  readonly publicRateLimits?: Partial<Record<RateBucket, number>>;
  /**
   * The desktop launcher opens public sites itself (T-071, D-109), through
   * its own `extraRoutes`; the admin is told so in `GET /api/me`.
   */
  readonly desktopOpensPublicSites?: boolean;
  /**
   * Started by the desktop launcher (T-105b, D-216): someone with no
   * two-step set-up signs in without a code on a database carrying the
   * owner's desktop mark. Only `npm run desktop` sets it.
   */
  readonly desktop?: boolean;
  /** With `desktop`: its one person is let in without signing in (S-3760, D-1510). */
  readonly desktopOpens?: boolean;
  /** With `desktopOpens`: set up without an account (S-3790, D-1511). */
  readonly desktopNoAccount?: boolean;
  /** Passed on to the sign-in routes (tests). */
  readonly signIn?: Pick<SignInApiOptions, "rateLimits" | "clock" | "resetOptions" | "resetHoldMs">;
  /** The public forms' clock in milliseconds, for their seal and counts (T-088h2; tests). */
  readonly formClock?: () => number;
  /** The running Oculus version, stamped on recorded problems (T-107d). */
  readonly version?: string;
  /** How the Claude agent reaches Anthropic (tests pass a fake); default: HTTPS to Anthropic's API (D-211). */
  readonly assistantTransport?: ClaudeTransport;
  /**
   * Software updates (T-060, D-092). Default: built from `OCULUS_UPDATE_DIR`
   * and the other `OCULUS_UPDATE_*` variables (none set: the screen says how
   * to set it up). `null` turns the routes off (tests).
   */
  readonly updates?: UpdateManager | null;
  /**
   * Updates from GitHub (T-106, D-207). Default: built from
   * `OCULUS_UPDATE_SOURCE`, `OCULUS_UPDATE_KEYS` and the other variables;
   * `null` turns the check off (tests).
   */
  readonly updateChecker?: UpdateChecker | null;
  /**
   * Where the GitHub check keeps its last result and hidden notices when
   * there is no updates folder (S-143): the desktop launcher names a folder
   * in its settings folder. Unset: kept in memory only.
   */
  readonly updateCheckFolder?: string;
  /** Asked for after an install or rollback when `OCULUS_UPDATE_RESTART=exit` (admin-cli.ts). */
  readonly requestRestart?: () => void;
  /**
   * The background cleanup and two-step alert notices (S-063): on by
   * default; `false` turns both off. Shorter timings are for tests.
   */
  readonly housekeeping?: boolean | HousekeepingTimes;
}

/** The background jobs' timings (S-063); each left out keeps its default. */
export interface HousekeepingTimes {
  /** Given, once they have started, what names the jobs at work at any moment (S-3810). */
  readonly jobsUnderWay?: (names: () => readonly string[]) => void;
  /** Default `CLEANUP_FIRST_AFTER_MS` (cleanup-runner.ts). */
  readonly cleanupFirstAfterMs?: number;
  /** Default `CLEANUP_EVERY_MS`. */
  readonly cleanupEveryMs?: number;
  /** Default 60 s (alert-notices.ts). */
  readonly noticesEveryMs?: number;
  /** When the first "is a host check due?" runs (T-111d); default 60 s. */
  readonly hostCheckFirstAfterMs?: number;
  /** How often it asks again; default an hour. A check is due daily and after an update. */
  readonly hostCheckEveryMs?: number;
  /** When the update job's stopped-notice first looks (T-127b); default 30 minutes. */
  readonly updateJobNoticeFirstAfterMs?: number;
  /** How often it looks again; default an hour (an email goes at most once a day). */
  readonly updateJobNoticeEveryMs?: number;
  /** When the first "is a backup due?" runs (T-130a); default 60 s. */
  readonly backupFirstAfterMs?: number;
  /** How often it asks again; default `BACKUP_CHECK_EVERY_MS` (5 minutes). */
  readonly backupEveryMs?: number;
  /** When the first look for an import kept for the background job runs (S-1468); default 60 s. */
  readonly importFirstAfterMs?: number;
  /** How long one part of such an import takes; default `IMPORT_PART_MS`. */
  readonly importPartMs?: number;
}

/** The default log: one JSON line on standard error. */
export function defaultLog(record: ApiLogRecord): void {
  try {
    process.stderr.write(`${JSON.stringify({ oculus: record })}\n`);
  } catch {
    // Logging can't stop the server.
  }
}

/**
 * Why the client address can't be relied on, or `undefined` (D-068): in
 * production a trusted proxy must be named, or `OCULUS_CLIENT_ADDRESS=direct`
 * must say the server faces clients itself.
 */
export function clientAddressProblem(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const proxy = trustedProxyFromEnv(env);
  const declared = env[CLIENT_ADDRESS_ENV];
  if (declared !== undefined && declared !== "direct") {
    return `${CLIENT_ADDRESS_ENV} may only be "direct"`;
  }
  if (!isProduction(env) || proxy !== false || declared === "direct") return undefined;
  return (
    "refusing to start: the client address can't be told apart. Behind a proxy, set " +
    "OCULUS_TRUSTED_PROXY to its address; facing clients directly, set OCULUS_CLIENT_ADDRESS=direct. " +
    "Otherwise every client shares one sign-in throttle (D-068)."
  );
}

/**
 * Whether anyone may see a record on a site now (S-907c), asked as the
 * site's own pages ask: through the public reader, within their count of
 * reads at once (`503 busy` past it).
 */
function showsPublicly(
  db: Database,
  sites: readonly PublicSite[],
  slots: ReadSlots,
): (siteId: string, recordId: string) => Promise<PublicShowing> {
  return async (siteId, recordId) => {
    const site = sites.find((s) => s.siteId === siteId);
    if (site === undefined) return "not_shown";
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const read = await readPublicRecord(
        db,
        site.organizationId,
        site.siteId,
        recordId as RecordId,
        { baseUrl: `${site.origin}/records/` },
      );
      if (read.ok) return "shown";
      return read.issues.some((i) => i.code === "no_mapping") ? "no_mapping" : "not_shown";
    } finally {
      slots.give();
    }
  };
}

/** Builds the admin's server, ready to `listen` (or `inject` in tests). */
export async function buildAdminServer(options: AdminServerOptions): Promise<FastifyInstance> {
  const env = options.env ?? process.env;
  // T-111b (D-236): limits that must hold across requests, in the database
  // when each request is its own process.
  const sharedCounts =
    options.servingMode === "one-request" ? databaseCounts(options.db) : undefined;
  const log = options.log ?? defaultLog;
  const production = isProduction(env);

  // D-077: refuse to start without a usable key. The error names the
  // variable and the reason, never the value.
  const keys = loadSecretKeyring(env);

  const addressProblem = clientAddressProblem(env);
  if (addressProblem !== undefined) throw new Error(addressProblem);

  // S-094a, D-183: a restore that was killed before it signed everyone out
  // left its mark; the backup's sign-ins may still work in this database.
  if (await restoreUnfinished(options.db)) throw new Error(RESTORE_UNFINISHED_MESSAGE);

  // D-085: a real sender in production, the development one (which logs
  // the kind only) elsewhere. Made before anything else starts, so a
  // refusal leaves nothing running.
  let deliverReset = options.deliverReset;
  let mailer: Mailer | undefined;
  // Made here, so closed by the server's close (S-063). A start refused
  // after this leaves it idle: its outbox has nothing queued and no timer.
  let ownMailer: Mailer | undefined;
  if (deliverReset === undefined) {
    if (options.mailer === undefined) {
      ownMailer = mailerFromEnv(env, { log });
      mailer = ownMailer;
    } else {
      mailer = options.mailer;
    }
    deliverReset = mailer.deliverReset;
    // Staff emails are written in the reader's own admin language (S-467).
    mailer.writeIn((email) => languageOfAddress(options.db, email));
  }
  // Whether email really goes out (SMTP or an email service over HTTPS, not
  // the development sender that only logs): emailed two-step codes need it
  // (T-104b, D-215). Decided by the mailer's transport alone (S-169, D-280).
  const realMail = mailer?.realSender === true;
  const deliverInvitation = options.deliverInvitation ?? mailer?.deliverInvitation;
  const deliverEnrolment = options.deliverEnrolment ?? mailer?.deliverEnrolment;

  const adminOrigin = env[ADMIN_ORIGIN_ENV];
  if (production && (adminOrigin === undefined || adminOrigin === "")) {
    throw new Error(
      `refusing to start: ${ADMIN_ORIGIN_ENV} must name the admin's own origin in production, so the staff API answers on that host only (D-052, D-090).`,
    );
  }
  // Public hosts and their reader (T-050a): checked now, so a wrong
  // connection or site never serves a request. The public read routes
  // (T-050d) use them.
  const publicHosts = publicSitesFromEnv(env, originsFromEnv(env), adminOrigin);
  if (publicHosts.length > 0 && options.publicDb === undefined) {
    throw new Error(
      `refusing to start: OCULUS_PUBLIC_SITES lists public sites but ${PUBLIC_DATABASE_URL_ENV} gives no public reader connection (D-080).`,
    );
  }
  // The pages of a signed-in visitor (T-172c, D-658) read as that visitor;
  // every other read is as anyone's, the pool as it was.
  const publicDb = options.publicDb === undefined ? undefined : visitorReads(options.publicDb);
  const publicSites =
    publicDb === undefined
      ? []
      : await checkPublicSites(options.db, publicDb, publicHosts, {
          // D-230: the same setting as the writer's (D-226); a malformed value
          // was already refused by the writer check, so anything but `on` is off.
          allowHostCreate: hostWriterCreateFrom(env) === true,
        });
  // A public site's own address as visitors reach it (S-655: what Google and
  // Microsoft send a visitor back to), a path site's under its name; none for
  // a stand-in origin this start has no address for.
  const visitorAddressOf = (origin: string): string | undefined => {
    const address = options.publicAddress?.(origin) ?? origin;
    return address.includes(PATH_SITE_HOST_SUFFIX) ? undefined : address;
  };
  // Usage statistics (T-151, D-631): the public sites' page views, downloads
  // and searches counted (never who), added in one statement now and then:
  // every 30 seconds on a server that stays up, as a one-request answer's
  // server closes otherwise. Off with OCULUS_USAGE_STATISTICS=off.
  const usage =
    publicSites.length === 0 || env.OCULUS_USAGE_STATISTICS?.trim() === "off"
      ? undefined
      : new UsageCounter({
          write: async (rows) => {
            const { addUsageCounts } = await import("@oculus/db/on-demand");
            await addUsageCounts(options.db, rows);
          },
          flushMs: options.servingMode === "one-request" ? 0 : 30_000,
          onError: (error) => {
            log({ event: "service_error", operation: "usageCounts", ...redactedError(error) });
          },
        });
  usage?.start();
  // The install's portal (T-161, D-489): `OCULUS_PORTAL_SITE` names one of
  // the public sites above; anything else stops the start, naming the variable.
  const portalSetting = env[PORTAL_SITE_ENV]?.trim() ?? "";
  const portalSiteId = portalSetting === "" ? undefined : portalSetting;
  if (portalSiteId !== undefined && !publicSites.some((site) => site.siteId === portalSiteId)) {
    throw new Error(
      `refusing to start: ${PORTAL_SITE_ENV} names no public site of this server (OCULUS_PUBLIC_SITES).`,
    );
  }
  // The edit bar (T-087a, D-166): this process's passes, only with public sites.
  const editorPasses =
    publicSites.length > 0 && adminOrigin !== undefined && adminOrigin !== ""
      ? {
          // S-177: signed with a key from OCULUS_SECRET_KEY, so a pass made by
          // one request opens in the next (one-request mode: another process).
          passes: new EditorPasses({ key: sealKeyFor(keys, "editor pass") }),
          adminOrigin: new URL(adminOrigin).origin,
        }
      : undefined;
  // One count of the public pool's connections for every public route (D-100, D-105).
  const publicSlots = new ReadSlots(PUBLIC_POOL_SIZE);
  // One per-client limit for the public record routes and the public pages
  // (T-080a, D-147): a page, its stylesheet and its logo count as reads do.
  const publicLimiter = new SessionRateLimiter({
    ...DEFAULT_RATE_LIMITS,
    ...options.publicRateLimits,
  });
  // Records whose public reads ran out of time, shared by both public routes (S-043b).
  const slowReads = new SlowReads();
  // Where the process ends with its answer, a harvest's next request and the
  // cron run are others (S-1469).
  const keptSlow =
    options.servingMode !== "one-request"
      ? undefined
      : (() => {
          const slowDb = options.oaiDb ?? options.db;
          const kept = (what: "loadSlowReads" | "saveSlowReads") => async (site: PublicSite) => {
            try {
              const store = await import("./slow-reads-kept.js");
              await store[what](slowDb, slowReads, site);
            } catch (error) {
              log({ event: "service_error", operation: "slowReads", ...redactedError(error) });
            }
          };
          return { load: kept("loadSlowReads"), save: kept("saveSlowReads") };
        })();
  // Read-only API keys (T-162b1, D-350): read now and every minute by a
  // server that keeps running. In one-request mode no key is read (a query
  // per request for every visitor costs too much there): keys are ignored
  // and every request is counted by its address, as without one.
  const apiKeys =
    options.servingMode === "one-request" || publicDb === undefined || publicSites.length === 0
      ? undefined
      : new ApiKeyBook({ db: options.db, log, limits: { ...options.publicRateLimits } });
  apiKeys?.start();
  const oaiEmail = oaiAdminEmail(env[OAI_ADMIN_EMAIL_ENV]);
  // OAI-PMH's lists read the datestamps the background pass stores (S-041):
  // without its pool they would stay empty, so refuse rather than serve that.
  if (oaiEmail !== undefined && publicSites.length > 0 && options.countsDb === undefined) {
    throw new Error(
      `refusing to start: ${OAI_ADMIN_EMAIL_ENV} turns on OAI-PMH, which needs the background counts' own connection (countsDb, D-108).`,
    );
  }

  let admin: ServerOptions["admin"];
  // Loaded with the first page of the admin: other requests don't need it (S-188b).
  let mapOrigin: Promise<() => Promise<string | undefined>> | undefined;
  if (adminOrigin !== undefined && adminOrigin !== "") {
    admin = {
      origin: adminOrigin,
      files: options.adminFiles ?? loadAdminFiles(options.adminDir ?? DEFAULT_ADMIN_DIR),
      imageOrigin: async () => {
        mapOrigin ??= import("./map-tile-origin.js").then((m) => m.mapTileOriginReader(options.db));
        return (await mapOrigin)();
      },
    };
  }

  try {
    const rows = await options.db.rows<{ setting: string }>(
      sql`SELECT current_setting('log_parameter_max_length_on_error') AS setting`,
    );
    if (rows[0]?.setting !== "0") {
      log({ event: "startup_warning", code: "log_parameter_max_length_on_error" });
    }
  } catch {
    log({ event: "startup_warning", code: "database_unreadable" });
  }

  const gitStatusSetting = env[GIT_UPDATES_STATUS_ENV]?.trim() ?? "";
  const gitStatusFile = gitStatusSetting === "" ? undefined : gitStatusSetting;
  // Where the Updates tab's "Check now" asks GitHub (T-125a): the update
  // source's repository, or none when checking is off. A malformed setting
  // is the update checker's to refuse (it stops the start when it is built).
  const gitSource = (() => {
    if (gitStatusFile === undefined) return undefined;
    try {
      const settings = githubSourceFromEnv(env);
      return settings === undefined
        ? undefined
        : {
            owner: settings.owner,
            repo: settings.repo,
            ...(settings.token === undefined ? {} : { token: settings.token }),
          };
    } catch {
      return undefined;
    }
  })();
  const ownerRole = env.OCULUS_OWNER_ROLE?.trim() ?? "";
  // D-092: a malformed update setting stops the start, naming the variable only.
  const updates =
    options.updates === null
      ? null
      : (options.updates ??
        updateManagerFromEnv(env, {
          // Installs and rollbacks in the change log (T-060a).
          changeLog: updateChangeLog(options.db, "admin"),
          ...(options.requestRestart === undefined
            ? {}
            : { requestRestart: options.requestRestart }),
          log: (event, fields) => {
            log({
              event: "update_event",
              operation: event,
              ...(fields.version === undefined ? {} : { code: fields.version }),
            });
          },
        }));

  // The keys the check trusts (S-150): the variable, else the shipped file.
  // A broken shipped file doesn't stop a server without an updates folder
  // (S-150's review): it trusts nothing and says so in the log. A malformed
  // variable still stops the start, and with an updates folder
  // updateManagerFromEnv has already refused a broken file.
  // Read once (the checker and the add-on directory share them).
  let checkerKeys: { keys: ReturnType<typeof updateKeysFromEnv> } | undefined;
  const updateKeysForChecker = () => {
    if (checkerKeys !== undefined) return checkerKeys.keys;
    try {
      checkerKeys = { keys: updateKeysFromEnv(env) };
    } catch (error) {
      if ((env.OCULUS_UPDATE_KEYS?.trim() ?? "") !== "" || updates !== undefined) throw error;
      log({ event: "startup_warning", code: "update_keys_file" });
      checkerKeys = { keys: undefined };
    }
    return checkerKeys.keys;
  };

  // The add-on directory of themes and packs (T-123c, D-283): read only when
  // a system manager opens it, from the same source with the same keys.
  // Off wherever the update check is off (tests pass null for both).
  // A stand-in that loads directory.ts when first opened, not at start-up (S-188).
  const addOnDirectory = ((): DirectoryReader | undefined => {
    if (updates === null || options.updateChecker === null) return undefined;
    const source = githubSourceFromEnv(env);
    const keys = updateKeysForChecker();
    if (source === undefined || keys === undefined || keys.length === 0) return undefined;
    let made: Promise<DirectoryReader> | undefined;
    const open = (): Promise<DirectoryReader> =>
      (made ??= import("./directory.js").then((m) => {
        const directory = m.directoryFromEnv(env, keys);
        if (directory === undefined) throw new Error("The directory has no source.");
        return directory;
      }));
    return {
      name: `${source.owner}/${source.repo}`,
      list: async () => (await open()).list(),
      fetch: async (kind, key) => (await open()).fetch(kind, key),
    };
  })();

  // Updates from GitHub (T-106, D-207): checked in the background once the
  // server is up, only when update keys are set (nothing else could be
  // trusted) and OCULUS_UPDATE_SOURCE isn't off. A malformed setting stops
  // the start, naming the variable only.
  const updateChecker =
    updates === null || options.updateChecker === null
      ? undefined
      : (options.updateChecker ??
        updateCheckerFromEnv(env, {
          keys: updateKeysForChecker(),
          // Without an updates folder (the desktop version), the last check
          // and hidden notices are kept in the folder the launcher names (S-143).
          ...(updates === undefined
            ? options.updateCheckFolder === undefined
              ? {}
              : { home: options.updateCheckFolder }
            : { home: updates.home }),
          maxPackageBytes: updates?.maxPackageBytes ?? DEFAULT_ZIP_LIMITS.maxFileBytes,
          log: (event, fields) => {
            log({
              event: "update_event",
              operation: event,
              // The version in `code`, the reason (a fixed word) in `name` (review).
              ...(fields.version === undefined ? {} : { code: fields.version }),
              ...(fields.code === undefined
                ? {}
                : fields.version === undefined
                  ? { code: fields.code }
                  : { name: fields.code }),
            });
          },
        }));

  // Automatic updates (T-106b, D-208): only with both the updates folder
  // and the check; off until a system manager turns them on.
  const automaticUpdates =
    updates === null || updates === undefined || updateChecker === undefined
      ? undefined
      : new AutomaticUpdates({
          manager: updates,
          checker: updateChecker,
          changeLog: automaticChangeLog(options.db),
          log: (event, fields) => {
            log({
              event: "update_event",
              operation: event,
              ...(fields.version === undefined ? {} : { code: fields.version }),
              ...(fields.code === undefined
                ? {}
                : fields.version === undefined
                  ? { code: fields.code }
                  : { name: fields.code }),
            });
          },
        });

  // Problems Oculus finds in itself (T-107d, D-212): errors counted with no
  // private data, written in batches; stopped with the server.
  // The version: the one given, or the installed release's (a server
  // started from the release folder isn't given one; without this every
  // problem said "unknown").
  const versionForChecks = async (): Promise<string> =>
    options.version ?? (await runningVersionOf(RUNNING_ROOT).catch(() => null)) ?? "development";
  const problems = createProblemRecorder({ db: options.db, version: versionForChecks });
  // Background jobs' failures go to the Problems list too (S-145, D-212):
  // the job's name and the error's class and code only, as logged. Every pass
  // of the background job logs through this one (S-1441).
  const jobLog = jobProblemLogger(log, problems);
  // Public Subjects counts (S-038, D-106): counted in the background on their
  // own pool, served from memory, stopped when the server closes.
  const publicSubjects =
    options.countsDb === undefined || publicSites.length === 0
      ? undefined
      : new PublicSubjects({
          db: options.countsDb,
          sites: publicSites,
          // One-request mode (S-447, D-560): the cron run counts and keeps the
          // counts in the database; every other process there serves them.
          mode:
            options.servingMode !== "one-request"
              ? "count"
              : options.housekeeping !== false
                ? "store"
                : "read",
          log:
            options.servingMode === "one-request" && options.housekeeping === false ? log : jobLog,
          // The datestamps this pass stores (S-041, D-108) are what OAI-PMH's
          // lists read, and also what the public browse page, the "recent
          // additions" block and the sitemap list (T-080d1): always stored,
          // OAI-PMH on or not (S-178). Before, with OAI-PMH off, browse stayed
          // empty however much was published.
          oaiStamps: true,
          // The public search page's index (T-080d2, D-153): sites are
          // public here, so their pages are served.
          searchIndex: true,
          onListsChanged: () => {
            const web = cardCopiesDir(env);
            if (web !== undefined) clearCardCopies(web);
          },
          // Records the lists stepped past that read again get new datestamps (S-105).
          recovered:
            keptSlow === undefined
              ? slowReads
              : {
                  pending: (site) => slowReads.pending(site),
                  take: (site) => slowReads.take(site),
                  putBack: (site, ids) => {
                    slowReads.putBack(site, ids);
                  },
                  ...keptSlow,
                },
        });

  // Public downloads at once per client address (D-182): refused here when malformed.
  const publicDownloads = publicDownloadsFromEnv(env);
  // And for every address together (S-101b).
  const publicDownloadsTotal = publicDownloadsTotalFromEnv(env);
  const files = await fileStoreFromEnv(env);
  // In one-request mode, PHP's limits cap one request (T-111g, D-245): a
  // record's larger files arrive in pieces (S-3110), every other screen's don't.
  const requestMaxBytes = phpUploadBytes(options.phpLimits);
  // Virus scanning (S-040, D-113): only with clamd set up.
  const scanning = scannerFromEnv(env);
  if (scanning === undefined && production) {
    // John (2026-11-30, S-040b): warn and keep running, never refuse to
    // start. The record for log tools, and one plain line for people.
    log({ event: "startup_warning", code: "files_not_scanned" });
    try {
      (options.warn ?? warnOnStderr)(SCANNING_OFF_WARNING);
    } catch {
      // A warning can't stop the start, whoever writes it (review, W17).
    }
  }
  // Uploads over the scanner's limit are refused while scanning is on
  // (S-040 review S1): the file cap is then really the scanner's.
  if (scanning !== undefined && files.maxFileBytes > scanning.clamd.streamMaxBytes) {
    log({ event: "startup_warning", code: "file_cap_over_scan_limit" });
  }
  // Thumbnails (M-003, T-072, D-097): one renderer (a decoder child
  // process at a time), stopped with the server. Turned off, none is made.
  const thumbnailsOn = options.thumbnails !== false;
  // Where images are made (T-111f, D-243): a decoder process, or, where the
  // host refuses child processes, in this process with smaller limits.
  // `auto` follows the host check's saved result for image work (D-239).
  const imageWorkSetting = imageWorkFromEnv(env);
  const chooseImageWork = async (): Promise<ImageWork> => {
    // Only the probe's own finding (a child process refused twice) moves
    // images in process: not a check that itself failed, nor one saved
    // while OCULUS_IMAGE_WORK chose (second review of T-111f).
    const images = (await readHostChecks(options.db)).find((c) => c.feature === "images");
    return images?.status === "warning" && images.using === IMAGES_IN_PROCESS
      ? "in-process"
      : "process";
  };
  const imageRenderer = (options: {
    readonly maxQueued?: number;
    readonly regions: boolean;
  }): ThumbnailRenderer => {
    const queued = options.maxQueued === undefined ? {} : { maxQueued: options.maxQueued };
    // In process, zoom regions aren't made for visitors: each would hold the
    // event loop with no time limit, and repeatable by anyone (review).
    const here = () => createInProcessRenderer({ ...queued, regions: options.regions });
    if (imageWorkSetting === "process") return createThumbnailRenderer(queued);
    if (imageWorkSetting === "in-process") return here();
    return createChosenRenderer({
      choose: chooseImageWork,
      process: () => createThumbnailRenderer(queued),
      inProcess: here,
    });
  };
  const thumbnails = thumbnailsOn ? imageRenderer({ regions: true }) : undefined;
  // Its own decoder process and queue (8 waiting): a viewer asks for many
  // tiles at once, and visitors must never hold up staff thumbnails.
  const iiifRenderer = thumbnailsOn ? imageRenderer({ maxQueued: 8, regions: false }) : undefined;
  // The host check (T-111d, D-239): run, saved with what changed, and its
  // warnings and stops on the Problems list; at start when one is due (none
  // in a day, or another version's: after an update), and when asked.
  const checkHost = async (by: "asked" | "timer"): Promise<readonly HostProbe[]> => {
    const probes = await runHostCheck({
      env,
      db: options.db,
      mode: options.servingMode ?? "port",
      adminDir: options.adminDir ?? DEFAULT_ADMIN_DIR,
      ...(options.phpLimits === undefined ? {} : { phpLimits: options.phpLimits }),
    });
    const changes = await saveHostChecks(options.db, probes, await versionForChecks());
    for (const c of changes) {
      log({ event: "host_check_changed", code: `${c.feature}:${c.from}>${c.to}`, operation: by });
    }
    for (const p of probes) {
      // Its result and feature go with it, so the list and a bug report say
      // what failed ("host: backups (warning)", code `backups`); what was
      // found and the fix stay on the Health screen. An accepted warning
      // (no virus scanner) stays off the list.
      if ((p.status === "warning" || p.status === "stop") && p.accepted !== true) {
        problems.report({
          source: "check",
          place: `host: ${p.label.toLowerCase()}`,
          errorName: p.status,
          errorCode: p.feature,
        });
      }
    }
    return probes;
  };
  // The saved check, with background jobs read again now in one-request
  // mode (T-111e, D-242): the saved check is made by cron's own run, so it
  // can't say that cron stopped. A late cron goes on the Problems list too.
  const savedHostChecks = async (): Promise<readonly SavedHostCheck[]> => {
    const saved = await readHostChecks(options.db);
    if (options.servingMode !== "one-request") return saved;
    if (!saved.some((c) => c.feature === "jobs")) return saved;
    const live = await jobsProbe({ env, db: options.db }, { using: "one-request" });
    if (live.status === "warning" || live.status === "stop") {
      problems.report({
        source: "check",
        place: `host: ${live.label.toLowerCase()}`,
        errorName: live.status,
        errorCode: live.feature,
      });
      await problems.flush();
    }
    const now = new Date().toISOString();
    // PHP's limits are known only in a web request (T-111g): read now.
    const uploads = uploadsProbe(
      { env, ...(options.phpLimits === undefined ? {} : { phpLimits: options.phpLimits }) },
      { using: "one-request" },
    );
    // The always-running app (S-186c, D-254): asked now, as it can stop or
    // fall behind an update between checks.
    const alwaysOn = await alwaysOnProbe({ env, mode: "one-request" });
    const withLive = liveJobsOver(liveJobsOver(saved, live, now), uploads, now);
    return alwaysOn === undefined ? withLive : liveJobsOver(withLive, alwaysOn, now);
  };
  const logServiceError = serviceErrorLogger(log);
  const service = createService(options.db, {
    onError: (error, operation) => {
      logServiceError(error, operation);
      problems.report({
        source: "server",
        place: /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(operation) ? operation : "unknown",
        ...errorFacts(error, redactedError),
      });
    },
    files,
    thumbnailsEnabled: thumbnailsOn,
    ...(thumbnails === undefined ? {} : { thumbnails }),
    ...(scanning === undefined
      ? {}
      : {
          scanner: clamdScanner(scanning.clamd),
          scanQueue: {
            concurrency: scanning.concurrency,
            // S-258: an infected verdict takes the web server's card copies
            // away at once (a file it takes away may have had one).
            onInfected: () => {
              const web = cardCopiesDir(env);
              if (web !== undefined) clearCardCopies(web);
            },
          },
        }),
  });
  // The connector's background downloads (T-128d, D-246): a folder of sealed
  // jobs. A server on a port runs them itself (at once, and every few
  // seconds); on shared hosting the cron run does, staying until the queue
  // is empty, and a request's own process only queues them.
  const downloadQueue = new DownloadQueue(downloadQueueDir(env), keys);
  const cronRun = options.servingMode === "one-request" && options.housekeeping !== false;
  // A shared host ends a process that has used its processor time (120 seconds
  // on SiteGround), and a download it was in the middle of waits half an hour
  // and is given up the third time: this run takes on no more well before that
  // (S-1444). The next run, minutes later, goes on.
  const cpuBefore = process.cpuUsage();
  const cpuSpent = (): boolean => {
    if (!cronRun) return false;
    const used = process.cpuUsage(cpuBefore);
    return (used.user + used.system) / 1000 > CRON_CPU_MS;
  };
  // What the jobs below do first, done only once the files folder is known to
  // be this install's (it is bound by then) and the server is built (S-1544): a start refused for
  // its folder or a setting had already claimed downloads, which three such
  // starts gave up for good, and begun writing in the folder it was refused.
  const atStart: (() => void)[] = [];
  /** Each of those jobs by name, and whether it is at work now (S-3810). */
  const underWay: [name: string, working: () => boolean][] = [];
  const runsDownloads =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun);
  const downloadWorker = runsDownloads
    ? startDownloadWorker({
        queue: downloadQueue,
        run: (job, signal) =>
          // A file added in the background is a change no request makes: the
          // saved pages and cards go once it is done (S-1004).
          runDownloadJob(service, { db: options.db, files, keyring: keys }, job, signal).finally(
            () => {
              const web = cardCopiesDir(env);
              if (web !== undefined) clearCardCopies(web);
            },
          ),
        ...(cronRun ? {} : { everyMs: DOWNLOADS_EVERY_MS }),
        enough: cpuSpent,
        onError: (error) => {
          jobLog({
            event: "service_error",
            operation: "connectorDownloads",
            ...redactedError(error),
          });
        },
      })
    : undefined;
  if (cronRun) {
    atStart.push(() => {
      downloadWorker?.kick();
    });
  }
  // The public cards' pictures (S-194, D-270): thumbnails a visitor's page
  // wanted, made here in the background job, never in the request. A
  // server on a port looks every minute; on shared hosting the cron run
  // does, pass after pass while there is work, until it closes.
  const cardPictures =
    thumbnails !== undefined &&
    publicSites.length > 0 &&
    options.housekeeping !== false &&
    (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const renderer = thumbnails;
          const organizations = [...new Set(publicSites.map((p) => p.organizationId))];
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              for (;;) {
                // On a server that stays up and makes images in its own
                // process, visitors share its event loop: a few a minute
                // (independent review). The cron run serves nobody.
                const inProcess =
                  !cronRun && (await renderer.where?.().catch(() => undefined)) === "in-process";
                const done = await makeWantedThumbnails({
                  store: files,
                  renderer,
                  organizations,
                  signal: stop.signal,
                  ...(inProcess ? { perOrganization: CARD_PICTURES_IN_PROCESS } : {}),
                });
                // Again only in the cron run, and only while the last pass made progress.
                if (
                  !cronRun ||
                  stop.signal.aborted ||
                  done.made + done.marked === 0 ||
                  cpuSpent()
                ) {
                  break;
                }
              }
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "cardPictures",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, CARD_PICTURES_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["cardPictures", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Reading page images' text (T-117b, D-401): a few at a time in the
  // background job, never in a request. A server on a port looks every
  // minute; the cron run does one pass. Loaded only when it runs (S-188).
  const ocrPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          // The command is asked for its version and languages at most every
          // ten minutes, and only when there is something to read.
          let known: { at: number; found: Promise<unknown> } | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const [{ readWantedTexts }, ocr] = await Promise.all([
                import("./ocr-pass.js"),
                import("./ocr.js"),
              ]);
              await readWantedTexts({
                db: options.db,
                store: files,
                env,
                signal: stop.signal,
                engine: {
                  read: ocr.readPage,
                  // The command, else the built-in engine (T-117c, D-438).
                  find: (e) => {
                    if (known === undefined || Date.now() - known.at > OCR_FIND_EVERY_MS) {
                      known = { at: Date.now(), found: ocr.findOcrEngine(e) };
                    }
                    return known.found as ReturnType<typeof ocr.findOcrEngine>;
                  },
                },
              });
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "ocrPass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, OCR_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["ocrPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              // The cron run lets its pass finish: it is the only one on that host.
              if (!cronRun) stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Syncs with other installs (T-162c3, D-488): one due link a pass, in the
  // background job, never in a request. A server on a port looks every
  // minute; the cron run does one pass. Nothing is loaded until a pass runs,
  // and a pass with no link due is one short query.
  const syncPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { runDueSync } = await import("./sync-runner.js");
              await runDueSync({
                db: options.db,
                service,
                keyring: keys,
                env,
                // A digital asset's files travel too (T-162c4a, D-490).
                files,
                signal: stop.signal,
              });
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "syncPass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, SYNC_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["syncPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              if (!cronRun) stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // The weekly check for broken links (T-209c, D-1101): some pages read and a
  // few addresses asked each time, in the background job only. Loaded only
  // when it runs (S-188); with nothing due it is two short queries.
  const linkPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { checkSomeLinks } = await import("./link-checker.js");
              await checkSomeLinks({ db: options.db, signal: stop.signal });
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "linkPass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          // A server on a port leaves its start alone; a cron run has no later.
          const timer = cronRun ? undefined : setInterval(pass, LINKS_EVERY_MS);
          timer?.unref();
          if (cronRun) atStart.push(pass);
          underWay.push(["linkPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Partners' records (T-216, D-1470): a few pages from one partner that staff
  // turned on, in the background job only. Loaded only when it runs (S-188);
  // with no partner due it is one short query.
  const partnerPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { collectFromPartners } = await import("./partner-collector.js");
              await collectFromPartners({ db: options.db, signal: stop.signal });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "partnerPass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          // A server on a port leaves its start alone; a cron run has no later.
          const timer = cronRun ? undefined : setInterval(pass, PARTNERS_EVERY_MS);
          timer?.unref();
          if (cronRun) atStart.push(pass);
          underWay.push(["partnerPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // What is to be published on a set date and time (T-207m, D-1081), in the
  // background job only: a short query when nothing is due.
  const datePass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          let running: Promise<void> | undefined;
          const pass = (): void => {
            running ??= (async () => {
              const { publishWhatIsDue } = await import("./publish-dates.js");
              await publishWhatIsDue({ db: options.db, service, env, log: jobLog });
              // After it: one published today can have its last day changed by that (S-2940).
              const { moveEndedExhibits } = await import("./exhibit-dates.js");
              await moveEndedExhibits({ db: options.db, env, log: jobLog });
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "datePass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, DATES_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["datePass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              await running;
            },
          };
        })()
      : undefined;
  // The pace a system manager chose for files still to do and for copies
  // elsewhere (S-597, D-784), read by each pass as it starts: nothing given
  // is the pass's own usual time in a cron run.
  const paceOf = async (
    which: "backfillPace" | "copyPace",
    cronMs: number,
    alwaysOnMs: number,
  ): Promise<{ readonly budgetMs?: number }> => {
    const { paced, readPreservationSchedule } = await import("@oculus/db/on-demand");
    const pace = (await readPreservationSchedule(options.db))[which];
    if (cronRun && pace === "normal") return {};
    return { budgetMs: paced(cronRun ? cronMs : alwaysOnMs, pace) };
  };
  // Format identification (T-144b1, D-543): the stored contents with no
  // format yet, a batch at a time for a bounded time, in the background job
  // only. A server on a port looks every five minutes; the cron run does
  // one pass. Loaded only when it runs (S-188). The files' technical
  // metadata (S-591) is read in the same run, once their formats are known.
  const formatPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { identifyWaitingFormats, FORMAT_PASS_MS } = await import("./format-pass.js");
              await identifyWaitingFormats({
                db: options.db,
                store: files,
                env,
                signal: stop.signal,
                ...(await paceOf("backfillPace", FORMAT_PASS_MS, FORMAT_PASS_ALWAYS_ON_MS)),
              });
              // Then what is in them (S-591, D-771), now their formats are known.
              const { describeWaitingContents, TECHNICAL_PASS_MS } =
                await import("./technical-pass.js");
              await describeWaitingContents({
                db: options.db,
                store: files,
                env,
                signal: stop.signal,
                ...(await paceOf("backfillPace", TECHNICAL_PASS_MS, FORMAT_PASS_ALWAYS_ON_MS)),
              });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "formatPass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, FORMAT_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["formatPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // The marks public pages are trusted by (S-551, D-761): once when a server
  // that stays up starts, and each cron run, any site page, header or footer
  // not yet marked with today's checks (after an update) is checked and
  // marked, so its visitors' pages load no checks. Loaded only when it runs.
  let siteCheckPass: Promise<void> | undefined;
  if (options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)) {
    atStart.push(() => {
      siteCheckPass = import("@oculus/db/on-demand")
        .then(async ({ markUncheckedSites }) => {
          await markUncheckedSites(options.db);
          // Every live site to the page builder's format, looking the same (S-999, D-981).
          const { moveSitesToBlueprint } = await import("@oculus/service/blueprint-move");
          await moveSitesToBlueprint(options.db, (error) => {
            jobLog({
              event: "service_error",
              operation: "blueprintMove",
              ...redactedError(error),
            });
          });
        })
        .catch((error: unknown) => {
          jobLog({ event: "service_error", operation: "siteCheckPass", ...redactedError(error) });
        });
    });
  }
  // Scheduled fixity checks (T-144b2, D-544): each stored content read
  // again and its SHA-256 compared, the contents due first, at most 20
  // seconds a cron run (John's answer 4), in the background job only. A
  // server on a port looks every five minutes, as cron does, for 5 seconds
  // (the hash shares its event loop with visitors); the cron run does one
  // pass. Failures go on the Problems list. Loaded only when it runs (S-188).
  const fixityPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { checkFixity, FIXITY_PASS_ALWAYS_ON_MS } = await import("./fixity-pass.js");
              // The second location's copies too, once it is set and marked (T-144b7).
              const { secondStoreForChecks } = await import("./second-copy-pass.js");
              const second = await secondStoreForChecks(options.db, env, files.boundTo());
              await checkFixity({
                db: options.db,
                store: files,
                ...(second === undefined ? {} : { second }),
                signal: stop.signal,
                ...(cronRun ? {} : { budgetMs: FIXITY_PASS_ALWAYS_ON_MS }),
                report: (problem, times) => {
                  for (let i = 0; i < Math.min(times, 1000); i++) problems.report(problem);
                },
              });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "fixityPass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, FIXITY_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["fixityPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              // Stops between chunks, saving how far a large copy got; a pass
              // held by a stalled disk is not waited for past a few seconds.
              stop.abort();
              if (running !== undefined) {
                let timer: NodeJS.Timeout | undefined;
                await Promise.race([
                  running,
                  new Promise((resolve) => {
                    timer = setTimeout(resolve, 5_000);
                    timer.unref();
                  }),
                ]);
                clearTimeout(timer);
              }
            },
          };
        })()
      : undefined;
  // The second storage location (T-144b7, D-549): a copy of every stored
  // content in the folder the operator named (OCULUS_SECOND_COPY_DIR),
  // copies of removed contents removed, in the background job only, at
  // most 10 seconds a cron run (3 on a server that stays up). Loaded only
  // when it runs (S-188); a pass with no second location set does nothing.
  const secondCopyPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const {
                copyToSecondLocation,
                CRON_COPY_OVERRUN_MS,
                SECOND_COPY_PASS_ALWAYS_ON_MS,
                SECOND_COPY_PASS_MS,
              } = await import("./second-copy-pass.js");
              const time = await paceOf(
                "copyPace",
                SECOND_COPY_PASS_MS,
                SECOND_COPY_PASS_ALWAYS_ON_MS,
              );
              await copyToSecondLocation({
                db: options.db,
                store: files,
                env,
                installId: files.boundTo(),
                signal: stop.signal,
                ...time,
                ...(cronRun && time.budgetMs !== undefined
                  ? { maxCopyMs: time.budgetMs + CRON_COPY_OVERRUN_MS }
                  : {}),
                report: (problem) => {
                  problems.report(problem);
                },
              });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "secondCopyPass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, SECOND_COPY_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["secondCopyPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Preservation copies (T-144b4, D-546): a baseline TIFF of each record
  // file whose image format is at risk, made in the background job only,
  // for at most 10 seconds a cron run (5 on a server that stays up, which
  // shares its event loop with visitors). Loaded only when it runs (S-188).
  const copyPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { conversionTools } = await import("@oculus/core/normalization");
              await service.makePreservationCopies({
                signal: stop.signal,
                // The operator's programs for PDF/A and WebP (S-592, D-772).
                tools: conversionTools(env),
                env,
                finishStarted: cronRun,
                ...(await paceOf("backfillPace", COPY_PASS_CRON_MS, COPY_PASS_ALWAYS_ON_MS)),
              });
              // Then the operator's JHOVE looks at the new TIFFs, if it is set up (S-538, D-774).
              const { jhoveCommand, validateWaitingCopies } =
                await import("./copy-validation-pass.js");
              if (jhoveCommand(env) !== undefined) {
                await validateWaitingCopies({
                  db: options.db,
                  store: files,
                  env,
                  signal: stop.signal,
                  ...(cronRun ? {} : { budgetMs: COPY_PASS_ALWAYS_ON_MS }),
                  report: (problem) => {
                    problems.report(problem);
                  },
                });
              }
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "copyPass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, COPY_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["copyPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // The public sites' server-built pages (T-080a, D-147): the stylesheet,
  // the logo and the page-not-found page, on public hosts only.
  let publicFaultAt: number | undefined;
  const publicLog: typeof log = (record) => {
    if (record.event === "service_error") publicFaultAt = Date.now();
    log(record);
  };
  const pages =
    publicDb === undefined || publicSites.length === 0
      ? undefined
      : publicPages({
          ...(sharedCounts === undefined ? {} : { sharedCounts }),
          // S-412: no per-request scans of a site's words on the no-results page.
          oneRequest: options.servingMode === "one-request",
          ...(usage === undefined ? {} : { usage }),
          db: publicDb,
          // Only to list which records a site shows, for /browse (T-080d1)
          // and /search (T-080d2); each is read again through publicDb.
          listDb: options.db,
          // A site's public access and visitors' unlocks (T-080f3, D-152)
          // are read and written on the writer's pool, never the reader's.
          accessDb: options.db,
          // S-258: cards' copies in the web folder, when Oculus reaches it.
          cardCopies: cardCopiesDir(env) !== undefined,
          faultedAt: () => publicFaultAt,
          sites: publicSites,
          // The install's portal page (T-161b, D-489).
          ...(portalSiteId === undefined ? {} : { portalSiteId }),
          log: publicLog,
          slots: publicSlots,
          limiter: publicLimiter,
          // The online deed of gift form (T-067c1, D-150), as system:deed-form.
          deedForms: service,
          // The donor's emailed copy (T-067f4b), when mail is set up (D-085).
          ...(mailer === undefined ? {} : { deliverDeedCopy: mailer.deliverDeedCopy }),
          // Visitors' sign-in codes (T-172c), when mail is set up. Outside
          // production the development sender takes them, as it does links.
          ...(mailer === undefined || (production && !realMail)
            ? {}
            : { deliverVisitorCode: mailer.deliverVisitorCode }),
          visitorProviders: {
            keyring: keys,
            addressOf: visitorAddressOf,
            ...(options.visitorProviderFetch === undefined
              ? {}
              : { fetch: options.visitorProviderFetch }),
          },
          // T-089: read a translation's draft on a test install before John approves it.
          deedFormDraftWording: env.OCULUS_DEED_FORM_DRAFT_WORDING === "on",
          // T-139a4b: offer draft languages to visitors on a test install, for their reviewer.
          draftLanguages: env.OCULUS_PUBLIC_DRAFT_LANGUAGES === "on",
          // A page, its stylesheet and its logo share one read of the look (S-113).
          lookCacheMs: lookCacheFromEnv(env),
          files: {
            store: files,
            ...(scanning === undefined ? {} : { scanLimitBytes: scanning.clamd.streamMaxBytes }),
          },
          ...(editorPasses === undefined
            ? {}
            : {
                editor: {
                  ...editorPasses,
                  theme: async (key: string) => (await readTheme(options.db, key))?.theme,
                  // S-998: the staff session itself, for sites at a path here.
                  signedIn: (cookies: string, site: PublicSite) => {
                    if (!site.origin.endsWith(PATH_SITE_HOST_SUFFIX)) return "pass";
                    const token = readOculusCookie(cookies, OCULUS_COOKIES.session);
                    if (token === undefined) return undefined;
                    return import("./editor-session.js").then(({ signedInMay }) =>
                      signedInMay(options.db, service, token, site, (error) => {
                        log({ event: "session_error", ...redactedError(error) });
                      }),
                    );
                  },
                },
              }),
          // The sitemap's records (T-088c4a): the background count's, under its freshness rules.
          ...(publicSubjects === undefined
            ? {}
            : { shownRecords: (origin: string) => publicSubjects.shownFor(origin) }),
          // Forms on the sites' pages (T-088h2, D-173), taken through the service.
          // The forms' seals (S-177): keyed from OCULUS_SECRET_KEY, so the
          // request that draws a form and the one that takes it agree even
          // when each is its own process (one-request mode).
          formSeal: new FormSeal(sealKeyFor(keys, "deed form")),
          // Visitor analytics (T-203): what signs a page's messages and hashes a visitor's ID.
          insightsKey: sealKeyFor(keys, "visitor insights"),
          forms: {
            seal: new SubmissionSeal(sealKeyFor(keys, "site form")),
            submit: (context, siteId, pageId, answers, sealNonce) =>
              service.receivePublicSubmission(context, siteId, pageId, answers, sealNonce),
            ...(options.formClock === undefined ? {} : { clock: options.formClock }),
          },
          // "Do you know more about this item? · Report a problem" (T-196a), its
          // form sealed with its own key, so a site form's seal never opens it.
          itemMessages: {
            seal: new SubmissionSeal(sealKeyFor(keys, "item message")),
            target: (context, siteId, recordId) =>
              service.itemMessageTarget(context, siteId, recordId),
            // A code for a message with a web link (S-3360), when mail is set up.
            ...(mailer === undefined || (production && !realMail)
              ? {}
              : { deliverCode: mailer.deliverVisitorMessageCode }),
            confirm: (context, siteId, messageId, code) =>
              service.confirmItemMessage(context, siteId, messageId, code),
            anotherCode: (context, siteId, messageId) =>
              service.anotherItemMessageCode(context, siteId, messageId),
            submit: (context, siteId, recordId, message, sealNonce, how) =>
              service.receiveItemMessage(context, siteId, recordId, message, sealNonce, how),
            submitWithFile: (context, siteId, recordId, message, sealNonce, file, how) =>
              service.receiveItemMessageWithFile(
                context,
                siteId,
                recordId,
                message,
                sealNonce,
                file,
                how,
              ),
            ...(options.formClock === undefined ? {} : { clock: options.formClock }),
          },
          // An invited community's own description of an item (T-174, D-661).
          communityRecords: {
            form: (context, siteId, token) =>
              service.communityInvitationForLink(context, siteId, token),
            submit: (context, siteId, token, words) =>
              service.receiveCommunityRecord(context, siteId, token, words),
          },
          // Volunteer transcription on the public item page (T-140c, D-606),
          // its form sealed with its own key.
          transcriptions: {
            seal: new SubmissionSeal(sealKeyFor(keys, "transcription")),
            target: (context, siteId, recordId) =>
              service.transcriptionTarget(context, siteId, recordId),
            openHere: (context, siteId, recordId) =>
              service.transcriptionOpenHere(context, siteId, recordId),
            submit: (context, siteId, recordId, fileId, page, transcription, opts) =>
              service.receiveTranscription(
                context,
                siteId,
                recordId,
                fileId,
                page,
                transcription,
                opts,
              ),
            credits: (context, siteId) => service.transcriptionCredits(context, siteId),
            ...(options.formClock === undefined ? {} : { clock: options.formClock }),
          },
        });
  // The Claude agent (T-107b, D-211): its API key is sealed with the same keyring.
  // Sites at a path on the admin's host (D-230, S-197): behind the PHP front only.
  const pathSites = pathSiteSettings(env, options.servingMode);
  // What Claude's tools say about addresses (S-198): each public site's, as
  // "View public site" shows it, and where path names go.
  const originsBySite = publicOriginsBySite(publicSites);
  // BagIt export (T-144b5, D-547): the folder bags are written to (the
  // backup folder's bags/, checked as backups check theirs), and the public
  // origin of a site on this server, which a public bag's records link to.
  const bagFolder = (): string | undefined => {
    const place = backupPlace(env);
    return "problem" in place ? undefined : join(place.dir, "bags");
  };
  const bagSiteOrigin = (organizationId: string, siteId: string): string | undefined =>
    originsBySite.get(publicOriginKey(organizationId, siteId));
  // The bag builder (T-144b5, D-547): in the background job only, at most
  // 15 seconds a cron run (5 on a server that stays up). Loaded only when
  // it runs (S-188).
  const bagPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              await service.buildBags({
                dir: bagFolder,
                siteOrigin: bagSiteOrigin,
                signal: stop.signal,
                ...(cronRun ? {} : { budgetMs: BAG_PASS_ALWAYS_ON_MS }),
              });
              // Then the finished bags someone asked to have checked (S-593, D-773).
              await service.checkBags({
                dir: bagFolder,
                signal: stop.signal,
                ...(cronRun ? {} : { budgetMs: BAG_PASS_ALWAYS_ON_MS }),
              });
            })()
              .catch((error: unknown) => {
                jobLog({ event: "service_error", operation: "bagPass", ...redactedError(error) });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, BAG_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["bagPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Off-site copies (S-594, D-781): each organization's files, and its
  // finished bags when asked, sent to its own S3-compatible storage, in the
  // background job only, at most 10 seconds a cron run (5 on a server that
  // stays up). Off until a system manager turns it on; its code is loaded
  // only when it runs (S-188).
  const offsitePass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const { offsiteOrganizations } = await import("@oculus/db/on-demand");
              if ((await offsiteOrganizations(options.db)).length === 0) return;
              const {
                copyOffsite,
                OFFSITE_OVERRUN_MS,
                OFFSITE_PASS_ALWAYS_ON_MS,
                OFFSITE_PASS_MS,
              } = await import("./offsite-pass.js");
              const time = await paceOf("copyPace", OFFSITE_PASS_MS, OFFSITE_PASS_ALWAYS_ON_MS);
              await copyOffsite({
                db: options.db,
                store: files,
                keyring: keys,
                env,
                installId: files.boundTo(),
                bagDir: bagFolder,
                signal: stop.signal,
                ...time,
                ...(cronRun && time.budgetMs !== undefined
                  ? { maxCopyMs: time.budgetMs + OFFSITE_OVERRUN_MS }
                  : {}),
                report: (problem) => {
                  problems.report(problem);
                },
              });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "offsitePass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, OFFSITE_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["offsitePass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              // What was sent of a large file is kept for the next run.
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  // Two-way Archivematica (T-144b6, D-548): the transfer folder and the
  // hosts the operator allows; the pass runs in the background job only,
  // at most 10 seconds a cron run (5 on a server that stays up), and loads
  // its code only when a transfer is waiting (S-188).
  const archivematicaPass =
    options.housekeeping !== false && (options.servingMode !== "one-request" || cronRun)
      ? (() => {
          const stop = new AbortController();
          let running: Promise<void> | undefined;
          const pass = (): void => {
            if (running !== undefined || stop.signal.aborted) return;
            running = (async () => {
              const transport = await import("./archivematica-transport.js");
              await service.runArchivematica({
                // Checked each time it is used: it touches the disk only when there is work.
                // Where each transfer was asked for: the organization's own, or
                // the shared one (S-540), whatever is set for it now.
                dir: ({ organizationId, ownFolder }) => {
                  const found = ownFolder
                    ? transport.archivematicaFolderFor(env, organizationId)
                    : transport.archivematicaFolder(env);
                  if (found === undefined || !("dir" in found)) return undefined;
                  return "own" in found && !found.own ? undefined : found.dir;
                },
                bagDir: bagFolder,
                client: transport.httpsArchivematicaClient({
                  hosts: transport.archivematicaHosts(env),
                  allowPrivate: (env[transport.ARCHIVEMATICA_PRIVATE_ENV] ?? "").trim() === "on",
                }),
                keyring: keys,
                signal: stop.signal,
                ...(cronRun ? {} : { budgetMs: ARCHIVEMATICA_PASS_ALWAYS_ON_MS }),
              });
            })()
              .catch((error: unknown) => {
                jobLog({
                  event: "service_error",
                  operation: "archivematicaPass",
                  ...redactedError(error),
                });
              })
              .finally(() => {
                running = undefined;
              });
          };
          const timer = cronRun ? undefined : setInterval(pass, ARCHIVEMATICA_EVERY_MS);
          timer?.unref();
          atStart.push(pass);
          underWay.push(["archivematicaPass", () => running !== undefined]);
          return {
            async stop(): Promise<void> {
              if (timer !== undefined) clearInterval(timer);
              stop.abort();
              await running;
            },
          };
        })()
      : undefined;
  const toolSetting: ToolSetting = {
    ...(pathSites === undefined ? {} : { pathSites }),
    // How many records a batch takes in one call (S-424, D-410).
    servingMode: options.servingMode ?? "port",
    publicOrigin: (organizationId, siteId) => {
      const origin = originsBySite.get(publicOriginKey(organizationId, siteId));
      return origin === undefined ? null : (options.publicAddress?.(origin) ?? origin);
    },
  };
  const agent = createAgent({
    setting: toolSetting,
    db: options.db,
    service,
    keyring: keys,
    ...(options.assistantTransport === undefined ? {} : { transport: options.assistantTransport }),
  });
  const routes = [
    ...staffApiRoutes({
      db: options.db,
      service,
      log,
      files,
      requestMaxBytes,
      ...(pathSites === undefined ? {} : { pathSites }),
      visitorAddress: (organizationId, siteId) => {
        const origin = originsBySite.get(publicOriginKey(organizationId, siteId));
        return origin === undefined ? undefined : visitorAddressOf(origin);
      },
      toolSetting,
      ...(options.endsWithAnswer === undefined ? {} : { endsWithAnswer: options.endsWithAnswer }),
      mailAvailable: realMail,
      // The second storage location's state on the Fixity report (T-144b7).
      secondLocationEnv: env,
      // "Check my setup" (T-189, D-407): yes or no about the server's
      // settings, never their values; the test message through the mailer.
      setup: {
        secretKeySet: (env.OCULUS_SECRET_KEY ?? "") !== "",
        previousSecretKeySet: (env.OCULUS_SECRET_KEY_PREVIOUS ?? "") !== "",
        publicReaderSet: publicDb !== undefined,
        mailAvailable: realMail,
        ...(mailer === undefined ? {} : { deliverTest: mailer.deliverSetupTest }),
      },
      // One import of a kind at a time across servers (S-602).
      holdImport: async (organizationId, kind) =>
        (await import("./import-lock.js")).importLock(options.db)(organizationId, kind),
      // An Omeka S key kept for the background job is sealed with it (S-1468).
      importKeys: keys,
      // The Omeka S import's folder (T-099b, D-528): none, none offered.
      omekaImport: importFolderFrom(env, "OCULUS_OMEKA_DIR"),
      // The newspaper batch import's folder (T-118b2, D-614): none, none offered.
      newspaperImport: importFolderFrom(env, "OCULUS_NEWSPAPER_DIR"),
      // Look-ups in outside authority files (T-138f1, D-299): on with
      // OCULUS_AUTHORITY_LOOKUPS=on, off otherwise.
      authorityLookups: { enabled: authorityLookupsEnabled(env) },
      // A Local Contexts Hub project's Labels (T-173c, D-601): on with
      // OCULUS_LOCAL_CONTEXTS_API_KEY, read when first used.
      localContexts: { env },
      // BagIt export (T-144b5, D-547): bags go to the backup folder's bags/;
      // a public bag names a site with a public address on this server.
      bags: { dir: bagFolder, siteOrigin: bagSiteOrigin },
      // Two-way Archivematica (T-144b6, D-548): its keys sealed with the
      // same keyring; the operator's hosts and transfer folder.
      archivematica: { keyring: keys, env },
      // The cron lines this server needs, and when each last ran (S-597, D-784).
      preservationJobs: async () =>
        (await import("./preservation-jobs.js")).preservationJobs({
          db: options.db,
          env,
          oneRequest: options.servingMode === "one-request",
          gitStatusFile,
        }),
      // Off-site copies (S-594, D-781): their secret sealed with the same keyring.
      offsite: { keyring: keys, env },
      // Scheduled backups (T-130): the folder and connection from the settings;
      // download parts sized for PHP's memory in one-request mode.
      backups: {
        env,
        partBytes: partBytesFor(options.servingMode, options.phpLimits?.memoryLimitBytes),
      },
      // The Claude connector (T-128, D-240): on the admin's origin only.
      ...(adminOrigin === undefined || adminOrigin === ""
        ? {}
        : {
            connector: {
              adminOrigin,
              ...(options.desktop === true ? { desktop: true } : {}),
              // Seals the connector's upload addresses and downloads (T-128d).
              keyring: keys,
              downloadQueue,
              ...(downloadWorker === undefined || cronRun
                ? {}
                : {
                    kickDownloads: () => {
                      downloadWorker.kick();
                    },
                  }),
              // read_server_log (S-952): shared hosting's scripts keep log files.
              ...(options.servingMode === "one-request" ? { logsEnv: env } : {}),
              // update_status and check_for_updates (D-246).
              ...(updates === null
                ? {}
                : {
                    updates: {
                      ...(gitStatusFile === undefined ? {} : { gitStatusFile }),
                      ...(updateChecker === undefined ? {} : { checker: updateChecker }),
                    },
                  }),
              ...(options.version === undefined ? {} : { version: options.version }),
            },
          }),
      people: {
        keys,
        deliverReset,
        // D-085: the mailer feeds every people route that sends mail.
        ...(deliverInvitation === undefined ? {} : { deliverInvitation }),
        ...(deliverEnrolment === undefined ? {} : { deliverEnrolment }),
        // S-290 (D-388): every active system manager hears when one is made
        // or asked to be made or removed.
        ...(mailer === undefined
          ? {}
          : {
              notifySystemManagers: (notice: SystemManagerNotice) =>
                notifySystemManagers(options.db, mailer.deliverSystemManagerNotice, notice),
            }),
      },
      // The add-on directory (T-123c, D-283): the release check's source and keys.
      ...(addOnDirectory === undefined ? {} : { directory: addOnDirectory }),
      ...(updates === null
        ? {}
        : {
            updates: {
              manager: updates,
              // Shared hosting's updates by git pull (D-229).
              ...(gitStatusFile === undefined ? {} : { gitStatusFile }),
              ...(gitSource === undefined ? {} : { gitSource }),
              // "Update now" starts the job at once where the host lets it
              // (T-125b, D-435); OCULUS_UPDATE_START_NOW=off leaves it to cron.
              ...(gitStatusFile === undefined ||
              (env.OCULUS_UPDATE_START_NOW ?? "on").trim() === "off"
                ? {}
                : {
                    // Loaded only when "Update now" is pressed (never at start-up).
                    startJobNow: async (file: string) =>
                      (await import("./update-start-now.js")).startUpdateJobNow(file),
                  }),
              // The stopped update job's daily email from a system manager's
              // visit too, where cron may have stopped altogether (T-127).
              ...(options.servingMode !== "one-request" || mailer === undefined || !realMail
                ? {}
                : {
                    emailJobStopped: async (statusFile: string) =>
                      (await import("./update-job-notice.js")).sendUpdateJobNotice({
                        statusFile,
                        recipients: () => systemManagerEmails(options.db),
                        deliver: mailer.deliverUpdateJobStopped,
                        log,
                      }),
                  }),
              // The owner's user name, never the password (S-263).
              ...(ownerRole === "" ? {} : { ownerRole }),
              // Saving the owner's sign-in, an option (S-598, D-557): sealed
              // with the server's key; checked against the writer's address.
              keyring: keys,
              ...(env.OCULUS_DATABASE_URL === undefined || env.OCULUS_DATABASE_URL === ""
                ? {}
                : { writerUrl: env.OCULUS_DATABASE_URL }),
              ...(updateChecker === undefined ? {} : { checker: updateChecker }),
              ...(automaticUpdates === undefined ? {} : { automatic: automaticUpdates }),
            },
          }),
      ...(publicSubjects === undefined ? {} : { publicSubjects }),
      // The Claude connection (T-107a, D-210): its API key is sealed with the same keyring.
      assistant: { keyring: keys, agent },
      syncLinks: { keyring: keys, env },
      problems: {
        recorder: problems,
        agent,
        // System settings › Health (T-111c, D-238): checked now and saved
        // (T-111d, D-239); the saved results.
        hostCheck: () => checkHost("asked"),
        savedHostChecks,
        // The front's saved pages (S-1004).
        savedPages: {
          state: () => savedPagesState(env),
          set: (on) => setSavedPages(env, on),
        },
        // Oculus's checks on itself (T-107d, D-212), in plain words.
        checks: async () => {
          // With the shared host's own CREATE allowed when the install says so
          // (D-226), as the startup check does (S-308, found on the live site).
          const role = await service.checkConnection({
            allowHostCreate: hostWriterCreateFrom(env) === true,
          });
          return [
            {
              check: "database role",
              ok: role.length === 0,
              detail:
                role.length === 0
                  ? "The server connects to the database with the writer role, as it should."
                  : `The database role is wrong for writing: ${role.map((p) => p.code).join(", ")}. See the admin guide's settings page.`,
            },
            {
              check: "virus scanning",
              ok: scanning !== undefined,
              // Warns and keeps running: shown, not put on the Problems list.
              accepted: true,
              detail:
                scanning === undefined
                  ? "No virus scanner is set up, so uploads aren't scanned. Oculus keeps running (John's decision); set up ClamAV when you can."
                  : "Uploads are scanned.",
            },
            {
              check: "old secret key",
              ok: (env.OCULUS_SECRET_KEY_PREVIOUS ?? "") === "",
              detail:
                (env.OCULUS_SECRET_KEY_PREVIOUS ?? "") === ""
                  ? "No old secret key is still set."
                  : "An old secret key is still set (OCULUS_SECRET_KEY_PREVIOUS). Run npm run reseal-secrets, then remove it.",
            },
            // The update job, where this server follows GitHub with the cron script (T-127).
            ...(gitStatusFile === undefined
              ? []
              : [gitUpdateSelfCheck(await readGitUpdateStatus(gitStatusFile))]),
            // The host check (T-111a, D-234): what this host lets Oculus do.
            ...(
              await runHostCheck({
                env,
                db: options.db,
                mode: options.servingMode ?? "port",
                adminDir: options.adminDir ?? DEFAULT_ADMIN_DIR,
                ...(options.phpLimits === undefined ? {} : { phpLimits: options.phpLimits }),
              })
            ).map(hostSelfCheck),
          ];
        },
      },
      ...(editorPasses === undefined
        ? {}
        : {
            editor: {
              passes: editorPasses.passes,
              sites: publicSites,
              ...(publicDb === undefined
                ? {}
                : { shown: showsPublicly(publicDb, publicSites, publicSlots) }),
              ...(pages === undefined
                ? {}
                : {
                    preview: pages.preview,
                    shownRecords: pages.shownRecords,
                    shownSource: pages.shownSource,
                    shownPicture: pages.shownPicture,
                    shownImage: pages.shownImage,
                    elsewhere: pages.elsewhere,
                  }),
            },
          }),
      // Renewal reminders to members (T-142g2): only with mail set up.
      ...(mailer === undefined
        ? {}
        : {
            memberships: { remind: mailer.deliverMembershipReminder },
            // Policy renewal reminders to staff (T-170c2b).
            insurance: { remind: mailer.deliverPolicyReminder },
            // Recurring care due, to staff (S-555).
            care: { remind: mailer.deliverCareReminder },
            // Loans due back, to staff (S-472).
            loans: { remind: mailer.deliverLoanReminder },
            // Rights and other dates coming up, to staff (S-629).
            dates: { remind: mailer.deliverDateReminder },
            // Replies to visitors (S-3360). In production only when email goes out.
            ...(production && !realMail
              ? {}
              : { itemMessages: { reply: mailer.deliverVisitorReply } }),
          }),
      // Reports shared outside Oculus open on the admin's own address (T-176b2).
      ...(adminOrigin === undefined || adminOrigin === ""
        ? {}
        : { sharedReportOrigin: new URL(adminOrigin).origin }),
      // Donors' deed form links (T-067d2): the site's own address, and the mailer.
      deedFormLinks: {
        siteOrigin: (siteId: string) => {
          const origin = publicSites.find((p) => p.siteId === siteId)?.origin;
          return origin === undefined ? undefined : (options.publicAddress?.(origin) ?? origin);
        },
        ...(mailer === undefined ? {} : { deliver: mailer.deliverDeedFormLink }),
      },
      // Invitations to describe an item (T-174), at the same site addresses.
      ...(mailer === undefined
        ? {}
        : { communityInvitations: { deliver: mailer.deliverCommunityInvitation } }),
    }),
    ...signInRoutes({
      db: options.db,
      keys,
      draftLanguages: env.OCULUS_PUBLIC_DRAFT_LANGUAGES === "on",
      // One-request mode (T-111b, D-236): the per-address limits counted in
      // the database, since memory starts empty on every request there.
      ...(sharedCounts === undefined ? {} : { sharedCounts }),
      service,
      deliverReset,
      ...(mailer === undefined ? {} : { deliverPasswordChanged: mailer.deliverPasswordChanged }),
      // The notice after a move to an authenticator app (T-104d, D-220).
      ...(mailer === undefined ? {} : { deliverTwoStepChanged: mailer.deliverTwoStepChanged }),
      // Emailed two-step codes (T-104b, D-215): only with a real sender.
      ...(mailer === undefined ? {} : { deliverTwoStepCode: mailer.deliverTwoStepCode }),
      // "Lost your code?" (S-422, D-414): the link, then the notices.
      ...(mailer === undefined
        ? {}
        : {
            deliverLostCodeLink: mailer.deliverLostCodeLink,
            deliverLostCodeReset: mailer.deliverLostCodeReset,
          }),
      mailAvailable: realMail,
      log,
      warnSharedAddress: production,
      // The "View public site" button (T-070, D-109): checked origins only.
      publicOrigins: publicOriginsBySite(publicSites),
      ...(options.desktopOpensPublicSites === true ? { desktopOpensPublicSites: true } : {}),
      ...(options.desktop === true ? { desktop: true } : {}),
      ...(options.desktopOpens === true ? { desktopOpens: true } : {}),
      ...(options.desktopNoAccount === true ? { desktopNoAccount: true } : {}),
      // Single sign-on (T-156a, D-417): the callback is on the admin's own origin.
      ...(adminOrigin === undefined || adminOrigin === ""
        ? {}
        : { providerSignIn: { adminOrigin } }),
      // The sign-in screens' pictures from the collection (T-124k, D-409).
      signInPictures: {
        files,
        ...(scanning === undefined ? {} : { scanLimitBytes: scanning.clamd.streamMaxBytes }),
      },
      ...options.signIn,
    }),
    ...(publicDb === undefined || publicSites.length === 0
      ? []
      : publicApiRoutes({
          db: publicDb,
          ...(usage === undefined ? {} : { usage }),
          // The EAD export's unit list only (T-059b's review), as OAI-PMH's lists.
          staffDb: options.oaiDb ?? options.db,
          sites: publicSites,
          // The install's portal (T-161, D-489): a public site of this server.
          ...(portalSiteId === undefined ? {} : { portalSiteId }),
          log: publicLog,
          slots: publicSlots,
          limiter: publicLimiter,
          ...(apiKeys === undefined ? {} : { apiKeys }),
          slowReads,
          // Server-built pages for requests that ask for one (T-080b, D-147).
          ...(pages === undefined ? {} : { pages: pages.hooks }),
          // Public finding aid PDFs kept in a cache folder under the files folder (S-353, D-480).
          pdfCacheDir: join(env[FILES_DIR_ENV] ?? "", "cache", "finding-aid-pdf"),
          // Published files (T-058a, D-131), by the same scan rules as staff reads.
          files: {
            store: files,
            // Downloads at once per client address (D-182).
            ...(publicDownloads === undefined && publicDownloadsTotal === undefined
              ? {}
              : {
                  downloads: {
                    ...(publicDownloads === undefined ? {} : { perClient: publicDownloads }),
                    ...(publicDownloadsTotal === undefined ? {} : { total: publicDownloadsTotal }),
                  },
                }),
            ...(scanning === undefined ? {} : { scanLimitBytes: scanning.clamd.streamMaxBytes }),
            // The IIIF Image API (T-058c3, D-136): a decoder of the public
            // side's own, with thumbnails; stopped with the server.
            ...(iiifRenderer === undefined ? {} : { iiif: iiifRenderer }),
          },
        })),
    // OAI-PMH (T-050c, D-105): only with an adminEmail for Identify.
    ...(publicDb === undefined || publicSites.length === 0 || oaiEmail === undefined
      ? []
      : oaiPmhRoutes({
          db: options.oaiDb ?? options.db,
          publicDb,
          sites: publicSites,
          adminEmail: oaiEmail,
          keepNames: oaiKeepNames(env[OAI_KEEP_NAMES_ENV]),
          // The same in every process (S-1460): the next page may be another's.
          tokenKey: sealKeyFor(keys, "oai token"),
          log,
          slots: publicSlots,
          slowReads,
          ...(keptSlow === undefined ? {} : { keptSlow }),
        })),
    ...(publicSubjects === undefined
      ? []
      : publicSubjectsRoutes({
          subjects: publicSubjects,
          // What stopped being public since the last pass (S-1310), on the
          // server's own pool: the counts' one connection may be busy counting.
          now: async (origin) => {
            const site = publicSites.find((s) => s.origin === origin);
            if (site === undefined || !publicSlots.take()) return undefined;
            try {
              const { subjectsNow } = await import("@oculus/db/browse-filters");
              return await subjectsNow(options.db, site.organizationId, site.siteId);
            } catch (error) {
              log({
                event: "service_error",
                operation: "subjectsNow",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
              return undefined;
            } finally {
              publicSlots.give();
            }
          },
          ...(pages === undefined ? {} : { page: pages.subjectsPage }),
        })),
    ...(pages === undefined ? [] : pages.routes),
    ...(options.extraRoutes ?? []),
  ];
  // The files folder (D-086). First this server's note in it, so a second
  // server with another database is refused before it changes anything
  // there (not the marker, not the lease); then the folder must be this
  // install's (review B1).
  const prepared = async <T>(step: () => Promise<T>): Promise<T> => {
    try {
      return await step();
    } catch (error) {
      // A file system error's message holds the path: only its code is shown.
      const code = (error as { code?: unknown }).code;
      throw new Error(
        `refusing to start: ${FILES_DIR_ENV}: the folder couldn't be prepared (${typeof code === "string" && /^[A-Z][A-Z0-9_]{1,30}$/.test(code) ? code : "error"}).`,
        { cause: error },
      );
    }
  };
  const automaticPurge = automaticPurgeFromEnv(env);
  const key = await serverKey(options.db);
  const claim = await prepared(() => files.claimServer(key));
  if (!claim.ok) {
    throw new Error(
      `refusing to start: ${FILES_DIR_ENV}: another Oculus server on this computer uses this folder with another database. Give each database a folder of its own.`,
    );
  }
  let bound: Awaited<ReturnType<typeof service.bindFileStore>>;
  try {
    // One process a request (S-1442): the lease moves on once an hour, not
    // with every visit, each of which would wait for the one before it, add a
    // row for good, and end a clean-up that is running.
    bound = await prepared(() =>
      service.bindFileStore(
        options.servingMode === "one-request" ? { renewAfterMs: FILE_LEASE_EVERY_MS } : {},
      ),
    );
  } catch (error) {
    claim.release();
    throw error;
  }
  if (!bound.ok) {
    claim.release();
    throw new Error(`refusing to start: ${FILES_DIR_ENV}: ${FILE_STORE_PROBLEMS[bound.problem]}`);
  }
  if (bound.warning !== undefined) {
    // Another database uses this folder, or this one was restored, copied
    // or upgraded, or its identity can't be read, or the lease lock was
    // busy: it starts; the purge refuses until an operator adopts the
    // folder (or, when busy, the renewal tried again within a minute).
    log({ event: "startup_warning", code: bound.warning });
  }
  // A folder marked as shared that is this database's after all: the
  // background job puts it right, never a page's process (S-3374).
  const repaired = async (): Promise<boolean> => {
    if (options.housekeeping === false) return false;
    try {
      if (!(await service.repairFileStore())) return false;
      log({ event: "startup_warning", code: "files_folder_repaired" });
      return true;
    } catch (error) {
      jobLog({ event: "service_error", operation: "repairFileStore", ...redactedError(error) });
      return false;
    }
  };
  if (bound.warning === "files_shared_or_restored") await repaired();
  const renew = async (): Promise<void> => {
    try {
      if (!(await service.renewFileLease()) && !(await repaired())) {
        log({ event: "startup_warning", code: "files_shared_or_restored" });
      }
    } catch (error) {
      jobLog({ event: "service_error", operation: "renewFileLease", ...redactedError(error) });
    }
  };
  const sweep = async (): Promise<void> => {
    try {
      const swept = await service.sweepFiles(INCOMING_MAX_AGE_MS);
      if (swept.failed > 0)
        jobLog({ event: "service_error", operation: "sweepFiles", code: "partial" });
    } catch (error) {
      jobLog({ event: "service_error", operation: "sweepFiles", ...redactedError(error) });
    }
    // Files sent with deed forms that ran out unsent (T-067c2c2, D-158).
    try {
      await service.expireDeedFormFiles();
    } catch (error) {
      jobLog({ event: "service_error", operation: "expireDeedFormFiles", ...redactedError(error) });
    }
  };
  // A request's own process leaves this to the background job, and does it
  // itself only when the lease was due (a host whose cron has stopped).
  if (options.housekeeping !== false || bound.current !== true) await sweep();
  const scan = async (): Promise<void> => {
    try {
      await service.scanQueuedFiles();
    } catch (error) {
      jobLog({ event: "service_error", operation: "scanQueuedFiles", ...redactedError(error) });
    }
  };
  // The background jobs (S-063), started once the server is built and
  // stopped by its close, before the mailer they send through.
  let cleanup: ReturnType<typeof startCleanup> | undefined;
  /** The automatic purge running now; the server's close waits for it. */
  let purging: Promise<void> | undefined;
  let notices: AlertNoticeRunner | undefined;
  let jobNotice: Promise<UpdateJobNoticeRunner> | undefined;
  let itemMessageAlerts: Promise<ItemMessageAlertRunner> | undefined;
  let staffMessageMail: Promise<{ stop(): Promise<void> }> | undefined;
  let fixityAlerts: Promise<FixityAlertRunner> | undefined;
  let app: FastifyInstance;
  try {
    app = await buildServer({
      env,
      routes,
      ...(options.onlyFor === undefined ? {} : { onlyFor: options.onlyFor }),
      ...(options.logger === undefined ? {} : { logger: options.logger }),
      ...(admin === undefined ? {} : { admin }),
      // The fixed "being built" home pages (D-109), only where the public
      // pages aren't served: with them, `/` is the site's own home page in
      // its theme (D-222).
      publicHomes:
        pages === undefined
          ? publicSites.map((site) => ({
              origin: site.origin,
              siteName: site.siteName ?? "",
            }))
          : [],
      ...(pages === undefined
        ? {}
        : {
            notFoundPage: pages.notFoundPage,
            pageBody: pages.pageBody,
            pageCopy: pages.pageCopy,
          }),
      ...(pages?.gate === undefined ? {} : { publicGate: pages.gate }),
      // Stopped before the server's close finishes: the public counts and
      // the scans running now (S-040 review L5).
      // A request that failed with a 5xx (T-107d): its route's pattern and the error's facts.
      onFailure: (failure) => {
        problems.report({
          source: "request",
          place: failure.route,
          ...(failure.name === undefined ? {} : { errorName: failure.name }),
          errorCode: failure.code,
          frames: framesOf(failure.stack),
        });
      },
      onClose: async () => {
        // A donor's copy still being made is handed to the mailer first (S-1420).
        await pages?.settled();
        // The cron run stays until every queued download has run (D-246).
        await downloadWorker?.stop({ drain: cronRun });
        await cardPictures?.stop();
        await ocrPass?.stop();
        await syncPass?.stop();
        await linkPass?.stop();
        await partnerPass?.stop();
        await datePass?.stop();
        await formatPass?.stop();
        await siteCheckPass;
        await fixityPass?.stop();
        await secondCopyPass?.stop();
        await copyPass?.stop();
        await bagPass?.stop();
        await offsitePass?.stop();
        await archivematicaPass?.stop();
        // Counts of this answer (or since the last write) written before the pools close.
        await usage?.stop();
        await problems.stop();
        // The cron run lets a count in progress finish first (S-178): on
        // shared hosting it is the only place the public browse list and
        // search index are brought up to date.
        if (cronRun) await publicSubjects?.settled();
        await publicSubjects?.stop();
        apiKeys?.stop();
        await automaticUpdates?.stop();
        await updateChecker?.stop();
        await service.stopFileScans();
        await purging;
        await Promise.allSettled([
          cleanup?.stop(),
          notices?.stop(),
          jobNotice?.then((job) => job.stop()),
          itemMessageAlerts?.then((job) => job.stop()),
          staffMessageMail?.then((job) => job.stop()),
          fixityAlerts?.then((job) => job.stop()),
        ]);
        await ownMailer?.close();
      },
    });
  } catch (error) {
    claim.release();
    throw error;
  }
  // Started once the server is built, so a start that fails counts nothing.
  publicSubjects?.start();
  for (const begin of atStart) begin();
  if (typeof options.housekeeping === "object") {
    options.housekeeping.jobsUnderWay?.(() => [
      ...underWay.flatMap(([name, working]) => (working() ? [name] : [])),
      ...(publicSubjects?.working === true ? ["publicCounts"] : []),
    ]);
  }
  // A few minutes after the start, never delaying it (T-106).
  updateChecker?.start();
  automaticUpdates?.start();
  // S-168 (John's answer to Q-27: C): a release an automatic update just
  // installed is on trial until it has run a few minutes; a start after one
  // that didn't last goes back to the release before it, and the system
  // managers are told by email. Never delays or stops the start.
  let healthy: NodeJS.Timeout | undefined;
  if (updates !== null && updates !== undefined) {
    const manager = updates;
    void (async () => {
      try {
        const outcome = await manager.startTrial();
        if (outcome.kind === "watching") {
          healthy = setTimeout(() => {
            void manager.confirmHealthyStart().catch(() => undefined);
          }, HEALTHY_START_MS);
          healthy.unref();
        } else if (outcome.kind === "rolled_back" && mailer !== undefined) {
          const deliver = mailer.deliverUpdateRolledBack;
          for (const email of await systemManagerEmails(options.db)) {
            await deliver({
              email,
              at: outcome.at,
              version: outcome.version,
              to: outcome.to,
            }).catch(() => undefined);
          }
        }
      } catch {
        log({ event: "startup_warning", code: "update_trial" });
      }
    })();
  }
  const timer = setInterval(() => void sweep(), FILE_SWEEP_EVERY_MS);
  timer.unref();
  const lease = setInterval(() => void renew(), FILE_LEASE_EVERY_MS);
  lease.unref();
  // Another server held the lease lock at the start: the renewal is tried
  // again within a minute, not only at the hour (S-052 third review).
  const retry =
    bound.warning === "files_lease_busy" ? setTimeout(() => void renew(), 30_000) : undefined;
  retry?.unref();
  // The purge on a timer only when turned on (S-052; default off).
  // Looked at every hour, and once in each cron run, which ends long before a
  // timer of 25 hours would (S-1443): one is due 25 hours after the last.
  const purgeOnce = async (): Promise<void> => {
    try {
      const last = await millisecondsSincePurge(options.db);
      if (last !== undefined && last < AUTOMATIC_PURGE_EVERY_MS) return;
      const purged = await service.purgeFiles({
        apply: true,
        via: "timer",
        ...(cronRun ? { leaseMs: CRON_PURGE_MS } : {}),
      });
      if (!purged.ok) log({ event: "startup_warning", code: `files_purge_${purged.problem}` });
    } catch (error) {
      jobLog({ event: "service_error", operation: "purgeFiles", ...redactedError(error) });
    }
  };
  const purge = (): void => {
    purging ??= purgeOnce().finally(() => {
      purging = undefined;
    });
  };
  const purgeTimer = automaticPurge ? setInterval(purge, PURGE_LOOK_EVERY_MS) : undefined;
  purgeTimer?.unref();
  if (automaticPurge && cronRun) purge();
  // The scan queue (S-040): what is due now, then every minute. A scanner
  // that doesn't answer is logged; its scans fail and are tried again.
  let scans: ReturnType<typeof setInterval> | undefined;
  if (scanning !== undefined) {
    void pingClamd({ ...scanning.clamd, timeoutMs: Math.min(scanning.clamd.timeoutMs, 5000) })
      .then((answered) => {
        if (!answered) log({ event: "startup_warning", code: "clamd_unreachable" });
      })
      .catch(() => undefined);
    void scan();
    scans = setInterval(() => void scan(), FILE_SCAN_EVERY_MS);
    scans.unref();
  }
  let hostFirst: ReturnType<typeof setTimeout> | undefined;
  let hostEvery: ReturnType<typeof setInterval> | undefined;
  let backups: BackupJob | undefined;
  let kept: { stop(): void } | undefined;
  let closed = false;
  if (options.housekeeping !== false) {
    const times: HousekeepingTimes =
      typeof options.housekeeping === "object" ? options.housekeeping : {};
    // Scheduled backups (T-130a, D-284): made by this background job only,
    // never inside a web request; failures go to the Problems list.
    backups = startBackupJob({
      db: options.db,
      env,
      log: jobLog,
      ...(times.backupFirstAfterMs === undefined ? {} : { firstAfterMs: times.backupFirstAfterMs }),
      ...(times.backupEveryMs === undefined ? {} : { everyMs: times.backupEveryMs }),
    });
    // Imports kept for this job by a process that ended with its answer (S-1468).
    const startKept = setTimeout(() => {
      void import("./import-job-runner.js").then(({ startImportJobs }) => {
        if (closed) return;
        kept = startImportJobs({
          db: options.db,
          service,
          files,
          keyring: keys,
          omekaDir: importFolderFrom(env, "OCULUS_OMEKA_DIR").dir,
          newspaperDir: importFolderFrom(env, "OCULUS_NEWSPAPER_DIR").dir,
          log: jobLog,
          firstAfterMs: 0,
          everyMs: 60_000,
          ...(times.importPartMs === undefined ? {} : { partMs: times.importPartMs }),
        });
      });
    }, times.importFirstAfterMs ?? 60_000);
    startKept.unref();
    kept = {
      stop() {
        clearTimeout(startKept);
      },
    };
    cleanup = startCleanup({
      db: options.db,
      log: jobLog,
      ...(times.cleanupFirstAfterMs === undefined
        ? {}
        : { firstAfterMs: times.cleanupFirstAfterMs }),
      ...(times.cleanupEveryMs === undefined ? {} : { intervalMs: times.cleanupEveryMs }),
    });
    // The host check when one is due (T-111d): soon after start, then hourly.
    // One at a time: a check takes seconds, and one asked for while
    // another runs would find it not saved yet and start a second.
    let checking = false;
    const dueCheck = async (): Promise<void> => {
      if (checking) return;
      checking = true;
      try {
        if (await hostCheckDue(options.db, await versionForChecks(), HOST_CHECK_MAX_AGE_S)) {
          await checkHost("timer");
        }
      } catch (error) {
        jobLog({ event: "service_error", operation: "hostCheck", ...redactedError(error) });
      } finally {
        checking = false;
      }
    };
    hostFirst = setTimeout(() => void dueCheck(), times.hostCheckFirstAfterMs ?? 60_000);
    hostFirst.unref();
    hostEvery = setInterval(() => void dueCheck(), times.hostCheckEveryMs ?? 3_600_000);
    hostEvery.unref();
    // "Someone is guessing your two-step codes" (D-077, D-085), every minute,
    // through the mailer's notice lane. Only with a real sender (SMTP or an
    // email service over HTTPS, S-169, D-280): the development sender tells
    // no one, and a notice it "sent" would hold that person's next one back
    // a day, so the alerts wait until email is set up (S-063 review). With
    // no mailer (tests) there is none either.
    if (mailer !== undefined && realMail) {
      const outbox = mailer.outbox;
      notices = startAlertNotices({
        db: options.db,
        deliver: mailer.deliverAlert,
        log: jobLog,
        room: () => outbox.room("notice"),
        ...(times.noticesEveryMs === undefined ? {} : { intervalMs: times.noticesEveryMs }),
      });
      // Messages from the public (T-196c3): each site's managers, when its
      // setting is on; urgent ones at once, the rest at most hourly. Loaded
      // when needed: one-request start-up stays within its module budget.
      const deliverItemMessages = mailer.deliverItemMessages;
      itemMessageAlerts = import("./item-message-alerts.js").then(({ startItemMessageAlerts }) =>
        startItemMessageAlerts({
          db: options.db,
          deliver: deliverItemMessages,
          log: jobLog,
          room: () => outbox.room("notice"),
          ...(times.noticesEveryMs === undefined ? {} : { intervalMs: times.noticesEveryMs }),
        }),
      );
      // Someone wrote to a person who hasn't opened it (S-3300).
      const { deliverStaffMessages, deliverStaffTickets } = mailer;
      staffMessageMail = import("./staff-message-mail.js").then(({ startStaffMessageMail }) =>
        startStaffMessageMail({
          db: options.db,
          deliver: deliverStaffMessages,
          deliverTickets: deliverStaffTickets,
          log: jobLog,
          room: () => outbox.room("notice"),
          ...(times.noticesEveryMs === undefined ? {} : { intervalMs: times.noticesEveryMs }),
        }),
      );
      // A fixity check found a file changed, missing or unreadable (S-596):
      // system managers, once for each failure.
      const deliverFixityFailed = mailer.deliverFixityFailed;
      fixityAlerts = import("./fixity-alerts.js").then(({ startFixityAlerts }) =>
        startFixityAlerts({
          db: options.db,
          recipients: () => systemManagerEmails(options.db),
          deliver: deliverFixityFailed,
          log: jobLog,
          room: () => outbox.room("notice"),
          ...(times.noticesEveryMs === undefined ? {} : { intervalMs: times.noticesEveryMs }),
        }),
      );
      // The update job stopped (T-127b): system managers, once a day, with the fix.
      if (gitStatusFile !== undefined) {
        const deliverStopped = mailer.deliverUpdateJobStopped;
        const statusFile = gitStatusFile;
        // Loaded when needed: one-request start-up stays within its module budget.
        jobNotice = import("./update-job-notice.js").then(({ startUpdateJobNotice }) =>
          startUpdateJobNotice({
            statusFile,
            recipients: () => systemManagerEmails(options.db),
            deliver: deliverStopped,
            log: jobLog,
            ...(times.updateJobNoticeFirstAfterMs === undefined
              ? {}
              : { firstAfterMs: times.updateJobNoticeFirstAfterMs }),
            ...(times.updateJobNoticeEveryMs === undefined
              ? {}
              : { everyMs: times.updateJobNoticeEveryMs }),
          }),
        );
      }
    }
  }
  app.server.once("close", () => {
    if (healthy !== undefined) clearTimeout(healthy);
    clearInterval(timer);
    clearInterval(lease);
    if (purgeTimer !== undefined) clearInterval(purgeTimer);
    if (retry !== undefined) clearTimeout(retry);
    if (scans !== undefined) clearInterval(scans);
    if (hostFirst !== undefined) clearTimeout(hostFirst);
    if (hostEvery !== undefined) clearInterval(hostEvery);
    backups?.stop();
    closed = true;
    kept?.stop();
    claim.release();
    void thumbnails?.close();
    void iiifRenderer?.close();
  });
  return app;
}

/** A host check is due when the last is older than a day (T-111d). */
const HOST_CHECK_MAX_AGE_S = 86_400;

/** The active system managers' addresses (S-168's notice). */
/** S-290: the notice to every active system manager, by the names the database holds. */
async function notifySystemManagers(
  db: Database,
  deliver: Mailer["deliverSystemManagerNotice"],
  notice: SystemManagerNotice,
): Promise<void> {
  const names = await db.rows<{ id: string; display_name: string }>(sql`
    SELECT id::text AS id, display_name FROM public.users
    WHERE id = ANY(${[notice.subjectId, notice.byId]}::uuid[])`);
  const nameOf = (id: string) => names.find((n) => n.id === id)?.display_name ?? "";
  const at = new Date().toISOString();
  for (const email of await systemManagerEmails(db)) {
    await deliver({
      email,
      what: notice.what,
      subjectName: nameOf(notice.subjectId),
      byName: nameOf(notice.byId),
      ...(notice.action === undefined ? {} : { action: notice.action }),
      at,
    }).catch(() => undefined);
  }
}

async function systemManagerEmails(db: Database): Promise<string[]> {
  const rows = await db.rows<{ email: string }>(sql`
    SELECT email FROM public.users WHERE system_admin AND disabled_at IS NULL`);
  return rows.map((r) => r.email);
}
