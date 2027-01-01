/**
 * Two-step sign-in (T-038, D-052, D-068, D-069, D-077): setting up a TOTP
 * authenticator at first sign-in, checking codes and recovery codes, making
 * a new set of recovery codes, re-entering the password with the second
 * step, and a system admin's reset. Tables and guards are
 * `0014_second_factors.sql`; TOTP, base32 and recovery-code rules are core's
 * `totp.ts`; the secret key is `secret-key.ts`.
 *
 * - **Required for everyone** (D-052, John). A session waiting for its second
 *   step whose person has no factor yet must set one up: `startEnrolment`
 *   (a new secret, shown once as base32 text and an `otpauth://` link for
 *   the QR code) and `confirmEnrolment` (a code from the app; then 10
 *   recovery codes, shown once, and the session becomes full). Everyone
 *   else completes sign-in with `completeSecondStep` (a code or a recovery
 *   code). There is no way to turn it off; a system admin can only reset it
 *   (`resetSecondFactor`), which ends the person's sessions and sends them a
 *   one-time enrolment link without which they can't set it up again.
 * - **Or by emailed code** (T-104a, D-215, 0264), as the System settings'
 *   rule allows: `startEmailEnrolment` sets up a factor of kind `email` and
 *   sends its first code; `sendSecondStepCode` sends a new one for a sign-in,
 *   a re-entry, new recovery codes or a reset. Codes are 6 digits, 10
 *   minutes, single use, for one session and purpose, stored as salted
 *   hashes and counted like authenticator codes. Someone with an
 *   authenticator is never sent or accepted one. Weaker than an
 *   authenticator: the writer role can pass it (D-215).
 * - **Moving from emailed codes to an authenticator** (T-104d, D-220, 0268):
 *   `startAuthenticatorMove` (from a full session with the password and the
 *   emailed code entered in the last 10 minutes) sets up a pending
 *   authenticator beside the email factor, and `confirmAuthenticatorMove`
 *   (the current emailed code, sent for the move, or a recovery code, and a
 *   code from the new app) swaps them in one transaction, with new
 *   recovery codes; the database revokes the email factor only as part of
 *   that confirmation. `authenticatorMoveFor` says whether the rule offers
 *   or requires it. Never the other way (a reset).
 * - **The secret** is sealed with `OCULUS_SECRET_KEY` (AES-256-GCM) and opened
 *   only here, for one check, then wiped. It is never returned (except once
 *   at set-up), logged or put into an error. Database errors reach
 *   `onError` only as their SQLSTATE and constraint (no message, detail or
 *   `where`, which can carry the values sent).
 * - **Codes:** RFC 6238, the database's clock, one step either side, never a
 *   step at or before the last one used; compared in constant time.
 * - **Throttled** (D-077): TOTP codes per person (core's
 *   `SECOND_STEP_THROTTLE`, waits up to 15 minutes, never a permanent
 *   lockout, each wait recorded in `second_step_alerts` for a notice);
 *   wrong TOTP codes no right code in the same session explained are kept
 *   for 30 days (`wrong:<user>`); the next session's first code, or the
 *   cleanup command an hour on, records an alert for them (S-045), so a few
 *   guesses a day are told too. A code goes on it only once it is known to
 *   be wrong, and each session keeps its own share, which is exactly what
 *   its right code takes off (S-054b);
 *   every code, recovery codes included, per session (a waiting session
 *   ends after 5 wrong codes, a full one is signed out) and per client
 *   address. Recovery codes (120 bits) skip the per-person counter, so
 *   someone guessing TOTP codes with the password can't keep the person out.
 * - **Bound in the database** (0014): every success writes a pass in the
 *   same transaction as what it allows (promotion, the password entered
 *   again, new recovery codes, a reset), and the database refuses those
 *   without it. A pass needs the next link back of the factor's hash chain
 *   (computed here from the secret) or a real unused recovery code. Two
 *   uses of one code race on the factor row: one wins; the loser is told
 *   the code was used, and isn't counted as a wrong guess.
 */
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  EMAIL_CODE_RESEND_SECONDS,
  MAX_EMAIL_CODES_PER_PERSON_HOUR,
  MAX_EMAIL_CODES_PER_SESSION_HOUR,
  MAX_PENDING_CODE_FAILURES,
  allowedSecondStepMethods,
  maskEmailAddress,
  newEmailCode,
  secondStepMethodsOf,
  RECENT_AUTHENTICATION_SECONDS,
  RECOVERY_CODE_COUNT,
  SECOND_STEP_THROTTLE,
  SOURCE_THROTTLE,
  encodeBase32,
  hashRecoveryCode,
  hashSessionToken,
  isOrganizationId,
  isUserId,
  matchTotpStep,
  newRecoveryCode,
  newSessionToken,
  newTotpSecret,
  normalizeRecoveryCode,
  passwordOnlyAllowed,
  passwordOnlyForSetUp,
  normalizeTotpCode,
  otpauthUri,
  throttleAttempt,
  throttleSourceKey,
  type OrganizationId,
  type SessionId,
  type ThrottleDecision,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  INVALID_CREDENTIALS,
  markSignedIn,
  signInChecked,
  type SignInFailure,
  type VerifiedSignIn,
} from "./accounts.js";
import type { Database, Queryable } from "./client.js";
import { readSystemSettings } from "./permissions.js";
import {
  passedSecondStep,
  secondStepGuardRefused,
  writeSecondStepPass,
  type CodePurpose,
  type PassMaterial,
  type PassPurpose,
} from "./second-step.js";
import {
  assertSecretKeyring,
  openSecret,
  sealSecret,
  sealedUnderOldKey,
  type SecretKeyring,
} from "./secret-key.js";
import {
  CODE_REFUSED,
  LIVE_FULL,
  NO_SESSION,
  callOptions,
  endAllSessionsForUser,
  failureFor,
  fullColumns,
  fullSession,
  hasOnly,
  inTransaction,
  isMemberIn,
  memberOfOption,
  own,
  promoteSession,
  readPendingSession,
  refused,
  refusedFor,
  resolveSession,
  tokenHash,
  type FullRow,
  type FullSession,
  type IssuedSession,
  type NoSession,
  type PromotionRefusal,
  type SessionCallOptions,
  type SessionFailure,
  WRONG_CODE_MEMORY_SECONDS,
  beganWithProvider,
} from "./sessions.js";
import { sql } from "./sql.js";

/** The recent re-authentication window (10 minutes). */
const RECENT_SECONDS = RECENT_AUTHENTICATION_SECONDS;

/**
 * What the writer role needs on 0014's tables, beyond SELECT (D-067,
 * D-077): factors are inserted (set-up) and updated (the chain, confirming,
 * re-sealing, a reset; UPDATE is also what the pass trigger's `FOR UPDATE`
 * needs); passes and alerts are only inserted; recovery codes and enrolment
 * tokens are inserted and updated (used, superseded); the wrong-code
 * counters as `sign_in_throttles`. Nothing deletes a factor, a pass, a
 * recovery code, a token or an alert.
 */
export const SECOND_FACTOR_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    second_factors: Object.freeze(["INSERT", "UPDATE"]),
    second_step_passes: Object.freeze(["INSERT"]),
    second_step_recovery_codes: Object.freeze(["INSERT", "UPDATE"]),
    second_step_throttles: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    second_step_alerts: Object.freeze(["INSERT"]),
    // Sign-in codes being checked (S-054d): written, marked told, settled.
    second_step_code_checks: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    second_step_enrolment_tokens: Object.freeze(["INSERT", "UPDATE"]),
    // Emailed codes (T-104a, 0264): sent, then used or superseded; never deleted.
    second_step_email_codes: Object.freeze(["INSERT", "UPDATE"]),
  });

/** The issuer shown in authenticator apps unless the caller names another. */
export const DEFAULT_TOTP_ISSUER = "Oculus";

/** How many times one waiting session may start setting up a factor. */
export const MAX_ENROLMENT_STARTS = 5;

/**
 * Links in a new factor's hash chain: how many TOTP passes (sign-ins and
 * re-entries) it takes before it is used up. 20,000 is about 5 years at 10 a
 * day; computing a link costs at most 20,000 SHA-256 runs (about 50 ms).
 */
export const TOTP_CHAIN_LENGTH = 20_000;

/** How long an enrolment link after a reset works. */
export const ENROLMENT_TOKEN_SECONDS = 3 * 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Results

/** A refusal of the second step itself. */
export type SecondStepRefusal =
  | { readonly ok: false; readonly code: "invalid_code"; readonly message: string }
  | {
      readonly ok: false;
      readonly code: "throttled";
      readonly message: string;
      readonly retryAfterSeconds: number;
    }
  | {
      readonly ok: false;
      /** Too many wrong codes in this session: it has ended. */
      readonly code: "too_many_attempts";
      readonly message: string;
    }
  | { readonly ok: false; readonly code: "enrolment_required"; readonly message: string }
  | {
      readonly ok: false;
      /** After a reset: the one-time enrolment link sent to the person is needed. */
      readonly code: "enrolment_token_required";
      readonly message: string;
    }
  | { readonly ok: false; readonly code: "already_enrolled"; readonly message: string }
  | {
      readonly ok: false;
      /** Enter the password and a code again first (the last 10 minutes). */
      readonly code: "reauthentication_required";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** No fresh sign-in at the provider waits for this session (S-442). */
      readonly code: "provider_not_confirmed";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** The secret can't be opened (key changed or wrong) or its chain is used up: use a recovery code. */
      readonly code: "second_step_unavailable";
      readonly message: string;
    }
  | { readonly ok: false; readonly code: "invalid_request"; readonly message: string }
  | {
      readonly ok: false;
      /** The System settings' second-step rule doesn't allow that method (T-104a). */
      readonly code: "method_not_allowed";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** The person's two-step sign-in isn't by email, so no code is sent (T-104a). */
      readonly code: "not_by_email";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** The emailed code couldn't be sent: try again, or use a recovery code. */
      readonly code: "delivery_failed";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /**
       * A code is needed (T-105a): this isn't a desktop install, or the
       * person turned a second step on for themselves.
       */
      readonly code: "code_required";
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** No move to an authenticator was started in this session, or it was replaced (T-104d). */
      readonly code: "move_not_started";
      readonly message: string;
    };

const INVALID_CODE = CODE_REFUSED as SecondStepRefusal;

const TOO_MANY: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "too_many_attempts",
  message: "Too many wrong codes. Sign in again.",
});

const TOO_MANY_STARTS: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "too_many_attempts",
  message: "Too many tries at setting up. Sign in again.",
});

const ENROLMENT_REQUIRED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "enrolment_required",
  message: "Set up two-step sign-in first.",
});

const ENROLMENT_TOKEN_REQUIRED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "enrolment_token_required",
  message:
    "Your two-step sign-in was reset. Open the set-up link sent to your email address to set it up again.",
});

const ALREADY_ENROLLED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "already_enrolled",
  message: "Two-step sign-in is already set up for this account.",
});

/** S-442: nobody signed in again at the provider for this session just now. */
const PROVIDER_NOT_CONFIRMED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "provider_not_confirmed",
  message: "Sign in with your organization's account again first, then type your code.",
});

const REAUTHENTICATION_REQUIRED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "reauthentication_required",
  message: "Enter your password and a code again first.",
});

const UNAVAILABLE: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "second_step_unavailable",
  message:
    "Codes from your authenticator app can't be checked just now. Use one of your recovery codes, or ask a system admin to reset your two-step sign-in.",
});

const INVALID_REQUEST: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "invalid_request",
  message:
    "Give the 6-digit code (from your authenticator app or your email), or one recovery code, and the client address.",
});

const METHOD_NOT_ALLOWED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "method_not_allowed",
  message: "Your organization doesn't use that two-step method. Choose another.",
});

const NOT_BY_EMAIL: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "not_by_email",
  message: "Your two-step sign-in uses an authenticator app, so no code is emailed.",
});

const DELIVERY_FAILED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "delivery_failed",
  message:
    "The code couldn't be emailed just now. Try again in a minute, or use one of your recovery codes.",
});

const CODE_REQUIRED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "code_required",
  message: "Enter the code from your two-step sign-in.",
});

const MOVE_NOT_STARTED: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "move_not_started",
  message:
    "Start setting up the authenticator app again: scan the new QR code, then type its code.",
});

const NOT_MOVED_FROM_AUTHENTICATOR: SecondStepRefusal = Object.freeze({
  ok: false,
  code: "not_by_email",
  message:
    "Your two-step sign-in already uses an authenticator app. To use another app, ask a system manager to reset it.",
});

/** The pass for no second step, on a desktop install (T-105a, 0265). */
const DESKTOP_PASS: NoCodePass = Object.freeze({ method: "desktop", factorId: null });

/** The pass for the password alone, while the sign-in rule allows it (S-309, 0363). */
const PASSWORD_PASS: NoCodePass = Object.freeze({ method: "password", factorId: null });

/** A pass with no code: the desktop's, or the password alone's. */
type NoCodePass = Extract<PassMaterial, { readonly factorId: null }>;

const PASSWORD_RESET_REFUSED = Object.freeze({
  code: "not_permitted",
  message:
    "You sign in with your password only, so you can't reset someone's authenticator app or a system manager's two-step sign-in. A system manager with two-step sign-in set up must do this.",
});

const SENDS_WAIT_MESSAGE = "Too many codes sent. Wait a little before asking for another.";

function throttled(retryAfterSeconds: number): SecondStepRefusal {
  return {
    ok: false,
    code: "throttled",
    message: "Too many wrong codes. Wait a little and try again.",
    retryAfterSeconds,
  };
}

// ---------------------------------------------------------------------------
// Errors for the log

/** A database error as the log may see it: SQLSTATE and constraint only. */
export class SecondStepDatabaseError extends Error {
  constructor(
    readonly code: string | undefined,
    readonly constraint: string | undefined,
  ) {
    super(`Database error ${code ?? "(no SQLSTATE)"}${constraint ? ` (${constraint})` : ""}.`);
  }
}
SecondStepDatabaseError.prototype.name = "SecondStepDatabaseError";

function summarize(error: unknown): SecondStepDatabaseError {
  const fields =
    typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  const code = typeof fields.code === "string" ? fields.code : undefined;
  const constraint = typeof fields.constraint === "string" ? fields.constraint : undefined;
  return new SecondStepDatabaseError(code, constraint);
}

/**
 * The call's options with `onError` seeing only a summary of each error: a
 * failed statement here may have carried a chain link, a recovery code or
 * an enrolment token as a parameter, and pg's `where` and `detail` can
 * repeat parameters (D-068).
 */
function safeOptions(options: unknown, extra: readonly string[] = []): SessionCallOptions {
  const call = callOptions(options, extra);
  const onError = call.onError;
  return onError === undefined
    ? {}
    : {
        onError: (error) => {
          onError(summarize(error));
        },
      };
}

// ---------------------------------------------------------------------------
// Codes as given

type CodeInput =
  | { readonly kind: "totp"; readonly code: string }
  | { readonly kind: "recovery"; readonly code: string };

/** Exactly one of `code` (6 digits) or `recoveryCode`, or `undefined`. */
function codeInput(input: unknown): CodeInput | undefined {
  const code = own(input, "code");
  const recovery = own(input, "recoveryCode");
  if (code !== undefined && recovery === undefined) {
    const digits = normalizeTotpCode(code);
    return digits === undefined ? undefined : { kind: "totp", code: digits };
  }
  if (recovery !== undefined && code === undefined) {
    const canonical = normalizeRecoveryCode(recovery);
    return canonical === undefined ? undefined : { kind: "recovery", code: canonical };
  }
  return undefined;
}

/** The client address as given (a string up to 100 characters), or `undefined`. */
function sourceOf(input: unknown): string | undefined {
  const source = own(input, "source");
  return typeof source === "string" && source.length <= 100 ? source : undefined;
}

// ---------------------------------------------------------------------------
// Factors and the hash chain

interface FactorRow {
  id: string;
  /** `totp` (an authenticator) or `email` (emailed codes, T-104a). */
  kind: "totp" | "email";
  state: "pending" | "active";
  /** The sealed TOTP secret; `null` for an email factor. */
  secret_box: Buffer | null;
  /** Where an email factor's codes go; `null` for an authenticator. */
  email: string | null;
  generation: string;
  chain_length: number;
  last_step: string;
  enrol_session_id: string;
}

async function liveFactor(q: Queryable, userId: UserId): Promise<FactorRow | undefined> {
  const rows = await q.rows<FactorRow>(sql`
    SELECT id::text AS id, kind, state, secret_box, email,
           ratchet_generation::text AS generation,
           chain_length, last_step::text AS last_step, enrol_session_id::text AS enrol_session_id
    FROM public.second_factors WHERE user_id = ${userId}::uuid AND state <> 'revoked'
    -- T-104d: a move's authenticator may be pending beside the factor in use.
    ORDER BY state = 'active' DESC
    LIMIT 1`);
  return rows[0];
}

/**
 * S-165's option B (T-150c, D-301), as 0321's pass guard says it: true when
 * `managerId` is "on email" (their set-up in use came from email: an email
 * factor, or an authenticator from a move) while another active system
 * manager has an authenticator of their own, and the action is resetting a
 * system manager's two-step or anyone's authenticator; and for making a
 * system manager, whenever their set-up came from email (0321's grant
 * check: the writer can pass a second step for someone on email, D-215).
 */
export async function emailManagerMayNot(
  q: Queryable,
  managerId: UserId,
  action: { readonly make: true } | { readonly resetOf: UserId },
): Promise<boolean> {
  if ("make" in action) {
    // Making one needs an authenticator of the maker's own (0321's grant
    // check), whoever else there is.
    const rows = await q.rows<{ refused: boolean }>(
      sql`SELECT public.system_manager_on_email(${managerId}::uuid) AS refused`,
    );
    return rows[0]?.refused === true;
  }
  const target = action.resetOf;
  const rows = await q.rows<{ refused: boolean }>(sql`
    SELECT public.system_manager_restricted(${managerId}::uuid)
       AND (EXISTS (SELECT 1 FROM public.users v
                       WHERE v.id = ${target}::uuid AND v.system_admin)
            OR EXISTS (SELECT 1 FROM public.second_factors t
                       WHERE t.user_id = ${target}::uuid AND t.kind = 'totp'
                         AND t.state <> 'revoked'
                         AND NOT (t.state = 'pending' AND t.replaces IS NOT NULL))) AS refused`);
  return rows[0]?.refused === true;
}

/** The additional data a factor's secret is sealed with. Not exported from `@oculus/db`. */
export function secretContext(factorId: string, userId: UserId): string {
  return `oculus totp secret v1\u0000${factorId}\u0000${userId}`;
}

/**
 * What a presentation of an enrolment token (a reset's set-up code, or a
 * "Lost your code?" link's token) writes (S-410, 0568): the SHA-256 of the
 * code, never the code. The table keeps SHA-256 of this, so the proof itself
 * is stored nowhere.
 */
