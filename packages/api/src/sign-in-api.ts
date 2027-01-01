/**
 * Signing in, the code after the password, setting up two-step sign-in,
 * choosing an organization, signing out and password reset over HTTP
 * (T-045, D-081), beside the staff API (D-079) on the admin's own hostname
 * (D-034). Each route is a thin wrapper over `@oculus/db`'s functions
 * (D-068, D-069, D-077, D-078), which decide every answer; this module adds
 * the HTTP rules and nothing else.
 *
 * Every request, before the database is asked anything:
 * 1. the server's own rules (server.ts, D-051, D-058): path, body size
 *    (8 KiB on every post here: `credentials: true`) and type
 *    (`application/json` only), cookies, and for every post an `Origin`
 *    listed in `OCULUS_ORIGINS` naming this host (or `Sec-Fetch-Site:
 *    same-origin`), which is the sign-in form's protection against login
 *    CSRF;
 * 2. the client address must be readable (`client_address_unknown`, 503,
 *    logged loudly, otherwise): every throttle counts per address (D-068);
 * 3. a cheap per-address limit (`credentials`, 60 a minute; an IPv6 /64
 *    counts as one address, and its /48 has 600 a minute between all its
 *    /64s, S-060d) on posts made without a full session, and the D-079
 *    per-session limit on the others;
 * 4. where a session exists, its cookie (`__Host-oculus_session`) and on
 *    every post `X-Oculus-CSRF`, the CSRF token of that very session
 *    (`csrfTokenFor`, D-069), checked in constant time before the database
 *    is asked (`403 csrf_failed`). The token is served only in same-origin
 *    `no-store` JSON replies (the sign-in reply, `GET /api/sign-in/pending`,
 *    `GET /api/me`), never in a cookie.
 *
 * A signed-in person's own two-step sign-in (T-104d, D-220): `GET
 * /api/two-step` (how it works, recovery codes left, whether the rule offers
 * or requires moving from emailed codes to an authenticator app), and the
 * move itself, `POST /api/two-step/move` (a recent password and code; the
 * new secret, once) and `POST /api/two-step/move/confirm` (a code from the
 * app; new recovery codes, once). `GET /api/me` says `twoStepMove` too.
 *
 * Site passwords (T-019d2, D-052, D-128) are here too, with the same
 * steps: `POST /api/sites/:id/unlock` (a credentials post: the site's
 * password; a new token in the cookie and its CSRF token in the reply, as
 * re-entering the password gives), `GET /api/site-locks` (the session's
 * organization's sites it hasn't unlocked), and for system managers `GET`,
 * `PUT` (a credentials post, recent sign-in) and `DELETE`
 * `/api/sites/:id/password` (whether a site has one and its version; never
 * the password or its hash).
 *
 * Replies are JSON with fixed codes. Wherever the database gives one reply
 * for several cases (a wrong password and an unknown address; every reason
 * a reset link can't be used; every reset request let through), so does
 * this: the reply is built from the code alone, never from anything about
 * the account. The session token goes only into the cookie, written by the
 * reply's cookie writer (D-058, D-069): `HttpOnly; Secure; SameSite=Lax;
 * Path=/`, no `Max-Age`. Every sign-in, code, set-up and switch writes the
 * new token; sign-out clears it. Reset and set-up tokens, codes, secrets and
 * addresses never reach a log (D-068's secrecy rule): logs get fixed-shape
 * records through `redactedError` (class name and SQLSTATE only, never
 * `where`, `detail` or a message).
 */
import { isIP } from "node:net";
import {
  allowedSecondStepMethods,
  checkCsrfToken,
  clientLabel,
  csrfTokenFor,
  isOrganizationId,
  isSiteId,
  issue,
  throttleNetworkKey,
  throttleSourceKey,
  type Issue,
  type OrganizationId,
  type SecondStepRule,
} from "@oculus/core";
import {
  acceptInvitation,
  acceptInvitationForUser,
  authenticatorMoveFor,
  beginSession,
  completeDesktopSignIn,
  completePasswordOnlySignIn,
  completePasswordReset,
  completeSecondStep,
  accountEnrolmentLinkRequired,
  accountEnrolmentMethods,
  confirmAccountEnrolment,
  confirmAuthenticatorMove,
  confirmEnrolment,
  endOtherSessions,
  endSession,
  lockedSites,
  organizationChoices,
  passwordOnlyFor,
  pendingSignInState,
  readOrganization,
  readSiteProtection,
  reauthenticate,
  organizationSetupUnfinished,
  readPendingSession,
  readSignedInPerson,
  savePersonLanguage,
  removeSitePassword,
  requestPasswordReset,
  resolveSession,
  secondFactorStatus,
  sendSecondStepCode,
  setSitePassword,
  startAccountEmailEnrolment,
  startAccountEnrolment,
  startAuthenticatorMove,
  startEmailEnrolment,
  startEnrolment,
  switchOrganization,
  unlockSite,
  type Database,
  type EmailCodeDelivery,
  type LostCodeLinkDelivery,
  type LostCodeResetDelivery,
  type FullSession,
  type PasswordChangedDelivery,
  type TwoStepChangedDelivery,
  type PasswordResetDelivery,
  type ResetRequestOptions,
  type SecretKeyring,
} from "@oculus/db";
import type { FileStore, RecordService } from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import { publicOriginKey } from "./public-sites.js";
import type { ProviderRouteDeps, ProviderSignInOptions } from "./provider-sign-in.js";
import {
  DEFAULT_RATE_LIMITS,
  RATE_WINDOW_MS,
  SessionRateLimiter,
  type RateBucket,
  type SharedCounts,
} from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  CSRF_HEADER,
  isActivity,
  redactedError,
  sessionMarker,
  type ApiLogRecord,
} from "./staff-api.js";

export interface SignInApiOptions {
  /** The writer's pool (D-067): sessions, factors and resets live there. */
  readonly db: Database;
  /** From `loadSecretKeyring` at startup (D-077). */
  readonly keys: SecretKeyring;
  /** For `listMySites` (the site selector, D-072). */
  readonly service: RecordService;
  /**
   * Each public site's address, by `publicOriginKey` (public-sites.ts): `GET
   * /api/me` gives it with each site the person can work in, for the "View
   * public site" button (T-070, D-109). Absent: every site has none.
   */
  readonly publicOrigins?: ReadonlyMap<string, string>;
  /**
   * A reviewer's test install (S-467, OCULUS_PUBLIC_DRAFT_LANGUAGES=on): a
   * person may also choose a language whose words await a fluent speaker's
   * review.
   */
  readonly draftLanguages?: boolean;
  /**
   * The desktop launcher opens public sites in the default browser (T-071):
   * `GET /api/me` then says `opensPublicSites: "desktop"`.
   */
  readonly desktopOpensPublicSites?: boolean;
  /**
   * Started by the desktop launcher (T-105b, D-216): on a database with the
   * owner's desktop mark, someone with no two-step set-up signs in with the
   * password alone (`POST /api/sign-in/desktop`). Never set by `npm run
   * admin`; the database refuses it without the mark anyway.
   */
  readonly desktop?: boolean;
  /**
   * With `desktop` (S-3760, D-1510): the one person who uses this computer's
   * Oculus is let in without a password (`POST /api/sign-in/desktop/open`).
   * `"askForPassword": true` in desktop.json leaves it off.
   */
  readonly desktopOpens?: boolean;
  /**
   * With `desktopOpens` (S-3790, D-1511): set up without an account, so
   * nobody knows a password, and a sensitive step asks only for a yes.
   */
  readonly desktopNoAccount?: boolean;
  /**
   * Sends a password reset link (T-040 makes the email; D-078's rules:
   * honour the signal, never log or keep the token). Required: the startup
   * (admin-server.ts) refuses to start in production without one.
   */
  readonly deliverReset: PasswordResetDelivery;
  /**
   * Tells the account its password was changed after a reset link is used
   * (the mailer's `deliverPasswordChanged`, D-085). Not awaited; optional.
   */
  readonly deliverPasswordChanged?: PasswordChangedDelivery;
  /**
   * The sign-in screens' pictures from the collection (T-124k, D-409): the
   * file store, and the public sites' scanner limit. Absent, no picture is
   * listed and the screens show the falling icons.
   */
  readonly signInPictures?: {
    readonly files: FileStore;
    readonly scanLimitBytes?: number;
  };
  /**
   * Tells the account its two-step sign-in moved to an authenticator app
   * (T-104d, D-220; the mailer's `deliverTwoStepChanged`), never with a
   * code. Not awaited; optional (no mail, no notice).
   */
  readonly deliverTwoStepChanged?: TwoStepChangedDelivery;
  /**
   * Signing in with the organization's own accounts (T-156a, D-417): the
   * admin's own origin for the callback address. Absent (and always on the
   * desktop), no provider is offered.
   */
  readonly providerSignIn?: ProviderSignInOptions;
  /** Where fixed-shape log records go; default: one JSON line on standard error. */
  readonly log?: (record: ApiLogRecord) => void;
  /**
   * Logs a loud warning (at most once in 10 minutes) when a request comes
   * from a loopback address: behind a proxy that isn't configured as
   * trusted (`OCULUS_TRUSTED_PROXY`), every client then shares one address
   * and one throttle counter (D-068). On in production.
   */
  readonly warnSharedAddress?: boolean;
  /** Shown as the issuer in the authenticator app ("Oculus" by default). */
  readonly issuer?: string;
  /**
   * Sends an emailed two-step code (T-104b, D-215; the mailer's
   * `deliverTwoStepCode`). Without it, or without `mailAvailable`, nobody can
   * choose emailed codes and none are sent.
   */
  readonly deliverTwoStepCode?: EmailCodeDelivery;
  /**
   * "Lost your code?" (S-422, D-414; the mailer's `deliverLostCodeLink`):
   * the single-use link that starts two-step sign-in over. Offered only
   * with it and `mailAvailable`; otherwise the code screen says to use a
   * recovery code or ask a system manager.
   */
  readonly deliverLostCodeLink?: LostCodeLinkDelivery;
  /** The notices after a reset by link (the mailer's `deliverLostCodeReset`). Optional. */
  readonly deliverLostCodeReset?: LostCodeResetDelivery;
  /**
   * Whether email really goes out (`Mailer.realSender`: SMTP or an email
   * service over HTTPS, not the development sender, which only logs; D-280). Emailed codes need it (D-215): while it is
   * false, an authenticator stands in even under "emailed code only".
   */
  readonly mailAvailable?: boolean;
  /** Requests per minute per client address or session (rate-limit.ts). */
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  /**
   * Counts kept in the database (T-111b, D-236): set in one-request mode,
   * where the per-address limits kept in memory would start empty on every
   * request. The sign-in posts' limits are counted there instead.
   */
  readonly sharedCounts?: SharedCounts;
  /** The limiter's and the warning's clock (tests). */
  readonly clock?: () => number;
  /** Passed to `requestPasswordReset` (tests shorten the background wait). */
  readonly resetOptions?: Pick<
    ResetRequestOptions,
    "backgroundDelayMs" | "lifeSeconds" | "deliveryTimeoutMs"
  >;
  /**
   * How long the answer to "send me a link for a new password" is held, for a
   * server that ends with its answer (one-request mode, S-1410): the link is
   * made and emailed meanwhile, and the answer takes this long for every
   * address, so its time says nothing. Left out, the answer goes at once and
   * the link follows in the background.
   */
  readonly resetHoldMs?: number;
}

