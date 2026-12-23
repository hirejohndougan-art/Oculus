/**
 * Links to other installs for running a sync (T-162c3, D-488): made,
 * changed and removed by system managers, run by the background job
 * (`packages/api/src/sync-runner.ts`). Loaded on demand.
 *
 * A link names the other install, its https address, the other install's
 * sync key for its set (sealed by the caller with the secret key: the
 * service never keeps it in clear), and one of the person's own live sync
 * keys here, whose set and maker the run acts as (D-361: a key reaches only
 * its maker's own set). Nothing runs unless a link exists and is on, and
 * the address's host is in `OCULUS_SYNC_HOSTS` (checked by the run).
 */
import { randomUUID } from "node:crypto";
import { issue, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_SYNC_LINKS,
  SYNC_LINK_DIRECTIONS,
  deleteSyncLink,
  insertSyncLink,
  listSyncKeys,
  listSyncLinks,
  readSyncLink,
  syncLinkKeyContext,
  updateSyncLink,
  type SyncLinkDirection,
  type SyncLinkRow,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The other install's key, as its install shows it once (D-361). */
const REMOTE_KEY = /^os_[A-Za-z0-9_-]{43}$/;
export const MIN_SYNC_MINUTES = 15;
export const MAX_SYNC_MINUTES = 10_080;

/** Seals the other install's key for the link (the caller holds the secret key). */
export type SealSyncKey = (secret: string, context: string) => Buffer;

/** What a link's sealed key is bound to (additional data): this organization and link only. */
export function syncLinkSealContext(organizationId: string, linkId: string): string {
  return syncLinkKeyContext(organizationId, linkId);
}

export interface SyncLinkOperations {
  listSyncLinks(context: unknown): Promise<ServiceResult<readonly SyncLinkRow[]>>;
  makeSyncLink(
    context: unknown,
    input: unknown,
    seal: SealSyncKey,
  ): Promise<ServiceResult<SyncLinkRow>>;
  changeSyncLink(
    context: unknown,
    linkId: unknown,
    input: unknown,
  ): Promise<ServiceResult<SyncLinkRow>>;
  removeSyncLink(
    context: unknown,
    linkId: unknown,
    input: unknown,
  ): Promise<ServiceResult<{ readonly id: string; readonly removed: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_LINK = (): ServiceRefusal =>
  refusal(["linkId"], "unknown_link", "There is no such sync link here.");

function plain(input: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : undefined;
}

/**
 * The other install's address as kept: `https://host[:port][/path]`, lower
 * case host, no user, query or fragment, no trailing slash. Undefined when
 * it isn't one.
 */
export function syncBaseUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 300 || value.trim() !== value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
  if (url.search !== "" || url.hash !== "") return undefined;
  if (!/^[a-z0-9.-]+$/.test(url.hostname) || url.hostname.startsWith(".")) return undefined;
  const path = url.pathname.replace(/\/+$/, "");
  if (!/^(\/[A-Za-z0-9._~-]+)*$/.test(path)) return undefined;
  return `https://${url.host}${path}`;
}

function oneLineName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.trim() !== value || value === "" || value.length > 100) return undefined;
  // No control characters (the name goes into the change log's reasons).
  for (const ch of value) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 32 || c === 127 || (c >= 0x80 && c <= 0x9f)) return undefined;
  }
  return value;
}

function minutes(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= MIN_SYNC_MINUTES &&
    value <= MAX_SYNC_MINUTES
    ? value
    : undefined;
}

function direction(value: unknown): SyncLinkDirection | undefined {
  return (SYNC_LINK_DIRECTIONS as readonly unknown[]).includes(value)
    ? (value as SyncLinkDirection)
    : undefined;
}