export function enrolmentProof(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

function sha256(bytes: Uint8Array): Buffer {
  return createHash("sha256").update(bytes).digest();
}

/** An emailed code as stored (0264): SHA-256 of its salt then its digits. */
function emailCodeHash(salt: Uint8Array, code: string): Buffer {
  return createHash("sha256").update(salt).update(code, "utf8").digest();
}

/**
 * Link `k` of a factor's hash chain (0014): L_0 = HMAC-SHA-256(secret,
 * label ‖ factor), L_{k+1} = SHA-256(L_k). The factor stores L_N at set-up;
 * the pass after `g` earlier ones reveals L_{N-g-1}. Not exported from
 * `@oculus/db`.
 */
export function chainLink(secret: Uint8Array, factorId: string, k: number): Buffer {
  let link: Buffer = createHmac("sha256", secret)
    .update(`oculus second step chain v1\u0000${factorId}`, "utf8")
    .digest();
  for (let i = 0; i < k; i++) link = sha256(link);
  return link;
}

/** The current TOTP step by the database's clock (D-052: one clock decides). */
async function stepNow(q: Queryable): Promise<bigint> {
  const rows = await q.rows<{ step: string }>(sql`SELECT public.totp_step_now()::text AS step`);
  const step = rows[0]?.step;
  if (step === undefined) throw new Error("The database gave no time.");
  return BigInt(step);
}

type Verified =
  | { readonly ok: true; readonly pass: PassMaterial }
  | { readonly ok: false; readonly why: "wrong" | "unavailable" };

/** What a code is checked for: the session it is typed in, and why (an emailed code is for one of each). */
interface CodeUse {
  readonly sessionId: SessionId;
  readonly purpose: PassPurpose;
}

/**
 * Checks a code against a factor; on success, the pass for the database.
 * Wipes the secret. For an email factor the 6 digits are checked against the
 * live emailed code for this session and purpose (T-104a): its salted hash,
 * compared in constant time, and only while it is unused, not superseded
 * and unexpired by the database's clock (the trigger checks all of it again).
 */
async function verifyCode(
  db: Queryable,
  keys: SecretKeyring,
  userId: UserId,
  factor: FactorRow,
  input: CodeInput,
  use: CodeUse,
): Promise<Verified> {
  if (input.kind === "totp" && factor.kind === "email") {
    const rows = await db.rows<{ salt: Buffer; code_hash: Buffer }>(sql`
      SELECT salt, code_hash FROM public.second_step_email_codes
      WHERE user_id = ${userId}::uuid AND factor_id = ${factor.id}::uuid
        AND session_id = ${use.sessionId}::uuid AND purpose = ${use.purpose}
        AND used_at IS NULL AND superseded_at IS NULL AND expires_at > clock_timestamp()`);
    const live = rows[0];
    // Hashed and compared whether or not a code is live, so the time taken
    // doesn't say which.
    const salt = live?.salt ?? Buffer.alloc(16);
    const expected = live?.code_hash ?? Buffer.alloc(32);
    const given = emailCodeHash(salt, input.code);
    const same = timingSafeEqual(given, expected);
    if (live === undefined || !same) return { ok: false, why: "wrong" };
    return { ok: true, pass: { method: "email", factorId: factor.id, code: input.code } };
  }
  if (input.kind === "recovery") {
    const found = await db.rows(sql`
      SELECT 1 FROM public.second_step_recovery_codes c
      WHERE c.user_id = ${userId}::uuid AND c.factor_id = ${factor.id}::uuid
        AND c.code_hash = ${hashRecoveryCode(input.code)}
        AND c.used_at IS NULL AND c.superseded_at IS NULL`);
    if (factor.state !== "active" || found.length !== 1) return { ok: false, why: "wrong" };
    return { ok: true, pass: { method: "recovery", factorId: factor.id, code: input.code } };
  }
  if (factor.secret_box === null) return { ok: false, why: "unavailable" };
  const left = factor.chain_length - Number(factor.generation);
  if (left < 1) return { ok: false, why: "unavailable" };
  const secret = openSecret(keys, factor.secret_box, secretContext(factor.id, userId));
  if (secret === undefined) return { ok: false, why: "unavailable" };
  try {
    const now = await stepNow(db);
    const step = matchTotpStep(secret, input.code, now, BigInt(factor.last_step));
    if (step === undefined) return { ok: false, why: "wrong" };
    return {
      ok: true,
      pass: {
        method: "totp",
        factorId: factor.id,
        step,
        reveal: chainLink(secret, factor.id, left - 1),
      },
    };
  } finally {
    secret.fill(0);
  }
}

// ---------------------------------------------------------------------------
// Throttling (D-068's way of counting; D-077's counters)

interface Who {
  readonly userId: UserId;
  /** The session the code is typed in: waiting for its second step, or full. */
  readonly sessionId?: SessionId;
  /** The client address, for its own counter. */
  readonly source?: string;
  /**
   * A sign-in's second step (a waiting session): only its TOTP codes go on
   * the unexplained counter (S-045). A full session's codes (re-entry, new
   * recovery codes, a reset) come after a whole sign-in, so they don't.
   */
  readonly signIn?: true;
}

/**
 * A counter with a wait (the person's or the address's) that an attempt was
 * counted on (S-114): the time the attempt stamped on it and the time it
 * held before, in milliseconds by the database's clock, so the attempt can
 * be taken off again without leaving its time behind (as accounts.ts's
 * `giveBack` does for sign-in, D-068's amendment).
 */
interface Stamp {
  readonly key: string;
  readonly stampedAt: number;
  readonly previousAt: number | null;
}

interface Counted {
  readonly keys: readonly string[];
  /** What the attempt stamped on its `user:` and `source:` counters (S-114). */
  readonly stamps: readonly Stamp[];
  readonly sessionFailures: number;
  /** The person's unexplained wrong-code counter (S-045), always locked; never a wait. */
  readonly wrongKey: string;
  /**
   * The session's counter key when its codes go on the unexplained counter
   * (a sign-in's), else undefined.
   */
  readonly signInSessionKey: string | undefined;
  /**
   * Whether this code, if wrong, goes on the unexplained counter (S-054b): a
   * sign-in's TOTP code whose attempt didn't start a wait (the wait's alert
   * already told it).
   */
  readonly countIfWrong: boolean;
  /**
   * The row standing for this code while it is checked (S-054d), when it
   * would go on the unexplained counter: its count deletes it, so it is
   * counted once, and the cleanup tells it if the count never came.
   */
  readonly checkId: string | undefined;
}

function wrongKeyOf(userId: UserId): string {
  return `wrong:${userId}`;
}

/** The counters an attempt with `input` counts against, in key order. */
function keysFor(who: Who, input: CodeInput): string[] {
  const keys: string[] = [];
  // Recovery codes (120 bits) skip the person's counter, so someone
  // guessing TOTP codes with the password can't keep the person out.
  if (input.kind === "totp") keys.push(`user:${who.userId}`);
  if (who.sessionId !== undefined) keys.push(`session:${who.sessionId}`);
  if (who.source !== undefined) keys.push(throttleSourceKey(who.source));
  return keys.sort();
}

type Attempt =
  | ({ readonly allowed: true } & Counted)
  | { readonly allowed: false; readonly retryAfterSeconds: number }
  | { readonly allowed: false; readonly exhausted: true };

/**
 * Counts this attempt up front against its counters, in one short
 * transaction with the rows locked in key order, so codes sent at once are
 * counted one by one; or says how long to wait. An attempt during a wait is
 * not counted (D-068). An alert row is written for the notice when the
 * person's counter starts a wait (and every 10 wrong codes after), or
 * (S-045) when a session's first code finds wrong TOTP codes from other
 * sessions that no right code explained: someone with the password tried
 * codes and gave up, which the person's counter, cleared by their next right
 * code and forgotten after a day, would never show. An alert takes those
 * codes off the unexplained counter, so each is told once. Each alert keeps
 * when the newest code it tells was typed (`last_code_at`, S-054c), for the
 * notice.
 */
async function takeCodeAttempt(
  db: Database,
  who: Who,
  input: CodeInput,
  factorId: string,
): Promise<Attempt> {
  const keys = keysFor(who, input);
  const wrongKey = wrongKeyOf(who.userId);
  const signIn = who.signIn === true;
  const sessionKey = who.sessionId === undefined ? undefined : `session:${who.sessionId}`;
  const signInSessionKey = signIn ? sessionKey : undefined;
  // Every counter, the unexplained one included, locked in key order.
  const locked = [...keys, wrongKey].sort();
  for (let round = 1; ; round++) {
    const decided = await inTransaction(db, async (tx): Promise<Attempt | "row_gone"> => {
      for (const key of locked) {
        await tx.execute(sql`
          INSERT INTO public.second_step_throttles (key) VALUES (${key}) ON CONFLICT (key) DO NOTHING`);
      }
      const rows = await tx.rows<{
        key: string;
        failures: number;
        last_ms: number | null;
        unexplained: number;
        told_round: string;
      }>(sql`
        SELECT key, failures, (extract(epoch FROM last_failure_at) * 1000)::float8 AS last_ms,
               unexplained, told_round::text AS told_round
        FROM public.second_step_throttles WHERE key = ANY(${locked}::text[])
        ORDER BY key FOR UPDATE`);
      if (rows.length !== locked.length) return "row_gone";
      const clock = await tx.rows<{ now_ms: number }>(sql`
        SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now_ms`);
      const now = clock[0]?.now_ms;
      if (now === undefined) throw new Error("The database gave no time.");
      const decisions: { key: string; next: number | ThrottleDecision }[] = [];
      const stamps: Stamp[] = [];
      let wait = 0;
      let sessionFailures = 0;
      let unexplained = 0;
      // When the newest of those codes was typed (S-054c), before this one.
      let unexplainedAt: number | null = null;
      let round = 0n;
      for (const row of rows) {
        if (row.key === wrongKey) {
          // Forgotten after WRONG_CODE_MEMORY_SECONDS without a new one.
          const fresh =
            row.last_ms !== null && now - row.last_ms < WRONG_CODE_MEMORY_SECONDS * 1000;
          unexplained = fresh ? row.failures : 0;
          unexplainedAt = fresh ? row.last_ms : null;
          round = BigInt(row.told_round);
          continue;
        }
        if (row.key.startsWith("session:")) {
          if (row.failures >= MAX_PENDING_CODE_FAILURES) return { allowed: false, exhausted: true };
          sessionFailures = row.failures + 1;
          decisions.push({ key: row.key, next: sessionFailures });
          continue;
        }
        const rule = row.key.startsWith("user:") ? SECOND_STEP_THROTTLE : SOURCE_THROTTLE;
        const d = throttleAttempt(
          rule,
          { failures: row.failures, lastFailureAt: row.last_ms },
          now,
        );
        if (!d.allowed) wait = Math.max(wait, d.retryAfterSeconds);
        else {
          stamps.push({
            key: row.key,
            stampedAt: now,
            previousAt: row.last_ms,
          });
        }
        decisions.push({ key: row.key, next: d });
      }
      if (wait > 0) return { allowed: false, retryAfterSeconds: wait };
      // This session's own share of the unexplained counter (S-054b): its
      // wrong TOTP codes counted since the counter was last told. This code
      // isn't on it: it goes on only once it is known to be wrong.
      const ownRow = rows.find((r) => r.key === signInSessionKey);
      const mine =
        ownRow !== undefined && BigInt(ownRow.told_round) === round
          ? Math.min(ownRow.unexplained, unexplained)
          : 0;
      const fromOthers = unexplained - mine;
      let alertFailures: number | undefined;
      // The newest code the alert tells, for the notice (S-054c).
      let alertCodeAt: number | null = null;
      let waitAlert = false;
      for (const { key, next } of decisions) {
        if (typeof next === "number") {
          await tx.execute(sql`
            UPDATE public.second_step_throttles
            SET failures = ${next}, last_failure_at = clock_timestamp() WHERE key = ${key}`);
        } else if (next.allowed) {
          await tx.execute(sql`
            UPDATE public.second_step_throttles
            SET failures = ${next.next.failures},
                last_failure_at = to_timestamp(${next.next.lastFailureAt}::float8 / 1000)
            WHERE key = ${key}`);
          const over = next.next.failures - SECOND_STEP_THROTTLE.free;
          if (key.startsWith("user:") && over >= 0 && over % 10 === 0) {
            // The wait takes every unexplained code off the counter below,
            // so its count is never less than they are (S-054c): codes
            // another session left that the day's count doesn't have (a
            // full session's right code cleared it, or a day forgot it)
            // are told here, not dropped. The two can overlap, so the larger
            // is told, never the sum: no code is counted twice.
            // (This sign-in code isn't on the unexplained counter yet, S-054b;
            // the day's count has it, and so does this alert.)
            alertFailures = Math.max(
              next.next.failures,
              unexplained + (signInSessionKey !== undefined ? 1 : 0),
            );
            alertCodeAt = now;
            waitAlert = true;
          }
        }
      }
      // A session's first code finding other sessions' unexplained wrong codes (S-045).
      if (alertFailures === undefined && sessionFailures <= 1 && fromOthers > 0) {
        alertFailures = fromOthers;
        // A first code: none of this session's own codes is on the counter
        // yet, so its time is the newest of the others' codes.
        alertCodeAt = unexplainedAt;
      }
      if (alertFailures !== undefined) {
        await tx.execute(sql`
          INSERT INTO public.second_step_alerts (id, user_id, failures, last_code_at)
          VALUES (${randomUUID()}::uuid, ${who.userId}::uuid, ${alertFailures},
                  to_timestamp(${alertCodeAt}::float8 / 1000))`);
      }
      // Told now: only this session's own codes stay unexplained, and none
      // after a wait's alert, whose count has them (and this code). A new
      // round, so every other session's share is told too; this session's
      // share is carried into it.
      if (alertFailures !== undefined) {
        const left = waitAlert ? 0 : mine;
        await tx.execute(sql`
          UPDATE public.second_step_throttles
          SET failures = ${left}, told_round = told_round + 1
          WHERE key = ${wrongKey}`);
        if (signInSessionKey !== undefined) {
          await tx.execute(sql`
            UPDATE public.second_step_throttles
            SET unexplained = ${left}, told_round = ${String(round + 1n)}::bigint
            WHERE key = ${signInSessionKey}`);
        }
      }
      // A wait's alert told every code the person's counter has, codes
      // other sign-ins are still checking included (S-054c): those won't go
      // on the unexplained counter after their check (S-054d).
      // Only codes still in flight (review, W17): a row older than
      // CODE_CHECK_IN_FLIGHT_SECONDS is a count that failed, perhaps before
      // a right code cleared the person's counter, so this alert's number
      // may not have it; the cleanup tells it (an extra alert at worst,
      // never a guess left out).
      if (waitAlert) {
        await tx.execute(sql`
          UPDATE public.second_step_code_checks SET told = true
          WHERE user_id = ${who.userId}::uuid AND NOT told
            AND started_at >= clock_timestamp()
                              - make_interval(secs => ${CODE_CHECK_IN_FLIGHT_SECONDS})`);
      }
      const countIfWrong = signInSessionKey !== undefined && input.kind === "totp" && !waitAlert;
      // This code, until its check is settled (S-054d): in this transaction,
      // so a code counted up front can never be checked without it.
      let checkId: string | undefined;
      if (countIfWrong && who.sessionId !== undefined) {
        checkId = randomUUID();
        await tx.execute(sql`
          INSERT INTO public.second_step_code_checks (id, user_id, factor_id, session_id)
          VALUES (${checkId}::uuid, ${who.userId}::uuid, ${factorId}::uuid,
                  ${who.sessionId}::uuid)`);
      }
      return {
        allowed: true,
        keys,
        stamps,
        sessionFailures,
        wrongKey,
        signInSessionKey,
        countIfWrong,
        checkId,
      };
    });
    if (decided !== "row_gone") return decided;
    if (round >= 3) return { allowed: false, retryAfterSeconds: 1 };
  }
}

/**
 * How long a sign-in code's check can still be in flight (S-054d review):
 * a wait's alert marks only check rows this young as told. A check is one
 * clock read and a comparison, so a minute is generous.
 */
const CODE_CHECK_IN_FLIGHT_SECONDS = 60;

/** A code's check settled without a count (S-054d): best effort, the cleanup knows a right code by its pass. */
async function dropCodeCheck(db: Queryable, counted: Counted): Promise<void> {
  if (counted.checkId === undefined) return;
  await db
    .execute(sql`DELETE FROM public.second_step_code_checks WHERE id = ${counted.checkId}::uuid`)
    .catch(() => undefined);
}

/**
 * A right code: the person's and the session's counters start again; the
 * address's loses one; and the wrong codes this session put on the
 * unexplained counter are explained (a typo then the right code), so exactly
 * those come off it (S-045, S-054b): its share, while it is still the
 * counter's round. Codes another session's alert told since are not taken
 * off twice, and a later session's codes are never taken off.
 *
 * **Never throws** (S-1524): what the code was for has committed by now, and
 * a busy counter must not turn it into an error, whose new session token,
 * new recovery codes or set-up link would be lost. A counter left as it was
 * is one failure too many, forgotten in a day.
 */
async function clearCodeAttempts(db: Queryable, counted: Counted): Promise<void> {
  await dropCodeCheck(db, counted);
  const personal = counted.keys.filter((k) => !k.startsWith("source:"));
  const sources = counted.keys.filter((k) => k.startsWith("source:"));
  // First, in one statement, so no alert can come between reading the share
  // and taking it off: the session's and the person's unexplained rows,
  // locked in key order (`session:` sorts before `wrong:`).
  // Best effort, as the rest (review); a share left behind is told later.
  if (counted.signInSessionKey !== undefined) {
    await db
      .execute(
        sql`
      WITH locked AS (
        SELECT key, unexplained, told_round FROM public.second_step_throttles
        WHERE key IN (${counted.signInSessionKey}, ${counted.wrongKey})
        ORDER BY key FOR UPDATE
      ), mine AS (
        SELECT coalesce(max(s.unexplained), 0) AS n
        FROM locked s JOIN locked w
          ON s.key = ${counted.signInSessionKey} AND w.key = ${counted.wrongKey}
         AND s.told_round = w.told_round
      )
      UPDATE public.second_step_throttles t
      SET failures = CASE WHEN t.key = ${counted.wrongKey}
                          THEN greatest(t.failures - (SELECT n FROM mine), 0) ELSE t.failures END,
          unexplained = 0
      FROM locked WHERE t.key = locked.key`,
      )
      .catch(() => undefined);
  }
  // Each statement locks its rows in key order first (S-054a), as
  // takeCodeAttempt does: a scan in the table's own order could lock
  // `user:` before `session:` and deadlock with an attempt.
  await db
    .execute(
      sql`
    WITH locked AS (
      SELECT key FROM public.second_step_throttles
      WHERE key = ANY(${personal}::text[]) ORDER BY key FOR UPDATE
    )
    DELETE FROM public.second_step_throttles t USING locked WHERE t.key = locked.key`,
    )
    .catch(() => undefined);
  await takeOff(db, sources, counted).catch(() => undefined);
}

/**
 * Takes the attempt off `keys` (locked in key order first, S-054a, as
 * takeCodeAttempt locks them): one failure fewer, and, on a counter the
 * attempt stamped, the time it held before, unless a later attempt has
 * stamped it since (S-114). Without the time, an address many people sign
 * in from, once past its free failures, would keep its wait and its hour
 * going for as long as right codes kept arriving. A session's counter has
 * no wait and keeps its time.
 */
async function takeOff(db: Queryable, keys: readonly string[], counted: Counted): Promise<void> {
  const stamps = counted.stamps.filter((s) => keys.includes(s.key));
  await db.execute(sql`
    WITH locked AS (
      SELECT key FROM public.second_step_throttles
      WHERE key = ANY(${[...keys]}::text[]) ORDER BY key FOR UPDATE
    ), stamps AS (
      SELECT * FROM unnest(
        ${stamps.map((s) => s.key)}::text[],
        ${stamps.map((s) => s.stampedAt)}::float8[],
        ${stamps.map((s) => s.previousAt)}::float8[]
      ) AS s (key, stamped_ms, previous_ms)
    )
    UPDATE public.second_step_throttles t
    SET failures = greatest(t.failures - 1, 0),
        last_failure_at = CASE
          WHEN t.last_failure_at = (SELECT to_timestamp(s.stamped_ms / 1000) FROM stamps s
                                    WHERE s.key = t.key)
            THEN (SELECT to_timestamp(s.previous_ms / 1000) FROM stamps s WHERE s.key = t.key)
          ELSE t.last_failure_at END
    FROM locked WHERE t.key = locked.key`);
}

/**
 * An attempt counted up front that says nothing about the guesser: the
 * code couldn't be checked (the secret didn't open), or it was right but
 * lost a race (used meanwhile on another connection), or it was right and
 * the sign-in stopped for another reason. Such a code was never put on the
 * unexplained counter (S-054b).
 */
async function giveBackCodeAttempt(db: Queryable, counted: Counted): Promise<void> {
  await dropCodeCheck(db, counted);
  await takeOff(db, counted.keys, counted);
}

/**
 * A sign-in's TOTP code found wrong goes on the person's unexplained counter
 * and on its session's share (S-054b), in one transaction with both rows
 * locked in key order. Not when the factor the code was checked against
 * was revoked meanwhile (an admin reset revokes it and forgets the counter,
 * S-054a): such a code was aimed at a factor no longer in use and would be
 * told later as someone else's. A session ended meanwhile still counts.
 */
async function countWrongCode(
  db: Database,
  who: Who,
  counted: Counted,
  factorId: string,
): Promise<void> {
  const sessionKey = counted.signInSessionKey;
  if (!counted.countIfWrong || sessionKey === undefined) return;
  const wrongKey = counted.wrongKey;
  // Again if the cleanup deleted the new row in between (review), as takeCodeAttempt does.
  for (let round = 1; round <= 3; round++) {
    const done = await countWrongCodeOnce(db, who, sessionKey, wrongKey, factorId, counted.checkId);
    if (done) return;
  }
}

/** One try of countWrongCode: false when the `wrong:` row went before it was locked. */
async function countWrongCodeOnce(
  db: Database,
  who: Who,
  sessionKey: string,
  wrongKey: string,
  factorId: string,
  checkId: string | undefined,
): Promise<boolean> {
  return inTransaction(db, async (tx) => {
    await tx.execute(sql`
      INSERT INTO public.second_step_throttles (key) VALUES (${wrongKey}) ON CONFLICT (key) DO NOTHING`);
    const rows = await tx.rows<{
      key: string;
      failures: number;
      fresh: boolean;
      unexplained: number;
      told_round: string;
    }>(sql`
      SELECT key, failures, unexplained, told_round::text AS told_round,
             coalesce(last_failure_at > clock_timestamp()
               - make_interval(secs => ${WRONG_CODE_MEMORY_SECONDS}), false) AS fresh
      FROM public.second_step_throttles WHERE key IN (${sessionKey}, ${wrongKey})
      ORDER BY key FOR UPDATE`);
    const wrong = rows.find((r) => r.key === wrongKey);
    const ownRow = rows.find((r) => r.key === sessionKey);
    if (wrong === undefined) return false;
    // Settled here, with the count (S-054d), after the counters (the order
    // takeCodeAttempt locks in): gone means the cleanup told it already;
    // told means a wait's alert did. Either way it isn't counted again.
    if (checkId !== undefined) {
      const [check] = await tx.rows<{ told: boolean }>(sql`
        DELETE FROM public.second_step_code_checks WHERE id = ${checkId}::uuid RETURNING told`);
      if (check === undefined || check.told) return true;
    }
    // Only the factor, not the session: the guesser ends their own session
    // (signing out, or a code past its cap) while a code is being checked,
    // and the code must still be counted (S-054b review).
    const live = await tx.rows(sql`
      SELECT 1 FROM public.second_factors f
      WHERE f.id = ${factorId}::uuid AND f.user_id = ${who.userId}::uuid
        AND f.state <> 'revoked'`);
    if (live.length === 0) return true;
    // A counter forgotten after 30 days starts again, in a new round.
    const round = BigInt(wrong.told_round) + (wrong.fresh ? 0n : 1n);
    const before = wrong.fresh ? wrong.failures : 0;
    const share =
      ownRow !== undefined && BigInt(ownRow.told_round) === round ? ownRow.unexplained : 0;
    await tx.execute(sql`
      UPDATE public.second_step_throttles
      SET failures = ${before + 1}, last_failure_at = clock_timestamp(),
          told_round = ${String(round)}::bigint
      WHERE key = ${wrongKey}`);
    // A session gone meanwhile has no share left to explain.
    if (ownRow !== undefined) {
      await tx.execute(sql`
        UPDATE public.second_step_throttles
        SET unexplained = ${share + 1}, told_round = ${String(round)}::bigint
        WHERE key = ${sessionKey}`);
    }
    return true;
  });
}

/** Ends a session after its last allowed wrong code. */
async function endSessionById(db: Queryable, sessionId: SessionId): Promise<void> {
  await db.execute(sql`DELETE FROM public.sessions WHERE id = ${sessionId}::uuid`);
}

/**
 * After a wrong code (already counted for the waits): it goes on the
 * unexplained counter, then `invalid_code`, or the session ends.
 */
async function wrongCode(
  db: Database,
  who: Who,
  counted: Counted,
  factorId: string,
): Promise<SecondStepRefusal> {
  const ending = counted.sessionFailures >= MAX_PENDING_CODE_FAILURES ? who.sessionId : undefined;
  try {
    // Tried once more if it fails (S-054b review): the code was checked, so
    // a count lost to a passing timeout would be a guess never told (S-054d).
    try {
      await countWrongCode(db, who, counted, factorId);
    } catch {
      await countWrongCode(db, who, counted, factorId);
    }
  } finally {
    // The session ends whether or not the count went through.
    if (ending !== undefined) await endSessionById(db, ending);
  }
  return ending !== undefined ? TOO_MANY : INVALID_CODE;
}

/**
 * Runs a right code's promotion; if it throws, the code's attempt is given
 * back (best effort) before the error goes on, so a right code that never
 * reached the clear isn't left counted against the person (S-054b).
 */
async function settled<T>(db: Queryable, checked: Counted, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    await giveBackCodeAttempt(db, checked).catch(() => undefined);
    throw error;
  }
}

