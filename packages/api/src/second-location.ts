/**
 * The second storage location (T-144b7, D-549; John's answer 1 to T-144a):
 * a folder the operator names in the server's environment
 * (`OCULUS_SECOND_COPY_DIR`), on another disk, a mounted network share or a
 * bucket the host mounts as a folder, where the background job keeps a
 * second copy of every stored content (second-copy-pass.ts) and the fixity
 * pass checks it (fixity-pass.ts). NDSA Storage Level 2 asks for a second
 * copy in another place; Oculus can't make that place itself, so the
 * install wizard and the host check push for one and warn until it is set.
 *
 * Server settings stay in the server's environment (T-189): nothing here is
 * ever typed into the browser, and no path is shown to it.
 *
 * **The folder** is checked as the backup folder is (D-284) and more: an
 * absolute path; not inside a folder a web server serves, the files folder,
 * the backup folder or Oculus's own folder (nor holding one of them); it
 * must already exist (never made: a missing folder is usually a disk that
 * isn't mounted, and making it would put the "second" copy on the first
 * disk); a real folder, not a link, ours, not open to group or others.
 *
 * **The mark.** Oculus marks the folder as this install's
 * (`SECOND_MARKER`, holding the files folder's install ID) the first time it
 * copies into it, and only when it is empty. A folder marked for another
 * install is refused (two installs would remove each other's copies); one
 * holding other things and no mark is refused (it isn't Oculus's to fill);
 * and one with no mark while copies are recorded as there is refused too:
 * that is a disk not mounted (an empty mount point), never an empty folder
 * to fill again.
 *
 * **The same disk.** An empty, unmarked folder on the files folder's own
 * disk is not filled (`folder_same_disk`): it is most often a mount point
 * whose disk isn't mounted. An operator who means it sets
 * `OCULUS_SECOND_COPY_SAME_DISK=on`; such copies are warned about (they
 * guard against a changed file, not a failed disk).
 *
 * **A hung mount.** Every look is asynchronous and the whole check has
 * `SECOND_LOOK_MS`; past it the answer is `folder_stalled` and the stalled
 * call is left behind (one of Node's file threads, never the event loop).
 *
 * **Moving it.** Move the folder's contents, its mark included, to the new
 * place and change `OCULUS_SECOND_COPY_DIR`. A new empty folder while copies
 * are recorded is refused as a disk not mounted (`folder_lost`).
 *
 * Layout: the files folder's own (`<organization>/sha256/<xx>/<sha256>`,
 * file-store.ts), so the folder can be copied back as it is.
 */
