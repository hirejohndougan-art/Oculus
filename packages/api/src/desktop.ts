/**
 * The desktop launcher's parts (T-056, D-088): where its settings live, the
 * database it uses, the secret key it keeps, the browser it opens the admin
 * in, and the lock that stops two launchers sharing one window profile.
 * `desktop-cli.ts` puts them together as `npm run desktop`.
 *
 * Everything here stays inside D-002: no Electron and no bundled PostgreSQL
 * (both ship LGPL parts). The window is an installed Edge or Chrome in app
 * mode (`--app=`, no tabs or address bar) with its own profile folder, and
 * the database is a PostgreSQL the person installed themselves.
 *
 * - **Settings folder:** `OCULUS_DESKTOP_HOME`, else `%APPDATA%\Oculus` on
 *   Windows, `~/Library/Application Support/Oculus` on macOS, and
 *   `$XDG_CONFIG_HOME/oculus` (or `~/.config/oculus`) elsewhere.
 * - **`desktop.json`** in it: `{ "databaseUrl": "postgresql://…", "port":
 *   4780 }`, both optional. A password in the URL is refused: it goes in the
 *   pgpass file, as everywhere else in Oculus.
 * - **`secret-key`** in it: made once from 32 random bytes, readable only by
 *   the person (mode 0600; on Windows the per-user AppData folder's own
 *   permissions). On POSIX a key file others can read is refused, as ssh
 *   does. Losing it loses every two-step sign-in set-up (D-077), so it must
 *   be backed up with the database backups.
 */
import { execFileSync, spawn as nodeSpawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { dirname, join, parse, resolve, sep, win32 } from "node:path";
import { loadSecretKeyring, SECRET_KEY_VARIABLE } from "@oculus/db";

export type Env = Readonly<Record<string, string | undefined>>;

/** Why the launcher can't go on; the message is shown as is and never holds a secret. */
export class DesktopError extends Error {
  constructor(
    readonly code:
      | "no_settings_folder"
      | "settings_unreadable"
      | "settings_invalid"
      | "password_in_settings"
      | "no_database"
      | "secret_key_exposed"
      | "settings_exposed"
      | "settings_unchecked"
      | "secret_key_missing"
      | "secret_key_invalid",
    message: string,
  ) {
    super(message);
    this.name = "DesktopError";
  }
}

export const DESKTOP_HOME_VARIABLE = "OCULUS_DESKTOP_HOME";
export const DESKTOP_BROWSER_VARIABLE = "OCULUS_DESKTOP_BROWSER";
export const DEFAULT_DESKTOP_PORT = 4780;
const SETTINGS_FILE = "desktop.json";
const KEY_FILE = "secret-key";

/** The settings folder for this person on this platform. */
export function settingsFolder(platform: NodeJS.Platform, env: Env, home: string): string {
  const given = env[DESKTOP_HOME_VARIABLE];
  if (given !== undefined && given.trim() !== "") return given;
  if (platform === "win32") {
    const appData = env.APPDATA;
    if (appData === undefined || appData === "") {
      throw new DesktopError(
        "no_settings_folder",
        `APPDATA is not set, so there is nowhere to keep Oculus's settings. Set ${DESKTOP_HOME_VARIABLE} to a folder only you can open.`,
      );
    }
    return join(appData, "Oculus");
  }
  if (home === "") {
    throw new DesktopError(
      "no_settings_folder",
      `No home folder, so there is nowhere to keep Oculus's settings. Set ${DESKTOP_HOME_VARIABLE}.`,
    );
  }
  if (platform === "darwin") return join(home, "Library", "Application Support", "Oculus");
  const xdg = env.XDG_CONFIG_HOME;
  return join(xdg?.startsWith("/") === true ? xdg : join(home, ".config"), "oculus");
}

/**
 * A warning for Windows, where the secret key's permission check is
 * skipped (S-050): a settings folder given by OCULUS_DESKTOP_HOME outside
 * this person's %APPDATA% may be open to other people on the computer.
 * `undefined` when there is nothing to warn about.
 */
export function windowsSettingsWarning(platform: NodeJS.Platform, env: Env): string | undefined {
  if (platform !== "win32") return undefined;
  const given = env[DESKTOP_HOME_VARIABLE];
  if (given === undefined || given.trim() === "") return undefined;
  const appData = env.APPDATA;
  if (appData !== undefined && appData.trim() !== "") {
    const inside = win32.relative(win32.resolve(appData), win32.resolve(given));
    if (!inside.startsWith("..") && !win32.isAbsolute(inside)) return undefined;
  }
  return `${DESKTOP_HOME_VARIABLE} puts Oculus's settings and secret key in ${given}, outside your own AppData folder. On Windows Oculus can't check who else can open it: make sure only you can, or leave ${DESKTOP_HOME_VARIABLE} unset.`;
}

/** Makes the settings folder if it's missing, readable only by its owner. */
export function ensureSettingsFolder(folder: string): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
}

/** This process's user id, or undefined where there is none (Windows). */
function currentUid(): number | undefined {
  return typeof process.getuid === "function" ? process.getuid() : undefined;
}

/**
 * Why someone other than this person (or root) could change `path`, or
 * undefined when nobody else can. The path's real location is checked (a
 * symbolic link is followed), and so is every folder above it: a folder
 * others can write to lets them rename what's inside and put their own in
 * its place, unless it has the sticky bit (as /tmp does), which stops that.
 * Every symbolic link on the way is checked the same way, with the folder
 * that holds it (S-088).
 */
export function changeableByOthers(path: string, uid: number): string | undefined {
  const found = exposure(path, uid);
  if (found === undefined) return undefined;
  return found.why === "owner"
    ? `${found.path} belongs to another account on this computer`
    : found.why === "acl"
      ? `${found.path} has an access list (ACL) that lets other people on this computer change it`
      : `${found.path} can be changed by other people on this computer`;
}

/**
 * `changeableByOthers`' finding: which path, and whether its owner, its
 * mode or (macOS, S-088b) an access list entry is the problem. For `mode`,
 * whether only its group may write (`groupOnly`: no write for others).
 */
type Exposure =
  | {
      readonly path: string;
      readonly why: "owner" | "mode" | "acl";
      readonly groupOnly?: boolean;
    }
  | undefined;