export function syncLinkOperations(run: Runner): SyncLinkOperations {
  async function manager(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; userId: string } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    return { ok: true, userId: access.userId };
  }

  return {
    listSyncLinks(context) {
      return run("listSyncLinks", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        return { ok: true, value: await listSyncLinks(tx, who.organizationId) };
      });
    },

    makeSyncLink(context, input, seal) {
      return run("makeSyncLink", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const body = plain(input);
        const keys = ["name", "url", "remoteKey", "syncKeyId", "direction", "everyMinutes"];
        const shape = `Send { ${keys.join(", ")}, confirm }.`;
        if (body === undefined) return refusal([], "invalid_request", shape);
        for (const key of Object.keys(body)) {
          if (![...keys, "confirm"].includes(key)) return refusal([key], "unknown_property", shape);
        }
        const name = oneLineName(body.name);
        if (name === undefined) {
          return refusal(["name"], "invalid_name", "Name the other install in one line.");
        }
        const baseUrl = syncBaseUrl(body.url);
        if (baseUrl === undefined) {
          return refusal(
            ["url"],
            "invalid_url",
            "Give the other install's address, starting https://, with no query.",
          );
        }
        const remoteKey = body.remoteKey;
        if (typeof remoteKey !== "string" || !REMOTE_KEY.test(remoteKey)) {
          return refusal(
            ["remoteKey"],
            "invalid_key",
            "Paste the sync key the other install showed when it was made (it starts os_).",
          );
        }
        const dir = body.direction === undefined ? "both" : direction(body.direction);
        if (dir === undefined) {
          return refusal(["direction"], "invalid_direction", "both, pull or push.");
        }
        const every = body.everyMinutes === undefined ? 60 : minutes(body.everyMinutes);
        if (every === undefined) {
          return refusal(
            ["everyMinutes"],
            "invalid_interval",
            `Run every ${String(MIN_SYNC_MINUTES)} to ${String(MAX_SYNC_MINUTES)} minutes.`,
          );
        }
        // One of the person's own live keys here (D-361: a key acts as its
        // maker in its maker's own set); anyone else's answers as missing.
        const own = (await listSyncKeys(tx, who.organizationId)).find(
          (k) => k.id === body.syncKeyId && k.revokedAt === null && k.createdBy === may.userId,
        );
        if (own === undefined) {
          return refusal(
            ["syncKeyId"],
            "unknown_key",
            "Choose one of your own sync keys here that isn't revoked.",
          );
        }
        if (body.confirm !== true) {
          return refusal(
            ["confirm"],
            "confirmation_required",
            "Confirm that this install may copy the set's records to and from the other install as you.",
          );
        }
        const id = randomUUID();
        const made = await insertSyncLink(tx, {
          organizationId: who.organizationId,
          id,
          name,
          baseUrl,
          remoteKeyBox: seal(remoteKey, syncLinkSealContext(who.organizationId, id)),
          remoteKeyHint: remoteKey.slice(-4),
          syncKeyId: own.id,
          direction: dir,
          everyMinutes: every,
          createdBy: may.userId,
        });
        if (made === undefined) {
          return refusal(
            [],
            "too_many",
            `An organization has at most ${String(MAX_SYNC_LINKS)} sync links; remove one first.`,
          );
        }
        return { ok: true, value: made };
      });
    },

    changeSyncLink(context, linkId, input) {
      return run("changeSyncLink", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const body = plain(input);
        const shape = "Send { version } and any of { enabled, direction, everyMinutes, runNow }.";
        if (body === undefined) return refusal([], "invalid_request", shape);
        for (const key of Object.keys(body)) {
          if (!["version", "enabled", "direction", "everyMinutes", "runNow"].includes(key)) {
            return refusal([key], "unknown_property", shape);
          }
        }
        const version = body.version;
        if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
          return refusal(["version"], "invalid_version", shape);
        }
        if (body.enabled !== undefined && typeof body.enabled !== "boolean") {
          return refusal(["enabled"], "invalid_enabled", "enabled is true or false.");
        }
        if (body.runNow !== undefined && typeof body.runNow !== "boolean") {
          return refusal(["runNow"], "invalid_run_now", "runNow is true or false.");
        }
        const dir = body.direction === undefined ? undefined : direction(body.direction);
        if (body.direction !== undefined && dir === undefined) {
          return refusal(["direction"], "invalid_direction", "both, pull or push.");
        }
        const every = body.everyMinutes === undefined ? undefined : minutes(body.everyMinutes);
        if (body.everyMinutes !== undefined && every === undefined) {
          return refusal(
            ["everyMinutes"],
            "invalid_interval",
            `Run every ${String(MIN_SYNC_MINUTES)} to ${String(MAX_SYNC_MINUTES)} minutes.`,
          );
        }
        if (
          !isRecordId(linkId) ||
          (await readSyncLink(tx, who.organizationId, linkId)) === undefined
        ) {
          return UNKNOWN_LINK();
        }
        const changed = await updateSyncLink(tx, who.organizationId, linkId, version, {
          ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
          ...(dir === undefined ? {} : { direction: dir }),
          ...(every === undefined ? {} : { everyMinutes: every }),
          ...(body.runNow === true ? { runNow: true } : {}),
        });
        if (changed === undefined) {
          return refusal(
            ["version"],
            "version_conflict",
            "The link changed meanwhile (a run, or someone else). Read it again.",
          );
        }
        return { ok: true, value: changed };
      });
    },

    removeSyncLink(context, linkId, input) {
      return run("removeSyncLink", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        if (plain(input)?.confirm !== true) {
          return refusal(
            ["confirm"],
            "confirmation_required",
            "Confirm removing this link. Records already copied stay on both installs.",
          );
        }
        if (!isRecordId(linkId) || !(await deleteSyncLink(tx, who.organizationId, linkId))) {
          return UNKNOWN_LINK();
        }
        return { ok: true, value: Object.freeze({ id: linkId, removed: true as const }) };
      });
    },
  };
}
