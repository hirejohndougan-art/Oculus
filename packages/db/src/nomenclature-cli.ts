/**
 * `npm run nomenclature:load -- <file>` (S-558a, D-588): loads Nomenclature
 * 4.0's terms and hierarchy from a file the organization downloaded (the
 * columns core's `readNomenclatureFile` reads), replacing what was loaded
 * before, in one transaction. Run it as the database **owner**
 * (`OCULUS_DATABASE_URL` naming the owner, as `npm run db:migrate` does). A
 * file with problems loads nothing and lists them. The URL is never printed.
 *
 * Exit codes: 0 loaded, 1 failed, 2 usage or a file with problems.
 */
import { readFileSync, realpathSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { readNomenclatureFile } from "@oculus/core/nomenclature";
import { openDatabase } from "./client.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";
import { replaceNomenclature } from "./nomenclature.js";

/** Runs the command; returns the exit code. */
export async function runNomenclatureCli(
  args: readonly string[],
  env: Record<string, string | undefined>,
  out: (line: string) => void,
  err: (line: string) => void,
): Promise<number> {
  const file = args[0];
  if (file === undefined || args.length !== 1) {
    err("Usage: npm run nomenclature:load -- <file.csv>");
    return 2;
  }
  const connectionString = env[DATABASE_URL_VARIABLE];
  if (connectionString === undefined || connectionString.trim() === "") {
    err(
      `${DATABASE_URL_VARIABLE} is not set. Set it to the database's owner connection, as for npm run db:migrate.`,
    );
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    err("The file can't be read.");
    return 2;
  }
  const read = readNomenclatureFile(text.replace(/^\uFEFF/, ""));
  if (!read.ok) {
    err("Nothing was loaded. The file has these problems:");
    for (const i of read.issues) err(`  row ${String(i.path[0] ?? "?")}: ${i.message}`);
    return 2;
  }
  const owner = openDatabase(connectionString, { applicationName: "oculus-nomenclature", max: 1 });
  try {
    const count = await owner.transaction((q) =>
      replaceNomenclature(q, read.value, basename(file)),
    );
    out(`Loaded ${String(count)} Nomenclature terms from ${basename(file)}.`);
    return 0;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    err(
      code === "42501"
        ? "Only the database owner can load Nomenclature. Set OCULUS_DATABASE_URL to the owner's connection."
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
  process.exitCode = await runNomenclatureCli(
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
