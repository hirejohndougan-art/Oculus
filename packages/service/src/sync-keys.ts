/**
 * Sync keys between installs (T-162c2a, D-361; db: sync-keys.ts, migration
 * 0395). Loaded on demand (one-request mode's start-up budget).
 *
 * Only system managers make, list and revoke them, as API keys (D-350). A
 * key is for one saved set of records of the organization (D-353); its
 * secret (`os_` and 43 base64url characters: 32 random bytes) is returned
 * once, at making, and only its SHA-256 is kept. The set must be the
 * maker's own (only a set's owner changes what is in it). A key acts as the
 * system manager who made it, cut down to that set's records, and only while
 * they are still a system manager here and still own the set (T-162c2b
 * checks both at every use, so a set deleted and made again under the same
 * ID by someone else reaches nothing).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { issue, isRecordId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_SYNC_KEYS,
  insertSyncKey,
  listSyncKeys,
  readRecordSet,
  revokeSyncKey,
  type SyncKeyRow,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface MadeSyncKey {
  readonly key: SyncKeyRow;
  /** The secret, shown this once: it is never kept or shown again. */
  readonly secret: string;
}

export interface SyncKeyOperations {
  listSyncKeys(context: unknown): Promise<ServiceResult<readonly SyncKeyRow[]>>;
  makeSyncKey(context: unknown, input: unknown): Promise<ServiceResult<MadeSyncKey>>;
  revokeSyncKey(
    context: unknown,
    keyId: unknown,
    input: unknown,
  ): Promise<ServiceResult<SyncKeyRow>>;
}

/** The secret's form: `os_` and 32 random bytes as base64url. */
export const SYNC_KEY_SECRET = /^os_[A-Za-z0-9_-]{43}$/;

/** The hash a secret is kept and looked up by. */
export function syncKeyHash(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);

function plain(input: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : undefined;
}

export function syncKeyOperations(run: Runner): SyncKeyOperations {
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
    listSyncKeys(context) {
      return run("listSyncKeys", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        return { ok: true, value: await listSyncKeys(tx, who.organizationId) };
      });
    },

    makeSyncKey(context, input) {
      return run("makeSyncKey", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const body = plain(input);
        const shape = "Send { name, setId, confirm }.";
        if (body === undefined) return refusal([], "invalid_request", shape);
        for (const key of Object.keys(body)) {
          if (!["name", "setId", "confirm"].includes(key)) {
            return refusal([key], "unknown_property", shape);
          }
        }
        const name = body.name;
        if (
          typeof name !== "string" ||
          name.trim() === "" ||
          name !== name.trim() ||
          name.length > 200 ||
          /[\t\n\r]/.test(name)
        ) {
          return refusal(["name"], "invalid_name", "Name the key in one line (which install).");
        }
        const setId = body.setId;
        const set = isRecordId(setId)
          ? await readRecordSet(tx, who.organizationId, setId)
          : undefined;
        // Only the person's own set (review of T-162c2a): only its owner changes
        // what is in it, so a key for someone else's set would let them choose
        // what it reaches. Another's set answers as a missing one.
        if (set?.ownerId !== may.userId) {
          return refusal(
            ["setId"],
            "unknown_set",
            "There is no such set of records of yours here.",
          );
        }
        if (body.confirm !== true) {
          return refusal(
            ["confirm"],
            "confirmation_required",
            "Confirm that this key may read and change the set's records as you, from another install.",
          );
        }
        const secret = `os_${randomBytes(32).toString("base64url")}`;
        const made = await insertSyncKey(tx, {
          organizationId: who.organizationId,
          id: randomUUID(),
          name,
          setId: setId as string,
          keyHash: syncKeyHash(secret),
          hint: secret.slice(-4),
          createdBy: may.userId,
        });
        if (made === undefined) {
          return refusal(
            [],
            "too_many",
            `An organization has at most ${String(MAX_SYNC_KEYS)} sync keys in use; revoke one first.`,
          );
        }
        return { ok: true, value: Object.freeze({ key: made, secret }) };
      });
    },

    revokeSyncKey(context, keyId, input) {
      return run("revokeSyncKey", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        if (plain(input)?.confirm !== true) {
          return refusal(["confirm"], "confirmation_required", "Confirm revoking this key.");
        }
        const revoked =
          typeof keyId === "string"
            ? await revokeSyncKey(tx, who.organizationId, keyId, may.userId)
            : undefined;
        if (revoked === undefined) {
          return refusal(
            ["keyId"],
            "unknown_key",
            "There is no such key here, or it is revoked already.",
          );
        }
        return { ok: true, value: revoked };
      });
    },
  };
}
