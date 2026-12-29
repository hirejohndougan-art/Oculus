/**
 * Deed of gift templates through the service (T-069c, D-145, on D-139's
 * format; core: deed-templates.ts, deed-starters.ts; storage: migration 0203).
 *
 * **Who.** Reading an organization's templates and the starters takes
 * `donors.view`, and making, copying and saving them `donors.edit`, each
 * from a whole-catalog grant on any of the organization's sites (deeds are
 * the organization's, as accessions are, D-114): site managers and Donor
 * relations. **Approving** and **retiring** take a system manager or the
 * Donor relations role (DEED_TEMPLATES.md §1), and a recent sign-in, which
 * the caller states (`recentlySignedIn`, from the session; the staff API
 * passes it, T-069d). Which templates a site offers takes `site.settings`
 * on that site. Another organization's template answers like a missing one.
 *
 * **Versions.** Every save is the template's next version, kept for good.
 * Approving approves the current version: that is what donors are sent
 * (T-067). Saving an approved template makes a new current version and
 * leaves the approved one as it was, until the new one is approved too. A
 * retired template changes no more; deeds signed on it keep its versions.
 *
 * **Checks.** Every save runs core's `validateDeedTemplate`; approving also
 * needs `deedApprovalProblems` empty and no wording left for an attorney
 * (`[Attorney: …]`, the starters' marker). Starters can't be changed: they
 * are copied ("Copy of …") into the organization's own draft.
 */