/** A right code whose pass the database refused because another use won the race. */
async function lostRace(db: Queryable, counted: Counted): Promise<SecondStepRefusal> {
  await giveBackCodeAttempt(db, counted);
  return INVALID_CODE;
}

type Checked = ({ readonly ok: true; readonly pass: PassMaterial } & Counted) | SecondStepRefusal;

/** The throttle, then the code. On success the counters are left for the caller to clear once the pass is in. */
async function checkCode(
  db: Database,
  keys: SecretKeyring,
  who: Who,
  factor: FactorRow,
  input: CodeInput,
  purpose: PassPurpose,
): Promise<Checked> {
  const attempt = await takeCodeAttempt(db, who, input, factor.id);
  if (!attempt.allowed) {
    if ("exhausted" in attempt) {
      if (who.sessionId !== undefined) await endSessionById(db, who.sessionId);
      return TOO_MANY;
    }
    return throttled(attempt.retryAfterSeconds);
  }
  let verified: Verified;
  try {
    if (who.sessionId === undefined) throw new Error("A code is checked in a session.");
    verified = await verifyCode(db, keys, who.userId, factor, input, {
      sessionId: who.sessionId,
      purpose,
    });
  } catch (error) {
    // Never judged (the clock read failed, say): not a guess to tell an
    // hour later (S-054d review). Best effort, as every drop.
    await dropCodeCheck(db, attempt);
    throw error;
  }
  if (verified.ok) {
    return {
      ok: true,
      pass: verified.pass,
      keys: attempt.keys,
      stamps: attempt.stamps,
      sessionFailures: attempt.sessionFailures,
      wrongKey: attempt.wrongKey,
      signInSessionKey: attempt.signInSessionKey,
      countIfWrong: attempt.countIfWrong,
      checkId: attempt.checkId,
    };
  }
  if (verified.why === "unavailable") {
    await giveBackCodeAttempt(db, attempt);
    return UNAVAILABLE;
  }
  return wrongCode(db, who, attempt, factor.id);
}

// ---------------------------------------------------------------------------
// Completing sign-in

/** What `completeSecondStep` takes: one code, the client address, and the organization if one must be chosen. */
export interface SecondStepInput {
  /** The 6 digits from the authenticator app (spaces allowed). */
  readonly code?: string;
  /** Or one recovery code. */
  readonly recoveryCode?: string;
  /** The client address from the HTTP layer (D-058), for its counter. */
  readonly source: string;
  /** The organization to work in, if the person must choose (`choose_organization`). */
  readonly organizationId?: OrganizationId;
}

/**
 * Completes a sign-in: checks a TOTP code or a recovery code for the person
 * whose session `token` is waiting for its second step, and makes the
 * session full, with a **new token**. A recovery code is used up.
 * Refusals: `invalid_code`, `throttled`, `too_many_attempts` (the session
 * ended), `enrolment_required` (set it up first), `second_step_unavailable`
 * (the secret can't be opened or its chain is used up: use a recovery code),
 * `invalid_request`, and promotion's own (`choose_organization` and the
 * rest: nothing is used up then, so send the same code again with the
 * organization).
 */
export async function completeSecondStep(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: SecondStepInput,
  options: SessionCallOptions = {},
): Promise<
  IssuedSession<FullSession> | NoSession | PromotionRefusal | SecondStepRefusal | SessionFailure
> {
  assertSecretKeyring(keys);
  const call = safeOptions(options);
  if (!hasOnly(input, ["code", "recoveryCode", "source", "organizationId"])) return INVALID_REQUEST;
  const code = codeInput(input);
  const source = sourceOf(input);
  const organizationId = own(input, "organizationId");
  if (
    code === undefined ||
    source === undefined ||
    (organizationId !== undefined && !isOrganizationId(organizationId))
  ) {
    return INVALID_REQUEST;
  }
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    const who: Who = { userId, sessionId, source, signIn: true };
    const factor = await liveFactor(db, userId);
    if (factor?.state !== "active") return ENROLMENT_REQUIRED;
    const checked = await checkCode(db, keys, who, factor, code, "sign_in");
    if (!checked.ok) return checked;
    const proof = passedSecondStep(sessionId, userId, checked.pass);
    const done = await settled(db, checked, () =>
      promoteSession(
        db,
        token,
        proof,
        organizationId === undefined ? {} : { organizationId },
        call,
      ),
    );
    if (!done.ok && done.code === "invalid_code") return await lostRace(db, checked);
    if (
      done.ok ||
      done.code === "choose_organization" ||
      done.code === "organization_required" ||
      done.code === "not_permitted"
    ) {
      await clearCodeAttempts(db, checked);
    } else {
      // A right code whose sign-in stopped for another reason (the session
      // ended meanwhile, say) says nothing about a guesser (S-054b).
      await giveBackCodeAttempt(db, checked);
    }
    // Only a whole sign-in makes the address known (S-044) and is stamped
    // as the last sign-in (S-053).
    if (done.ok) await markSignedIn(db, userId, source);
    return done;
  } catch (error) {
    return failureFor(error, call);
  }
}

/**
 * Completes a sign-in **without a second step** on a desktop install
 * (T-105a, D-216; John: "If installed as a desktop app don't require two
 * factor authentication"): for the person whose session `token` is waiting
 * for its second step, when the database carries the owner's desktop mark
 * and the person has no two-step set-up in use. The session becomes full
 * with a new token, as after a code. Refused as `code_required` on a server
 * install, or when the person turned a second step on for themselves (then
 * their code is asked for); the database refuses the pass in both cases
 * too. Promotion's own refusals (`choose_organization` and the rest) as
 * `completeSecondStep`.
 */
export async function completeDesktopSignIn(
  db: Database,
  token: unknown,
  input: { readonly source: string; readonly organizationId?: OrganizationId },
  options: SessionCallOptions = {},
): Promise<
  IssuedSession<FullSession> | NoSession | PromotionRefusal | SecondStepRefusal | SessionFailure
> {
  const call = safeOptions(options);
  if (!hasOnly(input, ["source", "organizationId"])) return INVALID_REQUEST;
  const source = sourceOf(input);
  const organizationId = own(input, "organizationId");
  if (source === undefined || (organizationId !== undefined && !isOrganizationId(organizationId))) {
    return INVALID_REQUEST;
  }
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    const factor = await liveFactor(db, userId);
    if (factor?.state === "active" || !(await desktopInstall(db))) return CODE_REQUIRED;
    const proof = passedSecondStep(sessionId, userId, DESKTOP_PASS);
    const done = await promoteSession(
      db,
      token,
      proof,
      organizationId === undefined ? {} : { organizationId },
      call,
    );
    // The database refused the pass (the mark went, or a set-up came into use).
    if (!done.ok && done.code === "invalid_code") return CODE_REQUIRED;
    if (done.ok) await markSignedIn(db, userId, source);
    return done;
  } catch (error) {
    return failureFor(error, call);
  }
}

/**
 * Completes a sign-in **with the password alone** (S-309, D-342; John,
 * 2026-12-07: "just the password should be an option in sign in rules"):
 * for the person whose session `token` is waiting for its second step,
 * while the System settings' sign-in rule allows the password alone and
 * the person has no two-step set-up in use. The session becomes full with a
 * new token, as after a code. Refused as `code_required` when the rule
 * doesn't allow it, or the person set up a second step (then their code is
 * asked for); the database checks the stored rule and the set-up again in
 * the transaction that makes the session full (0363). Never for a sign-in a
 * provider began (S-1522): no password was typed, and the provider's word
 * alone lets nobody in (D-417, D-1206; 1206 holds it too). Promotion's own
 * refusals (`choose_organization` and the rest) as `completeSecondStep`.
 */
export async function completePasswordOnlySignIn(
  db: Database,
  token: unknown,
  input: { readonly source: string; readonly organizationId?: OrganizationId },
  options: SessionCallOptions = {},
): Promise<
  IssuedSession<FullSession> | NoSession | PromotionRefusal | SecondStepRefusal | SessionFailure
> {
  const call = safeOptions(options);
  if (!hasOnly(input, ["source", "organizationId"])) return INVALID_REQUEST;
  const source = sourceOf(input);
  const organizationId = own(input, "organizationId");
  if (source === undefined || (organizationId !== undefined && !isOrganizationId(organizationId))) {
    return INVALID_REQUEST;
  }
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    if (await beganWithProvider(db, sessionId)) return CODE_REQUIRED;
    const factor = await liveFactor(db, userId);
    if (!(await passwordOnlyRuleFor(db, factor))) return CODE_REQUIRED;
    const proof = passedSecondStep(sessionId, userId, PASSWORD_PASS);
    const done = await promoteSession(
      db,
      token,
      proof,
      organizationId === undefined ? {} : { organizationId },
      call,
    );
    // The database refused the pass (the rule changed, or a set-up came into use).
    if (!done.ok && done.code === "invalid_code") return CODE_REQUIRED;
    if (done.ok) await markSignedIn(db, userId, source);
    return done;
  } catch (error) {
    return failureFor(error, call);
  }
}

// ---------------------------------------------------------------------------
// Setting up at first sign-in

/** What `startEnrolment` gives, once: the new secret for the authenticator app. */
export interface EnrolmentStart {
  readonly ok: true;
  /** The secret as base32 text, for typing into the app. Shown once; never stored or logged. */
  readonly secret: string;
  /** The `otpauth://` link, for the QR code (T-045 renders it). Holds the secret. */
  readonly otpauthUri: string;
}

/** Options for `startEnrolment`. */
export interface EnrolmentOptions extends SessionCallOptions {
  /** Shown in the app as the issuer (no `:`): "Oculus" by default. */
  readonly issuer?: string;
  /** After a system admin's reset: the token from the link sent to the person, on every start until a factor is confirmed. */
  readonly enrolmentToken?: string;
  /**
   * Whether email can be sent (T-104a, D-215): under the rule "email only",
   * an authenticator may still be set up while mail isn't working, so the
   * rule never leaves no method. Left out, mail is taken as not working.
   */
  readonly mailAvailable?: boolean;
}

/**
 * Starts setting up two-step sign-in for the person whose session `token`
 * is waiting for its second step and who has no factor in use: a new
 * 160-bit secret and its hash chain, sealed and stored as pending, returned
 * once as base32 text and an `otpauth://` link. Starting again replaces an
 * unconfirmed one (at most `MAX_ENROLMENT_STARTS` per waiting session).
 * Refuses with `already_enrolled` if a factor is in use, and with
 * `enrolment_token_required` after a system admin's reset unless the token
 * sent to the person is given: **on every start**, until a factor is
 * confirmed or the token expires (the newest token only). Every refusal is
 * decided by one read before the chain is computed.
 */
