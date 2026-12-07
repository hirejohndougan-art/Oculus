/**
 * Saved reports (T-143b, D-326): a custom report's definition (T-143a,
 * D-296) kept under a name by the person who made it, for themselves or
 * shared with the staff of the working site.
 *
 * **Who sees one:** its owner, always; when shared with a site, everyone
 * who sees every record of that site (D-074, the same "whole sites" the
 * report itself reads, D-296). **Who changes or deletes it:** its owner
 * only. **Running it** is `runReport` with its definition, which reads what
 * the runner may read: sharing a report shares its definition, never its
 * owner's view. Someone the report isn't for is told there is no such
 * report.
 *
 * STAFF ONLY.
 */
import {
  isRecordId,
  issue,
  validateReportDefinition,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_OWN_REPORTS,
  countOwnReports,
  deleteSavedReport,
  insertSavedReport,
  listSavedReports,
  readSavedReport,
  updateSavedReport,
  type StoredReport,
} from "@oculus/db/saved-reports";
import { actorUser, notPermitted } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type SavedReport = StoredReport & { readonly mine: boolean };

export interface SavedReportOperations {
  /** The person's own reports and those shared with sites they see whole here, by name. */
  listSavedReports(context: unknown): Promise<ServiceResult<readonly SavedReport[]>>;
  /** One report they may see (to run it). */
  readSavedReport(context: unknown, id: unknown): Promise<ServiceResult<SavedReport>>;
  /**
   * Saves a report: `{ name, definition, shared }` new (`expectedVersion` 0)
   * or the owner's own at `expectedVersion`. `shared`: shared with the
   * working site, which the person must see whole.
   */
  saveReport(context: unknown, id: unknown, input: unknown): Promise<ServiceResult<SavedReport>>;
  /** Deletes the owner's own report at `expectedVersion`. */
  deleteReport(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING = (): ServiceRefusal => refusal(["id"], "unknown_report", "There is no such report.");

function line(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (text === "" || text.length > 200 || /\p{Cc}/u.test(text)) return undefined;
  return text;
}

export function savedReportOperations(run: SiteRunner): SavedReportOperations {
  /** Whether `report` is for this person here: theirs, or shared with a site they see whole. */
  function visible(report: StoredReport, user: UserId, sites: "all" | readonly SiteId[]): boolean {
    if (report.ownerId === user) return true;
    if (report.sharedSiteId === null) return false;
    return sites === "all" || sites.includes(report.sharedSiteId as SiteId);
  }

  return {
    async listSavedReports(context) {
      return run("listSavedReports", context, async (tx, who) => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const list = await listSavedReports(tx, who.organizationId, user, sites.value);
        return {
          ok: true,
          value: Object.freeze(list.map((r) => Object.freeze({ ...r, mine: r.ownerId === user }))),
        };
      });
    },

    async readSavedReport(context, id) {
      return run("readSavedReport", context, async (tx, who) => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const report = await readSavedReport(tx, who.organizationId, id);
        if (report === undefined || !visible(report, user, sites.value)) return MISSING();
        return { ok: true, value: Object.freeze({ ...report, mine: report.ownerId === user }) };
      });
    },

    async saveReport(context, id, input) {
      return run("saveReport", context, async (tx, who): Promise<ServiceResult<SavedReport>> => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof id !== "string" || !isRecordId(id)) {
          return refusal(["id"], "invalid_id", "A report ID is a lowercase version 4 UUID.");
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return refusal(
            [],
            "invalid_report",
            "A report is { name, definition, shared, expectedVersion }.",
          );
        }
        if (!hasOnly(input, ["name", "definition", "shared", "expectedVersion"])) {
          return refusal(
            [],
            "invalid_report",
            "A report is { name, definition, shared, expectedVersion }.",
          );
        }
        const name = line(own(input, "name"));
        if (name === undefined) {
          return refusal(["name"], "invalid_name", "The name is one line of 1 to 200 characters.");
        }
        const definition = validateReportDefinition(own(input, "definition"));
        if (!definition.ok) {
          return {
            ok: false,
            issues: definition.issues.map((i) => ({ ...i, path: ["definition", ...i.path] })),
          };
        }
        const shared = own(input, "shared");
        if (typeof shared !== "boolean") {
          return refusal(["shared"], "invalid_shared", "shared is true or false.");
        }
        let sharedSiteId: SiteId | null = null;
        if (shared) {
          // Shared with the working site, which the person sees whole.
          if (who.siteId === null || !(sites.value === "all" || sites.value.includes(who.siteId))) {
            return refusal(
              ["shared"],
              "cannot_share",
              "A report is shared with the site you work in, when you see every record of it.",
            );
          }
          sharedSiteId = who.siteId;
        }
        const expected = own(input, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version you started from: 0 for a new report.",
          );
        }
        const existing = await readSavedReport(tx, who.organizationId, id, { lock: true });
        if (existing === undefined) {
          if (expected !== 0) return MISSING();
          if ((await countOwnReports(tx, who.organizationId, user)) >= MAX_OWN_REPORTS) {
            return refusal(
              ["id"],
              "too_many_reports",
              `You keep ${String(MAX_OWN_REPORTS)} reports already: delete one first.`,
            );
          }
          const made = await insertSavedReport(tx, {
            organizationId: who.organizationId,
            id,
            ownerId: user,
            sharedSiteId,
            name,
            definition: definition.value,
          });
          if (made === undefined) {
            return refusal(
              ["expectedVersion"],
              "version_conflict",
              "The report was saved since you opened it.",
            );
          }
          return { ok: true, value: Object.freeze({ ...made, mine: true }) };
        }
        if (!visible(existing, user, sites.value)) return MISSING();
        if (existing.ownerId !== user) {
          return refusal(
            ["id"],
            "not_owner",
            "Only the person who made a report changes it. Save a copy instead.",
          );
        }
        if (existing.version !== expected) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The report was saved since you opened it.",
          );
        }
        const saved = await updateSavedReport(tx, who.organizationId, id, {
          sharedSiteId,
          name,
          definition: definition.value,
          version: expected,
        });
        return { ok: true, value: Object.freeze({ ...saved, mine: true }) };
      });
    },

    async deleteReport(context, id, expectedVersion) {
      return run("deleteReport", context, async (tx, who): Promise<ServiceResult<null>> => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof id !== "string" || !isRecordId(id)) return MISSING();
        const existing = await readSavedReport(tx, who.organizationId, id, { lock: true });
        if (existing === undefined || !visible(existing, user, sites.value)) return MISSING();
        if (existing.ownerId !== user) {
          return refusal(["id"], "not_owner", "Only the person who made a report deletes it.");
        }
        if (existing.version !== expectedVersion) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The report was saved since you opened it.",
          );
        }
        await deleteSavedReport(tx, who.organizationId, id);
        return { ok: true, value: null };
      });
    },
  };
}
