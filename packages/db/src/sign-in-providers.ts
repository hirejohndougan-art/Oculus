/**
 * Single sign-on with the organization's own accounts (T-156a, D-417,
 * migration 0569): OpenID Connect providers (Google Workspace, Microsoft
 * Entra ID and others) standing in for the password. Oculus's own second
 * step is still asked for afterwards, exactly as after a password.
 *
 * - **Providers** are the install's (people are one sign-in across every
 *   organization). A system manager adds one with its issuer, client ID,
 *   client secret (sealed with `OCULUS_SECRET_KEY`, never returned: only
 *   its last four characters) and the email domains whose accounts may use
 *   it, then turns it on. Every change is an event, without the secret.
 * - **A sign-in with a provider** starts with `startProviderSignIn`: a row
 *   holding the state's SHA-256, the PKCE challenge (the verifier stays in
 *   the browser's cookie), the nonce and the callback address, good for 10
 *   minutes. `takeProviderSignIn` uses it once, only with the same
 *   browser's verifier, and gives what the token exchange needs.
 *   `beginProviderSession` then, after the provider's answer was checked
 *   (the API's part), matches the address to an **existing, active**
 *   account (accounts are still made or invited in Oculus) within the
 *   provider's domains, and makes a session waiting for its second step,
 *   as `beginSession` does after a right password.
 *
 * Nothing here says why a sign-in with a provider was refused: every
 * reason is one `provider_sign_in_failed`.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  clientLabel,
  hashSessionToken,
  newSessionId,
  newSessionToken,
  type UserId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { openSecret, sealSecret, type SecretKeyring } from "./secret-key.js";
import {
  ISO,
  LIVE_FULL,
  callOptions,
  failureFor,
  inTransaction,
  policyFromSettings,
  tokenHash,
  type IssuedSession,
  type PendingSession,
  type SessionCallOptions,
  type SessionFailure,
} from "./sessions.js";
import { sql } from "./sql.js";

/** How long a started sign-in with a provider may take (0569's check). */
export const PROVIDER_SIGN_IN_SECONDS = 10 * 60;

/** Signed-out starts with one provider in a minute, from every address together (S-443). */
export const PROVIDER_STARTS_PER_MINUTE = 120;

/** How long an issuer's addresses and keys are kept (S-443). */
export const PROVIDER_DOCUMENT_SECONDS = 60 * 60;

/** The most providers one install keeps. */
export const MAX_SIGN_IN_PROVIDERS = 20;

const B64URL_43 = /^[A-Za-z0-9_-]{43}$/;
/** An address as accounts take it, before lower-casing: visible ASCII only (no Kelvin sign). */
const ADDRESS = /^[!-?A-~]+@[A-Za-z0-9.-]+$/;
const SUBJECT = /^[!-~]{1,255}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A provider as system managers see it: never the secret. */
export interface StoredSignInProvider {
  readonly id: string;
  readonly label: string;
  readonly kind: "oidc";
  readonly issuer: string;
  readonly clientId: string;
  /** The secret's last four characters. */
  readonly secretHint: string;
  readonly emailDomains: readonly string[];
  readonly trustUnverifiedEmail: boolean;
  readonly enabled: boolean;
  readonly version: number;
  readonly changedAt: string;
}

/** What the sign-in screen shows: an enabled provider's ID and label. */
export interface ListedSignInProvider {
  readonly id: string;
  readonly label: string;
}

/** A provider with its secret opened, for the token exchange only. */
export interface OpenedSignInProvider {
  readonly id: string;
  readonly issuer: string;
  readonly clientId: string;
  /** **Secret.** Only sent to the provider's token endpoint. */
  readonly clientSecret: string;
  readonly emailDomains: readonly string[];
  readonly trustUnverifiedEmail: boolean;
}

/** What a system manager saves: everything but the secret, checked by the service. */
export interface SignInProviderFields {
  readonly label: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly emailDomains: readonly string[];
  readonly trustUnverifiedEmail: boolean;
  readonly enabled: boolean;
}

interface ProviderRow {
  id: string;
  label: string;
  issuer: string;
  client_id: string;
  client_secret_hint: string;
  email_domains: string[];
  trust_unverified_email: boolean;
  enabled: boolean;
  version: number;
  changed_at: string;
}