/**
 * What else the check of one path is told (S-088b):
 * - `accepted`: a path whose write bits the computer's administrator has
 *   accepted (`readSettingsAcceptances`): its mode is not a problem, though
 *   its owner and everything else on the way still are;
 * - `aclWriter`: on macOS, who other than this person an access list entry
 *   lets change the path (undefined: nobody). POSIX ACLs on Linux need no
 *   reader of their own: an entry that lets anyone else write shows as the
 *   group's write bit (the ACL mask), which the mode rule refuses.
 */
interface ExposureOptions {
  readonly accepted?: (path: string, mode: number) => boolean;
  readonly aclWriter?: (path: string) => string | undefined;
}

/**
 * Judges `start` (a path with no symbolic link in it) and every folder
 * above it. `own`: `start` is the thing itself, which nobody else may write
 * to at all; otherwise it is a folder holding something, which others may
 * write to only if it has the sticky bit.
 */
function exposedAbove(
  start: string,
  uid: number,
  own: boolean,
  options: ExposureOptions = {},
): Exposure {
  let current = start;
  let first = own;
  for (;;) {
    const info = lstatSync(current);
    if (info.uid !== uid && info.uid !== 0) return { path: current, why: "owner" };
    const othersWrite = (info.mode & 0o022) !== 0;
    const sticky = (info.mode & 0o1000) !== 0;
    if (othersWrite && (first || !sticky) && options.accepted?.(current, info.mode) !== true) {
      return { path: current, why: "mode", groupOnly: (info.mode & 0o002) === 0 };
    }
    // An access list entry is judged as a write bit for others would be
    // (macOS, S-088b): a folder above may have one only with the sticky bit.
    if ((first || !sticky) && options.aclWriter?.(current) !== undefined) {
      return { path: current, why: "acl" };
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
    first = false;
  }
}

/** The most symbolic links followed on the way to a path, as the system's own limit. */
const MAX_LINKS = 40;

/** The first part of `path` (absolute, from the top down) that is a symbolic link, with what follows it. */
function firstLink(path: string): { readonly link: string; readonly rest: string[] } | undefined {
  const root = parse(path).root;
  const parts = path
    .slice(root.length)
    .split(sep)
    .filter((part) => part !== "");
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = join(current, parts[i] ?? "");
    if (lstatSync(current).isSymbolicLink()) return { link: current, rest: parts.slice(i + 1) };
  }
  return undefined;
}

/**
 * Why someone else could change what `path` leads to: the place it really
 * is, every folder above that, and (S-088) every symbolic link on the way
 * there: a link that belongs to someone else, or sits in a folder someone
 * else could change, can be pointed somewhere new after this check, however
 * safe the place it points to today.
 */
function exposure(path: string, uid: number, options: ExposureOptions = {}): Exposure {
  let current = resolve(path);
  for (let followed = 0; ; followed++) {
    const found = firstLink(current);
    if (found === undefined) break;
    if (followed >= MAX_LINKS) {
      throw Object.assign(new Error("Too many symbolic links."), { code: "ELOOP" });
    }
    const info = lstatSync(found.link);
    // A link's own mode means nothing; whoever owns it can replace it.
    if (info.uid !== uid && info.uid !== 0) return { path: found.link, why: "owner" };
    // Nothing above the first link is a link, so its folder is where it says.
    const holder = exposedAbove(dirname(found.link), uid, false, options);
    if (holder !== undefined) return holder;
    current = resolve(dirname(found.link), readlinkSync(found.link), ...found.rest);
  }
  return exposedAbove(current, uid, true, options);
}

/**
 * Where the computer's administrator may accept a settings folder the
 * check would refuse for its mode (S-088b): a folder on a file system
 * without permissions (FAT, exFAT, a Windows drive under WSL), or one only
 * the person's own group may write to. Only root can make it: the file and
 * every folder above it must belong to root and be writable by nobody else,
 * or it is ignored.
 */
export const SETTINGS_ACCEPT_FILE = "/etc/oculus/desktop-settings-accept";

/** One accepted path: exactly this path (no folder below or above it), and for what. */
export interface SettingsAcceptance {
  readonly path: string;
  /**
   * `group`: its group may write to it, others may not; `no-permissions`:
   * any write bits (a file system that has no permissions of its own shows
   * every file as writable by all).
   */
  readonly kind: "group" | "no-permissions";
}

/**
 * The administrator's acceptances (S-088b), from `file`: one per line,
 * `group <absolute path>` or `no-permissions <absolute path>`, `#` for a
 * comment. Nothing when the file is missing, or isn't root's alone (it, a
 * folder above it, or a link on the way belongs to someone else or can be
 * changed by others), so the people the check guards against can't write
 * one; a line it can't read is skipped.
 */
export function readSettingsAcceptances(
  file: string = SETTINGS_ACCEPT_FILE,
  judge: (path: string, uid: number) => Exposure = exposure,
): readonly SettingsAcceptance[] {
  try {
    if (!lstatSync(file).isFile()) return [];
    // As root (uid 0): only root may own or change it, or anything above it.
    if (judge(file, 0) !== undefined) return [];
    if (statSync(file).size > 65_536) return [];
    const found: SettingsAcceptance[] = [];
    for (const raw of readFileSync(file, "utf8").split("\n")) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#")) continue;
      const match = /^(group|no-permissions)\s+(\/.*)$/.exec(line);
      if (match?.[1] === undefined || match[2] === undefined) continue;
      found.push({
        kind: match[1] === "group" ? "group" : "no-permissions",
        path: resolve(match[2].trim()),
      });
    }
    return found;
  } catch {
    return [];
  }
}

/** The rights an access list entry can give that let someone change a file or folder (macOS `ls -le`). */
const ACL_WRITE_RIGHTS = new Set([
  "write",
  "append",
  "add_file",
  "add_subdirectory",
  "delete",
  "delete_child",
  "writeattr",
  "writeextattr",
  "writesecurity",
  "chown",
]);

/**
 * Who other than `me` an access list entry allows to change the path, from
 * macOS's `ls -lde` output (S-088b): the first `allow` entry with a right
 * that changes something, for any principal but `user:<me>`. A group's name
 * may have spaces, as a Windows domain's do (S-1869). Deny entries
 * (such as the home folder's `group:everyone deny delete`) take nothing
 * away from the check. Undefined when there is none.
 */
