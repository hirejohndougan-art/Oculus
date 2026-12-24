/**
 * `npm run db:manager-password` (S-139, D-870): sets a new password for a
 * system manager whose password was stored the old way, so an update that
 * stops accepting those (0891) never locks out the last one. For when
 * nobody can sign in with the version before the update (a database put
 * back from an old backup, say) and email can't bring a reset link.
 *
 * It changes only an active system manager's account whose password isn't
 * one Oculus accepts today: a password that works is changed from the
 * sign-in page or by another system manager, never here. The usual password
 * rules hold, every session of the account ends, and two-step sign-in
 * stays. `OCULUS_DATABASE_URL` names the database (the owner's or the
 * server's account); the password is typed twice and never shown, taken
 * from the environment or printed.
 *
 * Exit codes: 0 done, 1 refused or failed, 2 usage.
 */
import {
  checkNewPassword,
  hashPassword,
  isPasswordHash,
  normalizeEmail,
  type UserId,
} from "@oculus/core";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { redact, secretsOf } from "./backup-connection.js";
import { openDatabase, type Database } from "./client.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";
import { endAllSessionsForUser } from "./sessions.js";
import { sql } from "./sql.js";
import { terminalAsk, type Ask } from "./terminal-ask.js";

type Line = (line: string) => void;

const NOT_NEEDED =
  "No active system manager with that email address needs this: either the address is wrong, or the password already works and is changed from the sign-in page. Nothing was changed.";

/** Runs the command; returns the exit code. */
export async function runManagerPasswordCli(
  env: Readonly<Record<string, string | undefined>>,
  ask: Ask,
  rawOut: Line,
  rawErr: Line,
): Promise<number> {
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    rawErr(`${DATABASE_URL_VARIABLE} is not set. Set it to Oculus's database.`);
    return 2;
  }
  let db: Database;
  try {
    db = openDatabase(url, { applicationName: "oculus-manager-password", max: 1 });
  } catch {
    rawErr(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  const secrets = secretsOf(url);
  const err: Line = (line) => {
    rawErr(redact(line, secrets));
  };
  try {
    const typed = await ask("The system manager's email address: ", { secret: false });
    const email = typed === undefined ? undefined : normalizeEmail(typed);
    if (email === undefined) {
      err("That isn't an email address. Nothing was changed.");
      return 1;
    }
    const [found] = await db.rows<{ id: UserId; name: string; hash: string | null }>(sql`
      SELECT id::text AS id, display_name AS name, password_hash AS hash FROM public.users
      WHERE email = ${email} AND system_admin AND disabled_at IS NULL`);
    if (found === undefined || isPasswordHash(found.hash)) {
      err(NOT_NEEDED);
      return 1;
    }
    const password = await ask("A new password (not shown): ", { secret: true });
    const checked = checkNewPassword(password, { email, displayName: found.name });
    if (!checked.ok) {
      for (const problem of checked.issues) err(problem.message);
      err("Nothing was changed.");
      return 1;
    }
    if ((await ask("The same password again: ", { secret: true })) !== password) {
      err("The two passwords aren't the same. Nothing was changed.");
      return 1;
    }
    const hash = await hashPassword(checked.value);
    const changed = await db.transaction(async (tx) => {
      // Only if the account is still as it was read.
      const n = await tx.execute(sql`
        UPDATE public.users SET password_hash = ${hash}, password_changed_at = clock_timestamp()
        WHERE id = ${found.id}::uuid AND system_admin AND disabled_at IS NULL
          AND password_hash IS NOT DISTINCT FROM ${found.hash}`);
      if (n === 1) await endAllSessionsForUser(tx, found.id);
      return n === 1;
    });
    if (!changed) {
      err(NOT_NEEDED);
      return 1;
    }
    rawOut(
      "The password is set. Sign in with it, and with your two-step code as before. If an update was refused, run it again now.",
    );
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    err(`It failed${typeof code === "string" ? ` (${code})` : ""}. Nothing was changed.`);
    return 1;
  } finally {
    await db.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const terminal = terminalAsk();
  process.exitCode = await runManagerPasswordCli(
    process.env,
    terminal.ask,
    (line) => {
      console.log(line);
    },
    (line) => {
      console.error(line);
    },
  );
  terminal.close();
}