const PROVIDER_COLUMNS = sql`p.id::text AS id, p.label, p.issuer, p.client_id,
  p.client_secret_hint, p.email_domains, p.trust_unverified_email, p.enabled, p.version,
  to_char(p.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at`;

function stored(row: ProviderRow): StoredSignInProvider {
  return Object.freeze({
    id: row.id,
    label: row.label,
    kind: "oidc" as const,
    issuer: row.issuer,
    clientId: row.client_id,
    secretHint: row.client_secret_hint,
    emailDomains: Object.freeze([...row.email_domains]),
    trustUnverifiedEmail: row.trust_unverified_email,
    enabled: row.enabled,
    version: row.version,
    changedAt: row.changed_at,
  });
}

/** The additional data a provider's secret is sealed with: it opens only in its own row. */
export function providerSecretContext(providerId: string): string {
  return `oculus sign-in provider secret ${providerId}`;
}

/** The secret's last four characters, to tell secrets apart. */
export function providerSecretHint(secret: string): string {
  return secret.slice(-4);
}

/** Every provider, by label (system managers). */
export async function listSignInProviders(q: Queryable): Promise<StoredSignInProvider[]> {
  const rows = await q.rows<ProviderRow>(sql`
    SELECT ${PROVIDER_COLUMNS} FROM public.sign_in_providers p ORDER BY p.label, p.id`);
  return rows.map(stored);
}

/** One provider, or `undefined`; locked FOR UPDATE when asked. */
export async function readSignInProvider(
  q: Queryable,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSignInProvider | undefined> {
  if (!UUID.test(id)) return undefined;
  const rows = await q.rows<ProviderRow>(
    options.lock === true
      ? sql`SELECT ${PROVIDER_COLUMNS} FROM public.sign_in_providers p
            WHERE p.id = ${id}::uuid FOR UPDATE`
      : sql`SELECT ${PROVIDER_COLUMNS} FROM public.sign_in_providers p WHERE p.id = ${id}::uuid`,
  );
  const row = rows[0];
  return row === undefined ? undefined : stored(row);
}

/** The providers that are on, for the sign-in screen. Never throws: none on a failure. */
export async function enabledSignInProviders(q: Queryable): Promise<ListedSignInProvider[]> {
  try {
    const rows = await q.rows<{ id: string; label: string }>(sql`
      SELECT p.id::text AS id, p.label FROM public.sign_in_providers p
      WHERE p.enabled ORDER BY p.label, p.id`);
    return rows.map((r) => Object.freeze({ id: r.id, label: r.label }));
  } catch {
    return [];
  }
}

/**
 * An enabled provider with its secret opened, or `undefined` (unknown, off,
 * or a secret no loaded key opens: a system manager pastes it again).
 */
export async function openSignInProvider(
  q: Queryable,
  keyring: SecretKeyring,
  id: string,
): Promise<OpenedSignInProvider | undefined> {
  if (!UUID.test(id)) return undefined;
  const rows = await q.rows<{
    id: string;
    issuer: string;
    client_id: string;
    sealed: Buffer;
    email_domains: string[];
    trust_unverified_email: boolean;
  }>(sql`
    SELECT p.id::text AS id, p.issuer, p.client_id, p.client_secret_sealed AS sealed,
           p.email_domains, p.trust_unverified_email
    FROM public.sign_in_providers p WHERE p.id = ${id}::uuid AND p.enabled`);
  const row = rows[0];
  if (row === undefined) return undefined;
  const opened = openSecret(keyring, row.sealed, providerSecretContext(row.id));
  if (opened === undefined) return undefined;
  try {
    return Object.freeze({
      id: row.id,
      issuer: row.issuer,
      clientId: row.client_id,
      clientSecret: opened.toString("utf8"),
      emailDomains: Object.freeze([...row.email_domains]),
      trustUnverifiedEmail: row.trust_unverified_email,
    });
  } finally {
    opened.fill(0);
  }
}

async function logEvent(
  tx: Queryable,
  providerId: string,
  kind: "added" | "changed" | "secret_changed" | "turned_on" | "turned_off" | "removed",
  after: StoredSignInProvider | { readonly id: string; readonly label: string },
  changedBy: UserId,
): Promise<void> {
  // Never the secret, nor its hint.
  const shown = Object.fromEntries(Object.entries(after).filter(([key]) => key !== "secretHint"));
  await tx.execute(sql`
    INSERT INTO public.sign_in_provider_events (provider_id, kind, after, changed_by)
    VALUES (${providerId}::uuid, ${kind}, ${JSON.stringify(shown)}::jsonb, ${changedBy}::uuid)`);
}

export type ProviderWriteResult =
  | { readonly ok: true; readonly provider: StoredSignInProvider }
  | {
      readonly ok: false;
      readonly code:
        | "version_conflict"
        | "unknown_provider"
        | "too_many"
        | "already_added"
        | "secret_required";
    };

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { constraint } = error as { constraint?: unknown };
  return typeof constraint === "string" ? constraint : undefined;
}