export async function startEnrolment(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  options: EnrolmentOptions = {},
): Promise<EnrolmentStart | NoSession | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["issuer", "enrolmentToken", "mailAvailable"]);
  const issuer = own(options, "issuer") ?? DEFAULT_TOTP_ISSUER;
  const mailAvailable = own(options, "mailAvailable") === true;
  if (typeof issuer !== "string") throw new TypeError("issuer is text.");
  const enrolmentToken = own(options, "enrolmentToken");
  if (enrolmentToken !== undefined && typeof enrolmentToken !== "string") {
    throw new TypeError("enrolmentToken is text.");
  }
  const presented =
    typeof enrolmentToken === "string" && enrolmentToken.length <= 100 ? enrolmentToken : null;
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    if (!(await methodAllowed(db, "authenticator", mailAvailable))) return METHOD_NOT_ALLOWED;
    // Everything that can refuse comes before the chain's 20,000 hashes
    // (second review, lower item 2), and again under the lock below.
    const refusal = await enrolmentRefusal(db, userId, sessionId, presented);
    if (refusal !== undefined) return refusal;
    const secret = newTotpSecret();
    try {
      const factorId = randomUUID();
      const box = sealSecret(keys, secret, secretContext(factorId, userId));
      const anchor = chainLink(secret, factorId, TOTP_CHAIN_LENGTH);
      const made = await inTransaction(db, async (tx) => {
        // One set-up at a time per person.
        const users = await tx.rows<{ email: string }>(sql`
          SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
        const email = users[0]?.email;
        if (email === undefined) return NO_SESSION;
        const again = await enrolmentRefusal(tx, userId, sessionId, presented);
        if (again !== undefined) return again;
        const required = await tokenRequired(tx, userId);
        if (required && presented !== null) {
          // The trigger checks it against its hash, that it is the newest,
          // unexpired, with nothing confirmed since; the factor's insert
          // trigger then sees it presented in this transaction.
          await tx.execute(sql`
            UPDATE public.second_step_enrolment_tokens
            SET presented_proof = ${enrolmentProof(presented)}
            WHERE user_id = ${userId}::uuid
              AND token_hash = sha256(${enrolmentProof(presented)})`);
        }
        await tx.execute(sql`
          UPDATE public.second_factors SET state = 'revoked'
          WHERE user_id = ${userId}::uuid AND state = 'pending'`);
        await tx.execute(sql`
          INSERT INTO public.second_factors
            (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
             chain_length, last_step, enrol_session_id, created_at)
          VALUES (${factorId}::uuid, ${userId}::uuid, 'totp', 'pending', ${box}, ${anchor}, 0,
                  ${TOTP_CHAIN_LENGTH}, -1, ${sessionId}::uuid, clock_timestamp())`);
        return { email };
      });
      if (!("email" in made)) return made;
      return {
        ok: true,
        secret: encodeBase32(secret),
        otpauthUri: otpauthUri(secret, { issuer, account: made.email }),
      };
    } finally {
      secret.fill(0);
    }
  } catch (error) {
    if (constraintOf(error) === "second_factors_new_token") return ENROLMENT_TOKEN_REQUIRED;
    // The session ended or the account changed between the read and the insert.
    if (secondStepGuardRefused(error)) return NO_SESSION;
    return failureFor(error, call);
  }
}

/**
 * Whether the System settings' second-step rule lets a person set up
 * `method` now (T-104a, D-215; core's `allowedSecondStepMethods`). Stored
 * settings core no longer accepts allow both: a broken settings row must not
 * lock everyone out of setting up.
 */
async function methodAllowed(
  q: Queryable,
  method: "authenticator" | "email",
  mailAvailable: boolean,
): Promise<boolean> {
  const stored = await readSystemSettings(q);
  const rule = stored.ok ? secondStepMethodsOf(stored.value.settings) : "either";
  return allowedSecondStepMethods(rule, mailAvailable).includes(method);
}

// ---------------------------------------------------------------------------
// Emailed codes (T-104a, D-215, 0264)

/** The message an emailed code goes out in: the address, the code and how long it lasts. */
export interface EmailCodeMessage {
  /** The account's own address (the email factor's, which the database checked at set-up). */
  readonly email: string;
  /**
   * The 6 digits. **Secret to the person** (D-068's rule): only in the
   * message to their address, never in a log, a response or a screen.
   */
  readonly code: string;
  /** When it stops working (core's ISO form): 10 minutes after it was made. */
  readonly expiresAt: string;
  /** What it is for: signing in, re-entering the password, new recovery codes, or a reset. */
  readonly purpose: CodePurpose;
}

/** Sends an emailed code (T-104b makes it email). Rejects if it couldn't be sent. */
export type EmailCodeDelivery = (message: EmailCodeMessage) => Promise<void>;

/** What a send gives: where the code went (masked) and when it stops working. */
export interface EmailCodeSent {
  readonly ok: true;
  /** The address as the code screen shows it ("j•••@example.org"). */
  readonly sentTo: string;
  /** When the code stops working (core's ISO form). */
  readonly expiresAt: string;
}

/**
 * Seconds before another code may be sent for this session (and person), by
 * the limits 0264 holds: 30 seconds between two for one session and purpose, 5 a session
 * and 10 a person in an hour. 0 when one may go now.
 */
async function emailCodeWait(q: Queryable, userId: UserId, use: CodeUse): Promise<number> {
  const rows = await q.rows<{ wait: number }>(sql`
    WITH mine AS (
      SELECT created_at, purpose FROM public.second_step_email_codes
      WHERE session_id = ${use.sessionId}::uuid
        AND created_at > clock_timestamp() - interval '1 hour'
    ), theirs AS (
      SELECT created_at FROM public.second_step_email_codes
      WHERE user_id = ${userId}::uuid AND created_at > clock_timestamp() - interval '1 hour'
    )
    SELECT ceil(greatest(0,
      extract(epoch FROM (SELECT max(created_at) FROM mine WHERE purpose = ${use.purpose})
        + make_interval(secs => ${EMAIL_CODE_RESEND_SECONDS}) - clock_timestamp()),
      CASE WHEN (SELECT count(*) FROM mine) >= ${MAX_EMAIL_CODES_PER_SESSION_HOUR}
           THEN extract(epoch FROM (SELECT created_at FROM mine ORDER BY created_at DESC
                                    OFFSET ${MAX_EMAIL_CODES_PER_SESSION_HOUR - 1} LIMIT 1)
                + interval '1 hour' - clock_timestamp()) ELSE 0 END,
      CASE WHEN (SELECT count(*) FROM theirs) >= ${MAX_EMAIL_CODES_PER_PERSON_HOUR}
           THEN extract(epoch FROM (SELECT created_at FROM theirs ORDER BY created_at DESC
                                    OFFSET ${MAX_EMAIL_CODES_PER_PERSON_HOUR - 1} LIMIT 1)
                + interval '1 hour' - clock_timestamp()) ELSE 0 END
    ))::int AS wait`);
  return rows[0]?.wait ?? 0;
}

/**
 * Stores a new emailed code for `factorId`, for one session and purpose (the
 * database stamps it, checks the factor, the session and the limits, and
 * supersedes the session's older code for that purpose). The code is
 * returned once, to be sent; only its salted hash is kept.
 */
async function storeEmailCode(
  tx: Queryable,
  userId: UserId,
  factorId: string,
  use: CodeUse,
): Promise<{ readonly code: string; readonly expiresAt: string }> {
  const code = newEmailCode();
  const salt = randomBytes(16);
  const rows = await tx.rows<{ expires_at: string }>(sql`
    INSERT INTO public.second_step_email_codes
      (id, user_id, factor_id, session_id, purpose, salt, code_hash, created_at, expires_at)
    VALUES (${randomUUID()}::uuid, ${userId}::uuid, ${factorId}::uuid, ${use.sessionId}::uuid,
            ${use.purpose}, ${salt}, ${emailCodeHash(salt, code)},
            clock_timestamp(), clock_timestamp() + interval '10 minutes')
    RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      AS expires_at`);
  return { code, expiresAt: rows[0]?.expires_at ?? "" };
}

/** A refusal by 0264's sending limits, as a wait. */
function sendLimited(error: unknown): boolean {
  const constraint = constraintOf(error);
  return (
    constraint === "second_step_email_codes_too_soon" ||
    constraint === "second_step_email_codes_limit"
  );
}

/** Sends a stored code after the commit, outside any transaction; whatever `deliver` throws is dropped unread. */
async function sendEmailCode(
  deliver: EmailCodeDelivery,
  email: string,
  stored: { readonly code: string; readonly expiresAt: string },
  purpose: CodePurpose,
): Promise<EmailCodeSent | SecondStepRefusal> {
  try {
    await deliver(
      Object.freeze({ email, code: stored.code, expiresAt: stored.expiresAt, purpose }),
    );
  } catch {
    return DELIVERY_FAILED;
  }
  return Object.freeze({ ok: true, sentTo: maskEmailAddress(email), expiresAt: stored.expiresAt });
}

/**
 * Starts setting up two-step sign-in by emailed code (T-104a, D-215) for the
 * person whose session `token` is waiting for its second step and who has
 * no factor in use: a pending factor of kind `email` for the account's own
 * address, and a first code sent there with `deliver`. `confirmEnrolment`
 * with that code finishes it (10 recovery codes, a full session), exactly as
 * for an authenticator. Refused as `method_not_allowed` when the System
 * settings' rule doesn't allow emailed codes, and as `startEnrolment` is
 * (`already_enrolled`, `too_many_attempts`, `enrolment_token_required` after
 * a reset); `throttled` within the sending limits; `delivery_failed` if the
 * message couldn't go (start again to send another).
 */
export async function startEmailEnrolment(
  db: Database,
  token: unknown,
  deliver: EmailCodeDelivery,
  options: Omit<EnrolmentOptions, "issuer" | "mailAvailable"> = {},
): Promise<EmailCodeSent | NoSession | SecondStepRefusal | SessionFailure> {
  if (typeof deliver !== "function") throw new TypeError("deliver is a function.");
  const call = safeOptions(options, ["enrolmentToken"]);
  const enrolmentToken = own(options, "enrolmentToken");
  if (enrolmentToken !== undefined && typeof enrolmentToken !== "string") {
    throw new TypeError("enrolmentToken is text.");
  }
  const presented =
    typeof enrolmentToken === "string" && enrolmentToken.length <= 100 ? enrolmentToken : null;
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    if (!(await methodAllowed(db, "email", true))) return METHOD_NOT_ALLOWED;
    const refusal = await enrolmentRefusal(db, userId, sessionId, presented);
    if (refusal !== undefined) return refusal;
    const wait = await emailCodeWait(db, userId, { sessionId, purpose: "sign_in" });
    if (wait > 0) return { ...throttled(wait), message: SENDS_WAIT_MESSAGE };
    const made = await inTransaction(db, async (tx) => {
      // One set-up at a time per person (as startEnrolment).
      const users = await tx.rows<{ email: string }>(sql`
        SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
      const email = users[0]?.email;
      if (email === undefined) return NO_SESSION;
      const again = await enrolmentRefusal(tx, userId, sessionId, presented);
      if (again !== undefined) return again;
      if (presented !== null && (await tokenRequired(tx, userId))) {
        await tx.execute(sql`
          UPDATE public.second_step_enrolment_tokens
          SET presented_proof = ${enrolmentProof(presented)}
          WHERE user_id = ${userId}::uuid
            AND token_hash = sha256(${enrolmentProof(presented)})`);
      }
      await tx.execute(sql`
        UPDATE public.second_factors SET state = 'revoked'
        WHERE user_id = ${userId}::uuid AND state = 'pending'`);
      const factorId = randomUUID();
      await tx.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
           chain_length, last_step, enrol_session_id, created_at, email)
        VALUES (${factorId}::uuid, ${userId}::uuid, 'email', 'pending', NULL, NULL, 0,
                1, -1, ${sessionId}::uuid, clock_timestamp(), ${email})`);
      const stored = await storeEmailCode(tx, userId, factorId, {
        sessionId,
        purpose: "sign_in",
      });
      return { email, stored };
    });
    if (!("stored" in made)) return made;
    return await sendEmailCode(deliver, made.email, made.stored, "sign_in");
  } catch (error) {
    if (constraintOf(error) === "second_factors_new_token") return ENROLMENT_TOKEN_REQUIRED;
    if (sendLimited(error)) return { ...throttled(30), message: SENDS_WAIT_MESSAGE };
    if (secondStepGuardRefused(error) || constraintOf(error)?.startsWith("second_")) {
      return NO_SESSION;
    }
    return failureFor(error, call);
  }
}

/**
 * Sends a new emailed code (T-104a, D-215) to the person whose session
 * `token` is, for `purpose`: `sign_in` from a session waiting for its second
 * step (their email factor in use, or the one this session is setting up),
 * otherwise from their full session (`reauth`, `recovery_codes`, or
 * `admin_reset` for a system admin's own code). It replaces the session's
 * earlier code for that purpose. Refused as `not_by_email` for someone with
 * an authenticator (nothing is sent), `enrolment_required` before any
 * set-up, `throttled` within the limits (30 seconds between two, 5 a session
 * and 10 a person in an hour), and `delivery_failed` if it couldn't go.
 */
export async function sendSecondStepCode(
  db: Database,
  token: unknown,
  purpose: unknown,
  deliver: EmailCodeDelivery,
  options: SessionCallOptions = {},
): Promise<EmailCodeSent | NoSession | SecondStepRefusal | SessionFailure> {
  if (typeof deliver !== "function") throw new TypeError("deliver is a function.");
  const call = safeOptions(options);
  if (
    purpose !== "sign_in" &&
    purpose !== "reauth" &&
    purpose !== "recovery_codes" &&
    purpose !== "admin_reset" &&
    purpose !== "move"
  ) {
    return INVALID_REQUEST;
  }
  try {
    let userId: UserId;
    let sessionId: SessionId;
    if (purpose === "sign_in") {
      const pending = await readPendingSession(db, token, call);
      if (!pending.ok) return pending;
      ({ userId, sessionId } = pending.session);
    } else {
      const current = await resolveSession(db, token, call);
      if (!current.ok) return current;
      ({ userId, sessionId } = current.session);
      // A reset's code only for a system manager (the database holds it too).
      if (purpose === "admin_reset" && !current.session.systemAdmin) return INVALID_REQUEST;
    }
    const factor = await liveFactor(db, userId);
    if (factor === undefined) return ENROLMENT_REQUIRED;
    if (factor.kind !== "email" || factor.email === null) return NOT_BY_EMAIL;
    // T-104d: a move's code only while this session has a move started.
    if (purpose === "move" && (await pendingMove(db, userId, sessionId)) === undefined) {
      return MOVE_NOT_STARTED;
    }
    if (
      factor.state === "pending" &&
      (purpose !== "sign_in" || factor.enrol_session_id !== sessionId)
    ) {
      return ENROLMENT_REQUIRED;
    }
    const wait = await emailCodeWait(db, userId, { sessionId, purpose });
    if (wait > 0) return { ...throttled(wait), message: SENDS_WAIT_MESSAGE };
    const email = factor.email;
    const stored = await inTransaction(db, (tx) =>
      storeEmailCode(tx, userId, factor.id, { sessionId, purpose }),
    );
    return await sendEmailCode(deliver, email, stored, purpose);
  } catch (error) {
    if (sendLimited(error)) return { ...throttled(30), message: SENDS_WAIT_MESSAGE };
    // The session ended, or the factor was reset, between the read and the insert.
    if (
      constraintOf(error) === "second_step_email_codes_session" ||
      constraintOf(error) === "second_step_email_codes_factor" ||
      constraintOf(error) === "second_step_email_codes_new"
    ) {
      return NO_SESSION;
    }
    return failureFor(error, call);
  }
}

/** Whether the person must present an enrolment token (reset, nothing confirmed since). */
async function tokenRequired(q: Queryable, userId: UserId): Promise<boolean> {
  const rows = await q.rows<{ required: boolean }>(sql`
    SELECT public.second_step_token_required(${userId}::uuid) AS required`);
  return rows[0]?.required === true;
}

/**
 * Why a set-up can't start, or `undefined`: a factor in use, too many starts
 * in this waiting session, or (after a reset) no valid enrolment token:
 * the person's newest, unexpired, nothing confirmed since. Presenting it is
 * what the database checks; this read only spares the work.
 */
async function enrolmentRefusal(
  q: Queryable,
  userId: UserId,
  sessionId: SessionId,
  presented: string | null,
): Promise<SecondStepRefusal | undefined> {
  const rows = await q.rows<{
    state: string | null;
    starts: number;
    required: boolean;
    valid: boolean;
  }>(sql`
    SELECT (SELECT state FROM public.second_factors
            WHERE user_id = ${userId}::uuid AND state <> 'revoked'
            ORDER BY state = 'active' DESC LIMIT 1) AS state,
           (SELECT count(*)::int FROM public.second_factors
            WHERE enrol_session_id = ${sessionId}::uuid) AS starts,
           public.second_step_token_required(${userId}::uuid) AS required,
           EXISTS (
             SELECT 1 FROM public.second_step_enrolment_tokens t
             WHERE t.user_id = ${userId}::uuid
               AND t.token_hash = sha256(${enrolmentProof(presented ?? "")})
               AND t.expires_at > clock_timestamp()
               AND NOT EXISTS (SELECT 1 FROM public.second_step_enrolment_tokens n
                               WHERE n.user_id = t.user_id AND n.order_no > t.order_no)
               AND NOT EXISTS (SELECT 1 FROM public.second_factors c
                               WHERE c.user_id = t.user_id AND c.confirmed_order > t.order_no))
             AS valid`);
  const row = rows[0];
  if (row?.state === "active") return ALREADY_ENROLLED;
  if ((row?.starts ?? 0) >= MAX_ENROLMENT_STARTS) return TOO_MANY_STARTS;
  if (row?.required === true && (presented === null || !row.valid)) {
    return ENROLMENT_TOKEN_REQUIRED;
  }
  return undefined;
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { constraint } = error as { constraint?: unknown };
  return typeof constraint === "string" ? constraint : undefined;
}

/** A finished set-up: the full session and the recovery codes, shown once. */
export interface EnrolmentDone extends IssuedSession<FullSession> {
  /** 10 single-use recovery codes, formatted. Shown once; only their hashes are stored. */
  readonly recoveryCodes: readonly string[];
}

/**
 * Finishes setting up: checks a code from the app against the secret
 * `startEnrolment` gave this same waiting session, then in one transaction
 * makes the factor active, stores 10 new recovery codes (hashed) and makes
 * the session full with a new token. The codes are returned once.
 * `choose_organization` and the like leave everything as it was: send the
 * same code again with the organization.
 */
export async function confirmEnrolment(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: {
    readonly code: string;
    readonly source: string;
    readonly organizationId?: OrganizationId;
  },
  options: SessionCallOptions = {},
): Promise<EnrolmentDone | NoSession | PromotionRefusal | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options);
  if (!hasOnly(input, ["code", "source", "organizationId"])) return INVALID_REQUEST;
  const code = codeInput(input);
  const source = sourceOf(input);
  const organizationId = own(input, "organizationId");
  if (
    code?.kind !== "totp" ||
    source === undefined ||
    (organizationId !== undefined && !isOrganizationId(organizationId))
  ) {
    return INVALID_REQUEST;
  }
  try {
    const pending = await readPendingSession(db, token, call);
    if (!pending.ok) return pending;
    const { sessionId, userId } = pending.session;
    const who: Who = { userId, sessionId, source, signIn: true };
    const factor = await liveFactor(db, userId);
    if (factor?.state === "active") return ALREADY_ENROLLED;
    if (factor?.enrol_session_id !== sessionId) return ENROLMENT_REQUIRED;
    const checked = await checkCode(db, keys, who, factor, code, "sign_in");
    if (!checked.ok) return checked;
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => newRecoveryCode());
    const proof = passedSecondStep(sessionId, userId, checked.pass, (tx) =>
      storeRecoveryCodes(tx, userId, factor.id, recoveryCodes),
    );
    const done = await settled(db, checked, () =>
      promoteSession(
        db,
        token,
        proof,
        organizationId === undefined ? {} : { organizationId },
        call,
      ),
    );
    if (!done.ok && done.code === "invalid_code") return await lostRace(db, checked);
    if (!done.ok) {
      if (done.code === "choose_organization" || done.code === "organization_required") {
        await clearCodeAttempts(db, checked);
      } else {
        // As completeSecondStep: a right code that stopped here is given back (S-054b).
        await giveBackCodeAttempt(db, checked);
      }
      return done;
    }
    await clearCodeAttempts(db, checked);
    await markSignedIn(db, userId, source);
    return { ...done, recoveryCodes: Object.freeze(recoveryCodes) };
  } catch (error) {
    return failureFor(error, call);
  }
}

/** Stores a new set of recovery codes (hashed); the database supersedes the old set. */
async function storeRecoveryCodes(
  tx: Queryable,
  userId: UserId,
  factorId: string,
  codes: readonly string[],
): Promise<void> {
  const setId = randomUUID();
  for (const code of codes) {
    const canonical = normalizeRecoveryCode(code);
    if (canonical === undefined) throw new Error("A new recovery code didn't read back.");
    await tx.execute(sql`
      INSERT INTO public.second_step_recovery_codes
        (user_id, factor_id, set_id, code_hash, created_at, created_xact)
      VALUES (${userId}::uuid, ${factorId}::uuid, ${setId}::uuid, ${hashRecoveryCode(canonical)},
              clock_timestamp(), pg_current_xact_id())`);
  }
}

// ---------------------------------------------------------------------------
// From a full session

/** Thrown inside a transaction to roll it back; never leaves this module. */
class RollBack extends Error {
  constructor(readonly answer: unknown) {
    super("rolled back");
  }
}

/**
 * Writes a pass for `who` in a transaction (after `first`, which takes the
 * row locks every path takes before a factor row) and runs `then` in it. A
 * refused pass (the code used meanwhile) is a lost race, not counted. The
 * counters are cleared on success, and the attempt given back when `then`
 * rolls back.
 */
async function withPass<T>(
  db: Database,
  who: Who,
  checked: ({ readonly pass: PassMaterial } & Counted) | { readonly pass: NoCodePass },
  pass: {
    readonly sessionId: SessionId;
    readonly purpose: "reauth" | "recovery_codes" | "admin_reset" | "move" | "system_manager";
    readonly targetUserId?: UserId;
  },
  then: (tx: Queryable, passId: string) => Promise<T>,
  first?: (tx: Queryable) => Promise<void>,
): Promise<T | SecondStepRefusal> {
  try {
    const result = await inTransaction(db, async (tx) => {
      await first?.(tx);
      const passId = await writeSecondStepPass(
        tx,
        {
          userId: who.userId,
          sessionId: pass.sessionId,
          purpose: pass.purpose,
          ...(pass.targetUserId === undefined ? {} : { targetUserId: pass.targetUserId }),
        },
        checked.pass,
      );
      return then(tx, passId);
    });
    if ("keys" in checked) await clearCodeAttempts(db, checked);
    return result;
  } catch (error) {
    if (secondStepGuardRefused(error)) {
      // No code was counted for a desktop pass: the database refused it
      // (not a desktop install, or a set-up came into use meanwhile).
      return "keys" in checked ? lostRace(db, checked) : CODE_REQUIRED;
    }
    // Rolled back for another reason (the person disabled meanwhile, a
    // request already closed, the database gone): the code was right, so it
    // isn't left counted against the person or their session (S-1521).
    if ("keys" in checked) await giveBackCodeAttempt(db, checked).catch(() => undefined);
    throw error;
  }
}

/**
 * Whether this database is a desktop install's (T-105a, D-216): the owner's
 * mark that `npm run desktop:database` makes. On it, someone with no
 * two-step set-up in use signs in, and re-enters the password, without a
 * code.
 */
export async function desktopInstall(db: Queryable): Promise<boolean> {
  const rows = await db.rows<{ marked: boolean }>(
    sql`SELECT public.desktop_install_marked() AS marked`,
  );
  return rows[0]?.marked === true;
}

/**
 * Whether the stored sign-in rule allows the password alone (S-309, D-342).
 * Stored settings core no longer accepts never do: a broken settings row
 * must not let the password alone in. The database reads the rule again
 * when the pass is written (0363).
 */
async function passwordOnlyRule(q: Queryable): Promise<boolean> {
  const stored = await readSystemSettings(q);
  return stored.ok && passwordOnlyAllowed(secondStepMethodsOf(stored.value.settings));
}

/**
 * Whether the person whose live factor is `factor` signs in with the
 * password alone (S-366): the rule allows it, and they have no set-up in use
 * or its method is no longer allowed. The database decides again (0403).
 */
async function passwordOnlyRuleFor(q: Queryable, factor: FactorRow | undefined): Promise<boolean> {
  const stored = await readSystemSettings(q);
  if (!stored.ok) return false;
  const setUp =
    factor?.state === "active" ? (factor.kind === "totp" ? "authenticator" : "email") : null;
  return passwordOnlyForSetUp(secondStepMethodsOf(stored.value.settings), setUp);
}

/**
 * The pass that stands for a left-out code here, or `undefined` when a code
 * is needed: on a desktop install the desktop's, for someone with no set-up
 * in use (T-105a); else, while the sign-in rule allows it, the password
 * alone's, for someone with no set-up in use or whose method the rule no
 * longer allows (S-309, S-366).
 */
async function noCodePass(
  db: Queryable,
  factor: FactorRow | undefined,
  desktopAllowed = true,
): Promise<NoCodePass | undefined> {
  // The desktop's mark only for someone with no set-up (0265); the password
  // alone also for someone whose method the rule no longer allows (S-366).
  if (factor?.state !== "active" && desktopAllowed && (await desktopInstall(db))) {
    return DESKTOP_PASS;
  }
  return (await passwordOnlyRuleFor(db, factor)) ? PASSWORD_PASS : undefined;
}

/**
 * Whether the caller says it serves a server install, not the desktop
 * launcher (`serverInstall: true`): then a desktop mark found here never
 * stands for a code (T-105b's routes: only the launcher skips it), and only
 * the password alone's rule can (S-309).
 */
function desktopAllowedBy(options: unknown): boolean {
  return own(options, "serverInstall") !== true;
}

/**
 * Whether a reset by the password alone is refused for `targetUserId`
 * (S-309, 0363): they have an authenticator (a move's, not yet confirmed,
 * isn't one in use) or are a system manager.
 */
async function passwordMayNotReset(q: Queryable, targetUserId: UserId): Promise<boolean> {
  const rows = await q.rows(sql`
    SELECT 1 FROM public.users v
    WHERE v.id = ${targetUserId}::uuid AND v.system_admin
    UNION ALL
    SELECT 1 FROM public.second_factors t
    WHERE t.user_id = ${targetUserId}::uuid AND t.kind = 'totp' AND t.state <> 'revoked'
      AND NOT (t.state = 'pending' AND t.replaces IS NOT NULL)`);
  return rows.length > 0;
}

/**
 * Whether `userId` signs in, and re-enters the password, with the password
 * alone just now (S-309, D-342): no two-step set-up in use, and a desktop
 * install (only when `desktopAllowed`: the launcher's server) or a sign-in
 * rule that allows it. For the admin's frame (`GET /api/me`), which then
 * asks only for the password; the database decides again at each pass.
 */
export async function passwordOnlyFor(
  db: Queryable,
  userId: UserId,
  desktopAllowed = false,
): Promise<boolean> {
  if (!isUserId(userId)) return false;
  return (await noCodePass(db, await liveFactor(db, userId), desktopAllowed)) !== undefined;
}

/**
 * Locks the session row before the pass locks the factor row: every path
 * takes user rows, then session rows, then factor rows (second review,
 * lower item 1: without it a re-entry held the factor row while a reset
 * held the session row, a deadlock). Not the user row: that would also
 * hold off a password change, which must win (T-037's R1).
 */
function lockSessionRow(sessionId: SessionId): (tx: Queryable) => Promise<void> {
  return async (tx) => {
    await tx.rows(sql`SELECT 1 FROM public.sessions WHERE id = ${sessionId}::uuid FOR UPDATE`);
  };
}

/** What `reauthenticate` takes: the password, the client address, and the second step. */
/** In `signed_in_with`: this computer itself, never a provider's ID (S-3760). */
export const THIS_COMPUTER = "00000000-0000-4000-8000-00000000c0de";

export interface ReauthenticationInput {
  /** The password; left out only with `provider`. */
  readonly password?: string;
  /**
   * Instead of the password (S-442, D-740): the person just signed in again
   * with the provider this session signed in with (`confirmWithProvider`).
   * Oculus's own code is always needed with it.
   */
  readonly provider?: true;
  /**
   * Instead of the password (S-3790, D-1511): a desktop install set up
   * without an account, where nobody knows one. Only for the session this
   * computer opened itself, on a database with the owner's desktop mark,
   * while its one person has no second step.
   */
  readonly thisComputer?: true;
  readonly source: string;
  readonly code?: string;
  readonly recoveryCode?: string;
}

/** How long a fresh sign-in at the provider waits for Oculus's own code (S-442). */
const PROVIDER_CONFIRMATION_SECONDS = 5 * 60;

/** The unused, recent sign-in at its own provider, still on, of `sessionId` (0834). */
function providerConfirmation(sessionId: SessionId) {
  return sql`FROM public.sign_in_provider_reentries c
    JOIN public.sessions cs ON cs.id = c.session_id AND cs.signed_in_with = c.provider_id
    JOIN public.sign_in_providers cp ON cp.id = c.provider_id AND cp.enabled
    WHERE c.session_id = ${sessionId}::uuid
      AND c.confirmed_at > clock_timestamp()
        - make_interval(secs => ${PROVIDER_CONFIRMATION_SECONDS})`;
}

/**
 * Records that the person entered their password **and** passed the second
 * step again in this session, for a sensitive change (D-052, ASVS 5.0
 * 7.5.1), and gives the session a **new token** (the old one stops). The
 * password is checked as at sign-in (`signIn`'s replies), counted on the
 * person's own re-entry counter and the address counter, never on the
 * account counter anyone can push from the sign-in form (S-018); only then
 * the code, with its own counters (the person's, the
 * session's: 5 wrong codes end it, the address's). The database records
 * the re-entry only with a pass for this session made in the same
 * transaction (0014). In place of the password, a session that began with a
 * provider may use the person's fresh sign-in there (`provider`, S-442),
 * once, within 5 minutes, always with a code from their authenticator app
 * or a recovery code. Afterwards `resolveSession` gives
 * `recentlyAuthenticated: true` for the window asked.
 */
export async function reauthenticate(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: ReauthenticationInput,
  options: SessionCallOptions & {
    /** A server install's caller: a desktop mark never stands for a code (S-309). */
    readonly serverInstall?: boolean;
  } = {},
): Promise<
  IssuedSession<FullSession> | NoSession | SignInFailure | SecondStepRefusal | SessionFailure
> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["serverInstall"]);
  const desktopAllowed = desktopAllowedBy(options);
  const hash = tokenHash(token);
  if (hash === undefined) return NO_SESSION;
  if (!hasOnly(input, ["password", "source", "code", "recoveryCode", "provider", "thisComputer"])) {
    return NO_SESSION;
  }
  const byProvider = own(input, "provider") === true;
  const byComputer = own(input, "thisComputer") === true;
  if ((byProvider || byComputer) && own(input, "password") !== undefined) return INVALID_REQUEST;
  const code = codeInput(input);
  const source = sourceOf(input);
  // No code at all: the desktop's password-only re-entry (T-105a), or the
  // password alone's while the sign-in rule allows it (S-309), checked below.
  const noCode = own(input, "code") === undefined && own(input, "recoveryCode") === undefined;
  if ((code === undefined && !noCode) || source === undefined) return INVALID_REQUEST;
  if (byProvider && noCode) return CODE_REQUIRED;
  if (byComputer && (byProvider || !noCode || !desktopAllowed)) return INVALID_REQUEST;
  const newToken = newSessionToken();
  try {
    // Neither, no code is a malformed request, as before T-105a.
    if (
      noCode &&
      !(desktopAllowed && (await desktopInstall(db))) &&
      !(await passwordOnlyRule(db))
    ) {
      return INVALID_REQUEST;
    }
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    const { userId, sessionId, organizationId } = current.session;
    const users = await db.rows<{ email: string }>(sql`
      SELECT email FROM public.users WHERE id = ${userId}::uuid`);
    const email = users[0]?.email;
    if (email === undefined) return NO_SESSION;
    const out: { verified?: VerifiedSignIn } = {};
    if (byComputer) {
      const [here] = await db.rows<{ ok: boolean }>(sql`
        SELECT public.desktop_install_marked()
               AND EXISTS (SELECT 1 FROM public.sessions s
                           WHERE s.id = ${sessionId}::uuid
                             AND s.signed_in_with = ${THIS_COMPUTER}::uuid)
               AND NOT EXISTS (SELECT 1 FROM public.users u
                               WHERE u.id <> ${userId}::uuid AND u.disabled_at IS NULL)
               AND NOT EXISTS (SELECT 1 FROM public.second_factors f
                               WHERE f.user_id = ${userId}::uuid AND f.state = 'active') AS ok`);
      if (here?.ok !== true) return INVALID_REQUEST;
    } else if (byProvider) {
      // Before the code, so a code isn't spent (or counted) without it.
      const confirmed = await db.rows(sql`SELECT 1 ${providerConfirmation(sessionId)}`);
      if (confirmed.length !== 1) return PROVIDER_NOT_CONFIRMED;
    } else {
      const checkedPassword = await signInChecked(
        db,
        { email, password: own(input, "password") as string, source, organizationId },
        out,
        // Its own counter (S-018): strangers typing the address at sign-in
        // can't keep a signed-in person from re-entering the password.
        { reauthOf: userId },
      );
      if (!checkedPassword.ok) return checkedPassword;
      if (checkedPassword.userId !== userId || out.verified === undefined) return NO_SESSION;
    }
    const verified = out.verified;
    const factor = await liveFactor(db, userId);
    let checked: Checked | { readonly ok: true; readonly pass: NoCodePass };
    const who: Who = { userId, sessionId, source };
    if (code === undefined) {
      const pass = await noCodePass(db, factor, desktopAllowed);
      if (pass === undefined) return CODE_REQUIRED;
      checked = { ok: true, pass };
    } else {
      if (factor?.state !== "active") return ENROLMENT_REQUIRED;
      // An emailed code could go to the mailbox the provider controls (D-417).
      if (byProvider && factor.kind !== "totp") return PROVIDER_NOT_CONFIRMED;
      checked = await checkCode(db, keys, who, factor, code, "reauth");
      if (!checked.ok) return checked;
    }
    try {
      return await withPass(
        db,
        who,
        checked,
        { sessionId, purpose: "reauth" },
        async (tx, passId) => {
          // S-442: the sign-in at the provider is used up here, once.
          if (byProvider) {
            const used = await tx.execute(sql`
              DELETE FROM public.sign_in_provider_reentries r
              WHERE r.session_id = ${sessionId}::uuid
                AND EXISTS (SELECT 1 ${providerConfirmation(sessionId)})`);
            if (used !== 1) throw new RollBack(PROVIDER_NOT_CONFIRMED);
          }
          // Stamped only if the password checked is still the account's and no
          // "end all" came in between (T-037's second review, R1).
          const rows = await tx.rows<FullRow>(sql`
            UPDATE public.sessions s
            SET password_at = clock_timestamp(), last_seen_at = clock_timestamp(),
                token_hash = ${hashSessionToken(newToken)}, rotated_at = clock_timestamp(),
                reauth_pass = ${passId}::uuid
            FROM public.users u
            WHERE s.token_hash = ${hash} AND s.id = ${sessionId}::uuid AND ${LIVE_FULL}
              AND ${
                verified === undefined
                  ? sql`true`
                  : sql`u.password_hash = ${verified.passwordHash}
              AND u.sessions_valid_after = ${verified.sessionsValidAfter}::timestamptz`
              }
            RETURNING ${fullColumns(RECENT_SECONDS)}`);
          const row = rows[0];
          if (row === undefined) throw new RollBack(undefined);
          return { ok: true, token: newToken, session: fullSession(row) } as const;
        },
        lockSessionRow(sessionId),
      );
    } catch (error) {
      if (!(error instanceof RollBack)) throw error;
      if (byProvider) return PROVIDER_NOT_CONFIRMED;
      // Either the session ended or the password changed under it.
      const alive = await db.rows(sql`
        SELECT 1 FROM public.sessions s JOIN public.users u ON u.id = s.user_id
        WHERE s.token_hash = ${hash} AND ${LIVE_FULL}`);
      return alive.length === 1 ? INVALID_CREDENTIALS : NO_SESSION;
    }
  } catch (error) {
    return failureFor(error, call);
  }
}

/**
 * A new set of 10 recovery codes for the signed-in person; the old set stops
 * working at once. Needs the password and a code entered again in the last
 * 10 minutes (`reauthenticate`; `reauthentication_required` otherwise) **and**
 * a code (or one of their current recovery codes) now, counted per session
 * (5 wrong codes sign it out) and per client address, so a stolen session
 * cookie alone can neither replace the codes nor move the person's counter.
 * Returned once; only hashes are stored.
 */
export async function regenerateRecoveryCodes(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: { readonly code?: string; readonly recoveryCode?: string; readonly source: string },
  options: SessionCallOptions = {},
): Promise<
  | { readonly ok: true; readonly recoveryCodes: readonly string[] }
  | NoSession
  | SecondStepRefusal
  | SessionFailure
> {
  assertSecretKeyring(keys);
  const call = safeOptions(options);
  if (!hasOnly(input, ["code", "recoveryCode", "source"])) return INVALID_REQUEST;
  const code = codeInput(input);
  const source = sourceOf(input);
  if (code === undefined || source === undefined) return INVALID_REQUEST;
  try {
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    if (!current.session.recentlyAuthenticated) return REAUTHENTICATION_REQUIRED;
    const { userId, sessionId } = current.session;
    const factor = await liveFactor(db, userId);
    if (factor?.state !== "active") return ENROLMENT_REQUIRED;
    const who: Who = { userId, sessionId, source };
    const checked = await checkCode(db, keys, who, factor, code, "recovery_codes");
    if (!checked.ok) return checked;
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => newRecoveryCode());
    return await withPass(
      db,
      who,
      checked,
      { sessionId, purpose: "recovery_codes" },
      async (tx) => {
        await storeRecoveryCodes(tx, userId, factor.id, recoveryCodes);
        return { ok: true, recoveryCodes: Object.freeze(recoveryCodes) } as const;
      },
      lockSessionRow(sessionId),
    );
  } catch (error) {
    return failureFor(error, call);
  }
}

// ---------------------------------------------------------------------------
// Moving from emailed codes to an authenticator (T-104d, D-220, 0268)

/**
 * Whether the person may, or must, move from emailed codes to an
 * authenticator app (T-104d, D-220): `required` when the System settings'
 * rule, with mail as it is (`mailAvailable`), no longer allows emailed codes
 * (core's `allowedSecondStepMethods`), `offered` when it allows both, `null`
 * for someone not on emailed codes or when the rule allows only email.
 */
export async function authenticatorMoveFor(
  db: Queryable,
  userId: UserId,
  mailAvailable: boolean,
): Promise<"required" | "offered" | null> {
  const rows = await db.rows<{ kind: string }>(sql`
    SELECT kind FROM public.second_factors
    WHERE user_id = ${userId}::uuid AND state = 'active'`);
  if (rows[0]?.kind !== "email") return null;
  const stored = await readSystemSettings(db);
  const rule = stored.ok ? secondStepMethodsOf(stored.value.settings) : "either";
  const allowed = allowedSecondStepMethods(rule, mailAvailable);
  if (!allowed.includes("authenticator")) return null;
  return allowed.includes("email") ? "offered" : "required";
}

/** A move's authenticator being set up in this session, if any. */
async function pendingMove(
  q: Queryable,
  userId: UserId,
  sessionId: SessionId,
): Promise<(FactorRow & { readonly replaces: string }) | undefined> {
  const rows = await q.rows<FactorRow & { replaces: string }>(sql`
    SELECT id::text AS id, kind, state, secret_box, email, replaces::text AS replaces,
           ratchet_generation::text AS generation,
           chain_length, last_step::text AS last_step, enrol_session_id::text AS enrol_session_id
    FROM public.second_factors
    WHERE user_id = ${userId}::uuid AND state = 'pending' AND kind = 'totp'
      AND replaces IS NOT NULL AND enrol_session_id = ${sessionId}::uuid`);
  return rows[0];
}

/**
 * Starts moving the signed-in person from emailed codes to an authenticator
 * app (T-104d, D-220): a new 160-bit secret and its hash chain, sealed and
 * stored as a pending authenticator **beside** their email factor, which
 * keeps working until the move is confirmed; returned once as base32 text
 * and an `otpauth://` link, as `startEnrolment` does. Needs the password
 * and the second step (their emailed code) in the last 10 minutes: signing
 * in, or `reauthenticate` (`reauthentication_required` otherwise), which the
 * database checks too (0268). Starting again replaces an unconfirmed move
 * (at most `MAX_ENROLMENT_STARTS` per session). Refused as `not_by_email`
 * for someone whose two-step sign-in is already an authenticator (there is
 * no move back: a reset), `enrolment_required` with no set-up at all, and
 * `method_not_allowed` when the rule allows only emailed codes.
 */
export async function startAuthenticatorMove(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  options: Omit<EnrolmentOptions, "enrolmentToken"> = {},
): Promise<EnrolmentStart | NoSession | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["issuer", "mailAvailable"]);
  const issuer = own(options, "issuer") ?? DEFAULT_TOTP_ISSUER;
  if (typeof issuer !== "string") throw new TypeError("issuer is text.");
  const mailAvailable = own(options, "mailAvailable") === true;
  try {
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    const { userId, sessionId } = current.session;
    const factor = await liveFactor(db, userId);
    if (factor?.state !== "active") return ENROLMENT_REQUIRED;
    if (factor.kind !== "email") return NOT_MOVED_FROM_AUTHENTICATOR;
    if (!(await methodAllowed(db, "authenticator", mailAvailable))) return METHOD_NOT_ALLOWED;
    if (!current.session.recentlyAuthenticated) return REAUTHENTICATION_REQUIRED;
    const starts = await db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.second_factors
      WHERE enrol_session_id = ${sessionId}::uuid`);
    if ((starts[0]?.n ?? 0) >= MAX_ENROLMENT_STARTS) return TOO_MANY_STARTS;
    const secret = newTotpSecret();
    try {
      const factorId = randomUUID();
      const box = sealSecret(keys, secret, secretContext(factorId, userId));
      const anchor = chainLink(secret, factorId, TOTP_CHAIN_LENGTH);
      const email = await inTransaction(db, async (tx) => {
        // One set-up at a time per person, users before factors (as every path).
        const users = await tx.rows<{ email: string }>(sql`
          SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
        const address = users[0]?.email;
        if (address === undefined) return undefined;
        await tx.execute(sql`
          UPDATE public.second_factors SET state = 'revoked'
          WHERE user_id = ${userId}::uuid AND state = 'pending'`);
        // The database checks the email factor is still in use, the session
        // is this person's own and full, and its password and second step
        // are from the last 10 minutes.
        await tx.execute(sql`
          INSERT INTO public.second_factors
            (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
             chain_length, last_step, enrol_session_id, created_at, replaces)
          VALUES (${factorId}::uuid, ${userId}::uuid, 'totp', 'pending', ${box}, ${anchor}, 0,
                  ${TOTP_CHAIN_LENGTH}, -1, ${sessionId}::uuid, clock_timestamp(),
                  ${factor.id}::uuid)`);
        return address;
      });
      if (email === undefined) return NO_SESSION;
      return {
        ok: true,
        secret: encodeBase32(secret),
        otpauthUri: otpauthUri(secret, { issuer, account: email }),
      };
    } finally {
      secret.fill(0);
    }
  } catch (error) {
    const constraint = constraintOf(error);
    if (constraint === "second_factors_move_session") return REAUTHENTICATION_REQUIRED;
    // The email factor was reset or replaced meanwhile.
    if (constraint === "second_factors_move") return MOVE_NOT_STARTED;
    return failureFor(error, call);
  }
}

