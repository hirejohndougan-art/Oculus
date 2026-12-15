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
 */
import { randomBytes } from "node:crypto";
import { clientLabel } from "@oculus/core";
import { endSession, pendingSignInState, type Database, type SecretKeyring } from "@oculus/db";
import {
  beginProviderSession,
  enabledSignInProviders,
  openSignInProvider,
  pkceChallenge,
  startProviderSignIn,
  takeProviderSignIn,
} from "@oculus/db/on-demand";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import {
  authorizationUrl,
  discoverProvider,
  exchangeCode,
  fetchKeys,
  verifyIdToken,
  type ProviderFailure,
} from "./openid-connect.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import type { ApiLogRecord } from "./staff-api.js";

/** How the admin's server signs in with providers. */
export interface ProviderSignInOptions {
  /**
   * The admin's own origin (`OCULUS_ADMIN_ORIGIN`): the callback address
   * registered with each provider is `<origin>/api/sign-in/provider/callback`.
   */
  readonly adminOrigin: string;
  /** Reaches the providers (tests give a fake); default the global `fetch`. */
  readonly fetch?: typeof fetch;
}

/** The callback's path, registered with each provider as `<admin origin><path>`. */
export const PROVIDER_CALLBACK_PATH = "/api/sign-in/provider/callback";

/** How long the browser's verifier cookie lasts: the started sign-in's 10 minutes. */
const VERIFIER_COOKIE_SECONDS = 10 * 60;

/** Where a failed sign-in with a provider ends: the sign-in screen says it didn't work. */
const FAILED = "/sign-in?provider=failed";

/** What the routes take from `signInRoutes`. */
export interface ProviderRouteDeps {
  readonly db: Database;
  readonly keys: SecretKeyring;
  readonly options: ProviderSignInOptions | undefined;
  readonly sourceOf: (request: OculusRequest) => string;
  readonly limitAddress: (source: string) => Promise<void>;
  readonly log: (record: ApiLogRecord) => void;
  readonly onError: (operation: string) => (error: unknown) => void;
  /** The body must be an empty JSON object (sign-in-api's `textBody(request, [])`). */
  readonly emptyBody: (request: OculusRequest) => void;
}

const random43 = (): string => randomBytes(32).toString("base64url");

/** One query parameter given once, or `undefined`. */
function queryText(request: OculusRequest, name: string): string | undefined {
  const value = request.query[name];
  return typeof value === "string" && value.length <= 4096 ? value : undefined;
}

export function providerSignInRoutes(deps: ProviderRouteDeps): OculusRoute[] {
  const { db, keys, options, sourceOf, limitAddress, log, onError } = deps;
  const fetcher = options?.fetch ?? fetch;
  const origin = options === undefined ? undefined : new URL(options.adminOrigin).origin;

  function refusedReason(reason: ProviderFailure | "state" | "provider" | "account" | "denied") {
    log({ event: "provider_sign_in_failed", code: reason });
  }

  /** Sends the browser to the sign-in screen's "that didn't work", its verifier cookie cleared. */
  function failed(reply: OculusReply): unknown {
    reply.clearCookie(OCULUS_COOKIES.provider);
    reply.status(303).header("location", FAILED);
    return undefined;
  }

  return [
    {
      method: "GET",
      path: "/api/sign-in/providers",
      handler: async (request) => {
        await limitAddress(sourceOf(request));
        if (origin === undefined) return { providers: [] };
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
        if (origin === undefined) throw new Refusal(404, "not_found");
        const id = request.params.id ?? "";
        let provider;
        try {
          provider = await openSignInProvider(db, keys, id);
        } catch (error) {
          onError("openSignInProvider")(error);
          throw new Refusal(503, "unavailable");
        }
        if (provider === undefined) throw new Refusal(404, "not_found");
        const metadata = await discoverProvider(fetcher, provider.issuer);
        if (!metadata.ok) {
          refusedReason(metadata.reason);
          throw new Refusal(502, "provider_unreachable");
        }
        const state = random43();
        const verifier = random43();
        const nonce = random43();
        const redirectUri = `${origin}${PROVIDER_CALLBACK_PATH}`;
        const codeChallenge = pkceChallenge(verifier);
        let started: boolean;
        try {
          started = await startProviderSignIn(db, {
            providerId: provider.id,
            state,
            codeChallenge,
            nonce,
            redirectUri,
          });
        } catch (error) {
          onError("startProviderSignIn")(error);
          throw new Refusal(503, "unavailable");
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
          }),
        };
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
          return failed(reply);
        }
        if (!taken.ok) {
          refusedReason("state");
          return failed(reply);
        }
        // The person said no at the provider, or it answered with an error
        // (only now, so a stranger's link can't end a sign-in under way).
        if (request.query.error !== undefined || code === undefined || code === "") {
          refusedReason("denied");
          return failed(reply);
        }
        let provider;
        try {
          provider = await openSignInProvider(db, keys, taken.providerId);
        } catch (error) {
          onError("openSignInProvider")(error);
          return failed(reply);
        }
        if (provider === undefined) {
          refusedReason("provider");
          return failed(reply);
        }
        const metadata = await discoverProvider(fetcher, provider.issuer);
        if (!metadata.ok) {
          refusedReason(metadata.reason);
          return failed(reply);
        }
        const idToken = await exchangeCode(fetcher, metadata.value, {
          clientId: provider.clientId,
          clientSecret: provider.clientSecret,
          code,
          redirectUri: taken.redirectUri,
          codeVerifier: request.cookies[OCULUS_COOKIES.provider] ?? "",
        });
        if (!idToken.ok) {
          refusedReason(idToken.reason);
          return failed(reply);
        }
        const keySet = await fetchKeys(fetcher, metadata.value);
        if (!keySet.ok) {
          refusedReason(keySet.reason);
          return failed(reply);
        }
        const identity = verifyIdToken(idToken.value, keySet.value, {
          issuer: provider.issuer,
          clientId: provider.clientId,
          nonce: taken.nonce,
          trustUnverifiedEmail: provider.trustUnverifiedEmail,
          emailDomains: provider.emailDomains,
        });
        if (!identity.ok) {
          refusedReason(identity.reason);
          return failed(reply);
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
          return failed(reply);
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
