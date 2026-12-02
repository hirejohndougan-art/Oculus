/**
 * `node packages/db/dist/grant-cli.js <writer role>`: gives the writer role
 * its privileges (`grantWriterRole`, D-067) in the database named by
 * `OCULUS_DATABASE_URL`, connected as the owner of the tables (the
 * migrating role). Run after migrations, so tables a new migration made get
 * the writer's grants too (T-060, D-092). The URL is never printed.
 * `grant-cli.js --reader <role>` gives the public sites' reader its one
 * grant instead (`grantPublicReaderRole`, D-080; D-230), for servers: only
 * the desktop launcher could make one before.
 * Exit codes: 0 done, 1 failed, 2 usage.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDatabase } from "./client.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";
import {
  HOST_WRITER_CREATE_VARIABLE,
  foreignOwnedObjects,
  foreignOwnedRefusal,
  hostWriterCreateFrom,
} from "./host-writer-create.js";
import {
  grantPublicReaderRole,
  grantWriterRole,
  identityGrantHint,
  reservedRoleName,
} from "./roles.js";

const USAGE =
  "Usage: node packages/db/dist/grant-cli.js <writer role>, or --reader <public reader role> (lower case, digits and _)";

export async function runGrantCli(
  args: readonly string[],
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const reader = args[0] === "--reader";
  const rest = reader ? args.slice(1) : args;
  const [role] = rest;
  if (
    rest.length !== 1 ||
    role === undefined ||
    !/^[a-z_][a-z0-9_]{0,62}$/.test(role) ||
    reservedRoleName(role)
  ) {
    err(USAGE);
    return 2;
  }
  const hostWriterCreate = hostWriterCreateFrom(env);
  if (hostWriterCreate === undefined) {
    err(`${HOST_WRITER_CREATE_VARIABLE} must be on or off.`);
    return 2;
  }
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    err(`${DATABASE_URL_VARIABLE} is not set.`);
    return 2;
  }
  let db: ReturnType<typeof openDatabase>;
  try {
    db = openDatabase(url, { applicationName: "oculus-grant" });
  } catch {
    err(`${DATABASE_URL_VARIABLE} is not a usable postgresql:// URL (its value is not shown).`);
    return 2;
  }
  try {
    // D-226: nothing of anyone else's in the database the owner works in.
    const found = hostWriterCreate ? await foreignOwnedObjects(db) : [];
    if (found.length > 0) {
      err(`Grant refused: ${foreignOwnedRefusal(found)}`);
      return 1;
    }
    if (reader) {
      await db.transaction((tx) => grantPublicReaderRole(tx, role));
      out(`Done: the public reader's privileges granted to ${role}.`);
      return 0;
    }
    const granted = await db.transaction((tx) => grantWriterRole(tx, role));
    out(`Done: the writer's privileges granted to ${role}.`);
    // Not a failure: the purge of removed files waits for it (S-052).
    if (!granted.identityReadable) out(identityGrantHint(role));
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    err(`Grant failed${typeof code === "string" ? ` (${code})` : ""}.`);
    return 1;
  } finally {
    await db.close();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runGrantCli(
    process.argv.slice(2),
    process.env,
    (line) => {
      console.log(line);
    },
    (line) => {
      console.error(line);
    },
  );
}
