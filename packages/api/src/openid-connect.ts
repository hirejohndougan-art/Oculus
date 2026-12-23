/**
 * The OpenID Connect relying party for single sign-on (T-156a, D-417):
 * the authorization code flow with PKCE (OpenID Connect Core 1.0 §3.1, RFC
 * 7636), done with `fetch` and `node:crypto` only (no library, D-002).
 * Redirect-based: every step is one short request, so it works on shared
 * hosting and in one-request mode (nothing is kept in memory).
 *
 * - **Discovery** (OpenID Connect Discovery 1.0 §4): the issuer's
 *   `/.well-known/openid-configuration`. Its `issuer` must be exactly the
 *   one a system manager saved (§4.3), and every endpoint https.
 * - **The code exchange** (RFC 6749 §4.1.3): the code, the callback address
 *   sent at the start and the PKCE verifier, with the client secret by HTTP
 *   Basic (the default, `client_secret_basic`) or in the form when the
 *   provider lists only `client_secret_post`.
 * - **The ID token** (Core §3.1.3.7): a JWS signed by a key in the issuer's
 *   key set, by RS256/384/512, PS256/384/512 or ES256/384 only (never
 *   `none` or a shared-secret HMAC); `iss` the issuer; `aud` the client ID
 *   (and `azp` the client ID when there are several audiences); `exp` not
 *   passed, `iat` not in the future (a minute's leeway each); the `nonce`
 *   of this sign-in; and an `email`, with `email_verified` true unless the
 *   provider is marked as one whose addresses the organization manages.
 *
 * Every fetch: https only, no redirects followed, 10 seconds, at most 256
 * KiB read. Nothing here logs: a failure is a fixed reason code, which the
 * route logs without any value from the provider.
 */
import {
  constants,
  createPublicKey,
  verify as verifySignature,
  type JsonWebKeyInput,
} from "node:crypto";

/** A key of the issuer's key set (RFC 7517), as published. */
export interface Jwk {
  readonly kty?: unknown;
  readonly kid?: unknown;
  readonly use?: unknown;
  readonly alg?: unknown;
  readonly [member: string]: unknown;
}

/** Why a sign-in with a provider failed: logged, never shown (the screen says one thing). */
export type ProviderFailure =
  | "discovery_failed"
  | "discovery_mismatch"
  | "token_exchange_failed"
  | "keys_failed"
  | "token_malformed"
  | "token_algorithm"
  | "token_key_unknown"
  | "token_signature"
  | "token_issuer"
  | "token_audience"
  | "token_expired"
  | "token_nonce"
  | "token_not_fresh"
  | "token_subject"
  | "token_tenant"
  | "email_missing"
  | "email_unverified";

export type ProviderResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: ProviderFailure };

/** What discovery gives that the flow uses. */
export interface ProviderMetadata {
  readonly issuer: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly jwksUri: string;
  /** Whether to send the secret in the form (only `client_secret_post` listed). */
  readonly secretInForm: boolean;
}

export const PROVIDER_FETCH_TIMEOUT_MS = 10_000;
export const PROVIDER_MAX_BYTES = 256 * 1024;
const LEEWAY_SECONDS = 60;

const fail = <T>(reason: ProviderFailure): ProviderResult<T> => ({ ok: false, reason });

function httpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/** The body as text, read piece by piece and given up past the limit (chunked replies too). */
async function readLimited(response: Response): Promise<string | undefined> {
  const body = response.body;
  if (body === null) return "";
  const reader = body.getReader();
  const pieces: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > PROVIDER_MAX_BYTES) {
        await reader.cancel();
        return undefined;
      }
      pieces.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(Buffer.concat(pieces));
}