/**
 * Adds a provider (`id` undefined; a secret required) or changes one at
 * `expectedVersion` (the secret kept when left out, but `secret_required`
 * with a new issuer or client ID: S-1523). Run inside the service's
 * transaction; logs each kind of change.
 */
export async function writeSignInProvider(
  tx: Queryable,
  input: {
    readonly id?: string;
    readonly fields: SignInProviderFields;
    readonly secret?: { readonly value: string; readonly keyring: SecretKeyring };
    readonly expectedVersion?: number;
  },
  changedBy: UserId,
): Promise<ProviderWriteResult> {
  const f = input.fields;
  const domains = [...f.emailDomains];
  try {
    if (input.id === undefined) {
      if (input.secret === undefined) throw new TypeError("A new provider needs its secret.");
      // One at a time: the count holds while this transaction runs.
      await tx.execute(sql`LOCK TABLE public.sign_in_providers IN SHARE ROW EXCLUSIVE MODE`);
      const [count] = await tx.rows<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM public.sign_in_providers`,
      );
      if ((count?.n ?? 0) >= MAX_SIGN_IN_PROVIDERS) return { ok: false, code: "too_many" };
      const id = randomUUID();
      const sealed = sealSecret(
        input.secret.keyring,
        new TextEncoder().encode(input.secret.value),
        providerSecretContext(id),
      );
      await tx.execute(sql`
        INSERT INTO public.sign_in_providers
          (id, label, issuer, client_id, client_secret_sealed, client_secret_hint, email_domains,
           trust_unverified_email, enabled, changed_by)
        VALUES (${id}::uuid, ${f.label}, ${f.issuer}, ${f.clientId}, ${sealed},
                ${providerSecretHint(input.secret.value)}, ${domains}::text[],
                ${f.trustUnverifiedEmail}, ${f.enabled}, ${changedBy}::uuid)`);
      const made = await readSignInProvider(tx, id);
      if (made === undefined) throw new Error("The provider just added can't be read.");
      await logEvent(tx, id, "added", made, changedBy);
      if (made.enabled) await logEvent(tx, id, "turned_on", made, changedBy);
      return { ok: true, provider: made };
    }
    const before = await readSignInProvider(tx, input.id, { lock: true });
    if (before === undefined) return { ok: false, code: "unknown_provider" };
    if (before.version !== input.expectedVersion) return { ok: false, code: "version_conflict" };
    // A secret belongs to its client at its issuer: never sent for, or to,
    // another (as visitor-providers.ts), or whoever may change the address
    // could have the kept secret sent to a server of their own.
    if (
      input.secret === undefined &&
      (before.issuer !== f.issuer || before.clientId !== f.clientId)
    ) {
      return { ok: false, code: "secret_required" };
    }
    const sealed =
      input.secret === undefined
        ? undefined
        : sealSecret(
            input.secret.keyring,
            new TextEncoder().encode(input.secret.value),
            providerSecretContext(before.id),
          );
    await tx.execute(sql`
      UPDATE public.sign_in_providers
      SET label = ${f.label}, issuer = ${f.issuer}, client_id = ${f.clientId},
          email_domains = ${domains}::text[], trust_unverified_email = ${f.trustUnverifiedEmail},
          enabled = ${f.enabled},
          client_secret_sealed = coalesce(${sealed ?? null}::bytea, client_secret_sealed),
          client_secret_hint = coalesce(${input.secret === undefined ? null : providerSecretHint(input.secret.value)}::text, client_secret_hint),
          version = version + 1, changed_by = ${changedBy}::uuid, changed_at = clock_timestamp()
      WHERE id = ${before.id}::uuid`);
    const after = await readSignInProvider(tx, before.id);
    if (after === undefined) throw new Error("The provider just changed can't be read.");
    const changed =
      before.label !== after.label ||
      before.issuer !== after.issuer ||
      before.clientId !== after.clientId ||
      before.trustUnverifiedEmail !== after.trustUnverifiedEmail ||
      before.emailDomains.join(" ") !== after.emailDomains.join(" ");
    if (changed) await logEvent(tx, after.id, "changed", after, changedBy);
    if (sealed !== undefined) await logEvent(tx, after.id, "secret_changed", after, changedBy);
    if (before.enabled !== after.enabled) {
      await logEvent(tx, after.id, after.enabled ? "turned_on" : "turned_off", after, changedBy);
    }
    // A `sub` is unique only within one issuer, and Microsoft Entra ID's is
    // per client: the ties made under the old issuer or client mean nothing
    // under the new one (kept, they would lock every tied person out), so
    // they all go and each is made again at the person's next sign-in.
    if (before.issuer !== after.issuer || before.clientId !== after.clientId) {
      await tx.execute(sql`
        DELETE FROM public.sign_in_provider_accounts WHERE provider_id = ${after.id}::uuid`);
    }
    // Saved again: its issuer's addresses and keys are fetched anew (S-443).
    await forgetProviderDocuments(tx, before.issuer);
    if (after.issuer !== before.issuer) await forgetProviderDocuments(tx, after.issuer);
    // A change of issuer, client or domains ends the sign-ins started under the old ones.
    if (changed || sealed !== undefined || !after.enabled) {
      await tx.execute(sql`
        DELETE FROM public.sign_in_provider_states WHERE provider_id = ${after.id}::uuid`);
    }
    return { ok: true, provider: after };
  } catch (error) {
    if (constraintOf(error) === "sign_in_providers_one_per_client") {
      return { ok: false, code: "already_added" };
    }
    throw error;
  }
}

/** Removes a provider (its started sign-ins go with it); `false` if there was none. */
export async function deleteSignInProvider(
  tx: Queryable,
  id: string,
  changedBy: UserId,
): Promise<boolean> {
  const before = await readSignInProvider(tx, id, { lock: true });
  if (before === undefined) return false;
  await tx.execute(sql`DELETE FROM public.sign_in_providers WHERE id = ${before.id}::uuid`);
  await forgetProviderDocuments(tx, before.issuer);
  await logEvent(tx, before.id, "removed", { id: before.id, label: before.label }, changedBy);
  return true;
}

// ---------------------------------------------------------------------------
// Signing in with a provider

/** base64url(SHA-256(text)): the PKCE S256 challenge of a verifier (RFC 7636 4.2). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

function sha256(text: string): Buffer {
  return createHash("sha256").update(text, "utf8").digest();
}

/** One refusal for every reason a sign-in with a provider can't go on. */
export interface ProviderSignInRefused {
  readonly ok: false;
  readonly code: "provider_sign_in_failed";
  readonly message: string;
}

export const PROVIDER_SIGN_IN_FAILED: ProviderSignInRefused = Object.freeze({
  ok: false,
  code: "provider_sign_in_failed",
  message: "That sign-in didn't work. Try again, or sign in with your password.",
});

/**
 * Stores a started sign-in with an enabled provider: the state (only its
 * SHA-256), the PKCE challenge of the browser's verifier, the nonce and
 * the callback address. Also clears the ones that have run out (a shared
 * host may run no cleanup job). `false` for an unknown or disabled provider
 * or malformed input; `"too_many"` when `PROVIDER_STARTS_PER_MINUTE` signed-
 * out starts with that provider came in the last minute, from anywhere
 * (S-443). Someone confirming it's them is signed in, and isn't held up.
 */
export async function startProviderSignIn(
  db: Queryable,
  input: {
    readonly providerId: string;
    readonly state: string;
    readonly codeChallenge: string;
    readonly nonce: string;
    readonly redirectUri: string;
    /**
     * The token of a signed-in session this is to confirm (S-442), instead
     * of a sign-in: only with the provider that session signed in with.
     */
    readonly confirmToken?: string;
  },
): Promise<boolean | "too_many"> {
  if (
    !UUID.test(input.providerId) ||
    !B64URL_43.test(input.state) ||
    !B64URL_43.test(input.codeChallenge) ||
    !B64URL_43.test(input.nonce)
  ) {
    return false;
  }
  const confirming =
    input.confirmToken === undefined ? null : (tokenHash(input.confirmToken) ?? null);
  if (input.confirmToken !== undefined && confirming === null) return false;
  await db.execute(sql`
    DELETE FROM public.sign_in_provider_states
    WHERE expires_at <= clock_timestamp()`);
  if (confirming === null) {
    const [recent] = await db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.sign_in_provider_states
      WHERE provider_id = ${input.providerId}::uuid AND session_id IS NULL
        AND created_at > clock_timestamp() - interval '1 minute'`);
    if ((recent?.n ?? 0) >= PROVIDER_STARTS_PER_MINUTE) return "too_many";
  }
  const made = await db.execute(sql`
    INSERT INTO public.sign_in_provider_states
      (state_hash, provider_id, code_challenge, nonce, redirect_uri, created_at, expires_at,
       session_id)
    SELECT ${sha256(input.state)}, p.id, ${input.codeChallenge}, ${input.nonce},
           ${input.redirectUri}, t, t + make_interval(secs => ${PROVIDER_SIGN_IN_SECONDS}), s.id
    FROM public.sign_in_providers p CROSS JOIN (SELECT clock_timestamp() AS t) c
    LEFT JOIN (SELECT s.id, s.signed_in_with FROM public.sessions s, public.users u
               WHERE s.token_hash = ${confirming} AND ${LIVE_FULL}) s ON s.signed_in_with = p.id
    WHERE p.id = ${input.providerId}::uuid AND p.enabled
      AND (${confirming}::bytea IS NULL OR s.id IS NOT NULL)`);
  return made === 1;
}

