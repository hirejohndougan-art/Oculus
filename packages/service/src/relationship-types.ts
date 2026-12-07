/**
 * Relationship types through the service (T-155b1, D-318; core:
 * relationship-types.ts). Reading them takes `records.view` anywhere or
 * `catalog.definitions` (as other definitions); making or changing one takes
 * `catalog.definitions` (system managers). A type is never deleted: links
 * may name it. Every save checks the organization's whole list again.
 */
import {
  holdsAnywhere,
  indexRelationshipTypes,
  isRelationshipKey,
  issue,
  permits,
  validateRelationshipType,
  type RelationshipType,
} from "@oculus/core";
import { readRelationshipTypes, saveRelationshipType, sql } from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface RelationshipTypeOperations {
  listRelationshipTypes(
    context: unknown,
  ): Promise<
    ServiceResult<readonly { readonly type: RelationshipType; readonly version: number }[]>
  >;
  /** A new type when `options.expectedVersion` is 0, else the version changed. */
  saveRelationshipType(
    context: unknown,
    key: unknown,
    type: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly type: RelationshipType; readonly version: number }>>;
}

const TYPE_KEYS = ["label", "inverseLabel", "fromKinds", "toKinds", "note"];

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function relationshipTypeOperations(run: Runner): RelationshipTypeOperations {
  return {
    listRelationshipTypes(context) {
      return run("listRelationshipTypes", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (
          !holdsAnywhere(access.value, "records.view") &&
          !permits(access.value, "catalog.definitions", { on: "organization" })
        ) {
          return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        const stored = await readRelationshipTypes(tx, who.organizationId);
        const index = indexRelationshipTypes(stored.map((t) => t.definition));
        if (!index.ok) {
          return refusal(
            ["types"],
            "unreadable_types",
            "The stored relationship types can't be read now.",
          );
        }
        return {
          ok: true,
          value: Object.freeze(
            stored.map((t) =>
              Object.freeze({ type: t.definition as RelationshipType, version: t.version }),
            ),
          ),
        };
      });
    },

    saveRelationshipType(context, key, input, options) {
      return run("saveRelationshipType", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the version you edited (0 for a new type) as expectedVersion.",
          );
        }
        if (!isRelationshipKey(key)) {
          return refusal(
            ["key"],
            "invalid_key",
            "A key is lowercase letters, digits and _, starting with a letter.",
          );
        }
        if (!hasOnly(input, TYPE_KEYS)) {
          return refusal(
            ["type"],
            "invalid_request",
            `A relationship type is given as ${TYPE_KEYS.join(", ")}.`,
          );
        }
        const candidate: Record<string, unknown> = { organizationId: who.organizationId, key };
        for (const k of TYPE_KEYS) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateRelationshipType(candidate);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        // One save at a time per organization, so the whole list is checked as it commits.
        await tx.rows(
          sql`SELECT pg_advisory_xact_lock(155, hashtext(${who.organizationId}::text))`,
        );
        const stored = await readRelationshipTypes(tx, who.organizationId);
        const current = stored.find((t) => (t.definition as { key?: unknown }).key === key);
        if ((current?.version ?? 0) !== expected) {
          return expected === 0 || current !== undefined
            ? refusal(
                ["options", "expectedVersion"],
                "version_conflict",
                "It was saved by someone else since you opened it. Read it again.",
              )
            : refusal(["key"], "unknown_relationship_type", "There is no such relationship type.");
        }
        // Kinds only widen: links already saved under a type stay allowed by it.
        if (current !== undefined) {
          const before = current.definition as RelationshipType;
          const narrower = (old?: readonly string[], now?: readonly string[]) =>
            now !== undefined && (old === undefined || old.some((k) => !now.includes(k)));
          if (
            narrower(before.fromKinds, checked.value.fromKinds) ||
            narrower(before.toKinds, checked.value.toKinds)
          ) {
            return refusal(
              ["type"],
              "kinds_narrowed",
              "A type's record kinds can be widened, never narrowed: links already made under it would stop saving. Make a new type instead.",
            );
          }
        }
        const all = indexRelationshipTypes([
          ...stored
            .filter((t) => (t.definition as { key?: unknown }).key !== key)
            .map((t) => t.definition),
          checked.value,
        ]);
        if (!all.ok) return { ok: false, issues: all.issues };
        const version = await saveRelationshipType(
          tx,
          who.organizationId,
          key,
          checked.value,
          access.userId,
          expected,
        );
        if (version === undefined) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            "It was saved by someone else since you opened it. Read it again.",
          );
        }
        return { ok: true, value: Object.freeze({ type: checked.value, version }) };
      });
    },
  };
}
