/**
 * S-598 (D-557): the database owner's sign-in saved on the server, as an
 * option a system manager turns on in the Updates tab, so later database
 * updates install without the owner's password being typed each time.
 * John (2026-12-15): "build it ... make sure you add an option to forget the
 * username and password if the admin decides to change their mind."
 *
 * This is opt-in and off by default; without it everything works as T-126
 * and S-330 built it (the password typed each time, never stored). With it:
 *
 * - **Saving** (`PUT /api/system/update/owner-sign-in`): a system manager who
 *   signed in again in the last 10 minutes gives the owner's user name and
 *   password. The web request signs in as the owner once
 *   (`checkOwnerConnection`), so a wrong password or a user that isn't the
 *   owner is never saved. Then the password is sealed with AES-256-GCM under
 *   the server's secret key (`OCULUS_SECRET_KEY`, `sealSecret`, bound to the
 *   owner's user name) and written to `owner-saved.json` in the update job's
 *   private folder (`.oculus-update-handoff/`, 0700; the file 0600). Never in
 *   the database, so a database backup or leak holds no part of it; never in
 *   a log, an HTTP answer or the status.
 * - **Using it**: the tab's Update asks for the install with
 *   `useSaved: true`; the request says so (no password in it). The update
 *   job's run (`receive` in update-owner-handoff.ts) opens the saved sign-in
 *   with the key from `~/oculus.env`, checks it against the database, and
 *   goes on exactly as if the password had been typed. A saved password the
 *   database refuses is forgotten at once (it never keeps failing).
 * - **Forgetting** (`DELETE /api/system/update/owner-sign-in`): any system
 *   manager, without signing in again (forgetting only lowers the risk). The
 *   file is overwritten and removed; the tab asks for the password again.
 *
 * Said plainly: with this on, anything that can read the hosting account's
 * files and `~/oculus.env` together can open the owner's password and take
 * full control of the database. The key and the box are in different files
 * (and the key never in the database), which keeps a copied state folder or
 * database backup from giving it away, not someone who has the account.
 */
import { lstat, mkdir, open, readFile, rename, rm, writeFile, chmod } from "node:fs/promises";
import { join } from "node:path";
import type { SecretKeyring } from "@oculus/db";
import { handoffPaths, OWNER_ROLE, passwordAcceptable } from "./update-owner-handoff.js";

/** The saved sign-in, in the update job's private folder. */
export const SAVED_OWNER_FILE = "owner-saved.json";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const BASE64 = /^[A-Za-z0-9+/]{40,2048}={0,2}$/;

/** What the tab may see: never the password or the sealed box. */
export interface SavedOwnerInfo {
  readonly owner: string;
  readonly savedAt: string;
  /** The system manager who saved it (their user ID). */
  readonly savedBy: string;
}

interface SavedOwnerFile extends SavedOwnerInfo {
  readonly sealed: string;
}

export function savedOwnerPath(statusFile: string): string {
  return join(handoffPaths(statusFile).dir, SAVED_OWNER_FILE);
}

/** Bound into the seal: a box copied under another owner's name doesn't open. */
const context = (owner: string): string => `oculus update owner sign-in/${owner}`;

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The private folder, made 0700 if missing, and refused if it isn't ours. */
async function privateFolder(statusFile: string): Promise<string> {
  const { dir } = handoffPaths(statusFile);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const info = await lstat(dir);
  if (!info.isDirectory() || (process.getuid !== undefined && info.uid !== process.getuid())) {
    throw new Error("The update job's private folder isn't this account's own folder.");
  }
  await chmod(dir, 0o700);
  return dir;
}

function savedFrom(value: unknown): SavedOwnerFile | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = ["version", "owner", "savedAt", "savedBy", "sealed"];
  if (keys.some((k) => !(k in v)) || Object.keys(v).some((k) => !keys.includes(k))) return null;
  const { version, owner, savedAt, savedBy, sealed } = v;
  if (version !== 1) return null;
  if (typeof owner !== "string" || !OWNER_ROLE.test(owner)) return null;
  if (typeof savedAt !== "string" || !ISO.test(savedAt) || Number.isNaN(Date.parse(savedAt)))
    return null;
  if (typeof savedBy !== "string" || !UUID.test(savedBy)) return null;
  if (typeof sealed !== "string" || !BASE64.test(sealed)) return null;
  return { owner, savedAt, savedBy, sealed };
}

async function readSavedFile(statusFile: string): Promise<SavedOwnerFile | null> {
  try {
    const file = savedOwnerPath(statusFile);
    const info = await lstat(file);
    if (!info.isFile() || info.size > 8192) return null;
    return savedFrom(JSON.parse(await readFile(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

/** Who saved the owner's sign-in and when; `null` when none is saved (or it is unreadable). */
export async function readSavedOwner(statusFile: string): Promise<SavedOwnerInfo | null> {
  const saved = await readSavedFile(statusFile);
  return saved === null
    ? null
    : { owner: saved.owner, savedAt: saved.savedAt, savedBy: saved.savedBy };
}

/**
 * The saved owner's user name and password, opened with `keyring`; `null`
 * when none is saved, or it doesn't open (the secret key changed, or the
 * file was altered). Memory only: the caller never writes it anywhere.
 */
export async function openSavedOwner(
  statusFile: string,
  keyring: SecretKeyring,
): Promise<{ readonly owner: string; readonly password: string } | null> {
  const saved = await readSavedFile(statusFile);
  if (saved === null) return null;
  const { openSecret } = await import("@oculus/db/on-demand");
  const opened = openSecret(keyring, Buffer.from(saved.sealed, "base64"), context(saved.owner));
  if (opened === undefined) return null;
  const password = opened.toString("utf8");
  opened.fill(0);
  return passwordAcceptable(password) ? { owner: saved.owner, password } : null;
}

/** Saves the owner's sign-in, sealed (the caller has checked it against the database). */
export async function saveOwnerSignIn(
  statusFile: string,
  keyring: SecretKeyring,
  sign: { readonly owner: string; readonly password: string; readonly by: string },
  now: number = Date.now(),
): Promise<SavedOwnerInfo> {
  if (!OWNER_ROLE.test(sign.owner) || !passwordAcceptable(sign.password) || !UUID.test(sign.by)) {
    throw new TypeError("bad sign-in");
  }
  const { sealSecret } = await import("@oculus/db/on-demand");
  const plain = Buffer.from(sign.password, "utf8");
  const sealed = sealSecret(keyring, plain, context(sign.owner)).toString("base64");
  plain.fill(0);
  const info: SavedOwnerInfo = { owner: sign.owner, savedAt: iso(now), savedBy: sign.by };
  await privateFolder(statusFile);
  const file = savedOwnerPath(statusFile);
  await writeFile(`${file}.next`, `${JSON.stringify({ version: 1, ...info, sealed })}\n`, {
    mode: 0o600,
  });
  await rename(`${file}.next`, file);
  return info;
}

/** Forgets the saved sign-in: the file overwritten, then removed. Nothing saved is fine. */
export async function forgetOwnerSignIn(statusFile: string): Promise<boolean> {
  const file = savedOwnerPath(statusFile);
  let had = false;
  try {
    const info = await lstat(file);
    if (info.isFile()) {
      had = true;
      const handle = await open(file, "r+");
      try {
        await handle.write(Buffer.alloc(info.size, 0), 0, info.size, 0);
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  } catch {
    // Missing, or not overwritable: removed below either way.
  }
  await rm(file, { force: true });
  await rm(`${file}.next`, { force: true });
  return had;
}
