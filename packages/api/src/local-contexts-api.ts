/**
 * A Local Contexts Hub project's Labels and Notices, fetched for staff to
 * look over before saving them on a record (T-173c, D-601):
 *
 * - `GET /api/local-contexts/status`: `{ enabled }`, so a record's Labels
 *   panel shows "Fetch from the Hub" or the "enter them by hand" note.
 * - `GET /api/local-contexts/projects/:projectId`: `{ projectId, title,
 *   labels, unmatched }` (core's `labelsFromHubProject`). Nothing is stored:
 *   staff save the list through `PUT /api/records/:id/cultural-labels`, as
 *   any list, so who may change a record's Labels is decided there. Asking
 *   again refreshes them.
 *
 * Signed-in staff only, on the session's `search` bucket, loaded on first
 * use. The server, not the browser, asks the Hub, so the admin's Content
 * Security Policy keeps its own origin only. The request carries the
 * project ID (checked as a UUID first) and the deployment's Hub API key,
 * over HTTPS to the Hub's one host, public addresses only (`httpsGet`),
 * no redirect followed, at most `HUB_AT_ONCE` at a time, within
 * `HUB_TIMEOUT_MS`, at most `MAX_HUB_REPLY_BYTES` read. The key is never
 * logged or sent back; the log says only why a fetch failed.
 *
 * **Off unless set up:** `OCULUS_LOCAL_CONTEXTS_API_KEY` (from the
 * organization's Hub account; a Hub v2 project can't be read without one),
 * and `OCULUS_LOCAL_CONTEXTS_HUB=sandbox` to try the Hub's sandbox. A host
 * that blocks outgoing connections (T-111), or a Hub that is down or in
 * maintenance, answers 503 `hub_unavailable`: Labels are then entered by
 * hand, as before. `hub_refused` (503) is the Hub not taking the key; try it
 * with `npm run hub:check` (S-612, `hub-check-cli.ts`).
 *
 * **A key per organization (S-877, D-960):** when one install serves several
 * organizations, `OCULUS_LOCAL_CONTEXTS_API_KEYS` gives an organization its
 * own account's key (`<organization ID>=<key>`, separated by `;` or new
 * lines), so its own unlisted projects can be read; the others use the
 * shared key. Like the key, it lives in the server's environment, never in
 * the database. A setting that can't be read turns the fetch off for every
 * organization not in it (`keys_unreadable`), never quietly the shared key.
 */
import type { HubHost } from "@oculus/core/local-contexts-hub";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import type { ApiLogRecord, Handler } from "./staff-api.js";
import { httpsGet, type HttpGet } from "./update-github.js";

/** How long one fetch may take, in milliseconds. */
export const HUB_TIMEOUT_MS = 10_000;
/** Fetches running at once in this process, at most. */
export const HUB_AT_ONCE = 2;

export interface LocalContextsOptions {
  /** The Hub API key; the fetch is off without one. Never logged or sent back. */
  readonly apiKey?: string;
  /** The Hub's live service (default) or its sandbox. */
  readonly host?: HubHost;
}

/** The deployment's Hub settings from its environment (`OCULUS_LOCAL_CONTEXTS_*`). */
export function localContextsOptions(
  env: Readonly<Record<string, string | undefined>>,
): LocalContextsOptions {
  const key = (env.OCULUS_LOCAL_CONTEXTS_API_KEY ?? "").trim();
  const sandbox = (env.OCULUS_LOCAL_CONTEXTS_HUB ?? "").trim().toLowerCase() === "sandbox";
  // A key is one line of letters, digits and a few marks; anything else is no key.
  const usable = /^[A-Za-z0-9._~+/=-]{8,200}$/u.test(key);
  return { ...(usable ? { apiKey: key } : {}), host: sandbox ? "sandbox" : "live" };
}

/** The setting giving organizations their own key (S-877). */
export const LOCAL_CONTEXTS_KEYS_ENV = "OCULUS_LOCAL_CONTEXTS_API_KEYS";

const ORGANIZATION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The organizations' own keys from `OCULUS_LOCAL_CONTEXTS_API_KEYS`, and
 * whether any entry couldn't be read (no `=`, not an organization ID, not a
 * usable key, or an organization named twice). Never logged.
 */
export function localContextsOwnKeys(env: Readonly<Record<string, string | undefined>>): {
  readonly keys: ReadonlyMap<string, string>;
  readonly malformed: boolean;
} {
  const keys = new Map<string, string>();
  const twice = new Set<string>();
  let malformed = false;
  for (const entry of (env[LOCAL_CONTEXTS_KEYS_ENV] ?? "").split(/[;\n]/u)) {
    const text = entry.trim();
    if (text === "") continue;
    const at = text.indexOf("=");
    const id = at < 0 ? "" : text.slice(0, at).trim().toLowerCase();
    const key =
      at < 0
        ? undefined
        : localContextsOptions({ OCULUS_LOCAL_CONTEXTS_API_KEY: text.slice(at + 1) }).apiKey;
    if (!ORGANIZATION.test(id) || key === undefined || twice.has(id)) {
      malformed = true;
      continue;
    }
    if (keys.has(id)) {
      // Named twice: neither is taken, since which one was meant isn't known.
      keys.delete(id);
      twice.add(id);
      malformed = true;
      continue;
    }
    keys.set(id, key);
  }
  return { keys, malformed };
}