import { randomBytes } from "node:crypto";
import { lstat, open, readFile, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { backupDirFromEnv } from "./scheduled-backups.js";

type Env = Readonly<Record<string, string | undefined>>;

export const SECOND_COPY_DIR_ENV = "OCULUS_SECOND_COPY_DIR";
/** `on`: an operator may keep the second location on the files folder's own disk. */
export const SECOND_COPY_SAME_DISK_ENV = "OCULUS_SECOND_COPY_SAME_DISK";
const FILES_DIR_ENV = "OCULUS_FILES_DIR";
/** The file in the folder's root naming the install it belongs to. */
export const SECOND_MARKER = ".oculus-second-copy";
/** The files folder's own marker (file-store.ts `STORE_MARKER`): its first line is the install's ID. */
const STORE_MARKER = ".oculus-store-id";
/** Looking at the folder may take this long; past it, the folder has stalled (a hung mount). */
export const SECOND_LOOK_MS = 5_000;

/** Path segments that mark a folder a web server serves. */
const PUBLIC_FOLDERS = new Set(["public_html", "www", "htdocs", "httpdocs", "wwwroot"]);
/** An install ID, as the files folder's marker holds it. */
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SecondLocationProblem =
  | "folder_not_absolute"
  | "folder_public"
  | "folder_in_files"
  | "folder_in_backups"
  | "folder_in_app"
  | "folder_missing"
  | "folder_link"
  | "folder_not_folder"
  | "folder_not_owned"
  | "folder_open"
  | "folder_shared"
  | "folder_not_ours"
  | "folder_lost"
  | "folder_same_disk"
  | "folder_stalled"
  | "folder_unusable";

export type SecondLocation =
  | { readonly state: "not_set" }
  | { readonly state: "problem"; readonly problem: SecondLocationProblem }
  | {
      readonly state: "ready";
      /** The folder's real path (never sent to a browser). */
      readonly dir: string;
      /** On the same disk as the files folder (allowed only with `OCULUS_SECOND_COPY_SAME_DISK=on`). */
      readonly sameDisk: boolean;
      /** Marked as this install's (false: empty, and not yet claimed). */
      readonly marked: boolean;
    };

export interface SecondLocationOptions {
  /** Oculus's own code folder (the working folder by default). */
  readonly appDir?: string;
  /** The files folder's install ID; unknown: read from the files folder's marker. */
  readonly installId?: string | undefined;
  /** Marks an empty, unmarked folder as this install's (the copy pass only). */
  readonly claim?: boolean;
  /** Whether copies are recorded as in the second location now (`anySecondCopies`). */
  readonly hasCopies?: boolean;
  /** Tests only: how long a look may take. */
  readonly lookMs?: number;
}

/** Looks that gave up waiting and haven't answered since. */
let stuckLooks = 0;

/** The folder named, or undefined when none is. */
export function secondLocationDir(env: Env): string | undefined {
  const given = env[SECOND_COPY_DIR_ENV]?.trim() ?? "";
  return given === "" ? undefined : given;
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The real path of `path`, or of its nearest existing parent with the rest added. */
async function realish(path: string): Promise<string> {
  const parts: string[] = [];
  let at = path;
  for (;;) {
    try {
      return join(await realpath(at), ...parts.reverse());
    } catch {
      const up = resolve(at, "..");
      if (up === at) return path;
      parts.push(at.slice(up.length + (up.endsWith(sep) ? 0 : 1)));
      at = up;
    }
  }
}

/** Whether two folders overlap (one inside the other, or the same). */
function overlap(a: string, b: string): boolean {
  return inside(a, b) || inside(b, a);
}

/**
 * The second location as configured, checked (see the module header).
 * Every look at the disk is asynchronous and the whole check is limited to
 * `SECOND_LOOK_MS`: a hung mount answers `folder_stalled` (the stalled call
 * is left behind, holding one of Node's file threads, never the event loop).
 */
export async function secondLocation(
  env: Env,
  options: SecondLocationOptions = {},
): Promise<SecondLocation> {
  const dir = secondLocationDir(env);
  if (dir === undefined) return { state: "not_set" };
  if (!isAbsolute(dir)) return { state: "problem", problem: "folder_not_absolute" };
  // A look left behind that still hasn't answered: none more is started, so
  // a hung mount holds one of Node's four file threads, never all of them.
  if (stuckLooks > 0) return { state: "problem", problem: "folder_stalled" };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<SecondLocation>((resolveLate) => {
    timer = setTimeout(() => {
      resolveLate({ state: "problem", problem: "folder_stalled" });
    }, options.lookMs ?? SECOND_LOOK_MS);
  });
  const done = { settled: false };
  const work = look(env, dir, options)
    .catch((): SecondLocation => ({ state: "problem", problem: "folder_unusable" }))
    .finally(() => {
      done.settled = true;
    });
  try {
    const answer = await Promise.race([work, late]);
    if (!done.settled) {
      stuckLooks++;
      void work.finally(() => {
        stuckLooks--;
      });
    }
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

async function look(
  env: Env,
  dir: string,
  options: SecondLocationOptions,
): Promise<SecondLocation> {
  const problem = (p: SecondLocationProblem): SecondLocation => ({ state: "problem", problem: p });
  const real = await realish(resolve(dir));
  if (real.split(sep).some((s) => PUBLIC_FOLDERS.has(s.toLowerCase()))) {
    return problem("folder_public");
  }
  const files = env[FILES_DIR_ENV]?.trim() ?? "";
  const filesReal = files !== "" && isAbsolute(files) ? await realish(resolve(files)) : undefined;
  if (filesReal !== undefined && overlap(filesReal, real)) return problem("folder_in_files");
  const backups = backupDirFromEnv(env);
  if (isAbsolute(backups) && overlap(await realish(resolve(backups)), real)) {
    return problem("folder_in_backups");
  }
  if (overlap(await realish(resolve(options.appDir ?? process.cwd())), real)) {
    return problem("folder_in_app");
  }
  let info;
  try {
    info = await lstat(dir);
  } catch (error) {
    return problem(
      (error as NodeJS.ErrnoException).code === "ENOENT" ? "folder_missing" : "folder_unusable",
    );
  }
  if (info.isSymbolicLink()) return problem("folder_link");
  if (!info.isDirectory()) return problem("folder_not_folder");
  if (typeof process.getuid === "function" && info.uid !== process.getuid()) {
    return problem("folder_not_owned");
  }
  if (process.platform !== "win32" && (info.mode & 0o077) !== 0) return problem("folder_open");
  const kept = await realpath(dir);
  let sameDisk = false;
  if (filesReal !== undefined) {
    try {
      sameDisk = (await stat(filesReal)).dev === info.dev;
    } catch {
      // No files folder to compare with: the host check says so on its own.
    }
  }
  const id = options.installId ?? (await installIdOf(filesReal));
  const mark = await readMark(kept);
  if (mark === "unreadable") return problem("folder_unusable");
  if (mark !== undefined) {
    if (id !== undefined && mark.install !== id) return problem("folder_shared");
    return { state: "ready", dir: kept, sameDisk, marked: true };
  }
  // No mark: an empty folder is Oculus's to fill, unless copies are
  // recorded there (then the disk isn't mounted), or it is on the files
  // folder's own disk (an empty mount point, most often) and the operator
  // didn't say that is meant.
  if (options.hasCopies === true) return problem("folder_lost");
  const entries = (await readdir(kept)).filter((name) => !name.startsWith(`${SECOND_MARKER}.`));
  if (entries.length > 0) return problem("folder_not_ours");
  if (sameDisk && env[SECOND_COPY_SAME_DISK_ENV]?.trim() !== "on") {
    return problem("folder_same_disk");
  }
  if (options.claim === true && id !== undefined && INSTALL_ID.test(id)) {
    if (!(await writeMark(kept, id))) return problem("folder_unusable");
    return { state: "ready", dir: kept, sameDisk, marked: true };
  }
  return { state: "ready", dir: kept, sameDisk, marked: false };
}

/** The install ID in the files folder's marker, if it can be read. */
async function installIdOf(filesDir: string | undefined): Promise<string | undefined> {
  if (filesDir === undefined) return undefined;
  try {
    const path = join(filesDir, STORE_MARKER);
    const info = await lstat(path);
    if (!info.isFile() || info.size > 1024) return undefined;
    const first = (await readFile(path, "utf8")).split("\n")[0]?.trim() ?? "";
    return INSTALL_ID.test(first) ? first : undefined;
  } catch {
    return undefined;
  }
}

/** The install the folder's mark names; undefined when it has none. */
async function readMark(
  dir: string,
): Promise<{ readonly install: string } | undefined | "unreadable"> {
  const path = join(dir, SECOND_MARKER);
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > 512) return "unreadable";
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    const named = (parsed as { install?: unknown } | null)?.install;
    return typeof named === "string" && INSTALL_ID.test(named) ? { install: named } : "unreadable";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : "unreadable";
  }
}

/** Writes the mark through a temporary file, fsynced, then renamed into place. */
async function writeMark(dir: string, installId: string): Promise<boolean> {
  const temp = join(dir, `${SECOND_MARKER}.${randomBytes(8).toString("hex")}`);
  try {
    const handle = await open(temp, "wx", 0o600);
    try {
      await handle.writeFile(`${JSON.stringify({ install: installId })}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, join(dir, SECOND_MARKER));
    return true;
  } catch {
    await rm(temp, { force: true });
    return false;
  }
}

/** Plain words for each problem, for the host check and the Problems list (never a path). */
export const SECOND_LOCATION_WORDS: Readonly<Record<SecondLocationProblem, string>> = {
  folder_not_absolute: `${SECOND_COPY_DIR_ENV} isn't a full path.`,
  folder_public: "The second location is inside a folder the web server serves.",
  folder_in_files: "The second location is inside the files folder, or holds it.",
  folder_in_backups: "The second location is inside the backup folder, or holds it.",
  folder_in_app: "The second location is inside Oculus's own folder, or holds it.",
  folder_missing:
    "The second location's folder doesn't exist. If it is on another disk or a share, the disk may not be mounted.",
  folder_link: "The second location is a link; it must be a real folder.",
  folder_not_folder: "The second location isn't a folder.",
  folder_not_owned: "The second location belongs to another account.",
  folder_open: "Other accounts can read or write the second location.",
  folder_shared: "The second location is marked as another Oculus install's.",
  folder_not_ours:
    "The second location holds other files and isn't marked as Oculus's; Oculus only fills an empty folder.",
  folder_lost:
    "The second location has lost Oculus's mark although copies are recorded there: its disk may not be mounted. If the folder was moved on purpose, move its contents (the mark included) along with it.",
  folder_same_disk:
    "The second location is an empty folder on the files folder's own disk, so Oculus doesn't fill it: it is often a disk that isn't mounted. Set OCULUS_SECOND_COPY_SAME_DISK=on if a folder on the same disk is meant.",
  folder_stalled:
    "The second location didn't answer in time: a network share or mounted disk may have stopped responding.",
  folder_unusable: "The second location couldn't be read.",
};
