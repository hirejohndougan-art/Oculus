/**
 * The background jobs for one-request-at-a-time hosting (cgi.ts): the host's
 * cron starts this every few minutes. It builds the server with the cleanup
 * and the two-step alert notices on (the cleanup runs at once), lets them
 * work for `OCULUS_CRON_SECONDS` (default 50), then closes and exits. Nothing
 * listens on a port. Run it through `with-env.js` so it reads `~/oculus.env`
 * by the same rule as `index.php` (D-225):
 * `node packages/api/dist/with-env.js ~/oculus.env -- node packages/api/dist/cgi-cron.js`.
 * With no virus scanner set up it says so once per run, which `cgi.js`
 * leaves to it. Each run's start and end are recorded (T-111e, D-242), so
 * the health screen and the Problems list can say when cron has stopped.
 *
 * It also runs the public sites' background pass (S-178): the counts, the
 * stored datestamps the browse page, "recent additions" and the sitemap
 * list, and the public search index. A request's own process can't: it
 * closes as soon as it has answered, before a pass ends. So this run opens
 * the public reader's pool (`OCULUS_PUBLIC_DATABASE_URL`) and sees the
 * public sites the same way `cgi.js` does, path sites included (D-230), and
 * lets a pass in progress finish before it closes. Without the public pool
 * (no public sites) it does what it did before.
 *
 * It deletes request bodies index.php spooled to a file and left behind
 * (older than six hours: the PHP process was killed; S-199, D-282).
 *
 * BUILT, NOT REVIEWED (John, 2026-12-01).
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  openDatabase,
  readCronRuns,
  recordCronEnd,
  recordCronStart,
  type Database,
  type DatabaseOptions,
} from "@oculus/db";
import { writerConnectionRefusal } from "./admin-cli.js";
import { buildAdminServer, defaultLog, type AdminServerOptions } from "./admin-server.js";
import { MAIL_WAIT_MS, mailerFromEnv, type Mailer } from "./mail.js";
import {
  loadPathSites,
  pathSitesFromEnv,
  replaceStandIns,
  withPathSites,
  type PathSites,
} from "./path-sites.js";
import { publicPoolOptions } from "./public-api.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import { bodyDirOf, sweepSpooledBodies } from "./spooled-body.js";
import { sweepCompileCache } from "./compile-cache.js";
import { cardCopiesDir, removeOldCardCopies } from "./static-cache.js";
import { backupsIdle } from "./scheduled-backups.js";
import { CGI_POOL_SIZE, staffPoolOptions } from "./staff-pool.js";

/**
 * The cron run's writer pool: the staff pool's time limits (S-063), so a
 * stuck lock ends the run's cleanup with an error instead of holding it.
 */
export function cronPoolOptions(): DatabaseOptions {
  return staffPoolOptions("oculus-cron", CGI_POOL_SIZE);
}

/**
 * How often the alert notices run inside one cron run of `holdMs`: at most
 * every minute, and at least twice per run, so a run always sends them
 * whatever order its timers fire in (S-063 review; an interval equal to the
 * hold raced the hold's own timer).
 */
export function cronNoticesEveryMs(holdMs: number): number {
  return Math.max(10, Math.min(60_000, Math.floor(holdMs / 2)));
}

