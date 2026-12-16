/**
 * The NAGPRA switch and mark through the service (T-171b1, D-602; D-503's
 * design; core: `@oculus/core/nagpra`; storage: migration 0601). Loaded on
 * first use, never at start-up.
 *
 * **Who.**
 * - The organization's switch: anyone in it reads whether the tools are
 *   on; only a system manager turns them on or off.
 * - A record's mark: *reading* it takes seeing the record and `nagpra.view`
 *   where it is (system managers hold everything); *setting, changing or
 *   taking it off* takes `nagpra.edit` there, and the tools turned on for
 *   the organization. Someone without `nagpra.view` is told only that they
 *   can't see it (`not_permitted`), never whether the record is marked.
 *
 * A marked record, and every scan of it, is never public (0601's
 * record_public_on_site), at once and whatever the switch says: turning the
 * tools off hides the tools, never a marked record. Every change is logged
 * with the mark as it was made.
 */
import { isRecordId, issue, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import { validateNagpraMark, type NagpraCategory } from "@oculus/core/nagpra";
import { lockRecord, readRecordPlace, type Queryable } from "@oculus/db";
import {
  readNagpraEnabled,
  readNagpraHistory,
  readNagpraMark,
  writeNagpraEnabled,
  writeNagpraMark,
  type StoredNagpraChange,
} from "@oculus/db/on-demand";
import { RecordAccess, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface NagpraSettingsView {
  readonly enabled: boolean;
  /** Whether the person may turn the tools on or off (system managers). */
  readonly canChange: boolean;
}

export interface NagpraMarkView {
  readonly recordId: RecordId;
  /** The mark, or null when the record has none. */
  readonly mark: {
    readonly category: NagpraCategory;
    readonly note: string;
    readonly handling: string;
    readonly setBy: string;
    readonly setAt: string;
  } | null;
  /** Whether the person may mark the record or change its mark (`nagpra.edit`, tools on). */
  readonly canChange: boolean;
}

export interface NagpraOperations {
  /** Whether the organization offers the NAGPRA tools. */
  nagpraSettings(context: unknown): Promise<ServiceResult<NagpraSettingsView>>;
  /** `{ enabled }`: turns them on or off (system managers). */
  setNagpraSettings(context: unknown, request: unknown): Promise<ServiceResult<NagpraSettingsView>>;
  /** A record's NAGPRA mark (`nagpra.view`). */
  nagpraMark(context: unknown, recordId: unknown): Promise<ServiceResult<NagpraMarkView>>;
  /**
   * `{ mark: { category, note?, handling? } }` marks the record or changes
   * its mark; `{ mark: null }` takes it off (`nagpra.edit`, tools on).
   */
  setNagpraMark(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<NagpraMarkView>>;
  /** The changes of a record's mark, newest first (`nagpra.view`). */
  nagpraHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly StoredNagpraChange[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");

export function nagpraOperations(run: Runner): NagpraOperations {
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<{ ok: true; recordId: RecordId; userId: UserId; edits: boolean } | ServiceRefusal> {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    // Someone who can't see the record is told there is no such record.
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    if ((await checker.onRecord(position, ["nagpra.view"])) !== undefined) return NOT_PERMITTED();
    const edits = (await checker.onRecord(position, ["nagpra.edit"])) === undefined;
    return { ok: true, recordId, userId: access.userId, edits };
  }

  async function view(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; edits: boolean },
  ): Promise<NagpraMarkView> {
    const stored = await readNagpraMark(tx, organizationId, found.recordId);
    const enabled = await readNagpraEnabled(tx, organizationId);
    return Object.freeze({
      recordId: found.recordId,
      mark:
        stored === undefined
          ? null
          : Object.freeze({
              category: stored.category as NagpraCategory,
              note: stored.note,
              handling: stored.handling,
              setBy: stored.setBy,
              setAt: stored.setAt,
            }),
      canChange: found.edits && enabled,
    });
  }

  return {
    nagpraSettings(context) {
      return run("nagpraSettings", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        return {
          ok: true,
          value: Object.freeze({
            enabled: await readNagpraEnabled(tx, who.organizationId),
            canChange: access.value.systemManager,
          }),
        };
      });
    },

    setNagpraSettings(context, request) {
      return run("setNagpraSettings", context, async (tx, who) => {
        const enabled = own(request, "enabled");
        if (!hasOnly(request, ["enabled"]) || typeof enabled !== "boolean") {
          return refusal(["request"], "invalid_request", "Give { enabled: true } or false.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        await writeNagpraEnabled(tx, who.organizationId, enabled, access.userId);
        return { ok: true, value: Object.freeze({ enabled, canChange: true }) };
      });
    },

    nagpraMark(context, recordId) {
      return run("nagpraMark", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    setNagpraMark(context, recordId, request) {
      return run("setNagpraMark", context, async (tx, who) => {
        const given = own(request, "mark");
        if (!hasOnly(request, ["mark"]) || given === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { mark: { category, note?, handling? } }, or { mark: null } to take it off.",
          );
        }
        let mark: { category: string; note: string; handling: string } | null = null;
        if (given !== null) {
          const checked = validateNagpraMark(given);
          if (!checked.ok) {
            return {
              ok: false,
              issues: checked.issues.map((i) => ({ ...i, path: ["mark", ...i.path] })),
            };
          }
          mark = checked.value;
        }
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        if (!(await readNagpraEnabled(tx, who.organizationId))) {
          return refusal(
            [],
            "nagpra_off",
            "The NAGPRA tools are turned off for this organization: a system manager turns them on.",
          );
        }
        await writeNagpraMark(tx, who.organizationId, found.recordId, mark, found.userId);
        return { ok: true, value: await view(tx, who.organizationId, found) };
      });
    },

    nagpraHistory(context, recordId) {
      return run("nagpraHistory", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return {
          ok: true,
          value: await readNagpraHistory(tx, who.organizationId, found.recordId),
        };
      });
    },
  };
}