/** A finished move: the new recovery codes, shown once. */
export interface AuthenticatorMoveDone {
  readonly ok: true;
  /** 10 single-use recovery codes, formatted; the old ones no longer work. Shown once. */
  readonly recoveryCodes: readonly string[];
  /** The person's other sessions that ended (signed in by email). */
  readonly ended: number;
  /** The account's address, for the notice that the two-step method changed (never a code). */
  readonly email: string;
}

/** The notice after a move (T-104d): the account's address and when; never a code. */
export interface TwoStepChangedMessage {
  readonly email: string;
  /** When it changed (core's ISO form). */
  readonly changedAt: string;
  /** What changed: a move to an app (the default), or a set-up from the account (S-318). */
  readonly change?: "move" | "set_up";
}

/** Sends that notice (the mailer's `deliverTwoStepChanged`). Not awaited by the routes; what it rejects with is dropped. */
export type TwoStepChangedDelivery = (message: TwoStepChangedMessage) => Promise<void>;

/** What `confirmAuthenticatorMove` takes: the new app's code, and the person's current emailed code or a recovery code. */
export interface AuthenticatorMoveInput {
  /** The 6 digits from the new authenticator app. */
  readonly code: string;
  /** The emailed code sent for this move (`sendSecondStepCode` with `move`). */
  readonly emailCode?: string;
  /** Or one of the person's recovery codes. */
  readonly recoveryCode?: string;
  /** The client address, for its counter. */
  readonly source: string;
}

