/**
 * Password hashing and the rules for new passwords (T-036, D-052, D-068,
 * U-004's D-202).
 *
 * **Hashing.** Argon2id (D-202) with OWASP's m=19456 KiB, t=2, p=1, a
 * 16-byte random salt and a 32-byte key, stored as one PHC-format string:
 * `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` (standard base64 without
 * padding). It runs in worker threads (argon2-pool.ts), never on the event
 * loop. Hashes made before U-004 are scrypt (`$scrypt$ln=14,r=8,p=5$…`,
 * D-052): they are still checked, with the async `crypto.scrypt`, and a
 * right password for one `needsRehash`, so sign-in stores an Argon2id hash
 * in its place. At most `MAX_CONCURRENT_HASHES` password jobs run at once,
 * with at most `MAX_QUEUED_HASHES` waiting; beyond that
 * `PasswordWorkBusyError` is thrown before any work starts, so a burst of
 * sign-ins can't starve the server or grow memory without bound. Hashes
 * are compared with `timingSafeEqual`.
 *
 * **Every failed `verifyPassword` costs the same**, whatever it is given:
 * one Argon2id run at today's settings, plus, while any scrypt setting is
 * still accepted (`ALLOWED_SCRYPT_SETTINGS`), one scrypt run at the
 * costliest accepted one. A stored hash it can't read, or a password
 * longer than `MAX_PASSWORD_BYTES` or not well-formed, runs both against
 * random inputs and is refused; a wrong password for an Argon2id hash is
 * padded with a scrypt run, and one for a scrypt hash with an Argon2id
 * run. So an unknown user, a person with a new hash and a person whose
 * hash is still scrypt all fail in the same time (ASVS 5.0 6.3.8), and the
 * padding runs inside the same slot as the check, so a full queue can
 * never answer "busy" only after a wrong password.
 *
 * **New passwords** (ASVS 5.0 6.2): at least `MIN_PASSWORD_LENGTH`
 * characters (15 recommended on the form), at most `MAX_PASSWORD_BYTES`
 * bytes of UTF-8, no composition rules. Every password is put in Unicode
 * NFC before it is measured, checked or hashed (D-068, replacing D-052's
 * "no normalization"), and is otherwise used as typed (no trimming or case
 * change); a lone surrogate is refused. Refused: one of the
 * bundled common passwords (`common-passwords.ts`), compared ignoring case,
 * and a password that is mostly context words ("oculus", the organization's
 * name, the person's name or email): with every context word of 4 or more
 * letters taken out, fewer than `MIN_PASSWORD_LENGTH` characters remain.
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { argon2IsOnMainThread, MAX_ARGON2_WORKERS, runArgon2id } from "./argon2-pool.js";
import { COMMON_PASSWORDS_TEXT } from "./common-passwords.js";
import { issue, type Issue, type Validated } from "./issues.js";

/** Fewest characters (Unicode code points) in a new password (ASVS 6.2.1). */
export const MIN_PASSWORD_LENGTH = 8;
/** The length the password form recommends (ASVS 6.2.1). */
export const RECOMMENDED_PASSWORD_LENGTH = 15;
/** Most bytes of UTF-8 in a password: keeps requests and hashing bounded (D-052). */
export const MAX_PASSWORD_BYTES = 1024;

/** Today's Argon2id settings (D-202, OWASP): m in KiB, t passes, p lanes. */
export const ARGON2ID_SETTINGS = Object.freeze({ m: 19456, t: 2, p: 1 });
/** The scrypt settings every hash made before U-004 has (D-052): N = 2^ln. */
export const SCRYPT_SETTINGS = Object.freeze({ ln: 14, r: 8, p: 5 });
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** Password jobs (a hash, or a whole check) allowed at once in this process. */
export const MAX_CONCURRENT_HASHES = MAX_ARGON2_WORKERS;
/** Password jobs allowed to wait for a slot; more are refused. */
export const MAX_QUEUED_HASHES = 64;

/** Thrown when too many password checks are already running or waiting. */
export class PasswordWorkBusyError extends Error {
  constructor() {
    super("Too many password checks are running; try again shortly.");
    this.name = "PasswordWorkBusyError";
  }
}

