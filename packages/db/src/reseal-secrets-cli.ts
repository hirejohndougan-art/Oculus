/**
 * `npm run reseal-secrets` (S-119): after the secret key is changed, seals
 * every two-step sign-in secret again under the new key and says when the
 * old key may be dropped.
 *
 * Changing `OCULUS_SECRET_KEY` alone isn't enough: what the old key sealed
 * stays sealed with it, so the old key has to stay in
 * `OCULUS_SECRET_KEY_PREVIOUS`, and a leaked old key (with a copy of the
 * database) still opens those secrets. This command runs
 * `resealSecondFactorSecrets` (second-factor.ts), the same for the Claude
 * keys, the sign-in providers' secrets (S-445), the sync links' keys and
 * Archivematica's (S-496), until nothing a given key
 * opens is left under an old one, then counts what is still sealed with a
 * key that isn't the current one:
 *
 * - still under a given old key (a set-up changed while it ran, or a server
 *   still runs with the old key as its current one): exit 1, run it again
 *   once every server runs with the new key; **keep the old key**;
 * - under no key it was given: those set-ups open with no key it knows,
 *   so dropping the old keys changes nothing for them. It says so, and that
 *   a key they were sealed with, if anyone still has it, should be added to
 *   `OCULUS_SECRET_KEY_PREVIOUS` and the command run again first;
 * - nothing: the old keys may be removed (exit 0).
 *
 * Order (secret-key.ts, the admin guide): restart every server with the new
 * key in `OCULUS_SECRET_KEY` and the old one in `OCULUS_SECRET_KEY_PREVIOUS`,
 * then run this with the same two settings. A server still running with
 * only the old key can't open what this re-seals.
 *
 * Connect as the writer role (OCULUS_DATABASE_URL). The URL and the keys
 * are never printed; database errors are reported by SQLSTATE only.
 *
 * Exit codes: 0 done, 1 not finished or failed, 2 usage.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ConnectionError } from "./backup-connection.js";
import { openDatabase, type Database } from "./client.js";
import { DATABASE_URL_VARIABLE } from "./migrate-cli.js";
import { secondFactorKeyUse } from "./second-factor-key-loss.js";
import { resealSecondFactorSecrets } from "./second-factor.js";
import type { ResealedKind } from "./reseal-more.js";
import { assistantKeyUse, resealAssistantKeys } from "./assistant.js";
import {
  loadSecretKeyring,
  PREVIOUS_SECRET_KEYS_VARIABLE,
  SECRET_KEY_VARIABLE,
  SecretKeyError,
  type SecretKeyring,
} from "./secret-key.js";

type Env = Readonly<Record<string, string | undefined>>;
type Line = (line: string) => void;

/** How many times the re-seal runs before reporting what is left (each pass reads every live set-up). */
export const MAX_RESEAL_PASSES = 5;

function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** The fingerprints of the keys in `OCULUS_SECRET_KEY_PREVIOUS` (already checked by `loadSecretKeyring`). */
function previousKeyIds(env: Env): Set<string> {
  const ids = new Set<string>();
  for (const text of (env[PREVIOUS_SECRET_KEYS_VARIABLE] ?? "").split(",")) {
    if (text === "") continue;
    ids.add(loadSecretKeyring({ [SECRET_KEY_VARIABLE]: text }).currentKeyId);
  }
  return ids;
}

/** What `resealUntilDone` found. */
export interface ResealReport {
  /** Set-ups moved to the current key. */
  readonly resealed: number;
  /** Live set-ups still sealed with a given old key after the last pass. */
  readonly underOldKey: number;
  /** Live set-ups (and their people) sealed with no key given. */
  readonly unopenable: { readonly factors: number; readonly people: number };
  /** Organizations' Claude API keys (S-142, D-210): moved, still under a given old key, under none given. */
  readonly claudeKeys: {
    readonly resealed: number;
    readonly underOldKey: number;
    readonly unopenable: number;
  };
  /** The other secrets system managers pasted (reseal-more.ts, S-445). */
  readonly more: readonly ResealedKind[];
}

