/**
 * Signing in with the organization's own accounts (T-156a, D-417): the
 * signed-out routes of single sign-on by OpenID Connect, beside the
 * password's (sign-in-api.ts, whose rules every request here follows: the
 * client address, the per-address limit before the database, and for the
 * post an `Origin` naming this host).
 *
 * - `GET /api/sign-in/providers`: the providers that are on, `{ providers:
 *   [{ id, label }] }`, for the sign-in screen's buttons. Empty on the
 *   desktop and where the admin's own origin isn't set.
 * - `POST /api/sign-in/providers/:id/start` (a credentials post, no body):
 *   starts a sign-in with that provider and answers `{ url }`, the
 *   provider's address the browser goes to. The PKCE verifier goes into
 *   this browser's `__Host-oculus_provider` cookie (10 minutes), the
 *   state's hash and the challenge into the database.
 * - `GET /api/sign-in/provider/callback?code&state`: where the provider
 *   sends the browser back. Used once, only in the browser that started it
 *   (its cookie), the code is exchanged, the ID token checked
 *   (openid-connect.ts) and a session **waiting for its second step** made
 *   for the existing, active account with that address in the provider's
 *   domains, who has an authenticator app in use (D-417: an emailed code
 *   could go to the provider's own mailbox) and whose provider account is
 *   the one tied to them. The browser is then sent (303) to the code
 *   screen, exactly as after a right password. Any failure sends it to
 *   `/sign-in?provider=failed`, which says one thing; the reason is logged
 *   as a fixed code, never a value from the provider.
 * - `GET /api/reauthenticate/provider` and `POST …/start` (S-442, D-740):
 *   for someone signed in with a provider, confirming it's them before a
 *   sensitive change with that provider in place of the password. `start`
 *   (their own session, its CSRF token) answers the provider's address,
 *   asking for a fresh sign-in; the same callback then keeps, for that
 *   session only, that they signed in there again (`auth_time` after the
 *   start, the tied account), and sends the browser to
 *   `/sign-in?provider=confirmed` (or `not_confirmed`). It never makes or
 *   changes a session: `POST /api/reauthenticate` with Oculus's own code does.
 */
import { randomBytes } from "node:crypto";
import { clientLabel } from "@oculus/core";
import { endSession, pendingSignInState, type Database, type SecretKeyring } from "@oculus/db";
import {
  beginProviderSession,
  confirmWithProvider,
  enabledSignInProviders,
  openSignInProvider,
  pkceChallenge,
  providerToConfirmWith,
  startProviderSignIn,
  takeProviderSignIn,
} from "@oculus/db/on-demand";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import {
  authorizationUrl,
  exchangeCode,
  verifyIdToken,
  type ProviderFailure,
} from "./openid-connect.js";
import { providerDocuments } from "./provider-documents.js";
import { publicFetch } from "./public-fetch.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { RateLimited } from "./sign-in-api.js";
import type { ApiLogRecord } from "./staff-api.js";

/** How the admin's server signs in with providers. */
export interface ProviderSignInOptions {
  /**
   * The admin's own origin (`OCULUS_ADMIN_ORIGIN`): the callback address
   * registered with each provider is `<origin>/api/sign-in/provider/callback`.
   */
  readonly adminOrigin: string;
  /** Reaches the providers (tests give a fake); default `publicFetch`: public addresses only. */
  readonly fetch?: typeof fetch;
}

/** The callback's path, registered with each provider as `<admin origin><path>`. */
export const PROVIDER_CALLBACK_PATH = "/api/sign-in/provider/callback";

/** How long the browser's verifier cookie lasts: the started sign-in's 10 minutes. */
const VERIFIER_COOKIE_SECONDS = 10 * 60;

/** Where a failed sign-in with a provider ends: the sign-in screen says it didn't work. */
const FAILED = "/sign-in?provider=failed";
/** Where confirming with a provider ends, in its own tab (S-442). */
const CONFIRMED = "/sign-in?provider=confirmed";
const NOT_CONFIRMED = "/sign-in?provider=not_confirmed";

/** What the routes take from `signInRoutes`. */
export interface ProviderRouteDeps {
  /** The desktop version lets its one person in without signing in (S-3760). */
  readonly opens?: boolean;
  readonly db: Database;
  readonly keys: SecretKeyring;
  readonly options: ProviderSignInOptions | undefined;
  readonly sourceOf: (request: OculusRequest) => string;
  readonly limitAddress: (source: string) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  readonly onError: (operation: string) => (error: unknown) => void;
  /** The body must be an empty JSON object (sign-in-api's `textBody(request, [])`). */
  readonly emptyBody: (request: OculusRequest) => void;
  /** The caller's full session's token (on a post, its CSRF token checked). */
  readonly fullSessionToken: (request: OculusRequest, post: boolean) => Promise<string>;
}

