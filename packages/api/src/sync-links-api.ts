/**
 * Sync keys and links to other installs over HTTP (T-162c3, D-488; T-162c2a,
 * D-361), loaded on first use (one-request mode's start-up budget). System
 * managers only (the service checks); making, revoking, linking and
 * removing need a recent sign-in.
 *
 * - `GET /api/system/sync-keys`: `{ keys }`, never a secret.
 * - `POST /api/system/sync-keys` `{ name, setId, confirm: true }`: `201`,
 *   `{ key, secret }`, the secret shown this once (give it to the other
 *   install's link).
 * - `POST /api/system/sync-keys/:id/revoke` `{ confirm: true }`: `{ key }`.
 * - `GET /api/system/sync-links`: `{ links, hostsAllowed }`.
 * - `POST /api/system/sync-links` `{ name, url, remoteKey, syncKeyId,
 *   direction, everyMinutes, confirm: true }`: `201`, `{ link }`. The other
 *   install's key is sealed with `OCULUS_SECRET_KEY` before it is kept.
 * - `POST /api/system/sync-links/:id` `{ version, enabled?, direction?,
 *   everyMinutes?, runNow? }`: `{ link }`.
 * - `POST /api/system/sync-links/:id/remove` `{ confirm: true }`.
 * - `GET /api/system/sync-links/:id/conflicts` (T-162d, D-492): `{ linkId,
 *   name, direction, conflicts, failures }`: the records changed on both
 *   installs, each with its title here and any choice waiting for the next
 *   run, and the copies that keep failing.
 * - `GET /api/system/sync-links/:id/conflicts/:recordId`: `{ conflict, here,
 *   there, differences }`: this install's version as it travels beside the
 *   other install's, read from it now with the link's key (one request, the
 *   run's limits); `there` is `{ unavailable: <word> }` when it can't be
 *   read, and `{ ..., changed: true }` when it is no longer the version the
 *   run found. `differences` names the fields that differ.
 * - `POST /api/system/sync-links/:id/conflicts/:recordId` `{ keep,
 *   localHash, remoteHash, confirm: true }`: `{ conflict }`, the choice kept
 *   for the next run (which is made due). A stale choice: 409
 *   `conflict_changed`.
 * - `POST /api/system/sync-links/:id/failures/:recordId/retry`: the next run
 *   tries that record's copy again.
 * A link of another organization or a missing one: 404.
 */
import type { Queryable, SecretKeyring } from "@oculus/db";
import {
  openSecret,
  readSyncLinkSecret,
  sealSecret,
  syncLinkKeyContext,
} from "@oculus/db/on-demand";
import type { RecordService, SyncConflictHere } from "@oculus/service";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";
import {
  SyncTransportError,
  httpsSyncTransport,
  syncHostAllowed,
  syncHostsAllowed,
  type SyncTransport,
} from "./sync-transport.js";

interface Shared {
  /** Reads a link's sealed key to compare a conflict with the other install (T-162d). */
  readonly db?: Queryable;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** Seals the other install's key; without it no link can be made (503). */
  readonly keyring?: SecretKeyring;
  /** `OCULUS_SYNC_HOSTS`, to say which hosts a run may reach. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** How the other install is reached (the run's HTTPS transport unless a test gives one). */
  readonly transport?: SyncTransport;
}

/** The other install's version of a conflict's record, or why it can't be read. */
type There =
  | {
      readonly deleted: false;
      readonly version: number;
      readonly hash: string;
      readonly content: Readonly<Record<string, unknown>>;
      readonly changed: boolean;
    }
  | { readonly deleted: true; readonly changed: boolean }
  | { readonly unreadable: true }
  | { readonly unavailable: string };

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The top-level fields whose values differ between the two versions, sorted. */
export async function syncDifferences(
  here: Readonly<Record<string, unknown>> | undefined,
  there: Readonly<Record<string, unknown>> | undefined,
): Promise<readonly string[]> {
  if (here === undefined || there === undefined) return [];
  const { canonicalJson } = await import("@oculus/core/sync-plan");
  const keys = [...new Set([...Object.keys(here), ...Object.keys(there)])].sort();
  return keys.filter((k) => canonicalJson(here[k] ?? null) !== canonicalJson(there[k] ?? null));
}

