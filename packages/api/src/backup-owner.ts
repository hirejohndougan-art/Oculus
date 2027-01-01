/**
 * The database owner's sign-in for Oculus's own backups (S-3750, D-1509;
 * John, 2027-01-01): a backup reads every table, which only the owner can,
 * and until now that took a setting typed on the server. Here a system
 * manager turns on "use the saved password" in the Backups tab, on any
 * server, and enters the password there if none is saved yet.
 *
 * - The sign-in is the one the Updates tab saves (update-owner-saved.ts,
 *   D-557): sealed with the server's key, in a private folder, never in the
 *   database. Where updates don't come by git pull there is no status file
 *   to keep it beside, so it goes in a folder of this install's own under
 *   `~/.oculus-owner/`, named by a hash of its database's address.
 * - The choice is a small file beside it. Saving the sign-in for updates
 *   never turns it on; forgetting the sign-in turns it off.
 * - A setting on the server (`OCULUS_BACKUP_DATABASE_URL` or the updates'
 *   own) still comes first, and then nothing here is used or offered.
 *
 * Loaded when first used (D-273's start-up budget).
 */
import { createHash, randomBytes } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { loadSecretKeyring, type SecretKeyring } from "@oculus/db";
import type { OwnerCheck } from "@oculus/db/owner-check";
import {
  clearWrongSaves,
  countWrongSave,
  forgetOwnerSignIn,
  openSavedOwner,
  ownerBackupsPath,
  privateFolder,
  readSavedOwner,
  saveLocked,
  saveOwnerSignIn,
} from "./update-owner-saved.js";
import { ownerUrlFrom } from "./update-owner-handoff.js";
import { OWNER_ROLE, passwordAcceptable } from "./update-owner-paths.js";

type Env = Readonly<Record<string, string | undefined>>;

const WRITER_URL = "OCULUS_DATABASE_URL";
const GIT_STATUS = "OCULUS_GIT_UPDATES_STATUS";

/** What the Backups tab shows: never the password. */
export interface BackupOwnerView {
  /** Whether this server can keep a sign-in: it has its key and a database setting. */
  readonly canSave: boolean;
  /** The saved sign-in's user name and when it was saved. */
  readonly saved: { readonly owner: string; readonly savedAt: string } | null;
  /** Whether it opens with this server's key. */
  readonly opens: boolean;
  /** Whether backups were told to use it. */
  readonly on: boolean;
  /** Whether updates use the same saved sign-in, which the Updates tab then forgets. */
  readonly shared: boolean;
}

export type SavedConnection =
  | { readonly state: "off" }
  /** Turned on, but the sign-in isn't there or doesn't open. */
  | { readonly state: "gone" }
  | { readonly state: "on"; readonly url: string };

function keyringOf(env: Env): SecretKeyring | undefined {
  try {
    return loadSecretKeyring(env);
  } catch {
    return undefined;
  }
}

/** Whether updates here come by git pull, and so share the saved sign-in. */
function gitStatus(env: Env): string | undefined {
  const given = env[GIT_STATUS]?.trim() ?? "";
  return isAbsolute(given) ? given : undefined;
}

/** The file the sign-in is kept beside; `undefined` without a database setting. */
function besideFile(env: Env): string | undefined {
  const git = gitStatus(env);
  if (git !== undefined) return git;
  try {
    const u = new URL(env[WRITER_URL]?.trim() ?? "");
    const key = `${u.hostname.toLowerCase()}:${u.port === "" ? "5432" : u.port}${u.pathname}`;
    const own = createHash("sha256").update(key).digest("hex").slice(0, 16);
    return join(homedir(), ".oculus-owner", own, "status");
  } catch {
    return undefined;
  }
}

async function isOn(file: string): Promise<boolean> {
  try {
    const path = ownerBackupsPath(file);
    const info = await lstat(path);
    if (!info.isFile() || info.size > 256) return false;
    const v = JSON.parse(await readFile(path, "utf8")) as { version?: unknown; on?: unknown };
    return v.version === 1 && v.on === true;
  } catch {
    return false;
  }
}

