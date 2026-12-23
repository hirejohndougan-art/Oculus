/**
 * Visitors signing in to a public site with a Google or Microsoft account
 * (S-655, D-801), beside the emailed code (visitor-pages.ts, which loads
 * this). OpenID Connect by the staff's relying party (openid-connect.ts,
 * T-156), with rules of its own, since anyone at all may have an account
 * there:
 *
 * - **Two providers, at fixed addresses.** Nobody types one, so the server
 *   is never sent anywhere else. Starting reaches no one: the browser goes
 *   to the provider's own sign-in address. Only a callback that belongs to
 *   a sign-in this browser started makes the server ask the provider.
 * - **The address must be one the provider answers for.** Google: verified,
 *   and either Gmail's or a Workspace account's (Google says it doesn't
 *   answer for others: such an address may have changed hands since).
 *   Microsoft: `xms_edov`, its word that the address's domain is its
 *   owner's; its plain `email` can be anything a tenant's administrator
 *   typed, so without that claim, or for a guest of a tenant, it is
 *   refused. Those visitors use the emailed code.
 * - **Microsoft's issuer** is the tenant's the token names, which must match
 *   its `tid`, and the signing key must be one Microsoft lists for it.
 * - **Only back to the site's own address:** where the provider sends the
 *   browser is made from the site's configured address, never the request,
 *   and where it goes after that is always the site's account page.
 * - Every failure is one answer; its reason is logged as a fixed code.
 */
import { randomBytes } from "node:crypto";
import {
  VISITOR_PROVIDER_SECONDS,
  finishVisitorProvider,
  isVisitorProvider,
  openVisitorProvider,
  startVisitorProvider,
  takeVisitorProvider,
  type VisitorIdentity,
  type VisitorProvider,
} from "@oculus/db/on-demand";
import { OCULUS_COOKIES } from "./cookies.js";
import { VISITOR_SIGN_IN_AT } from "./headers.js";
import {
  authorizationUrl,
  decodePart,
  discoverProvider,
  exchangeCode,
  fetchKeys,
  verifyIdToken,
  type Jwk,
  type ProviderFailure,
  type ProviderResult,
} from "./openid-connect.js";
import type { VisitorPageRequest } from "./visitor-pages.js";

interface Fixed {
  readonly name: string;
  /** Where its discovery document is, and the issuer that document names. */
  readonly discovery: string;
  readonly issuer: string;
  readonly authorizationEndpoint: string;
}

const GOOGLE = "https://accounts.google.com";
const MICROSOFT = "https://login.microsoftonline.com";

export const PROVIDER_FACTS: Readonly<Record<VisitorProvider, Fixed>> = Object.freeze({
  google: Object.freeze({
    name: "Google",
    discovery: GOOGLE,
    issuer: GOOGLE,
    authorizationEndpoint: VISITOR_SIGN_IN_AT.google,
  }),
  microsoft: Object.freeze({
    name: "Microsoft",
    discovery: `${MICROSOFT}/common/v2.0`,
    issuer: `${MICROSOFT}/{tenantid}/v2.0`,
    authorizationEndpoint: VISITOR_SIGN_IN_AT.microsoft,
  }),
});

/** The origins a sign-in button's form ends at, for the page's form-action. */
export const providerOrigins = (offered: readonly VisitorProvider[]): string[] =>
  offered.map((p) => new URL(PROVIDER_FACTS[p].authorizationEndpoint).origin);

/** Where a provider sends the browser back to, under the site's own address. */
export const visitorCallbackPath = (provider: VisitorProvider): string =>
  `/site/account/provider/${provider}/callback`;

const TENANT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const yes = (value: unknown): boolean =>
  value === true || value === 1 || value === "1" || value === "true";
const refuse = (reason: ProviderFailure): ProviderResult<VisitorIdentity> => ({
  ok: false,
  reason,
});

/**
 * Checks a provider's ID token (the staff's checks: signature, issuer,
 * audience, times, nonce, subject), then that the provider answers for the
 * address in it (see the module's header).
 */