export function syncLinkApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, keyring } = shared;
  const notFound = (result: { readonly issues: readonly { code: string }[] }, code: string) => {
    if (result.issues.some((i) => i.code === code)) throw new Refusal(404, "not_found");
  };
  /**
   * The other install's version of a conflict's record, read now with the
   * link's key: the run's rules (a listed host, https, the link's own
   * address, its transport's time and size limits). Never throws.
   */
  const readThere = async (
    organizationId: Parameters<typeof readSyncLinkSecret>[1],
    linkId: string,
    found: SyncConflictHere,
  ): Promise<There> => {
    const env = shared.env ?? {};
    const db = shared.db;
    if (db === undefined) return { unavailable: "not_set_up" };
    if (keyring === undefined) return { unavailable: "no_secret_key" };
    const link = await readSyncLinkSecret(db, organizationId, linkId);
    if (link === undefined) return { unavailable: "not_found" };
    const base = new URL(`${link.baseUrl}/`);
    if (!syncHostAllowed(base, syncHostsAllowed(env))) return { unavailable: "host_not_allowed" };
    const opened = openSecret(
      keyring,
      link.remoteKeyBox,
      syncLinkKeyContext(organizationId, linkId),
    );
    if (opened === undefined) return { unavailable: "key_unreadable" };
    const recordId = found.conflict.recordId;
    const url = new URL(`api/sync/contents?ids=${recordId}`, base);
    if (url.host !== base.host || url.protocol !== "https:")
      return { unavailable: "host_not_allowed" };
    const transport = shared.transport ?? httpsSyncTransport;
    let got: { status: number; json: unknown };
    try {
      got = await transport(
        "GET",
        url,
        { "x-oculus-sync-key": opened.toString("utf8") },
        undefined,
        AbortSignal.timeout(30_000),
      );
    } catch (error) {
      return { unavailable: error instanceof SyncTransportError ? error.code : "unreachable" };
    }
    if (got.status === 401) return { unavailable: "remote_key_refused" };
    // A record that left the set there answers as unknown.
    if (got.status === 422 || got.status === 404) return { unavailable: "not_in_set_there" };
    if (got.status !== 200 || !plainObject(got.json)) return { unavailable: "remote_contents" };
    const json = got.json;
    const listed = (key: string) => (Array.isArray(json[key]) ? (json[key] as unknown[]) : []);
    const remoteHash = found.conflict.remoteHash;
    for (const r of listed("records")) {
      if (
        plainObject(r) &&
        r.id === recordId &&
        typeof r.version === "number" &&
        typeof r.hash === "string" &&
        plainObject(r.content)
      ) {
        return {
          deleted: false,
          version: r.version,
          hash: r.hash,
          content: r.content,
          changed: r.hash !== remoteHash,
        };
      }
    }
    if (listed("deleted").includes(recordId)) {
      return { deleted: true, changed: remoteHash !== "deleted" };
    }
    if (listed("unreadable").includes(recordId)) return { unreadable: true };
    return { unavailable: "remote_contents" };
  };

  return [
    {
      method: "GET",
      path: "/api/system/sync-keys",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSyncKeys(context);
        return result.ok ? { keys: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-keys",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["name", "setId", "confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.makeSyncKey(context, body);
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-keys/:id/revoke",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.revokeSyncKey(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_key");
          return refused(result, reply, log);
        }
        return { key: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/system/sync-links",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSyncLinks(context);
        if (!result.ok) return refused(result, reply, log);
        return { links: result.value, hostsAllowed: syncHostsAllowed(shared.env ?? {}) };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["name", "url", "remoteKey", "syncKeyId", "direction", "everyMinutes", "confirm"],
          reply,
        );
        if (extra) return extra;
        recentSignIn(session);
        if (keyring === undefined) throw new Refusal(503, "no_secret_key");
        const result = await service.makeSyncLink(context, body, (secret, bound) =>
          sealSecret(keyring, Buffer.from(secret, "utf8"), bound),
        );
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return { link: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["version", "enabled", "direction", "everyMinutes", "runNow"],
          reply,
        );
        if (extra) return extra;
        const result = await service.changeSyncLink(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_link");
          if (result.issues.some((i) => i.code === "version_conflict")) {
            throw new Refusal(409, "version_conflict");
          }
          return refused(result, reply, log);
        }
        return { link: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/system/sync-links/:id/conflicts",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listSyncConflicts(context, request.params.id ?? "");
        if (!result.ok) {
          notFound(result, "unknown_link");
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/system/sync-links/:id/conflicts/:recordId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const linkId = request.params.id ?? "";
        const recordId = request.params.recordId ?? "";
        const result = await service.readSyncConflict(context, linkId, recordId);
        if (!result.ok) {
          notFound(result, "unknown_link");
          notFound(result, "unknown_conflict");
          return refused(result, reply, log);
        }
        const found = result.value;
        const there = await readThere(context.organizationId, linkId, found);
        const differences = await syncDifferences(
          "content" in found.here ? found.here.content : undefined,
          "content" in there ? there.content : undefined,
        );
        return {
          linkId: found.linkId,
          name: found.name,
          direction: found.direction,
          conflict: found.conflict,
          here: found.here,
          there,
          differences,
        };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id/conflicts/:recordId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["keep", "localHash", "remoteHash", "confirm"], reply);
        if (extra) return extra;
        const result = await service.settleSyncConflict(
          context,
          request.params.id ?? "",
          request.params.recordId ?? "",
          body,
        );
        if (!result.ok) {
          notFound(result, "unknown_link");
          notFound(result, "unknown_conflict");
          if (result.issues.some((i) => i.code === "conflict_changed")) {
            throw new Refusal(409, "conflict_changed");
          }
          return refused(result, reply, log);
        }
        return { conflict: result.value };
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id/failures/:recordId/retry",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result = await service.retrySyncCopy(
          context,
          request.params.id ?? "",
          request.params.recordId ?? "",
        );
        if (!result.ok) {
          notFound(result, "unknown_link");
          notFound(result, "unknown_failure");
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/system/sync-links/:id/remove",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["confirm"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.removeSyncLink(context, request.params.id ?? "", body);
        if (!result.ok) {
          notFound(result, "unknown_link");
          return refused(result, reply, log);
        }
        return result.value;
      }),
    },
  ];
}
