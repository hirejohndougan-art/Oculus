/**
 * `npm run admin` (after `npm run build`): starts the admin's server
 * (admin-server.ts) for the database named by `OCULUS_DATABASE_URL`, on
 * `OCULUS_HOST` (default 127.0.0.1) and `OCULUS_PORT` (default 3000), with
 * the public sites' reader connection from `OCULUS_PUBLIC_DATABASE_URL`
 * when it is set (T-050a, D-090), and then a one-connection staff pool for
 * the public Subjects counts (S-038, D-106). The
 * URL, the secret key and every other value stay out of the output; a
 * refusal to start prints only its reason and exits 1.
 *
 * Deployment (D-035, T-050, T-051) decides how this runs in production.
 * Email goes through the mailer the environment configures (mail.ts,
 * D-085): SMTP in production (it refuses to start without it), the
 * development sender otherwise. The two-step alert notices (every minute) and
 * the cleanup (hourly) run inside the server (admin-server.ts, S-063). The
 * staff pool has S-063's time limits (staff-pool.ts). The server (and with it
 * those jobs), the mailer's outbox and the pools are closed on SIGINT and
 * SIGTERM.
 *
 * It refuses to start unless `OCULUS_DATABASE_URL` connects as the plain
 * writer role D-067 asks for (`checkWriterConnection`, S-062): not a
 * superuser, not the owner, and holding every privilege `grantWriterRole`
 * gives, so a role a new migration's tables weren't granted to (after an
 * update) is named before any request fails on them.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  HOST_WRITER_CREATE_VARIABLE,
  checkWriterConnection,
  desktopInstall,
  hostWriterCreateFrom,
  openDatabase,
  type Queryable,
} from "@oculus/db";
import { buildAdminServer, defaultLog } from "./admin-server.js";
import { mailerFromEnv, type Mailer } from "./mail.js";
import { PUBLIC_DATABASE_URL_ENV } from "./public-sites.js";
import { oaiPoolOptions } from "./oai-pmh.js";
import { publicPoolOptions } from "./public-api.js";
import { staffPoolOptions } from "./staff-pool.js";

const DATABASE_URL_VARIABLE = "OCULUS_DATABASE_URL";

/**
 * Why `db` can't be the server's connection (S-062, D-067), or undefined
 * when it is the plain writer. Names the problems' codes, never a value or
 * the URL; when all that's wrong is that the role may CREATE in the
 * database or a schema (a shared host grants every linked user both), it
 * also gives the exact REVOKE statements to ask the host for (D-222), which
 * name the database, the schema and the role.
 */
export async function writerConnectionRefusal(
  db: Queryable,
  /** Read for `OCULUS_ALLOW_HOST_WRITER_CREATE` (D-223) only. */
  env: Readonly<Record<string, string | undefined>> = {},
): Promise<string | undefined> {
  const allowHostCreate = hostWriterCreateFrom(env);
  if (allowHostCreate === undefined) return `${HOST_WRITER_CREATE_VARIABLE} must be on or off.`;
  let problems: readonly { readonly code: string; readonly message: string }[];
  try {
    problems = await checkWriterConnection(db, { allowHostCreate });
  } catch {
    return `${DATABASE_URL_VARIABLE}: the database account can't be checked (is the database running and reachable?)`;
  }
  if (problems.length === 0) return undefined;
  const codes = [...new Set(problems.map((p) => p.code))].sort();
  const missingOnly = codes.every((code) => code === "missing_privilege");
  // Only when CREATE is all that's wrong (a shared host's writer, D-222):
  // then the REVOKE to ask the host for, which names the database and role.
  const create = (code: string): boolean => code === "database_create" || code === "schema_create";
  const ask = codes.every((code) => create(code) || code === "missing_privilege")
    ? ` ${problems
        .filter((p) => create(p.code))
        .map((p) => p.message)
        .join(" ")}`
    : "";
  return missingOnly
    ? `${DATABASE_URL_VARIABLE}'s role lacks some of the writer's privileges (missing_privilege), usually tables from an update that weren't granted to it. Run the running release's packages/db/dist/grant-cli.js <writer role> (under <updates folder>/current on a server) with OCULUS_DATABASE_URL set to the owner's account, then start again (D-067).`
    : `${DATABASE_URL_VARIABLE} must connect as the plain writer role made for Oculus (grantWriterRole, D-067), never a superuser or the owner; found: ${codes.join(", ")}.${ask}`;
}

