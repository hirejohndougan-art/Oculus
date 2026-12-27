/**
 * Spreadsheet import's saved columns and its updates (T-116, D-646).
 *
 * **Saved columns** are the working site's: everyone who may make or edit
 * records in its catalog lists, saves, changes and deletes them. They hold
 * headings and field keys, never a cell.
 *
 * **Updates** are what each update from a spreadsheet did, step by step, so
 * its maker can undo it later. One is its maker's alone, on the working
 * site; anyone else's answers as a missing one. A step names a record, the
 * versions before and after, and where it was; undoing goes through the
 * ordinary restore, position and move calls (spreadsheet-import-api.ts),
 * which check the person again, so a step gives no right by itself.
 *
 * STAFF ONLY.
 */
import { isLocationId, isRecordId, issue, permits, type SiteId, type UserId } from "@oculus/core";
import {
  MAX_MAPPING_NAME,
  validateSheetMapping,
  type SheetMapping,
  type SheetRowPosition,
} from "@oculus/core/spreadsheet-import";
import {
  MAX_SHEET_MAPPINGS,
  addSheetUpdateSteps,
  deleteSheetMapping,
  listSheetMappings,
  listSheetUpdates,
  readSheetUpdate,
  saveSheetMapping,
  setSheetUpdateSteps,
  type StoredSheetMapping,
} from "@oculus/db/on-demand";
import { RecordAccess, notPermitted, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface SavedSheetMapping {
  readonly id: string;
  readonly name: string;
  readonly templateKey: string;
  readonly mapping: SheetMapping;
  readonly version: number;
  readonly updatedAt: string;
}

/** What an update did to one record. */
export interface SheetUpdateStep {
  readonly recordId: string;
  /** Its row in the spreadsheet. */
  readonly row: number;
  /** Its version before and after, when its title or fields were saved. */
  readonly saved?: { readonly from: number; readonly to: number };
  /** The change waiting for review, when the approval step held it. */
  readonly changeId?: string;
  /** Its position on a map before, null for none, when the row set one. */
  readonly position?: SheetRowPosition | null;
  /** The position the row set (S-1439); left out by an update before it was kept. */
  readonly positioned?: SheetRowPosition;
  /** Where it was before (null: never placed) and went, when the row moved it. */
  readonly moved?: { readonly from: string | null; readonly to: string };
  /** Undone. */
  readonly undone?: true;
  /** What couldn't be undone, in plain words. */
  readonly left?: string;
}

export interface SheetUpdateSummary {
  readonly id: string;
  readonly fileName: string;
  readonly madeAt: string;
  /** How many records it changed, and how many of those are undone. */
  readonly records: number;
  readonly undone: number;
}

export interface SpreadsheetImportOperations {
  /** The working site's saved columns, by name. */
  listSheetMappings(context: unknown): Promise<ServiceResult<readonly SavedSheetMapping[]>>;
  /** Saves `{ name, templateKey, mapping, expectedVersion }`, new when `expectedVersion` is 0. */
  saveSheetMapping(
    context: unknown,
    id: unknown,
    input: unknown,
  ): Promise<ServiceResult<SavedSheetMapping>>;
  deleteSheetMapping(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
  /** The person's own updates on the working site, newest first (the newest 20 are kept). */
  listSheetUpdates(context: unknown): Promise<ServiceResult<readonly SheetUpdateSummary[]>>;
  /** One of the person's own updates, with its steps. */
  readSheetUpdate(
    context: unknown,
    id: unknown,
  ): Promise<ServiceResult<SheetUpdateSummary & { readonly steps: readonly SheetUpdateStep[] }>>;
  /** Adds what one call of an update did: `{ fileName, steps }`; the first call makes it. */
  noteSheetUpdate(context: unknown, id: unknown, input: unknown): Promise<ServiceResult<null>>;
  /** Marks steps undone: `[{ recordId, left? }]`, `left` what couldn't be. */
  noteSheetUndone(
    context: unknown,
    id: unknown,
    done: unknown,
  ): Promise<ServiceResult<SheetUpdateSummary>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NO_MAPPING = (): ServiceRefusal =>
  refusal(["id"], "unknown_mapping", "There are no such saved columns.");
const NO_UPDATE = (): ServiceRefusal =>
  refusal(["id"], "unknown_update", "There is no such update of yours.");
const BAD_ID = (): ServiceRefusal =>
  refusal(["id"], "invalid_id", "An ID is a lowercase version 4 UUID.");

const MAX_VERSION = 2 ** 31 - 2;
const isVersion = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_VERSION;

/** One line of plain text, trimmed, or undefined. */
function line(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text === "" || text.length > max || /\p{Cc}/u.test(text) ? undefined : text;
}

function view(stored: StoredSheetMapping): SavedSheetMapping | undefined {
  const mapping = validateSheetMapping(stored.contents);
  // One a later, stricter core no longer takes is left out, not half shown.
  if (!mapping.ok) return undefined;
  return Object.freeze({
    id: stored.id,
    name: stored.name,
    templateKey: stored.templateKey,
    mapping: mapping.value,
    version: stored.version,
    updatedAt: stored.updatedAt,
  });
}

/** A position as a row gives one. */
const isPosition = (value: unknown): boolean =>
  hasOnly(value, ["latitude", "longitude", "precision"]) &&
  typeof own(value, "latitude") === "number" &&
  typeof own(value, "longitude") === "number" &&
  typeof own(value, "precision") === "string";

function isStep(value: unknown): value is SheetUpdateStep {
  if (
    !hasOnly(value, ["recordId", "row", "saved", "changeId", "position", "positioned", "moved"])
  ) {
    return false;
  }
  const saved = own(value, "saved");
  const changeId = own(value, "changeId");
  const position = own(value, "position");
  const positioned = own(value, "positioned");
  const moved = own(value, "moved");
  return (
    isRecordId(own(value, "recordId")) &&
    isVersion(own(value, "row")) &&
    (saved === undefined ||
      (hasOnly(saved, ["from", "to"]) &&
        isVersion(own(saved, "from")) &&
        isVersion(own(saved, "to")))) &&
    (changeId === undefined || isRecordId(changeId)) &&
    (position === undefined || position === null || isPosition(position)) &&
    (positioned === undefined || (position !== undefined && isPosition(positioned))) &&
    (moved === undefined ||
      (hasOnly(moved, ["from", "to"]) &&
        (own(moved, "from") === null || isLocationId(own(moved, "from"))) &&
        isLocationId(own(moved, "to"))))
  );
}

/** Steps as stored: written only by `noteSheetUpdate` and `noteSheetUndone`, which check them. */
const stepsOf = (steps: unknown): readonly SheetUpdateStep[] =>
  Array.isArray(steps) ? (steps as SheetUpdateStep[]) : [];

function summary(stored: { id: string; fileName: string; madeAt: string; steps: unknown }) {
  const steps = stepsOf(stored.steps);
  return Object.freeze({
    id: stored.id,
    fileName: stored.fileName,
    madeAt: stored.madeAt,
    records: steps.length,
    undone: steps.filter((s) => s.undone === true).length,
  });
}

type Who = Parameters<Parameters<SiteRunner>[2]>[1];
type Tx = Parameters<Parameters<SiteRunner>[2]>[0];

/** The person and the working site, when they may make or edit records in its catalog. */
async function importer(
  tx: Tx,
  who: Who,
): Promise<{ ok: true; user: UserId; site: SiteId } | ServiceRefusal> {
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  const site = who.siteId;
  if (site === null) {
    return refusal(["context", "siteId"], "site_required", "Choose a site to work in first.");
  }
  const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
  if (!(await checker.worksOn(site))) {
    return refusal(["context", "siteId"], "unknown_site", "There is no such site.");
  }
  const place = { on: "catalog", site } as const;
  if (
    !permits(access.value, "records.create", place) &&
    !permits(access.value, "records.edit", place)
  ) {
    return notPermitted();
  }
  return { ok: true, user: access.userId, site };
}

export function spreadsheetImportOperations(run: SiteRunner): SpreadsheetImportOperations {
  return {
    async listSheetMappings(context) {
      return run("listSheetMappings", context, async (tx, who) => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        const at = { organizationId: who.organizationId, siteId: me.site };
        const list = await listSheetMappings(tx, at);
        return {
          ok: true,
          value: Object.freeze(list.map(view).filter((m) => m !== undefined)),
        };
      });
    },

    async saveSheetMapping(context, id, input) {
      return run("saveSheetMapping", context, async (tx, who) => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id)) return BAD_ID();
        if (!hasOnly(input, ["name", "templateKey", "mapping", "expectedVersion"])) {
          return refusal(
            [],
            "invalid_request",
            "Saved columns are given as { name, templateKey, mapping, expectedVersion }.",
          );
        }
        const name = line(own(input, "name"), MAX_MAPPING_NAME);
        if (name === undefined) {
          return refusal(
            ["name"],
            "invalid_name",
            `The name is one line of 1 to ${String(MAX_MAPPING_NAME)} characters.`,
          );
        }
        const templateKey = own(input, "templateKey");
        if (typeof templateKey !== "string" || templateKey === "" || templateKey.length > 200) {
          return refusal(["templateKey"], "invalid_template", "Name the template by its key.");
        }
        const mapping = validateSheetMapping(own(input, "mapping"));
        if (!mapping.ok) return mapping;
        const expectedVersion = own(input, "expectedVersion");
        if (expectedVersion !== 0 && !isVersion(expectedVersion)) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version you started from: 0 for new saved columns.",
          );
        }
        const at = { organizationId: who.organizationId, siteId: me.site };
        if (
          expectedVersion === 0 &&
          (await listSheetMappings(tx, at)).length >= MAX_SHEET_MAPPINGS
        ) {
          return refusal(
            [],
            "too_many_mappings",
            `A site keeps at most ${String(MAX_SHEET_MAPPINGS)} saved columns: delete one first.`,
          );
        }
        const saved = await saveSheetMapping(tx, at, {
          id,
          name,
          templateKey,
          contents: mapping.value,
          savedBy: me.user,
          expectedVersion,
        });
        if (saved === "name_taken") {
          return refusal(["name"], "name_taken", "Other saved columns here have that name.");
        }
        const seen = saved === "conflict" ? undefined : view(saved);
        if (seen === undefined) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "These saved columns were changed or deleted since. Choose them from the list again.",
          );
        }
        return { ok: true, value: seen };
      });
    },

    async deleteSheetMapping(context, id, expectedVersion) {
      return run("deleteSheetMapping", context, async (tx, who): Promise<ServiceResult<null>> => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id) || !isVersion(expectedVersion)) return NO_MAPPING();
        const at = { organizationId: who.organizationId, siteId: me.site };
        return (await deleteSheetMapping(tx, at, id, expectedVersion))
          ? { ok: true, value: null }
          : NO_MAPPING();
      });
    },

    async listSheetUpdates(context) {
      return run("listSheetUpdates", context, async (tx, who) => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        const list = await listSheetUpdates(tx, {
          organizationId: who.organizationId,
          siteId: me.site,
          madeBy: me.user,
        });
        return { ok: true, value: Object.freeze(list.map(summary)) };
      });
    },

    async readSheetUpdate(context, id) {
      return run("readSheetUpdate", context, async (tx, who) => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id)) return NO_UPDATE();
        const at = { organizationId: who.organizationId, siteId: me.site, madeBy: me.user };
        const stored = await readSheetUpdate(tx, at, id);
        if (stored === undefined) return NO_UPDATE();
        return {
          ok: true,
          value: Object.freeze({ ...summary(stored), steps: stepsOf(stored.steps) }),
        };
      });
    },

    async noteSheetUpdate(context, id, input) {
      return run("noteSheetUpdate", context, async (tx, who): Promise<ServiceResult<null>> => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id)) return BAD_ID();
        const given = hasOnly(input, ["fileName", "steps"]) ? (input as object) : {};
        const fileName = line(own(given, "fileName"), 255);
        const steps = own(given, "steps");
        if (
          fileName === undefined ||
          !Array.isArray(steps) ||
          steps.length === 0 ||
          steps.length > 500 ||
          !steps.every(isStep)
        ) {
          return refusal(
            ["steps"],
            "invalid_request",
            "An update is noted as { fileName, steps }.",
          );
        }
        const at = { organizationId: who.organizationId, siteId: me.site, madeBy: me.user };
        return (await addSheetUpdateSteps(tx, at, { id, fileName, steps }))
          ? { ok: true, value: null }
          : NO_UPDATE();
      });
    },

    async noteSheetUndone(context, id, done) {
      return run("noteSheetUndone", context, async (tx, who) => {
        const me = await importer(tx, who);
        if (!me.ok) return me;
        if (!isRecordId(id)) return NO_UPDATE();
        if (
          !Array.isArray(done) ||
          !done.every(
            (d) =>
              hasOnly(d, ["recordId", "left"]) &&
              isRecordId(own(d, "recordId")) &&
              (own(d, "left") === undefined || line(own(d, "left"), 1000) !== undefined),
          )
        ) {
          return refusal(
            [],
            "invalid_request",
            "What was undone is a list of { recordId, left? }.",
          );
        }
        const at = { organizationId: who.organizationId, siteId: me.site, madeBy: me.user };
        const stored = await readSheetUpdate(tx, at, id, { lock: true });
        if (stored === undefined) return NO_UPDATE();
        const marks = new Map(
          (done as { recordId: string; left?: string }[]).map((d) => [d.recordId, d.left]),
        );
        const steps = stepsOf(stored.steps).map((s): SheetUpdateStep => {
          if (!marks.has(s.recordId)) return s;
          const left = marks.get(s.recordId);
          return { ...s, undone: true, ...(left === undefined ? {} : { left }) };
        });
        await setSheetUpdateSteps(tx, at, id, steps);
        return { ok: true, value: summary({ ...stored, steps }) };
      });
    },
  };
}