/** Re-seals until a pass moves nothing (at most `MAX_RESEAL_PASSES`), then counts what is left. */
export async function resealUntilDone(
  db: Database,
  keys: SecretKeyring,
  previous: ReadonlySet<string>,
): Promise<ResealReport> {
  let resealed = 0;
  for (let pass = 0; pass < MAX_RESEAL_PASSES; pass += 1) {
    const done = await resealSecondFactorSecrets(db, keys);
    resealed += done.resealed;
    if (done.resealed === 0) break;
  }
  let claudeResealed = 0;
  for (let pass = 0; pass < MAX_RESEAL_PASSES; pass += 1) {
    const done = await resealAssistantKeys(db, keys);
    claudeResealed += done.resealed;
    if (done.resealed === 0) break;
  }
  let claudeOld = 0;
  let claudeLost = 0;
  for (const [id, n] of await assistantKeyUse(db)) {
    if (id === keys.currentKeyId) continue;
    if (previous.has(id)) claudeOld += n;
    else claudeLost += n;
  }
  const { resealMore } = await import("./reseal-more.js");
  const more = await resealMore(db, keys, MAX_RESEAL_PASSES);
  let underOldKey = 0;
  let factors = 0;
  let people = 0;
  for (const [id, use] of await secondFactorKeyUse(db)) {
    if (id === keys.currentKeyId) continue;
    if (previous.has(id)) {
      underOldKey += use.factors;
    } else {
      factors += use.factors;
      people += use.people;
    }
  }
  return Object.freeze({
    resealed,
    underOldKey,
    unopenable: Object.freeze({ factors, people }),
    claudeKeys: Object.freeze({
      resealed: claudeResealed,
      underOldKey: claudeOld,
      unopenable: claudeLost,
    }),
    more,
  });
}

export interface ResealOptions {
  /** The database to connect to, as the writer role. */
  readonly url: string;
  /** Holds `OCULUS_SECRET_KEY` and `OCULUS_SECRET_KEY_PREVIOUS`. */
  readonly keys: Env;
  readonly out: Line;
  readonly err: Line;
  readonly applicationName?: string;
  /** How to run this command again, for the messages (the desktop names its own). */
  readonly rerun?: string;
  /** For tests: opens the database (default `openDatabase`). */
  readonly open?: (url: string, applicationName: string) => Database;
}