// ---------------------------------------------------------------------------
// The PHC strings

/** One set of scrypt settings. */
export interface ScryptSettings {
  readonly ln: number;
  readonly r: number;
  readonly p: number;
}

/** One set of Argon2id settings. */
export interface Argon2idSettings {
  readonly m: number;
  readonly t: number;
  readonly p: number;
}

/** A parsed stored hash. Only settings in the allowed sets are ever run. */
type StoredHash =
  | ({ readonly kind: "argon2id" } & Argon2idSettings & { salt: Buffer; hash: Buffer })
  | ({ readonly kind: "scrypt" } & ScryptSettings & { salt: Buffer; hash: Buffer });

// Standard base64 without padding, as the PHC string format uses: 16 bytes
// are 22 characters, 32 bytes are 43. Only version 19 (0x13) of Argon2.
const PHC_SCRYPT =
  /^\$scrypt\$ln=([1-9][0-9]?),r=([1-9][0-9]?),p=([1-9][0-9]?)\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/;
const PHC_ARGON2ID =
  /^\$argon2id\$v=19\$m=([1-9][0-9]{0,6}),t=([1-9][0-9]?),p=([1-9][0-9]?)\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/;

/**
 * The only Argon2id settings a stored hash may have: today's (and, after a
 * change of `ARGON2ID_SETTINGS`, the previous ones until a planned re-hash,
 * as D-068's rule for a settings change says). The database's CHECK
 * (`password_hash_ok`, 0252) allows the same set.
 */
export const ALLOWED_ARGON2ID_SETTINGS: readonly Argon2idSettings[] = Object.freeze([
  ARGON2ID_SETTINGS,
]);

/**
 * The scrypt settings still accepted (D-068, D-202): the one setting every
 * hash made before U-004 has, kept until John chooses when people who
 * haven't signed in since must reset their password (S-139). A hash with
 * any other settings (damaged, planted or just odd) is never run: it is
 * checked like an unknown user's. The database's CHECK allows the same set.
 */
export const ALLOWED_SCRYPT_SETTINGS: readonly ScryptSettings[] = Object.freeze([SCRYPT_SETTINGS]);

function sameScrypt(a: ScryptSettings, b: ScryptSettings): boolean {
  return a.ln === b.ln && a.r === b.r && a.p === b.p;
}

function sameArgon2(a: Argon2idSettings, b: Argon2idSettings): boolean {
  return a.m === b.m && a.t === b.t && a.p === b.p;
}

function parseStoredHash(
  stored: unknown,
  allowedScrypt: readonly ScryptSettings[] = ALLOWED_SCRYPT_SETTINGS,
): StoredHash | undefined {
  if (typeof stored !== "string") return undefined;
  const argon = PHC_ARGON2ID.exec(stored);
  if (argon !== null) {
    const settings = { m: Number(argon[1]), t: Number(argon[2]), p: Number(argon[3]) };
    if (!ALLOWED_ARGON2ID_SETTINGS.some((a) => sameArgon2(a, settings))) return undefined;
    const salt = Buffer.from(argon[4] ?? "", "base64");
    const hash = Buffer.from(argon[5] ?? "", "base64");
    if (salt.length !== SALT_BYTES || hash.length !== KEY_BYTES) return undefined;
    return { kind: "argon2id", ...settings, salt, hash };
  }
  const match = PHC_SCRYPT.exec(stored);
  if (match === null) return undefined;
  const settings = { ln: Number(match[1]), r: Number(match[2]), p: Number(match[3]) };
  if (!allowedScrypt.some((a) => sameScrypt(a, settings))) return undefined;
  const salt = Buffer.from(match[4] ?? "", "base64");
  const hash = Buffer.from(match[5] ?? "", "base64");
  if (salt.length !== SALT_BYTES || hash.length !== KEY_BYTES) return undefined;
  return { kind: "scrypt", ...settings, salt, hash };
}

const b64 = (b: Buffer): string => b.toString("base64").replace(/=+$/, "");

function formatArgon2idHash(s: Argon2idSettings, salt: Buffer, hash: Buffer): string {
  return `$argon2id$v=19$m=${String(s.m)},t=${String(s.t)},p=${String(s.p)}$${b64(salt)}$${b64(hash)}`;
}

