/**
 * Themes and each site's theme settings through the service (T-079a, D-135;
 * core: themes.ts, D-132; storage: migration 0079).
 *
 * **Who** (D-025). Installing a theme, or installing a new version of one,
 * takes `system.plugins`: system managers only. Listing the installed
 * themes takes `site.settings` on any site (or a system manager): those
 * are the people who choose among them. Reading and saving a site's theme
 * settings take `site.settings` on that site. Another organization's site,
 * or one the person can't manage, answers like a missing one.
 *
 * **Checked whole, every time.** A theme is checked by core's
 * `validateTheme` before it is stored (format, closed lists, contrast). A
 * site's settings are the theme it chose plus its own adjustments; saving
 * them runs the contrast check (`contrastReport`) on the colours the site
 * will actually draw with: a pair under its minimum refuses the save
 * (`low_contrast`, naming the pair and the ratio), a pair close to it is
 * saved with a warning. Installing a new version of a theme runs the same
 * check for every site that uses it, with each site's adjustments, and is
 * refused (`sites_would_fail`) if any would fail, so an update never breaks
 * a site's contrast behind its manager's back. Both take the theme row's
 * lock (a site's save shares it, an install takes it alone), so the two
 * can't each pass and fail together.
 *
 * Stored data is checked again by core when it is read; a stored theme or
 * adjustment core refuses answers `unreadable_theme`, never used as it is.
 */