const random43 = (): string => randomBytes(32).toString("base64url");

/** One query parameter given once, or `undefined`. */
function queryText(request: OculusRequest, name: string): string | undefined {
  const value = request.query[name];
  return typeof value === "string" && value.length <= 4096 ? value : undefined;
}

export function providerSignInRoutes(deps: ProviderRouteDeps): OculusRoute[] {
  const { db, keys, options, sourceOf, limitAddress, log, onError } = deps;
  const fetcher = options?.fetch ?? publicFetch;
  const documents = providerDocuments(db, fetcher, onError);
  const origin = options === undefined ? undefined : new URL(options.adminOrigin).origin;

  function refusedReason(reason: ProviderFailure | "state" | "provider" | "account" | "denied") {
    log({ event: "provider_sign_in_failed", code: reason });
  }

  /** Sends the browser on (by default to "that didn't work"), its verifier cookie cleared. */
  function back(reply: OculusReply, location = FAILED): unknown {
    reply.clearCookie(OCULUS_COOKIES.provider);
    reply.status(303).header("location", location);
    return undefined;
  }

  /**
   * Starts a trip to provider `id`: a sign-in, or with `confirmToken` a
   * fresh sign-in to confirm that session. Gives the address to go to.
   */
  async function begin(
    reply: OculusReply,
    id: string,
    confirmToken?: string,
  ): Promise<{ url: string }> {
    if (origin === undefined) throw new Refusal(404, "not_found");
    let provider;
    try {
      provider = await openSignInProvider(db, keys, id);
    } catch (error) {
      onError("openSignInProvider")(error);
      throw new Refusal(503, "unavailable");
    }
    if (provider === undefined) throw new Refusal(404, "not_found");
    const metadata = await documents.metadata(provider.issuer);
    if (!metadata.ok) {
      refusedReason(metadata.reason);
      throw new Refusal(502, "provider_unreachable");
    }
    const state = random43();
    const verifier = random43();
    const nonce = random43();
    const redirectUri = `${origin}${PROVIDER_CALLBACK_PATH}`;
    const codeChallenge = pkceChallenge(verifier);
    let started: boolean | "too_many";
    try {
      started = await startProviderSignIn(db, {
        providerId: provider.id,
        state,
        codeChallenge,
        nonce,
        redirectUri,
        ...(confirmToken === undefined ? {} : { confirmToken }),
      });
    } catch (error) {
      onError("startProviderSignIn")(error);
      throw new Refusal(503, "unavailable");
    }
    if (started === "too_many") {
      log({ event: "provider_sign_in_failed", code: "too_many" });
      throw new RateLimited();
    }
    if (!started) throw new Refusal(404, "not_found");
    reply.setCookie(OCULUS_COOKIES.provider, verifier, {
      maxAgeSeconds: VERIFIER_COOKIE_SECONDS,
    });
    return {
      url: authorizationUrl(metadata.value, {
        clientId: provider.clientId,
        redirectUri,
        state,
        nonce,
        codeChallenge,
        ...(confirmToken === undefined ? {} : { fresh: true }),
      }),
    };
  }

  /** The provider a session may be confirmed with, or `undefined`. */
  async function toConfirmWith(token: string) {
    if (origin === undefined) return undefined;
    try {
      return await providerToConfirmWith(db, token);
    } catch (error) {
      onError("providerToConfirmWith")(error);
      throw new Refusal(503, "unavailable");
    }
  }

  return [
    {
      method: "GET",
      path: "/api/sign-in/providers",
      handler: async (request) => {
        await limitAddress(sourceOf(request));
        // S-3760: whether this computer's Oculus lets its person straight in.
        const opens = deps.opens === true ? { opens: true } : {};
        if (origin === undefined) return { providers: [], ...opens };
        return { providers: await enabledSignInProviders(db) };
      },
    },
    {
      method: "POST",
      path: "/api/sign-in/providers/:id/start",
      credentials: true,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        deps.emptyBody(request);
        await limitAddress(source);
        return begin(reply, request.params.id ?? "");
      },
    },
    {
      method: "GET",
      path: "/api/reauthenticate/provider",
      handler: async (request) => {
        const token = await deps.fullSessionToken(request, false);
        return { provider: (await toConfirmWith(token)) ?? null };
      },
    },
    {
      method: "POST",
      path: "/api/reauthenticate/provider/start",
      credentials: true,
      handler: async (request, reply) => {
        const token = await deps.fullSessionToken(request, true);
        deps.emptyBody(request);
        const provider = await toConfirmWith(token);
        if (provider === undefined) throw new Refusal(404, "not_found");
        return begin(reply, provider.id, token);
      },
    },
    {
      method: "GET",
      path: PROVIDER_CALLBACK_PATH,
      handler: async (request, reply) => {
        const source = sourceOf(request);
        await limitAddress(source);
        if (origin === undefined) throw new Refusal(404, "not_found");
        const code = queryText(request, "code");
        let taken;
        try {
          taken = await takeProviderSignIn(
            db,
            queryText(request, "state"),
            request.cookies[OCULUS_COOKIES.provider],
          );
        } catch (error) {
          onError("takeProviderSignIn")(error);
          return back(reply);
        }
        if (!taken.ok) {
          refusedReason("state");
          return back(reply);
        }
        const confirms = taken.confirms;
        const didnt = confirms === undefined ? FAILED : NOT_CONFIRMED;
        // The person said no at the provider, or it answered with an error
        // (only now, so a stranger's link can't end a sign-in under way).
        if (request.query.error !== undefined || code === undefined || code === "") {
          refusedReason("denied");
          return back(reply, didnt);
        }
        let provider;
        try {
          provider = await openSignInProvider(db, keys, taken.providerId);
        } catch (error) {
          onError("openSignInProvider")(error);
          return back(reply, didnt);
        }
        if (provider === undefined) {
          refusedReason("provider");
          return back(reply, didnt);
        }
        const metadata = await documents.metadata(provider.issuer);
        if (!metadata.ok) {
          refusedReason(metadata.reason);
          return back(reply, didnt);
        }
        const idToken = await exchangeCode(fetcher, metadata.value, {
          clientId: provider.clientId,
          clientSecret: provider.clientSecret,
          code,
          redirectUri: taken.redirectUri,
          codeVerifier: request.cookies[OCULUS_COOKIES.provider] ?? "",
        });
        if (!idToken.ok) {
          // The kept addresses may be old: the next sign-in fetches them again.
          await documents.forget(provider.issuer);
          refusedReason(idToken.reason);
          return back(reply, didnt);
        }
        const identity = await documents.withKeys(metadata.value, (keySet) =>
          verifyIdToken(idToken.value, keySet, {
            issuer: provider.issuer,
            clientId: provider.clientId,
            nonce: taken.nonce,
            trustUnverifiedEmail: provider.trustUnverifiedEmail,
            emailDomains: provider.emailDomains,
            ...(confirms === undefined ? {} : { signedInSince: confirms.startedAtSeconds }),
          }),
        );
        if (!identity.ok) {
          refusedReason(identity.reason);
          return back(reply, didnt);
        }
        if (confirms !== undefined) {
          let confirmed = false;
          try {
            confirmed = await confirmWithProvider(db, {
              providerId: provider.id,
              sessionId: confirms.sessionId,
              token: request.cookies[OCULUS_COOKIES.session] ?? "",
              email: identity.value.email,
              subject: identity.value.subject,
            });
          } catch (error) {
            onError("confirmWithProvider")(error);
          }
          if (!confirmed) refusedReason("account");
          return back(reply, confirmed ? CONFIRMED : NOT_CONFIRMED);
        }
        const label = clientLabel(request.headers["user-agent"]);
        const begun = await beginProviderSession(
          db,
          {
            providerId: provider.id,
            email: identity.value.email,
            subject: identity.value.subject,
            ...(label === undefined ? {} : { clientLabel: label }),
          },
          { onError: onError("beginProviderSession") },
        );
        if (!begun.ok) {
          refusedReason("account");
          return back(reply, didnt);
        }
        // A session this browser held before is ended: one sign-in, one session.
        const previous = request.cookies[OCULUS_COOKIES.session];
        if (previous !== undefined && previous !== begun.token) {
          await endSession(db, previous, { onError: onError("endSession") });
        }
        reply.clearCookie(OCULUS_COOKIES.provider);
        const state = await pendingSignInState(db, begun.token, {
          onError: onError("pendingState"),
        });
        reply.setCookie(OCULUS_COOKIES.session, begun.token);
        reply
          .status(303)
          .header(
            "location",
            state.ok && state.next === "set_up" ? "/sign-in/set-up" : "/sign-in/code",
          );
        return undefined;
      },
    },
  ];
}