/** True if `stored` is a password hash this module can check. */
export function isPasswordHash(stored: unknown): stored is string {
  return parseStoredHash(stored) !== undefined;
}

/**
 * True if `stored` isn't an Argon2id hash with today's settings: a scrypt
 * hash, older Argon2id settings, or a hash that can't be read.
 */
export function passwordHashNeedsRehash(
  stored: unknown,
  allowedScrypt: readonly ScryptSettings[] = ALLOWED_SCRYPT_SETTINGS,
): boolean {
  const h = parseStoredHash(stored, allowedScrypt);
  return h?.kind !== "argon2id" || !sameArgon2(h, ARGON2ID_SETTINGS);
}

// ---------------------------------------------------------------------------
// Running the work, a few jobs at a time

let running = 0;
const waiting: (() => void)[] = [];
let startedArgon2 = 0;
let startedScrypt = 0;

/**
 * How many Argon2id computations at today's settings this process has
 * started (padding included). For tests and metrics only: sign-in tests
 * use it to show that every check, an unknown user's included, costs one.
 */
export function passwordWorkCount(): number {
  return startedArgon2;
}

/** How many scrypt computations this process has started (tests and metrics only). */
export function scryptWorkCount(): number {
  return startedScrypt;
}

/**
 * Runs `work` in one of MAX_CONCURRENT_HASHES slots. Refuses (throws
 * `PasswordWorkBusyError`) only here, before the work starts.
 */
async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT_HASHES) {
    if (waiting.length >= MAX_QUEUED_HASHES) throw new PasswordWorkBusyError();
    await new Promise<void>((resolve) => {
      waiting.push(resolve);
    });
  } else {
    running += 1;
  }
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    // The slot passes straight to the next waiter, so `running` stays as is.
    if (next === undefined) running -= 1;
    else next();
  }
}

function runScrypt(password: Buffer, salt: Buffer, s: ScryptSettings): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const N = 2 ** s.ln;
    const options: ScryptOptions = { N, r: s.r, p: s.p, maxmem: 128 * N * s.r * 2 };
    startedScrypt += 1;
    scrypt(password, salt, KEY_BYTES, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function runArgon2(password: Buffer, salt: Buffer, s: Argon2idSettings): Promise<Buffer> {
  if (sameArgon2(s, ARGON2ID_SETTINGS)) startedArgon2 += 1;
  return runArgon2id({ password, salt, m: s.m, t: s.t, p: s.p, length: KEY_BYTES });
}

function utf8Bytes(password: string): Buffer {
  return Buffer.from(password, "utf8");
}

// A lone surrogate: half of a UTF-16 pair with no other half.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * The form a password is checked, measured and hashed in: Unicode NFC, so
 * the same password typed on two keyboards (a precomposed "é" or "e" plus
 * a combining accent) is the same password. `undefined` for what isn't
 * well-formed text (not a string, or a lone surrogate, which has no UTF-8
 * form and would otherwise be hashed as U+FFFD).
 */
export function passwordText(password: unknown): string | undefined {
  if (typeof password !== "string" || LONE_SURROGATE.test(password)) return undefined;
  return password.normalize("NFC");
}

/**
 * Hashes a new password with Argon2id at today's settings. The password
 * must be a non-empty string of at most `MAX_PASSWORD_BYTES` bytes (check it with
 * `checkNewPassword` first); anything else throws.
 */
export async function hashPassword(password: string): Promise<string> {
  const text = passwordText(password);
  if (text === undefined) throw new TypeError("A password is well-formed text.");
  const bytes = utf8Bytes(text);
  if (bytes.length > MAX_PASSWORD_BYTES || bytes.length === 0) {
    throw new RangeError(`A password is 1 to ${String(MAX_PASSWORD_BYTES)} bytes.`);
  }
  const salt = randomBytes(SALT_BYTES);
  const hash = await withSlot(() => runArgon2(bytes, salt, ARGON2ID_SETTINGS));
  return formatArgon2idHash(ARGON2ID_SETTINGS, salt, hash);
}

let dummy: Promise<string> | undefined;

/**
 * A hash of a random password nobody knows, made once per process with
 * today's settings. Sign-in awaits it first, so the password workers are
 * started before anything differs between a known and an unknown address.
 */
export function dummyPasswordHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(32).toString("base64")).catch((error: unknown) => {
    dummy = undefined;
    throw error;
  });
  return dummy;
}