/**
 * Finishes moving to an authenticator (T-104d, D-220): checks the person's
 * **current emailed code** (sent for this move) or one of their recovery
 * codes, and a code from the new app against the secret
 * `startAuthenticatorMove` gave this same session; then in **one
 * transaction** both passes are written, the authenticator comes into use,
 * the email factor is revoked (so emailed codes stop working), 10 new
 * recovery codes replace the old ones, and every other session of the
 * person ends; this one stays signed in. So a session cookie alone can't
 * replace someone's two-step sign-in (the review), as for new recovery
 * codes. The database takes neither the confirmation nor the revocation
 * without both codes' passes (0268). Each code is counted as every code (the
 * person's counter, this session's: 5 wrong codes sign it out, the client
 * address's). Refused as `move_not_started` when no move was started in
 * this session (or it was replaced, or the email factor was reset), and
 * with the codes' own refusals.
 */
export async function confirmAuthenticatorMove(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: AuthenticatorMoveInput,
  options: SessionCallOptions = {},
): Promise<AuthenticatorMoveDone | NoSession | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options);
  if (!hasOnly(input, ["code", "emailCode", "recoveryCode", "source"])) return INVALID_REQUEST;
  const code = codeInput({ code: own(input, "code") });
  const emailCode = own(input, "emailCode");
  const recoveryCode = own(input, "recoveryCode");
  const proof = codeInput(
    emailCode !== undefined && recoveryCode === undefined
      ? { code: emailCode }
      : recoveryCode !== undefined && emailCode === undefined
        ? { recoveryCode }
        : {},
  );
  const source = sourceOf(input);
  if (code?.kind !== "totp" || proof === undefined || source === undefined) {
    return INVALID_REQUEST;
  }
  try {
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    const { userId, sessionId } = current.session;
    const factor = await pendingMove(db, userId, sessionId);
    const emailFactor = await liveFactor(db, userId);
    if (
      factor === undefined ||
      emailFactor?.state !== "active" ||
      emailFactor.kind !== "email" ||
      factor.replaces !== emailFactor.id
    ) {
      return MOVE_NOT_STARTED;
    }
    const who: Who = { userId, sessionId, source };
    // The person's emailed (or recovery) code first, then the new app's.
    const first = await checkCode(db, keys, who, emailFactor, proof, "move");
    if (!first.ok) return first;
    // It was right: taken off the counters before the app's code goes on
    // them (S-1520), or the two would count as two tries and someone with
    // four wrong codes behind them could never finish.
    await giveBackCodeAttempt(db, first);
    const second = await checkCode(db, keys, who, factor, code, "move");
    if (!second.ok) return second;
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => newRecoveryCode());
    let ended = 0;
    try {
      await inTransaction(db, async (tx) => {
        // The user row, then the person's sessions (the move ends the
        // others), then the factor rows: the order a reset takes.
        await tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
        const others = await tx.rows<{ id: string }>(sql`
          SELECT id::text AS id FROM public.sessions
          WHERE user_id = ${userId}::uuid ORDER BY id FOR UPDATE`);
        ended = others.filter((row) => row.id !== sessionId).length;
        await writeSecondStepPass(tx, { userId, sessionId, purpose: "move" }, first.pass);
        await writeSecondStepPass(tx, { userId, sessionId, purpose: "move" }, second.pass);
        await storeRecoveryCodes(tx, userId, factor.id, recoveryCodes);
      });
    } catch (error) {
      if (!secondStepGuardRefused(error)) {
        await giveBackCodeAttempt(db, second).catch(() => undefined);
        throw error;
      }
      // A code used meanwhile (a race lost), or the move or the email
      // factor gone (replaced, reset): neither is a wrong guess.
      await giveBackCodeAttempt(db, second);
      const constraint = constraintOf(error);
      return constraint === "second_factors_move" || constraint === "second_step_passes_factor"
        ? MOVE_NOT_STARTED
        : INVALID_CODE;
    }
    await clearCodeAttempts(db, second);
    return {
      ok: true,
      recoveryCodes: Object.freeze(recoveryCodes),
      ended,
      email: emailFactor.email ?? "",
    };
  } catch (error) {
    return failureFor(error, call);
  }
}

// ---------------------------------------------------------------------------
// Setting up from a signed-in account (S-318, D-380, 0422)

/** What `startAccountEnrolment` and `startAccountEmailEnrolment` take. */
export interface AccountEnrolmentOptions extends SessionCallOptions {
  /** Shown in the app as the issuer (no `:`): "Oculus" by default. Authenticator only. */
  readonly issuer?: string;
  /** After a system manager's reset: the token from the link sent to the person. */
  readonly enrolmentToken?: string;
  /** Whether email can be sent; left out, mail is taken as not working. */
  readonly mailAvailable?: boolean;
}

/**
 * The methods the signed-in person may set up from their account now
 * (S-318): none while they have a set-up in use, else the code methods the
 * rule allows with mail as it is (core's `allowedSecondStepMethods`). After
 * a system manager's reset they are offered too, with the set-up code from
 * the link sent to the person (S-390: `accountEnrolmentLinkRequired`).
 */
export async function accountEnrolmentMethods(
  db: Queryable,
  userId: UserId,
  mailAvailable: boolean,
): Promise<readonly ("authenticator" | "email")[]> {
  const rows = await db.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.second_factors
    WHERE user_id = ${userId}::uuid AND state = 'active'`);
  if ((rows[0]?.n ?? 0) > 0) return Object.freeze([]);
  const stored = await readSystemSettings(db);
  const rule = stored.ok ? secondStepMethodsOf(stored.value.settings) : "either";
  return allowedSecondStepMethods(rule, mailAvailable);
}

/**
 * Whether a set-up from the signed-in person's account needs the set-up
 * code from a system manager's reset (S-390, D-380): their newest reset
 * link is outstanding. The
 * code itself is checked when the set-up starts, here and in the database
 * (0268, 0422); this read only says to ask for it.
 */
export async function accountEnrolmentLinkRequired(
  db: Queryable,
  userId: UserId,
): Promise<boolean> {
  return tokenRequired(db, userId);
}

/**
 * Why the signed-in person can't start a set-up from their account, or
 * their user ID and session: a full session with the password entered in
 * the last 10 minutes (`reauthentication_required`), no set-up in use
 * (`already_enrolled`), the method allowed by the rule, the starts in this
 * session, and the enrolment link after a reset. The database checks the
 * session, the set-up in use and the link again (0422, 0268).
 */
async function accountEnrolmentStart(
  db: Database,
  token: unknown,
  method: "authenticator" | "email",
  mailAvailable: boolean,
  presented: string | null,
  call: SessionCallOptions,
): Promise<
  | { readonly ok: true; readonly userId: UserId; readonly sessionId: SessionId }
  | NoSession
  | SecondStepRefusal
  | SessionFailure
> {
  const current = await resolveSession(db, token, call);
  if (!current.ok) return current;
  const { userId, sessionId } = current.session;
  if (!current.session.recentlyAuthenticated) return REAUTHENTICATION_REQUIRED;
  if (!(await methodAllowed(db, method, mailAvailable))) return METHOD_NOT_ALLOWED;
  const refusal = await enrolmentRefusal(db, userId, sessionId, presented);
  if (refusal !== undefined) return refusal;
  return { ok: true, userId, sessionId };
}

function presentedToken(options: object): string | null {
  const enrolmentToken = own(options, "enrolmentToken");
  if (enrolmentToken !== undefined && typeof enrolmentToken !== "string") {
    throw new TypeError("enrolmentToken is text.");
  }
  return typeof enrolmentToken === "string" && enrolmentToken.length <= 100 ? enrolmentToken : null;
}

/** Records an enrolment token as presented in this transaction, when one is required. */
async function presentToken(
  tx: Queryable,
  userId: UserId,
  presented: string | null,
): Promise<void> {
  if (presented !== null && (await tokenRequired(tx, userId))) {
    await tx.execute(sql`
      UPDATE public.second_step_enrolment_tokens
      SET presented_proof = ${enrolmentProof(presented)}
      WHERE user_id = ${userId}::uuid
        AND token_hash = sha256(${enrolmentProof(presented)})`);
  }
}

/** A database refusal while starting a set-up from an account, as an answer. */
function accountStartRefused(error: unknown): SecondStepRefusal | NoSession | undefined {
  const constraint = constraintOf(error);
  if (constraint === "second_factors_new_token") return ENROLMENT_TOKEN_REQUIRED;
  // Its password no longer recent enough, or the session ended.
  if (constraint === "second_factors_new_session") return REAUTHENTICATION_REQUIRED;
  if (constraint === "second_factors_one_active") return ALREADY_ENROLLED;
  if (sendLimited(error)) return { ...throttled(30), message: SENDS_WAIT_MESSAGE };
  if (secondStepGuardRefused(error) || constraint?.startsWith("second_") === true) {
    return NO_SESSION;
  }
  return undefined;
}

/**
 * Starts setting up an authenticator app from the signed-in person's own
 * account (S-318, D-380): for someone with no two-step set-up in use (with
 * Password only ticked, nobody is asked at sign-in), from a full session
 * with the password entered in the last 10 minutes. A new secret and its
 * hash chain, stored pending for this session, returned once as
 * `startEnrolment` does; `confirmAccountEnrolment` finishes it. Starting
 * again replaces an unconfirmed one (at most `MAX_ENROLMENT_STARTS` a
 * session). Refused as `reauthentication_required`, `already_enrolled`,
 * `method_not_allowed`, `too_many_attempts` and `enrolment_token_required`
 * (after a system manager's reset, the link sent to the person).
 */
export async function startAccountEnrolment(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  options: AccountEnrolmentOptions = {},
): Promise<EnrolmentStart | NoSession | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["issuer", "enrolmentToken", "mailAvailable"]);
  const issuer = own(options, "issuer") ?? DEFAULT_TOTP_ISSUER;
  if (typeof issuer !== "string") throw new TypeError("issuer is text.");
  const mailAvailable = own(options, "mailAvailable") === true;
  const presented = presentedToken(options);
  try {
    const ready = await accountEnrolmentStart(
      db,
      token,
      "authenticator",
      mailAvailable,
      presented,
      call,
    );
    if (!ready.ok) return ready;
    const { userId, sessionId } = ready;
    const secret = newTotpSecret();
    try {
      const factorId = randomUUID();
      const box = sealSecret(keys, secret, secretContext(factorId, userId));
      const anchor = chainLink(secret, factorId, TOTP_CHAIN_LENGTH);
      const made = await inTransaction(db, async (tx) => {
        const users = await tx.rows<{ email: string }>(sql`
          SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
        const email = users[0]?.email;
        if (email === undefined) return NO_SESSION;
        const again = await enrolmentRefusal(tx, userId, sessionId, presented);
        if (again !== undefined) return again;
        await presentToken(tx, userId, presented);
        await tx.execute(sql`
          UPDATE public.second_factors SET state = 'revoked'
          WHERE user_id = ${userId}::uuid AND state = 'pending'`);
        // The database checks the session is this person's own, live, and
        // its password from the last 10 minutes (0422).
        await tx.execute(sql`
          INSERT INTO public.second_factors
            (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
             chain_length, last_step, enrol_session_id, created_at)
          VALUES (${factorId}::uuid, ${userId}::uuid, 'totp', 'pending', ${box}, ${anchor}, 0,
                  ${TOTP_CHAIN_LENGTH}, -1, ${sessionId}::uuid, clock_timestamp())`);
        return { email };
      });
      if (!("email" in made)) return made;
      return {
        ok: true,
        secret: encodeBase32(secret),
        otpauthUri: otpauthUri(secret, { issuer, account: made.email }),
      };
    } finally {
      secret.fill(0);
    }
  } catch (error) {
    const refused = accountStartRefused(error);
    if (refused !== undefined) return refused;
    return failureFor(error, call);
  }
}