/** The owner's connection when backups were told to use the saved sign-in. Memory only. */
export async function savedBackupConnection(env: Env): Promise<SavedConnection> {
  const file = besideFile(env);
  if (file === undefined || !(await isOn(file))) return { state: "off" };
  const keyring = keyringOf(env);
  const saved = keyring === undefined ? null : await openSavedOwner(file, keyring);
  if (saved === null) return { state: "gone" };
  try {
    return {
      state: "on",
      url: ownerUrlFrom(env[WRITER_URL]?.trim() ?? "", saved.owner, saved.password),
    };
  } catch {
    return { state: "gone" };
  }
}

export async function backupOwnerView(env: Env): Promise<BackupOwnerView> {
  const file = besideFile(env);
  const keyring = keyringOf(env);
  const shared = gitStatus(env) !== undefined;
  if (file === undefined) return { canSave: false, saved: null, opens: false, on: false, shared };
  const info = await readSavedOwner(file);
  return {
    canSave: keyring !== undefined && (env[WRITER_URL]?.trim() ?? "") !== "",
    saved: info === null ? null : { owner: info.owner, savedAt: info.savedAt },
    opens: info !== null && keyring !== undefined && (await openSavedOwner(file, keyring)) !== null,
    on: await isOn(file),
    shared,
  };
}

export type TurnOnResult =
  | { readonly ok: true; readonly savedNow: boolean }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      /** A sign-in the database refused: worth a line in the log. */
      readonly refused?: true;
    };

const no = (status: number, code: string, refused?: true): TurnOnResult => ({
  ok: false,
  status,
  code,
  ...(refused === undefined ? {} : { refused }),
});

const CHECKED: Readonly<Record<Exclude<OwnerCheck, "ok">, readonly [number, string]>> = {
  wrong_password: [422, "owner_password_wrong"],
  not_owner: [422, "not_database_owner"],
  unreachable: [503, "database_unreachable"],
};

/**
 * Turns it on, with the sign-in saved already, or with one given now, which
 * is checked against the database first and saved only when it is the
 * owner's. At most 5 wrong passwords, then an hour's wait, counted with the
 * Updates tab's.
 */
export async function useSavedForBackups(
  env: Env,
  by: string,
  given: { readonly owner: unknown; readonly password: unknown } | undefined,
  check: (url: string) => Promise<OwnerCheck> = async (url) =>
    (await import("@oculus/db/owner-check")).checkOwnerConnection(url),
): Promise<TurnOnResult> {
  const file = besideFile(env);
  const keyring = keyringOf(env);
  const writer = env[WRITER_URL]?.trim() ?? "";
  if (file === undefined || keyring === undefined || writer === "") {
    return no(503, "owner_sign_in_unavailable");
  }
  if (given === undefined) {
    if ((await openSavedOwner(file, keyring)) === null) return no(409, "owner_sign_in_not_saved");
  } else {
    const { owner, password } = given;
    if (typeof owner !== "string" || !OWNER_ROLE.test(owner)) return no(422, "owner_role_invalid");
    if (!passwordAcceptable(password)) return no(422, "owner_password_invalid");
    if (await saveLocked(file)) return no(429, "too_many_tries");
    const checked = await check(ownerUrlFrom(writer, owner, password)).catch(
      () => "unreachable" as const,
    );
    if (checked !== "ok") {
      const [status, code] = CHECKED[checked];
      if (checked === "unreachable") return no(status, code);
      await countWrongSave(file);
      return no(status, code, true);
    }
    await clearWrongSaves(file);
    await saveOwnerSignIn(file, keyring, { owner, password, by });
  }
  await privateFolder(file);
  const path = ownerBackupsPath(file);
  const next = `${path}.${randomBytes(6).toString("hex")}.next`;
  await writeFile(next, `${JSON.stringify({ version: 1, on: true })}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  await rename(next, path);
  return { ok: true, savedNow: given !== undefined };
}

/**
 * Turns it off. Where updates don't use the saved sign-in, nothing else
 * does, so it is forgotten too; otherwise the Updates tab forgets it.
 */
export async function stopSavedForBackups(
  env: Env,
): Promise<{ readonly was: boolean; readonly forgotten: boolean }> {
  const file = besideFile(env);
  if (file === undefined) return { was: false, forgotten: false };
  const was = await isOn(file);
  await rm(ownerBackupsPath(file), { force: true });
  const forgotten = gitStatus(env) === undefined && (await forgetOwnerSignIn(file));
  return { was, forgotten };
}