/** Reads a JSON object from `url` (GET, or POST with `init`), with the limits. */
async function fetchJson(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown> | undefined> {
  if (!httpsUrl(url)) return undefined;
  let response: Response;
  try {
    response = await fetcher(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(PROVIDER_FETCH_TIMEOUT_MS),
      headers: { accept: "application/json", ...(init.headers as Record<string, string>) },
    });
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  try {
    const text = await readLimited(response);
    if (text === undefined) return undefined;
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The issuer's metadata, checked (§4.3: its `issuer` is exactly the saved
 * one, or `named`: Microsoft's address for every tenant names a pattern).
 */
export async function discoverProvider(
  fetcher: typeof fetch,
  issuer: string,
  named = issuer,
): Promise<ProviderResult<ProviderMetadata>> {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const doc = await fetchJson(fetcher, url);
  if (doc === undefined) return fail("discovery_failed");
  if (doc.issuer !== named) return fail("discovery_mismatch");
  const { authorization_endpoint: auth, token_endpoint: token, jwks_uri: jwks } = doc;
  if (!httpsUrl(auth) || !httpsUrl(token) || !httpsUrl(jwks)) return fail("discovery_mismatch");
  const methods = doc.token_endpoint_auth_methods_supported;
  const listed = Array.isArray(methods) ? methods : ["client_secret_basic"];
  return {
    ok: true,
    value: Object.freeze({
      issuer,
      authorizationEndpoint: auth,
      tokenEndpoint: token,
      jwksUri: jwks,
      secretInForm:
        !listed.includes("client_secret_basic") && listed.includes("client_secret_post"),
    }),
  };
}

/** Metadata kept in the database (S-443), checked again as it is read; `undefined` if it won't do. */
export function keptMetadata(value: unknown, issuer: string): ProviderMetadata | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const kept = value as Record<string, unknown>;
  const { authorizationEndpoint, tokenEndpoint, jwksUri, secretInForm } = kept;
  if (kept.issuer !== issuer || typeof secretInForm !== "boolean") return undefined;
  if (!httpsUrl(authorizationEndpoint) || !httpsUrl(tokenEndpoint) || !httpsUrl(jwksUri)) {
    return undefined;
  }
  return Object.freeze({ issuer, authorizationEndpoint, tokenEndpoint, jwksUri, secretInForm });
}

/** The address the browser is sent to (Core §3.1.2.1). */
export function authorizationUrl(
  metadata: ProviderMetadata,
  input: {
    readonly clientId: string;
    readonly redirectUri: string;
    readonly state: string;
    readonly nonce: string;
    readonly codeChallenge: string;
    /** Confirming it's them (S-442): the provider must ask for its sign-in again. */
    readonly fresh?: true;
  },
): string {
  const url = new URL(metadata.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.fresh === true) {
    // Core §3.1.2.1 and §5.5.1: sign in again now, and say when that was.
    // A provider that leaves `auth_time` out can't be used for this. Google's
    // `prompt` may not take `login`, so there only `max_age` asks.
    url.searchParams.set("prompt", metadata.issuer === GOOGLE_ISSUER ? "select_account" : "login");
    url.searchParams.set("max_age", "0");
    url.searchParams.set(
      "claims",
      JSON.stringify({ id_token: { auth_time: { essential: true } } }),
    );
  } else {
    // Always ask the provider again which account (a shared computer).
    url.searchParams.set("prompt", "select_account");
  }
  return url.toString();
}

/** RFC 6749 §2.3.1: the client ID and secret, form-encoded, then Basic. */
function basicAuth(clientId: string, secret: string): string {
  const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, "+");
  return `Basic ${Buffer.from(`${enc(clientId)}:${enc(secret)}`, "utf8").toString("base64")}`;
}

/** Exchanges the code for the ID token (the access token is never kept). */
export async function exchangeCode(
  fetcher: typeof fetch,
  metadata: ProviderMetadata,
  input: {
    readonly clientId: string;
    readonly clientSecret: string;
    readonly code: string;
    readonly redirectUri: string;
    readonly codeVerifier: string;
  },
): Promise<ProviderResult<string>> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
  };
  if (metadata.secretInForm) {
    form.set("client_id", input.clientId);
    form.set("client_secret", input.clientSecret);
  } else {
    headers.authorization = basicAuth(input.clientId, input.clientSecret);
  }
  const reply = await fetchJson(fetcher, metadata.tokenEndpoint, {
    method: "POST",
    headers,
    body: form.toString(),
  });
  const idToken = reply?.id_token;
  if (typeof idToken !== "string" || idToken.length > 16_384) return fail("token_exchange_failed");
  return { ok: true, value: idToken };
}