import { createHash } from "node:crypto";
import type { AccessibilityFinding } from "@oculus/core/site-accessibility";
import {
  contrastReport,
  applicableFieldDisplay,
  effectiveTheme,
  EMPTY_FIELD_DISPLAY,
  EMPTY_MENUS,
  EMPTY_HEADER_FOOTER,
  EMPTY_PAGES,
  fieldDisplayIssues,
  isRecordId,
  exhibitsOnSite,
  isSiteId,
  issue,
  menuPageIds,
  menuRecordIds,
  permits,
  RIGHTS_FIELD_KEY,
  validateSiteFieldDisplay,
  validateSiteMenus,
  everyMenu,
  menuItemLinks,
  grantPermissions,
  validateTheme,
  validateThemeAdjustments,
  type Access,
  type BlueprintPage,
  type ContrastFinding,
  type PageLayout,
  type EffectiveTheme,
  type ExhibitLook,
  type Issue,
  type OrganizationId,
  type SiteFieldDisplay,
  type SiteId,
  type SiteHeaderFooter,
  type SiteMenus,
  type SitePages,
  type Theme,
  type ThemeAdjustments,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  DESIGN_PARTS,
  deleteDesignDrafts,
  insertDesignPublication,
  insertExhibitPublication,
  listTemplates,
  listThemes,
  readSiteFieldDisplay as readStoredFieldDisplay,
  readDesignDrafts,
  readSiteMenus as readStoredMenus,
  pagesDraftDocument,
  readNextSitePages,
  readSitePages as readStoredPages,
  readSiteHeaderFooter as readStoredHeaderFooter,
  readSiteLogo,
  readSiteTheme,
  mediaNotOnSite,
  recordsNotInOrganization,
  writeSiteMenus,
  writeSiteHeaderFooter,
  writeSiteFieldDisplay,
  writeDesignDraft,
  readTheme,
  siteOfOrganization,
  sitesUsingTheme,
  writeSiteTheme,
  writeTheme,
  type DesignPart,
  type StoredDesignDraft,
  type Queryable,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess, readExhibitAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";
import type { SiteCopy } from "./site-copies.js";
import type { DuePublishDate, ExhibitPreview, HeaderVersionEntry } from "@oculus/db/on-demand";
import type { MadePreview } from "./exhibit-previews.js";
import type { PublishDateView, PublishHow } from "./publish-dates.js";
import type { ErasedExhibits } from "./exhibits-away.js";
import type { SiteExhibitView } from "./site-exhibits.js";
import type { Missing, Named } from "./site-header-versions.js";
import type { ListedParts, SitePagesSummary, SitePartView } from "./site-page-lists.js";

/** The full checks of pages, headers and footers, loaded only when one is read or saved (S-551). */
type SiteChecks = typeof import("@oculus/core/site-checks");
const siteChecks = (): Promise<SiteChecks> => import("@oculus/core/site-checks");
/** Loaded only to save or publish pages (T-208a). */
const pageChanges = () => import("./site-page-changes.js");
/** Loaded only for Design's lists of pages (T-208c). */
const pageLists = () => import("./site-page-lists.js");
/** Loaded only for one exhibit's own screens (T-207b). */
const siteExhibits = () => import("./site-exhibits.js");
/** Loaded only for its reviews (T-207f). */
const exhibitReviews = () => import("./exhibit-reviews.js");
const exhibitPreviews = () => import("./exhibit-previews.js");
const exhibitsAway = () => import("./exhibits-away.js");
const publishDates = () => import("./publish-dates.js");
/** The most exhibits one request erases (S-3230). */
const MAX_ERASED_AT_ONCE = 100;
/** How a publish is made when nobody makes it by hand (T-207m): only this module can say so. */
const HOW: unique symbol = Symbol("how a publish is made");
const howOf = (options: unknown): PublishHow | undefined =>
  typeof options === "object" && options !== null
    ? (options as { readonly [HOW]?: PublishHow })[HOW]
    : undefined;
/** Loaded only for its own colours and fonts, and a publish's checks (T-207h). */
const exhibitLooks = () => import("./exhibit-looks.js");

/** An exhibit as someone who may edit only it sees it: not what of the site it waits for. */
function forEditor(exhibit: SiteExhibitView): SiteExhibitView {
  const { waits, ...rest } = exhibit;
  return waits === undefined ? exhibit : Object.freeze(rest);
}

/** A header's versions, newest first (T-209b). */
export interface HeaderVersions {
  readonly versions: readonly (HeaderVersionEntry & {
    /** What visitors see now. */
    readonly live: boolean;
  })[];
  readonly total: number;
}

export interface HeaderVersionRestored {
  /** How many links, elements and pictures of it the site no longer has. */
  readonly leftOut: number;
}

/** An installed theme, as checked by core. */
export interface InstalledTheme {
  readonly theme: Theme;
  /** Pass it as `expectedRevision` when installing a new version of the theme. */
  readonly revision: number;
  readonly installedAt: string;
}

/** A site's theme settings, and what they draw with. */
export interface SiteThemeView {
  readonly themeKey: string;
  readonly adjustments: ThemeAdjustments;
  /** Pass it as `expectedVersion` when saving; 0 while the site hasn't chosen a theme. */
  readonly version: number;
  /** The theme's colours and fonts with the site's adjustments over them. */
  readonly effective: EffectiveTheme;
  /** Pairs that pass but are close to their minimum. */
  readonly warnings: readonly ContrastFinding[];
  /**
   * The site's stored adjustments couldn't be read (a check made stricter
   * since they were saved): shown as none, so the next save (from
   * `version`) replaces them (Stage 2 review of T-079a).
   */
  readonly unreadableAdjustments?: true;
}

/**
 * The site's stored theme is missing or no longer readable (a theme file core
 * now refuses, or one removed). Answered, not refused, with the stored
 * version, so a manager can choose another theme and save over it instead of
 * meeting a server error (point 3 of T-084a2, T-084a2b2).
 */
export interface SiteThemeUnreadable {
  readonly unreadableTheme: true;
  /** The theme key the site has stored. */
  readonly themeKey: string;
  readonly version: number;
}

/** A copy of a page or an exhibit that was made (T-207n). */
export type SiteCopyView = Omit<SiteCopy, "ok">;

export interface ThemeOperations {
  /** The installed themes, for a system manager or anyone who manages a site. */
  listThemes(context: unknown): Promise<ServiceResult<readonly InstalledTheme[]>>;
  /**
   * Installs a theme (the parsed JSON of its file), as a new one
   * (`expectedRevision` 0) or as a new version of the installed one at
   * `expectedRevision`. System managers only.
   */
  installTheme(
    context: unknown,
    theme: unknown,
    options: { readonly expectedRevision: unknown },
  ): Promise<
    ServiceResult<{
      readonly theme: Theme;
      readonly revision: number;
      readonly warnings: readonly ContrastFinding[];
    }>
  >;
  /** The site's theme settings, or `null` while it hasn't chosen a theme. */
  readSiteTheme(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<SiteThemeView | SiteThemeUnreadable | null>>;
  /** Chooses an installed theme for the site, with the site's own adjustments (`{}` for none). */
  saveSiteTheme(
    context: unknown,
    siteId: unknown,
    settings: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SiteThemeView>>;
  /**
   * The site's design drafts (T-084b, D-149): today the theme settings'
   * draft (`null` when there is none), with what it draws with. For the
   * site's managers, as `readSiteTheme`.
   */
  readSiteDesignDraft(context: unknown, siteId: unknown): Promise<ServiceResult<SiteDesignDraft>>;
  /**
   * Saves the site's theme settings as a draft, checked as `saveSiteTheme`
   * checks them (the contrast check included); the live settings don't
   * change until it is published. `expectedVersion` is the draft's own (0
   * for a new draft, which starts from the live settings' version).
   */
  saveSiteThemeDraft(
    context: unknown,
    siteId: unknown,
    settings: unknown,
    options: DraftSaveOptions,
  ): Promise<ServiceResult<ThemeDraftView>>;
  /**
   * Publishes every draft of the site's design: each part is checked again
   * and copied into its live table, and the drafts go, in one transaction,
   * logged. Refused (`published_changed`) when a part's live settings were
   * changed since its draft started; `nothing_to_publish` without drafts.
   *
   * The accessibility check (T-083, D-027, D-162) runs on the whole design
   * as it would be live, inside the same transaction: a serious finding
   * refuses the publish (its own code, e.g. `image_description_unhelpful`);
   * minor ones refuse it with one `needs_confirmation` issue each (path
   * `["confirm", code, key]`) until `options.confirm` lists exactly those
   * `{ code, key }` pairs, so a warning the editor never saw is never
   * published past.
   */
  publishSiteDesign(
    context: unknown,
    siteId: unknown,
    /**
     * `only: ["theme"]` publishes just those parts' drafts and leaves the
     * others as drafts: the Themes tab's Apply button (John, 2026-12-07).
     * `expectedDraft`: the tag (`designDraftTag`) of the drafts being
     * published, as the editor saw them (S-413, D-423); changed since, it
     * is `version_conflict` and nothing goes live.
     */
    options?: {
      readonly confirm?: unknown;
      readonly only?: unknown;
      readonly expectedDraft?: unknown;
    },
  ): Promise<ServiceResult<{ readonly published: readonly string[] }>>;
  /**
   * The site's live menus (T-084c, D-159): `{ main: [], footer: [] }` and
   * version 0 before any were published. For the site's managers.
   */
  readSiteMenus(context: unknown, siteId: unknown): Promise<ServiceResult<SiteMenusView>>;
  /**
   * Saves the site's menus as a draft (T-084c), checked whole by core's
   * `validateSiteMenus`; every record linked to must be the
   * organization's. Published with the rest of the design.
   * `expectedVersion` is the draft's own (0 for a new draft).
   */
  saveSiteMenusDraft(
    context: unknown,
    siteId: unknown,
    menus: unknown,
    options: DraftSaveOptions,
  ): Promise<ServiceResult<MenusDraftView>>;
  /**
   * The site's live pages (T-084d1, D-161): `{ pages: [] }` and version 0
   * before any were published. For the site's managers.
   */
  readSitePages(context: unknown, siteId: unknown): Promise<ServiceResult<SitePagesView>>;
  /**
   * Saves all the site's pages as a draft (T-084d1), checked whole by
   * core's `validateSitePages`; every record an image or link uses must be
   * the organization's. Published with the rest of the design.
   * `expectedVersion` is the draft's own (0 for a new draft).
   */
  saveSitePagesDraft(
    context: unknown,
    siteId: unknown,
    pages: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<PagesDraftView>>;
  /**
   * The site's design drafts as `readSiteDesignDraft` gives them, the pages'
   * in numbers only (T-208c): what the Design screens and the API read.
   */
  readSiteDesign(context: unknown, siteId: unknown): Promise<ServiceResult<SiteDesignView>>;
  /**
   * Some of the site's pages, global blocks and exhibits, as they would be
   * with everything published, by name and address and never what they hold
   * (T-208c): `{ kind?, find?, state?, exhibit?, ids?, addresses?, sort?,
   * offset?, limit? }`, 50 at a time and at most 100.
   */
  listSitePages(
    context: unknown,
    siteId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<ListedParts>>;
  /** One page, global block or exhibit whole, with its version; `unknown_page` when there is none. */
  readSitePage(
    context: unknown,
    siteId: unknown,
    partId: unknown,
  ): Promise<ServiceResult<SitePartView>>;
  /**
   * How many pages the site has, which standard pages it has and hides, and
   * with `features` what its pages use that a privacy notice says.
   */
  summarizeSitePages(
    context: unknown,
    siteId: unknown,
    options?: { readonly features?: boolean },
  ): Promise<ServiceResult<SitePagesSummary>>;
  /**
   * Saves some of the site's pages, global blocks and exhibits in the draft
   * (T-208a, D-1030): `{ pages?, globals?, exhibits?, remove?, hide?, show?,
   * versions }`, each part whole, `remove` by ID, and in `versions` the
   * version each was read at (0 for a new one). All of it is saved or none;
   * a part someone else changed since is `version_conflict`, and the rest
   * of the site is neither read nor sent.
   */
  saveSitePageChanges(
    context: unknown,
    siteId: unknown,
    changes: unknown,
  ): Promise<ServiceResult<SavedSitePages>>;
  /**
   * Copies one page as the draft has it (T-207n): beside it, marked as a
   * draft, or in the exhibit it is in. `options`: `{ title? }`.
   */
  copySitePage(
    context: unknown,
    siteId: unknown,
    pageId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<SiteCopyView>>;
  /** Copies one exhibit, its header, menus and pages (T-207n), as a draft of its own. */
  copySiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<SiteCopyView>>;
  /**
   * The versions of the site's header and menus that visitors saw, newest
   * first, `HEADER_VERSIONS_AT_ONCE` at a time (`before`: those older than
   * it); with `exhibitId`, that exhibit's own (T-209b, D-1093).
   */
  listSiteHeaderVersions(
    context: unknown,
    siteId: unknown,
    options?: { readonly exhibitId?: unknown; readonly before?: unknown },
  ): Promise<ServiceResult<HeaderVersions>>;
  /**
   * Puts one of them in the draft, in place of the header and menus there;
   * the footer stays. What it names that the site no longer has is left out.
   */
  restoreSiteHeaderVersion(
    context: unknown,
    siteId: unknown,
    version: unknown,
    options?: { readonly exhibitId?: unknown; readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<HeaderVersionRestored>>;
  /**
   * One exhibit whole, with what publishing it would do (T-207b, D-1051):
   * each exhibit is drafted and published by itself.
   */
  readSiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
  ): Promise<ServiceResult<SiteExhibitView>>;
  /**
   * Starts an exhibit of this name in the draft (T-207e, D-1060), as the
   * Exhibits screen does: its main page, with its introduction and the list
   * of its pages locked, a first page under it, a header like the site's and
   * a menu that leads to both. `layout` (core's `EXHIBIT_LAYOUTS`) is how
   * the first page starts (T-207p): plain when left out.
   */
  startSiteExhibit(
    context: unknown,
    siteId: unknown,
    title: unknown,
    layout?: unknown,
  ): Promise<ServiceResult<SiteExhibitView>>;
  /**
   * Says an exhibit is ready for a site manager to look at and publish
   * (T-207f, D-1061), `options` `{ note?, expectedDraft? }`: for whoever may
   * edit it. It can still be changed; what was sent is known by its tag.
   */
  sendSiteExhibitForReview(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<SiteExhibitView>>;
  /** Sends one back to its editors, `options` `{ note }` saying what to change: site managers only. */
  returnSiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<SiteExhibitView>>;
  /**
   * Makes one exhibit and its pages live as drafted, and nothing else of the
   * site's: neither its own changes nor another exhibit's. `confirm` and
   * `expectedDraft` (the exhibit's `tag`) as `publishSiteDesign` has them.
   * `null` once an exhibit its draft takes off is gone.
   */
  publishSiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: { readonly confirm?: unknown; readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<SiteExhibitView | null>>;
  /** Takes a live exhibit and its pages down; all of it is kept as its draft. */
  unpublishSiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: { readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<SiteExhibitView | null>>;
  /**
   * Moves an exhibit off the site to Past exhibits, or to the Trash, where it
   * is erased after thirty days (S-2940, D-1410): visitors find none of it,
   * and all of it is kept. Site managers only, as the two below.
   */
  putSiteExhibitAway(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    place: "past" | "trash",
    options?: { readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<SiteExhibitView | null>>;
  /**
   * Puts one back: a past one on the site, published with every check and
   * without a last day that is over (`confirm` as `publishSiteExhibit` has
   * it); one in the Trash where it was, though never straight on the site.
   */
  putSiteExhibitBack(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: { readonly confirm?: unknown; readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<SiteExhibitView | null>>;
  /** Erases one in the Trash for good, with its pages; records and pictures stay. */
  eraseSiteExhibit(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: { readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<null>>;
  /**
   * Erases several in the Trash for good (S-3230), at most
   * `MAX_ERASED_AT_ONCE`: those named and no others. One something else of
   * the site still leads to stays, with why. Site managers only.
   */
  eraseSiteExhibits(
    context: unknown,
    siteId: unknown,
    exhibitIds: unknown,
  ): Promise<ServiceResult<ErasedExhibits>>;
  /**
   * When an exhibit (`exhibitId`), or the site's own design (undefined), is
   * to be published by itself (T-207m, D-1081), with the organization's
   * clocks: site managers only, as the two below.
   */
  readSitePublishDate(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
  ): Promise<ServiceResult<PublishDateView>>;
  /**
   * Sets it: `{ at, expectedDraft, confirm? }`, `at` as `YYYY-MM-DDTHH:MM`
   * on the organization's clocks. The publish is tried first and undone, so
   * whatever would refuse it is said now.
   */
  setSitePublishDate(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options: unknown,
  ): Promise<ServiceResult<PublishDateView>>;
  /** Takes it away; nothing is published. */
  dropSitePublishDate(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
  ): Promise<ServiceResult<PublishDateView>>;
  /**
   * Publishes what a date that has come was set for, as whoever set it: for
   * the background job alone. Refused as a publish by hand is.
   */
  publishOnDate(due: DuePublishDate): Promise<ServiceResult<unknown>>;
  /** An exhibit's open preview link (T-207l, D-1080), or null: site managers only, as the two below. */
  readSiteExhibitPreview(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
  ): Promise<ServiceResult<ExhibitPreview | null>>;
  /**
   * Makes a link that shows the exhibit's draft without signing in, for
   * `days` (1 to 30), and turns the one before off. The secret comes back
   * this once; only its hash is kept.
   */
  makeSiteExhibitPreview(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    days: unknown,
  ): Promise<ServiceResult<MadePreview>>;
  /** Turns its link off, whoever has it; `null` whether or not one was open. */
  endSiteExhibitPreview(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
  ): Promise<ServiceResult<null>>;
  /** Throws one exhibit's draft away; one not on the site goes to the Trash (`null`), S-2940. */
  discardSiteExhibitDraft(
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options?: { readonly expectedDraft?: unknown },
  ): Promise<ServiceResult<SiteExhibitView | null>>;
  /**
   * The site's live header and footer (T-084f1, D-161): empty and version 0
   * before any were published. For the site's managers.
   */
  readSiteHeaderFooter(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<SiteHeaderFooterView>>;
  /**
   * Saves the site's header and footer as a draft (T-084f1), checked whole
   * by core's `validateSiteHeaderFooter`; every record linked to must be the
   * organization's and every page linked to one of the site's (the pages'
   * draft, or the live pages). `expectedVersion` is the draft's own.
   */
  saveSiteHeaderFooterDraft(
    context: unknown,
    siteId: unknown,
    document: unknown,
    options: DraftSaveOptions,
  ): Promise<ServiceResult<HeaderFooterDraftView>>;
  /**
   * The fields the site's public pages leave out (T-082a, D-164, D-026),
   * live: the document (nothing hidden and version 0 before any was
   * published), and the organization's templates with their public fields,
   * each saying whether it may be hidden (every public field but `rights`).
   * Staff fields are never listed. For the site's managers.
   */
  readSiteFieldDisplay(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<SiteFieldDisplayView>>;
  /**
   * Saves the fields the site hides as a draft (the `page_templates` part,
   * D-149), checked whole by core: only public fields of the
   * organization's own templates, never `rights`. Published with the rest
   * of the design. `expectedVersion` is the draft's own (0 for a new one).
   */
  saveSiteFieldDisplayDraft(
    context: unknown,
    siteId: unknown,
    document: unknown,
    options: DraftSaveOptions,
  ): Promise<ServiceResult<FieldDisplayDraftView>>;
  /**
   * Throws the site's design drafts away (logged); `discarded` lists the
   * parts, maybe none. With `expectedDraft` (the drafts' `tag`, S-413), only
   * if no draft changed since: else `version_conflict`. With `undo` only that
   * change (S-2800, site-design-undo.ts): the others stay drafts.
   */
  discardSiteDesignDraft(
    context: unknown,
    siteId: unknown,
    options?: { readonly expectedDraft?: unknown; readonly undo?: unknown },
  ): Promise<ServiceResult<{ readonly discarded: readonly string[] }>>;
}

/** A draft of the site's theme settings (T-084b). */
export interface ThemeDraftView {
  /** What the draft would show, as `readSiteTheme` gives the live settings (version: the draft's). */
  readonly settings: SiteThemeView;
  /** The live settings' version it started from (0: none yet). */
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A site's menus and their version (T-084c). */
export interface SiteMenusView {
  readonly menus: SiteMenus;
  /** The live menus' version (0: none yet), or the draft's own. */
  readonly version: number;
}

/** A draft of the site's menus (T-084c). */
export interface MenusDraftView {
  readonly menus: SiteMenus;
  /** Pass it as `expectedVersion` when saving the draft again. */
  readonly version: number;
  /** The live menus' version it started from (0: none yet). */
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A site's own pages and their version (T-084d1). */
export interface SitePagesView {
  readonly pages: SitePages;
  /** The live pages' version (0: none yet). */
  readonly version: number;
}

/** A draft of the site's pages (T-084d1). */
export interface PagesDraftView {
  readonly pages: SitePages;
  /** Pass it as `expectedVersion` when saving the draft again. */
  readonly version: number;
  /** The live pages' version it started from (0: none yet). */
  readonly basedOn: number;
  readonly changedAt: string;
}

/** The pages' draft in numbers (T-208c). */
export interface PagesDraftCounts {
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
  /** Pages still marked as drafts: publishing leaves them out. */
  readonly waiting: number;
  /** Everything else new, changed or taken off. */
  readonly changed: number;
  /** Which built-in pages the site shows, or its order, is changed too (S-2800). */
  readonly listed: boolean;
  /** Publishing would change nothing: only pages still marked as drafts are left. */
  readonly nothing: boolean;
}

/** The site's design drafts, the pages' in numbers (T-208c). */
export type SiteDesignView = Omit<SiteDesignDraft, "pages"> & {
  readonly pages: PagesDraftCounts | null;
};

/** What a save of some of a site's pages gives back (T-208a). */
export interface SavedSitePages {
  /** The version of each part saved, by ID: pass it when changing it again. */
  readonly versions: Readonly<Record<string, number>>;
  /** Pages of an exhibit put under its main page (T-207a): their addresses now, by ID. */
  readonly moved?: Readonly<Record<string, string>>;
  /**
   * The pages' draft, as `readSiteDesignDraft` has it; left out when only
   * exhibits' own things changed, whose drafts are their own (T-207b).
   */
  readonly draft?: {
    readonly version: number;
    readonly basedOn: number;
    readonly changedAt: string;
  };
}

/** A site's header and footer and their version (T-084f1). */
export interface SiteHeaderFooterView {
  readonly headerFooter: SiteHeaderFooter;
  /** The live version (0: none yet). */
  readonly version: number;
}

/** A draft of the site's header and footer (T-084f1). */
export interface HeaderFooterDraftView {
  readonly headerFooter: SiteHeaderFooter;
  readonly version: number;
  readonly basedOn: number;
  readonly changedAt: string;
}

/** A public field of a template, as the field toggles list it (T-082a). */
export interface FieldDisplayField {
  readonly key: string;
  readonly label: string;
  /** False for `rights`, which always shows. */
  readonly hideable: boolean;
}

/** One of the organization's templates, with its public fields only (T-082a). */
export interface FieldDisplayTemplate {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly FieldDisplayField[];
}

/** The fields a site hides, their version, and what may be hidden (T-082a). */
export interface SiteFieldDisplayView {
  readonly display: SiteFieldDisplay;
  /** The live version (0: none yet). */
  readonly version: number;
  /** The organization's templates, by key, with their public fields in template order. */
  readonly templates: readonly FieldDisplayTemplate[];
}

/** A draft of the fields a site hides (T-082a; the `page_templates` part). */
export interface FieldDisplayDraftView {
  readonly display: SiteFieldDisplay;
  /** Pass it as `expectedVersion` when saving the draft again. */
  readonly version: number;
  /** The live version it started from (0: none yet). */
  readonly basedOn: number;
  readonly changedAt: string;
}

/** The site's design drafts (T-084b): the parts with a draft. */
export interface SiteDesignDraft {
  readonly theme: ThemeDraftView | null;
  readonly menus: MenusDraftView | null;
  readonly pages: PagesDraftView | null;
  readonly headerFooter: HeaderFooterDraftView | null;
  /** The field toggles (T-082a): the `page_templates` part. */
  readonly fieldDisplay: FieldDisplayDraftView | null;
  /**
   * The drafts' version as one tag (S-413, D-423): every part's version,
   * `designDraftTag`. Publish and discard take it, so a draft another
   * editor changed since is never put live (or thrown away) unseen.
   */
  readonly tag: string;
}

/**
 * The design drafts' version as one tag (S-413, D-423): `d`, then
 * `-<part>.<version>` for each draft, by part name (`d` with none), e.g.
 * `d-menus.3-theme.7`. Publishing only some parts takes the tag of those.
 */
export function designDraftTag(
  drafts: readonly { readonly part: string; readonly version: number }[],
): string {
  return [
    "d",
    ...[...drafts]
      .sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0))
      .map((d) => `${d.part}.${String(d.version)}`),
  ].join("-");
}

/** Where a built page, header or footer uses a value outside the theme (T-131f, T-199d). */
async function outsideTheme(built: {
  readonly layout?: PageLayout;
  readonly blueprint?: BlueprintPage;
}): Promise<readonly (readonly (string | number)[])[]> {
  if (built.blueprint !== undefined) {
    const { customElementPaths } = await import("@oculus/core/blueprint");
    return customElementPaths(built.blueprint.elements).map((p) => ["blueprint", "elements", ...p]);
  }
  return built.layout === undefined
    ? []
    : (await siteChecks()).customValuePaths(built.layout).map((p) => ["layout", ...p]);
}

/** The drafts' tag a caller saw, when it gave one, matches: else `version_conflict`. */
function draftTagMatches(expected: unknown, drafts: Parameters<typeof designDraftTag>[0]): boolean {
  return expected === undefined || expected === designDraftTag(drafts);
}

const DRAFT_CHANGED = (): Refusal =>
  refusal(
    ["draft"],
    "version_conflict",
    "Someone changed this site's unpublished design since you loaded it. Look at it again first.",
  );

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): Refusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_THEME = (): Refusal =>
  refusal(["themeKey"], "unknown_theme", "No theme with this key is installed.");
const UNREADABLE = (): Refusal =>
  refusal(
    ["theme"],
    "unreadable_theme",
    "The stored theme or the site's adjustments can't be read now. Install the theme again or save the site's settings again.",
  );
const UNREADABLE_MENUS = (): Refusal =>
  refusal(
    ["menus"],
    "unreadable_menus",
    "The site's stored menus can't be read now. Save the menus again.",
  );
const UNREADABLE_PAGES = (): Refusal =>
  refusal(
    ["pages"],
    "unreadable_pages",
    "The site's stored pages can't be read now. Save the pages again.",
  );
const UNREADABLE_HEADER_FOOTER = (): Refusal =>
  refusal(
    ["headerFooter"],
    "unreadable_header_footer",
    "The site's stored header and footer can't be read now. Save them again.",
  );
const UNREADABLE_FIELD_DISPLAY = (): Refusal =>
  refusal(
    ["display"],
    "unreadable_field_display",
    "The fields this site hides can't be read now. Save them again.",
  );
const BAD_NUMBER = (name: string): Refusal =>
  refusal(
    ["options", name],
    "invalid_version",
    `Give the ${name === "expectedRevision" ? "revision" : "version"} you started from (a whole number; 0 for a new one) as ${name}.`,
  );

function counter(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** What saving a part of a site's design starts from. */
export interface DraftSaveOptions {
  /** The draft's version as read; 0 without one. */
  readonly expectedVersion: unknown;
  /**
   * With no draft yet, the live version the change was made from (S-1459a):
   * refused as a conflict when something was published since. Left out, it
   * starts from what is live now.
   */
  readonly startedFrom?: unknown;
}

/** A first draft made from a live version that isn't the live one any more (S-1459a). */
function startedElsewhere(options: unknown, expected: number, live: number): Refusal | undefined {
  const from = own(options, "startedFrom");
  if (from === undefined || expected !== 0) return undefined;
  if (counter(from) === undefined) return BAD_NUMBER("startedFrom");
  if (from === live) return undefined;
  return refusal(
    ["options", "startedFrom"],
    "version_conflict",
    "This was changed and published by someone else meanwhile. Read it again.",
  );
}

/** The contrast refusal: every failing pair, with its colours' roles and the ratio found. */
function lowContrast(problems: readonly ContrastFinding[], path: (string | number)[]): Refusal {
  return {
    ok: false,
    issues: problems.map((p) =>
      issue(
        [...path, p.foreground],
        "low_contrast",
        `"${p.foreground}" on "${p.background}" has a contrast of ${p.ratio.toFixed(2)}:1; it needs at least ${String(p.minimum)}:1 to be readable (WCAG 2.2 AA).`,
      ),
    ),
  };
}

/** `options.confirm` (T-083): the warnings the editor saw, as `{ code, key }`. */
function readConfirm(options: unknown): ServiceResult<ReadonlySet<string>> {
  const bad = refusal(
    ["options", "confirm"],
    "invalid_option",
    "confirm lists the warnings you saw, each as { code, key }.",
  );
  if (options !== undefined && (typeof options !== "object" || options === null)) return bad;
  const list = own(options, "confirm");
  if (list === undefined) return { ok: true, value: new Set() };
  if (!Array.isArray(list) || list.length > MAX_CONFIRMED) return bad;
  const out = new Set<string>();
  for (const item of list as readonly unknown[]) {
    if (!hasOnly(item, ["code", "key"])) return bad;
    const code = own(item, "code");
    const key = own(item, "key");
    if (typeof code !== "string" || typeof key !== "string") return bad;
    if (code.length > 100 || key.length > 300) return bad;
    out.add(`${code}\u0000${key}`);
  }
  return { ok: true, value: out };
}

/** `options.only`: the design parts to publish, or undefined for all. */
function readOnlyParts(options: unknown): ServiceResult<readonly DesignPart[] | undefined> {
  const list = options === undefined || options === null ? undefined : own(options, "only");
  if (list === undefined) return { ok: true, value: undefined };
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.length > DESIGN_PARTS.length ||
    !(list as readonly unknown[]).every(
      (p) => typeof p === "string" && (DESIGN_PARTS as readonly string[]).includes(p),
    )
  ) {
    return refusal(
      ["options", "only"],
      "invalid_option",
      `only lists the parts to publish: ${DESIGN_PARTS.join(", ")}.`,
    );
  }
  return { ok: true, value: Object.freeze([...new Set(list as DesignPart[])]) };
}

/** More warnings than are ever asked about at once (`MAX_FINDINGS_SAID`), with room. */
const MAX_CONFIRMED = 10_000;
/** How many warnings, or serious problems, are said one by one (T-208d). */
const MAX_FINDINGS_SAID = 500;

/**
 * The warnings to confirm: each by itself, or on a site of thousands of pages
 * the first ones and all the others as one, whose key holds how many they are
 * and a hash of exactly which, so what is confirmed is still what was seen.
 */
function inFew(
  findings: readonly AccessibilityFinding[],
): readonly Pick<AccessibilityFinding, "code" | "key" | "message">[] {
  if (findings.length <= MAX_FINDINGS_SAID) return findings;
  const rest = findings.slice(MAX_FINDINGS_SAID);
  const which = createHash("sha256")
    .update(rest.map((f) => `${f.code}\u0000${f.key}`).join("\n"))
    .digest("hex");
  return [
    ...findings.slice(0, MAX_FINDINGS_SAID),
    {
      code: "more_warnings",
      key: `${String(rest.length)}/${which}`,
      message: `And ${String(rest.length)} more warnings like these, on other pages. Put these right first and the next ones are listed here.`,
    },
  ];
}

/**
 * The accessibility check on the design as it is now live inside the
 * publishing transaction (T-083, D-162): the menus, header, footer and logo,
 * and the pages just published (`pages`), or every page after a change of
 * theme (T-208a). Serious findings refuse; minor ones refuse until
 * `confirmed` names exactly those.
 */
async function checkLiveAccessibility(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  menus: Validated<SiteMenus> | undefined,
  hf: Validated<SiteHeaderFooter> | undefined,
  pages: {
    readonly published: readonly string[];
    readonly every: boolean;
    /** The header and footer are what is published too. */
    readonly frame?: boolean;
  },
  confirmed: ReadonlySet<string>,
  /** The colours of the exhibit published, whose header and menus these are (T-207h). */
  look?: ExhibitLook,
): Promise<ServiceResult<null>> {
  if (menus?.ok === false) return UNREADABLE_MENUS();
  if (hf?.ok === false) return UNREADABLE_HEADER_FOOTER();
  const logo = await readSiteLogo(tx, organizationId, siteId);
  // Loaded on demand: only a publish needs it (S-188's budget).
  const { checkLiveDesign } = await pageChanges();
  const { drawnWith, liveTheme } = await exhibitLooks();
  const checked = await checkLiveDesign(
    tx,
    organizationId,
    siteId,
    {
      menus: menus?.value ?? EMPTY_MENUS,
      headerFooter: hf?.value ?? EMPTY_HEADER_FOOTER,
      ...(logo === undefined ? {} : { logoDescription: logo.description }),
      // What builder pages draw with (T-131e): the live theme, as the public pages read it.
      theme: drawnWith(await liveTheme(tx, organizationId, siteId), look),
      // With Advanced design on, builder findings are warnings (T-131f, D-247).
      advancedDesign:
        (
          await (
            await import("@oculus/db/on-demand")
          ).readAdvancedDesign(tx, organizationId, siteId)
        )?.enabled === true,
    },
    pages.published,
    pages.every,
  );
  if (!checked.ok) return UNREADABLE_PAGES();
  // A blank is said when what holds it is published, not each time the theme
  // or a menu is (S-3740).
  const found = checked.findings.filter(
    (f) =>
      f.code !== "blank_left" ||
      (f.path[0] === "headerFooter"
        ? pages.frame === true
        : pages.published.some((id) => f.key === `pages/${id}/blanks`)),
  );
  const serious = found.filter((f) => f.severity === "serious");
  if (serious.length > 0) {
    // The first ones are enough to put right: the next publish says what is left (T-208d).
    return {
      ok: false,
      issues: serious.slice(0, MAX_FINDINGS_SAID).map((f) => issue([...f.path], f.code, f.message)),
    };
  }
  const findings = inFew(found);
  const keys = new Set(findings.map((f) => `${f.code}\u0000${f.key}`));
  if (keys.size === confirmed.size && [...keys].every((k) => confirmed.has(k))) {
    return { ok: true, value: null };
  }
  return {
    ok: false,
    issues: findings.map((f) => issue(["confirm", f.code, f.key], "needs_confirmation", f.message)),
  };
}

/** Anyone who may choose a theme for some site: `site.settings` on any site, or a system manager. */
function managesSomeSite(access: Access): boolean {
  if (access.systemManager) return true;
  return access.grants.some(
    (g) => g.scope === null && grantPermissions(g).includes("site.settings"),
  );
}

export function themeOperations(run: Runner): ThemeOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: UserId } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** The site, if it is the organization's and the person may manage it. */
  async function managedSite(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId } | Refusal> {
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, org, siteId))) return UNKNOWN_SITE();
    // One the person can't manage answers like a missing one.
    if (!permits(access, "site.settings", { on: "site", siteId })) return UNKNOWN_SITE();
    return { ok: true, siteId };
  }

  /**
   * Who may work on the site's pages: those who manage it, and those given
   * an exhibit of it to edit (T-207f, D-1061), for whom `only` says which.
   */
  async function designer(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    | {
        readonly ok: true;
        readonly siteId: SiteId;
        readonly userId: UserId;
        readonly only: ReadonlySet<string> | undefined;
      }
    | Refusal
  > {
    const found = await readExhibitAccess(tx, who.organizationId, who.actor);
    if (!found.ok) return found;
    const { value: access, userId } = found;
    const site = await managedSite(tx, who.organizationId, access, siteId);
    if (site.ok) return { ...site, userId, only: undefined };
    const only = isSiteId(siteId) ? exhibitsOnSite(access, siteId) : new Set<string>();
    // Someone with a role elsewhere is told what they always were.
    return only.size === 0 || !isSiteId(siteId) ? site : { ok: true, siteId, userId, only };
  }

  /**
   * A site's `{ themeKey, adjustments }` (untrusted, or a stored draft)
   * checked as `saveSiteTheme` checks them, under the theme row's shared
   * lock when `lock`: the theme, the adjustments, the view (version 0) and
   * the contrast problems (empty when it passes).
   */
  async function checkSettings(
    tx: Queryable,
    settings: unknown,
    lock: boolean,
  ): Promise<
    | {
        ok: true;
        theme: Theme;
        adjustments: ThemeAdjustments;
        view: SiteThemeView;
        problems: readonly ContrastFinding[];
      }
    | { ok: false; refusal: Refusal }
  > {
    if (!hasOnly(settings, ["themeKey", "adjustments"])) {
      return {
        ok: false,
        refusal: refusal(
          ["settings"],
          "invalid_request",
          "A site's theme settings are { themeKey, adjustments }.",
        ),
      };
    }
    const themeKey = own(settings, "themeKey");
    if (typeof themeKey !== "string") return { ok: false, refusal: UNKNOWN_THEME() };
    const adjustments = validateThemeAdjustments(own(settings, "adjustments") ?? {});
    if (!adjustments.ok) {
      return {
        ok: false,
        refusal: {
          ok: false,
          issues: adjustments.issues.map((i) =>
            issue(["adjustments", ...i.path], i.code, i.message),
          ),
        },
      };
    }
    const row = await readTheme(tx, themeKey, lock ? { lock: "share" } : {});
    if (row === undefined) return { ok: false, refusal: UNKNOWN_THEME() };
    const theme = checked(row.theme);
    if (theme === undefined) return { ok: false, refusal: UNREADABLE() };
    const result = view(theme, adjustments.value, 0);
    if (result.ok) {
      return { ok: true, theme, adjustments: adjustments.value, view: result.value, problems: [] };
    }
    const effective = effectiveTheme(theme, adjustments.value);
    return {
      ok: true,
      theme,
      adjustments: adjustments.value,
      view: Object.freeze({
        themeKey: theme.key,
        adjustments: adjustments.value,
        version: 0,
        effective,
        warnings: Object.freeze([]),
      }),
      problems: result.problems,
    };
  }

  /**
   * Menus (untrusted, or a stored draft) checked by core, every record
   * linked to the organization's (one that isn't answers like a missing
   * one, never named as another's).
   */
  async function checkMenus(
    tx: Queryable,
    org: OrganizationId,
    menus: unknown,
  ): Promise<{ ok: true; menus: SiteMenus } | Refusal> {
    const result = validateSiteMenus(menus);
    if (!result.ok) {
      return {
        ok: false,
        issues: result.issues.map((i) => issue(["menus", ...i.path], i.code, i.message)),
      };
    }
    const missing = new Set(await recordsNotInOrganization(tx, org, menuRecordIds(result.value)));
    if (missing.size > 0) {
      const issues: Issue[] = [];
      for (const menu of everyMenu(result.value)) {
        // Sub-items too (T-131v): each where it is.
        for (const { path, item } of menuItemLinks(menu.items)) {
          if (item.link.type === "record" && missing.has(item.link.recordId)) {
            issues.push(
              issue(
                ["menus", ...menu.path, ...path, "link", "recordId"],
                "unknown_record",
                "There is no such record here.",
              ),
            );
          }
        }
      }
      return { ok: false, issues };
    }
    return { ok: true, menus: result.value };
  }

  /** Which of these pages the site has: live, or (`draft`) as its design's draft has them. */
  async function pagesThere(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    ids: readonly string[],
    draft: boolean,
  ): Promise<ReadonlySet<string>> {
    if (ids.length === 0) return new Set();
    const { knownParts } = await import("@oculus/db/on-demand");
    return (await knownParts(tx, org, siteId, ids, !draft)).pageIds;
  }

  /** The pages a header and footer link to. */
  async function headerFooterPageIds(value: SiteHeaderFooter): Promise<readonly string[]> {
    const { headerFooterLinks } = await siteChecks();
    return headerFooterLinks(value).flatMap((l) => (l.link.type === "page" ? [l.link.pageId] : []));
  }

  /** `unknown_page` for every menu link to a page not in `pageIds`. */
  function menuLinksToMissing(menus: SiteMenus, pageIds: ReadonlySet<string>): Issue[] {
    const issues: Issue[] = [];
    for (const menu of everyMenu(menus)) {
      for (const { path, item } of menuItemLinks(menu.items)) {
        if (item.link.type === "page" && !pageIds.has(item.link.pageId)) {
          issues.push(
            issue(
              ["menus", ...menu.path, ...path, "link", "pageId"],
              "unknown_page",
              "This site has no such page (or it is being taken off in the draft).",
            ),
          );
        }
      }
    }
    return issues;
  }

  /**
   * A header and footer (untrusted, or a stored draft) checked by core,
   * every record linked to the organization's.
   */
  async function checkHeaderFooter(
    tx: Queryable,
    org: OrganizationId,
    site: SiteId,
    document: unknown,
  ): Promise<{ ok: true; headerFooter: SiteHeaderFooter } | Refusal> {
    const { headerFooterLinks, headerPictures, headerWithMainMenu, validateSiteHeaderFooter } =
      await siteChecks();
    const read = validateSiteHeaderFooter(document);
    // The main menu never leaves the header (T-206a): one sent without it gets it back.
    const result = read.ok ? headerWithMainMenu(read.value) : read;
    if (!result.ok) {
      return {
        ok: false,
        issues: result.issues.map((i) => issue(["headerFooter", ...i.path], i.code, i.message)),
      };
    }
    const links = headerFooterLinks(result.value);
    const ids = links.flatMap((l) => (l.link.type === "record" ? [l.link.recordId] : []));
    const missing = new Set(await recordsNotInOrganization(tx, org, [...new Set(ids)]));
    const issues = links.flatMap((l) =>
      l.link.type === "record" && missing.has(l.link.recordId)
        ? [
            issue(
              ["headerFooter", ...l.path, "recordId"],
              "unknown_record",
              "There is no such record here.",
            ),
          ]
        : [],
    );
    // Its pictures (T-206b): the site's own images, and the organization's records'.
    const { mediaIds, recordIds } = headerPictures(result.value);
    if ((await mediaNotOnSite(tx, org, site, mediaIds)).length > 0) {
      issues.push(
        issue(
          ["headerFooter", "header"],
          "unknown_media",
          "This site has no such image. Add it under Pictures first.",
        ),
      );
    }
    if ((await recordsNotInOrganization(tx, org, recordIds)).length > 0) {
      issues.push(
        issue(["headerFooter", "header"], "unknown_record", "There is no such record here."),
      );
    }
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, headerFooter: result.value };
  }

  /**
   * A header and footer being saved, with how the site's pages are arranged
   * (T-205f): one that says nothing of it keeps what the draft or the live
   * site has, so saving the header never puts the pages back as they were;
   * `pageParts: null` does that on purpose. A list that leaves out one of a
   * page's own parts is refused.
   */
  async function withPageParts(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    document: unknown,
    live: { readonly document: unknown },
  ): Promise<{ ok: true; document: unknown } | Refusal> {
    if (typeof document !== "object" || document === null || Array.isArray(document)) {
      return { ok: true, document };
    }
    const asked = own(document, "pageParts");
    if (asked !== undefined) {
      const { leftOutParts } = await siteChecks();
      const issues = leftOutParts(asked, ["headerFooter", "pageParts"]);
      return issues.length > 0 ? { ok: false, issues } : { ok: true, document };
    }
    const drafts = await readDesignDrafts(tx, org, siteId);
    const draft = drafts.find((d) => d.part === "header_footer");
    const kept = own((draft ?? live).document, "pageParts");
    return {
      ok: true,
      document: kept === undefined ? document : { ...document, pageParts: kept },
    };
  }

  /**
   * `unknown_media` for every picture being added to an arranged page
   * (S-1120) that isn't one of the site's own images. One that was there
   * already and has since been removed from Media shows nowhere, so it never
   * keeps the header or another page from being saved.
   */
  async function newPicturesNotHere(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    value: SiteHeaderFooter,
    live: { readonly document: unknown },
  ): Promise<Issue[]> {
    const { partPictures } = await siteChecks();
    const pictures = partPictures(value);
    if (pictures.length === 0) return [];
    const ids = [...new Set(pictures.map((p) => p.mediaId))];
    const missing = new Set(await mediaNotOnSite(tx, org, siteId, ids));
    if (missing.size === 0) return [];
    const drafts = await readDesignDrafts(tx, org, siteId);
    // What was stored passed core's check when it was, so it reads as one.
    for (const { document } of [live, ...drafts.filter((d) => d.part === "header_footer")]) {
      for (const p of partPictures(document ?? {})) missing.delete(p.mediaId);
    }
    return pictures
      .filter((p) => missing.has(p.mediaId))
      .map((p) =>
        issue(
          ["headerFooter", ...p.path],
          "unknown_media",
          "This site has no such picture. Add it under Pictures first.",
        ),
      );
  }

  /** `unknown_page` for every header or footer link to a page not in `pageIds`. */
  async function headerFooterLinksToMissing(
    value: SiteHeaderFooter,
    pageIds: ReadonlySet<string>,
  ): Promise<Issue[]> {
    const { headerFooterLinks } = await siteChecks();
    return headerFooterLinks(value).flatMap((l) =>
      l.link.type === "page" && !pageIds.has(l.link.pageId)
        ? [
            issue(
              ["headerFooter", ...l.path, "pageId"],
              "unknown_page",
              "This site has no such page (or it is being taken off in the draft).",
            ),
          ]
        : [],
    );
  }

  /** The site's drafts but for what the pages' holds, and the pages' draft as it is stored. */
  async function draftsOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<
    | {
        readonly ok: true;
        readonly site: SiteId;
        readonly stored: StoredDesignDraft | undefined;
        readonly view: Omit<SiteDesignDraft, "pages">;
      }
    | Refusal
  > {
    const may = await accessOf(tx, who);
    if (!may.ok) return may;
    const site = await managedSite(tx, who.organizationId, may.access, siteId);
    if (!site.ok) return site;
    const drafts = await readDesignDrafts(tx, who.organizationId, site.siteId);
    const storedMenus = drafts.find((d) => d.part === "menus");
    let menus: MenusDraftView | null = null;
    if (storedMenus !== undefined) {
      // Read back as core checks it; records are checked again at publish.
      const checkedMenus = validateSiteMenus(storedMenus.document);
      if (!checkedMenus.ok) return UNREADABLE_MENUS();
      menus = Object.freeze({
        menus: checkedMenus.value,
        version: storedMenus.version,
        basedOn: storedMenus.basedOn,
        changedAt: storedMenus.changedAt,
      });
    }
    const storedPages = drafts.find((d) => d.part === "pages");
    const storedHf = drafts.find((d) => d.part === "header_footer");
    let headerFooter: HeaderFooterDraftView | null = null;
    if (storedHf !== undefined) {
      const checkedHf = (await siteChecks()).validateSiteHeaderFooter(storedHf.document);
      if (!checkedHf.ok) return UNREADABLE_HEADER_FOOTER();
      headerFooter = Object.freeze({
        headerFooter: checkedHf.value,
        version: storedHf.version,
        basedOn: storedHf.basedOn,
        changedAt: storedHf.changedAt,
      });
    }
    const storedFields = drafts.find((d) => d.part === "page_templates");
    let fieldDisplay: FieldDisplayDraftView | null = null;
    if (storedFields !== undefined) {
      // Read back as core checks it; the templates are checked again at publish.
      const checkedFields = validateSiteFieldDisplay(storedFields.document);
      if (!checkedFields.ok) return UNREADABLE_FIELD_DISPLAY();
      fieldDisplay = Object.freeze({
        display: checkedFields.value,
        version: storedFields.version,
        basedOn: storedFields.basedOn,
        changedAt: storedFields.changedAt,
      });
    }
    const stored = drafts.find((d) => d.part === "theme");
    if (stored === undefined) {
      return {
        ok: true,
        site: site.siteId,
        stored: storedPages,
        view: { theme: null, menus, headerFooter, fieldDisplay, tag: designDraftTag(drafts) },
      };
    }
    const checkedDraft = await checkSettings(tx, stored.document, false);
    if (!checkedDraft.ok) return UNREADABLE();
    const settings = Object.freeze({
      ...checkedDraft.view,
      version: stored.version,
      // A draft that now fails (a check made stricter since) shows its problems.
      warnings:
        checkedDraft.problems.length > 0 ? checkedDraft.problems : checkedDraft.view.warnings,
    });
    return {
      ok: true,
      site: site.siteId,
      stored: storedPages,
      view: {
        theme: Object.freeze({
          settings,
          basedOn: stored.basedOn,
          changedAt: stored.changedAt,
        }),
        menus,
        headerFooter,
        fieldDisplay,
        tag: designDraftTag(drafts),
      },
    };
  }

  /**
   * The site's live menus, header and footer (undefined where it has none),
   * and each link of theirs to a page that isn't there. A link to a page of
   * an exhibit may wait for it: visitors see none until it is published
   * (T-207b).
   */
  async function liveLinks(
    tx: Queryable,
    org: OrganizationId,
    site: SiteId,
  ): Promise<{
    readonly menus: Validated<SiteMenus> | undefined;
    readonly hf: Validated<SiteHeaderFooter> | undefined;
    readonly missing: readonly Issue[];
  }> {
    const liveMenus = await readStoredMenus(tx, org, site);
    const liveHf = await readStoredHeaderFooter(tx, org, site);
    const menus = liveMenus.version > 0 ? validateSiteMenus(liveMenus.menus) : undefined;
    const hf =
      liveHf.version > 0
        ? (await siteChecks()).validateSiteHeaderFooter(liveHf.document)
        : undefined;
    const linked = [
      ...(menus?.ok === true ? menuPageIds(menus.value) : []),
      ...(hf?.ok === true ? await headerFooterPageIds(hf.value) : []),
    ];
    if (linked.length === 0) return { menus, hf, missing: [] };
    const live = await pagesThere(tx, org, site, linked, false);
    const { exhibitsOfPages } = await import("@oculus/db/on-demand");
    const waiting = await exhibitsOfPages(tx, org, site, linked);
    const there = new Set([...live, ...waiting.keys()]);
    const missing = [
      ...(menus?.ok === true ? menuLinksToMissing(menus.value, there) : []),
      ...(hf?.ok === true ? await headerFooterLinksToMissing(hf.value, there) : []),
    ];
    return { menus, hf, missing };
  }

  /** One change of an exhibit, in its transaction. */
  interface ExhibitWork {
    /** They may edit the exhibit, not the site (T-207f). */
    readonly editor: boolean;
    readonly tx: Queryable;
    readonly org: OrganizationId;
    readonly site: SiteId;
    readonly by: UserId;
  }

  /**
   * Runs `work` on one exhibit of a site the person manages (T-207b), or,
   * with `editors`, that they were given to edit (T-207f):
   * `unknown_exhibit` when there is none, `version_conflict` when it is no
   * longer as `options.expectedDraft` (its tag) has it.
   */
  function withExhibit<T>(
    operation: string,
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    options: unknown,
    {
      changes,
      editors = false,
      trash = false,
    }: {
      readonly changes: boolean;
      readonly editors?: boolean;
      /** One in the Trash too: for anything else it is as one there isn't (S-2940). */
      readonly trash?: boolean;
    },
    work: (exhibit: SiteExhibitView, where: ExhibitWork) => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> {
    return run(operation, context, async (tx, who): Promise<ServiceResult<T>> => {
      const site = await designer(tx, who, siteId);
      if (!site.ok) return site;
      const org = who.organizationId;
      const { lockSitePages, readExhibit } = await siteExhibits();
      if (changes) await lockSitePages(tx, org, site.siteId);
      // One that isn't theirs is as one there isn't.
      const theirs = site.only === undefined || site.only.has(exhibitId as string);
      const exhibit =
        isRecordId(exhibitId) && theirs
          ? await readExhibit(tx, org, site.siteId, exhibitId)
          : undefined;
      const editor = site.only !== undefined;
      if (exhibit === undefined || (exhibit.away?.place === "trash" && (editor || !trash))) {
        return refusal(["exhibitId"], "unknown_exhibit", "This site has no such exhibit.");
      }
      if (editor && !editors) {
        return refusal(
          ["exhibitId"],
          "not_permitted",
          "You can edit this exhibit; a site manager publishes it. Send it for review.",
        );
      }
      const expected = own(options, "expectedDraft");
      if (expected !== undefined && expected !== exhibit.tag) return DRAFT_CHANGED();
      return work(exhibit, { editor, tx, org, site: site.siteId, by: site.userId });
    });
  }

  /**
   * Makes a copy of a page or an exhibit (T-207n), with the title asked for,
   * if any. Someone given one exhibit to edit copies its pages, never the
   * exhibit itself (S-1090).
   */
  function copied(
    operation: string,
    context: unknown,
    siteId: unknown,
    id: unknown,
    options: unknown,
    how: "copyPage" | "copyExhibit",
  ): Promise<ServiceResult<SiteCopyView>> {
    return run(operation, context, async (tx, who): Promise<ServiceResult<SiteCopyView>> => {
      const site = await designer(tx, who, siteId);
      if (!site.ok) return site;
      if (site.only !== undefined && how === "copyExhibit") {
        return refusal(
          ["exhibitId"],
          "not_permitted",
          "Only a site manager can copy a whole exhibit. You can copy its pages.",
        );
      }
      const title = options === undefined ? undefined : own(options, "title");
      if (
        (options !== undefined && !hasOnly(options, ["title"])) ||
        (title !== undefined && typeof title !== "string")
      ) {
        return refusal(["title"], "invalid_option", "A copy's title is text, or left out.");
      }
      const trashed = await inTrash(
        tx,
        who.organizationId,
        site.siteId,
        isRecordId(id) ? [id] : [],
      );
      if (trashed !== undefined) return trashed;
      const copies = await import("./site-copies.js");
      const what = [
        tx,
        who.organizationId,
        site.siteId,
        // One that isn't an ID names nothing here.
        isRecordId(id) ? id : "00000000-0000-4000-8000-000000000000",
        title,
        site.userId,
      ] as const;
      const done = await (how === "copyPage"
        ? copies.copyPage(...what, site.only)
        : copies.copyExhibit(...what));
      if (!done.ok) return done;
      const { id: made, title: named, address, exhibitId, pages } = done;
      return {
        ok: true,
        value: Object.freeze({
          id: made,
          title: named,
          address,
          ...(exhibitId === undefined ? {} : { exhibitId }),
          pages,
        }),
      };
    });
  }

  /** Why these can't be changed: one is in the Trash, or a page of an exhibit there (S-2940). */
  async function inTrash(
    tx: Queryable,
    org: OrganizationId,
    site: SiteId,
    ids: readonly string[],
  ): Promise<Refusal | undefined> {
    const { partInTrash } = await import("@oculus/db/on-demand");
    const found = await partInTrash(tx, org, site, ids);
    return found === undefined
      ? undefined
      : refusal(
          ["changes"],
          "in_trash",
          `"${found.exhibit}" is in the Trash. Put it back first, then change it.`,
        );
  }

  /** A site a change is being made to, in its transaction. */
  interface SiteWork {
    readonly tx: Queryable;
    readonly org: OrganizationId;
    readonly site: SiteId;
    readonly by: UserId;
  }

  /** The site's menus (untrusted) checked and put in its draft, from the draft's version `expected`. */
  async function draftMenus(
    { tx, org, site, by }: SiteWork,
    menus: unknown,
    expected: number,
    options?: DraftSaveOptions,
  ): Promise<ServiceResult<MenusDraftView>> {
    const result = await checkMenus(tx, org, menus);
    if (!result.ok) return result;
    // Pages the menus link to: the pages' draft if there is one, else the live pages.
    const pageIds = await pagesThere(tx, org, site, menuPageIds(result.menus), true);
    const missingPages = menuLinksToMissing(result.menus, pageIds);
    if (missingPages.length > 0) return { ok: false, issues: missingPages };
    const live = await readStoredMenus(tx, org, site);
    const elsewhere = startedElsewhere(options, expected, live.version);
    if (elsewhere !== undefined) return elsewhere;
    const written = await writeDesignDraft(
      tx,
      org,
      site,
      "menus",
      { document: result.menus, basedOn: live.version },
      expected,
      by,
    );
    if (!written.ok) {
      return {
        ok: false,
        issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
      };
    }
    return {
      ok: true,
      value: Object.freeze({
        menus: result.menus,
        version: written.value.version,
        basedOn: written.value.basedOn,
        changedAt: new Date().toISOString(),
      }),
    };
  }

  /** The same for its header and footer. */
  async function draftHeaderFooter(
    { tx, org, site, by }: SiteWork,
    document: unknown,
    expected: number,
    options?: DraftSaveOptions,
  ): Promise<ServiceResult<HeaderFooterDraftView>> {
    const live = await readStoredHeaderFooter(tx, org, site);
    const elsewhere = startedElsewhere(options, expected, live.version);
    if (elsewhere !== undefined) return elsewhere;
    const sent = await withPageParts(tx, org, site, document, live);
    if (!sent.ok) return sent;
    const result = await checkHeaderFooter(tx, org, site, sent.document);
    if (!result.ok) return result;
    const lost = await newPicturesNotHere(tx, org, site, result.headerFooter, live);
    if (lost.length > 0) return { ok: false, issues: lost };
    const linked = await headerFooterPageIds(result.headerFooter);
    const pageIds = await pagesThere(tx, org, site, linked, true);
    const missingPages = await headerFooterLinksToMissing(result.headerFooter, pageIds);
    if (missingPages.length > 0) return { ok: false, issues: missingPages };
    const written = await writeDesignDraft(
      tx,
      org,
      site,
      "header_footer",
      { document: result.headerFooter, basedOn: live.version },
      expected,
      by,
    );
    if (!written.ok) {
      return {
        ok: false,
        issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
      };
    }
    return {
      ok: true,
      value: Object.freeze({
        headerFooter: result.headerFooter,
        version: written.value.version,
        basedOn: written.value.basedOn,
        changedAt: new Date().toISOString(),
      }),
    };
  }

  /** Of what a version of a header names (T-209b), what the site no longer has. */
  async function missingOf({ tx, org, site }: SiteWork, named: Named): Promise<Missing> {
    const there = await pagesThere(tx, org, site, named.pages, true);
    return {
      pages: new Set(named.pages.filter((id) => !there.has(id))),
      records: new Set(await recordsNotInOrganization(tx, org, [...new Set(named.records)])),
      media: new Set(await mediaNotOnSite(tx, org, site, [...new Set(named.media)])),
    };
  }

  /** Whose header versions are asked for: the site's own, or one exhibit's. */
  async function versionsOf<T>(
    operation: string,
    context: unknown,
    siteId: unknown,
    options: unknown,
    work: (where: SiteWork, exhibit: SiteExhibitView | undefined) => Promise<ServiceResult<T>>,
    changes = false,
  ): Promise<ServiceResult<T>> {
    const exhibitId = own(options, "exhibitId");
    if (exhibitId !== undefined) {
      const seen = { expectedDraft: own(options, "expectedDraft") };
      return withExhibit(
        operation,
        context,
        siteId,
        exhibitId,
        seen,
        { changes },
        (exhibit, where) => work(where, exhibit),
      );
    }
    return run(operation, context, async (tx, who): Promise<ServiceResult<T>> => {
      const may = await accessOf(tx, who);
      if (!may.ok) return may;
      const site = await managedSite(tx, who.organizationId, may.access, siteId);
      if (!site.ok) return site;
      const where = { tx, org: who.organizationId, site: site.siteId, by: may.userId };
      return work(where, undefined);
    });
  }

  const UNKNOWN_VERSION = (): Refusal =>
    refusal(["version"], "unknown_version", "There is no such version of this header.");

  /** Logs what was done to an exhibit, and gives it as it is now. */
  async function logged(
    action: "published" | "unpublished" | "discarded",
    exhibitId: string,
    { tx, org, site, by }: Omit<ExhibitWork, "editor">,
    how?: PublishHow,
  ): Promise<ServiceResult<SiteExhibitView | null>> {
    const dated = await (await publishDates()).datedPublish({ tx, org, site }, exhibitId, how);
    if (!dated.ok) return dated;
    await insertExhibitPublication(tx, {
      organizationId: org,
      siteId: site,
      actorId: by,
      exhibitId,
      action,
    });
    // Whatever was waiting for a site manager is done (T-207f).
    if (action !== "unpublished") {
      const { endExhibitReview } = await import("@oculus/db/on-demand");
      await endExhibitReview(tx, org, site, exhibitId);
    }
    const now = await (await siteExhibits()).readExhibit(tx, org, site, exhibitId);
    return { ok: true, value: now ?? null };
  }

  /** Makes one exhibit live as drafted, every check made: by hand, on its date, or put back. */
  async function publishNow(
    exhibit: SiteExhibitView,
    { tx, org, site, by }: Omit<ExhibitWork, "editor">,
    options: { readonly confirm?: unknown } | undefined,
  ): Promise<ServiceResult<SiteExhibitView | null>> {
    const confirmed = readConfirm(options);
    if (!confirmed.ok) return confirmed;
    const { readAdvancedDesign } = await import("@oculus/db/on-demand");
    const advanced = await readAdvancedDesign(tx, org, site);
    const closed = await (await exhibitsAway()).closedAlready(tx, org, exhibit);
    if (closed !== undefined) return closed;
    const done = await (
      await pageChanges()
    ).publishExhibit(
      tx,
      org,
      site,
      exhibit.id,
      by,
      advanced?.enabled === true ? undefined : outsideTheme,
    );
    if (!done.ok) return done;
    if (done.nothing) {
      return refusal(
        ["exhibitId"],
        "nothing_to_publish",
        "This exhibit has no changes to publish.",
      );
    }
    // One of its pages taken off, but still in the site's menus, header or footer.
    const { missing } = await liveLinks(tx, org, site);
    if (missing.length > 0) {
      return refusal(
        ["exhibitId"],
        "still_used",
        "The site's menus, header or footer still link to a page this takes off. Take the link out and publish the site, then publish this.",
      );
    }
    // Its own header and menus with its pages, as the site's are with the site's (T-207c).
    const { header, menu = [], more } = exhibit.exhibit;
    const own =
      header === undefined
        ? {}
        : {
            menus: {
              ok: true as const,
              value: { main: menu, footer: [], ...(more === undefined ? {} : { more }) },
            },
            hf: { ok: true as const, value: { header, footer: { blocks: [] } } },
          };
    const checked = await checkLiveAccessibility(
      tx,
      org,
      site,
      own.menus,
      own.hf,
      { published: done.published, every: false },
      confirmed.value,
      exhibit.exhibit.look,
    );
    if (!checked.ok) return checked;
    // Published again, it is on the site and no longer a past one (S-2940).
    const { keepHeaderVersion, takeExhibitBack } = await import("@oculus/db/on-demand");
    await takeExhibitBack(tx, org, site, exhibit.id);
    await keepHeaderVersion(tx, org, site, exhibit.id, by);
    return logged("published", exhibit.id, { tx, org, site, by }, howOf(options));
  }

  /** The stored theme, checked again by core; undefined when core refuses it. */
  function checked(stored: unknown): Theme | undefined {
    const theme = validateTheme(stored);
    return theme.ok ? theme.value : undefined;
  }

  function view(
    theme: Theme,
    adjustments: ThemeAdjustments,
    version: number,
  ): { ok: true; value: SiteThemeView } | { ok: false; problems: readonly ContrastFinding[] } {
    const effective = effectiveTheme(theme, adjustments);
    const report = contrastReport(effective.colors, theme.header.style);
    if (report.problems.length > 0) return { ok: false, problems: report.problems };
    return {
      ok: true,
      value: Object.freeze({
        themeKey: theme.key,
        adjustments,
        version,
        effective,
        warnings: report.warnings,
      }),
    };
  }

  /** Work on one exhibit's date, or the site's own (`exhibitId` undefined), for a site manager. */
  function onDate<T>(
    operation: string,
    context: unknown,
    siteId: unknown,
    exhibitId: unknown,
    { changes, expectedDraft }: { readonly changes: boolean; readonly expectedDraft?: unknown },
    work: (where: SiteWork, owner: string, tag: string) => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> {
    if (exhibitId !== undefined) {
      return withExhibit(
        operation,
        context,
        siteId,
        exhibitId,
        { expectedDraft },
        { changes },
        (exhibit, where) => work(where, exhibit.id, exhibit.tag),
      );
    }
    return run(operation, context, async (tx, who): Promise<ServiceResult<T>> => {
      const may = await accessOf(tx, who);
      if (!may.ok) return may;
      const site = await managedSite(tx, who.organizationId, may.access, siteId);
      if (!site.ok) return site;
      const org = who.organizationId;
      if (changes) await (await pageChanges()).lockSitePages(tx, org, site.siteId);
      const drafts = await readDesignDrafts(tx, org, site.siteId, { lock: changes });
      if (!draftTagMatches(expectedDraft, drafts)) return DRAFT_CHANGED();
      return work(
        { tx, org, site: site.siteId, by: may.userId },
        site.siteId,
        designDraftTag(drafts),
      );
    });
  }

  const operations: ThemeOperations = {
    listThemes(context) {
      return run("listThemes", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!managesSomeSite(may.access)) return NOT_PERMITTED();
        const stored = await listThemes(tx);
        const themes: InstalledTheme[] = [];
        for (const row of stored) {
          // One core no longer accepts is left out rather than offered.
          const theme = checked(row.theme);
          if (theme !== undefined) {
            themes.push(
              Object.freeze({ theme, revision: row.revision, installedAt: row.installedAt }),
            );
          }
        }
        return { ok: true, value: Object.freeze(themes) };
      });
    },

    installTheme(context, input, options) {
      return run("installTheme", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!permits(may.access, "system.plugins", { on: "organization" })) return NOT_PERMITTED();
        const asked = counter(own(options, "expectedRevision"));
        if (asked === undefined) return BAD_NUMBER("expectedRevision");
        const theme = validateTheme(input);
        if (!theme.ok) return { ok: false, issues: theme.issues };
        // One installed that core no longer accepts is on no list, so nobody can
        // name its revision: installing it again puts it right.
        const broken =
          asked === 0 ? await readTheme(tx, theme.value.key, { lock: "update" }) : undefined;
        const expected =
          broken !== undefined && checked(broken.theme) === undefined ? broken.revision : asked;
        const report = contrastReport(theme.value.colors, theme.value.header.style);
        if (expected > 0) {
          // A new version: every site using it, with its adjustments, must still pass.
          const stored = await readTheme(tx, theme.value.key, { lock: "update" });
          if (stored === undefined) return UNKNOWN_THEME();
          if (stored.revision !== expected) {
            return refusal(
              ["options", "expectedRevision"],
              "version_conflict",
              "The theme was installed again by someone else meanwhile. Read it again.",
            );
          }
          const failing: string[] = [];
          for (const site of await sitesUsingTheme(tx, theme.value.key)) {
            // Adjustments core no longer accepts count as none, as the site's
            // read shows them (its next save replaces them).
            const adjustments = validateThemeAdjustments(site.adjustments);
            const colors = effectiveTheme(
              theme.value,
              adjustments.ok ? adjustments.value : {},
            ).colors;
            if (contrastReport(colors, theme.value.header.style).problems.length > 0)
              failing.push(site.siteId);
          }
          if (failing.length > 0) {
            return refusal(
              ["theme"],
              "sites_would_fail",
              `With this version, ${String(failing.length)} site${failing.length === 1 ? "" : "s"} using the theme would have colors too low in contrast with their own adjustments (${failing.slice(0, 20).join(", ")}${failing.length > 20 ? ", …" : ""}). Change those sites' adjustments first, or change the theme.`,
            );
          }
        }
        const written = await writeTheme(tx, theme.value, expected, may.userId);
        if (!written.ok) {
          // The same path as the check above, whichever found the conflict.
          return {
            ok: false,
            issues: written.issues.map((i) =>
              i.code === "version_conflict"
                ? issue(["options", "expectedRevision"], i.code, i.message)
                : i,
            ),
          };
        }
        return {
          ok: true,
          value: Object.freeze({
            theme: theme.value,
            revision: written.value.revision,
            warnings: report.warnings,
          }),
        };
      });
    },

    readSiteTheme(context, siteId) {
      return run(
        "readSiteTheme",
        context,
        async (tx, who): Promise<ServiceResult<SiteThemeView | SiteThemeUnreadable | null>> => {
          const may = await accessOf(tx, who);
          if (!may.ok) return may;
          const site = await managedSite(tx, who.organizationId, may.access, siteId);
          if (!site.ok) return site;
          const stored = await readSiteTheme(tx, who.organizationId, site.siteId);
          if (stored === undefined) return { ok: true, value: null };
          const row = await readTheme(tx, stored.themeKey);
          const theme = row === undefined ? undefined : checked(row.theme);
          if (theme === undefined) {
            const gone: SiteThemeUnreadable = {
              unreadableTheme: true,
              themeKey: stored.themeKey,
              version: stored.version,
            };
            return { ok: true, value: Object.freeze(gone) };
          }
          const read = validateThemeAdjustments(stored.adjustments);
          // Adjustments core no longer accepts are shown as none, with the
          // stored version, so the next save can replace them.
          const adjustments: { ok: true; value: ThemeAdjustments } = read.ok
            ? read
            : { ok: true, value: {} };
          const unreadable = read.ok ? {} : { unreadableAdjustments: true as const };
          const result = view(theme, adjustments.value, stored.version);
          // Stored settings that now fail (a check made stricter since) are shown
          // with their problems as warnings; the next save must fix them.
          if (!result.ok) {
            const effective = effectiveTheme(theme, adjustments.value);
            return {
              ok: true,
              value: Object.freeze({
                themeKey: theme.key,
                adjustments: adjustments.value,
                version: stored.version,
                effective,
                warnings: Object.freeze([...result.problems]),
                ...unreadable,
              }),
            };
          }
          return { ok: true, value: Object.freeze({ ...result.value, ...unreadable }) };
        },
      );
    },

    saveSiteTheme(context, siteId, settings, options) {
      return run("saveSiteTheme", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        if (!hasOnly(settings, ["themeKey", "adjustments"])) {
          return refusal(
            ["settings"],
            "invalid_request",
            "A site's theme settings are { themeKey, adjustments }.",
          );
        }
        const themeKey = own(settings, "themeKey");
        if (typeof themeKey !== "string") return UNKNOWN_THEME();
        const adjustments = validateThemeAdjustments(own(settings, "adjustments") ?? {});
        if (!adjustments.ok) {
          return {
            ok: false,
            issues: adjustments.issues.map((i) =>
              issue(["adjustments", ...i.path], i.code, i.message),
            ),
          };
        }
        // Shared with every other site's save of this theme; an install of a
        // new version waits for them, and they for it.
        const row = await readTheme(tx, themeKey, { lock: "share" });
        if (row === undefined) return UNKNOWN_THEME();
        const theme = checked(row.theme);
        if (theme === undefined) return UNREADABLE();
        const result = view(theme, adjustments.value, 0);
        if (!result.ok) return lowContrast(result.problems, ["adjustments", "colors"]);
        const written = await writeSiteTheme(
          tx,
          who.organizationId,
          site.siteId,
          { themeKey: theme.key, adjustments: adjustments.value },
          expected,
          may.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        return {
          ok: true,
          value: Object.freeze({ ...result.value, version: written.value.version }),
        };
      });
    },

    readSiteDesignDraft(context, siteId) {
      return run("readSiteDesignDraft", context, async (tx, who) => {
        const read = await draftsOf(tx, who, siteId);
        if (!read.ok) return read;
        const { site, stored, view: drafts } = read;
        let pages: PagesDraftView | null = null;
        if (stored !== undefined) {
          const checkedPages = (await pageChanges()).readWholePages(
            await readNextSitePages(tx, who.organizationId, site),
          );
          if (!checkedPages.ok) return UNREADABLE_PAGES();
          pages = Object.freeze({
            pages: checkedPages.value,
            version: stored.version,
            basedOn: stored.basedOn,
            changedAt: stored.changedAt,
          });
        }
        return { ok: true, value: Object.freeze({ ...drafts, pages }) };
      });
    },

    readSiteDesign(context, siteId) {
      return run("readSiteDesign", context, async (tx, who) => {
        const read = await draftsOf(tx, who, siteId);
        if (!read.ok) return read;
        const { site, stored, view: drafts } = read;
        let pages: PagesDraftCounts | null = null;
        if (stored !== undefined) {
          const { countPagesDraft } = await pageLists();
          pages = Object.freeze({
            version: stored.version,
            basedOn: stored.basedOn,
            changedAt: stored.changedAt,
            ...(await countPagesDraft(tx, who.organizationId, site, stored.document)),
          });
        }
        return { ok: true, value: Object.freeze({ ...drafts, pages }) };
      });
    },

    listSitePages(context, siteId, options) {
      return run("listSitePages", context, async (tx, who) => {
        const site = await designer(tx, who, siteId);
        if (!site.ok) return site;
        const { MAX_LISTED_PARTS, listSiteParts, readPartListing } = await pageLists();
        const asked = readPartListing(options ?? {});
        if (asked === undefined) {
          return refusal(
            ["options"],
            "invalid_option",
            `A list is asked for with { kind: page, global or exhibit; find; state: all, live, draft, unpublished or changed; exhibit; ids; addresses; sort: order, name, address or changed; offset; limit }, at most ${String(MAX_LISTED_PARTS)} at a time.`,
          );
        }
        const listed = await listSiteParts(tx, who.organizationId, site.siteId, {
          ...asked,
          ...(site.only === undefined ? {} : { within: [...site.only] }),
        });
        return { ok: true, value: Object.freeze(listed) };
      });
    },

    readSitePage(context, siteId, partId) {
      return run("readSitePage", context, async (tx, who): Promise<ServiceResult<SitePartView>> => {
        const site = await designer(tx, who, siteId);
        if (!site.ok) return site;
        const part = isRecordId(partId)
          ? await (
              await pageLists()
            ).readSitePart(
              tx,
              who.organizationId,
              site.siteId,
              partId,
              site.only === undefined ? undefined : [...site.only],
            )
          : undefined;
        if (part === undefined) {
          return refusal(["pageId"], "unknown_page", "This site has no such page.");
        }
        return { ok: true, value: Object.freeze(part) };
      });
    },

    summarizeSitePages(context, siteId, options) {
      return run("summarizeSitePages", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const { summarizeSitePages } = await pageLists();
        const summary = await summarizeSitePages(
          tx,
          who.organizationId,
          site.siteId,
          options?.features === true,
        );
        return { ok: true, value: Object.freeze(summary) };
      });
    },

    saveSiteThemeDraft(context, siteId, settings, options) {
      return run("saveSiteThemeDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        const result = await checkSettings(tx, settings, true);
        if (!result.ok) return result.refusal;
        if (result.problems.length > 0)
          return lowContrast(result.problems, ["adjustments", "colors"]);
        const live = await readSiteTheme(tx, who.organizationId, site.siteId);
        const elsewhere = startedElsewhere(options, expected, live?.version ?? 0);
        if (elsewhere !== undefined) return elsewhere;
        const written = await writeDesignDraft(
          tx,
          who.organizationId,
          site.siteId,
          "theme",
          {
            document: { themeKey: result.theme.key, adjustments: result.adjustments },
            basedOn: live?.version ?? 0,
          },
          expected,
          may.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        return {
          ok: true,
          value: Object.freeze({
            settings: Object.freeze({ ...result.view, version: written.value.version }),
            basedOn: written.value.basedOn,
            changedAt: new Date().toISOString(),
          }),
        };
      });
    },

    publishSiteDesign(context, siteId, options) {
      return run("publishSiteDesign", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const confirmed = readConfirm(options);
        if (!confirmed.ok) return confirmed;
        const only = readOnlyParts(options);
        if (!only.ok) return only;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const { lockSitePages, publishPages } = await pageChanges();
        await lockSitePages(tx, who.organizationId, site.siteId);
        const drafts = (
          await readDesignDrafts(tx, who.organizationId, site.siteId, { lock: true })
        ).filter((d) => only.value === undefined || only.value.includes(d.part));
        // The drafts the editor saw (S-413, D-423): changed since, nothing goes live.
        if (!draftTagMatches(own(options, "expectedDraft"), drafts)) return DRAFT_CHANGED();
        if (drafts.length === 0) {
          return refusal(["siteId"], "nothing_to_publish", "This site has no changes to publish.");
        }
        /** Parts with nothing to publish: pages that are all drafts. */
        const waiting = new Set<DesignPart>();
        /** The pages as they stay in the draft, when some of them are still drafts. */
        let left: { readonly document: object; readonly basedOn: number } | undefined;
        let published: readonly string[] = [];
        for (const draft of drafts) {
          if (draft.part === "menus") {
            const result = await checkMenus(tx, who.organizationId, draft.document);
            if (!result.ok) return result;
            const live = await readStoredMenus(tx, who.organizationId, site.siteId, {
              lock: true,
            });
            if (live.version !== draft.basedOn) {
              return refusal(
                ["menus"],
                "published_changed",
                "The site's live menus were changed since this draft was started. Discard the draft and start again from what is live.",
              );
            }
            const written = await writeSiteMenus(
              tx,
              who.organizationId,
              site.siteId,
              result.menus,
              live.version,
              may.userId,
            );
            if (!written.ok) {
              return {
                ok: false,
                issues: written.issues.map((i) => issue(["menus", ...i.path], i.code, i.message)),
              };
            }
            continue;
          }
          if (draft.part === "pages") {
            // A value outside the theme goes live only while Advanced design is on (T-131f, D-247).
            const { readAdvancedDesign } = await import("@oculus/db/on-demand");
            const advanced = await readAdvancedDesign(tx, who.organizationId, site.siteId);
            const done = await publishPages(
              tx,
              who.organizationId,
              site.siteId,
              draft,
              may.userId,
              advanced?.enabled === true ? undefined : outsideTheme,
            );
            if (!done.ok) return done;
            if (done.nothing) waiting.add("pages");
            published = done.published;
            left = done.left;
            continue;
          }
          if (draft.part === "header_footer") {
            const result = await checkHeaderFooter(
              tx,
              who.organizationId,
              site.siteId,
              draft.document,
            );
            if (!result.ok) return result;
            // A built header or footer is held to Advanced design as pages are (T-131t review).
            const { readAdvancedDesign } = await import("@oculus/db/on-demand");
            const advanced = await readAdvancedDesign(tx, who.organizationId, site.siteId);
            if (advanced?.enabled !== true) {
              const outside: Issue[] = [];
              for (const part of ["header", "footer"] as const) {
                for (const path of await outsideTheme(result.headerFooter[part])) {
                  outside.push(
                    issue(
                      ["headerFooter", part, ...path],
                      "advanced_design_off",
                      `The site's ${part} uses a value outside the theme, and this site doesn't have Advanced design on. Replace it with one of the theme's values.`,
                    ),
                  );
                }
              }
              if (outside.length > 0) return { ok: false, issues: outside };
            }
            const live = await readStoredHeaderFooter(tx, who.organizationId, site.siteId, {
              lock: true,
            });
            if (live.version !== draft.basedOn) {
              return refusal(
                ["headerFooter"],
                "published_changed",
                "The site's live header and footer were changed since this draft was started. Discard the draft and start again from what is live.",
              );
            }
            const written = await writeSiteHeaderFooter(
              tx,
              who.organizationId,
              site.siteId,
              result.headerFooter,
              live.version,
              may.userId,
            );
            if (!written.ok) {
              return {
                ok: false,
                issues: written.issues.map((i) =>
                  issue(["headerFooter", ...i.path], i.code, i.message),
                ),
              };
            }
            // The mark the public host trusts it by (S-551, D-761).
            const { markSiteDocument } = await import("@oculus/db/on-demand");
            await markSiteDocument(
              tx,
              who.organizationId,
              site.siteId,
              "header_footer",
              result.headerFooter,
            );
            continue;
          }
          if (draft.part === "page_templates") {
            const checkedFields = validateSiteFieldDisplay(draft.document);
            if (!checkedFields.ok) return UNREADABLE_FIELD_DISPLAY();
            // The templates as they are now: names that no longer apply are dropped, never kept.
            const templates = (await listTemplates(tx, who.organizationId)).map((t) => t.template);
            const display = applicableFieldDisplay(checkedFields.value, templates);
            const live = await readStoredFieldDisplay(tx, who.organizationId, site.siteId, {
              lock: true,
            });
            if (live.version !== draft.basedOn) {
              return refusal(
                ["display"],
                "published_changed",
                "The fields this site hides were changed since this draft was started. Discard the draft and start again from what is live.",
              );
            }
            const written = await writeSiteFieldDisplay(
              tx,
              who.organizationId,
              site.siteId,
              display,
              live.version,
              may.userId,
            );
            if (!written.ok) {
              return {
                ok: false,
                issues: written.issues.map((i) => issue(["display", ...i.path], i.code, i.message)),
              };
            }
            continue;
          }
          // Every other part is handled above; what is left is the theme (D-149's parts).
          // The theme row's shared lock first, as every site save takes it (D-135).
          const result = await checkSettings(tx, draft.document, true);
          if (!result.ok) return result.refusal;
          if (result.problems.length > 0) {
            return lowContrast(result.problems, ["adjustments", "colors"]);
          }
          const live = await readSiteTheme(tx, who.organizationId, site.siteId, { lock: true });
          const liveVersion = live?.version ?? 0;
          if (liveVersion !== draft.basedOn) {
            return refusal(
              ["theme"],
              "published_changed",
              "The site's live theme settings were changed since this draft was started. Discard the draft and start again from what is live.",
            );
          }
          const written = await writeSiteTheme(
            tx,
            who.organizationId,
            site.siteId,
            { themeKey: result.theme.key, adjustments: result.adjustments },
            liveVersion,
            may.userId,
          );
          if (!written.ok) {
            return {
              ok: false,
              issues: written.issues.map((i) => issue(["theme", ...i.path], i.code, i.message)),
            };
          }
        }
        if (drafts.every((d) => waiting.has(d.part))) {
          return refusal(
            ["siteId"],
            "nothing_to_publish",
            "Everything waiting is a page still marked as a draft. Mark it as ready, then publish.",
          );
        }
        // Every menu, header and footer link to a page must still find it once all is live.
        const linked = await liveLinks(tx, who.organizationId, site.siteId);
        if (linked.missing.length > 0) return { ok: false, issues: linked.missing };
        const { menus, hf } = linked;
        const checked = await checkLiveAccessibility(
          tx,
          who.organizationId,
          site.siteId,
          menus,
          hf,
          // A new theme's colours are every page's.
          {
            published,
            every: drafts.some((d) => d.part === "theme"),
            frame: drafts.some((d) => d.part === "header_footer"),
          },
          confirmed.value,
        );
        if (!checked.ok) return checked;
        const parts = await deleteDesignDrafts(
          tx,
          who.organizationId,
          site.siteId,
          drafts.map((d) => d.part).filter((part) => !waiting.has(part)),
        );
        if (left !== undefined) {
          const kept = await writeDesignDraft(
            tx,
            who.organizationId,
            site.siteId,
            "pages",
            left,
            0,
            may.userId,
          );
          if (!kept.ok) return DRAFT_CHANGED();
        }
        await insertDesignPublication(tx, {
          organizationId: who.organizationId,
          siteId: site.siteId,
          actorId: may.userId,
          action: "published",
          parts,
        });
        // What visitors now see of the header and its menus is kept for good (T-209b).
        if (parts.some((part) => part === "menus" || part === "header_footer")) {
          const { keepHeaderVersion } = await import("@oculus/db/on-demand");
          await keepHeaderVersion(tx, who.organizationId, site.siteId, site.siteId, may.userId);
        }
        const dated = await (
          await publishDates()
        ).datedPublish(
          { tx, org: who.organizationId, site: site.siteId },
          site.siteId,
          howOf(options),
        );
        if (!dated.ok) return dated;
        return { ok: true, value: Object.freeze({ published: parts }) };
      });
    },

    readSiteMenus(context, siteId) {
      return run(
        "readSiteMenus",
        context,
        async (tx, who): Promise<ServiceResult<SiteMenusView>> => {
          const may = await accessOf(tx, who);
          if (!may.ok) return may;
          const site = await managedSite(tx, who.organizationId, may.access, siteId);
          if (!site.ok) return site;
          const stored = await readStoredMenus(tx, who.organizationId, site.siteId);
          if (stored.version === 0) {
            return { ok: true, value: Object.freeze({ menus: EMPTY_MENUS, version: 0 }) };
          }
          const menus = validateSiteMenus(stored.menus);
          if (!menus.ok) return UNREADABLE_MENUS();
          return {
            ok: true,
            value: Object.freeze({ menus: menus.value, version: stored.version }),
          };
        },
      );
    },

    saveSiteMenusDraft(context, siteId, menus, options) {
      return run("saveSiteMenusDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        return draftMenus(
          { tx, org: who.organizationId, site: site.siteId, by: may.userId },
          menus,
          expected,
          options,
        );
      });
    },

    readSitePages(context, siteId) {
      return run(
        "readSitePages",
        context,
        async (tx, who): Promise<ServiceResult<SitePagesView>> => {
          const may = await accessOf(tx, who);
          if (!may.ok) return may;
          const site = await managedSite(tx, who.organizationId, may.access, siteId);
          if (!site.ok) return site;
          const stored = await readStoredPages(tx, who.organizationId, site.siteId);
          if (stored.pages === undefined) {
            return { ok: true, value: Object.freeze({ pages: EMPTY_PAGES, version: 0 }) };
          }
          const pages = (await pageChanges()).readWholePages(stored.pages);
          if (!pages.ok) return UNREADABLE_PAGES();
          return {
            ok: true,
            value: Object.freeze({ pages: pages.value, version: stored.version }),
          };
        },
      );
    },

    saveSitePagesDraft(context, siteId, pages, options) {
      return run("saveSitePagesDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        const { checkWholePages, lockSitePages, saveWholePages } = await pageChanges();
        await lockSitePages(tx, who.organizationId, site.siteId);
        const result = await checkWholePages(tx, who.organizationId, site.siteId, pages);
        if (!result.ok) return result;
        const live = await readStoredPages(tx, who.organizationId, site.siteId);
        const written = await writeDesignDraft(
          tx,
          who.organizationId,
          site.siteId,
          "pages",
          { document: pagesDraftDocument(result.pages), basedOn: live.version },
          expected,
          may.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        await saveWholePages(tx, who.organizationId, site.siteId, result.pages, may.userId);
        return {
          ok: true,
          value: Object.freeze({
            pages: result.pages,
            version: written.value.version,
            basedOn: written.value.basedOn,
            changedAt: new Date().toISOString(),
          }),
        };
      });
    },

    saveSitePageChanges(context, siteId, changes) {
      return run("saveSitePageChanges", context, async (tx, who) => {
        const site = await designer(tx, who, siteId);
        if (!site.ok) return site;
        const { MAX_CHANGES, readPageChanges, savePageChanges } = await pageChanges();
        const asked = readPageChanges(changes);
        if (asked === undefined) {
          return refusal(
            ["changes"],
            "invalid_request",
            `Changes are { pages, globals, exhibits, remove, hide, show, versions }, at most ${String(MAX_CHANGES)} of each, with the version each was read at (0 for a new one).`,
          );
        }
        if (site.only === undefined) {
          const ids = [...asked.versions.keys()].filter((id) => isRecordId(id));
          const trashed = await inTrash(tx, who.organizationId, site.siteId, ids);
          if (trashed !== undefined) return trashed;
        }
        const saved = await savePageChanges(
          tx,
          who.organizationId,
          site.siteId,
          asked,
          site.userId,
          site.only,
        );
        if (!saved.ok) return saved;
        return {
          ok: true,
          value: Object.freeze({
            versions: saved.versions,
            ...(saved.moved === undefined ? {} : { moved: saved.moved }),
            ...(saved.draft === undefined ? {} : { draft: Object.freeze(saved.draft) }),
          }),
        };
      });
    },

    copySitePage(context, siteId, pageId, options) {
      return copied("copySitePage", context, siteId, pageId, options, "copyPage");
    },

    copySiteExhibit(context, siteId, exhibitId, options) {
      return copied("copySiteExhibit", context, siteId, exhibitId, options, "copyExhibit");
    },

    readSiteExhibit(context, siteId, exhibitId) {
      return withExhibit(
        "readSiteExhibit",
        context,
        siteId,
        exhibitId,
        {},
        { changes: false, editors: true, trash: true },
        async (exhibit, { editor, tx, org, site }) => {
          const { liveTheme, lookProblems } = await exhibitLooks();
          const theme = await liveTheme(tx, org, site);
          return {
            ok: true,
            value: Object.freeze({
              ...(editor ? forEditor(exhibit) : exhibit),
              siteLook: Object.freeze({
                colors: theme.colors,
                fonts: theme.fonts,
                headerStyle: theme.headerStyle,
              }),
              ...(lookProblems(theme, exhibit.exhibit.look).length === 0
                ? {}
                : { lookUnreadable: true as const }),
            }),
          };
        },
      );
    },

    sendSiteExhibitForReview(context, siteId, exhibitId, options) {
      return withExhibit(
        "sendSiteExhibitForReview",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true, editors: true },
        async (exhibit, { editor, tx, org, site, by }): Promise<ServiceResult<SiteExhibitView>> => {
          const { sendForReview } = await exhibitReviews();
          const sent = await sendForReview(tx, org, site, exhibit, own(options, "note"), by);
          if (!sent.ok) return sent;
          return { ok: true, value: editor ? forEditor(sent.value) : sent.value };
        },
      );
    },

    returnSiteExhibit(context, siteId, exhibitId, options) {
      return withExhibit(
        "returnSiteExhibit",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true },
        async (exhibit, { tx, org, site, by }): Promise<ServiceResult<SiteExhibitView>> => {
          const { sendBack } = await exhibitReviews();
          return sendBack(tx, org, site, exhibit, own(options, "note"), by);
        },
      );
    },

    startSiteExhibit(context, siteId, title, layout) {
      return run("startSiteExhibit", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const { startExhibit } = await siteExhibits();
        return startExhibit(tx, who.organizationId, site.siteId, title, may.userId, layout);
      });
    },

    publishSiteExhibit(context, siteId, exhibitId, options) {
      return withExhibit(
        "publishSiteExhibit",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true },
        (exhibit, where) => publishNow(exhibit, where, options),
      );
    },

    putSiteExhibitAway(context, siteId, exhibitId, place, options) {
      return withExhibit(
        "putSiteExhibitAway",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true, trash: true },
        async (exhibit, where): Promise<ServiceResult<SiteExhibitView | null>> => {
          const done = await (await exhibitsAway()).putAway(where, exhibit, place);
          if (!done.ok) return done;
          if (exhibit.live) return logged("unpublished", exhibit.id, where);
          const { tx, org, site } = where;
          const now = await (await siteExhibits()).readExhibit(tx, org, site, exhibit.id);
          return { ok: true, value: now ?? null };
        },
      );
    },

    putSiteExhibitBack(context, siteId, exhibitId, options) {
      return withExhibit(
        "putSiteExhibitBack",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true, trash: true },
        async (exhibit, where): Promise<ServiceResult<SiteExhibitView | null>> => {
          const { tx, org, site } = where;
          const { reopen, takeOutOfTrash } = await exhibitsAway();
          const past = exhibit.away?.place !== "trash";
          const done = await (past ? reopen(where, exhibit) : takeOutOfTrash(where, exhibit));
          if (!done.ok) return done;
          const now = await (await siteExhibits()).readExhibit(tx, org, site, exhibit.id);
          if (now === undefined) throw new Error("An exhibit put back is gone.");
          return past ? publishNow(now, where, options) : { ok: true, value: now };
        },
      );
    },

    eraseSiteExhibit(context, siteId, exhibitId, options) {
      return withExhibit(
        "eraseSiteExhibit",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true, trash: true },
        async (exhibit, where): Promise<ServiceResult<null>> => {
          const done = await (await exhibitsAway()).erase(where, exhibit);
          if (!done.ok) return done;
          const gone = await logged("discarded", exhibit.id, where);
          return gone.ok ? { ok: true, value: null } : gone;
        },
      );
    },

    eraseSiteExhibits(context, siteId, exhibitIds) {
      return run("eraseSiteExhibits", context, async (tx, who) => {
        const found = await designer(tx, who, siteId);
        if (!found.ok) return found;
        if (found.only !== undefined) {
          return refusal(
            ["exhibitIds"],
            "not_permitted",
            "Only a site manager can erase exhibits.",
          );
        }
        if (
          !Array.isArray(exhibitIds) ||
          exhibitIds.length === 0 ||
          exhibitIds.length > MAX_ERASED_AT_ONCE ||
          !exhibitIds.every(isRecordId)
        ) {
          return refusal(
            ["exhibitIds"],
            "invalid_option",
            `Name from 1 to ${String(MAX_ERASED_AT_ONCE)} exhibits to erase.`,
          );
        }
        const where = { tx, org: who.organizationId, site: found.siteId, by: found.userId };
        const { lockSitePages, readExhibit } = await siteExhibits();
        await lockSitePages(tx, where.org, where.site);
        const exhibits: SiteExhibitView[] = [];
        // One erased meanwhile is gone, as was asked: it is in neither list.
        for (const id of new Set<string>(exhibitIds)) {
          const exhibit = await readExhibit(tx, where.org, where.site, id);
          if (exhibit !== undefined) exhibits.push(exhibit);
        }
        const done = await (await exhibitsAway()).eraseTogether(where, exhibits);
        if (!done.ok) return done;
        for (const id of done.erased) {
          const gone = await logged("discarded", id, where);
          if (!gone.ok) return gone;
        }
        return { ok: true, value: Object.freeze({ erased: done.erased, kept: done.kept }) };
      });
    },

    unpublishSiteExhibit(context, siteId, exhibitId, options) {
      return withExhibit(
        "unpublishSiteExhibit",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true },
        async (exhibit, where): Promise<ServiceResult<SiteExhibitView | null>> => {
          const { tx, org, site, by } = where;
          const done = await (await siteExhibits()).takeDownExhibit(tx, org, site, exhibit, by);
          return done.ok ? logged("unpublished", exhibit.id, where) : done;
        },
      );
    },

    readSitePublishDate(context, siteId, exhibitId) {
      return onDate(
        "readSitePublishDate",
        context,
        siteId,
        exhibitId,
        { changes: false },
        async (where, owner, tag) => (await publishDates()).readDate(where, owner, tag),
      );
    },

    async setSitePublishDate(context, siteId, exhibitId, options) {
      const { BAD_TIME, readLocalTime, setDate, wasTried } = await publishDates();
      const at = readLocalTime(own(options, "at"));
      const expectedDraft = own(options, "expectedDraft");
      if (at === undefined) return BAD_TIME();
      if (typeof expectedDraft !== "string") return DRAFT_CHANGED();
      const confirm = own(options, "confirm");
      const how = { expectedDraft, confirm, [HOW]: { trial: true } as const };
      const tried =
        exhibitId === undefined
          ? await operations.publishSiteDesign(context, siteId, how)
          : await operations.publishSiteExhibit(context, siteId, exhibitId, how);
      if (tried.ok) throw new Error("A trial of a publish was kept.");
      if (!wasTried(tried)) return tried;
      return onDate(
        "setSitePublishDate",
        context,
        siteId,
        exhibitId,
        { changes: true, expectedDraft },
        (where, owner, tag) => setDate(where, owner, { at, tag, confirm }),
      );
    },

    dropSitePublishDate(context, siteId, exhibitId) {
      return onDate(
        "dropSitePublishDate",
        context,
        siteId,
        exhibitId,
        { changes: true },
        async (where, owner, tag) => (await publishDates()).dropDate(where, owner, tag),
      );
    },

    publishOnDate({ id, organizationId, siteId, owner, tag, confirmed, by }) {
      const context = { organizationId, actor: `user:${by}` };
      const how = { expectedDraft: tag, confirm: confirmed, [HOW]: { dateId: id } };
      return owner === siteId
        ? operations.publishSiteDesign(context, siteId, how)
        : operations.publishSiteExhibit(context, siteId, owner, how);
    },

    readSiteExhibitPreview(context, siteId, exhibitId) {
      return withExhibit(
        "readSiteExhibitPreview",
        context,
        siteId,
        exhibitId,
        {},
        { changes: false },
        async ({ id }, where) => (await exhibitPreviews()).readPreview(where, id),
      );
    },

    makeSiteExhibitPreview(context, siteId, exhibitId, days) {
      return withExhibit(
        "makeSiteExhibitPreview",
        context,
        siteId,
        exhibitId,
        {},
        { changes: true },
        async (exhibit, where) => (await exhibitPreviews()).makePreview(where, exhibit, days),
      );
    },

    endSiteExhibitPreview(context, siteId, exhibitId) {
      return withExhibit(
        "endSiteExhibitPreview",
        context,
        siteId,
        exhibitId,
        {},
        { changes: true },
        async ({ id }, where) => (await exhibitPreviews()).endPreview(where, id),
      );
    },

    discardSiteExhibitDraft(context, siteId, exhibitId, options) {
      return withExhibit(
        "discardSiteExhibitDraft",
        context,
        siteId,
        exhibitId,
        options,
        { changes: true },
        async (exhibit, where): Promise<ServiceResult<SiteExhibitView | null>> => {
          const { tx, org, site } = where;
          // One that isn't on the site has nothing to go back to: it waits in the Trash (S-2940).
          if (!exhibit.live) {
            const put = await (await exhibitsAway()).putAway(where, exhibit, "trash");
            return put.ok ? { ok: true, value: null } : put;
          }
          const done = await (await siteExhibits()).discardExhibit(tx, org, site, exhibit.id);
          return done.ok ? logged("discarded", exhibit.id, where) : done;
        },
      );
    },

    readSiteHeaderFooter(context, siteId) {
      return run(
        "readSiteHeaderFooter",
        context,
        async (tx, who): Promise<ServiceResult<SiteHeaderFooterView>> => {
          const may = await accessOf(tx, who);
          if (!may.ok) return may;
          const site = await managedSite(tx, who.organizationId, may.access, siteId);
          if (!site.ok) return site;
          const stored = await readStoredHeaderFooter(tx, who.organizationId, site.siteId);
          if (stored.version === 0) {
            return {
              ok: true,
              value: Object.freeze({ headerFooter: EMPTY_HEADER_FOOTER, version: 0 }),
            };
          }
          const checked = (await siteChecks()).validateSiteHeaderFooter(stored.document);
          if (!checked.ok) return UNREADABLE_HEADER_FOOTER();
          return {
            ok: true,
            value: Object.freeze({ headerFooter: checked.value, version: stored.version }),
          };
        },
      );
    },

    saveSiteHeaderFooterDraft(context, siteId, document, options) {
      return run("saveSiteHeaderFooterDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        return draftHeaderFooter(
          { tx, org: who.organizationId, site: site.siteId, by: may.userId },
          document,
          expected,
          options,
        );
      });
    },

    listSiteHeaderVersions(context, siteId, options) {
      return versionsOf(
        "listSiteHeaderVersions",
        context,
        siteId,
        options,
        async ({ tx, org, site }, exhibit) => {
          const before = own(options, "before");
          const from = before === undefined ? undefined : counter(before);
          if (before !== undefined && (from === undefined || from < 1)) return BAD_NUMBER("before");
          const { listHeaderVersions } = await import("@oculus/db/on-demand");
          const found = await listHeaderVersions(tx, org, site, exhibit?.id ?? site, from);
          // The newest is what visitors see, unless the exhibit was taken down.
          const live = exhibit === undefined || exhibit.live;
          return {
            ok: true,
            value: Object.freeze({
              versions: Object.freeze(
                found.versions.map((v, n) =>
                  Object.freeze({ ...v, live: live && from === undefined && n === 0 }),
                ),
              ),
              total: found.total,
            }),
          };
        },
      );
    },

    restoreSiteHeaderVersion(context, siteId, version, options) {
      return versionsOf(
        "restoreSiteHeaderVersion",
        context,
        siteId,
        options,
        async (where, exhibit): Promise<ServiceResult<HeaderVersionRestored>> => {
          const { tx, org, site, by } = where;
          const n = counter(version);
          if (n === undefined || n < 1) return UNKNOWN_VERSION();
          const { readHeaderVersion } = await import("@oculus/db/on-demand");
          const stored = await readHeaderVersion(tx, org, site, exhibit?.id ?? site, n);
          if (stored === undefined) return UNKNOWN_VERSION();
          const versions = await import("./site-header-versions.js");
          const unreadable = (): Refusal =>
            refusal(
              ["version"],
              "unreadable_version",
              "This version doesn't pass today's checks, so it can't be brought back.",
            );

          if (exhibit !== undefined) {
            const read = versions.exhibitVersion(stored);
            if (!read.ok) return unreadable();
            const missing = await missingOf(where, versions.namedInExhibit(read.value));
            const { parts, left } = versions.exhibitVersionWithout(read.value, missing);
            const rest = versions.omit(exhibit.exhibit, "header", "menu", "more");
            const saved = await (
              await pageChanges()
            ).savePageChanges(
              tx,
              org,
              site,
              {
                pages: [],
                globals: [],
                exhibits: [{ ...rest, ...parts }],
                remove: [],
                hide: [],
                show: [],
                versions: new Map([[exhibit.id, exhibit.version]]),
              },
              by,
            );
            if (!saved.ok) return saved;
            return { ok: true, value: Object.freeze({ leftOut: left }) };
          }

          const drafts = await readDesignDrafts(tx, org, site, { lock: true });
          // The draft the person saw (S-413, D-423): changed since, theirs isn't written over.
          if (!draftTagMatches(own(options, "expectedDraft"), drafts)) return DRAFT_CHANGED();
          const read = versions.siteVersion(stored);
          if (!read.ok) return unreadable();
          const missing = await missingOf(where, versions.namedInSite(read.value));
          const { version: kept, left } = versions.siteVersionWithout(read.value, missing);
          const hf = drafts.find((d) => d.part === "header_footer");
          const menus = drafts.find((d) => d.part === "menus");
          const live = await readStoredHeaderFooter(tx, org, site);
          // The footer, the notice and the rest of that document stay as the draft has them.
          const now = (hf?.document ??
            (live.version > 0 ? live.document : null) ??
            EMPTY_HEADER_FOOTER) as SiteHeaderFooter;
          const header = await draftHeaderFooter(
            where,
            // How the pages are arranged is kept by the save itself, which also takes one
            // stored before Oculus had every part a page has now.
            { ...versions.omit(now, "pageParts"), header: kept.header },
            hf?.version ?? 0,
          );
          if (!header.ok) return header;
          const list = await draftMenus(where, kept.menus, menus?.version ?? 0);
          if (!list.ok) return list;
          return { ok: true, value: Object.freeze({ leftOut: left }) };
        },
        true,
      );
    },

    readSiteFieldDisplay(context, siteId) {
      return run(
        "readSiteFieldDisplay",
        context,
        async (tx, who): Promise<ServiceResult<SiteFieldDisplayView>> => {
          const may = await accessOf(tx, who);
          if (!may.ok) return may;
          const site = await managedSite(tx, who.organizationId, may.access, siteId);
          if (!site.ok) return site;
          const stored = await readStoredFieldDisplay(tx, who.organizationId, site.siteId);
          let display = EMPTY_FIELD_DISPLAY;
          if (stored.version > 0) {
            const checked = validateSiteFieldDisplay(stored.document);
            if (!checked.ok) return UNREADABLE_FIELD_DISPLAY();
            display = checked.value;
          }
          const summaries = await listTemplates(tx, who.organizationId);
          const templates = summaries.map((t) =>
            Object.freeze({
              key: t.template.key,
              label: t.template.label,
              fields: Object.freeze(
                t.template.fields
                  .filter((f) => f.visibility === "public")
                  .map((f) =>
                    Object.freeze({
                      key: f.key,
                      label: f.label,
                      hideable: f.key !== RIGHTS_FIELD_KEY,
                    }),
                  ),
              ),
            }),
          );
          return {
            ok: true,
            value: Object.freeze({
              display,
              version: stored.version,
              templates: Object.freeze(templates),
            }),
          };
        },
      );
    },

    saveSiteFieldDisplayDraft(context, siteId, document, options) {
      return run("saveSiteFieldDisplayDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        const expected = counter(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_NUMBER("expectedVersion");
        const checked = validateSiteFieldDisplay(document);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => issue(["display", ...i.path], i.code, i.message)),
          };
        }
        const templates = (await listTemplates(tx, who.organizationId)).map((t) => t.template);
        const problems = fieldDisplayIssues(checked.value, templates);
        if (problems.length > 0) {
          return {
            ok: false,
            issues: problems.map((i) => issue(["display", ...i.path], i.code, i.message)),
          };
        }
        const live = await readStoredFieldDisplay(tx, who.organizationId, site.siteId);
        const elsewhere = startedElsewhere(options, expected, live.version);
        if (elsewhere !== undefined) return elsewhere;
        const written = await writeDesignDraft(
          tx,
          who.organizationId,
          site.siteId,
          "page_templates",
          { document: checked.value, basedOn: live.version },
          expected,
          may.userId,
        );
        if (!written.ok) {
          return {
            ok: false,
            issues: written.issues.map((i) => issue(["options", ...i.path], i.code, i.message)),
          };
        }
        return {
          ok: true,
          value: Object.freeze({
            display: checked.value,
            version: written.value.version,
            basedOn: written.value.basedOn,
            changedAt: new Date().toISOString(),
          }),
        };
      });
    },

    discardSiteDesignDraft(context, siteId, options) {
      return run("discardSiteDesignDraft", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        const site = await managedSite(tx, who.organizationId, may.access, siteId);
        if (!site.ok) return site;
        await (await pageChanges()).lockSitePages(tx, who.organizationId, site.siteId);
        // Only the drafts the editor saw are thrown away (S-413, D-423).
        const expected = own(options, "expectedDraft");
        if (expected !== undefined) {
          const drafts = await readDesignDrafts(tx, who.organizationId, site.siteId, {
            lock: true,
          });
          if (!draftTagMatches(expected, drafts)) return DRAFT_CHANGED();
        }
        const org = who.organizationId;
        const undo = own(options, "undo");
        let parts: readonly DesignPart[];
        if (undo === undefined) {
          const { discardSitePages } = await siteExhibits();
          const thrown = await discardSitePages(tx, org, site.siteId);
          if (!thrown.ok) return thrown;
          parts = await deleteDesignDrafts(tx, org, site.siteId);
        } else {
          const { undoChange } = await import("./site-design-undo.js");
          const undone = await undoChange({ tx, org, site: site.siteId, by: may.userId }, undo);
          if (!undone.ok) return undone;
          parts = [undone.part];
        }
        // A date set for what waited goes with the last of it; else it says the draft changed since.
        if (undo === undefined || (await readDesignDrafts(tx, org, site.siteId)).length === 0) {
          await (
            await publishDates()
          ).datedPublish({ tx, org, site: site.siteId }, site.siteId, undefined);
        }
        if (parts.length > 0) {
          await insertDesignPublication(tx, {
            organizationId: who.organizationId,
            siteId: site.siteId,
            actorId: may.userId,
            action: "discarded",
            parts,
          });
        }
        return { ok: true, value: Object.freeze({ discarded: parts }) };
      });
    },
  };
  return operations;
}
