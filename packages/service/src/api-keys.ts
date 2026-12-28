/**
 * Read-only API keys for others' projects (T-162b1, D-350; db: people.ts,
 * migration 0382). Loaded on demand (one-request mode's start-up budget).
 *
 * Only system managers make, list and revoke keys (the routes ask for a
 * recent sign-in too). A key belongs to the organization of the session
 * that made it; its secret (`ok_` and 43 base64url characters: 32 random
 * bytes) is returned once, at making, and only its SHA-256 is kept. A key
 * reaches nothing a visitor can't: the public routes only count its
 * requests per key, at `rateScale` (1 to 10) times the per-address limits.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { issue, type OrganizationId } from "@oculus/core";
import {
  MAX_API_KEYS,
  insertApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKeyRow,
  type Queryable,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface MadeApiKey {
  readonly key: ApiKeyRow;
  /** The secret, shown this once: it is never kept or shown again. */
  readonly secret: string;
}

export interface ApiKeyOperations {
  listApiKeys(context: unknown): Promise<ServiceResult<readonly ApiKeyRow[]>>;
  makeApiKey(context: unknown, input: unknown): Promise<ServiceResult<MadeApiKey>>;
  revokeApiKey(context: unknown, keyId: unknown, input: unknown): Promise<ServiceResult<ApiKeyRow>>;
}

/** The secret's form: `ok_` and 32 random bytes as base64url. */
export const API_KEY_SECRET = /^ok_[A-Za-z0-9_-]{43}$/;

/** The hash a secret is kept and looked up by. */
export function apiKeyHash(secret: string): string {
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

export function apiKeyOperations(run: Runner): ApiKeyOperations {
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
    listApiKeys(context) {
      return run("listApiKeys", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        return { ok: true, value: await listApiKeys(tx, who.organizationId) };
      });
    },

    makeApiKey(context, input) {
      return run("makeApiKey", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        const body = plain(input);
        if (body === undefined)
          return refusal([], "invalid_request", "Send { name, rateScale, confirm }.");
        for (const key of Object.keys(body)) {
          if (!["name", "rateScale", "confirm"].includes(key)) {
            return refusal([key], "unknown_property", "Send { name, rateScale, confirm }.");
          }
        }
        const name = body.name;
        if (
          typeof name !== "string" ||
          name.trim() === "" ||
          name !== name.trim() ||
          name.length > 200 ||
          // No control character: the database can't keep a NUL (S-1500).
          /\p{Cc}/u.test(name)
        ) {
          return refusal(["name"], "invalid_name", "Name the key in one line (who it is for).");
        }
        const scale = body.rateScale ?? 1;
        if (typeof scale !== "number" || !Number.isInteger(scale) || scale < 1 || scale > 10) {
          return refusal(
            ["rateScale"],
            "invalid_scale",
            "rateScale is a whole number from 1 to 10.",
          );
        }
        if (body.confirm !== true) {
          return refusal(
            ["confirm"],
            "confirmation_required",
            "Confirm that this key may read your public sites at its own limits.",
          );
        }
        const secret = `ok_${randomBytes(32).toString("base64url")}`;
        const made = await insertApiKey(tx, {
          organizationId: who.organizationId,
          id: randomUUID(),
          name,
          keyHash: apiKeyHash(secret),
          hint: secret.slice(-4),
          rateScale: scale,
          createdBy: may.userId,
        });
        if (made === undefined) {
          return refusal(
            [],
            "too_many",
            `An organization keeps at most ${String(MAX_API_KEYS)} keys, revoked ones included.`,
          );
        }
        return { ok: true, value: Object.freeze({ key: made, secret }) };
      });
    },

    revokeApiKey(context, keyId, input) {
      return run("revokeApiKey", context, async (tx, who) => {
        const may = await manager(tx, who);
        if (!may.ok) return may;
        if (plain(input)?.confirm !== true) {
          return refusal(["confirm"], "confirmation_required", "Confirm revoking this key.");
        }
        const revoked =
          typeof keyId === "string"
            ? await revokeApiKey(tx, who.organizationId, keyId, may.userId)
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
