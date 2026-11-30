/**
 * Where the desktop tests make their settings folders (S-100).
 *
 * `checkSettingsFolder` (S-034c) rightly refuses a settings folder that sits
 * anywhere below a folder other people can write to, unless that folder has
 * the sticky bit, as `/tmp` does. So a test that makes its folder straight
 * under `os.tmpdir()` fails with `settings_exposed` whenever `TMPDIR` points
 * at a folder with mode 777 and no sticky bit. `privateTempFolder` uses the
 * temporary folder when nobody else could change what is in it, and
 * otherwise the repository's own `.gate/tmp` (never committed; made with
 * mode 700), so the tests don't depend on the temporary folder's mode. If
 * neither will do, it says so once, plainly, instead of failing each test
 * with a refusal about its settings.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { changeableByOthers } from "./desktop.js";

const FALLBACK = fileURLToPath(new URL("../../../.gate/tmp", import.meta.url));

/**
 * The folder new test folders go in: `temporary` (default `os.tmpdir()`) if
 * nobody else could change a folder made in it, else `fallback` (made if
 * missing). Where there are no user IDs (Windows), always `temporary`.
 */
export function privateTempParent(
  temporary: string = tmpdir(),
  fallback: string = FALLBACK,
  uid: number | undefined = typeof process.getuid === "function" ? process.getuid() : undefined,
): string {
  if (uid === undefined) return temporary;
  // Judged through a folder of ours made inside: a sticky parent others can
  // write to (as /tmp) is fine for what is in it, though it would not pass
  // as a settings folder itself.
  const probe = (parent: string): string | undefined => {
    const made = mkdtempSync(join(parent, "oculus-probe-"));
    try {
      return changeableByOthers(made, uid);
    } finally {
      rmSync(made, { recursive: true, force: true });
    }
  };
  if (probe(temporary) === undefined) return temporary;
  mkdirSync(fallback, { recursive: true, mode: 0o700 });
  const problem = probe(fallback);
  if (problem === undefined) return fallback;
  throw new Error(
    `The desktop tests need a folder nobody else on this computer can change. The temporary folder (${temporary}) is open to everyone without the sticky bit, and so is the fallback (${problem}). Set TMPDIR to a folder with mode 1777 (as /tmp) or to one only you can write to.`,
  );
}

/** A new, empty folder for one test, named `<prefix>XXXXXX`, where nobody else can change it. */
export function privateTempFolder(prefix: string): string {
  return mkdtempSync(join(privateTempParent(), prefix));
}