/** What the callback needs once its state was used. */
export interface TakenProviderSignIn {
  readonly ok: true;
  readonly providerId: string;
  readonly nonce: string;
  readonly redirectUri: string;
  /** Set when it confirms a signed-in session (S-442): never a sign-in then. */
  readonly confirms?: { readonly sessionId: string; readonly startedAtSeconds: number };
}

/**
 * Uses the started sign-in `state` once, with the browser's PKCE `verifier`
 * (its challenge must be the one stored), before it runs out and while its
 * provider is on. Every other case is `PROVIDER_SIGN_IN_FAILED`.
 */
export async function takeProviderSignIn(
  db: Queryable,
  state: unknown,
  verifier: unknown,
): Promise<TakenProviderSignIn | ProviderSignInRefused> {
  if (typeof state !== "string" || !B64URL_43.test(state)) return PROVIDER_SIGN_IN_FAILED;
  if (typeof verifier !== "string" || !B64URL_43.test(verifier)) return PROVIDER_SIGN_IN_FAILED;
  try {
    const rows = await db.rows<{
      provider_id: string;
      nonce: string;
      redirect_uri: string;
      session_id: string | null;
      started: number;
    }>(sql`
      UPDATE public.sign_in_provider_states s SET used_at = clock_timestamp()
      FROM public.sign_in_providers p
      WHERE s.state_hash = ${sha256(state)} AND s.code_challenge = ${pkceChallenge(verifier)}
        AND s.used_at IS NULL AND s.expires_at > clock_timestamp()
        AND p.id = s.provider_id AND p.enabled
      RETURNING s.provider_id::text AS provider_id, s.nonce, s.redirect_uri,
                s.session_id::text AS session_id,
                floor(extract(epoch FROM s.created_at))::float8 AS started`);
    const row = rows[0];
    if (row === undefined) return PROVIDER_SIGN_IN_FAILED;
    return {
      ok: true,
      providerId: row.provider_id,
      nonce: row.nonce,
      redirectUri: row.redirect_uri,
      ...(row.session_id === null
        ? {}
        : { confirms: { sessionId: row.session_id, startedAtSeconds: row.started } }),
    };
  } catch (error) {
    // Used meanwhile by another request, or run out between the read and the write.
    if (constraintOf(error) === "sign_in_provider_states_once") return PROVIDER_SIGN_IN_FAILED;
    throw error;
  }
}