import {
  STARTER_DEED_TEMPLATES,
  deedApprovalProblems,
  grantPermissions,
  isSiteId,
  issue,
  newRecordId,
  permits,
  validateDeedTemplate,
  type Access,
  type DeedTemplate,
  type Issue,
  type OrganizationId,
  type RolePermission,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  changeDeedTemplateStatus,
  insertDeedTemplate,
  listDeedTemplateFamily,
  listDeedTemplates,
  readDeedTemplateRow,
  readDeedTemplateVersion,
  readSiteDeedTemplates,
  replaceSiteDeedTemplates,
  saveDeedTemplateVersion,
  organizationSiteIds,
  type DeedTemplateStatus,
  type Queryable,
  type StoredDeedTemplate,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A template's list entry. */
export interface DeedTemplateSummary {
  readonly id: string;
  readonly title: string;
  readonly language: string;
  readonly status: DeedTemplateStatus;
  /** The current version: pass it as `expectedVersion` when changing the template. */
  readonly version: number;
  /** The version donors are sent, once approved. */
  readonly approvedVersion: number | null;
  /** `starter:<key>` or `template:<id>` when it was copied. */
  readonly copiedFrom: string | null;
  readonly changedAt: string;
  /** The family it belongs to: a template and its translations (T-069f, D-146). */
  readonly familyId: string;
}

/** One version of a template, with what stops it being approved. */
export interface DeedTemplateView extends DeedTemplateSummary {
  /** The version shown (the current one unless another was asked for). */
  readonly shownVersion: number;
  readonly template: DeedTemplate;
  /** Empty when the shown version can be approved. */
  readonly problems: readonly Issue[];
  /** Every template of its family (itself included), by language. */
  readonly translations: readonly {
    readonly id: string;
    readonly language: string;
    readonly status: DeedTemplateStatus;
    readonly approvedVersion: number | null;
  }[];
}

export interface StarterSummary {
  readonly key: string;
  readonly title: string;
  readonly purpose: string;
}

/** A starter with its wording, for a preview before it is copied (S-475). */
export interface StarterWithTemplate extends StarterSummary {
  readonly template: DeedTemplate;
}

export interface DeedTemplateOperations {
  /** The starter templates that ship with Oculus (to copy). */
  listStarterDeedTemplates(context: unknown): Promise<ServiceResult<readonly StarterSummary[]>>;
  /**
   * One starter with its wording (S-475: the deed form wizard previews it
   * before anything is copied). The same people as the list: `donors.view`.
   */
  readStarterDeedTemplate(
    context: unknown,
    key: unknown,
  ): Promise<ServiceResult<StarterWithTemplate>>;
  listDeedTemplates(context: unknown): Promise<ServiceResult<readonly DeedTemplateSummary[]>>;
  /** A template, at its current version or `options.version`. */
  readDeedTemplate(
    context: unknown,
    templateId: unknown,
    options?: { readonly version?: unknown },
  ): Promise<ServiceResult<DeedTemplateView>>;
  /**
   * A new draft: `{ template }` (the JSON, checked by core), `{ copyOf: {
   * starter } }` or `{ copyOf: { templateId } }` (a copy of the current
   * version, titled "Copy of …").
   */
  createDeedTemplate(context: unknown, input: unknown): Promise<ServiceResult<DeedTemplateView>>;
  /**
   * A translation of the template: a new draft in its family, in
   * `{ language }`, starting from the template's current wording for staff
   * to translate (T-069f, D-146). One template per language in a family.
   */
  createDeedTranslation(
    context: unknown,
    templateId: unknown,
    input: unknown,
  ): Promise<ServiceResult<DeedTemplateView>>;
  /** Saves the template as its next version. */
  saveDeedTemplate(
    context: unknown,
    templateId: unknown,
    template: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<DeedTemplateView>>;
  /** Approves the current version (system managers and Donor relations, recently signed in). */
  approveDeedTemplate(
    context: unknown,
    templateId: unknown,
    options: { readonly expectedVersion: unknown; readonly recentlySignedIn: unknown },
  ): Promise<ServiceResult<DeedTemplateView>>;
  /** Retires the template for good (as approving). */
  retireDeedTemplate(
    context: unknown,
    templateId: unknown,
    options: { readonly expectedVersion: unknown; readonly recentlySignedIn: unknown },
  ): Promise<ServiceResult<DeedTemplateView>>;
  /** The templates a site offers (`site.settings` on it). */
  readSiteDeedTemplates(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly string[]>>;
  /** Sets the templates a site offers: `{ templateIds }`, the organization's, none retired. */
  setSiteDeedTemplates(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<readonly string[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN = (): Refusal =>
  refusal(["templateId"], "unknown_deed_template", "There is no such deed template here.");
const UNKNOWN_SITE = (): Refusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNREADABLE = (): Refusal =>
  refusal(["template"], "unreadable_deed_template", "This stored template can't be read now.");
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number) as expectedVersion.",
  );

/** The most templates one site may offer. */
export const MAX_SITE_DEED_TEMPLATES = 20;

/** The starters' marker for wording only an attorney can supply. */
const ATTORNEY_MARKER = "[Attorney:";

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  // A built-in or custom role's permissions (custom roles came after T-069c).
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

/** Who approves and retires: system managers, and Donor relations (DEED_TEMPLATES.md §1). */
function approves(access: Access): boolean {
  return (
    access.systemManager ||
    access.grants.some((g) => g.role === "donor_relations" && g.scope === null)
  );
}

function version(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

/** What stops this version being approved: core's checks, and any wording left for an attorney. */
function problemsOf(template: DeedTemplate): readonly Issue[] {
  const problems = [...deedApprovalProblems(template)];
  if (JSON.stringify(template).includes(ATTORNEY_MARKER)) {
    problems.push(
      issue(
        ["template"],
        "attorney_wording",
        "This template still has wording marked for your attorney ([Attorney: …]). Replace it with the reviewed wording before approving.",
      ),
    );
  }
  return Object.freeze(problems);
}

/** "Copy of …", within the title's 120 characters. */
function copyTitle(title: string): string {
  const copy = `Copy of ${title}`;
  return copy.length <= 120 ? copy : `${copy.slice(0, 119)}…`;
}

export function deedTemplateOperations(run: Runner): DeedTemplateOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: UserId } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** The template at `shown` (its current version by default), checked by core. */
  async function view(
    tx: Queryable,
    org: OrganizationId,
    row: StoredDeedTemplate,
    shown: number = row.currentVersion,
  ): Promise<{ ok: true; value: DeedTemplateView } | Refusal> {
    const stored = await readDeedTemplateVersion(tx, org, row.id, shown);
    if (stored === undefined) {
      return refusal(
        ["options", "version"],
        "unknown_version",
        "This template has no such version.",
      );
    }
    const template = validateDeedTemplate(stored);
    if (!template.ok) return UNREADABLE();
    return {
      ok: true,
      value: Object.freeze({
        id: row.id,
        title: template.value.title,
        language: row.language,
        status: row.status,
        version: row.currentVersion,
        approvedVersion: row.approvedVersion,
        copiedFrom: row.copiedFrom,
        changedAt: row.changedAt,
        familyId: row.familyId,
        translations: Object.freeze(
          (await listDeedTemplateFamily(tx, org, row.familyId)).map((t) =>
            Object.freeze({
              id: t.id,
              language: t.language,
              status: t.status,
              approvedVersion: t.approvedVersion,
            }),
          ),
        ),
        shownVersion: shown,
        template: template.value,
        problems: problemsOf(template.value),
      }),
    };
  }

  /** Approve or retire, both the same shape. */
  function statusChange(name: string, to: "approved" | "retired") {
    return (
      context: unknown,
      templateId: unknown,
      options: { readonly expectedVersion: unknown; readonly recentlySignedIn: unknown },
    ): Promise<ServiceResult<DeedTemplateView>> =>
      run(name, context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        if (typeof templateId !== "string") return UNKNOWN();
        const row = await readDeedTemplateRow(tx, who.organizationId, templateId, { lock: true });
        if (row === undefined) return UNKNOWN();
        if (!approves(may.access)) return NOT_PERMITTED();
        if (own(options, "recentlySignedIn") !== true) {
          return refusal(
            [],
            "reauthentication_required",
            "Sign in again (password and code) to approve or retire a deed template.",
          );
        }
        const expected = version(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (row.status === "retired") {
          return refusal(["templateId"], "retired", "This template is retired and doesn't change.");
        }
        if (to === "approved") {
          const current = await view(tx, who.organizationId, row);
          if (!current.ok) return current;
          if (current.value.problems.length > 0) {
            return { ok: false, issues: current.value.problems };
          }
        }
        const changed = await changeDeedTemplateStatus(
          tx,
          who.organizationId,
          row.id,
          expected,
          to,
          may.userId,
        );
        if (!changed.ok) return { ok: false, issues: changed.issues };
        return view(tx, who.organizationId, changed.value);
      });
  }

  /** The site, if it is the organization's and the person may manage it. */
  async function managedSite(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId } | Refusal> {
    if (!isSiteId(siteId) || !(await organizationSiteIds(tx, org)).includes(siteId)) {
      return UNKNOWN_SITE();
    }
    if (!permits(access, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId };
  }

  return {
    listStarterDeedTemplates(context) {
      return run("listStarterDeedTemplates", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        return {
          ok: true,
          value: Object.freeze(
            STARTER_DEED_TEMPLATES.map((s) =>
              Object.freeze({ key: s.key, title: String(s.template.title), purpose: s.purpose }),
            ),
          ),
        };
      });
    },

    readStarterDeedTemplate(context, key) {
      return run("readStarterDeedTemplate", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        const starter = STARTER_DEED_TEMPLATES.find((s) => s.key === key);
        if (starter === undefined) {
          return refusal(["key"], "unknown_starter", "There is no such starter template.");
        }
        return {
          ok: true,
          value: Object.freeze({
            key: starter.key,
            title: String(starter.template.title),
            purpose: starter.purpose,
            template: starter.template as unknown as DeedTemplate,
          }),
        };
      });
    },

    listDeedTemplates(context) {
      return run("listDeedTemplates", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        const summaries = (await listDeedTemplates(tx, who.organizationId)).map(
          (row): DeedTemplateSummary =>
            Object.freeze({
              id: row.id,
              title: row.title ?? "(unreadable)",
              language: row.language,
              status: row.status,
              version: row.currentVersion,
              approvedVersion: row.approvedVersion,
              copiedFrom: row.copiedFrom,
              changedAt: row.changedAt,
              familyId: row.familyId,
            }),
        );
        return { ok: true, value: Object.freeze(summaries) };
      });
    },

    readDeedTemplate(context, templateId, options = {}) {
      return run("readDeedTemplate", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        if (typeof templateId !== "string") return UNKNOWN();
        const row = await readDeedTemplateRow(tx, who.organizationId, templateId);
        if (row === undefined) return UNKNOWN();
        const asked = own(options, "version");
        if (asked === undefined) return view(tx, who.organizationId, row);
        const shown = version(asked);
        if (shown === undefined || shown > row.currentVersion) {
          return refusal(
            ["options", "version"],
            "unknown_version",
            "This template has no such version.",
          );
        }
        return view(tx, who.organizationId, row, shown);
      });
    },

    createDeedTemplate(context, input) {
      return run("createDeedTemplate", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.edit")) return NOT_PERMITTED();
        let definition: unknown;
        let copiedFrom: string | null = null;
        if (hasOnly(input, ["template"])) {
          definition = own(input, "template");
        } else if (hasOnly(input, ["copyOf"])) {
          const copyOf = own(input, "copyOf");
          if (hasOnly(copyOf, ["starter"])) {
            const key = own(copyOf, "starter");
            const starter = STARTER_DEED_TEMPLATES.find((s) => s.key === key);
            if (starter === undefined) {
              return refusal(
                ["copyOf", "starter"],
                "unknown_starter",
                "There is no such starter template.",
              );
            }
            definition = { ...starter.template, title: copyTitle(String(starter.template.title)) };
            copiedFrom = `starter:${starter.key}`;
          } else if (hasOnly(copyOf, ["templateId"])) {
            const id = own(copyOf, "templateId");
            const row =
              typeof id === "string"
                ? await readDeedTemplateRow(tx, who.organizationId, id)
                : undefined;
            if (row === undefined) return UNKNOWN();
            const source = await view(tx, who.organizationId, row);
            if (!source.ok) return source;
            definition = {
              ...source.value.template,
              title: copyTitle(source.value.template.title),
            };
            copiedFrom = `template:${row.id}`;
          } else {
            return refusal(
              ["copyOf"],
              "invalid_request",
              "copyOf is { starter } or { templateId }.",
            );
          }
        } else {
          return refusal([], "invalid_request", "A new template is { template } or { copyOf }.");
        }
        const checked = validateDeedTemplate(definition);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => issue(["template", ...i.path], i.code, i.message)),
          };
        }
        const id = newRecordId();
        await insertDeedTemplate(tx, who.organizationId, {
          id,
          definition: checked.value,
          copiedFrom,
          actor: may.userId,
          language: checked.value.language,
        });
        const row = await readDeedTemplateRow(tx, who.organizationId, id);
        if (row === undefined) return UNREADABLE();
        return view(tx, who.organizationId, row);
      });
    },

    createDeedTranslation(context, templateId, input) {
      return run("createDeedTranslation", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        if (typeof templateId !== "string") return UNKNOWN();
        const source = await readDeedTemplateRow(tx, who.organizationId, templateId);
        if (source === undefined) return UNKNOWN();
        if (!holdsSomewhere(may.access, "donors.edit")) return NOT_PERMITTED();
        const language = own(input, "language");
        if (!hasOnly(input, ["language"]) || typeof language !== "string") {
          return refusal(
            ["language"],
            "invalid_request",
            'A translation is { language }, such as "es".',
          );
        }
        // The family's first template, locked: of two translations asked for
        // at once, the second sees the first's and is told (S-1786).
        await readDeedTemplateRow(tx, who.organizationId, source.familyId, { lock: true });
        const family = await listDeedTemplateFamily(tx, who.organizationId, source.familyId);
        if (family.some((t) => t.language === language)) {
          return refusal(
            ["language"],
            "translation_exists",
            "This template already has a version in that language.",
          );
        }
        const current = await view(tx, who.organizationId, source);
        if (!current.ok) return current;
        const checked = validateDeedTemplate({ ...current.value.template, language });
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => issue(["language"], i.code, i.message)),
          };
        }
        const id = newRecordId();
        await insertDeedTemplate(tx, who.organizationId, {
          id,
          definition: checked.value,
          copiedFrom: `template:${source.id}`,
          actor: may.userId,
          language,
          familyId: source.familyId,
        });
        const row = await readDeedTemplateRow(tx, who.organizationId, id);
        if (row === undefined) return UNREADABLE();
        return view(tx, who.organizationId, row);
      });
    },

    saveDeedTemplate(context, templateId, template, options) {
      return run("saveDeedTemplate", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        if (typeof templateId !== "string") return UNKNOWN();
        const row = await readDeedTemplateRow(tx, who.organizationId, templateId, { lock: true });
        if (row === undefined) return UNKNOWN();
        if (!holdsSomewhere(may.access, "donors.edit")) return NOT_PERMITTED();
        const expected = version(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (row.status === "retired") {
          return refusal(["templateId"], "retired", "This template is retired and doesn't change.");
        }
        const checked = validateDeedTemplate(template);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => issue(["template", ...i.path], i.code, i.message)),
          };
        }
        if (checked.value.language !== row.language) {
          return refusal(
            ["template", "language"],
            "language_fixed",
            "A template keeps its language. For another language, make a translation of it.",
          );
        }
        const saved = await saveDeedTemplateVersion(
          tx,
          who.organizationId,
          row.id,
          expected,
          checked.value,
          may.userId,
        );
        if (!saved.ok) return { ok: false, issues: saved.issues };
        const after = await readDeedTemplateRow(tx, who.organizationId, row.id);
        if (after === undefined) return UNREADABLE();
        return view(tx, who.organizationId, after);
      });
    },

    approveDeedTemplate: statusChange("approveDeedTemplate", "approved"),
    retireDeedTemplate: statusChange("retireDeedTemplate", "retired"),

    readSiteDeedTemplates(context, siteId) {
      return run("readSiteDeedTemplates", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        return {
          ok: true,
          value: await readSiteDeedTemplates(tx, who.organizationId, site.siteId),
        };
      });
    },

    setSiteDeedTemplates(context, siteId, input) {
      return run("setSiteDeedTemplates", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const ids = own(input, "templateIds");
        if (
          !hasOnly(input, ["templateIds"]) ||
          !Array.isArray(ids) ||
          ids.length > MAX_SITE_DEED_TEMPLATES ||
          new Set(ids).size !== ids.length ||
          !ids.every((id) => typeof id === "string")
        ) {
          return refusal(
            ["templateIds"],
            "invalid_request",
            `A site offers { templateIds }: up to ${String(MAX_SITE_DEED_TEMPLATES)} of the organization's templates, each once.`,
          );
        }
        const chosen: string[] = ids;
        for (const [index, id] of chosen.entries()) {
          // Locked, so none is retired between this check and the write.
          const row = await readDeedTemplateRow(tx, who.organizationId, id, { lock: true });
          if (row === undefined) {
            return refusal(
              ["templateIds", index],
              "unknown_deed_template",
              "There is no such deed template here.",
            );
          }
          if (row.status === "retired") {
            return refusal(
              ["templateIds", index],
              "retired",
              "A retired template can't be offered.",
            );
          }
        }
        await replaceSiteDeedTemplates(tx, who.organizationId, site.siteId, chosen);
        return {
          ok: true,
          value: await readSiteDeedTemplates(tx, who.organizationId, site.siteId),
        };
      });
    },
  };
}
