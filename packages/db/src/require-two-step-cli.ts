/**
 * `npm run db:require-two-step` (T-105b, D-216): for a database that moves
 * from the desktop version to a server. Removes the desktop mark that `npm
 * run desktop:database` made, so two-step sign-in is required for everyone
 * again; every session ends now, and each person sets it up at their next
 * sign-in. Run it as the database **owner** (`OCULUS_DATABASE_URL` naming
 * the owner, as `npm run db:migrate` does): the server's own role can't
 * change the mark. The URL is never printed, since it may hold a password.
 *
 * Exit codes: 0 done (or there was no mark), 1 failed, 2 usage.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase } from "./client.js";
import { unmarkDesktopInstall } from "./desktop-install.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";

/** Runs the command; returns the exit code. */
export async function runRequireTwoStepCli(
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const connectionString = env[DATABASE_URL_VARIABLE];
  if (connectionString === undefined || connectionString.trim() === "") {
    err(
      `${DATABASE_URL_VARIABLE} is not set. Set it to the database's owner connection, as for npm run db:migrate.`,
    );
    return 2;
  }
  let owner: ReturnType<typeof openDatabase>;
  try {
    owner = openDatabase(connectionString, { applicationName: "oculus-require-two-step", max: 1 });
  } catch {
    err(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  try {
    const removed = await unmarkDesktopInstall(owner);
    out(
      removed
        ? "Two-step sign-in is required again: everyone was signed out, and each person sets it up at their next sign-in."
        : "Nothing to do: this database isn't marked as a desktop install, so two-step sign-in is already required.",
    );
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    err(
      code === "42501"
        ? "Only the database owner can change this. Set OCULUS_DATABASE_URL to the owner's connection, as for npm run db:migrate."
        : `It failed${typeof code === "string" ? ` (${code})` : ""}. Nothing was changed.`,
    );
    return 1;
  } finally {
    await owner.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runRequireTwoStepCli(
    process.env,
    (line) => {
      console.log(line);
    },
    (line) => {
      console.error(line);
    },
  );
}