const WARNING_INTERVAL_MS = 10 * 60_000;

/** The limiter's windows are a minute long, so a minute is always long enough to wait. */
const RATE_LIMIT_RETRY_SECONDS = 60;

/**
 * Thrown inside a handler when a brake is used up; `guarded` turns it into
 * `429 rate_limited` with `Retry-After`. (A thrown Refusal can't carry a
 * header: an error reply drops everything the handler set, D-058.)
 */
export class RateLimited extends Error {
  readonly retryAfterSeconds = RATE_LIMIT_RETRY_SECONDS;
  constructor() {
    super("rate_limited");
    this.name = "RateLimited";
  }
}

/** Wraps a handler so a used-up brake answers 429 with `Retry-After`. */
function guarded(
  handler: (request: OculusRequest, reply: OculusReply) => Promise<unknown>,
): (request: OculusRequest, reply: OculusReply) => Promise<unknown> {
  return async (request, reply) => {
    try {
      return await handler(request, reply);
    } catch (thrown) {
      if (!(thrown instanceof RateLimited)) throw thrown;
      reply.status(429).header("retry-after", String(thrown.retryAfterSeconds));
      return { error: "rate_limited" };
    }
  };
}

function defaultLog(record: ApiLogRecord): void {
  try {
    process.stderr.write(`${JSON.stringify({ oculus: record })}\n`);
  } catch {
    // Logging can't fail a request.
  }
}

/** True for 127.0.0.0/8, ::1 and IPv4-mapped loopback. */
export function isLoopback(address: string): boolean {
  const v4 = address.startsWith("::ffff:") ? address.slice(7) : address;
  if (isIP(v4) === 4) return v4.startsWith("127.");
  return address === "::1" || address === "0:0:0:0:0:0:0:1";
}

// ---------------------------------------------------------------------------
// Reading the request

/** A JSON object body with only `allowed` keys, each text (at most 1,024 characters) or absent. */
function textBody<K extends string>(
  request: OculusRequest,
  allowed: readonly K[],
): Readonly<Partial<Record<K, string>>> {
  const body = request.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Refusal(400, "bad_body");
  }
  const out: Partial<Record<K, string>> = {};
  for (const key of Object.keys(body)) {
    if (!(allowed as readonly string[]).includes(key)) throw new Refusal(400, "bad_body");
    const value: unknown = (body as Record<string, unknown>)[key];
    if (typeof value !== "string" || value.length > 1024) throw new Refusal(400, "bad_body");
    out[key as K] = value;
  }
  return out;
}

/** An organization ID from the body, if given (400 if malformed). */
function organizationOf(value: string | undefined): OrganizationId | undefined {
  if (value === undefined) return undefined;
  if (!isOrganizationId(value)) throw new Refusal(400, "bad_body");
  return value;
}

// ---------------------------------------------------------------------------
// Answers

/** The fixed codes of a refusal from the second step and its relatives. */
const SECOND_STEP_ANSWERS: Readonly<Record<string, readonly [number, string]>> = {
  no_session: [401, "unauthenticated"],
  invalid_code: [422, "invalid_code"],
  too_many_attempts: [401, "too_many_attempts"],
  enrolment_required: [409, "set_up_required"],
  enrolment_token_required: [403, "set_up_link_required"],
  already_enrolled: [409, "already_set_up"],
  second_step_unavailable: [409, "use_recovery_code"],
  invalid_request: [400, "bad_body"],
  not_permitted: [403, "not_permitted"],
  same_organization: [409, "same_organization"],
  reauthentication_required: [403, "reauthentication_required"],
  // S-442 (D-740): no fresh sign-in at the provider waits for this session.
  provider_not_confirmed: [409, "provider_not_confirmed"],
  // T-104b (D-215): the rule leaves that method out; someone with an
  // authenticator asked for an emailed code; the code couldn't be sent.
  method_not_allowed: [409, "method_not_allowed"],
  not_by_email: [409, "not_by_email"],
  // S-422 (D-414): every reason a "Lost your code?" link can't be used.
  link_not_valid: [403, "link_not_valid"],
  // T-105b (D-216): a code is needed (not a desktop install, or a set-up in use).
  code_required: [409, "code_required"],
  delivery_failed: [503, "mail_failed"],
  // T-104d (D-220): no move to an authenticator started in this session.
  move_not_started: [409, "move_not_started"],
  retry: [503, "retry"],
  timeout: [503, "timeout"],
  database_unavailable: [503, "unavailable"],
  busy: [503, "busy"],
  internal_error: [500, "internal_error"],
};

function fixedAnswer(code: string): Refusal {
  const known = SECOND_STEP_ANSWERS[code];
  return known === undefined ? new Refusal(500, "internal_error") : new Refusal(...known);
}

/** The fixed codes of a refused site unlock or site password change (T-019d2). */
const SITE_ANSWERS: Readonly<Record<string, readonly [number, string]>> = {
  ...SECOND_STEP_ANSWERS,
  unknown_site: [404, "not_found"],
  not_protected: [409, "not_protected"],
  wrong_password: [403, "wrong_password"],
  password_changed: [409, "password_changed"],
  // The stored hash can't be checked any more (S-091): a system manager sets it again.
  password_unusable: [409, "password_unusable"],
};

function siteAnswer(code: string): Refusal {
  const known = SITE_ANSWERS[code];
  return known === undefined ? new Refusal(500, "internal_error") : new Refusal(...known);
}

/** The password rule's own codes (never the password): 422 with the issues. */
const SITE_PASSWORD_RULES = new Set([
  "not_text",
  "invalid_text",
  "too_short",
  "too_long",
  "common_password",
  "context_words",
]);

function sitePasswordRefusal(reply: OculusReply, issues: readonly Issue[]): unknown {
  if (issues.length > 0 && issues.every((i) => SITE_PASSWORD_RULES.has(i.code))) {
    reply.status(422);
    return {
      error: "invalid",
      issues: issues.map((i) => ({ path: ["password"], code: i.code, message: i.message })),
    };
  }
  throw siteAnswer(issues[0]?.code ?? "internal_error");
}

/** A 429 with `Retry-After` and the seconds to wait; nothing about the account. */
function throttled(reply: OculusReply, seconds: number): unknown {
  const wait = Math.min(86_400, Math.max(1, Math.ceil(seconds)));
  reply.status(429).header("retry-after", String(wait));
  return { error: "throttled", retryAfterSeconds: wait };
}