/** The domain of an address, lower case, or `undefined`. */
function domainOf(email: string): string | undefined {
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return undefined;
  return email.slice(at + 1);
}

/**
 * After the provider's answer was checked: the address it vouched for
 * (visible ASCII only, then lower-cased, as accounts are stored) must be in
 * one of the provider's domains (still on) and be an existing, active
 * account's own; that account must have an **authenticator app** in use
 * (an emailed code could go to the very mailbox the provider controls, so
 * it isn't a second step independent of it; D-417); and the provider's
 * account (`subject`) must be the one this person signed in with before,
 * or, the first time, one not yet tied to anyone (then it is tied). Then a
 * session **waiting for its second step** is made, as after a right
 * password (`beginSession`): 10 minutes, nothing but the second step. It is
 * marked with the provider and doesn't count as a password just entered
 * (S-442, D-740): the provider may not have asked the person for anything.
 * Every refusal is `PROVIDER_SIGN_IN_FAILED`.
 */
export async function beginProviderSession(
  db: Database,
  input: {
    readonly providerId: string;
    readonly email: string;
    /** The provider's own ID of the account (`sub`). */
    readonly subject: string;
    readonly clientLabel?: string;
  },
  options: SessionCallOptions = {},
): Promise<IssuedSession<PendingSession> | ProviderSignInRefused | SessionFailure> {
  const call = callOptions(options);
  if (typeof input.email !== "string" || !ADDRESS.test(input.email) || input.email.length > 254) {
    return PROVIDER_SIGN_IN_FAILED;
  }
  if (typeof input.subject !== "string" || !SUBJECT.test(input.subject)) {
    return PROVIDER_SIGN_IN_FAILED;
  }
  const email = input.email.toLowerCase();
  const domain = domainOf(email);
  if (domain === undefined || !UUID.test(input.providerId)) return PROVIDER_SIGN_IN_FAILED;
  const label = clientLabel(input.clientLabel) ?? null;
  const sessionId = newSessionId();
  const token = newSessionToken();
  try {
    const limits = await policyFromSettings(db);
    const made = await inTransaction(db, async (tx) => {
      const provider = await tx.rows<{ ok: boolean }>(sql`
        SELECT true AS ok FROM public.sign_in_providers p
        WHERE p.id = ${input.providerId}::uuid AND p.enabled
          AND ${domain} = ANY (p.email_domains)
        FOR SHARE`);
      if (provider.length !== 1) return undefined;
      // The user row FOR SHARE, as beginSession holds it: a disable or "end
      // all" under way finishes first.
      const user = await tx.rows<{ id: UserId }>(sql`
        SELECT u.id::text AS id FROM public.users u
        WHERE u.email = ${email} AND u.disabled_at IS NULL
        FOR SHARE`);
      const userId = user[0]?.id;
      if (userId === undefined) return undefined;
      // An authenticator app in use: the second step mustn't be the provider's own mailbox.
      const app = await tx.rows<{ ok: boolean }>(sql`
        SELECT true AS ok FROM public.second_factors f
        WHERE f.user_id = ${userId}::uuid AND f.kind = 'totp' AND f.state = 'active'
        LIMIT 1`);
      if (app.length !== 1) return undefined;
      // The provider's account and this person: tied once, then only to each other.
      const links = await tx.rows<{ subject: string; user_id: string }>(sql`
        SELECT a.subject, a.user_id::text AS user_id FROM public.sign_in_provider_accounts a
        WHERE a.provider_id = ${input.providerId}::uuid
          AND (a.subject = ${input.subject} OR a.user_id = ${userId}::uuid)`);
      if (links.some((l) => l.subject !== input.subject || l.user_id !== userId)) return undefined;
      // A tie made meanwhile by another sign-in fails the insert on 0569's keys (refused).
      if (links.length === 0) {
        await tx.execute(sql`
          INSERT INTO public.sign_in_provider_accounts (provider_id, subject, user_id)
          VALUES (${input.providerId}::uuid, ${input.subject}, ${userId}::uuid)`);
      }
      const rows = await tx.rows<{ expires_at: string }>(sql`
        INSERT INTO public.sessions
          (id, token_hash, user_id, organization_id, stage, signed_in_at, created_at,
           last_seen_at, rotated_at, password_at, idle_seconds, absolute_seconds, expires_at,
           client_label, signed_in_with)
        SELECT ${sessionId}::uuid, ${hashSessionToken(token)}, ${userId}::uuid, NULL,
               'second_step', t, t, t, t, t - interval '24 hours', ${limits.idleSeconds}, ${limits.absoluteSeconds},
               t + interval '10 minutes', ${label}, ${input.providerId}::uuid
        FROM (SELECT clock_timestamp() AS t) c
        RETURNING to_char(expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at`);
      const expiresAt = rows[0]?.expires_at;
      return expiresAt === undefined ? undefined : { userId, expiresAt };
    });
    if (made === undefined) return PROVIDER_SIGN_IN_FAILED;
    return {
      ok: true,
      token,
      session: Object.freeze({
        sessionId,
        userId: made.userId,
        organizationId: null,
        expiresAt: made.expiresAt,
      }),
    };
  } catch (error) {
    // Disabled between the check and the insert (0010's guards), or the
    // provider's account tied to someone else meanwhile: refused.
    if (constraintOf(error)?.startsWith("sign_in_provider_accounts") === true) {
      return PROVIDER_SIGN_IN_FAILED;
    }
    const failed = failureFor(error, call);
    return failed.code === "no_session" ? PROVIDER_SIGN_IN_FAILED : failed;
  }
}