/** Starts the server; resolves with the exit code if it doesn't start. */
export async function runAdminCli(
  env: Readonly<Record<string, string | undefined>>,
  err: (line: string) => void,
): Promise<number | undefined> {
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    err(`${DATABASE_URL_VARIABLE} is not set.`);
    return 2;
  }
  const port = Number(env.OCULUS_PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    err("OCULUS_PORT must be a port number.");
    return 2;
  }
  let db: ReturnType<typeof openDatabase>;
  try {
    db = openDatabase(url, staffPoolOptions("oculus-admin"));
  } catch {
    // The parser's message can quote the URL, which may hold a password.
    err(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  const publicUrl = env[PUBLIC_DATABASE_URL_ENV];
  let publicDb: ReturnType<typeof openDatabase> | undefined;
  if (publicUrl !== undefined && publicUrl.trim() !== "") {
    try {
      publicDb = openDatabase(publicUrl, publicPoolOptions());
    } catch {
      await db.close();
      err(`${PUBLIC_DATABASE_URL_ENV} is not a usable postgresql:// URL (its value is not shown).`);
      return 2;
    }
  }
  // The public Subjects counts' own pool on the staff role (S-038): one
  // connection, so a count never takes one from staff saves.
  const countsDb =
    publicDb === undefined
      ? undefined
      : openDatabase(url, { applicationName: "oculus-counts", max: 1 });
  // OAI-PMH's own pool on the staff role (S-051): a bounded wait for a
  // connection and a client-side query limit, never the staff pool's queue.
  const oaiDb = publicDb === undefined ? undefined : openDatabase(url, oaiPoolOptions());
  const closePools = async (): Promise<void> => {
    // All of them, whatever happens to any.
    await Promise.allSettled([db.close(), publicDb?.close(), countsDb?.close(), oaiDb?.close()]);
  };
  let mailer: Mailer | undefined;
  // Closed on a failed start too, so the Subjects counts stop before the pools (S-038).
  let built: { close: () => Promise<unknown> } | undefined;
  try {
    // Before anything else starts (S-062): the service must write as the plain writer.
    const refusal = await writerConnectionRefusal(db, env);
    if (refusal !== undefined) throw new Error(refusal);
    // T-105b (D-216): a desktop database (a desktop backup restored here,
    // say) keeps its mark; npm run admin never skips the second step, but
    // the mark should go before this server is used.
    if (await desktopInstall(db)) {
      err(
        "This database carries the desktop version's mark (two-step sign-in optional). This server still asks everyone for it; to remove the mark, run npm run db:require-two-step as the database owner.",
      );
    }
    mailer = mailerFromEnv(env, { log: defaultLog });
    // After an update with OCULUS_UPDATE_RESTART=exit (T-060, D-092): stop
    // cleanly so the host's process manager starts the new version.
    let restarting = false;
    const restart = (): void => {
      if (restarting) return;
      restarting = true;
      void app
        .close()
        .then(() => mailer?.close())
        .then(closePools)
        .finally(() => process.exit(0));
    };
    const app = await buildAdminServer({
      db,
      env,
      logger: true,
      mailer,
      log: defaultLog,
      requestRestart: restart,
      ...(publicDb === undefined ? {} : { publicDb }),
      ...(countsDb === undefined ? {} : { countsDb }),
      ...(oaiDb === undefined ? {} : { oaiDb }),
    });
    built = app;
    const close = (): void => {
      void app
        .close()
        .then(() => mailer?.close())
        .then(closePools);
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
    await app.listen({ host: env.OCULUS_HOST ?? "127.0.0.1", port });
    return undefined;
  } catch (error) {
    await built?.close().catch(() => undefined);
    await mailer?.close();
    await closePools();
    // Startup refusals name the variable and the reason, never a value.
    err(`Oculus did not start: ${error instanceof Error ? error.message : "unknown error"}`);
    return 1;
  }
}

// Through a link too: the host starts `<updates folder>/current/…` (T-060), and
// Node gives this module its real path.
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const code = await runAdminCli(process.env, (line) => {
    console.error(line);
  });
  if (code !== undefined) process.exitCode = code;
}