/** Runs the re-seal against `url` with the keys in `keys`; returns the exit code. */
export async function runReseal(options: ResealOptions): Promise<number> {
  const { out, err } = options;
  const rerun = options.rerun ?? "npm run reseal-secrets";
  let keys: SecretKeyring;
  let previous: Set<string>;
  try {
    keys = loadSecretKeyring(options.keys);
    previous = previousKeyIds(options.keys);
  } catch (error) {
    if (error instanceof SecretKeyError) {
      err(`Nothing was changed: ${error.message}`);
      return 2;
    }
    throw error;
  }
  previous.delete(keys.currentKeyId);
  if (previous.size === 0) {
    out(
      `${PREVIOUS_SECRET_KEYS_VARIABLE} isn't set (or names only the current key), so only the current key is known: set-ups sealed with an old key can't be re-sealed. To change the key, set the new key in ${SECRET_KEY_VARIABLE} and the old one in ${PREVIOUS_SECRET_KEYS_VARIABLE}, here and for every Oculus server, restart them, then run this again.`,
    );
  }
  let db: Database;
  try {
    const name = options.applicationName ?? "oculus-reseal-secrets";
    db =
      options.open === undefined
        ? openDatabase(options.url, { max: 1, applicationName: name })
        : options.open(options.url, name);
  } catch (error) {
    if (error instanceof ConnectionError) {
      err(`Refused (${error.code}): ${error.message}`);
      return 2;
    }
    throw error;
  }
  let report: ResealReport;
  try {
    report = await resealUntilDone(db, keys, previous);
  } catch (error) {
    // The SQLSTATE only: a driver message can name the host or the role.
    const code = (error as { code?: unknown }).code;
    err(
      code === "42501"
        ? "The database refused (42501): connect as the writer role. Nothing more was changed."
        : `The re-seal didn't finish${typeof code === "string" ? ` (${code})` : ""}. What it re-sealed so far is kept and still opens with the current key; run it again. Keep the old key until it says it may be removed.`,
    );
    return 1;
  } finally {
    await db.close();
  }

  out(
    `Re-sealed ${plural(report.resealed, "two-step sign-in set-up", "two-step sign-in set-ups")} with the current key.`,
  );
  if (report.claudeKeys.resealed > 0) {
    out(
      `Re-sealed ${plural(report.claudeKeys.resealed, "Claude API key", "Claude API keys")} with the current key.`,
    );
  }
  if (report.claudeKeys.underOldKey > 0) {
    err(
      `${plural(report.claudeKeys.underOldKey, "Claude API key is", "Claude API keys are")} still sealed with an old key: a system manager saved one while this ran, or a server still runs with the old key. Restart every server with the new key, then run "${rerun}" again. Keep ${PREVIOUS_SECRET_KEYS_VARIABLE} until it says the old key may be removed.`,
    );
    return 1;
  }
  if (report.claudeKeys.unopenable > 0) {
    out(
      `${plural(report.claudeKeys.unopenable, "organization's Claude API key opens", "organizations' Claude API keys open")} with none of the keys given here: a system manager pastes the key again in System settings › Claude.`,
    );
  }
  for (const kind of report.more) {
    if (kind.resealed > 0) {
      out(`Re-sealed ${plural(kind.resealed, kind.one, kind.many)} with the current key.`);
    }
    if (kind.unopenable.length > 0) {
      const n = kind.unopenable.length;
      out(
        `${plural(n, `${kind.one} opens`, `${kind.many} open`)} with none of the keys given here (${kind.unopenable.join(", ")}): for each, a system manager ${kind.remedy}. If anyone still has the key ${n === 1 ? "it was" : "they were"} sealed with, add that to ${PREVIOUS_SECRET_KEYS_VARIABLE} and run "${rerun}" again first.`,
      );
    }
  }
  const stillOld = report.more.filter((kind) => kind.underOldKey > 0);
  if (stillOld.length > 0) {
    for (const kind of stillOld) {
      err(
        `${plural(kind.underOldKey, `${kind.one} is`, `${kind.many} are`)} still sealed with an old key: a system manager saved one while this ran, or a server still runs with the old key. Restart every server with the new key, then run "${rerun}" again. Keep ${PREVIOUS_SECRET_KEYS_VARIABLE} until it says the old key may be removed.`,
      );
    }
    return 1;
  }
  if (report.underOldKey > 0) {
    err(
      `${plural(report.underOldKey, "set-up is", "set-ups are")} still sealed with an old key: someone set up two-step sign-in while this ran, or an Oculus server still runs with the old key as its current key. Restart every server with the new key in ${SECRET_KEY_VARIABLE}, then run "${rerun}" again. Keep ${PREVIOUS_SECRET_KEYS_VARIABLE} until it says the old key may be removed.`,
    );
    return 1;
  }
  if (report.unopenable.factors > 0) {
    out(
      `${plural(report.unopenable.factors, "set-up", "set-ups")} (${plural(report.unopenable.people, "person", "people")}) open with none of the keys given here. If anyone still has the key they were sealed with, add it to ${PREVIOUS_SECRET_KEYS_VARIABLE} and run "${rerun}" again before removing any key. Otherwise removing the old keys changes nothing for them: they sign in with a recovery code, or a system manager resets their two-step sign-in.`,
    );
  }
  if (previous.size > 0) {
    out(
      `Nothing a given key opens is sealed with an old key any more. The old key may now be removed: take it out of ${PREVIOUS_SECRET_KEYS_VARIABLE} everywhere Oculus is started and restart Oculus. A leaked old key no longer opens anyone's two-step sign-in.`,
    );
  } else if (report.unopenable.factors === 0) {
    out("Every two-step sign-in set-up is sealed with the current key.");
  }
  return 0;
}

/** The server command: OCULUS_DATABASE_URL and the keys from `env`; returns the exit code. */
export async function runResealCli(env: Env, out: Line, err: Line): Promise<number> {
  const url = env[DATABASE_URL_VARIABLE];
  if (url === undefined || url.trim() === "") {
    err(
      `${DATABASE_URL_VARIABLE} is not set. Set it to Oculus's database, connecting as the writer role (put any password in ~/.pgpass or PGPASSWORD, not in a file in the repository).`,
    );
    return 2;
  }
  return runReseal({ url, keys: env, out, err });
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = await runResealCli(
    process.env,
    (line) => {
      console.log(line);
    },
    (line) => {
      console.error(line);
    },
  );
}