export async function runCgiCron(
  env: Readonly<Record<string, string | undefined>>,
  err: (line: string) => void,
  /** Already-loaded admin files (tests: the gate's tests run before the build). */
  server: Pick<AdminServerOptions, "adminFiles"> = {},
): Promise<number> {
  const url = env.OCULUS_DATABASE_URL;
  if (url === undefined || url.trim() === "") {
    err("OCULUS_DATABASE_URL is not set.");
    return 2;
  }
  const seconds = Number(env.OCULUS_CRON_SECONDS ?? "50");
  const holdMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 50_000;
  // The public sites as cgi.js sees them, path sites included (D-230), so
  // the pass counts the same sites at the same origins the pages are read at.
  let envPaths: PathSites | undefined;
  try {
    envPaths = pathSitesFromEnv(env);
  } catch (error) {
    err(`Oculus cron did not run: ${error instanceof Error ? error.message : "bad settings"}`);
    return 1;
  }
  // An address the driver can't use is said in words, never its value (S-1542).
  let db: Database;
  try {
    db = openDatabase(url, cronPoolOptions());
  } catch (error) {
    err(`Oculus cron did not run: ${error instanceof Error ? error.message : "bad settings"}`);
    return 1;
  }
  // With the names kept in Oculus (S-197, D-289).
  const paths = await loadPathSites(env, envPaths, db, err);
  const serverEnv: Record<string, string | undefined> = {
    OCULUS_TRUSTED_PROXY: "loopback",
    ...(paths === undefined ? env : withPathSites(env, paths)),
  };
  const publicUrl = env[PUBLIC_DATABASE_URL_ENV];
  let publicDb: Database | undefined;
  let mailer: Mailer | undefined;
  let app: Awaited<ReturnType<typeof buildAdminServer>> | undefined;
  let started = false;
  let crashWatchOver: () => void = () => undefined;
  let underWay: () => readonly string[] = () => [];
  try {
    if (publicUrl !== undefined && publicUrl.trim() !== "") {
      publicDb = openDatabase(publicUrl, publicPoolOptions());
    }
    const refusal = await writerConnectionRefusal(db, env);
    if (refusal !== undefined) throw new Error(refusal);
    // Before the server starts, so this run's own host check sees it (T-111e).
    const last = await readCronRuns(db);
    await recordCronStart(db);
    started = true;
    // What died since the last run without a word to the database (S-952).
    const { watchForCrashes } = await import("./crash-watch.js");
    crashWatchOver = await watchForCrashes(db, env, {
      lastRunAt: last === undefined ? undefined : Date.now() - last.sinceStartSeconds * 1000,
      underWay: () => underWay(),
      say: err,
    });
    // Bodies index.php spooled for requests that never ended cleanly (the
    // PHP process killed): it deletes its own otherwise (S-199, D-282).
    await sweepSpooledBodies(bodyDirOf(env));
    // One-request mode's kept compiled code, when it is old (S-997).
    sweepCompileCache(env);
    // Public cards' copies older than an hour, the backstop for a change
    // Oculus didn't see (S-258, D-390).
    const web = cardCopiesDir(env);
    if (web !== undefined) removeOldCardCopies(web);
    // Visits to saved pages, which Oculus never saw (S-1004): never the
    // reason the run fails.
    try {
      const { countSavedVisits, savedVisitsFile } = await import("./saved-visits.js");
      const { addUsageCounts } = await import("@oculus/db/on-demand");
      await countSavedVisits(savedVisitsFile(env), (rows) => addUsageCounts(db, rows));
    } catch {
      err("Oculus could not count the visits to saved pages.");
    }
    // Counted pages' messages index.php kept (S-1428), the same way.
    try {
      const { countKeptHits, keptHitsFile } = await import("./kept-hits.js");
      const { loadSecretKeyring, sealKeyFor } = await import("@oculus/db");
      const key = sealKeyFor(loadSecretKeyring(serverEnv), "visitor insights");
      await countKeptHits(keptHitsFile(env), db, key);
    } catch {
      err("Oculus could not count the visitors' messages it kept.");
    }
    mailer = mailerFromEnv(serverEnv, { log: defaultLog });
    app = await buildAdminServer({
      db,
      env: serverEnv,
      logger: false,
      mailer,
      log: defaultLog,
      servingMode: "one-request",
      // It answers nobody, so it reads none of the admin's build (S-1423).
      adminFiles: new Map(),
      ...server,
      housekeeping: {
        cleanupFirstAfterMs: 10,
        noticesEveryMs: cronNoticesEveryMs(holdMs),
        // A host check when one is due (T-111d): daily, and after an update.
        hostCheckFirstAfterMs: 10,
        // A scheduled backup when one is due (T-130a).
        backupFirstAfterMs: 10,
        // A part of an import a request kept for it (S-1468).
        importFirstAfterMs: 10,
        // Whether the update job has stopped (T-127): one look a run; the
        // default first look, half an hour in, never comes in a run this short.
        updateJobNoticeFirstAfterMs: 10,
        jobsUnderWay: (names) => {
          underWay = names;
        },
      },
      ...(paths === undefined
        ? {}
        : { publicAddress: (origin: string) => replaceStandIns(paths, origin) }),
      // The public pass (S-178) on the writer's pool, as cgi.js gives it.
      ...(publicDb === undefined ? {} : { publicDb, countsDb: db, oaiDb: db }),
    });
    // Emails a request's process, or the last run, couldn't send (S-1412).
    const later = await import("./mail-later.js");
    await later.sendKept(db, env, mailer).catch(() => {
      err("Oculus could not read the emails kept to be sent again.");
    });
    await new Promise((resolve) => setTimeout(resolve, holdMs));
    // A backup this run started is finished, not cut off (T-130a): it may
    // take longer than the hold; the next cron run can't start a second.
    await backupsIdle();
    // Nor is the part of a long import it began (S-1468): minutes, not the
    // whole import, and the next run goes on from there.
    await (await import("./import-job-runner.js")).importPartsIdle();
    await recordCronEnd(db, "ok").catch(() => undefined);
    return 0;
  } catch (error) {
    err(`Oculus cron did not run: ${error instanceof Error ? error.message : "unknown error"}`);
    if (started) await recordCronEnd(db, "failed").catch(() => undefined);
    return 1;
  } finally {
    await app?.close().catch(() => undefined);
    // A notice handed over in the run's last moments still goes (S-1410).
    await mailer?.flush(MAIL_WAIT_MS);
    await mailer
      ?.close(async (left) => (await import("./mail-later.js")).keepForLater(db, env, left))
      .catch(() => undefined);
    await publicDb?.close().catch(() => undefined);
    await db.close().catch(() => undefined);
    crashWatchOver();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const code = await runCgiCron(process.env, (line) => {
    console.error(line);
  });
  process.exit(code);
}
