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
 * **The organization's own reports** (S-489, D-643) have no owner: everyone
 * who may view records sees them, and those who may change the
 * organization's definitions make, change and delete them. A collection
 * profile adds its ready-made ones (`addStarterReport`), each once.
 *
 * STAFF ONLY.
 */
import {
  isRecordId,
  issue,
  newRecordId,
  permits,
  validateReportDefinition,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_ORGANIZATION_REPORTS,
  MAX_OWN_REPORTS,
  countOwnReports,
  deleteSavedReport,
  hasStarterReport,
  insertSavedReport,
  listSavedReports,
  readSavedReport,
  updateSavedReport,
  type StoredReport,
} from "@oculus/db/saved-reports";
import { actorUser, notPermitted, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export type SavedReport = StoredReport & {
  /** The person made it. */
  readonly mine: boolean;
  /** It belongs to the organization, not to a person (S-489). */
  readonly organization: boolean;
  /** The person may change and delete it: theirs, or the organization's and they manage definitions. */
  readonly mayChange: boolean;
};

export interface SavedReportList {
  readonly reports: readonly SavedReport[];
  /** Whether the person may keep a report for the whole organization (S-489). */
  readonly mayKeepForOrganization: boolean;
}

/** A ready-made report to add for the organization (S-489): core's `STARTER_REPORTS` holds them. */
export interface StarterReportInput {
  readonly key: string;
  readonly name: string;
  readonly definition: unknown;
}

export interface SavedReportOperations {
  /** The organization's reports, then the person's own and those shared with sites they see whole here, by name. */
  listSavedReports(context: unknown): Promise<ServiceResult<SavedReportList>>;
  /** One report they may see (to run it). */
  readSavedReport(context: unknown, id: unknown): Promise<ServiceResult<SavedReport>>;
  /**
   * Saves a report: `{ name, definition, shared }` new (`expectedVersion` 0)
   * or the owner's own at `expectedVersion`. `shared`: shared with the
   * working site, which the person must see whole. `organization: true`
   * (S-489): the organization's own report, for those who may change its
   * definitions; a report never moves between a person and the organization.
   */
  saveReport(context: unknown, id: unknown, input: unknown): Promise<ServiceResult<SavedReport>>;
  /**
   * Adds a collection profile's ready-made report for the organization
   * (S-489), for those who may change its definitions. `added` is false when
   * the organization has it already, whatever it is called now.
   */
  addStarterReport(
    context: unknown,
    report: StarterReportInput,
  ): Promise<ServiceResult<{ readonly added: boolean }>>;
  /** Deletes the owner's own report, or the organization's, at `expectedVersion`. */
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
    if (report.ownerId === null || report.ownerId === user) return true;
    if (report.sharedSiteId === null) return false;
    return sites === "all" || sites.includes(report.sharedSiteId as SiteId);
  }

  /** Whether the person may change the organization's definitions, its own reports among them. */
  async function managesDefinitions(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId; readonly actor: string },
  ): Promise<ServiceResult<boolean>> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return {
      ok: true,
      value: permits(access.value, "catalog.definitions", { on: "organization" }),
    };
  }

  function shown(report: StoredReport, user: UserId, manages: boolean): SavedReport {
    const organization = report.ownerId === null;
    const mine = report.ownerId === user;
    return Object.freeze({
      ...report,
      mine,
      organization,
      mayChange: mine || (organization && manages),
    });
  }

  return {
    async listSavedReports(context) {
      return run("listSavedReports", context, async (tx, who) => {
        const user = actorUser(who.actor);
        if (user === undefined) return notPermitted();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const manages = await managesDefinitions(tx, who);
        if (!manages.ok) return manages;
        const list = await listSavedReports(tx, who.organizationId, user, sites.value);
        return {
          ok: true,
          value: Object.freeze({
            reports: Object.freeze(list.map((r) => shown(r, user, manages.value))),
            mayKeepForOrganization: manages.value,
          }),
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
        const manages = await managesDefinitions(tx, who);
        if (!manages.ok) return manages;
        return { ok: true, value: shown(report, user, manages.value) };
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
        if (!hasOnly(input, ["name", "definition", "shared", "organization", "expectedVersion"])) {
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
        const organization = own(input, "organization") ?? false;
        if (typeof organization !== "boolean") {
          return refusal(
            ["organization"],
            "invalid_organization",
            "organization is true or false.",
          );
        }
        if (organization && shared) {
          return refusal(
            ["shared"],
            "cannot_share",
            "The organization's reports are for all its staff already.",
          );
        }
        const manages = await managesDefinitions(tx, who);
        if (!manages.ok) return manages;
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
          if (organization && !manages.value) return notPermitted();
          const most = organization ? MAX_ORGANIZATION_REPORTS : MAX_OWN_REPORTS;
          const ownerId = organization ? null : user;
          if ((await countOwnReports(tx, who.organizationId, ownerId)) >= most) {
            return refusal(
              ["id"],
              "too_many_reports",
              organization
                ? `The organization keeps ${String(most)} reports already: delete one first.`
                : `You keep ${String(most)} reports already: delete one first.`,
            );
          }
          const made = await insertSavedReport(tx, {
            organizationId: who.organizationId,
            id,
            ownerId,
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
          return { ok: true, value: shown(made, user, manages.value) };
        }
        if (!visible(existing, user, sites.value)) return MISSING();
        if (!shown(existing, user, manages.value).mayChange) {
          return refusal(
            ["id"],
            "not_owner",
            existing.ownerId === null
              ? "Only those who manage the organization's templates change its reports. Save a copy instead."
              : "Only the person who made a report changes it. Save a copy instead.",
          );
        }
        if (organization !== (existing.ownerId === null)) {
          return refusal(
            ["organization"],
            "owner_kept",
            "A report stays yours, or the organization's. Save it as a new report instead.",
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
        return { ok: true, value: shown(saved, user, manages.value) };
      });
    },

    async addStarterReport(context, report) {
      return run("addStarterReport", context, async (tx, who) => {
        const manages = await managesDefinitions(tx, who);
        if (!manages.ok) return manages;
        if (!manages.value) return notPermitted();
        const name = line(report.name);
        if (!/^[a-z][a-z0-9-]{0,63}$/.test(report.key) || name === undefined) {
          return refusal([], "invalid_report", "A ready-made report has a key and a name.");
        }
        const definition = validateReportDefinition(report.definition);
        if (!definition.ok) return definition;
        if (await hasStarterReport(tx, who.organizationId, report.key)) {
          return { ok: true, value: Object.freeze({ added: false }) };
        }
        if ((await countOwnReports(tx, who.organizationId, null)) >= MAX_ORGANIZATION_REPORTS) {
          return refusal(
            [],
            "too_many_reports",
            `The organization keeps ${String(MAX_ORGANIZATION_REPORTS)} reports already: delete one first.`,
          );
        }
        const made = await insertSavedReport(tx, {
          organizationId: who.organizationId,
          id: newRecordId(),
          ownerId: null,
          sharedSiteId: null,
          starterKey: report.key,
          name,
          definition: definition.value,
        });
        // Added by someone else just now: the organization has it.
        return { ok: true, value: Object.freeze({ added: made !== undefined }) };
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
        const manages = await managesDefinitions(tx, who);
        if (!manages.ok) return manages;
        if (!shown(existing, user, manages.value).mayChange) {
          return refusal(
            ["id"],
            "not_owner",
            existing.ownerId === null
              ? "Only those who manage the organization's templates delete its reports."
              : "Only the person who made a report deletes it.",
          );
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