/**
 * The reply to a refused invitation (T-075): fixed codes only. The
 * person's own name and password problems are listed with the rules' own
 * messages (they typed them); nothing else about the account or the
 * invitation is said.
 */
function invitationRefusal(
  reply: OculusReply,
  issues: readonly {
    readonly path: readonly (string | number)[];
    readonly code: string;
    readonly message: string;
  }[],
): unknown {
  const codes = issues.map((i) => i.code);
  if (codes.includes("invalid_invitation")) throw new Refusal(400, "invalid_invitation");
  if (codes.includes("account_exists")) throw new Refusal(409, "account_exists");
  if (codes.includes("already_member")) throw new Refusal(409, "already_member");
  if (
    issues.length > 0 &&
    issues.every((i) => i.path[0] === "password" || i.path[0] === "displayName")
  ) {
    reply.status(422);
    return {
      error: "invalid_form",
      issues: issues.map((i) => ({ path: [...i.path], code: i.code, message: i.message })),
    };
  }
  throw fixedAnswer(codes[0] ?? "internal_error");
}

/** What every screen gets about a full session: never the token. */
function sessionView(session: FullSession, token: string) {
  return {
    userId: session.userId,
    organizationId: session.organizationId,
    systemAdmin: session.systemAdmin,
    expiresAt: session.expiresAt,
    idleExpiresAt: session.idleExpiresAt,
    idleSeconds: session.idleSeconds,
    sessionMarker: sessionMarker(session.sessionId),
    csrfToken: csrfTokenFor(token) ?? null,
  };
}

// ---------------------------------------------------------------------------
// The routes