export function aclWriterIn(listing: string, me: string): string | undefined {
  for (const line of listing.split("\n")) {
    const match = /^\s*\d+:\s+(\S.*?)\s+(?:inherited\s+)?(allow|deny)\s+(\S+)/.exec(line);
    if (match?.[2] !== "allow") continue;
    const who = match[1] ?? "";
    if (who === `user:${me}`) continue;
    const rights = (match[3] ?? "").split(",");
    if (rights.some((right) => ACL_WRITE_RIGHTS.has(right))) return who;
  }
  return undefined;
}

/**
 * macOS's reader of a path's access list: `/bin/ls -lde`, which shows the
 * entries below the path's line. A listing that can't be made is refused
 * as unchecked by the caller (it throws).
 */
function macAclWriter(path: string): string | undefined {
  const listing = execFileSync("/bin/ls", ["-lde", "--", path], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 10_000,
  });
  return aclWriterIn(listing, userInfo().username);
}

/**
 * Refuses a settings folder, `desktop.json` or secret key that someone else
 * on this computer could change (S-034c, item 5): `desktop.json` names the
 * database the launcher signs in to and the key seals two-step sign-in, so
 * either could be swapped for one of theirs. The folder may already exist,
 * or OCULUS_DESKTOP_HOME may point somewhere shared. Skipped on Windows,
 * where `windowsSettingsWarning` says what can't be checked. A missing
 * folder or file is nothing to refuse (nothing is read from it either); one
 * that stops being readable during the check is refused
 * (`settings_unchecked`), not passed with an unexplained error. The message names the path
 * that is the problem (it may be a folder above the settings) and the
 * remedy that fits it.
 *
 * S-088b: on macOS an access list entry that lets someone else change a
 * path is refused as a write bit is; and a path whose mode would be refused
 * passes only when the computer's administrator has accepted exactly that
 * path in `acceptFile` (`readSettingsAcceptances`): `group` for one only its
 * group may write to, `no-permissions` for a file system without
 * permissions. Each acceptance used comes back as a line to show at every
 * start, so it is never silent. Never for another account's path, nor for
 * an access list.
 */
export function checkSettingsFolder(
  folder: string,
  platform: NodeJS.Platform,
  uid: number | undefined = currentUid(),
  /** The check of one path (tests give one that fails as a file system can). */
  judge: (path: string, uid: number, options?: ExposureOptions) => Exposure = exposure,
  /** The administrator's acceptances (tests give their own file). */
  acceptFile: string = SETTINGS_ACCEPT_FILE,
  /** macOS's access list reader (tests give their own). */
  aclWriter: ((path: string) => string | undefined) | undefined = platform === "darwin"
    ? macAclWriter
    : undefined,
): readonly string[] {
  if (platform === "win32" || uid === undefined || !existsSync(folder)) return [];
  const elsewhere = `or set ${DESKTOP_HOME_VARIABLE} to a folder only you can change, and start Oculus again`;
  const acceptances = readSettingsAcceptances(acceptFile);
  const used = new Map<string, SettingsAcceptance>();
  const accepted = (path: string, mode: number): boolean => {
    const real = resolve(path);
    const found = acceptances.find(
      (a) => a.path === real && (a.kind === "no-permissions" || (mode & 0o002) === 0),
    );
    if (found !== undefined) used.set(real, found);
    return found !== undefined;
  };
  const options: ExposureOptions = {
    ...(acceptances.length > 0 ? { accepted } : {}),
    ...(aclWriter === undefined ? {} : { aclWriter }),
  };
  for (const path of [folder, join(folder, SETTINGS_FILE), join(folder, KEY_FILE)]) {
    if (!existsSync(path)) continue;
    let problem: Exposure;
    try {
      problem = judge(path, uid, options);
    } catch (error) {
      // Gone since the look above: nothing to refuse.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      const reason = (error as NodeJS.ErrnoException).code ?? "unknown error";
      throw new DesktopError(
        "settings_unchecked",
        `Oculus couldn't check who can change its settings (${path}: ${reason}), so it didn't start. Make sure you can open that folder and the folders above it, ${elsewhere}.`,
      );
    }
    if (problem === undefined) continue;
    const quoted = `'${problem.path.replaceAll("'", "'\\''")}'`;
    throw new DesktopError(
      "settings_exposed",
      problem.why === "owner"
        ? `${problem.path} belongs to another account on this computer, so they could change Oculus's settings or secret key (${path}). Make it yours (an administrator can, with \`chown\`), ${elsewhere}.`
        : problem.why === "acl"
          ? `${problem.path} has an access list entry (ACL) that lets other people on this computer change it, so they could change Oculus's settings or secret key (${path}). Remove that entry (\`ls -le ${quoted}\` shows it; \`chmod -N ${quoted}\` removes every entry), ${elsewhere}.`
          : problem.groupOnly === true
            ? `${problem.path} can be changed by the members of its group, so they could change Oculus's settings or secret key (${path}). Make it writable only by its owner (\`chmod g-w ${quoted}\`; if it isn't yours, an administrator must), ${elsewhere}. If it is on a drive that has no permissions of its own (FAT or exFAT, or a Windows drive under WSL), or its group is yours alone, your computer's administrator can accept this one folder in ${SETTINGS_ACCEPT_FILE} (see DESKTOP.md).`
            : `${problem.path} can be changed by other people on this computer, so they could change Oculus's settings or secret key (${path}). Make it writable only by its owner (\`chmod go-w ${quoted}\`; if it isn't yours, an administrator must), ${elsewhere}. If it is on a drive that has no permissions of its own (FAT or exFAT, or a Windows drive under WSL), your computer's administrator can accept this one folder in ${SETTINGS_ACCEPT_FILE} (see DESKTOP.md).`,
    );
  }
  return [...used.values()].map((a) =>
    a.kind === "group"
      ? `Warning: ${a.path} can be changed by the members of its group. Your computer's administrator accepted that in ${acceptFile}, so Oculus starts anyway. Anyone in that group could change Oculus's settings or secret key.`
      : `Warning: ${a.path} has no permissions of its own (a drive such as FAT or exFAT), so anyone who can reach it could change Oculus's settings or secret key. Your computer's administrator accepted that in ${acceptFile}, so Oculus starts anyway.`,
  );
}