/**
 * Starts the password workers, for sign-in to await before anything differs
 * between a known and an unknown address. With the hashing on this thread
 * (one-request mode, D-241) there is nothing to start, and the hash would be
 * made again by every request's process, even for a sign-in made to wait
 * (S-1410).
 */
export async function startPasswordWork(): Promise<void> {
  if (!argon2IsOnMainThread()) await dummyPasswordHash();
}

function scryptWork(h: ScryptSettings): number {
  return 2 ** h.ln * h.r * h.p;
}

function argon2Work(h: Argon2idSettings): number {
  return h.m * h.t;
}

/** The costliest accepted scrypt setting, or none once scrypt is dropped. */
function costliestScrypt(allowed: readonly ScryptSettings[]): ScryptSettings | undefined {
  let top: ScryptSettings | undefined;
  for (const s of allowed) if (top === undefined || scryptWork(s) > scryptWork(top)) top = s;
  return top;
}

/** What `verifyPassword` found. */
export interface PasswordCheck {
  /** True only if the password matches a readable stored hash. */
  readonly ok: boolean;
  /** True if `ok` and the stored hash should be replaced with a new one. */
  readonly needsRehash: boolean;
}

const REFUSED: PasswordCheck = Object.freeze({ ok: false, needsRehash: false });

/**
 * Checks `password` against `stored` (a PHC string, or `undefined` for a
 * user that doesn't exist). Every failure costs the same (see the top of
 * this file): one Argon2id run at today's settings and, while scrypt is
 * accepted, one scrypt run at the costliest accepted setting.
 */
export function verifyPassword(
  password: unknown,
  stored: string | undefined,
): Promise<PasswordCheck> {
  return verifyPasswordAllowing(password, stored, ALLOWED_SCRYPT_SETTINGS);
}

/**
 * `verifyPassword` with another accepted scrypt set: for tests of a
 * settings change and of dropping scrypt (core's own tests use it; not
 * exported from the package).
 */
export function verifyPasswordAllowing(
  password: unknown,
  stored: string | undefined,
  allowedScrypt: readonly ScryptSettings[],
): Promise<PasswordCheck> {
  const parsed = parseStoredHash(stored, allowedScrypt);
  const text = passwordText(password);
  // An empty password can't be anyone's (MIN_PASSWORD_LENGTH), and the
  // Argon2id library refuses one: it is checked like an unknown user's.
  const usable =
    parsed !== undefined &&
    text !== undefined &&
    text !== "" &&
    utf8Bytes(text).length <= MAX_PASSWORD_BYTES;
  const padScrypt = costliestScrypt(allowedScrypt);
  // One slot for the check and its padding together: refused before any
  // work or not at all.
  return withSlot(async (): Promise<PasswordCheck> => {
    let ranArgon2 = false;
    let ranScrypt = false;
    if (usable) {
      const bytes = utf8Bytes(text);
      const key =
        parsed.kind === "argon2id"
          ? await runArgon2(bytes, parsed.salt, parsed)
          : await runScrypt(bytes, parsed.salt, parsed);
      if (timingSafeEqual(key, parsed.hash)) {
        return { ok: true, needsRehash: passwordHashNeedsRehash(stored, allowedScrypt) };
      }
      // An older setting that is cheaper than the one padded to counts as
      // not run: the failure is padded to the full cost.
      if (parsed.kind === "argon2id") {
        ranArgon2 = argon2Work(parsed) >= argon2Work(ARGON2ID_SETTINGS);
      } else {
        ranScrypt = padScrypt !== undefined && scryptWork(parsed) >= scryptWork(padScrypt);
      }
    }
    // Random inputs of a fixed size, so a long password costs no more and
    // nothing here can match.
    if (!ranArgon2) await runArgon2(randomBytes(32), randomBytes(SALT_BYTES), ARGON2ID_SETTINGS);
    if (!ranScrypt && padScrypt !== undefined) {
      await runScrypt(randomBytes(32), randomBytes(SALT_BYTES), padScrypt);
    }
    return REFUSED;
  });
}