export function verifyVisitorToken(
  provider: VisitorProvider,
  idToken: string,
  keys: readonly Jwk[],
  expected: { readonly clientId: string; readonly nonce: string; readonly now?: number },
): ProviderResult<VisitorIdentity> {
  // Read before it is trusted only to say which issuer it must then prove.
  const claims = decodePart(idToken.split(".")[1]);
  if (claims === undefined) return refuse("token_malformed");
  if (provider === "google") {
    const checked = verifyIdToken(idToken, keys, {
      ...expected,
      issuer: GOOGLE,
      trustUnverifiedEmail: false,
      anyGoogleAccount: true,
    });
    if (!checked.ok) return checked;
    const { email, subject } = checked.value;
    const workspace = typeof claims.hd === "string" && claims.hd !== "";
    if (!workspace && !email.toLowerCase().endsWith("@gmail.com"))
      return refuse("email_unverified");
    return { ok: true, value: Object.freeze({ issuer: GOOGLE, subject, email }) };
  }
  const tenant = claims.tid;
  if (typeof tenant !== "string" || !TENANT.test(tenant)) return refuse("token_tenant");
  const issuer = `${MICROSOFT}/${tenant}/v2.0`;
  // A key Microsoft lists for one tenant signs for no other.
  const theirs = keys.filter(
    (k) =>
      k.issuer === undefined ||
      (typeof k.issuer === "string" && k.issuer.replace("{tenantid}", tenant) === issuer),
  );
  const checked = verifyIdToken(idToken, theirs, {
    ...expected,
    issuer,
    // `email_verified` isn't Microsoft's; its own claim is asked for next.
    trustUnverifiedEmail: true,
  });
  if (!checked.ok) return checked;
  if (!yes(claims.xms_edov) || claims.email_verified === false) return refuse("email_unverified");
  const { email, subject } = checked.value;
  return { ok: true, value: Object.freeze({ issuer, subject, email }) };
}

const random43 = (): string => randomBytes(32).toString("base64url");

/** The provider the address names, when this server can sign visitors in with one. */
export function askedProvider(r: VisitorPageRequest): VisitorProvider | undefined {
  const provider = r.request.params.provider;
  return isVisitorProvider(provider) && r.providers !== undefined ? provider : undefined;
}

/**
 * Starts a sign-in: the provider's address for the browser to go to, its half
 * of the sign-in in its cookie. `undefined` when the site doesn't offer it.
 */
export async function startProvider(
  r: VisitorPageRequest,
  provider: VisitorProvider,
): Promise<string | undefined> {
  const { site, providers } = r;
  if (providers === undefined) return undefined;
  const redirectUri = `${providers.address}${visitorCallbackPath(provider)}`;
  const state = random43();
  const verifier = random43();
  const nonce = random43();
  const started = await startVisitorProvider(r.db, site.organizationId, site.siteId, provider, {
    state,
    verifier,
    nonce,
    redirectUri,
  });
  if (started === undefined) return undefined;
  // Lax, not Strict: the provider's redirect back must bring it.
  r.reply.setCookie(OCULUS_COOKIES.visitorProvider, verifier, {
    maxAgeSeconds: VISITOR_PROVIDER_SECONDS,
  });
  const { issuer, authorizationEndpoint } = PROVIDER_FACTS[provider];
  return authorizationUrl(
    { issuer, authorizationEndpoint, tokenEndpoint: "", jwksUri: "", secretInForm: false },
    { clientId: started.clientId, redirectUri, state, nonce, codeChallenge: started.codeChallenge },
  );
}

/** One query parameter given once, or `undefined`. */
function asked(r: VisitorPageRequest, name: string): string | undefined {
  const value = r.request.query[name];
  return typeof value === "string" && value !== "" && value.length <= 4096 ? value : undefined;
}

/** Finishes a sign-in the provider sent the browser back from; a new session's token, or `undefined`. */
export async function finishProvider(
  r: VisitorPageRequest,
  provider: VisitorProvider,
): Promise<string | undefined> {
  const { site, db, providers } = r;
  if (providers === undefined) return undefined;
  const failed = (
    code: ProviderFailure | "state" | "provider" | "account" | "denied",
  ): string | undefined => {
    providers.failed(code);
    return undefined;
  };
  const verifier = r.request.cookies[OCULUS_COOKIES.visitorProvider];
  const taken = await takeVisitorProvider(
    db,
    site.organizationId,
    site.siteId,
    provider,
    asked(r, "state"),
    verifier,
  );
  if (taken === undefined || verifier === undefined) return failed("state");
  const code = asked(r, "code");
  if (r.request.query.error !== undefined || code === undefined) return failed("denied");
  const details = await openVisitorProvider(
    db,
    providers.keyring,
    site.organizationId,
    site.siteId,
    provider,
  );
  if (details === undefined) return failed("provider");
  const fetcher = providers.fetch ?? fetch;
  const facts = PROVIDER_FACTS[provider];
  const metadata = await discoverProvider(fetcher, facts.discovery, facts.issuer);
  if (!metadata.ok) return failed(metadata.reason);
  const idToken = await exchangeCode(fetcher, metadata.value, {
    clientId: details.clientId,
    clientSecret: details.clientSecret,
    code,
    redirectUri: taken.redirectUri,
    codeVerifier: verifier,
  });
  if (!idToken.ok) return failed(idToken.reason);
  const keys = await fetchKeys(fetcher, metadata.value);
  if (!keys.ok) return failed(keys.reason);
  const identity = verifyVisitorToken(provider, idToken.value, keys.value, {
    clientId: details.clientId,
    nonce: taken.nonce,
  });
  if (!identity.ok) return failed(identity.reason);
  const done = await finishVisitorProvider(
    db,
    site.organizationId,
    site.siteId,
    provider,
    details.version,
    identity.value,
  );
  return done === undefined ? failed("account") : done.token;
}