export interface DesktopSettings {
  /** The writer's address: the server connects with it (D-067). */
  databaseUrl?: string;
  /** The owner's address: migrations and the start-up checks use it (T-057). */
  ownerDatabaseUrl?: string;
  /**
   * The public reader's address (D-080): the public sites read through it
   * only (T-071, D-109). Made by `npm run desktop:database`.
   */
  publicDatabaseUrl?: string;
  /** Back up before applying new migrations (default true; S-034b). */
  backupBeforeUpdate?: boolean;
  /** How many `before-update-*` backups to keep (default 5; S-034c). */
  keepUpdateBackups?: number;
  /**
   * Get the latest Oculus from GitHub (`git pull --ff-only`) each time
   * start-oculus.cmd starts it (default true). Read by
   * scripts/desktop-pull.mjs; listed here so desktop.json accepts it.
   */
  updateFromGitHub?: boolean;
  /** Ask for the password each time, as before S-3760 (default false). */
  askForPassword?: boolean;
  /**
   * Set up without an account (S-3790): nobody knows a password here, so
   * sensitive steps ask only for a yes. Written by `npm run desktop:database`.
   */
  noAccount?: boolean;
  /** Where Oculus opens: the person's own browser (default), or a window of its own (S-3790). */
  openIn?: "browser" | "window";
  port?: number;
  /**
   * Each site's public port on this computer, by site ID (T-071), kept so
   * its public address stays the same between starts.
   */
  publicPorts?: Record<string, number>;
}

/** Where Oculus opens: `OCULUS_DESKTOP_OPEN_IN` first, then desktop.json, then the browser. */
export function opensIn(env: Env, settings: DesktopSettings): "browser" | "window" {
  const given = env.OCULUS_DESKTOP_OPEN_IN?.trim();
  return given === "window" || given === "browser" ? given : (settings.openIn ?? "browser");
}

/** True when a postgresql:// URL carries a password (in the userinfo or `?password=`). */
export function urlHasPassword(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.password !== "" || parsed.searchParams.has("password");
}

/** Reads `desktop.json`; a missing file is no settings. */
export function readDesktopSettings(folder: string): DesktopSettings {
  const file = join(folder, SETTINGS_FILE);
  if (!existsSync(file)) return {};
  let value: unknown;
  try {
    // Notepad may start the file with a byte-order mark.
    value = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new DesktopError(
      "settings_unreadable",
      `${file} can't be read as JSON. Fix it or delete it.`,
    );
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DesktopError("settings_invalid", `${file} must hold one JSON object.`);
  }
  const settings: DesktopSettings = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === "databaseUrl" || key === "ownerDatabaseUrl" || key === "publicDatabaseUrl") {
      if (typeof entry !== "string" || !/^postgres(ql)?:\/\//.test(entry)) {
        throw new DesktopError(
          "settings_invalid",
          `"${key}" in ${file} must be a postgresql:// address.`,
        );
      }
      if (urlHasPassword(entry)) {
        throw new DesktopError(
          "password_in_settings",
          `"${key}" in ${file} holds a password. Take it out and put it in your pgpass file instead (on Windows %APPDATA%\\postgresql\\pgpass.conf, elsewhere ~/.pgpass).`,
        );
      }
      settings[key] = entry;
    } else if (key === "backupBeforeUpdate") {
      if (typeof entry !== "boolean") {
        throw new DesktopError(
          "settings_invalid",
          `"backupBeforeUpdate" in ${file} must be true or false.`,
        );
      }
      settings.backupBeforeUpdate = entry;
    } else if (key === "askForPassword" || key === "noAccount") {
      if (typeof entry !== "boolean") {
        throw new DesktopError("settings_invalid", `"${key}" in ${file} must be true or false.`);
      }
      settings[key] = entry;
    } else if (key === "openIn") {
      if (entry !== "browser" && entry !== "window") {
        throw new DesktopError(
          "settings_invalid",
          `"openIn" in ${file} must be "browser" or "window".`,
        );
      }
      settings.openIn = entry === "window" ? "window" : "browser";
    } else if (key === "updateFromGitHub") {
      if (typeof entry !== "boolean") {
        throw new DesktopError(
          "settings_invalid",
          `"updateFromGitHub" in ${file} must be true or false.`,
        );
      }
      settings.updateFromGitHub = entry;
    } else if (key === "keepUpdateBackups") {
      if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1 || entry > 1000) {
        throw new DesktopError(
          "settings_invalid",
          `"keepUpdateBackups" in ${file} must be a whole number from 1 to 1000.`,
        );
      }
      settings.keepUpdateBackups = entry;
    } else if (key === "port") {
      if (typeof entry !== "number" || !Number.isInteger(entry) || entry < 1024 || entry > 65_535) {
        throw new DesktopError(
          "settings_invalid",
          `"port" in ${file} must be a whole number from 1024 to 65535.`,
        );
      }
      settings.port = entry;
    } else if (key === "publicPorts") {
      settings.publicPorts = publicPortsSetting(entry, file);
    } else {
      throw new DesktopError(
        "settings_invalid",
        `${file} has a setting Oculus doesn't know: "${key.slice(0, 40)}".`,
      );
    }
  }
  return settings;
}

const SITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** `publicPorts`: site IDs to ports from 1024 to 65535, no port twice. */
function publicPortsSetting(entry: unknown, file: string): Record<string, number> {
  const refuse = (): never => {
    throw new DesktopError(
      "settings_invalid",
      `"publicPorts" in ${file} must map site IDs to different whole numbers from 1024 to 65535.`,
    );
  };
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return refuse();
  const out: Record<string, number> = {};
  const seen = new Set<number>();
  for (const [siteId, port] of Object.entries(entry)) {
    if (!SITE_ID.test(siteId)) refuse();
    if (typeof port !== "number" || !Number.isInteger(port) || port < 1024 || port > 65_535) {
      refuse();
    }
    const value = port as number;
    if (seen.has(value)) refuse();
    seen.add(value);
    out[siteId] = value;
  }
  return out;
}

/**
 * Adds settings to `desktop.json` (made 0600 if missing), keeping the ones
 * already there, through a temporary file renamed into place.
 */
