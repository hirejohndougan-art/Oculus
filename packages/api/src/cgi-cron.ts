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
 * BUILT, NOT REVIEWED (John, 2026-12-01).
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase, recordCronEnd, recordCronStart, type DatabaseOptions } from "@oculus/db";
import { writerConnectionRefusal } from "./admin-cli.js";
import { buildAdminServer, defaultLog, type AdminServerOptions } from "./admin-server.js";
import { mailerFromEnv, type Mailer } from "./mail.js";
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
  const serverEnv: Record<string, string | undefined> = {
    OCULUS_TRUSTED_PROXY: "loopback",
    ...env,
  };
  const db = openDatabase(url, cronPoolOptions());
  let mailer: Mailer | undefined;
  let app: Awaited<ReturnType<typeof buildAdminServer>> | undefined;
  let started = false;
  try {
    const refusal = await writerConnectionRefusal(db, env);
    if (refusal !== undefined) throw new Error(refusal);
    // Before the server starts, so this run's own host check sees it (T-111e).
    await recordCronStart(db);
    started = true;
    mailer = mailerFromEnv(serverEnv, { log: defaultLog });
    app = await buildAdminServer({
      db,
      env: serverEnv,
      logger: false,
      mailer,
      log: defaultLog,
      servingMode: "one-request",
      ...server,
      housekeeping: {
        cleanupFirstAfterMs: 10,
        noticesEveryMs: cronNoticesEveryMs(holdMs),
        // A host check when one is due (T-111d): daily, and after an update.
        hostCheckFirstAfterMs: 10,
      },
    });
    await new Promise((resolve) => setTimeout(resolve, holdMs));
    await recordCronEnd(db, "ok").catch(() => undefined);
    return 0;
  } catch (error) {
    err(`Oculus cron did not run: ${error instanceof Error ? error.message : "unknown error"}`);
    if (started) await recordCronEnd(db, "failed").catch(() => undefined);
    return 1;
  } finally {
    await app?.close().catch(() => undefined);
    await mailer?.close().catch(() => undefined);
    await db.close().catch(() => undefined);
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