/** The sign-in, sign-out and password-reset routes, for `buildServer({ routes })`. */
export function signInRoutes(options: SignInApiOptions): OculusRoute[] {
  const { db, keys, service } = options;
  if (typeof options.deliverReset !== "function") {
    throw new TypeError("signInRoutes needs deliverReset (the password reset link's sender).");
  }
  if (
    options.deliverPasswordChanged !== undefined &&
    typeof options.deliverPasswordChanged !== "function"
  ) {
    throw new TypeError("deliverPasswordChanged is a function.");
  }
  if (
    options.deliverTwoStepChanged !== undefined &&
    typeof options.deliverTwoStepChanged !== "function"
  ) {
    throw new TypeError("deliverTwoStepChanged is a function.");
  }
  if (
    options.deliverTwoStepCode !== undefined &&
    typeof options.deliverTwoStepCode !== "function"
  ) {
    throw new TypeError("deliverTwoStepCode is a function.");
  }
  // Emailed codes only when a sender exists and mail really goes out.
  const deliverCode = options.mailAvailable === true ? options.deliverTwoStepCode : undefined;
  const mailAvailable = deliverCode !== undefined;
  for (const name of ["deliverLostCodeLink", "deliverLostCodeReset"] as const) {
    if (options[name] !== undefined && typeof options[name] !== "function") {
      throw new TypeError(`${name} is a function.`);
    }
  }
  // S-422 (D-414): the reset link likewise, only when mail really goes out.
  const deliverLostCode = options.mailAvailable === true ? options.deliverLostCodeLink : undefined;
  const notifyLostCode = options.deliverLostCodeReset ?? (() => Promise.resolve());

  /**
   * Whether the screen of a waiting sign-in offers "Lost your code?" (S-422):
   * mail goes out, the code (or a reset's set-up code) is what is asked
   * for, and the database says the setting is on and there is a set-up.
   */
  async function lostCodeOffered(
    token: string,
    view: { readonly next: string },
    linkRequired: boolean,
  ): Promise<boolean> {
    if (deliverLostCode === undefined) return false;
    if (view.next !== "code" && !(view.next === "set_up" && linkRequired)) return false;
    const { lostCodeLinkOffered } = await import("@oculus/db/on-demand");
    return lostCodeLinkOffered(db, token, { onError: onError("lostCodeLinkOffered") });
  }
  const log = options.log ?? defaultLog;
  const publicOrigins = options.publicOrigins ?? new Map<string, string>();
  const clock = options.clock ?? Date.now;
  const limits = { ...DEFAULT_RATE_LIMITS, ...options.rateLimits };
  const limiter = new SessionRateLimiter(limits, clock);
  const onError = (operation: string) => (error: unknown) => {
    log({ event: "sign_in_error", operation, ...redactedError(error) });
  };
  let lastWarning = -Infinity;

  /**
   * The client address for the throttles. Unreadable (a Unix socket, a
   * proxy header without a trusted proxy giving nothing) refuses the
   * request: every such client would share one counter (D-068).
   */
  function sourceOf(request: OculusRequest): string {
    const ip = request.ip;
    if (typeof ip !== "string" || isIP(ip) === 0) {
      log({ event: "client_address_warning", code: "unreadable" });
      throw new Refusal(503, "client_address_unknown");
    }
    if (options.warnSharedAddress === true && isLoopback(ip)) {
      const now = clock();
      if (now - lastWarning >= WARNING_INTERVAL_MS) {
        lastWarning = now;
        log({ event: "client_address_warning", code: "loopback" });
      }
    }
    return ip;
  }

  /**
   * The per-address limit: on every request made without a full session,
   * and before the session lookup on the others. An IPv6 address is counted
   * by its /64 and, beside it, by its /48 (`credentialsNetwork`, S-060d).
   * The /48 is asked first without counting, so once it is used up its
   * other /64s are refused without a window being kept for each; it is
   * counted only for requests the /64's own limit let through, so one busy
   * /64 can't use up more of its network's minute than its own 60.
   */
  async function limitAddress(source: string): Promise<void> {
    const network = throttleNetworkKey(source);
    const networkKey = network === undefined ? undefined : `network:${network}`;
    const addressKey = `address:${throttleSourceKey(source)}`;
    // One-request mode (T-111b, D-236): counted in the database, so the
    // limits hold across requests; the same buckets, limits and order.
    const shared = options.sharedCounts;
    if (shared !== undefined) {
      const credentials = limits.credentials;
      const networkLimit = limits.credentialsNetwork;
      if (
        networkKey !== undefined &&
        (await shared.atLimit("credentialsNetwork", networkKey, networkLimit, RATE_WINDOW_MS))
      ) {
        throw new RateLimited();
      }
      if (!(await shared.take("credentials", addressKey, credentials, RATE_WINDOW_MS))) {
        throw new RateLimited();
      }
      if (
        networkKey !== undefined &&
        !(await shared.take("credentialsNetwork", networkKey, networkLimit, RATE_WINDOW_MS))
      ) {
        throw new RateLimited();
      }
      return;
    }
    if (networkKey !== undefined && limiter.atLimit(networkKey, "credentialsNetwork")) {
      throw new RateLimited();
    }
    if (!limiter.take(addressKey, "credentials")) {
      throw new RateLimited();
    }
    if (networkKey !== undefined && !limiter.take(networkKey, "credentialsNetwork")) {
      throw new RateLimited();
    }
  }

  /**
   * The sign-in pictures' own per-address limit (S-421): signed-out reads,
   * kept apart from the sign-in posts' `credentials` bucket, counted in the
   * database in one-request mode as those are.
   */
  async function limitPictures(source: string): Promise<void> {
    const key = `address:${throttleSourceKey(source)}`;
    const shared = options.sharedCounts;
    if (shared !== undefined) {
      if (!(await shared.take("signInPictures", key, limits.signInPictures, RATE_WINDOW_MS))) {
        throw new RateLimited();
      }
      return;
    }
    if (!limiter.take(key, "signInPictures")) throw new RateLimited();
  }

  /** The cookie's token; on a post, its CSRF token must come with it (before the database). */
  function cookieToken(request: OculusRequest, post: boolean): string {
    const token = request.cookies[OCULUS_COOKIES.session];
    if (token === undefined) throw new Refusal(401, "unauthenticated");
    if (post && !checkCsrfToken(token, request.headers[CSRF_HEADER])) {
      throw new Refusal(403, "csrf_failed");
    }
    return token;
  }

  /**
   * The full session the cookie names: the per-address limit first (before
   * the database is asked), then the session, then the per-session limit.
   */
  async function fullSessionOf(
    request: OculusRequest,
    post: boolean,
  ): Promise<{ token: string; session: FullSession }> {
    await limitAddress(sourceOf(request));
    const token = cookieToken(request, post);
    const resolved = await resolveSession(db, token, {
      activity: isActivity(request),
      onError: onError("resolveSession"),
    });
    if (!resolved.ok) throw fixedAnswer(resolved.code);
    if (!limiter.take(resolved.session.sessionId, post ? "write" : "read")) {
      throw new RateLimited();
    }
    return { token, session: resolved.session };
  }

  /**
   * Runs an account function that doesn't log for itself: anything it
   * throws is logged as class and SQLSTATE only (never its message, which
   * could carry a bound value) and answered `503 unavailable`.
   */
  async function redacted<T>(operation: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      onError(operation)(error);
      throw new Refusal(503, "unavailable");
    }
  }

  /**
   * After a right code that still needs an organization: 409 with the
   * person's choices by name (they passed the second step; nothing was
   * used up, so the same code is sent again with one of them).
   */
  async function chooseOrganization(reply: OculusReply, token: string): Promise<unknown> {
    const pending = await readPendingSession(db, token, { onError: onError("readPending") });
    if (!pending.ok) throw fixedAnswer(pending.code);
    const choices = await organizationChoices(db, pending.session.userId);
    reply.status(409);
    return { error: "choose_organization", organizations: choices };
  }

  /** The cookie and the reply for a session that has just become full. */
  function signedIn(reply: OculusReply, token: string, session: FullSession) {
    reply.setCookie(OCULUS_COOKIES.session, token);
    return { session: sessionView(session, token) };
  }

  /**
   * Maps a refusal of the code or set-up steps to its reply. A session that
   * has ended (`too_many_attempts`) keeps its cookie: an error reply drops
   * every cookie the handler set (D-058), and the dead token is refused
   * everywhere anyway.
   */
  async function secondStepRefusal(
    reply: OculusReply,
    token: string,
    refusal: { readonly code: string; readonly retryAfterSeconds?: number },
  ): Promise<unknown> {
    if (refusal.code === "choose_organization" || refusal.code === "organization_required") {
      return chooseOrganization(reply, token);
    }
    if (refusal.code === "throttled") return throttled(reply, refusal.retryAfterSeconds ?? 1);
    throw fixedAnswer(refusal.code);
  }

  /**
   * How the code comes and which methods set-up may offer (T-104b, D-215):
   * the method of a set-up in use (with the masked address for email), and
   * the rule's methods given whether mail goes out, never empty.
   */
  function twoStepView(state: {
    readonly next: "code" | "set_up";
    readonly method: "authenticator" | "email" | null;
    readonly sentTo: string | null;
    readonly rule: SecondStepRule;
    readonly passwordOnly: boolean;
    readonly desktop: boolean;
    readonly enrolmentTokenRequired: boolean;
    readonly systemManager: boolean;
  }) {
    // S-309 (D-342): `password` when the sign-in rule allows the password
    // alone and the person has no set-up: the sign-in completes without a
    // code (`POST /api/sign-in/password`, or at once in `POST /api/sign-in`).
    const next =
      options.desktop === true && state.desktop
        ? ("desktop" as const)
        : state.passwordOnly
          ? ("password" as const)
          : state.next;
    const methods = allowedSecondStepMethods(state.rule, mailAvailable);
    return {
      // T-105b (D-216): the desktop launcher signs in without a code someone
      // with no set-up, on a database with the owner's mark.
      next,
      method: state.method,
      sentTo: state.sentTo,
      methods,
      // T-104d (D-220): signing in by one last emailed code (or a recovery
      // code), then setting up an authenticator, as the rule no longer
      // allows emailed codes.
      moveToAuthenticator:
        state.next === "code" &&
        state.method === "email" &&
        !methods.includes("email") &&
        // S-309: under a rule with no authenticator (password only, say)
        // nobody is moved to one.
        methods.includes("authenticator"),
      // S-163 (John, 2026-12-01 14:15 CT): a system manager choosing how to
      // sign in is warned that emailed codes are weaker. Said only at
      // set-up, when email is offered, and never while a reset's emailed
      // set-up code is still needed: someone who has only the password of
      // an account set up (or reset) learns nothing about its rights. After
      // a reset the warning comes with the set-up by email (below), once
      // that code has been accepted.
      emailWarning:
        next === "set_up" &&
        !state.enrolmentTokenRequired &&
        state.systemManager &&
        methods.includes("email"),
    };
  }

  const desktopOpens = options.desktop === true && options.desktopOpens === true;
  const noAccount = desktopOpens && options.desktopNoAccount === true;

  const routes: OculusRoute[] = [
    {
      method: "POST",
      path: "/api/sign-in",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const body = textBody(request, ["email", "password"]);
        await limitAddress(source);
        if (body.email === undefined || body.password === undefined) {
          throw new Refusal(400, "bad_body");
        }
        const label = clientLabel(request.headers["user-agent"]);
        const started = await beginSession(
          db,
          {
            email: body.email,
            password: body.password,
            source,
            ...(label === undefined ? {} : { clientLabel: label }),
          },
          { onError: onError("beginSession") },
        );
        if (!started.ok) {
          // One reply for a wrong password, an unknown address, a disabled
          // account and one without an organization (D-068).
          if (started.code === "invalid_credentials") {
            throw new Refusal(401, "invalid_credentials");
          }
          if (started.code === "throttled") return throttled(reply, started.retryAfterSeconds);
          throw fixedAnswer(started.code);
        }
        // A session this browser held before is ended: one sign-in, one session.
        const previous = request.cookies[OCULUS_COOKIES.session];
        if (previous !== undefined && previous !== started.token) {
          await endSession(db, previous, { onError: onError("endSession") });
        }
        let state = await pendingSignInState(db, started.token, {
          onError: onError("pendingState"),
        });
        if (!state.ok) throw fixedAnswer(state.code);
        if (state.passwordOnly && !(options.desktop === true && state.desktop)) {
          // S-309 (D-342): the sign-in rule allows the password alone and
          // this person has no set-up, so the session becomes full now (the
          // database checks the rule and the set-up again). A choice of
          // organization, or anything else, is left to the code screen,
          // which asks `POST /api/sign-in/password`.
          const done = await completePasswordOnlySignIn(
            db,
            started.token,
            { source },
            { onError: onError("completePasswordOnlySignIn") },
          );
          if (done.ok) return { next: "signed_in", ...signedIn(reply, done.token, done.session) };
          state = await pendingSignInState(db, started.token, {
            onError: onError("pendingState"),
          });
          if (!state.ok) throw fixedAnswer(state.code);
        }
        reply.setCookie(OCULUS_COOKIES.session, started.token);
        const view = twoStepView(state);
        return {
          expiresAt: state.expiresAt,
          setUpLinkRequired: state.enrolmentTokenRequired,
          ...view,
          lostCode: await lostCodeOffered(started.token, view, state.enrolmentTokenRequired),
          csrfToken: csrfTokenFor(started.token) ?? null,
        };
      },
    },
    {
      method: "GET",
      path: "/api/sign-in/pending",
      handler: async (request) => {
        await limitAddress(sourceOf(request));
        const token = cookieToken(request, false);
        const state = await pendingSignInState(db, token, { onError: onError("pendingState") });
        if (!state.ok) throw fixedAnswer(state.code);
        const view = twoStepView(state);
        return {
          expiresAt: state.expiresAt,
          setUpLinkRequired: state.enrolmentTokenRequired,
          ...view,
          lostCode: await lostCodeOffered(token, view, state.enrolmentTokenRequired),
          csrfToken: csrfTokenFor(token) ?? null,
        };
      },
    },
    {
      // S-422 (D-414): "Lost your code?" from a sign-in waiting for its
      // second step. The link goes to the account's own address only; the
      // reply is the same whether or not one went (too soon, too many, the
      // setting off, nothing to reset).
      method: "POST",
      path: "/api/sign-in/lost-code",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        textBody(request, []);
        await limitAddress(source);
        if (deliverLostCode === undefined) throw fixedAnswer("method_not_allowed");
        const { requestLostCodeLink } = await import("@oculus/db/on-demand");
        const asked = await requestLostCodeLink(db, token, deliverLostCode, {
          onError: onError("requestLostCodeLink"),
        });
        if (!asked.ok) return secondStepRefusal(reply, token, asked);
        return { asked: true };
      },
    },
    {
      // S-422 (D-414): the link opened, in the browser whose sign-in waits
      // for its second step: the set-up is revoked and a new one starts,
      // presenting the link's own token as the set-up code. One answer for
      // every reason a link can't be used.
      method: "POST",
      path: "/api/sign-in/lost-code/use",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        const body = textBody(request, ["link"]);
        await limitAddress(source);
        if (body.link === undefined) throw new Refusal(400, "bad_body");
        const { useLostCodeLink } = await import("@oculus/db/on-demand");
        const used = await useLostCodeLink(db, token, body.link, notifyLostCode, {
          onError: onError("useLostCodeLink"),
        });
        if (!used.ok) return secondStepRefusal(reply, token, used);
        return { setUpBy: used.setUpBy };
      },
    },
    {
      method: "POST",
      path: "/api/sign-in/code",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        const body = textBody(request, ["code", "recoveryCode", "organizationId"]);
        await limitAddress(source);
        if ((body.code === undefined) === (body.recoveryCode === undefined)) {
          throw new Refusal(400, "bad_body");
        }
        const organizationId = organizationOf(body.organizationId);
        const done = await completeSecondStep(
          db,
          keys,
          token,
          {
            source,
            ...(body.code === undefined ? {} : { code: body.code }),
            ...(body.recoveryCode === undefined ? {} : { recoveryCode: body.recoveryCode }),
            ...(organizationId === undefined ? {} : { organizationId }),
          },
          { onError: onError("completeSecondStep") },
        );
        if (done.ok) return signedIn(reply, done.token, done.session);
        return secondStepRefusal(reply, token, done);
      },
    },
    {
      method: "POST",
      path: "/api/sign-in/set-up",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        const body = textBody(request, ["setUpLink", "method"]);
        await limitAddress(source);
        const method = body.method ?? "authenticator";
        if (method !== "authenticator" && method !== "email") throw new Refusal(400, "bad_body");
        if (method === "email") {
          // T-104b (D-215): a first code to the account's own address.
          if (deliverCode === undefined) throw fixedAnswer("method_not_allowed");
          const sent = await startEmailEnrolment(db, token, deliverCode, {
            onError: onError("startEmailEnrolment"),
            ...(body.setUpLink === undefined ? {} : { enrolmentToken: body.setUpLink }),
          });
          if (!sent.ok) return secondStepRefusal(reply, token, sent);
          // S-163: the set-up is theirs now (any reset's set-up code was
          // accepted), so a system manager is warned here too.
          const now = await pendingSignInState(db, token, { onError: onError("pendingState") });
          return {
            method: "email",
            sentTo: sent.sentTo,
            expiresAt: sent.expiresAt,
            emailWarning: now.ok && now.systemManager,
          };
        }
        const started = await startEnrolment(db, keys, token, {
          onError: onError("startEnrolment"),
          mailAvailable,
          ...(options.issuer === undefined ? {} : { issuer: options.issuer }),
          ...(body.setUpLink === undefined ? {} : { enrolmentToken: body.setUpLink }),
        });
        if (!started.ok) return secondStepRefusal(reply, token, started);
        // Shown once, to the person who typed the password, never stored or logged.
        return { secret: started.secret, otpauthUri: started.otpauthUri };
      },
    },
    {
      method: "POST",
      path: "/api/sign-in/set-up/confirm",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        const body = textBody(request, ["code", "organizationId"]);
        await limitAddress(source);
        if (body.code === undefined) throw new Refusal(400, "bad_body");
        const organizationId = organizationOf(body.organizationId);
        const done = await confirmEnrolment(
          db,
          keys,
          token,
          {
            code: body.code,
            source,
            ...(organizationId === undefined ? {} : { organizationId }),
          },
          { onError: onError("confirmEnrolment") },
        );
        if (!done.ok) return secondStepRefusal(reply, token, done);
        // The recovery codes are shown once, here, and stored only hashed.
        return { ...signedIn(reply, done.token, done.session), recoveryCodes: done.recoveryCodes };
      },
    },
    {
      // T-105b (D-216): signing in without a second step, from the desktop
      // launcher only, for someone with no set-up, on a database carrying
      // the owner's desktop mark (the database checks both again).
      method: "POST",
      path: "/api/sign-in/desktop",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        if (options.desktop !== true) throw new Refusal(404, "not_found");
        const token = cookieToken(request, true);
        const body = textBody(request, ["organizationId"]);
        await limitAddress(source);
        const organizationId = organizationOf(body.organizationId);
        const done = await completeDesktopSignIn(
          db,
          token,
          { source, ...(organizationId === undefined ? {} : { organizationId }) },
          { onError: onError("completeDesktopSignIn") },
        );
        if (done.ok) return signedIn(reply, done.token, done.session);
        return secondStepRefusal(reply, token, done);
      },
    },
    {
      // S-3760 (D-1510): no sign-in at all on this computer, in its own
      // window or any browser on it. The launcher's server listens on
      // 127.0.0.1 only, and a post from another site is refused before this.
      method: "POST",
      path: "/api/sign-in/desktop/open",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        if (!desktopOpens) throw new Refusal(404, "not_found");
        textBody(request, []);
        await limitAddress(source);
        const label = clientLabel(request.headers["user-agent"]);
        const { openDesktop } = await import("@oculus/db/on-demand");
        const done = await openDesktop(
          db,
          { source, ...(label === undefined ? {} : { clientLabel: label }) },
          { onError: onError("openDesktop") },
        );
        if (done.ok) return signedIn(reply, done.token, done.session);
        if (done.code === "sign_in_needed") throw new Refusal(409, "sign_in_needed");
        throw fixedAnswer(done.code);
      },
    },
    {
      // S-309 (D-342): signing in with the password alone, for someone with
      // no set-up while the sign-in rule allows it (the database checks
      // both again), with the organization chosen if one must be.
      method: "POST",
      path: "/api/sign-in/password",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        const body = textBody(request, ["organizationId"]);
        await limitAddress(source);
        const organizationId = organizationOf(body.organizationId);
        const done = await completePasswordOnlySignIn(
          db,
          token,
          { source, ...(organizationId === undefined ? {} : { organizationId }) },
          { onError: onError("completePasswordOnlySignIn") },
        );
        if (done.ok) return signedIn(reply, done.token, done.session);
        return secondStepRefusal(reply, token, done);
      },
    },
    {
      // T-104b (D-215): a new emailed code for the sign-in waiting for its
      // second step (30 seconds apart, 5 a sign-in, 10 a person an hour).
      method: "POST",
      path: "/api/sign-in/send-code",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const token = cookieToken(request, true);
        textBody(request, []);
        await limitAddress(source);
        if (deliverCode === undefined) throw fixedAnswer("method_not_allowed");
        const sent = await sendSecondStepCode(db, token, "sign_in", deliverCode, {
          onError: onError("sendSecondStepCode"),
        });
        if (!sent.ok) return secondStepRefusal(reply, token, sent);
        return { sentTo: sent.sentTo, expiresAt: sent.expiresAt };
      },
    },
    {
      // T-104b (D-215): an emailed code for a signed-in person's own change:
      // re-entering the password (`reauth`), new recovery codes, or a system
      // manager's reset of someone's two-step sign-in (`admin_reset`).
      method: "POST",
      path: "/api/two-step/send-code",
      handler: async (request, reply) => {
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["purpose"]);
        const purpose = body.purpose;
        if (
          purpose !== "reauth" &&
          purpose !== "recovery_codes" &&
          purpose !== "admin_reset" &&
          purpose !== "move"
        ) {
          throw new Refusal(400, "bad_body");
        }
        if (deliverCode === undefined) throw fixedAnswer("method_not_allowed");
        const sent = await sendSecondStepCode(db, token, purpose, deliverCode, {
          onError: onError("sendSecondStepCode"),
        });
        if (!sent.ok) return secondStepRefusal(reply, token, sent);
        return { sentTo: sent.sentTo, expiresAt: sent.expiresAt };
      },
    },
    {
      // T-104d (D-220): the signed-in person's own two-step sign-in: how it
      // works, recovery codes left, and whether the rule offers or requires
      // moving from emailed codes to an authenticator app.
      method: "GET",
      path: "/api/two-step",
      handler: async (request) => {
        const { token, session } = await fullSessionOf(request, false);
        const status = await secondFactorStatus(db, token, {
          onError: onError("secondFactorStatus"),
        });
        if (!status.ok) throw fixedAnswer(status.code);
        const move = await redacted("authenticatorMoveFor", () =>
          authenticatorMoveFor(db, session.userId, mailAvailable),
        );
        // S-318: what may be set up from here, for someone with none in use.
        const setUp = await redacted("accountEnrolmentMethods", () =>
          accountEnrolmentMethods(db, session.userId, mailAvailable),
        );
        // S-390: after a reset, the set-up code from the link is asked for.
        const setUpLinkRequired =
          setUp.length > 0 &&
          (await redacted("accountEnrolmentLinkRequired", () =>
            accountEnrolmentLinkRequired(db, session.userId),
          ));
        return {
          method: status.method,
          enrolledAt: status.enrolledAt,
          recoveryCodesLeft: status.recoveryCodesLeft,
          move,
          setUp,
          setUpLinkRequired,
        };
      },
    },
    {
      // T-104d (D-220): starts moving from emailed codes to an authenticator
      // app: a new secret, shown once, beside the emailed codes, which keep
      // working until it is confirmed. Needs the password and a code entered
      // in the last 10 minutes (`403 reauthentication_required` otherwise).
      method: "POST",
      path: "/api/two-step/move",
      credentials: true,
      handler: async (request, reply) => {
        const { token } = await fullSessionOf(request, true);
        textBody(request, []);
        const started = await startAuthenticatorMove(db, keys, token, {
          onError: onError("startAuthenticatorMove"),
          mailAvailable,
          ...(options.issuer === undefined ? {} : { issuer: options.issuer }),
        });
        if (!started.ok) return secondStepRefusal(reply, token, started);
        // Shown once, to the person in their own session, never stored or logged.
        return { secret: started.secret, otpauthUri: started.otpauthUri };
      },
    },
    {
      // T-104d (D-220): a code from the new app finishes the move in one
      // transaction: the app in use, emailed codes stopped, new recovery
      // codes (shown once, here), every other session of the person ended.
      method: "POST",
      path: "/api/two-step/move/confirm",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["code", "emailCode", "recoveryCode"]);
        // The new app's code and exactly one of the person's emailed code
        // (sent for this move) or a recovery code: a session cookie alone
        // doesn't replace anyone's two-step sign-in (the review).
        if (
          body.code === undefined ||
          (body.emailCode === undefined) === (body.recoveryCode === undefined)
        ) {
          throw new Refusal(400, "bad_body");
        }
        const done = await confirmAuthenticatorMove(
          db,
          keys,
          token,
          {
            code: body.code,
            source,
            ...(body.emailCode === undefined ? {} : { emailCode: body.emailCode }),
            ...(body.recoveryCode === undefined ? {} : { recoveryCode: body.recoveryCode }),
          },
          { onError: onError("confirmAuthenticatorMove") },
        );
        if (!done.ok) return secondStepRefusal(reply, token, done);
        // The notice, after the commit, never awaited and never with a code.
        if (options.deliverTwoStepChanged !== undefined && done.email !== "") {
          options
            .deliverTwoStepChanged({ email: done.email, changedAt: new Date().toISOString() })
            .catch(() => undefined);
        }
        return { recoveryCodes: done.recoveryCodes, ended: done.ended };
      },
    },
    {
      // S-318 (D-380): setting up two-step sign-in from a signed-in account,
      // for someone with none in use (with Password only ticked nobody is
      // asked at sign-in): `authenticator` gives the new secret, shown once;
      // `email` sends a first code to the account's own address (ask again
      // to send another). Needs the password entered in the last 10 minutes
      // (`403 reauthentication_required` otherwise).
      method: "POST",
      path: "/api/two-step/set-up",
      credentials: true,
      handler: async (request, reply) => {
        const { token } = await fullSessionOf(request, true);
        // S-390: after a system manager's reset, the set-up code from the
        // link sent to the person (checked here and in the database).
        const body = textBody(request, ["method", "setUpLink"]);
        const link = body.setUpLink === undefined ? {} : { enrolmentToken: body.setUpLink };
        if (body.method === "authenticator") {
          const started = await startAccountEnrolment(db, keys, token, {
            onError: onError("startAccountEnrolment"),
            mailAvailable,
            ...(options.issuer === undefined ? {} : { issuer: options.issuer }),
            ...link,
          });
          if (!started.ok) return secondStepRefusal(reply, token, started);
          // Shown once, to the person in their own session, never stored or logged.
          return {
            method: "authenticator",
            secret: started.secret,
            otpauthUri: started.otpauthUri,
          };
        }
        if (body.method !== "email") throw new Refusal(400, "bad_body");
        if (deliverCode === undefined || !mailAvailable) throw fixedAnswer("method_not_allowed");
        const sent = await startAccountEmailEnrolment(db, token, deliverCode, {
          onError: onError("startAccountEmailEnrolment"),
          ...link,
        });
        if (!sent.ok) return secondStepRefusal(reply, token, sent);
        return { method: "email", sentTo: sent.sentTo, expiresAt: sent.expiresAt };
      },
    },
    {
      // S-318 (D-380): the code from the app, or the emailed code, finishes
      // it: the set-up in use, 10 recovery codes (shown once, here), every
      // other session of the person ended; this one stays.
      method: "POST",
      path: "/api/two-step/set-up/confirm",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["code"]);
        if (body.code === undefined) throw new Refusal(400, "bad_body");
        const done = await confirmAccountEnrolment(
          db,
          keys,
          token,
          { code: body.code, source },
          { onError: onError("confirmAccountEnrolment") },
        );
        if (!done.ok) return secondStepRefusal(reply, token, done);
        // The notice, after the commit, never awaited and never with a code.
        if (options.deliverTwoStepChanged !== undefined && done.email !== "") {
          options
            .deliverTwoStepChanged({
              email: done.email,
              changedAt: new Date().toISOString(),
              change: "set_up",
            })
            .catch(() => undefined);
        }
        return { recoveryCodes: done.recoveryCodes, method: done.method, ended: done.ended };
      },
    },
    // The sign-in screens' pictures from the collection (T-124k, D-409):
    // for anyone, since the screens are seen before signing in; only what
    // the public may see of each chosen asset (sign-in-pictures.ts).
    {
      method: "GET",
      path: "/api/sign-in-pictures",
      handler: async (request) => {
        const pictureOptions = options.signInPictures;
        if (pictureOptions === undefined) return { pictures: [] };
        await limitPictures(sourceOf(request));
        try {
          const { shownSignInPictures } = await import("./sign-in-pictures.js");
          return { pictures: await shownSignInPictures(db, pictureOptions) };
        } catch (error) {
          // The screens then show the falling icons.
          log({ event: "sign_in_error", operation: "signInPictures", ...redactedError(error) });
          return { pictures: [] };
        }
      },
    },
    {
      method: "GET",
      path: "/api/sign-in-pictures/:recordId/:fileId",
      handler: async (request) => {
        const pictureOptions = options.signInPictures;
        if (pictureOptions === undefined) throw new Refusal(404, "not_found");
        await limitPictures(sourceOf(request));
        const { signInPictureReply } = await import("./sign-in-pictures.js");
        const reply = await signInPictureReply(db, pictureOptions, {
          recordId: request.params.recordId ?? "",
          fileId: request.params.fileId ?? "",
        });
        if (reply === "busy") throw new Refusal(503, "busy");
        if (reply === undefined) throw new Refusal(404, "not_found");
        return reply;
      },
    },
    {
      method: "POST",
      path: "/api/sign-out",
      handler: async (request, reply) => {
        await limitAddress(sourceOf(request));
        const token = request.cookies[OCULUS_COOKIES.session];
        // Without a session there is nothing to protect: just clear the cookie.
        if (token === undefined) {
          reply.clearCookie(OCULUS_COOKIES.session);
          return { signedOut: true };
        }
        cookieToken(request, true);
        const ended = await endSession(db, token, { onError: onError("endSession") });
        if (!ended.ok) throw fixedAnswer(ended.code);
        reply.clearCookie(OCULUS_COOKIES.session);
        return { signedOut: true };
      },
    },
    {
      method: "POST",
      path: "/api/sign-out/others",
      handler: async (request) => {
        const { token } = await fullSessionOf(request, true);
        const ended = await endOtherSessions(db, token, { onError: onError("endOtherSessions") });
        if (!ended.ok) throw fixedAnswer(ended.code);
        return { ended: ended.ended };
      },
    },
    {
      // Entering the password and a code again before a sensitive change
      // (D-069, D-077; T-048's people changes): a new token in the cookie,
      // its CSRF token in the reply. A wrong password is 403, not 401: the
      // session is still alive.
      method: "POST",
      path: "/api/reauthenticate",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["password", "code", "recoveryCode", "with"]);
        // `with: "provider"` (S-442, D-740): the person just signed in again
        // with the provider this session began with, in place of the
        // password; Oculus's own code is always needed then.
        const byProvider = body.with === "provider";
        // `with: "yes"` (S-3790): set up without an account; a yes is all there is to ask for.
        const byYes = noAccount && body.with === "yes";
        if (body.with !== undefined && !byProvider && !byYes) throw new Refusal(400, "bad_body");
        // No code at all: the desktop's (T-105b, D-216), or the password
        // alone's while the sign-in rule allows it (S-309, D-342); the
        // database still asks for one unless one of those holds and the
        // person has no set-up (400 `bad_body` when neither does).
        if (
          (body.password === undefined) !== (byProvider || byYes) ||
          (body.code !== undefined && body.recoveryCode !== undefined)
        ) {
          throw new Refusal(400, "bad_body");
        }
        const done = await reauthenticate(
          db,
          keys,
          token,
          {
            ...(body.password !== undefined
              ? { password: body.password }
              : byYes
                ? { thisComputer: true }
                : { provider: true }),
            source,
            ...(body.code === undefined ? {} : { code: body.code }),
            ...(body.recoveryCode === undefined ? {} : { recoveryCode: body.recoveryCode }),
          },
          // Only the launcher's server skips a code on a desktop install.
          { onError: onError("reauthenticate"), serverInstall: options.desktop !== true },
        );
        if (!done.ok) {
          if (done.code === "invalid_credentials") throw new Refusal(403, "invalid_credentials");
          if (done.code === "throttled") {
            return throttled(reply, "retryAfterSeconds" in done ? done.retryAfterSeconds : 1);
          }
          throw fixedAnswer(done.code);
        }
        return signedIn(reply, done.token, done.session);
      },
    },
    // Site passwords (T-019d2, D-052, D-128). Unlocking: the site's
    // password typed by someone who may open the site, an 8 KiB credentials
    // post; the right one gives the session a new token (the cookie) and
    // its CSRF token (the reply), as re-entering the password does. A wrong
    // one is 403 (the session is still alive), a wait 429 with Retry-After.
    // A site the person can't open, another organization's and none are
    // the same 404.
    {
      method: "POST",
      path: "/api/sites/:id/unlock",
      credentials: true,
      handler: async (request, reply) => {
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["password"]);
        if (body.password === undefined) throw new Refusal(400, "bad_body");
        const done = await unlockSite(
          db,
          token,
          { siteId: request.params.id ?? "", password: body.password },
          { onError: onError("unlockSite") },
        );
        if (!done.ok) {
          if (done.code === "throttled") {
            return throttled(reply, "retryAfterSeconds" in done ? done.retryAfterSeconds : 1);
          }
          throw siteAnswer(done.code);
        }
        return signedIn(reply, done.token, done.session);
      },
    },
    {
      // The organization's sites this session hasn't unlocked (none for a
      // system manager, whom site passwords don't limit): for the site
      // selector to ask for the password before opening one.
      method: "GET",
      path: "/api/site-locks",
      handler: async (request) => {
        const { session } = await fullSessionOf(request, false);
        if (session.systemAdmin) return { locked: [] };
        const locked = await redacted("lockedSites", () =>
          lockedSites(db, session.sessionId, session.organizationId),
        );
        return { locked };
      },
    },
    {
      // Whether a site of the session's organization has a password, its
      // version, and how the stored hash stands against today's settings
      // (`stored`, S-091; never the password or its hash): system managers only.
      method: "GET",
      path: "/api/sites/:id/password",
      handler: async (request) => {
        const { session } = await fullSessionOf(request, false);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const siteId = request.params.id ?? "";
        if (!isSiteId(siteId)) throw new Refusal(404, "not_found");
        const found = await redacted("readSiteProtection", () =>
          readSiteProtection(db, session.organizationId, siteId),
        );
        if (found === undefined) throw new Refusal(404, "not_found");
        return found;
      },
    },
    {
      // Setting or changing a site's password (a system manager who entered
      // their own password in the last 10 minutes): 422 with the rule's
      // issues for one that's too short or made of the site's own words.
      method: "PUT",
      path: "/api/sites/:id/password",
      credentials: true,
      handler: async (request, reply) => {
        const { token, session } = await fullSessionOf(request, true);
        const body = textBody(request, ["password"]);
        if (body.password === undefined) throw new Refusal(400, "bad_body");
        const siteId = request.params.id ?? "";
        if (!isSiteId(siteId)) throw new Refusal(404, "not_found");
        const done = await setSitePassword(
          db,
          token,
          { organizationId: session.organizationId, siteId, password: body.password },
          { onError: onError("setSitePassword") },
        );
        if (!done.ok) return sitePasswordRefusal(reply, done.issues);
        return { protected: true, version: done.value.version };
      },
    },
    {
      // Removing it (the same rule): every unlock ends; 409 if it has none.
      method: "DELETE",
      path: "/api/sites/:id/password",
      handler: async (request, reply) => {
        const { token, session } = await fullSessionOf(request, true);
        const siteId = request.params.id ?? "";
        if (!isSiteId(siteId)) throw new Refusal(404, "not_found");
        const done = await removeSitePassword(
          db,
          token,
          { organizationId: session.organizationId, siteId },
          { onError: onError("removeSitePassword") },
        );
        if (!done.ok) return sitePasswordRefusal(reply, done.issues);
        return { protected: false, version: done.value.version };
      },
    },
    {
      method: "POST",
      path: "/api/organization",
      handler: async (request, reply) => {
        const { token } = await fullSessionOf(request, true);
        const body = textBody(request, ["organizationId"]);
        if (body.organizationId === undefined) throw new Refusal(400, "bad_body");
        // Another organization is a new session with a new token (D-019, D-069).
        const switched = await switchOrganization(db, token, body.organizationId, {
          onError: onError("switchOrganization"),
        });
        if (!switched.ok) throw fixedAnswer(switched.code);
        return signedIn(reply, switched.token, switched.session);
      },
    },
    {
      // A person's own language in the admin (T-139a4, D-406): one Oculus
      // has a catalog for, or null to follow the browser. Only their own.
      method: "PUT",
      path: "/api/me/language",
      // A small body: the 8 KiB limit.
      credentials: true,
      handler: async (request, reply) => {
        const { session } = await fullSessionOf(request, true);
        const body = request.body;
        if (
          typeof body !== "object" ||
          body === null ||
          Array.isArray(body) ||
          Object.keys(body).length !== 1 ||
          !Object.hasOwn(body, "language")
        ) {
          throw new Refusal(400, "bad_body");
        }
        const asked = (body as { language?: unknown }).language;
        let language: string | null = null;
        if (asked !== null) {
          // Loaded only here: one-request start-up's budget (D-387).
          const { CATALOG_LANGUAGES, TRANSLATED_LANGUAGES, languageTag } =
            await import("@oculus/core/i18n");
          const offered =
            options.draftLanguages === true
              ? [...new Set([...CATALOG_LANGUAGES, ...TRANSLATED_LANGUAGES])]
              : CATALOG_LANGUAGES;
          const tag = languageTag(asked);
          if (tag === undefined || tag !== asked || !offered.includes(tag)) {
            reply.status(422);
            return {
              error: "invalid",
              issues: [
                issue(
                  ["language"],
                  "unknown_language",
                  `The language is one of: ${offered.join(", ")}, or null to follow the browser.`,
                ),
              ],
            };
          }
          language = tag;
        }
        const saved = await redacted("savePersonLanguage", () =>
          savePersonLanguage(db, session.userId, language),
        );
        if (!saved) throw new Refusal(401, "unauthenticated");
        return { language };
      },
    },
    {
      method: "GET",
      path: "/api/me",
      handler: async (request) => {
        const { token, session } = await fullSessionOf(request, false);
        const person = await readSignedInPerson(db, session.userId);
        if (person === undefined) throw new Refusal(401, "unauthenticated");
        const sites = await service.listMySites({
          organizationId: session.organizationId,
          actor: `user:${session.userId}`,
        });
        if (!sites.ok) throw new Refusal(503, "unavailable");
        const named = sites.value.find((s) => s.organizationId === session.organizationId);
        const organization =
          named === undefined ? await readOrganization(db, session.organizationId) : undefined;
        // T-104d (D-220): the admin takes someone who must move from emailed
        // codes to an authenticator to that set-up before anything else.
        const twoStepMove = await redacted("authenticatorMoveFor", () =>
          authenticatorMoveFor(db, session.userId, mailAvailable),
        );
        // S-309 (D-342): someone who signs in with the password alone just
        // now re-enters only the password for a sensitive change.
        const passwordOnly = await redacted("passwordOnlyFor", () =>
          // Never from the desktop mark: the people routes don't skip a
          // code for it (the re-entry form still leaves the code optional).
          passwordOnlyFor(db, session.userId),
        );
        // S-318 (D-380): the methods someone with no set-up may set up from
        // their account (with Password only ticked nobody is asked at sign-in).
        const twoStepSetUp = await redacted("accountEnrolmentMethods", () =>
          accountEnrolmentMethods(db, session.userId, mailAvailable),
        );
        // S-390: after a system manager's reset, the set-up from the account
        // asks for the set-up code from the link sent to the person.
        const twoStepSetUpLinkRequired =
          twoStepSetUp.length > 0 &&
          (await redacted("accountEnrolmentLinkRequired", () =>
            accountEnrolmentLinkRequired(db, session.userId),
          ));
        // T-189b (D-534): system managers are offered "Check my setup" until
        // one of them finishes it.
        const setupUnfinished =
          session.systemAdmin &&
          (await redacted("organizationSetupUnfinished", () =>
            organizationSetupUnfinished(db, session.organizationId),
          ));
        // Their own profile (S-3170): the photo beside their name, and whether
        // they still have to be asked for one.
        const profile = await redacted("readStaffProfile", async () =>
          (await import("@oculus/db/on-demand")).readStaffProfile(
            db,
            session.organizationId,
            session.userId,
          ),
        );
        return {
          ...sessionView(session, token),
          setupUnfinished,
          photo: profile?.photoMark ?? null,
          profileToDo: profile === undefined,
          displayName: person.displayName,
          email: person.email,
          // Their own language in the admin, or null to follow the browser (T-139a4, D-406).
          language: person.language,
          ...(options.draftLanguages === true ? { draftLanguages: true } : {}),
          // D-077's wrong-code alerts of the last 30 days (D-085): a trace on
          // screen even when the email was lost.
          secondStepAlerts: {
            recent: person.secondStepAlerts.recent,
            lastAt: person.secondStepAlerts.lastAt,
          },
          organizationName:
            named?.organizationName ?? (organization?.ok === true ? organization.value.name : ""),
          twoStepMove,
          twoStepSetUp,
          twoStepSetUpLinkRequired,
          passwordOnly,
          ...(noAccount ? { noPassword: true } : {}),
          // The desktop launcher opens public sites itself (T-071, D-109).
          ...(options.desktopOpensPublicSites === true
            ? { opensPublicSites: "desktop" as const }
            : {}),
          // Each site's public address, or null (T-070, D-109): only the
          // sites listMySites gives this person, only origins checked at startup.
          sites: sites.value.map((site) => ({
            ...site,
            publicOrigin:
              publicOrigins.get(publicOriginKey(site.organizationId, site.siteId)) ?? null,
          })),
        };
      },
    },
    {
      // Accepting an invitation as a new person (T-075, D-068): the token
      // from the link's fragment, the invitee's own address, a name and a
      // password. Every reason the link can't be used is one reply
      // (`invalid_invitation`); only a complete, valid form learns that the
      // address already has an account (`account_exists`: sign in, then
      // use the link again). The new account is then signed in with the
      // password just chosen, so the next screen is setting up two-step
      // sign-in (D-052), exactly as after `POST /api/sign-in`. The
      // database is asked nothing about an address until the token, the
      // address and the invitation all match, and passwords are hashed
      // only then: a guessed token costs one indexed lookup, under the
      // per-address limit every sign-in post shares.
      method: "POST",
      path: "/api/invitation/accept",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const body = textBody(request, ["token", "email", "displayName", "password"]);
        await limitAddress(source);
        const { token, email, displayName, password } = body;
        if (
          token === undefined ||
          email === undefined ||
          displayName === undefined ||
          password === undefined
        ) {
          throw new Refusal(400, "bad_body");
        }
        const accepted = await redacted("acceptInvitation", () =>
          acceptInvitation(db, { token, email, displayName, password }),
        );
        if (!accepted.ok) return invitationRefusal(reply, accepted.issues);
        const label = clientLabel(request.headers["user-agent"]);
        const started = await beginSession(
          db,
          {
            email,
            password,
            source,
            organizationId: accepted.value.organizationId,
            ...(label === undefined ? {} : { clientLabel: label }),
          },
          { onError: onError("beginSession") },
        );
        reply.status(201);
        // The account exists now; if signing it in fails (a full password
        // queue, a throttle reached meanwhile), the person signs in from the
        // Login screen. The cookie is written only once the waiting
        // session's state has been read.
        if (!started.ok) return { joined: true, signedIn: false };
        const state = await pendingSignInState(db, started.token, {
          onError: onError("pendingState"),
        });
        if (!state.ok) {
          await endSession(db, started.token, { onError: onError("endSession") });
          return { joined: true, signedIn: false };
        }
        const previous = request.cookies[OCULUS_COOKIES.session];
        if (previous !== undefined && previous !== started.token) {
          await endSession(db, previous, { onError: onError("endSession") });
        }
        reply.setCookie(OCULUS_COOKIES.session, started.token);
        return {
          joined: true,
          signedIn: true,
          expiresAt: state.expiresAt,
          setUpLinkRequired: state.enrolmentTokenRequired,
          ...twoStepView(state),
          csrfToken: csrfTokenFor(started.token) ?? null,
        };
      },
    },
    {
      // Accepting an invitation with the account one is signed in with
      // (T-075): the person comes from the full session, never the body
      // (D-068). The invitation must be for that account's address.
      method: "POST",
      path: "/api/invitation/accept-signed-in",
      handler: async (request, reply) => {
        const { session } = await fullSessionOf(request, true);
        const body = textBody(request, ["token"]);
        const token = body.token;
        if (token === undefined) throw new Refusal(400, "bad_body");
        const accepted = await redacted("acceptInvitationForUser", () =>
          acceptInvitationForUser(db, { token, userId: session.userId }),
        );
        if (!accepted.ok) return invitationRefusal(reply, accepted.issues);
        const named = await readOrganization(db, accepted.value.organizationId);
        reply.status(201);
        return {
          joined: true,
          organizationId: accepted.value.organizationId,
          organizationName: named?.ok === true ? named.value.name : "",
        };
      },
    },
    {
      method: "POST",
      path: "/api/password-reset",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const body = textBody(request, ["email"]);
        await limitAddress(source);
        if (body.email === undefined) throw new Refusal(400, "bad_body");
        const held = options.resetHoldMs;
        const until = Date.now() + (held ?? 0);
        const answer = await requestPasswordReset(
          db,
          { email: body.email, source },
          options.deliverReset,
          {
            ...options.resetOptions,
            // Nothing outlives this request, so its work starts at once and
            // the answer waits below (S-1410).
            ...(held === undefined ? {} : { backgroundDelayMs: { min: 0, max: 0 } }),
            onError: onError("passwordReset"),
            // What became of it, for the log: never the address or the token.
            onSettled: (outcome) => {
              log({ event: "reset_settled", code: outcome });
            },
          },
        );
        if (answer.ok) {
          // The same wait whatever the address, and however far its email
          // got: the answer's time says nothing about an account (D-078).
          if (held !== undefined) {
            await new Promise((resolve) => setTimeout(resolve, Math.max(0, until - Date.now())));
          }
          reply.status(202);
          return { requested: true };
        }
        if (answer.code === "throttled") return throttled(reply, answer.retryAfterSeconds);
        throw fixedAnswer(answer.code);
      },
    },
    {
      method: "POST",
      path: "/api/password-reset/complete",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        const body = textBody(request, ["token", "password"]);
        await limitAddress(source);
        if (body.token === undefined || body.password === undefined) {
          throw new Refusal(400, "bad_body");
        }
        const done = await completePasswordReset(
          db,
          { token: body.token, password: body.password },
          {
            onError: onError("completePasswordReset"),
            ...(options.deliverPasswordChanged === undefined
              ? {}
              : { notifyChanged: options.deliverPasswordChanged }),
          },
        );
        if (done.ok) return { reset: true };
        const codes = done.issues.map((i) => i.code);
        if (codes.includes("invalid_reset")) throw new Refusal(400, "invalid_reset");
        if (done.issues.every((i) => i.path[0] === "password")) {
          // The person's own new password failed D-068's rules: say which.
          reply.status(422);
          return { error: "invalid_password", issues: done.issues };
        }
        throw fixedAnswer(codes[0] ?? "internal_error");
      },
    },
    // Signing in with the organization's own accounts (T-156a, D-417).
    ...lazyProviderRoutes({
      db,
      keys,
      options: options.desktop === true ? undefined : options.providerSignIn,
      opens: desktopOpens,
      sourceOf,
      limitAddress,
      log,
      onError,
      emptyBody: (request) => {
        textBody(request, []);
      },
      fullSessionToken: async (request, post) => (await fullSessionOf(request, post)).token,
    }),
  ];
  return routes.map((route) => {
    const handler = route.handler;
    return {
      ...route,
      handler: guarded(async (request, reply) => {
        // X-Oculus-Background (T-062, D-098): refused on every change and
        // in any spelling but `1`, before anything else; on a read that
        // doesn't resolve a full session (`GET /api/sign-in/pending`) it is
        // accepted and changes nothing, since a waiting session's end is
        // fixed at its password.
        isActivity(request);
        return await handler(request, reply);
      }),
    };
  });
}