/**
 * The provider a signed-in session may be confirmed with (S-442): the one it
 * signed in with, while that is on; `undefined` for a password's session.
 */
export async function providerToConfirmWith(
  db: Queryable,
  token: string,
): Promise<ListedSignInProvider | undefined> {
  const hash = tokenHash(token);
  if (hash === undefined) return undefined;
  const rows = await db.rows<{ id: string; label: string }>(sql`
    SELECT p.id::text AS id, p.label
    FROM public.sessions s, public.users u, public.sign_in_providers p
    WHERE s.token_hash = ${hash} AND ${LIVE_FULL}
      AND p.id = s.signed_in_with AND p.enabled`);
  const row = rows[0];
  return row === undefined ? undefined : Object.freeze({ id: row.id, label: row.label });
}

/**
 * After the provider's answer was checked, its fresh sign-in included: keeps
 * that the person of `sessionId` signed in there again, for `reauthenticate`
 * to use once with Oculus's own code. Only for the live session this browser
 * holds (`token`), with the provider it signed in with, from the account
 * already tied to its person (never a new tie), whose address is still
 * theirs and in the provider's domains. `false` in every other case.
 */
export async function confirmWithProvider(
  db: Database,
  input: {
    readonly providerId: string;
    readonly sessionId: string;
    readonly token: string;
    readonly email: string;
    readonly subject: string;
  },
): Promise<boolean> {
  if (!UUID.test(input.providerId) || !UUID.test(input.sessionId)) return false;
  if (!ADDRESS.test(input.email) || !SUBJECT.test(input.subject)) return false;
  const email = input.email.toLowerCase();
  const domain = domainOf(email);
  const hash = tokenHash(input.token);
  if (domain === undefined || hash === undefined) return false;
  return inTransaction(db, async (tx) => {
    const found = await tx.rows(sql`
      SELECT 1 FROM public.sessions s, public.users u, public.sign_in_providers p,
                    public.sign_in_provider_accounts a
      WHERE s.id = ${input.sessionId}::uuid AND ${LIVE_FULL}
        AND s.token_hash = ${hash}
        AND s.signed_in_with = ${input.providerId}::uuid
        AND p.id = s.signed_in_with AND p.enabled AND ${domain} = ANY (p.email_domains)
        AND u.email = ${email}
        AND a.provider_id = p.id AND a.user_id = u.id AND a.subject = ${input.subject}
      FOR UPDATE OF s`);
    if (found.length !== 1) return false;
    await tx.execute(sql`
      DELETE FROM public.sign_in_provider_reentries WHERE session_id = ${input.sessionId}::uuid`);
    const made = await tx.execute(sql`
      INSERT INTO public.sign_in_provider_reentries (session_id, provider_id)
      VALUES (${input.sessionId}::uuid, ${input.providerId}::uuid)`);
    return made === 1;
  });
}