/** The issuer's public keys (its JWK set). */
export async function fetchKeys(
  fetcher: typeof fetch,
  metadata: ProviderMetadata,
): Promise<ProviderResult<readonly Jwk[]>> {
  const set = await fetchJson(fetcher, metadata.jwksUri);
  const keys = set?.keys;
  if (!Array.isArray(keys)) return fail("keys_failed");
  return {
    ok: true,
    value: keys.filter((k): k is Jwk => typeof k === "object" && k !== null),
  };
}

/** The signing algorithms accepted, with what `crypto.verify` needs for each. */
const ALGORITHMS: Readonly<
  Record<
    string,
    { readonly hash: string; readonly kty: string; readonly pss?: number; readonly ec?: true }
  >
> = Object.freeze({
  RS256: { hash: "sha256", kty: "RSA" },
  RS384: { hash: "sha384", kty: "RSA" },
  RS512: { hash: "sha512", kty: "RSA" },
  PS256: { hash: "sha256", kty: "RSA", pss: 32 },
  PS384: { hash: "sha384", kty: "RSA", pss: 48 },
  PS512: { hash: "sha512", kty: "RSA", pss: 64 },
  ES256: { hash: "sha256", kty: "EC", ec: true },
  ES384: { hash: "sha384", kty: "EC", ec: true },
});

/** One part of a JWS as JSON; `undefined` when it isn't an object. */
export function decodePart(part: string | undefined): Record<string, unknown> | undefined {
  if (part === undefined || !/^[A-Za-z0-9_-]+$/.test(part)) return undefined;
  try {
    const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** What a checked ID token vouches for. */
export interface VerifiedIdentity {
  /** As the provider sent it; the database lower-cases it to match. */
  readonly email: string;
  /** The provider's own ID of the account (`sub`), tied to one person at the first sign-in. */
  readonly subject: string;
}

/** A Microsoft Entra ID tenant's issuer: its tenant ID. */
const ENTRA_ISSUER = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})\/v2\.0$/;
const GOOGLE_ISSUER = "https://accounts.google.com";
/** How old an ID token may be when it arrives: it was just made for this exchange. */
const MAX_AGE_SECONDS = 10 * 60;

