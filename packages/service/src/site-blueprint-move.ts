/**
 * Moves a site's pages, header, footer and saved templates to Blueprint's
 * format (T-199d, D-634), live and in draft, in one transaction: all of a
 * site moves or none of it does, and a second run finds nothing left to do.
 * What was live before is kept as a page revision, so any page can be put
 * back. A page (or header, footer, template) that wouldn't pass its check
 * afterwards stays as it is and is named in the answer. T-199g runs it.
 *
 * **Who.** `site.settings` on the site, as every part of its design.
 *
 * **By itself (S-999, D-981).** The background job moves every site whose
 * live pages, header or footer aren't in the format yet
 * (`moveSitesToBlueprint`). Only the format changes, so whoever last
 * published a part stays the one named on it, and the site's design history
 * gets no entry: nobody published anything.
 */
import { randomInt } from "node:crypto";
import {
  isSiteId,
  issue,
  permits,
  starterTheme,
  DEFAULT_STARTER_THEME_KEY,
  validateTheme,
  type OrganizationId,
  type SiteId,
  type SitePage,
  type UserId,
} from "@oculus/core";
import {
  layoutFromBlocks,
  newNodeId,
  validateBlueprint,
  validatePageLayout,
  validateSiteHeaderFooter,
  validateSitePages,
} from "@oculus/core/site-checks";
import { isBlueprintStored } from "@oculus/core/builder-revisions";
import { convertLayout, type ConvertTheme } from "@oculus/core/blueprint";
import { blueprintHeaderFooter, blueprintSitePages } from "@oculus/core/blueprint-move";
import {
  deleteDesignDrafts,
  insertDesignPublication,
  readDesignDrafts,
  readSiteHeaderFooter,
  pagesDraftDocument,
  readNextSitePages,
  readSitePages,
  readSiteTheme,
  readTheme,
  siteOfOrganization,
  writeDesignDraft,
  writeSiteHeaderFooter,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  deleteBuilderTemplate,
  sitesNotInBlueprint,
  insertBuilderTemplate,
  insertPageRevisions,
  listBuilderTemplates,
  lockSitePages,
  markSiteDocument,
  markSiteParts,
  publishPagesHeader,
  readPartStates,
  rewritePages,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface BlueprintMove {
  /** How many live pages, drafted pages and templates moved. */
  readonly pages: number;
  readonly draftPages: number;
  readonly templates: number;
  /** The header and footer that moved, live or in draft. */
  readonly parts: readonly ("header" | "footer")[];
  /** What stayed as it was, by name, for someone to look at. */
  readonly kept: readonly string[];
}

export interface BlueprintMoveOperations {
  moveSiteToBlueprint(context: unknown, siteId: unknown): Promise<ServiceResult<BlueprintMove>>;
}

const SPACINGS: ReadonlyMap<string, number> = new Map([
  ["compact", 0.75],
  ["regular", 1],
  ["roomy", 1.35],
]);

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** The shape today's pages are drawn with: the live theme's, or the default one's as the public pages do. */
async function shapeOf(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<ConvertTheme> {
  const stored = await readSiteTheme(tx, organizationId, siteId);
  const row = stored === undefined ? undefined : await readTheme(tx, stored.themeKey);
  const read = row === undefined ? undefined : validateTheme(row.theme);
  const shape = (read?.ok === true ? read.value : starterTheme(DEFAULT_STARTER_THEME_KEY))?.shape;
  return {
    spacing: SPACINGS.get(shape?.spacing ?? "regular") ?? 1,
    corner: shape?.corner ?? 4,
    borderWidth: shape?.borderWidth ?? 1,
  };
}

const makeId = (taken: ReadonlySet<string>) =>
  newNodeId(() => randomInt(1 << 30) / (1 << 30), taken);

export function blueprintMoveOperations(run: Runner): BlueprintMoveOperations {
  return {
    moveSiteToBlueprint(context, siteId) {
      return run("moveSiteToBlueprint", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (
          !isSiteId(siteId) ||
          !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
          !permits(access.value, "site.settings", { on: "site", siteId })
        ) {
          return refusal(["siteId"], "unknown_site", "There is no such site here.");
        }
        return move(tx, who.organizationId, siteId, access.userId);
      });
    },
  };
}

/**
 * Moves every live site not yet in the format, each in its own transaction;
 * one that fails is reported and left for the next run. Returns how many
 * sites had something moved.
 */
export async function moveSitesToBlueprint(
  db: Database,
  onError: (error: unknown) => void,
): Promise<number> {
  let sites = 0;
  for (const site of await sitesNotInBlueprint(db)) {
    try {
      const done = await db.transaction(async (tx) => {
        const result = await move(tx, site.organizationId, site.siteId, {
          pages: site.pagesBy,
          headerFooter: site.headerFooterBy,
        });
        // A refusal (something saved meanwhile) takes everything back.
        if (!result.ok) throw new Error("the site changed while it was moved");
        return result.value;
      });
      if (done.pages + done.parts.length > 0) sites += 1;
    } catch (error) {
      onError(error);
    }
  }
  return sites;
}

async function move(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  by: UserId | { readonly pages: UserId; readonly headerFooter: UserId },
): Promise<ServiceResult<BlueprintMove>> {
  const pagesBy = typeof by === "string" ? by : by.pages;
  const headerFooterBy = typeof by === "string" ? by : by.headerFooter;
  const theme = await shapeOf(tx, organizationId, siteId);
  const kept = new Set<string>();
  const parts = new Set<"header" | "footer">();
  // The drafts and the live rows locked, so a save or publish waits and then finds a new version.
  await lockSitePages(tx, organizationId, siteId);
  const drafts = await readDesignDrafts(tx, organizationId, siteId, { lock: true });
  const livePages = await readSitePages(tx, organizationId, siteId, { lock: true });
  const liveHf = await readSiteHeaderFooter(tx, organizationId, siteId, { lock: true });
  const published: ("pages" | "header_footer")[] = [];
  let pages = 0;
  let draftPages = 0;

  let pagesVersion = livePages.version;
  const movedLive: SitePage[] = [];
  const movedDrafts: SitePage[] = [];
  if (livePages.version > 0) {
    const read = validateSitePages(livePages.pages);
    if (!read.ok) kept.add("The live pages");
    else {
      const moved = blueprintSitePages(read.value, theme, makeId);
      for (const id of moved.kept) kept.add(titleOf(read.value.pages, id));
      pages = moved.switched.length;
      if (pages > 0) {
        const ids = new Set(moved.switched);
        await insertPageRevisions(
          tx,
          organizationId,
          siteId,
          read.value.pages
            .filter((p) => ids.has(p.id))
            .map((p) => ({
              id: p.id,
              title: p.title,
              layout: p.layout ?? layoutFromBlocks(p.blocks, makeId),
            })),
          pagesBy,
        );
        movedLive.push(...moved.pages.pages.filter((p) => ids.has(p.id)));
        pagesVersion = await publishPagesHeader(
          tx,
          organizationId,
          siteId,
          pagesDraftDocument(read.value),
          pagesBy,
        );
        published.push("pages");
      }
    }
  }

  let hfVersion = liveHf.version;
  if (liveHf.version > 0) {
    const read = validateSiteHeaderFooter(liveHf.document);
    if (!read.ok) kept.add("The live header and footer");
    else {
      const moved = blueprintHeaderFooter(read.value, theme);
      for (const part of moved.kept) kept.add(`The ${part}`);
      for (const part of moved.switched) parts.add(part);
      if (moved.switched.length > 0) {
        const written = await writeSiteHeaderFooter(
          tx,
          organizationId,
          siteId,
          moved.headerFooter,
          liveHf.version,
          headerFooterBy,
        );
        if (!written.ok) return written;
        hfVersion = written.value.version;
        await markSiteDocument(tx, organizationId, siteId, "header_footer", moved.headerFooter);
        published.push("header_footer");
      }
    }
  }

  for (const draft of drafts) {
    // A draft started from what was live then stays one started from it now.
    const rebase = async (document: object, was: number, now: number) => {
      await deleteDesignDrafts(tx, organizationId, siteId, [draft.part]);
      const basedOn = draft.basedOn === was ? now : draft.basedOn;
      return writeDesignDraft(
        tx,
        organizationId,
        siteId,
        draft.part,
        { document, basedOn },
        0,
        draft.changedBy,
      );
    };
    if (draft.part === "pages") {
      const read = validateSitePages(await readNextSitePages(tx, organizationId, siteId));
      if (!read.ok) {
        kept.add("The pages' draft");
        continue;
      }
      const moved = blueprintSitePages(read.value, theme, makeId);
      for (const id of moved.kept) kept.add(titleOf(read.value.pages, id));
      draftPages = moved.switched.length;
      // Only what the draft changes is its own; the rest is the live pages, moved above.
      const ids = new Set(moved.switched);
      const drafted = await readPartStates(tx, organizationId, siteId, moved.switched);
      for (const { id, drafted: own } of drafted) if (!own) ids.delete(id);
      movedDrafts.push(...moved.pages.pages.filter((p) => ids.has(p.id)));
      if (draftPages > 0 || pagesVersion !== livePages.version) {
        const written = await rebase(
          pagesDraftDocument(read.value),
          livePages.version,
          pagesVersion,
        );
        if (!written.ok) return written;
      }
    } else if (draft.part === "header_footer") {
      const read = validateSiteHeaderFooter(draft.document);
      if (!read.ok) {
        kept.add("The header and footer's draft");
        continue;
      }
      const moved = blueprintHeaderFooter(read.value, theme);
      for (const part of moved.kept) kept.add(`The ${part}`);
      for (const part of moved.switched) parts.add(part);
      if (moved.switched.length > 0 || hfVersion !== liveHf.version) {
        const written = await rebase(moved.headerFooter, liveHf.version, hfVersion);
        if (!written.ok) return written;
      }
    }
  }

  if (movedLive.length + movedDrafts.length > 0) {
    await rewritePages(tx, organizationId, siteId, movedLive, movedDrafts, pagesBy);
    await markSiteParts(
      tx,
      organizationId,
      siteId,
      movedLive.map((p) => p.id),
    );
  }

  let templates = 0;
  for (const t of await listBuilderTemplates(tx, organizationId, siteId)) {
    if (isBlueprintStored(t.layout)) continue;
    const read = validatePageLayout(t.layout);
    const moved = read.ok ? validateBlueprint(convertLayout(read.value, theme)) : read;
    if (!moved.ok) {
      kept.add(`The template "${t.name}"`);
      continue;
    }
    await deleteBuilderTemplate(tx, organizationId, siteId, t.id);
    await insertBuilderTemplate(tx, {
      organizationId,
      siteId,
      name: t.name,
      kind: t.kind,
      layout: moved.value,
      savedBy: t.savedBy,
    });
    templates += 1;
  }

  if (published.length > 0 && typeof by === "string") {
    await insertDesignPublication(tx, {
      organizationId,
      siteId,
      actorId: by,
      action: "published",
      parts: published,
    });
  }
  return {
    ok: true,
    value: Object.freeze({
      pages,
      draftPages,
      templates,
      parts: Object.freeze([...parts].sort()),
      kept: Object.freeze([...kept]),
    }),
  };
}

function titleOf(
  pages: readonly { readonly id: string; readonly title: string }[],
  id: string,
): string {
  return `The page "${pages.find((p) => p.id === id)?.title ?? id}"`;
}
