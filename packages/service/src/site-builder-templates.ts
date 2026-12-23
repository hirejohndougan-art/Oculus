/**
 * The page builder's library through the service (T-131l, D-511; storage:
 * migration 0562): a site's saved sections and pages, listed, saved and
 * deleted by its managers. A template's layout is checked as a builder
 * page's is (core's validatePageLayout) when it is saved and again when it
 * is read; a "section" template holds exactly one section. Templates are
 * staff-only and never drawn on the public site until inserted into a page
 * that is then published.
 *
 * **Who.** `site.settings` on the site, as every part of its design.
 * Another organization's site, or one the person can't manage, answers
 * `unknown_site`; a template that isn't there answers `unknown_template`.
 */
import {
  isSiteId,
  issue,
  permits,
  type BlueprintPage,
  type OrganizationId,
  type PageLayout,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { validateBlueprint, validatePageLayout } from "@oculus/core/site-checks";
import { isBlueprintStored } from "@oculus/core/builder-revisions";
import { siteOfOrganization, type Queryable } from "@oculus/db";
// Loaded on demand with this module (T-131t, S-188's budget).
import {
  countBuilderTemplates,
  deleteBuilderTemplate,
  insertBuilderTemplate,
  listBuilderTemplates,
  type BuilderTemplateKind,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import { own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** At most this many saved templates a site. */
export const MAX_BUILDER_TEMPLATES = 200;
export const MAX_TEMPLATE_NAME = 80;

/** A saved template as listed, its layout checked. */
export interface BuilderTemplateView {
  readonly id: string;
  readonly name: string;
  readonly kind: BuilderTemplateKind;
  readonly layout?: PageLayout;
  /** One saved from Blueprint's editor (T-199d), in place of `layout`. */
  readonly blueprint?: BlueprintPage;
  readonly savedBy: UserId;
  readonly savedAt: string;
}

export interface BuilderTemplateOperations {
  /** A site's saved templates, newest first (any that no longer read are left out). */
  listBuilderTemplates(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly BuilderTemplateView[]>>;
  /** Saves a section or page to the site's library. */
  saveBuilderTemplate(
    context: unknown,
    siteId: unknown,
    body: unknown,
  ): Promise<ServiceResult<{ readonly id: string }>>;
  /** Deletes one of the site's templates. */
  deleteBuilderTemplate(
    context: unknown,
    siteId: unknown,
    templateId: unknown,
  ): Promise<ServiceResult<{ readonly deleted: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");

const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

export function builderTemplateOperations(run: Runner): BuilderTemplateOperations {
  async function managedSite(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    if (!permits(access.value, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId };
  }

  return {
    listBuilderTemplates(context, siteId) {
      return run("listBuilderTemplates", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const stored = await listBuilderTemplates(tx, who.organizationId, site.siteId);
        const views: BuilderTemplateView[] = [];
        for (const t of stored) {
          const { layout: built, ...rest } = t;
          if (isBlueprintStored(built)) {
            const read = validateBlueprint(built);
            if (read.ok) views.push(Object.freeze({ ...rest, blueprint: read.value }));
            continue;
          }
          const read = validatePageLayout(built);
          if (read.ok) views.push(Object.freeze({ ...rest, layout: read.value }));
        }
        return { ok: true, value: Object.freeze(views) };
      });
    },

    saveBuilderTemplate(context, siteId, body) {
      return run("saveBuilderTemplate", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        if (typeof body !== "object" || body === null || Array.isArray(body)) {
          return refusal([], "not_an_object", "A template is { name, kind, layout or blueprint }.");
        }
        const extra = Object.keys(body).filter(
          (k) => !["name", "kind", "layout", "blueprint"].includes(k),
        );
        if (extra.length > 0) {
          return refusal(
            [extra[0] ?? ""],
            "unknown_key",
            "A template is { name, kind, layout or blueprint }.",
          );
        }
        const name = own(body, "name");
        if (
          typeof name !== "string" ||
          name.trim() === "" ||
          name.length > MAX_TEMPLATE_NAME ||
          CONTROL.test(name)
        ) {
          return refusal(
            ["name"],
            "invalid_name",
            `A template's name is 1 to ${String(MAX_TEMPLATE_NAME)} characters of plain text.`,
          );
        }
        const kind = own(body, "kind");
        if (kind !== "section" && kind !== "page") {
          return refusal(["kind"], "invalid_kind", "A template is a section or a page.");
        }
        // Blueprint's editor saves its elements (T-199d); T-131's builder its layout.
        const blueprint = own(body, "blueprint");
        const key = blueprint === undefined ? "layout" : "blueprint";
        const read =
          blueprint === undefined
            ? validatePageLayout(own(body, "layout"))
            : own(body, "layout") === undefined
              ? validateBlueprint(blueprint)
              : refusal(["layout"], "two_layouts", "Give a layout or a blueprint, not both.");
        if (!read.ok) {
          return {
            ok: false,
            issues: read.issues.map((i) => issue([key, ...i.path], i.code, i.message)),
          };
        }
        const held = "elements" in read.value ? read.value.elements : read.value.sections;
        if (held.length === 0 || (kind === "section" && held.length !== 1)) {
          return refusal(
            [key, "elements" in read.value ? "elements" : "sections"],
            "invalid_template",
            kind === "section"
              ? "A section template holds exactly one section."
              : "A page template holds at least one section.",
          );
        }
        if (
          (await countBuilderTemplates(tx, who.organizationId, site.siteId)) >=
          MAX_BUILDER_TEMPLATES
        ) {
          return refusal(
            [],
            "too_many_templates",
            `A site keeps at most ${String(MAX_BUILDER_TEMPLATES)} saved templates. Delete some first.`,
          );
        }
        const id = await insertBuilderTemplate(tx, {
          organizationId: who.organizationId,
          siteId: site.siteId,
          name: name.trim(),
          kind,
          layout: read.value,
          savedBy: site.userId,
        });
        return { ok: true, value: Object.freeze({ id }) };
      });
    },

    deleteBuilderTemplate(context, siteId, templateId) {
      return run("deleteBuilderTemplate", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const deleted =
          typeof templateId === "string" &&
          (await deleteBuilderTemplate(tx, who.organizationId, site.siteId, templateId));
        if (!deleted) {
          return refusal(["templateId"], "unknown_template", "This site has no such template.");
        }
        return { ok: true, value: Object.freeze({ deleted: true as const }) };
      });
    },
  };
}