/**
 * Starts setting up emailed codes from the signed-in person's own account
 * (S-318, D-380), as `startAccountEnrolment` does, for the account's own
 * address: a pending email factor and a first code sent with `deliver`
 * (purpose `enrol`). Start again to send another (within the sending
 * limits: `throttled`); `delivery_failed` if it couldn't go.
 */
export async function startAccountEmailEnrolment(
  db: Database,
  token: unknown,
  deliver: EmailCodeDelivery,
  options: Omit<AccountEnrolmentOptions, "issuer" | "mailAvailable"> = {},
): Promise<EmailCodeSent | NoSession | SecondStepRefusal | SessionFailure> {
  if (typeof deliver !== "function") throw new TypeError("deliver is a function.");
  const call = safeOptions(options, ["enrolmentToken"]);
  const presented = presentedToken(options);
  try {
    const ready = await accountEnrolmentStart(db, token, "email", true, presented, call);
    if (!ready.ok) return ready;
    const { userId, sessionId } = ready;
    const wait = await emailCodeWait(db, userId, { sessionId, purpose: "enrol" });
    if (wait > 0) return { ...throttled(wait), message: SENDS_WAIT_MESSAGE };
    const made = await inTransaction(db, async (tx) => {
      const users = await tx.rows<{ email: string }>(sql`
        SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
      const email = users[0]?.email;
      if (email === undefined) return NO_SESSION;
      const again = await enrolmentRefusal(tx, userId, sessionId, presented);
      if (again !== undefined) return again;
      await presentToken(tx, userId, presented);
      await tx.execute(sql`
        UPDATE public.second_factors SET state = 'revoked'
        WHERE user_id = ${userId}::uuid AND state = 'pending'`);
      const factorId = randomUUID();
      await tx.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
           chain_length, last_step, enrol_session_id, created_at, email)
        VALUES (${factorId}::uuid, ${userId}::uuid, 'email', 'pending', NULL, NULL, 0,
                1, -1, ${sessionId}::uuid, clock_timestamp(), ${email})`);
      const stored = await storeEmailCode(tx, userId, factorId, { sessionId, purpose: "enrol" });
      return { email, stored };
    });
    if (!("stored" in made)) return made;
    return await sendEmailCode(deliver, made.email, made.stored, "enrol");
  } catch (error) {
    const refused = accountStartRefused(error);
    if (refused !== undefined) return refused;
    return failureFor(error, call);
  }
}

/** A set-up finished from an account: the recovery codes, shown once. */
export interface AccountEnrolmentDone {
  readonly ok: true;
  /** 10 single-use recovery codes, formatted. Shown once; only their hashes are stored. */
  readonly recoveryCodes: readonly string[];
  /** How: an authenticator app or emailed codes. */
  readonly method: "authenticator" | "email";
  /** The person's other sessions that ended (signed in without it). */
  readonly ended: number;
  /** The account's address, for the notice that two-step sign-in changed (never a code). */
  readonly email: string;
}

/**
 * Finishes a set-up started from the signed-in person's account (S-318,
 * D-380): checks the code from the app, or the emailed code, against the
 * set-up this same session started; then in one transaction the pass is
 * written (purpose `enrol`), the set-up comes into use, 10 recovery codes
 * are stored and every other session of the person ends (they were signed
 * in without it); this one stays signed in. Each code is counted as every
 * code. Refused as `enrolment_required` when no set-up was started in this
 * session (or it was replaced), `already_enrolled`, and the codes' own
 * refusals.
 */
