/**
 * Widget and section packs through the service (T-123b, D-283, D-518; core:
 * packs.ts). Installing a pack takes `system.plugins` (system managers, as
 * installing a theme, D-025); the API also asks for a recent sign-in. The
 * pack file's text is checked whole by core (`parsePack`: its shape, what
 * a pack never holds, the layout document's check and the accessibility
 * check) before anything is written, and the file's SHA-256 is kept with
 * it and in the change log. Removing one (S-519) takes the same right and
 * is logged too; it changes no page. Listing installed packs takes the same right
 * for now; site managers choosing which packs their builder offers comes
 * with S-520.
 */
import { createHash } from "node:crypto";
import { issue, permits, type AccessibilityFinding } from "@oculus/core";
import { parsePack, validatePack, type Pack } from "@oculus/core/packs";
import { deletePack, listPacks, readPack, writePack } from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An installed pack, as checked by core again. */
export interface InstalledPack {
  readonly pack: Pack;
  /** The SHA-256 of the file as installed. */
  readonly sha256: string;
  /** Pass it as `expectedRevision` when installing a new version of the pack. */
  readonly revision: number;
  readonly installedAt: string;
}

/** A stored pack core no longer accepts (a check made stricter since): shown, never offered. */
export interface UnreadablePack {
  readonly key: string;
  readonly unreadable: true;
  readonly revision: number;
  readonly installedAt: string;
}

export interface PackOperations {
  /** The installed packs. System managers only (S-520 adds site managers). */
  listPacks(context: unknown): Promise<ServiceResult<readonly (InstalledPack | UnreadablePack)[]>>;
  /**
   * Installs a pack from its file's text, as a new one (`expectedRevision`
   * 0) or as a new version of the installed one at `expectedRevision`.
   * System managers only. The pack's minor accessibility findings come back
   * as `warnings`.
   */
  installPack(
    context: unknown,
    file: unknown,
    options: { readonly expectedRevision: unknown },
  ): Promise<
    ServiceResult<{
      readonly pack: Pack;
      readonly sha256: string;
      readonly revision: number;
      readonly warnings: readonly AccessibilityFinding[];
    }>
  >;
  /**
   * Removes the installed pack at `expectedRevision` (S-519). No page
   * changes: a preset is copied into a page when it is used (D-283). System
   * managers only.
   */
  removePack(
    context: unknown,
    packKey: unknown,
    options: { readonly expectedRevision: unknown },
  ): Promise<ServiceResult<{ readonly removed: true }>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const BAD_REVISION = (): Refusal =>
  refusal(
    ["options", "expectedRevision"],
    "invalid_version",
    "Give the revision you started from (a whole number; 0 for a new pack) as expectedRevision.",
  );
const UNKNOWN_PACK = (): Refusal =>
  refusal(["packKey"], "unknown_pack", "No pack with this key is installed.");

function counter(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function packOperations(run: Runner): PackOperations {
  return {
    listPacks(context) {
      return run("listPacks", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "system.plugins", { on: "organization" })) {
          return NOT_PERMITTED();
        }
        const out: (InstalledPack | UnreadablePack)[] = [];
        for (const row of await listPacks(tx)) {
          const checked = validatePack(row.pack);
          out.push(
            checked.ok
              ? Object.freeze({
                  pack: checked.value.pack,
                  sha256: row.sha256,
                  revision: row.revision,
                  installedAt: row.installedAt,
                })
              : Object.freeze({
                  key: row.key,
                  unreadable: true as const,
                  revision: row.revision,
                  installedAt: row.installedAt,
                }),
          );
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    installPack(context, file, options) {
      return run("installPack", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        // Who first: someone who may not install learns nothing about the file's checks.
        if (!permits(access.value, "system.plugins", { on: "organization" })) {
          return NOT_PERMITTED();
        }
        const expected = counter(own(options, "expectedRevision"));
        if (expected === undefined) return BAD_REVISION();
        if (typeof file !== "string") {
          return refusal(["file"], "not_text", "A pack is installed from its file's text.");
        }
        const checked = parsePack(file);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const { pack, warnings } = checked.value;
        const sha256 = createHash("sha256").update(file, "utf8").digest("hex");
        if (expected > 0) {
          const stored = await readPack(tx, pack.key, { lock: true });
          if (stored === undefined) return UNKNOWN_PACK();
        }
        const written = await writePack(tx, pack, sha256, expected, access.userId);
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) =>
              issue(["options", "expectedRevision"], i.code, i.message),
            ),
          };
        }
        return {
          ok: true,
          value: Object.freeze({ pack, sha256, revision: written.value.revision, warnings }),
        };
      });
    },

    removePack(context, packKey, options) {
      return run(
        "removePack",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          if (!permits(access.value, "system.plugins", { on: "organization" })) {
            return NOT_PERMITTED();
          }
          const expected = counter(own(options, "expectedRevision"));
          if (expected === undefined) return BAD_REVISION();
          // One core no longer reads can be removed too: only its key matters.
          const stored =
            typeof packKey === "string" ? await readPack(tx, packKey, { lock: true }) : undefined;
          if (stored === undefined) return UNKNOWN_PACK();
          if (!(await deletePack(tx, stored.key, expected))) {
            return refusal(
              ["options", "expectedRevision"],
              "version_conflict",
              "The pack was installed again by someone else meanwhile. Read it again.",
            );
          }
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },
  };
}