/**
 * T-156a's routes as stand-ins whose handlers load provider-sign-in.ts (and
 * openid-connect.ts with it) on first use, so one-request start-up never
 * loads them (S-188's module budget, D-273). Each entry repeats its route's
 * method, path and body kind; provider-sign-in.test.ts checks they match.
 */
export const PROVIDER_ROUTE_SHAPES: readonly Pick<
  OculusRoute,
  "method" | "path" | "credentials"
>[] = [
  { method: "GET", path: "/api/sign-in/providers" },
  { method: "POST", path: "/api/sign-in/providers/:id/start", credentials: true },
  { method: "GET", path: "/api/reauthenticate/provider" },
  { method: "POST", path: "/api/reauthenticate/provider/start", credentials: true },
  { method: "GET", path: "/api/sign-in/provider/callback" },
];

function lazyProviderRoutes(deps: ProviderRouteDeps): OculusRoute[] {
  let loaded: Promise<OculusRoute[]> | undefined;
  function routes(): Promise<OculusRoute[]> {
    loaded ??= import("./provider-sign-in.js").then(
      (module) => module.providerSignInRoutes(deps),
      (error: unknown) => {
        loaded = undefined;
        throw error;
      },
    );
    return loaded;
  }
  return PROVIDER_ROUTE_SHAPES.map((shape) => ({
    ...shape,
    handler: async (request, reply) => {
      const route = (await routes()).find(
        (r) => r.method === shape.method && r.path === shape.path,
      );
      if (route === undefined) throw new Refusal(404, "not_found");
      return route.handler(request, reply);
    },
  }));
}