/** One organization's Hub settings: its own key, else the shared one. */
export interface OrganizationHub {
  readonly apiKey?: string;
  readonly host: HubHost;
  /** The key is the organization's own. */
  readonly own: boolean;
  /** Why there is no key although one was set up. */
  readonly problem?: "keys_unreadable";
}

/** The Hub settings for one organization (S-877). */
export function localContextsFor(
  env: Readonly<Record<string, string | undefined>>,
  organizationId: string,
): OrganizationHub {
  const shared = localContextsOptions(env);
  const host: HubHost = shared.host ?? "live";
  const { keys, malformed } = localContextsOwnKeys(env);
  const own = keys.get(organizationId.toLowerCase());
  if (own !== undefined) return { apiKey: own, host, own: true };
  if (malformed) return { host, own: false, problem: "keys_unreadable" };
  return { ...(shared.apiKey === undefined ? {} : { apiKey: shared.apiKey }), host, own: false };
}

interface Shared {
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** The deployment's environment (`OCULUS_LOCAL_CONTEXTS_*`) and, in tests, a transport. */
  readonly hub?: {
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly get?: HttpGet;
  };
}

class Unavailable extends Error {}

export function localContextsApiRoutes(shared: Shared): OculusRoute[] {
  const { log, signedIn } = shared;
  const env = shared.hub?.env ?? {};
  // Read once, when the routes load, as the shared key always was.
  const forOrganization = new Map<string, OrganizationHub>();
  const settingsFor = (organizationId: string): OrganizationHub => {
    let found = forOrganization.get(organizationId);
    if (found === undefined) {
      found = localContextsFor(env, organizationId);
      forOrganization.set(organizationId, found);
    }
    return found;
  };
  const get = shared.hub?.get ?? httpsGet;
  let running = 0;
  return [
    {
      method: "GET",
      path: "/api/local-contexts/status",
      handler: signedIn("read", false, (_request, _reply, { context }) => {
        const { apiKey, host, own, problem } = settingsFor(context.organizationId);
        return Promise.resolve({
          enabled: apiKey !== undefined,
          sandbox: host === "sandbox",
          own,
          ...(problem === undefined ? {} : { problem }),
        });
      }),
    },
    {
      method: "GET",
      path: "/api/local-contexts/projects/:projectId",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const { apiKey, host } = settingsFor(context.organizationId);
        if (apiKey === undefined) throw new Refusal(404, "hub_off");
        const {
          HUB_HOSTS,
          HUB_KEY_HEADER,
          MAX_HUB_REPLY_BYTES,
          hubProjectId,
          hubProjectUrl,
          labelsFromHubProject,
        } = await import("@oculus/core/local-contexts-hub");
        const projectId = hubProjectId(request.params.projectId);
        if (projectId === undefined) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              {
                path: ["projectId"],
                code: "invalid_project",
                message: "A Local Contexts project ID looks like 8-4-4-4-12 letters and digits.",
              },
            ],
          };
        }
        if (running >= HUB_AT_ONCE) throw new Refusal(503, "hub_busy");
        running++;
        const controller = new AbortController();
        const timer = setTimeout(() => {
          controller.abort();
        }, HUB_TIMEOUT_MS);
        try {
          const url = hubProjectUrl(projectId, host);
          if (url.protocol !== "https:" || url.port !== "" || url.hostname !== HUB_HOSTS[host]) {
            throw new Unavailable("host");
          }
          const answer = await get(
            url,
            {
              accept: "application/json",
              "user-agent": "Oculus (collections software)",
              [HUB_KEY_HEADER]: apiKey,
            },
            controller.signal,
          );
          let body: unknown;
          try {
            // No redirect is followed. 404: no such project, or a private one.
            if (answer.status === 404) throw new Refusal(404, "hub_project_not_found");
            // The key wasn't taken, or this project isn't open to it (S-612).
            if (answer.status === 401 || answer.status === 403) {
              throw new Refusal(503, "hub_refused");
            }
            if (answer.status !== 200) throw new Unavailable(`status ${String(answer.status)}`);
            const type = answer.header("content-type") ?? "";
            if (!/^application\/(?:[a-z.-]*\+)?json\s*(?:;|$)/i.test(type)) {
              throw new Unavailable("type");
            }
            const parts: Buffer[] = [];
            let size = 0;
            for await (const chunk of answer.body) {
              size += chunk.length;
              if (size > MAX_HUB_REPLY_BYTES) throw new Unavailable("too big");
              parts.push(chunk);
            }
            try {
              body = JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
            } catch {
              throw new Unavailable("not json");
            }
          } finally {
            answer.close();
          }
          const found = labelsFromHubProject(body, projectId);
          if (found === undefined) throw new Unavailable("not the project");
          return found;
        } catch (error) {
          if (error instanceof Refusal) {
            log({
              event: "local_contexts_fetch_failed",
              code: error.code === "hub_refused" ? "refused" : "not_found",
            });
            throw error;
          }
          // Why only: never the key, the project or the reply's text.
          const reason =
            error instanceof Unavailable
              ? error.message
              : controller.signal.aborted
                ? "timeout"
                : "connection";
          log({ event: "local_contexts_fetch_failed", code: reason });
          throw new Refusal(503, "hub_unavailable");
        } finally {
          clearTimeout(timer);
          running--;
        }
      }),
    },
  ];
}