// ---------------------------------------------------------------------------
// Who is tied to which account there (S-444, D-742)

/** A person's account at a provider, as system managers see it: never its ID there. */
export interface ProviderAccount {
  readonly providerId: string;
  readonly label: string;
  /** Whether the provider is on now. */
  readonly enabled: boolean;
  /** The first sign-in with it, which tied the two. */
  readonly linkedAt: string;
}

/** The provider accounts tied to `userId`, by the provider's label. */
export async function listProviderAccounts(
  q: Queryable,
  userId: UserId,
): Promise<ProviderAccount[]> {
  const rows = await q.rows<{ id: string; label: string; enabled: boolean; linked_at: string }>(sql`
    SELECT p.id::text AS id, p.label, p.enabled,
           to_char(a.linked_at AT TIME ZONE 'UTC', ${ISO}) AS linked_at
    FROM public.sign_in_provider_accounts a
    JOIN public.sign_in_providers p ON p.id = a.provider_id
    WHERE a.user_id = ${userId}::uuid ORDER BY p.label, p.id`);
  return rows.map((r) =>
    Object.freeze({
      providerId: r.id,
      label: r.label,
      enabled: r.enabled,
      linkedAt: r.linked_at,
    }),
  );
}

/**
 * Unties `userId` from their account at a provider and ends every session
 * they began with that provider (it may have been someone else's account),
 * the ones waiting for a code too. Their next sign-in with it ties them
 * again, under the usual rules. Logged; how many sessions ended, or
 * `undefined` when they weren't tied.
 */
