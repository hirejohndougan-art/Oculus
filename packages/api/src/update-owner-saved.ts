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
 * Rotating `OCULUS_SECRET_KEY`: `reseal-secrets` doesn't reseal this file, so
 * once the old key is dropped the saved sign-in no longer opens (the tab
 * says so); forget it and save it again.
 *
 * Said plainly: with this on, anything that can read the hosting account's
 * files and `~/oculus.env` together can open the owner's password and take
 * full control of the database. The key and the box are in different files
 * (and the key never in the database), which keeps a copied state folder or
 * database backup from giving it away, not someone who has the account.
 */
import { randomBytes } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, rm, chmod } from "node:fs/promises";
import { join } from "node:path";
import type { SecretKeyring } from "@oculus/db";
import {
  handoffPaths,
  MAX_PASSWORD_LENGTH,
  OWNER_ROLE,
  passwordAcceptable,
} from "./update-owner-paths.js";

/** The saved sign-in, in the update job's private folder. */
export const SAVED_OWNER_FILE = "owner-saved.json";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
/** The longest sealed box: the longest password (4 bytes a character at most) and the seal's 37-byte header, as base64. */
const MAX_SEALED = Math.ceil(((MAX_PASSWORD_LENGTH * 4 + 37) * 4) / 3) + 4;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Wrong owner passwords given to the save before it waits (the typed install allows 5 a request). */
export const MAX_SAVE_TRIES = 5;
/** How long the save waits after too many wrong passwords. */
export const SAVE_LOCK_MS = 60 * 60 * 1000;
const SAVE_TRIES_FILE = "owner-save-tries.json";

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

/** The Backups tab's choice to use the saved sign-in (S-3750, backup-owner.ts), beside it. */
export function ownerBackupsPath(statusFile: string): string {
  return join(handoffPaths(statusFile).dir, "owner-backups.json");
}

/** Bound into the seal: a box copied under another owner's name doesn't open. */
const context = (owner: string): string => `oculus update owner sign-in/${owner}`;

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The private folder, made 0700 if missing, and refused if it isn't ours. */
export async function privateFolder(statusFile: string): Promise<string> {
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
  if (
    typeof sealed !== "string" ||
    sealed.length < 40 ||
    sealed.length > MAX_SEALED ||
    !BASE64.test(sealed)
  )
    return null;
  return { owner, savedAt, savedBy, sealed };
}

async function readSavedFile(statusFile: string): Promise<SavedOwnerFile | null> {
  try {
    const file = savedOwnerPath(statusFile);
    const info = await lstat(file);
    if (!info.isFile() || info.size > MAX_SEALED + 1024) return null;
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
): Promise<{
  readonly owner: string;
  readonly password: string;
  readonly savedAt: string;
} | null> {
  const saved = await readSavedFile(statusFile);
  if (saved === null) return null;
  const { openSecret } = await import("@oculus/db/on-demand");
  const opened = openSecret(keyring, Buffer.from(saved.sealed, "base64"), context(saved.owner));
  if (opened === undefined) return null;
  const password = opened.toString("utf8");
  opened.fill(0);
  return passwordAcceptable(password)
    ? { owner: saved.owner, password, savedAt: saved.savedAt }
    : null;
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
  // A name of its own per save, synced before the rename: two saves at once
  // never mix, and a crash leaves the old file or the new one whole.
  const next = `${file}.${randomBytes(6).toString("hex")}.next`;
  const handle = await open(next, "wx", 0o600);
  try {
    await handle.writeFile(`${JSON.stringify({ version: 1, ...info, sealed })}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(next, file);
  return info;
}

/**
 * Forgets the saved sign-in: the file overwritten, then removed. Nothing
 * saved is fine. With `onlyIfSavedAt` (the update job, after the database
 * refused it), only the sign-in saved then is forgotten, never a newer one.
 * A person's Forget also stops backups using it (S-3750), so saving one
 * again for updates never brings that back by itself.
 */
export async function forgetOwnerSignIn(
  statusFile: string,
  onlyIfSavedAt?: string,
): Promise<boolean> {
  const file = savedOwnerPath(statusFile);
  if (onlyIfSavedAt !== undefined) {
    const current = await readSavedFile(statusFile);
    if (current?.savedAt !== onlyIfSavedAt) return false;
  } else {
    await rm(ownerBackupsPath(statusFile), { force: true });
  }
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
  return had;
}

/**
 * Wrong owner passwords given to the save (S-598's review): after
 * `MAX_SAVE_TRIES` the save waits `SAVE_LOCK_MS`, so the save can't be used
 * to guess the owner's password. `true` while it waits.
 */
export async function saveLocked(statusFile: string, now: number = Date.now()): Promise<boolean> {
  const tries = await readTries(statusFile);
  return tries !== null && tries.count >= MAX_SAVE_TRIES && now - tries.since < SAVE_LOCK_MS;
}

/** Counts a wrong owner password given to the save (a fresh count after the wait). */
export async function countWrongSave(statusFile: string, now: number = Date.now()): Promise<void> {
  const tries = await readTries(statusFile);
  const fresh = tries === null || now - tries.since >= SAVE_LOCK_MS;
  const next = fresh ? { count: 1, since: now } : { count: tries.count + 1, since: tries.since };
  const dir = await privateFolder(statusFile);
  const file = join(dir, SAVE_TRIES_FILE);
  const temp = `${file}.${randomBytes(6).toString("hex")}.next`;
  const handle = await open(temp, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify({ version: 1, ...next }));
  } finally {
    await handle.close();
  }
  await rename(temp, file);
}

/** A right password clears the count. */
export async function clearWrongSaves(statusFile: string): Promise<void> {
  await rm(join(handoffPaths(statusFile).dir, SAVE_TRIES_FILE), { force: true });
}

async function readTries(
  statusFile: string,
): Promise<{ readonly count: number; readonly since: number } | null> {
  try {
    const file = join(handoffPaths(statusFile).dir, SAVE_TRIES_FILE);
    const info = await lstat(file);
    if (!info.isFile() || info.size > 256) return null;
    const v = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    return typeof v.count === "number" &&
      Number.isInteger(v.count) &&
      v.count > 0 &&
      typeof v.since === "number" &&
      Number.isFinite(v.since)
      ? { count: v.count, since: v.since }
      : null;
  } catch {
    return null;
  }
}