export function writeDesktopSettings(folder: string, settings: DesktopSettings): void {
  const file = join(folder, SETTINGS_FILE);
  const merged = { ...readDesktopSettings(folder), ...settings };
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeSync(fd, `${JSON.stringify(merged, null, 2)}\n`);
  } finally {
    closeSync(fd);
  }
  try {
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * What the Backups tab and its job need here (S-3750): the app's own
 * database address, and the owner's as the backups' connection, which the
 * launcher has already for updates. One set by hand comes first; with no
 * owner's address, the tab asks for the owner's sign-in instead.
 */
export function desktopBackupSettings(
  env: Readonly<Record<string, string | undefined>>,
  url: string,
  ownerUrl: string | undefined,
): Record<string, string> {
  const given = env.OCULUS_BACKUP_DATABASE_URL?.trim() ?? "";
  return {
    OCULUS_DATABASE_URL: url,
    ...(given !== "" || ownerUrl === undefined ? {} : { OCULUS_BACKUP_DATABASE_URL: ownerUrl }),
  };
}

/** The database: `OCULUS_DATABASE_URL` first, then `desktop.json`. */
export function chooseDatabaseUrl(env: Env, settings: DesktopSettings, folder: string): string {
  const fromEnv = env.OCULUS_DATABASE_URL;
  if (fromEnv !== undefined && fromEnv.trim() !== "") return fromEnv;
  if (settings.databaseUrl !== undefined) return settings.databaseUrl;
  throw new DesktopError(
    "no_database",
    [
      "Oculus doesn't know which database to use yet.",
      "1. Install PostgreSQL 15 or newer (https://www.postgresql.org/download/).",
      "2. Run `npm run desktop:database` (on Windows, double-click scripts\\start-oculus.cmd, which runs it the first time). It makes Oculus's database and asks the first-time setup questions.",
      `   (Or name an existing database in ${join(folder, SETTINGS_FILE)} as "databaseUrl", with its password in your pgpass file.)`,
      "3. Then `npm run desktop` again.",
    ].join("\n"),
  );
}

/**
 * The secret key: `OCULUS_SECRET_KEY` if set, else the key file, made the
 * first time. Returns the key text; the caller passes it to the server's
 * environment only, never to a log or the window.
 */
export function loadOrCreateSecretKey(
  folder: string,
  env: Env,
  platform: NodeJS.Platform,
  /** False when the database already holds two-step set-ups sealed with a key (D-077). */
  mayCreate = true,
): { key: string; created: boolean } {
  const fromEnv = env[SECRET_KEY_VARIABLE];
  if (fromEnv !== undefined && fromEnv !== "") return { key: fromEnv, created: false };
  const file = join(folder, KEY_FILE);
  let created = false;
  // A crash between making the key file and writing it leaves it empty;
  // with nothing sealed yet, it is simply made again.
  if (mayCreate && existsSync(file) && readFileSync(file, "utf8").trim() === "") {
    rmSync(file, { force: true });
  }
  if (!existsSync(file) && !mayCreate) {
    throw new DesktopError(
      "secret_key_missing",
      `${file} is missing, but people have already set up two-step sign-in with this database's key. Put the key back from your backup (or set OCULUS_SECRET_KEY). A new key would lock everyone out of two-step sign-in. If it's truly lost, "npm run desktop:two-step-reset" (on Windows "node packages\\api\\dist\\desktop-two-step-reset-cli.js") resets everyone's two-step sign-in; see DESKTOP.md.`,
    );
  }
  if (!existsSync(file)) {
    const key = randomBytes(32).toString("base64url");
    // "wx": never overwrite a key another launcher has just written.
    let fd: number | undefined;
    try {
      fd = openSync(file, "wx", 0o600);
      writeSync(fd, `${key}\n`);
      created = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  if (platform !== "win32" && (statSync(file).mode & 0o077) !== 0) {
    throw new DesktopError(
      "secret_key_exposed",
      `${file} can be read by other people on this computer. Run \`chmod 600 "${file}"\` and start Oculus again.`,
    );
  }
  const key = readFileSync(file, "utf8").trim();
  try {
    loadSecretKeyring({ [SECRET_KEY_VARIABLE]: key });
  } catch {
    throw new DesktopError(
      "secret_key_invalid",
      `${file} doesn't hold a usable key. Restore it from your backup; making a new one means everyone sets up two-step sign-in again. If it's truly lost, "npm run desktop:two-step-reset" (on Windows "node packages\\api\\dist\\desktop-two-step-reset-cli.js") resets everyone's two-step sign-in; see DESKTOP.md.`,
    );
  }
  return { key, created };
}

/**
 * The app window's profile folder: on Windows under %LOCALAPPDATA% (browser
 * profiles and caches don't belong in the roaming folder), elsewhere in the
 * settings folder.
 */
export function windowProfileFolder(platform: NodeJS.Platform, env: Env, folder: string): string {
  const local = env.LOCALAPPDATA;
  if (
    platform === "win32" &&
    env[DESKTOP_HOME_VARIABLE] === undefined &&
    local !== undefined &&
    local !== ""
  ) {
    return join(local, "Oculus", "window");
  }
  return join(folder, "window");
}

/** Where installed Chromium-family browsers usually are, best first. */
export function browserCandidates(platform: NodeJS.Platform, env: Env): string[] {
  if (platform === "win32") {
    const roots = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(
      (r): r is string => r !== undefined && r !== "",
    );
    return [
      ...roots.map((r) => join(r, "Microsoft", "Edge", "Application", "msedge.exe")),
      ...roots.map((r) => join(r, "Google", "Chrome", "Application", "chrome.exe")),
    ];
  }
  if (platform === "darwin") {
    return [
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
  }
  return [
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ];
}

/** The browser to open the app window with, or `undefined` for none found. */
export function findAppBrowser(
  platform: NodeJS.Platform,
  env: Env,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  const given = env[DESKTOP_BROWSER_VARIABLE];
  if (given !== undefined && given !== "") return given;
  return browserCandidates(platform, env).find((path) => exists(path));
}

/**
 * The app window's command-line arguments. The profile folder is Oculus's
 * own, so the window is its own browser process (the launcher stops the
 * server when it exits) and shares no cookies or extensions with the
 * person's everyday browsing.
 */
export function appWindowArgs(url: string, profileFolder: string): string[] {
  return [
    `--app=${url}`,
    `--user-data-dir=${profileFolder}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    // Nothing should keep the window's browser running once it's closed,
    // and nothing in it (passwords included) syncs to a browser account.
    "--disable-background-mode",
    "--disable-sync",
    "--window-size=1280,860",
  ];
}

/** The window's process, as much of it as the launcher uses. */
export interface WindowProcess {
  once(event: "exit", listener: () => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): unknown;
}

/** Starts the app window: the browser, detached from the console's input. */
export function defaultOpenWindow(command: string, args: readonly string[]): WindowProcess {
  return nodeSpawn(command, args, { stdio: "ignore", windowsHide: false });
}

/**
 * Opens `url` (always our own `http://127.0.0.1:<port>/`) in the default
 * browser and says whether the opener started (S-116): `false` when the
 * command is missing (no `xdg-open`, say), so the caller can say so.
 */
export function tryOpenDefault(url: string): Promise<boolean> {
  const [command, args] =
    process.platform === "win32"
      ? ["explorer.exe", [url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  return new Promise((resolve) => {
    try {
      const child = nodeSpawn(command, args, { stdio: "ignore", detached: true });
      child.once("error", () => {
        resolve(false);
      });
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

/** Opens `url` (always our own `http://127.0.0.1:<port>/`) in the default browser. */
export function defaultOpenDefault(url: string): void {
  void tryOpenDefault(url);
}

/**
 * Opens another window on the Oculus already running at `address`: an app
 * window when a browser for one is found, the default browser otherwise.
 */
export function openOnRunning(
  address: string,
  profile: string,
  findBrowser: () => string | undefined,
  openWindow: (command: string, args: readonly string[]) => WindowProcess,
  openDefault: (url: string) => void,
): void {
  const browser = findBrowser();
  if (browser === undefined) {
    openDefault(address);
    return;
  }
  try {
    openWindow(browser, appWindowArgs(address, profile)).once("error", () => {
      openDefault(address);
    });
  } catch {
    openDefault(address);
  }
}

/** Whether a TCP port on 127.0.0.1 can be listened on now. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => {
      resolve(false);
    });
    server.listen(port, "127.0.0.1", () => {
      server.close(() => {
        resolve(true);
      });
    });
  });
}

/** A port the system says is free on 127.0.0.1. */
export function anyFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (typeof address === "object" && address !== null) resolve(address.port);
        else reject(new Error("no port"));
      });
    });
  });
}

/** The wanted port if free, else any free one. */
export async function choosePort(wanted: number): Promise<number> {
  return (await portIsFree(wanted)) ? wanted : anyFreePort();
}

/**
 * The launcher lock (`desktop.lock`): taken with `O_EXCL` before anything
 * else, so two starts can't both run. It holds the launcher's PID, a random
 * token, the database it serves and, once the server listens, its address.
 * A second start trusts it only if the address answers `/desktop/instance`
 * with the token's hash (so a reused PID or another program on that port
 * isn't mistaken for Oculus), or, before an address is written, if the PID
 * lives and the lock is under ten minutes old (a start still building or
 * migrating). Anything else is a stale lock, removed and taken again.
 */
export interface LockContents {
  pid: number;
  token: string;
  database: string;
  started: number;
  url?: string;
}

const LOCK_FILE = "desktop.lock";
export const STARTING_LOCK_MS = 10 * 60_000;
export const INSTANCE_PATH = "/desktop/instance";

/**
 * The launcher's answer to `/desktop/instance?challenge=<hex>`: an HMAC of a
 * fresh challenge under the lock's token, so the answer proves the token
 * without revealing anything a program could replay later.
 */
export function instanceProof(token: string, challenge: string): string {
  return createHmac("sha256", token).update(`oculus-desktop-instance:${challenge}`).digest("hex");
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Reads a lock, or `undefined` if it's missing or not a lock. */
export function readLock(folder: string): LockContents | undefined {
  return readLockFile(join(folder, LOCK_FILE));
}

function readLockFile(path: string): LockContents | undefined {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as Partial<LockContents>;
    if (
      typeof value.pid !== "number" ||
      !Number.isInteger(value.pid) ||
      value.pid <= 0 ||
      typeof value.token !== "string" ||
      !/^[A-Za-z0-9_-]{32,}$/.test(value.token) ||
      typeof value.database !== "string" ||
      typeof value.started !== "number" ||
      (value.url !== undefined &&
        (typeof value.url !== "string" || !/^http:\/\/127\.0\.0\.1:\d{2,5}\/$/.test(value.url)))
    ) {
      return undefined;
    }
    return {
      pid: value.pid,
      token: value.token,
      database: value.database,
      started: value.started,
      ...(value.url === undefined ? {} : { url: value.url }),
    };
  } catch {
    return undefined;
  }
}

/**
 * Whether the server at the lock's address is the launcher that wrote the
 * lock: `yes`, `no` (nothing listens there, or something that doesn't know
 * the token), or `busy` (no answer in time: a live launcher under load,
 * never taken for a stale one).
 */
export async function instanceAnswers(
  lock: LockContents,
  timeoutMs = 5000,
): Promise<"yes" | "no" | "busy"> {
  if (lock.url === undefined) return "no";
  const challenge = randomBytes(16).toString("hex");
  const target = new URL(INSTANCE_PATH, lock.url);
  target.searchParams.set("challenge", challenge);
  try {
    const reply = await fetch(target, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    if (!reply.ok) return "no";
    const body = (await reply.json()) as { proof?: unknown };
    return body.proof === instanceProof(lock.token, challenge) ? "yes" : "no";
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return name === "TimeoutError" || name === "AbortError" ? "busy" : "no";
  }
}

export type LockOutcome =
  | {
      kind: "taken";
      lock: LockContents;
      setUrl: (url: string) => boolean;
      owned: () => boolean;
      release: () => void;
    }
  | { kind: "running"; lock: LockContents & { url: string } }
  | { kind: "starting" }
  | { kind: "busy" };

/**
 * Creates the lock with its whole contents at once: written to a private
 * temporary file, then hard-linked into place (`link` fails if the lock
 * exists), so no other start ever reads a half-written lock.
 */
function createWhole(file: string, contents: LockContents): boolean {
  const temporary = `${file}.${String(process.pid)}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeSync(fd, JSON.stringify(contents));
  } finally {
    closeSync(fd);
  }
  try {
    linkSync(temporary, file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    // No hard links here (FAT, exFAT, some network shares): create it
    // exclusively and write it, accepting a moment when it's half written.
    const fdLock = openExclusive(file);
    if (fdLock === undefined) return false;
    try {
      writeSync(fdLock, JSON.stringify(contents));
    } finally {
      closeSync(fdLock);
    }
    return true;
  } finally {
    rmSync(temporary, { force: true });
  }
}

function openExclusive(file: string): number | undefined {
  try {
    return openSync(file, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
    throw error;
  }
}

/** Windows may hold a just-written file briefly (antivirus, indexer): retry a rename a few times. */
function renameRetrying(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EACCES" && code !== "EBUSY")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (attempt + 1));
    }
  }
}

/** Replaces our own lock's contents atomically (write, then rename over it). */
function replaceWhole(file: string, contents: LockContents): void {
  const temporary = `${file}.${String(process.pid)}.${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeSync(fd, JSON.stringify(contents));
  } finally {
    closeSync(fd);
  }
  try {
    renameRetrying(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * Takes a stale lock out of the way: renames it aside (atomic, so only one
 * start can move it), then checks it is the lock judged stale. If another
 * start's fresh lock was moved instead, it is linked back (or, if yet
 * another start already holds the place, left to that one).
 */
function moveAside(file: string, stale: LockContents | undefined): void {
  const aside = `${file}.${randomBytes(6).toString("hex")}.stale`;
  try {
    renameSync(file, aside);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  try {
    const moved = readLockFile(aside);
    // A valid lock that isn't the one judged stale (or any valid lock, when
    // the stale one couldn't be read) goes back.
    if (moved !== undefined && moved.token !== stale?.token) {
      try {
        linkSync(aside, file);
      } catch {
        // Another start holds the place now; the moved lock's owner finds it lost.
      }
    }
  } finally {
    rmSync(aside, { force: true });
  }
}

/** Takes the lock, or says which launcher already has it. */
export async function takeLock(
  folder: string,
  database: string,
  now: () => number = Date.now,
  timeoutMs = 5000,
): Promise<LockOutcome> {
  const file = join(folder, LOCK_FILE);
  const mine: LockContents = {
    pid: process.pid,
    token: randomBytes(32).toString("base64url"),
    database,
    started: now(),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (createWhole(file, mine)) {
      const owned = (): boolean => readLock(folder)?.token === mine.token;
      return {
        kind: "taken",
        lock: mine,
        owned,
        setUrl: (url) => {
          if (!owned()) return false;
          mine.url = url;
          replaceWhole(file, mine);
          return owned();
        },
        release: () => {
          try {
            if (owned()) rmSync(file, { force: true });
          } catch {
            // Already gone.
          }
        },
      };
    }
    const held = readLock(folder);
    const state = await heldState(held, now, timeoutMs);
    if (state.kind !== "stale") return state;
    // Stale: its launcher is gone, or something else answers on its port.
    moveAside(file, held);
  }
  return { kind: "starting" };
}

/** What a lock someone else holds means: a launcher running, starting or busy, or none (stale). */
async function heldState(
  held: LockContents | undefined,
  now: () => number,
  timeoutMs: number,
): Promise<
  | { kind: "running"; lock: LockContents & { url: string } }
  | { kind: "starting" }
  | { kind: "busy" }
  | { kind: "stale" }
> {
  if (held === undefined) return { kind: "stale" };
  if (held.url !== undefined) {
    const answer = await instanceAnswers(held, timeoutMs);
    if (answer === "yes") return { kind: "running", lock: { ...held, url: held.url } };
    if (answer === "busy" && held.pid !== process.pid && pidAlive(held.pid)) {
      return { kind: "busy" };
    }
  }
  if (held.url === undefined && pidAlive(held.pid) && now() - held.started < STARTING_LOCK_MS) {
    return { kind: "starting" };
  }
  return { kind: "stale" };
}

/**
 * Whether a launcher already runs for this settings folder, without taking
 * the lock or moving a stale one aside (S-034e: start-oculus.cmd asks this
 * before it installs or builds anything, so it never rebuilds under a
 * running Oculus). `free` when no lock is held or the one there is stale.
 */
export async function probeLock(
  folder: string,
  now: () => number = Date.now,
  timeoutMs = 5000,
): Promise<
  | { kind: "running"; lock: LockContents & { url: string } }
  | { kind: "starting" }
  | { kind: "busy" }
  | { kind: "free" }
> {
  const state = await heldState(readLock(folder), now, timeoutMs);
  return state.kind === "stale" ? { kind: "free" } : state;
}

/**
 * A password-free name for a database address, for messages and the lock:
 * the user, the host (or socket folder), the port and the database, so two
 * different databases never get the same name.
 */
export function databaseLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const name = decodeURIComponent(parsed.pathname.replace(/^\//, "")) || "(default)";
    const user = decodeURIComponent(parsed.username) || "(default user)";
    const socket = parsed.searchParams.get("host");
    const host = socket ?? (parsed.hostname === "" ? "localhost" : parsed.hostname);
    const port = parsed.searchParams.get("port") ?? parsed.port;
    return `${name} as ${user} on ${host}${port === "" ? "" : `:${port}`}`;
  } catch {
    return "(unreadable address)";
  }
}

/** How many backups made before desktop updates are kept by default (S-034c). */
export const DEFAULT_KEEP_UPDATE_BACKUPS = 5;
/**
 * The name the launcher gives a backup before an update:
 * `before-update-<ISO time, : and . as ->-<database tag>.oculus-backup`
 * (S-088b: the tag says which database it is, `updateBackupTag`). Backups
 * made before S-088b have no tag; they are still the launcher's own, but
 * which database they hold isn't known, so they are never pruned.
 */
const UPDATE_BACKUP_NAME =
  /^before-update-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:-([0-9a-f]{12}))?\.oculus-backup$/;

/**
 * A short tag for a database (S-088b): the first 12 hex digits of the
 * SHA-256 of its `databaseLabel` (no password, and not readable back into
 * an address), so one settings folder's backups of two databases are told
 * apart and each keeps its own `keepUpdateBackups`.
 */
export function updateBackupTag(database: string): string {
  return createHash("sha256").update(database, "utf8").digest("hex").slice(0, 12);
}

/** The file name of a backup made at `at` before an update of `database` (its `databaseLabel`). */
export function updateBackupName(at: Date, database: string): string {
  const stamp = at.toISOString().replace(/[:.]/g, "-");
  return `before-update-${stamp}-${updateBackupTag(database)}.oculus-backup`;
}

/**
 * Removes the oldest of the launcher's `before-update-*` backups in `dir`
 * so that only the newest `keep` are left (S-034c, item 13). Only plain
 * files with exactly the launcher's names are counted or removed: a backup
 * the person made themselves, renamed, or put there by `db:backup` is never
 * touched, nor is anything that isn't a file (a symbolic link included).
 * `justMade` and the names in `alsoKeep` are always kept. Returns the names
 * removed; a file that can't be removed is left and skipped.
 *
 * Per database (S-088b): with `database` (its `databaseLabel`), only that
 * database's backups (by the tag in their names) are counted and pruned, so
 * one settings folder used with several databases keeps `keep` of each;
 * untagged backups from before S-088b are left alone. Without it, every
 * backup of the launcher's counts, as before.
 */
export function pruneUpdateBackups(
  dir: string,
  keep: number,
  justMade?: string,
  alsoKeep: readonly string[] = [],
  database?: string,
): string[] {
  const tag = database === undefined ? undefined : updateBackupTag(database);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const ours = names
    .filter((name) => {
      const match = UPDATE_BACKUP_NAME.exec(name);
      return match !== null && (tag === undefined || match[1] === tag);
    })
    .filter((name) => {
      try {
        return lstatSync(join(dir, name)).isFile();
      } catch {
        return false;
      }
    })
    // The ISO time in the name sorts oldest first.
    .sort();
  const kept = new Set(ours.slice(-Math.max(1, keep)));
  if (justMade !== undefined) kept.add(justMade);
  for (const name of alsoKeep) kept.add(name);
  const removed: string[] = [];
  for (const name of ours) {
    if (kept.has(name)) continue;
    try {
      rmSync(join(dir, name));
      removed.push(name);
    } catch {
      // Left for next time.
    }
  }
  return removed;
}

/**
 * The note, in the backups folder, of an update that hasn't finished: the
 * name of the backup made before its first try and, on a second line, which
 * database it was (`databaseLabel`, no password). Not a backup's name, so
 * pruning never counts or removes it.
 */
const UNFINISHED_UPDATE_FILE = "update-not-finished";

type UpdateNote =
  | { readonly state: "none" }
  | { readonly state: "unusable" }
  | { readonly state: "ok"; readonly name: string; readonly database: string };

/**
 * Reads the note. Usable only as a small plain file naming one of the
 * launcher's own backups that is still there as a plain file; anything else
 * (empty, cut short, a link, a folder, unreadable) is `unusable`, never
 * taken for "no update under way".
 */
function readUpdateNote(dir: string): UpdateNote {
  const note = join(dir, UNFINISHED_UPDATE_FILE);
  let info;
  try {
    info = lstatSync(note);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { state: "none" }
      : { state: "unusable" };
  }
  try {
    if (!info.isFile() || info.size > 4096) return { state: "unusable" };
    const [name = "", database = ""] = readFileSync(note, "utf8").split("\n");
    if (!UPDATE_BACKUP_NAME.test(name) || !lstatSync(join(dir, name)).isFile()) {
      return { state: "unusable" };
    }
    return { state: "ok", name, database };
  } catch {
    return { state: "unusable" };
  }
}

/**
 * Notes that `name` was backed up before an update of `database` that
 * hasn't finished yet, unless an earlier try already left a usable note
 * (S-034c's review): migrations commit one file at a time, so a retry's
 * backup can hold a half-updated database, and only the first try's backup
 * is the database as it was. An unusable note is replaced. Written whole
 * (a temporary file, then renamed). Never throws: if the note can't be
 * written, the next finished update prunes nothing rather than guess.
 */
export function noteUpdateBackup(dir: string, name: string, database: string): void {
  if (readUpdateNote(dir).state === "ok") return;
  const note = join(dir, UNFINISHED_UPDATE_FILE);
  const partial = join(dir, `.${UNFINISHED_UPDATE_FILE}.${String(process.pid)}.partial`);
  try {
    rmSync(partial, { force: true });
    writeFileSync(partial, `${name}\n${database}\n`, { flag: "wx", mode: 0o600 });
    renameSync(partial, note);
  } catch {
    try {
      rmSync(partial, { force: true });
    } catch {
      // Left; it is not a backup's name.
    }
  }
}

/**
 * After an update of `database` finished: prunes as `pruneUpdateBackups`,
 * also keeping the backup made before the update's first try, however many
 * retries it took, then removes the note. While an update keeps failing
 * nothing is pruned at all (this isn't called), so the way back is never
 * removed. Fails toward keeping:
 * - no note and no backup made now: nothing is pruned;
 * - an unusable note: it is removed and nothing is pruned this time, since
 *   which backup came first isn't known;
 * - a note of another database's unfinished update (one settings folder
 *   used with two databases): that note and its backup are left alone.
 */
export function finishUpdateBackups(
  dir: string,
  keep: number,
  database: string,
  justMade?: string,
): string[] {
  const note = join(dir, UNFINISHED_UPDATE_FILE);
  const found = readUpdateNote(dir);
  if (found.state === "none") {
    return justMade === undefined ? [] : pruneUpdateBackups(dir, keep, justMade, [], database);
  }
  if (found.state === "unusable") {
    clearUpdateNote(note);
    return [];
  }
  if (found.database !== database) {
    return justMade === undefined
      ? []
      : pruneUpdateBackups(dir, keep, justMade, [found.name], database);
  }
  const removed = pruneUpdateBackups(dir, keep, justMade, [found.name], database);
  clearUpdateNote(note);
  return removed;
}

/** Removes the note; one that can't be removed is emptied, so it is never taken for a later update's. */
function clearUpdateNote(note: string): void {
  try {
    rmSync(note, { force: true });
  } catch {
    try {
      writeFileSync(note, "", { mode: 0o600 });
    } catch {
      // A folder or a file that can't be changed: unusable, so nothing is pruned.
    }
  }
}