/** Checks an ID token as the header says (Core §3.1.3.7); gives the address it vouches for. */
export function verifyIdToken(
  idToken: string,
  keys: readonly Jwk[],
  expected: {
    readonly issuer: string;
    readonly clientId: string;
    readonly nonce: string;
    readonly trustUnverifiedEmail: boolean;
    /** The provider's email domains: Google's `hd` must be one of them. */
    readonly emailDomains?: readonly string[];
    /** Any Google account, personal ones too (visitors, S-655): `hd` isn't asked for. */
    readonly anyGoogleAccount?: true;
    /**
     * Seconds since 1970 after which the person must have signed in at the
     * provider, by its `auth_time` (S-442); without that claim it is refused.
     */
    readonly signedInSince?: number;
    /** Seconds since 1970 (tests). */
    readonly now?: number;
  },
): ProviderResult<VerifiedIdentity> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return fail("token_malformed");
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = decodePart(headerPart);
  const claims = decodePart(payloadPart);
  if (header === undefined || claims === undefined || !/^[A-Za-z0-9_-]+$/.test(signaturePart)) {
    return fail("token_malformed");
  }
  if (header.crit !== undefined) return fail("token_malformed");
  const alg = typeof header.alg === "string" ? ALGORITHMS[header.alg] : undefined;
  if (alg === undefined || !Object.hasOwn(ALGORITHMS, header.alg as string)) {
    return fail("token_algorithm");
  }
  const kid = header.kid;
  const candidates = keys.filter(
    (k) =>
      k.kty === alg.kty &&
      (k.use === undefined || k.use === "sig") &&
      (k.alg === undefined || k.alg === header.alg) &&
      (kid === undefined ? true : k.kid === kid),
  );
  // Without a `kid`, only a set with one key of the kind is unambiguous.
  const jwk = kid === undefined && candidates.length !== 1 ? undefined : candidates[0];
  if (jwk === undefined) return fail("token_key_unknown");
  let good: boolean;
  try {
    const key = createPublicKey({ key: jwk as JsonWebKeyInput["key"], format: "jwk" });
    good = verifySignature(
      alg.hash,
      Buffer.from(`${headerPart}.${payloadPart}`, "ascii"),
      alg.pss !== undefined
        ? { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: alg.pss }
        : alg.ec === true
          ? { key, dsaEncoding: "ieee-p1363" }
          : key,
      Buffer.from(signaturePart, "base64url"),
    );
  } catch {
    good = false;
  }
  if (!good) return fail("token_signature");
  if (claims.iss !== expected.issuer) return fail("token_issuer");
  const aud = claims.aud;
  const audiences = typeof aud === "string" ? [aud] : Array.isArray(aud) ? aud : [];
  if (!audiences.includes(expected.clientId)) return fail("token_audience");
  if (audiences.length > 1 && claims.azp !== expected.clientId) return fail("token_audience");
  if (claims.azp !== undefined && claims.azp !== expected.clientId) return fail("token_audience");
  const now = expected.now ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_SECONDS < now) {
    return fail("token_expired");
  }
  // `iat` is required (Core §2): not in the future, and fresh.
  if (
    typeof claims.iat !== "number" ||
    claims.iat - LEEWAY_SECONDS > now ||
    now - claims.iat > MAX_AGE_SECONDS + LEEWAY_SECONDS
  ) {
    return fail("token_expired");
  }
  if (
    claims.nbf !== undefined &&
    (typeof claims.nbf !== "number" || claims.nbf - LEEWAY_SECONDS > now)
  ) {
    return fail("token_expired");
  }
  if (claims.nonce !== expected.nonce) return fail("token_nonce");
  if (
    expected.signedInSince !== undefined &&
    (typeof claims.auth_time !== "number" ||
      claims.auth_time + LEEWAY_SECONDS < expected.signedInSince ||
      claims.auth_time - LEEWAY_SECONDS > now)
  ) {
    return fail("token_not_fresh");
  }
  const subject = claims.sub;
  if (typeof subject !== "string" || !/^[!-~]{1,255}$/.test(subject)) return fail("token_subject");
  // Microsoft Entra ID: the tenant of the issuer, and no guest from another
  // tenant (whose own administrators set its address).
  const entra = ENTRA_ISSUER.exec(expected.issuer);
  if (entra !== null) {
    if (claims.tid !== entra[1]) return fail("token_tenant");
    if (claims.idp !== undefined && claims.idp !== expected.issuer) return fail("token_tenant");
  }
  // Google: only a Workspace account of one of the provider's domains (a
  // personal Google account under a work address has no `hd`).
  if (expected.issuer === GOOGLE_ISSUER && expected.anyGoogleAccount !== true) {
    const hd = claims.hd;
    if (typeof hd !== "string" || !(expected.emailDomains ?? []).includes(hd.toLowerCase())) {
      return fail("token_tenant");
    }
  }
  const email = claims.email;
  // Visible ASCII only, as accounts are stored: no character that lower-cases into another.
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[!-?A-~]+@[A-Za-z0-9.-]+$/.test(email)
  ) {
    return fail("email_missing");
  }
  const verified = claims.email_verified === true || claims.email_verified === "true";
  if (!verified && !expected.trustUnverifiedEmail) return fail("email_unverified");
  return { ok: true, value: Object.freeze({ email, subject }) };
}