export async function untieProviderAccount(
  tx: Queryable,
  providerId: string,
  userId: UserId,
  changedBy: UserId,
): Promise<number | undefined> {
  // As beginProviderSession: the provider, then the person, so a sign-in
  // under way finishes first and its session ends here too.
  const provider = await readSignInProvider(tx, providerId, { lock: true });
  if (provider === undefined) return undefined;
  await tx.rows(sql`SELECT 1 FROM public.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`);
  const untied = await tx.execute(sql`
    DELETE FROM public.sign_in_provider_accounts
    WHERE provider_id = ${provider.id}::uuid AND user_id = ${userId}::uuid`);
  if (untied !== 1) return undefined;
  const ended = await tx.execute(sql`
    DELETE FROM public.sessions
    WHERE user_id = ${userId}::uuid AND signed_in_with = ${provider.id}::uuid`);
  await tx.execute(sql`
    INSERT INTO public.sign_in_provider_events (provider_id, kind, after, changed_by)
    VALUES (${provider.id}::uuid, 'account_untied',
            ${JSON.stringify({ id: provider.id, label: provider.label, userId })}::jsonb,
            ${changedBy}::uuid)`);
  return ended;
}

// ---------------------------------------------------------------------------
// What an issuer publishes, kept about an hour (S-443, 0835)

/** An issuer's kept addresses and keys; each `undefined` when not kept or too old. */
export interface KeptProviderDocuments {
  readonly metadata: unknown;
  readonly keys: readonly unknown[] | undefined;
}

export async function readProviderDocuments(
  q: Queryable,
  issuer: string,
): Promise<KeptProviderDocuments> {
  const rows = await q.rows<{ metadata: unknown; keys: unknown[] | null }>(sql`
    SELECT CASE WHEN d.metadata_at > c.since AND d.metadata_at <= c.t THEN d.metadata END AS metadata,
           CASE WHEN d.keys_at > c.since AND d.keys_at <= c.t THEN d.keys END AS keys
    FROM public.sign_in_provider_documents d,
         (SELECT t, t - make_interval(secs => ${PROVIDER_DOCUMENT_SECONDS}) AS since
          FROM (SELECT clock_timestamp() AS t) n) c
    WHERE d.issuer = ${issuer}`);
  const row = rows[0];
  return { metadata: row?.metadata ?? undefined, keys: row?.keys ?? undefined };
}

/** Keeps an issuer's addresses, just fetched and checked; its keys go (they may have moved). */
export async function keepProviderMetadata(
  q: Queryable,
  issuer: string,
  metadata: object,
): Promise<void> {
  await q.execute(sql`
    INSERT INTO public.sign_in_provider_documents (issuer, metadata)
    VALUES (${issuer}, ${JSON.stringify(metadata)}::jsonb)
    ON CONFLICT (issuer) DO UPDATE
    SET metadata = EXCLUDED.metadata, metadata_at = clock_timestamp(), keys = NULL, keys_at = NULL`);
}

/** Keeps an issuer's keys, just fetched, beside the addresses they came from. */
export async function keepProviderKeys(
  q: Queryable,
  issuer: string,
  keys: readonly unknown[],
): Promise<void> {
  await q.execute(sql`
    UPDATE public.sign_in_provider_documents
    SET keys = ${JSON.stringify(keys)}::jsonb, keys_at = clock_timestamp()
    WHERE issuer = ${issuer}`);
}

/** Drops what is kept of an issuer, so the next sign-in fetches it again. */
export async function forgetProviderDocuments(q: Queryable, issuer: string): Promise<void> {
  await q.execute(sql`DELETE FROM public.sign_in_provider_documents WHERE issuer = ${issuer}`);
}