export async function confirmAccountEnrolment(
  db: Database,
  keys: SecretKeyring,
  token: unknown,
  input: { readonly code: string; readonly source: string },
  options: SessionCallOptions = {},
): Promise<AccountEnrolmentDone | NoSession | SecondStepRefusal | SessionFailure> {
  assertSecretKeyring(keys);
  const call = safeOptions(options);
  if (!hasOnly(input, ["code", "source"])) return INVALID_REQUEST;
  const code = codeInput({ code: own(input, "code") });
  const source = sourceOf(input);
  if (code?.kind !== "totp" || source === undefined) return INVALID_REQUEST;
  try {
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    const { userId, sessionId } = current.session;
    const factor = await liveFactor(db, userId);
    if (factor?.state === "active") return ALREADY_ENROLLED;
    if (factor === undefined) return ENROLMENT_REQUIRED;
    if (factor.enrol_session_id !== sessionId) return ENROLMENT_REQUIRED;
    const who: Who = { userId, sessionId, source };
    const checked = await checkCode(db, keys, who, factor, code, "enrol");
    if (!checked.ok) return checked;
    const recoveryCodes = Array.from({ length: RECOVERY_CODE_COUNT }, () => newRecoveryCode());
    let ended = 0;
    let email = "";
    try {
      await inTransaction(db, async (tx) => {
        // The user row, then the person's sessions, then the factor rows:
        // the order a reset and a move take.
        const users = await tx.rows<{ email: string }>(sql`
          SELECT email FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
        email = users[0]?.email ?? "";
        await tx.rows(sql`
          SELECT id FROM public.sessions
          WHERE user_id = ${userId}::uuid ORDER BY id FOR UPDATE`);
        await writeSecondStepPass(tx, { userId, sessionId, purpose: "enrol" }, checked.pass);
        await storeRecoveryCodes(tx, userId, factor.id, recoveryCodes);
        const gone = await tx.rows<{ id: string }>(sql`
          DELETE FROM public.sessions
          WHERE user_id = ${userId}::uuid AND id <> ${sessionId}::uuid
          RETURNING id::text AS id`);
        ended = gone.length;
      });
    } catch (error) {
      if (!secondStepGuardRefused(error) && constraintOf(error) !== "second_step_passes_factor") {
        await giveBackCodeAttempt(db, checked).catch(() => undefined);
        throw error;
      }
      // A code used meanwhile, or the set-up replaced: not a wrong guess.
      await giveBackCodeAttempt(db, checked);
      return constraintOf(error) === "second_step_passes_factor"
        ? ENROLMENT_REQUIRED
        : INVALID_CODE;
    }
    await clearCodeAttempts(db, checked);
    return {
      ok: true,
      recoveryCodes: Object.freeze(recoveryCodes),
      method: factor.kind === "totp" ? "authenticator" : "email",
      ended,
      email,
    };
  } catch (error) {
    return failureFor(error, call);
  }
}

/** What the person's own settings screen shows. */
export interface SecondFactorStatus {
  readonly ok: true;
  readonly enrolled: boolean;
  /** How: an authenticator app or emailed codes (T-104a); `null` when not set up. */
  readonly method: "authenticator" | "email" | null;
  /** When it was set up (core's ISO form), if it is. */
  readonly enrolledAt: string | null;
  /** Unused codes of the current set. */
  readonly recoveryCodesLeft: number;
  /** TOTP passes left before the authenticator must be set up again (warn when low); 0 for emailed codes. */
  readonly totpPassesLeft: number;
}

/** Whether the signed-in person has two-step sign-in set up, and how many recovery codes are left. */
export async function secondFactorStatus(
  db: Queryable,
  token: unknown,
  options: SessionCallOptions = {},
): Promise<SecondFactorStatus | NoSession | SessionFailure> {
  const call = safeOptions(options);
  try {
    const current = await resolveSession(db, token, call);
    if (!current.ok) return current;
    const rows = await db.rows<{
      enrolled_at: string | null;
      kind: "totp" | "email";
      left: number;
      passes: number;
    }>(sql`
      SELECT to_char(f.confirmed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS enrolled_at,
             f.kind,
             (SELECT count(*)::int FROM public.second_step_recovery_codes c
              WHERE c.factor_id = f.id AND c.used_at IS NULL AND c.superseded_at IS NULL) AS left,
             (f.chain_length - f.ratchet_generation)::int AS passes
      FROM public.second_factors f
      WHERE f.user_id = ${current.session.userId}::uuid AND f.state = 'active'`);
    const row = rows[0];
    return Object.freeze({
      ok: true,
      enrolled: row !== undefined,
      method: row === undefined ? null : row.kind === "email" ? "email" : "authenticator",
      enrolledAt: row?.enrolled_at ?? null,
      recoveryCodesLeft: row?.left ?? 0,
      totpPassesLeft: row?.kind === "totp" ? row.passes : 0,
    });
  } catch (error) {
    return failureFor(error, call);
  }
}

// ---------------------------------------------------------------------------
// A system admin's reset

/** The message `resetSecondFactor` sends: the person's address and their one-time set-up token. */
export interface EnrolmentMessage {
  readonly email: string;
  /**
   * 32 random bytes, base64url. **Secret to the person** (D-068's rule for
   * invitation tokens): only in the message to their address, never in a
   * log, a response or a screen.
   */
  readonly token: string;
  /** When it stops working (core's ISO form). */
  readonly expiresAt: string;
}

/** Sends an enrolment message (T-040 makes it email). Rejects if it couldn't be sent. */
export type EnrolmentDelivery = (message: EnrolmentMessage) => Promise<void>;

/** Thrown inside the reset's transaction to roll it back when `memberOf` no longer holds. */
class NotAMember extends Error {
  constructor() {
    super("not_a_member");
    this.name = "NotAMember";
  }
}

/**
 * Resets `targetUserId`'s two-step sign-in (D-019, D-052): their factor is
 * revoked, their recovery codes stop working, their wrong-code counter and
 * unexplained wrong codes (S-054a) are cleared, **every session of theirs ends**, and a one-time enrolment token
 * (3 days) is sent to their address with `deliver`: without it they can't
 * set it up again, so their password alone (which the writer role could
 * set) is not enough. For a system admin acting from their own full session
 * (`adminToken`), who entered their password and second step in the last
 * 10 minutes (`reauthentication_required`) **and** gives a code (or
 * recovery code) of their own now: the database revokes a factor in use and
 * makes a token only with a system admin's pass for that person made in the
 * same transaction (0014). Resetting someone with no factor in use just
 * sends a new token. Locks the user rows first (in ID order), then factor
 * rows, as every other path does. Returns whether there was a factor, how
 * many sessions ended and whether the message went (if not, reset again to
 * send a new one).
 */
export async function resetSecondFactor(
  db: Database,
  keys: SecretKeyring,
  adminToken: unknown,
  targetUserId: unknown,
  input: { readonly code?: string; readonly recoveryCode?: string; readonly source: string },
  deliver: EnrolmentDelivery,
  options: SessionCallOptions & {
    readonly memberOf?: string;
    /** A server install's caller: a desktop mark never stands for a code (S-309). */
    readonly serverInstall?: boolean;
  } = {},
): Promise<
  Validated<{ readonly reset: boolean; readonly ended: number; readonly delivered: boolean }>
> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["memberOf", "serverInstall"]);
  const memberOf = memberOfOption(options);
  if (typeof deliver !== "function") throw new TypeError("deliver is a function.");
  if (!isUserId(targetUserId)) return refused("invalid_request", "That isn't a user ID.");
  if (!hasOnly(input, ["code", "recoveryCode", "source"])) {
    return refused(INVALID_REQUEST.code, INVALID_REQUEST.message);
  }
  const code = codeInput(input);
  const source = sourceOf(input);
  // No code at all: a system manager without a set-up on a desktop install
  // (T-105a), or while the sign-in rule allows the password alone (S-309).
  const noCode = own(input, "code") === undefined && own(input, "recoveryCode") === undefined;
  if ((code === undefined && !noCode) || source === undefined) {
    return refused(INVALID_REQUEST.code, INVALID_REQUEST.message);
  }
  const hash = tokenHash(adminToken);
  if (hash === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
  try {
    // Read, not refreshed or locked, as endUserSessions does (T-037's second review, item 1).
    const admins = await db.rows<{
      id: SessionId;
      user_id: UserId;
      system_admin: boolean;
      recent: boolean;
    }>(sql`
      SELECT s.id::text AS id, s.user_id::text AS user_id, u.system_admin,
             s.password_at > clock_timestamp() - make_interval(secs => ${RECENT_SECONDS}) AS recent
      FROM public.sessions s JOIN public.users u ON u.id = s.user_id
      WHERE s.token_hash = ${hash} AND ${LIVE_FULL}`);
    const admin = admins[0];
    if (admin === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
    if (!admin.system_admin) return refused("not_permitted", "Only a system admin can do that.");
    if (!admin.recent) {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to reset someone's two-step sign-in.",
      );
    }
    const targets = await db.rows<{ email: string }>(sql`
      SELECT email FROM public.users WHERE id = ${targetUserId}::uuid`);
    const email = targets[0]?.email;
    if (email === undefined) return refused("unknown_user", "There is no such user.");
    if (memberOf !== undefined && !(await isMemberIn(db, memberOf, targetUserId))) {
      return refused("unknown_user", "There is no such user.");
    }
    const factor = await liveFactor(db, admin.user_id);
    const who: Who = { userId: admin.user_id, sessionId: admin.id, source };
    let checked: Checked | { readonly ok: true; readonly pass: NoCodePass };
    if (code === undefined) {
      const pass = await noCodePass(db, factor, desktopAllowedBy(options));
      if (pass === undefined) return refused(CODE_REQUIRED.code, CODE_REQUIRED.message);
      // S-309 (0363): the password alone resets neither someone's
      // authenticator nor a system manager; the database refuses it too.
      if (pass.method === "password" && (await passwordMayNotReset(db, targetUserId))) {
        return refused(PASSWORD_RESET_REFUSED.code, PASSWORD_RESET_REFUSED.message);
      }
      checked = { ok: true, pass };
    } else {
      if (factor?.state !== "active") {
        return refused(ENROLMENT_REQUIRED.code, ENROLMENT_REQUIRED.message);
      }
      // T-104a's review (D-215): an emailed code never resets someone's
      // authenticator; the database refuses that pass too.
      if (factor.kind === "email" && code.kind === "totp") {
        const theirs = await db.rows(sql`
          SELECT 1 FROM public.second_factors
          WHERE user_id = ${targetUserId}::uuid AND kind = 'totp' AND state <> 'revoked'
            -- T-104d: a move's authenticator not yet confirmed isn't in use.
            AND NOT (state = 'pending' AND replaces IS NOT NULL)`);
        if (theirs.length > 0) {
          return refused(
            "not_permitted",
            "Resetting someone's authenticator app needs your own authenticator app or a recovery code. Ask a system manager who uses an authenticator, or use one of your recovery codes.",
          );
        }
      }
      // S-165's option B (T-150c, D-301): with two or more active system
      // managers, one whose set-up came from email (still on email, or an
      // authenticator from a move) resets no one's authenticator, by any
      // code; the database refuses that pass too.
      if (await emailManagerMayNot(db, admin.user_id, { resetOf: targetUserId })) {
        return refused(
          "not_permitted",
          "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must do this, or reset yours first so that you set up an app of your own.",
        );
      }
      checked = await checkCode(db, keys, who, factor, code, "admin_reset");
      if (!checked.ok) return refused(checked.code, checked.message);
    }
    const enrolmentToken = randomBytes(32).toString("base64url");
    const done = await withPass(
      db,
      who,
      checked,
      { sessionId: admin.id, purpose: "admin_reset", targetUserId },
      async (tx, passId) => {
        // T-048: the membership again, in the transaction that resets
        // (after the user rows are locked), so it can't change in between.
        if (memberOf !== undefined && !(await isMemberIn(tx, memberOf, targetUserId))) {
          throw new NotAMember();
        }
        const ended = await endAllSessionsForUser(tx, targetUserId);
        const reset = await tx.execute(sql`
          UPDATE public.second_factors
          SET state = 'revoked',
              revoked_by_pass = CASE WHEN state = 'active' THEN ${passId}::uuid END
          WHERE user_id = ${targetUserId}::uuid AND state <> 'revoked'`);
        const expiry = await tx.rows<{ expires_at: string }>(sql`
          INSERT INTO public.second_step_enrolment_tokens
            (user_id, token_hash, created_by_pass, created_at, expires_at)
          VALUES (${targetUserId}::uuid, ${sha256(enrolmentProof(enrolmentToken))},
                  ${passId}::uuid, clock_timestamp(),
                  clock_timestamp() + make_interval(secs => ${ENROLMENT_TOKEN_SECONDS}))
          RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            AS expires_at`);
        // The person's counter, then (S-054a) their unexplained wrong codes,
        // in key order: codes typed against the factor just revoked, mostly
        // the person's own from a lost or broken device, are not told later
        // as someone else's. Codes an hour old were already told by the
        // cleanup when it runs hourly (D-077's S-054a amendment accepts the
        // rest).
        await tx.execute(sql`
          DELETE FROM public.second_step_throttles WHERE key = ${`user:${targetUserId}`}`);
        await tx.execute(sql`
          DELETE FROM public.second_step_throttles WHERE key = ${wrongKeyOf(targetUserId)}`);
        return { reset: reset > 0, ended, expiresAt: expiry[0]?.expires_at ?? "" };
      },
      // The user rows first, in ID order (the target's to end its sessions,
      // the admin's as a promotion holds it), then the factor rows: the
      // order promotion and the rest take (review item 4).
      async (tx) => {
        const ids = [...new Set([admin.user_id, targetUserId])].sort();
        for (const id of ids) {
          await (id === targetUserId
            ? tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${id}::uuid FOR NO KEY UPDATE`)
            : tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${id}::uuid FOR SHARE`));
        }
        // Then the target's session rows (the admin's own among them when
        // they reset themselves), before any factor row.
        await tx.rows(sql`
          SELECT 1 FROM public.sessions WHERE user_id = ${targetUserId}::uuid ORDER BY id FOR UPDATE`);
      },
    );
    if (!("reset" in done)) return refused(done.code, done.message);
    // Sent after the commit, outside any transaction (as invitations, D-068).
    let delivered = true;
    try {
      await deliver(Object.freeze({ email, token: enrolmentToken, expiresAt: done.expiresAt }));
    } catch {
      delivered = false;
    }
    return { ok: true, value: { reset: done.reset, ended: done.ended, delivered } };
  } catch (error) {
    if (error instanceof NotAMember) return refused("unknown_user", "There is no such user.");
    if (constraintOf(error) === "second_step_passes_reset_by_email_manager") {
      return refused(
        "not_permitted",
        "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must do this.",
      );
    }
    return refusedFor(error, call);
  }
}

// ---------------------------------------------------------------------------
// Making a system manager (T-150a, D-301)

/**
 * Makes `targetUserId` a system manager: the acting system manager's
 * session (full, live, password given in the last 10 minutes), a code from
 * their authenticator or a recovery code passed for this (`system_manager`,
 * naming the person), and, in that transaction, the grant and the flag
 * (0321 checks the pass, the maker and the person for every writer). With
 * `memberOf`, the person must belong to that organization. The person's
 * sessions end (0010). Refused for someone on email while another system
 * manager isn't (S-165's option B, `not_permitted`).
 */
export async function makeSystemManagerWithSecondStep(
  db: Database,
  keys: SecretKeyring,
  adminToken: unknown,
  targetUserId: unknown,
  input: { readonly code?: string; readonly recoveryCode?: string; readonly source: string },
  options: SessionCallOptions & { readonly memberOf?: string } = {},
): Promise<Validated<{ readonly userId: UserId }>> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["memberOf"]);
  const memberOf = memberOfOption(options);
  if (!isUserId(targetUserId)) return refused("invalid_request", "That isn't a user ID.");
  if (!hasOnly(input, ["code", "recoveryCode", "source"])) {
    return refused(INVALID_REQUEST.code, INVALID_REQUEST.message);
  }
  const code = codeInput(input);
  const source = sourceOf(input);
  if (code === undefined || source === undefined) {
    return refused(
      "code_required",
      "Enter a code from your authenticator app, or a recovery code, to make a system manager.",
    );
  }
  const hash = tokenHash(adminToken);
  if (hash === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
  try {
    const admins = await db.rows<{
      id: SessionId;
      user_id: UserId;
      system_admin: boolean;
      recent: boolean;
    }>(sql`
      SELECT s.id::text AS id, s.user_id::text AS user_id, u.system_admin,
             s.password_at > clock_timestamp() - make_interval(secs => ${RECENT_SECONDS}) AS recent
      FROM public.sessions s JOIN public.users u ON u.id = s.user_id
      WHERE s.token_hash = ${hash} AND ${LIVE_FULL}`);
    const admin = admins[0];
    if (admin === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
    if (!admin.system_admin) return refused("not_permitted", "Only a system admin can do that.");
    if (!admin.recent) {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to make a system manager.",
      );
    }
    if (admin.user_id === targetUserId) {
      return refused("already_system_manager", "This person is a system manager already.");
    }
    if (memberOf !== undefined && !(await isMemberIn(db, memberOf, targetUserId))) {
      return refused("unknown_user", "There is no such user.");
    }
    if (await emailManagerMayNot(db, admin.user_id, { make: true })) {
      return refused(
        "not_permitted",
        "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must do this, or reset yours first so that you set up an app of your own.",
      );
    }
    // S-290 (D-388, 0428): while another active system manager exists, this
    // confirms an open request a different one asked for; without one, ask.
    const second = await grantRequestFor(db, admin.user_id, targetUserId);
    if (second === "ask") {
      return refused(
        "ask_another_system_manager",
        "While there is another system manager, one asks to make someone a system manager and another confirms it. Ask, and another system manager confirms it from this page.",
      );
    }
    if (second === "own_request") {
      return refused("not_permitted", "Another system manager must confirm a request you made.");
    }
    if (second === "too_new") {
      return refused(
        "not_permitted",
        "Only someone who was a system manager for a week before this was asked for may confirm it.",
      );
    }
    const factor = await liveFactor(db, admin.user_id);
    if (factor?.state !== "active") {
      return refused(ENROLMENT_REQUIRED.code, ENROLMENT_REQUIRED.message);
    }
    const who: Who = { userId: admin.user_id, sessionId: admin.id, source };
    const checked = await checkCode(db, keys, who, factor, code, "system_manager");
    if (!checked.ok) return refused(checked.code, checked.message);
    const done = await withPass(
      db,
      who,
      checked,
      { sessionId: admin.id, purpose: "system_manager", targetUserId },
      async (tx) => {
        if (memberOf !== undefined && !(await isMemberIn(tx, memberOf, targetUserId))) {
          throw new NotAMember();
        }
        const made = await tx.rows(sql`
          SELECT 1 FROM public.users
          WHERE id = ${targetUserId}::uuid AND NOT system_admin AND disabled_at IS NULL`);
        if (made.length === 0) throw new NotMadeSystemManager();
        if (second !== "alone") {
          const confirmed = await tx.rows(sql`
            UPDATE public.system_manager_grant_requests
            SET confirmed_by = ${admin.user_id}::uuid, confirmed_at = now()
            WHERE id = ${second.requestId}::uuid
              AND confirmed_at IS NULL AND cancelled_at IS NULL
            RETURNING 1`);
          if (confirmed.length === 0) throw new RemovalClosed();
        }
        await tx.execute(sql`
          INSERT INTO public.system_manager_grants (id, user_id, granted_by)
          VALUES (${randomUUID()}::uuid, ${targetUserId}::uuid, ${admin.user_id}::uuid)`);
        await tx.execute(sql`
          UPDATE public.users SET system_admin = true WHERE id = ${targetUserId}::uuid`);
        return { made: true as const };
      },
      // The user rows first, in ID order: the person's to set the flag (and
      // end their sessions), the maker's as the grant check holds it.
      async (tx) => {
        const ids = [admin.user_id, targetUserId].sort();
        for (const id of ids) {
          await (id === targetUserId
            ? tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${id}::uuid FOR NO KEY UPDATE`)
            : tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${id}::uuid FOR SHARE`));
        }
      },
    );
    if (!("made" in done)) return refused(done.code, done.message);
    return { ok: true, value: Object.freeze({ userId: targetUserId }) };
  } catch (error) {
    if (error instanceof NotAMember) return refused("unknown_user", "There is no such user.");
    if (error instanceof RemovalClosed) {
      return refused(
        "removal_closed",
        "This request was confirmed, canceled or is more than seven days old.",
      );
    }
    const second = constraintOf(error);
    if (second === "system_manager_grants_second") {
      return refused(
        "ask_another_system_manager",
        "While there is another system manager, one asks to make someone a system manager and another confirms it.",
      );
    }
    if (
      second === "system_manager_grant_requests_expired" ||
      second === "system_manager_grant_requests_asker_gone"
    ) {
      return refused(
        "removal_closed",
        "This request is more than seven days old, or the system manager who asked no longer is one.",
      );
    }
    if (second === "system_manager_grant_requests_confirmer") {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to make a system manager.",
      );
    }
    const lost = constraintOf(error);
    if (lost === "system_manager_grants_subject") {
      return refused(
        "cannot_make_system_manager",
        "Only an active account that isn't a system manager yet can be made one.",
      );
    }
    if (lost === "system_manager_grants_by") {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to make a system manager.",
      );
    }
    if (error instanceof NotMadeSystemManager) {
      return refused(
        "cannot_make_system_manager",
        "Only an active account that isn't a system manager yet can be made one.",
      );
    }
    if (constraintOf(error) === "second_step_passes_reset_by_email_manager") {
      return refused(
        "not_permitted",
        "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must do this.",
      );
    }
    return refusedFor(error, call);
  }
}

/** Thrown inside the transaction: the person is already one, or disabled. */
class NotMadeSystemManager extends Error {}

/**
 * S-290 (D-388): how `makerId` may make `targetId` a system manager now:
 * `alone` while no other active system manager exists; otherwise by
 * confirming the open request about them (`{ requestId }`), which someone
 * else asked for (`own_request`) at least a week after the maker became
 * one (`too_new`, as 0339's confirmer), or `ask` when none is open. The
 * database checks it again (0428).
 */
async function grantRequestFor(
  q: Queryable,
  makerId: UserId,
  targetId: UserId,
): Promise<"alone" | "ask" | "own_request" | "too_new" | { readonly requestId: string }> {
  const others = await q.rows<{ other: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.users
                   WHERE system_admin AND disabled_at IS NULL AND id <> ${makerId}::uuid) AS other`);
  if (others[0]?.other !== true) return "alone";
  const rows = await q.rows<{ id: string; requested_by: UserId; settled: boolean }>(sql`
    SELECT r.id::text AS id, r.requested_by::text AS requested_by,
           (u.bootstrap OR NOT EXISTS (
             SELECT 1 FROM public.system_manager_grants g
             WHERE g.user_id = u.id AND g.granted_at > r.requested_at - interval '7 days'))
             AS settled
    FROM public.system_manager_grant_requests r, public.users u
    WHERE r.user_id = ${targetId}::uuid AND u.id = ${makerId}::uuid
      AND r.confirmed_at IS NULL AND r.cancelled_at IS NULL
      AND r.requested_at > now() - interval '7 days'`);
  const open = rows[0];
  if (open === undefined) return "ask";
  if (open.requested_by === makerId) return "own_request";
  if (!open.settled) return "too_new";
  return { requestId: open.id };
}

// ---------------------------------------------------------------------------
// Removing a system manager (T-150b, D-330)

/** What a confirmed removal did. */
export interface ConfirmedRemoval {
  readonly removalId: string;
  readonly userId: UserId;
  readonly action: "demote" | "disable";
}

/**
 * Confirms another system manager's open request to demote or disable
 * someone (`system_manager_removals`, 0339) and makes the change, in one
 * transaction: the confirming system manager's session (full, live,
 * password given in the last 10 minutes), a code from their authenticator
 * or a recovery code passed for it (`system_manager`, naming the person, as
 * making one does), the removal marked confirmed, then the flag turned off
 * or the account disabled (0339 checks all of it for every writer). Never
 * by the one who asked. With `memberOf`, the person must belong to that
 * organization. The person's sessions end (0010).
 */
export async function confirmSystemManagerRemovalWithSecondStep(
  db: Database,
  keys: SecretKeyring,
  adminToken: unknown,
  removalId: unknown,
  input: { readonly code?: string; readonly recoveryCode?: string; readonly source: string },
  options: SessionCallOptions & { readonly memberOf?: string } = {},
): Promise<Validated<ConfirmedRemoval>> {
  assertSecretKeyring(keys);
  const call = safeOptions(options, ["memberOf"]);
  const memberOf = memberOfOption(options);
  if (typeof removalId !== "string" || !isUserId(removalId)) {
    return refused("unknown_removal", "There is no such request.");
  }
  if (!hasOnly(input, ["code", "recoveryCode", "source"])) {
    return refused(INVALID_REQUEST.code, INVALID_REQUEST.message);
  }
  const code = codeInput(input);
  const source = sourceOf(input);
  if (code === undefined || source === undefined) {
    return refused(
      "code_required",
      "Enter a code from your authenticator app, or a recovery code, to confirm this.",
    );
  }
  const hash = tokenHash(adminToken);
  if (hash === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
  try {
    const admins = await db.rows<{
      id: SessionId;
      user_id: UserId;
      system_admin: boolean;
      recent: boolean;
    }>(sql`
      SELECT s.id::text AS id, s.user_id::text AS user_id, u.system_admin,
             s.password_at > clock_timestamp() - make_interval(secs => ${RECENT_SECONDS}) AS recent
      FROM public.sessions s JOIN public.users u ON u.id = s.user_id
      WHERE s.token_hash = ${hash} AND ${LIVE_FULL}`);
    const admin = admins[0];
    if (admin === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
    if (!admin.system_admin) return refused("not_permitted", "Only a system admin can do that.");
    const removals = await db.rows<{
      user_id: UserId;
      action: "demote" | "disable";
      requested_by: UserId;
      open: boolean;
    }>(sql`
      SELECT user_id::text AS user_id, action, requested_by::text AS requested_by,
             (confirmed_at IS NULL AND cancelled_at IS NULL
              AND requested_at > now() - interval '7 days') AS open
      FROM public.system_manager_removals WHERE id = ${removalId}::uuid`);
    const removal = removals[0];
    if (removal === undefined) return refused("unknown_removal", "There is no such request.");
    if (memberOf !== undefined && !(await isMemberIn(db, memberOf, removal.user_id))) {
      return refused("unknown_removal", "There is no such request.");
    }
    if (!removal.open) {
      return refused(
        "removal_closed",
        "This request was confirmed, canceled or is more than seven days old.",
      );
    }
    const settled = await db.rows<{ settled: boolean }>(sql`
      SELECT u.bootstrap OR NOT EXISTS (
        SELECT 1 FROM public.system_manager_grants g
        WHERE g.user_id = u.id AND g.granted_at > r.requested_at - interval '7 days') AS settled
      FROM public.users u, public.system_manager_removals r
      WHERE u.id = ${admin.user_id}::uuid AND r.id = ${removalId}::uuid`);
    if (settled[0]?.settled !== true) {
      return refused(
        "not_permitted",
        "Only someone who was a system manager for a week before this was asked for may confirm it.",
      );
    }
    if (removal.requested_by === admin.user_id) {
      return refused("not_permitted", "Another system manager must confirm a request you made.");
    }
    if (!admin.recent) {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to confirm this.",
      );
    }
    if (await emailManagerMayNot(db, admin.user_id, { make: true })) {
      return refused(
        "not_permitted",
        "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must confirm this, or reset yours first so that you set up an app of your own.",
      );
    }
    const factor = await liveFactor(db, admin.user_id);
    if (factor?.state !== "active") {
      return refused(ENROLMENT_REQUIRED.code, ENROLMENT_REQUIRED.message);
    }
    const target = removal.user_id;
    const who: Who = { userId: admin.user_id, sessionId: admin.id, source };
    const checked = await checkCode(db, keys, who, factor, code, "system_manager");
    if (!checked.ok) return refused(checked.code, checked.message);
    const done = await withPass(
      db,
      who,
      checked,
      { sessionId: admin.id, purpose: "system_manager", targetUserId: target },
      async (tx) => {
        if (memberOf !== undefined && !(await isMemberIn(tx, memberOf, target))) {
          throw new NotAMember();
        }
        const confirmed = await tx.rows(sql`
          UPDATE public.system_manager_removals
          SET confirmed_by = ${admin.user_id}::uuid, confirmed_at = now()
          WHERE id = ${removalId}::uuid AND confirmed_at IS NULL AND cancelled_at IS NULL
          RETURNING 1`);
        if (confirmed.length === 0) throw new RemovalClosed();
        await (removal.action === "demote"
          ? tx.execute(sql`
              UPDATE public.users SET system_admin = false WHERE id = ${target}::uuid`)
          : tx.execute(sql`
              UPDATE public.users
              SET disabled_at = clock_timestamp(),
                  -- Demoted too (0339), but for the first account: enabling
                  -- them again later makes an ordinary account.
                  system_admin = bootstrap
              WHERE id = ${target}::uuid AND disabled_at IS NULL`));
        return { confirmed: true as const };
      },
      // The user rows first, then the removal. Every active system
      // manager's row with the person's and the confirmer's, in ID order,
      // FOR NO KEY UPDATE (S-291): the last-active check (0339's trigger)
      // takes the other active system managers' rows so, and two
      // confirmations by one system manager that each held the confirmer's
      // row FOR SHARE first deadlocked on it. Now the second waits for the
      // first whole, then sees what it did.
      async (tx) => {
        await tx.rows(sql`
          SELECT 1 FROM public.users
          WHERE (system_admin AND disabled_at IS NULL)
             OR id = ANY(${[admin.user_id, target]}::uuid[])
          ORDER BY id
          FOR NO KEY UPDATE`);
        await tx.rows(sql`
          SELECT 1 FROM public.system_manager_removals WHERE id = ${removalId}::uuid FOR UPDATE`);
      },
    );
    if (!("confirmed" in done)) return refused(done.code, done.message);
    return {
      ok: true,
      value: Object.freeze({ removalId, userId: target, action: removal.action }),
    };
  } catch (error) {
    if (error instanceof NotAMember) {
      return refused("unknown_removal", "There is no such request.");
    }
    if (error instanceof RemovalClosed) {
      return refused(
        "removal_closed",
        "This request was confirmed, canceled or is more than seven days old.",
      );
    }
    const lost = constraintOf(error);
    if (lost === "users_last_system_admin" || lost === "users_last_system_admin_demoted") {
      return refused(
        "last_system_manager",
        "This is the last active system manager, so nothing was changed.",
      );
    }
    if (lost === "system_manager_removals_expired") {
      return refused(
        "removal_closed",
        "This request was confirmed, canceled or is more than seven days old.",
      );
    }
    if (lost === "system_manager_removals_asker_gone") {
      return refused(
        "removal_closed",
        "The system manager who asked for this no longer is one, so it can't be confirmed.",
      );
    }
    if (lost === "system_manager_removals_confirmer") {
      return refused(
        "reauthentication_required",
        "Enter your password and code again to confirm this.",
      );
    }
    if (lost === "second_step_passes_reset_by_email_manager") {
      return refused(
        "not_permitted",
        "Your two-step sign-in came from an emailed code, so a system manager who uses an authenticator app must do this.",
      );
    }
    return refusedFor(error, call);
  }
}

/** Thrown inside the transaction: the removal was confirmed or cancelled meanwhile. */
class RemovalClosed extends Error {}

// ---------------------------------------------------------------------------
// Key rotation

/** What `resealSecondFactorSecrets` did. */
export interface ResealResult {
  /** Secrets moved to the current key. */
  readonly resealed: number;
  /** Secrets no loaded key opens: those people need a recovery code or a reset. */
  readonly unreadable: number;
}

/**
 * Re-seals every factor's secret that isn't under the current key yet, for
 * key rotation (secret-key.ts). Each is changed only if it is still the box
 * read. Run it as the writer role after setting the new key, with the old
 * one in `OCULUS_SECRET_KEY_PREVIOUS`, until `resealed` is 0. Database
 * errors are thrown (it is an operator's command).
 */
export async function resealSecondFactorSecrets(
  db: Database,
  keys: SecretKeyring,
): Promise<ResealResult> {
  assertSecretKeyring(keys);
  const rows = await db.rows<{ id: string; user_id: UserId; secret_box: Buffer }>(sql`
    SELECT id::text AS id, user_id::text AS user_id, secret_box
    FROM public.second_factors WHERE state <> 'revoked' AND kind = 'totp' ORDER BY id`);
  let resealed = 0;
  let unreadable = 0;
  for (const row of rows) {
    if (!sealedUnderOldKey(keys, row.secret_box)) continue;
    const context = secretContext(row.id, row.user_id);
    const secret = openSecret(keys, row.secret_box, context);
    if (secret === undefined) {
      unreadable += 1;
      continue;
    }
    try {
      resealed += await db.execute(sql`
        UPDATE public.second_factors SET secret_box = ${sealSecret(keys, secret, context)}
        WHERE id = ${row.id}::uuid AND secret_box = ${row.secret_box} AND state <> 'revoked'`);
    } finally {
      secret.fill(0);
    }
  }
  return Object.freeze({ resealed, unreadable });
}