// ---------------------------------------------------------------------------
// Rules for a new password

let common: ReadonlySet<string> | undefined;

function commonPasswords(): ReadonlySet<string> {
  common ??= new Set(COMMON_PASSWORDS_TEXT.split("\n").filter((line) => line !== ""));
  return common;
}

/** True if `password`, ignoring case, is one of the bundled common passwords. */
export function isCommonPassword(password: string): boolean {
  return commonPasswords().has(password.toLowerCase());
}

/** Words refused as most of any password in this install (D-052, ASVS 6.2.11). */
export const DEFAULT_CONTEXT_WORDS: readonly string[] = Object.freeze([
  "oculus",
  "dickinson",
  "historical",
  "society",
  "archive",
  "archives",
  "museum",
  "library",
]);

/** Context words shorter than this are ignored (they'd remove too much). */
const MIN_CONTEXT_WORD = 4;

/** Who and where a new password is for, to find its context words. */
export interface PasswordContext {
  readonly email?: string;
  readonly displayName?: string;
  readonly organizationName?: string;
  /** More words to refuse, beyond `DEFAULT_CONTEXT_WORDS`. */
  readonly words?: readonly string[];
}

/**
 * The context words for a new password: `DEFAULT_CONTEXT_WORDS`, the words
 * of the organization's name, the person's name and their email's local part
 * and domain labels, lower case, 4 or more letters or digits each.
 */
export function passwordContextWords(context: PasswordContext = {}): string[] {
  const words = new Set<string>(DEFAULT_CONTEXT_WORDS);
  const add = (text: unknown): void => {
    if (typeof text !== "string") return;
    // NFC like the password itself, and marks kept inside words, so
    // "Ame\u0301lie" and "Am\u00e9lie" give the same word.
    for (const word of text
      .normalize("NFC")
      .toLowerCase()
      .split(/[^\p{L}\p{M}\p{N}]+/u)) {
      if (Array.from(word).length >= MIN_CONTEXT_WORD) words.add(word);
    }
  };
  add(context.email);
  add(context.displayName);
  add(context.organizationName);
  for (const w of context.words ?? []) add(w);
  return [...words];
}

function characters(text: string): number {
  return Array.from(text).length;
}

/**
 * Checks a new password against D-052's rules, in its NFC form
 * (`passwordText`). Returns that form (never trimmed or otherwise changed)
 * or the issues: `not_text`, `invalid_text` (a lone surrogate),
 * `too_short`, `too_long`, `common_password`, `context_words`. The messages
 * never repeat the password.
 */
export function checkNewPassword(input: unknown, context: PasswordContext = {}): Validated<string> {
  if (typeof input !== "string") {
    return { ok: false, issues: [issue([], "not_text", "A password must be text.")] };
  }
  const password = passwordText(input);
  if (password === undefined) {
    return {
      ok: false,
      issues: [issue([], "invalid_text", "A password can't contain broken characters.")],
    };
  }
  const issues: Issue[] = [];
  if (utf8Bytes(password).length > MAX_PASSWORD_BYTES) {
    issues.push(
      issue([], "too_long", `A password can be at most ${String(MAX_PASSWORD_BYTES)} bytes long.`),
    );
  } else if (characters(password) < MIN_PASSWORD_LENGTH) {
    issues.push(
      issue(
        [],
        "too_short",
        `A password needs at least ${String(MIN_PASSWORD_LENGTH)} characters; ${String(RECOMMENDED_PASSWORD_LENGTH)} or more is better.`,
      ),
    );
  } else if (isCommonPassword(password)) {
    issues.push(
      issue([], "common_password", "That password is one of the most common ones. Choose another."),
    );
  } else {
    let rest = password.toLowerCase();
    // Longest words first, so "archives" goes before "archive".
    const words = passwordContextWords(context).sort((a, b) => b.length - a.length);
    for (const word of words) rest = rest.split(word).join("");
    if (characters(rest) < MIN_PASSWORD_LENGTH) {
      issues.push(
        issue(
          [],
          "context_words",
          "That password is mostly made of names or words connected with this site. Choose another.",
        ),
      );
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: password };
}
