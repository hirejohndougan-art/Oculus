/**
 * The public sites' server-built pages: the site's look, the shared layout
 * and the page-not-found page (T-080a, D-147); the site's menus in the
 * layout and its own pages at their addresses (T-084d3, D-159, D-161). Later parts add the item,
 * collection, finding-aid, search and browse, entity, restricted and
 * password pages on the same layout.
 *
 * - **The look** is read through the public reader only
 *   (`readPublicSiteLook`, 0150): the site's name, its theme and adjustments
 *   (checked by core again, `validateTheme`, `validateThemeAdjustments`,
 *   and the contrast check on the colours it will draw with) and its logo.
 *   A theme or adjustment core refuses, or a site that has chosen none,
 *   gets `DEFAULT_LOOK`, which passes the same check. Read again for every
 *   request: nothing is cached, so a change shows at once.
 * - **The stylesheet** (`GET /site.css`) is written by the server from
 *   those checked values only (D-132: `#rrggbb` colours, fonts from a closed
 *   list, sizes from fixed ranges), never from text a person typed; pages
 *   link it and have no inline style (their policy allows none).
 * - **The logo** (`GET /site/logo`) is sent, as an image, only when the
 *   virus scan rules would let staff open it (D-113), and the page shows it
 *   only then, with its description as its alternative text (D-027).
 * - **The layout** (`layout`): a skip link, a banner with the site's name
 *   (and logo), the main region, a footer; the page's language is English
 *   for now. No script anywhere: the pages read without it.
 * - **The menus** (D-159), read with the look and checked by core again:
 *   the main menu in the banner, the footer menu in the footer. A link to a
 *   record is drawn only while the record is public on the site, a link to
 *   a page only while the page is live; the others are left out, never
 *   named. Menus core refuses are drawn as none.
 * - **The site's own pages** (D-161): a path no route answers is looked up
 *   among the site's live pages (lower case, a trailing slash ignored) and,
 *   when one is there, drawn from its blocks with status 200: headings and
 *   paragraphs as text, lists of links as the menus' links, and an image
 *   block (T-084d4) as the first image of a digital asset whose public
 *   output may be read on the site and whose file the public file rules
 *   serve (T-058a: the same reads and the same scan check), with the
 *   block's description as its alternative text; an image block with no
 *   such image is left out, never named.
 * - **Site media** (`GET /site/media/:mediaId`, T-088e2, D-171): one of the
 *   site's own images, this site's only (another site's answers as a
 *   missing one), sent `inline` under the logo's scan rules; a page's
 *   `media` block draws it with the block's own description, and leaves it
 *   out, never named, when it is gone or not served.
 * - **Page images** (`GET /site/images/:recordId/:fileId`, T-084d4): such
 *   a file sent `inline` so an `<img>` can show it (the download route
 *   sends every file as an attachment); only raster images the file
 *   replies allow inline, under the same checks, and 404 otherwise.
 * - **The header and footer** (T-084f2, D-161), read with the look and
 *   trusted by its mark or checked by core again (S-551): the header's blocks under the site's name, the
 *   footer's above its menu, on every page; links as the menus' (a record
 *   not public on the site, or a page not live, left out). A stored header
 *   and footer core refuses are drawn as none.
 * - **Legal pages** (T-088d, D-170): the footer links, on every page, to
 *   each of the site's live pages at a legal page's fixed place (privacy,
 *   terms of use, accessibility), with the fixed label, in fixed order.
 * - **Page not found** (D-133): for a request on a public host that asks
 *   for a page (`wantsPage`), every other path nothing answers gets the
 *   same 404 page, byte for byte; a request for data gets the JSON 404 as
 *   before.
 * - **The password page and the restricted page** (T-080f1, D-152): what
 *   every page request on a locked or restricted site gets, whatever its
 *   path. They name the site only, never a record (D-133), and are `403`.
 * - **The gate** (T-080f3, D-152; `gate`, given to `buildServer` as
 *   `publicGate`): before every route and the page-not-found page, a site
 *   whose public access is `password` (and no valid visitor cookie) or
 *   `restricted` answers that page, or one JSON `403` (`site_locked`,
 *   `site_restricted`) for data, the same for every path. `/site.css`,
 *   `/site/logo` and the unlock post stay served. The setting and the
 *   unlocks are read on the writer's pool (`accessDb`), never the reader's.
 * - **The unlock** (`POST /site/unlock`): an 8 KiB HTML form on the site's
 *   own host (the server's Origin check), the site's password and the path
 *   to go back to; the right one sets `__Host-oculus_visitor` (7 days) and
 *   answers `303` to `safeReturnPath`; otherwise the password page says why.
 */
import { BOT_AGENT, isVisitor, type UsageCounter, type UsageRequest } from "./usage-counter.js";
import { PUBLIC_ICON_FILES, loadPublicIcons } from "./public-icons.js";
import { createHash } from "node:crypto";
import {
  DEED_FORM_LIMITS,
  INSTITUTION_KEYS,
  type Exhibit,
  type InstitutionKey,
  normalizeEmail,
  VISITOR_UNLOCK_SECONDS,
  cleanFileName,
  contrastReport,
  isRecordId,
  DEFAULT_STARTER_THEME_KEY,
  effectiveTheme,
  starterTheme,
  FORM_FIELDS,
  isPageAddress,
  isSitePageAddress,
  HOME_PAGE_ADDRESS,
  noticeRunning,
  headerSettings,
  legalPagesAmong,
  READING_PAGE_ADDRESS,
  redirectFromPath,
  redirectTarget,
  validateSiteMenus,
  DEFAULT_MAP_TILES,
  MAP_WIDTH,
  MAP_HEIGHT,
  MAX_MAP_POINTS,
  TILE_SIZE,
  isMapPoint,
  mapLayout,
  tileOrigin,
  tileUrl,
  validateMapTiles,
  type MapPoint,
  type MapTiles,
  validateNewsPost,
  validateSiteEvent,
  isNewsSlug,
  type NewsPost,
  type SiteEvent,
  validateTheme,
  validateThemeAdjustments,
  validateSiteSearchSettings,
  DEFAULT_SITE_SEARCH,
  type ItemTabLabels,
  type SiteSearchSettings,
  type HeaderFooterBlock,
  type MenuItem,
  type PageBlock,
  type SitePage,
  type Theme,
  type ThemeColorRole,
  type PublicOutput,
  type RecordId,
  type ThemeFont,
  artifactIconFor,
  artifactIconSvg,
  isArtifactIconId,
  loadArtifactIconDrawings,
  type OrganizationId,
  ARTIFACT_ICONS,
  type LayoutNode,
  type BlueprintPage,
  type PageLayout,
  type RichBlock,
  linkedPieces,
  type RichRun,
  type HeaderFooterWidget,
  type SiteMenuEntry,
  type SiteMenuItem,
  type SiteMenuLink,
  hiddenPagesOf,
  standardPage,
  type HideablePageKey,
  SPACER_SIZES,
  builderBlockMediaIds,
  builderBlockPictures,
  isBuilderBlockType,
  isBuilderPage,
  videoEmbedUrl,
  type BuilderBlock,
  type Panel,
  type Picture,
  type StyleTheme,
  type WidgetNode,
  MAX_PAGE_PICTURES,
  type PublicCulturalLabel,
  type ExhibitLook,
  type ExhibitWords,
  type GlobalBlock,
  type HeaderPicture,
  type SiteHeaderFooter,
  type SitePageBlock,
  type SitePartKind,
  type ArrangedPageKey,
  publicOutputIn,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import {
  countSearch,
  wordsOfSite,
  DEED_FORM_FILE_MAX_BYTES,
  MAX_PUBLIC_SEARCH_OFFSET,
  MAX_FACET_CHOICES,
  MAX_FACET_VALUE,
  MAX_PUBLIC_SEARCH_QUERY,
  facetsOfSearch,
  facetChoices,
  facetsOfSite,
  decadesOfSite,
  isDecade,
  isFacetValue,
  readPublicRecord,
  readPublicRecords,
  readPublicSiteEmbedOrigins,
  readPublicRecordContents,
  recordsDescribedWith,
  searchShownOnSite,
  typesShown,
  sortableFieldsOf,
  readPublicRecordsNaming,
  readPublicRelationLabels,
  type PublicNaming,
  type PublicRelationLabels,
  readPublicHiddenAsset,
  readPublicHiddenAssets,
  listSitemapRecords,
  listSitemapDays,
  countSitemapRecords,
  type SitemapRange,
  MAX_HIDDEN_ASSET_IDS,
  readPublicRecordFiles,
  readPublicRecordsFiles,
  MAX_FILES_BATCH,
  asAnyone,
  asVisitor,
  readPublicSiteLook,
  isDatabaseTimeout,
  listBesideOnSite,
  listRandomShownOnSite,
  listCollectionPictureCandidates,
  listFirstScanCandidates,
  listScanCandidates,
  listNamedCandidates,
  listTopCollectionCandidates,
  listShownOnSite,
  countShownOnSite,
  listShownBooks,
  countShownBooks,
  listShownWords,
  countShownWords,
  shownWordLetters,
  listShownWordLists,
  MAX_BOOK_SEARCH,
  hasFilters,
  MAX_SHOWN_OFFSET,
  readPublicAccess,
  unlockSiteForVisitor,
  visitorUnlocked,
  readPublicSiteMedia,
  readPublicSiteMediaList,
  listPublicPages,
  readPublicExhibit,
  readPublicPageAddresses,
  readBorrowedRecords,
  readPublicMainPicture,
  readPublicSitePage,
  sitePartPassed,
  type FacetCount,
  type NotPublicNow,
  type PublicSearchFilters,
  type SearchFacets,
  readPublicSiteRedirect,
  readPublicEvent,
  readPublicEvents,
  readPublicNews,
  readPublicNewsPost,
  type Database,
  type Queryable,
  sql,
  type PublicSiteLook,
  type ShownRecord,
  type PublicFile,
  type PublicSiteMedia,
  type ExhibitPart,
  type PageInExhibit,
  type PublicExhibit,
  type PublicSitePage,
  readPublicMapTiles,
  readPublicPlacePoints,
  readPublicPhotoTags,
  readPublicPhotosOfPerson,
  type PublicPhotoTag,
  type PublicTaggedPhoto,
  type SecretKeyring,
} from "@oculus/db";
import { OCULUS_COOKIES, readOculusCookie } from "./cookies.js";
import type { PublicGateAnswer, PublicGateRequest } from "./server.js";
import {
  THUMBNAIL_BOXES,
  thumbnailAdjustKeyOf,
  type ThumbnailMark,
  DEED_FORM_ACTOR,
  MAX_THUMBNAIL_SOURCE_BYTES,
  THUMBNAIL_RETRY_MS,
  THUMBNAIL_TYPES,
  PLAY_TYPES,
  shownScanState,
  PUBLIC_FORM_ACTOR,
  type FileStore,
  type RecordService,
  type ServiceContext,
} from "@oculus/service";
import { StreamCounter } from "./download-limits.js";
import {
  FormSeal,
  answersFromForm,
  deedFormPage,
  deedReceivedPage,
  deedHandBackPage,
  signScriptPath,
  type DeedFormState,
} from "./deed-form-page.js";
import {
  APPROVED_WORDINGS,
  DEED_FORM_WORDINGS,
  deedFormWords,
  fileProblemWords,
  problemWords,
  type DeedFormWords,
} from "./deed-form-words.js";
import type { PublicCommunityRecord } from "@oculus/core/community-records";
import type { CommunityRecordRequest } from "./community-record-page.js";
import type { ItemMessageRequest } from "./item-message-page.js";
import type { TranscribeRequest } from "./transcribe-page.js";
import type { VisitorPage } from "./visitor-pages.js";
import type { ShownBook } from "./public-books.js";
import type { DrawnEntry, Pieces } from "./public-page-parts.js";
import type { PersonPhoto, SitePeople, personnelBlockHtml } from "./public-personnel.js";
import type { recordFilesHtml } from "./public-record-files.js";
import type { RecordMapView, recordMapHtml } from "./record-map.js";
import type { ShownWord, ShownWordList } from "./public-dictionary.js";
import { SIGN_SCRIPT, signScript } from "./deed-sign-script.js";
import type { WidgetElement } from "@oculus/core/blueprint";
import type { CitedSource, PictureCitation } from "@oculus/core/picture-citation";
import type { CardReads, ExhibitCards, exhibitCardsHtml } from "./public-exhibit-cards.js";
import type { ShownExhibit } from "@oculus/db/on-demand";
import type { oldMapLinksHtml } from "./public-old-maps.js";
import type { NamePieces } from "./public-name-card.js";
import type { NamePicture } from "./public-name-lists.js";
import type { PlaceDeps, PlaceParts } from "./public-places.js";
import {
  LISTS_SCRIPT,
  RANDOM_SCRIPT,
  SEARCH_SCRIPT,
  TOUR_SCRIPT,
  YEAR_MAP_SCRIPT,
} from "./search-script.js";
import { EXHIBIT_SCRIPT, TAGS_SCRIPT, ZOOM_SCRIPT } from "./zoom-script.js";
import { multipartBoundary } from "./body.js";
import { Refusal } from "./errors.js";
import {
  fileReply,
  type FileReply,
  sitemapXmlReply,
  SITEMAP_INDEX_PROLOGUE,
  SITEMAP_PROLOGUE,
} from "./file-replies.js";
import {
  artifactIconHtml,
  html,
  isPageReply,
  pageBodyWith,
  redrawnPage,
  pageReply,
  scriptAsset,
  wantsPage,
  redirectReply,
  type EditRecord,
  type PageReply,
  type SafeHtml,
} from "./pages.js";
import { missedAddress, previewSecret } from "./paths.js";
import { editorBar, landingPath, type EditorMay, type EditorPasses } from "./editor-bar.js";
import {
  clientKey,
  originOf,
  publicFileServed,
  ReadSlots,
  PUBLIC_POOL_SIZE,
  type PublicImageService,
  type PublicItemView,
  type PublicPageHooks,
  watermarkTextOf,
} from "./public-api.js";
import { MANIFEST_IMAGE_TYPES } from "./iiif.js";
import {
  dateWords,
  monthName,
  loadPublicWords,
  pageDirection,
  pt,
  typeWords,
  languagesOfPage,
  visitorLanguageOf,
  visitorRequest,
} from "./public-words.js";
import {
  PageRecords,
  fromSite,
  isShown,
  pictureSrc,
  recordHref,
  type FromSite,
  type PublicSite,
} from "./public-sites.js";
import type { RecordSource } from "./record-source.js";
import type { OfferedItem, SeenIn } from "./public-elsewhere.js";
import {
  FONT_FILE_NAMES,
  fontFaces,
  fontStack,
  loadPublicFonts,
  type PublicFonts,
} from "./public-fonts.js";
import {
  fieldProblem,
  FORM_LIMITS,
  FormCounter,
  SubmissionSeal,
  answersFromPost,
  formHtml,
  formSentPage,
  type FormState,
} from "./site-form-page.js";
import {
  DEFAULT_RATE_LIMITS,
  SessionRateLimiter,
  type RateBucket,
  type SharedCounts,
} from "./rate-limit.js";
import type { BrowseFound } from "@oculus/db/browse-filters";
import type { OculusRequest, OculusRoute, OculusReply } from "./routes.js";
import { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS, type ApiLogRecord } from "./staff-api.js";
import type {
  DeedCopyMailInput,
  VisitorCodeMailInput,
  VisitorMessageCodeMailInput,
} from "./mail-messages.js";
import {
  assetVersion,
  BROWSE_FILTERS,
  HIT_KEEP_HEADER,
  isPlainVisitor,
  isSharedStaticPath,
  PAGE_COPY_SECONDS,
  pageCopyKind,
  RECORD_COPY_SECONDS,
  type HitNote,
  type PageCopyNote,
} from "./static-cache.js";
import { searchAndItemCss } from "./public-search-css.js";
import {
  aboutPanel,
  detailsPanel,
  citationSource,
  citationsPanel,
  itemActions,
  itemDownload,
  itemFacts,
  itemKind,
  itemNoun,
  itemStory,
  itemTabLabels,
  itemFold,
  itemFolds,
  openPanel,
  itemRights,
  rightsPanel,
  subjectsPanel,
  IN_PERSON_STYLE,
  inPersonHtml,
  relationKey,
  type ItemPanel,
  type ItemRelations,
} from "./public-item-parts.js";
import {
  MAX_CHIP_COUNTS,
  MAX_RESULTS_PAGE,
  RESULTS_PAGE_SIZE,
  SEARCH_VIEW_PATH,
  MAX_ITEM_FIND_WORDS,
  SEARCH_VIEW_SECONDS,
  SearchCache,
  chipsOf,
  filtersWithout,
  isSearch,
  parseSearchState,
  tidyLimits,
  resultHref,
  resultsCsv,
  searchResultsPage,
  searchWordsOf,
  spellingSuggestion,
  stateBefore,
  stateHref,
  sortOptionsOf,
  withState,
  type NoResultsHelp,
  type ResultEntry,
  type SearchDrawing,
  type SearchState,
  type SearchView,
} from "./public-search-page.js";

/** The drawing pad's script, made once. */
const SIGN_ASSET = scriptAsset(SIGN_SCRIPT);
/** The script in every other language there is wording for (T-089), by language. */
const SIGN_ASSETS: Readonly<Record<string, ReturnType<typeof scriptAsset>>> = Object.freeze(
  Object.fromEntries(
    Object.entries(DEED_FORM_WORDINGS)
      .filter(([language]) => language !== "en")
      .map(([language, words]) => [language, scriptAsset(signScript(words.script))]),
  ),
);
/** How many times an Exhibits page asks for 50 more: 500 exhibits, and as many past ones. */
const EXHIBIT_READS = 10;
/** The item page's deep zoom (T-058d, D-163), made once. */
const ZOOM_ASSET = scriptAsset(ZOOM_SCRIPT);
const SEARCH_ASSET = scriptAsset(SEARCH_SCRIPT);
const RANDOM_ASSET = scriptAsset(RANDOM_SCRIPT);
const LISTS_ASSET = scriptAsset(LISTS_SCRIPT);
const YEAR_MAP_ASSET = scriptAsset(YEAR_MAP_SCRIPT);
const TOUR_ASSET = scriptAsset(TOUR_SCRIPT);
const EXHIBIT_ASSET = scriptAsset(EXHIBIT_SCRIPT);
/** "Who's in this photo"'s outlines (T-195b), made once. */
const TAGS_ASSET = scriptAsset(TAGS_SCRIPT);
/**
 * The scripts' and stylesheet's versions in their links (S-186a, D-254): a
 * new version is a new address, so a copy kept by the web server or a
 * browser is never another version's.
 */
const ZOOM_VERSION = assetVersion(ZOOM_SCRIPT);
const SEARCH_VERSION = assetVersion(SEARCH_SCRIPT);
const RANDOM_VERSION = assetVersion(RANDOM_SCRIPT);
const LISTS_VERSION = assetVersion(LISTS_SCRIPT);
const YEAR_MAP_VERSION = assetVersion(YEAR_MAP_SCRIPT);
const TOUR_VERSION = assetVersion(TOUR_SCRIPT);
const EXHIBIT_VERSION = assetVersion(EXHIBIT_SCRIPT);
const TAGS_VERSION = assetVersion(TAGS_SCRIPT);
const cssVersions = new WeakMap<Look, string>();
/** The version of `siteCss(look)`, worked out once per look. */
export function siteCssVersion(look: Look): string {
  let version = cssVersions.get(look);
  if (version === undefined) {
    version = assetVersion(siteCss(look));
    cssVersions.set(look, version);
  }
  return version;
}

/** A link as a public page draws it: its label and where it goes on (or off) the site. */
export interface DrawnLink {
  readonly label: string;
  readonly href: string;
}

/** A main menu's drop-down as drawn (T-131v): its heading, its own link if any, its links. */
export interface DrawnDropDown {
  readonly label: string;
  readonly href?: string;
  readonly children: readonly DrawnLink[];
}

/** A menu's item as drawn: a link, or a drop-down. */
export type DrawnMenuItem = DrawnLink | DrawnDropDown;

/** What a page is drawn with: checked colours and fonts, and the theme's other settings. */
export interface Look {
  readonly siteName: string;
  readonly colors: Readonly<Record<ThemeColorRole, string>>;
  readonly fonts: Theme["fonts"];
  /** On an exhibit's pages with colours or fonts of their own (T-207h): the site's, which its footer keeps. */
  readonly siteLook?: { readonly colors: Look["colors"]; readonly fonts: Theme["fonts"] };
  readonly text: Theme["text"];
  readonly shape: Theme["shape"];
  readonly header: Theme["header"];
  readonly footer: Theme["footer"];
  /** The layout chosen for each page template (D-132). */
  readonly layouts: Theme["layouts"];
  /** The logo's alternative text, when the logo may be shown. */
  readonly logo:
    | {
        readonly description: string;
        readonly width: number;
        readonly height: number;
        readonly version: number;
      }
    | undefined;
  /** The site's menus as drawn (T-084d3): links that may be shown only. */
  readonly menus?: {
    readonly main: readonly DrawnMenuItem[];
    readonly footer: readonly DrawnMenuItem[];
    /** Its secondary menus (T-206c), by their IDs. */
    readonly more?: ReadonlyMap<
      string,
      { readonly name: string; readonly items: readonly DrawnMenuItem[] }
    >;
  };
  /** The footer's links to the site's live legal pages (T-088d, D-170). */
  readonly legal?: readonly DrawnLink[];
  /** A live page is at "How to read our records" (S-426): the footer and item pages link to it. */
  readonly reading?: true;
  /** Visitors may sign in on the site (T-172c): its footer links to their page. */
  readonly visitorSignIn?: true;
  /**
   * The site's search and sharing settings (T-088c2, D-169): asked not to
   * be indexed, and its description. Absent: the defaults.
   */
  readonly search?: SiteSearchSettings;
  /** The version of the site's own icon (S-1290), when it chose one that is there. */
  readonly iconVersion?: number;
  /** The picture the site's pages are shared with, but those with their own (S-2860). */
  readonly shareImage?: SharedImage;
  /** The site's header and footer as drawn (T-084f2): links that may be shown only. */
  readonly headerFooter?: {
    readonly header: readonly DrawnBlock[];
    readonly footer: readonly DrawnBlock[];
    /** The header's picture (T-206b); left out: the falling icons, as before. */
    readonly picture?: HeaderPicture;
    /** The home page's own, in its place there (T-209a). */
    readonly homePicture?: HeaderPicture;
    /** The menu stays in view as visitors scroll (T-209a). */
    readonly sticky?: true;
    /** The pictures the header shows that may be served now. */
    readonly pictures?: HeaderPictures;
    /**
     * A header or footer built in the page builder (T-131p, D-514): its
     * layout, drawn with the records public on the site and the live pages'
     * addresses (links that may be shown only).
     */
    readonly built?: {
      readonly header?: PageLayout;
      readonly footer?: PageLayout;
      /** Those made in Blueprint's editor (T-199e), in place of `header` or `footer`. */
      readonly blueprint?: { readonly header?: BlueprintPage; readonly footer?: BlueprintPage };
      readonly records: ReadonlySet<string>;
      readonly addresses: Readonly<Record<string, string>>;
    };
  };
  /** The site's dated notice, only while it runs (T-088b, D-168): plain text. */
  readonly notice?: string;
  /** The item page's tab labels as the site renamed them (S-213, D-305): plain text. */
  readonly itemTabs?: ItemTabLabels;
  /** The pages Oculus draws that the site arranged (T-205f): links that may be shown only. */
  readonly pageParts?: Readonly<Partial<Record<ArrangedPageKey, readonly DrawnEntry[]>>>;
  /** Whether the footer ends with "Powered by Oculus" (T-108, D-218); shown unless `false`. */
  readonly poweredBy?: boolean;
  /** The language the page's own words show in (T-139a3); English when left out. */
  readonly language?: string;
  /**
   * The languages the site offers its visitors (T-139a4b, D-611), in its
   * order, and the address the switcher sends them back to: the switcher is
   * drawn only when there is more than one.
   */
  readonly languages?: { readonly offered: readonly string[]; readonly back: string };
  /**
   * On a page of an exhibit with its own header (T-207c, D-1052): the menus
   * and header above are the exhibit's, its name stands where the site's
   * does, and its stylesheets are its own; the footer stays the site's.
   */
  /** This is the home page, or the main page of an exhibit with its own header (T-209a). */
  readonly onHome?: true;
  readonly exhibit?: {
    readonly id: string;
    readonly title: string;
    /** Where its main page is. */
    readonly address: string;
    /** What the link back to the main site says, in a header not built in the page builder. */
    readonly back?: string;
  };
}

/** The path the language switcher sends `/site/language` (T-139a4b). */
export const LANGUAGE_PATH = "/site/language";

/** How long a visitor's language choice is kept: one year (the cookie's limit is 400 days). */
export const LANGUAGE_SECONDS = 365 * 24 * 60 * 60;

/** The address asked for, without its `lang`, for the switcher's way back (`/` when it can't be read). */
export function languageBack(url: string | undefined): string {
  if (url === undefined || url.length > RETURN_PATH_MAX) return "/";
  let parsed: URL;
  try {
    parsed = new URL(url, "http://site.invalid");
  } catch {
    return "/";
  }
  parsed.searchParams.delete("lang");
  return safeReturnPath(`${parsed.pathname}${parsed.search}`);
}

/** The look's language and switcher (T-139a4b): from the site's languages and the request being answered. */
function languageOfLook(
  stored: PublicSiteLook,
  drafts: boolean,
): Pick<Look, "language" | "languages"> {
  const chosen = visitorLanguageOf(stored.languages, drafts);
  return {
    language: chosen.language,
    ...(chosen.offered.length > 1
      ? { languages: { offered: chosen.offered, back: languageBack(visitorRequest()?.url) } }
      : {}),
  };
}

/**
 * The page's versions in the site's other languages, for search engines
 * (S-448): one `alternate` link a language, its own address with `?lang=`,
 * and `x-default` the address as it is (the visitor's own choice). Only on a
 * page with its own address, of a site that offers more than one language.
 */
function alternateLinks(look: Look, url: string | undefined): SafeHtml | "" {
  const languages = look.languages;
  if (url === undefined || languages === undefined || languages.offered.length < 2) return "";
  let base: URL;
  try {
    base = new URL(url);
  } catch {
    return "";
  }
  base.searchParams.delete("lang");
  const of = (language: string) => {
    const each = new URL(base.href);
    each.searchParams.set("lang", language);
    return each.href;
  };
  return html`${languages.offered.map(
      (l) => html`<link rel="alternate" hreflang="${l}" href="${of(l)}" />`,
    )}<link rel="alternate" hreflang="x-default" href="${base.href}" />`;
}

/** The switcher (T-139a4b): each language named in its own words, the one shown marked. */
function languageSwitchHtml(look: Look): SafeHtml | "" {
  const languages = look.languages;
  if (languages === undefined || languages.offered.length < 2) return "";
  const back = encodeURIComponent(languages.back);
  return html`<nav
    class="site-nav site-languages"
    aria-label="${pt(look.language, "public.language.label")}"
  >
    <ul>
      ${languages.offered.map((l) =>
        l === look.language
          ? html`<li>
              <a
                href="${LANGUAGE_PATH}?lang=${l}&amp;return=${back}"
                hreflang="${l}"
                lang="${l}"
                aria-current="true"
                >${pt(l, "public.language.name")}</a
              >
            </li>`
          : html`<li>
              <a href="${LANGUAGE_PATH}?lang=${l}&amp;return=${back}" hreflang="${l}" lang="${l}"
                >${pt(l, "public.language.name")}</a
              >
            </li>`,
      )}
    </ul>
  </nav>`;
}

/** A header, footer or page block ready to draw: its links already those that may be shown. */
export type DrawnBlock =
  | { readonly type: "heading"; readonly level: 2 | 3; readonly text: string }
  | { readonly type: "text"; readonly paragraphs: readonly string[] }
  | { readonly type: "links"; readonly links: readonly DrawnLink[] };

/** A block as drawn: its links filtered as the menus' are. */
function drawnBlock(
  block: HeaderFooterBlock,
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): DrawnBlock {
  return block.type === "links"
    ? { type: "links", links: drawnLinks(block.items, publicRecords, pageAddresses) }
    : block;
}

/** Headings and paragraphs as text, links as a list; an empty list of links is nothing. */
function blockHtml(block: DrawnBlock): SafeHtml | string {
  switch (block.type) {
    case "heading":
      return block.level === 3 ? html`<h3>${block.text}</h3>` : html`<h2>${block.text}</h2>`;
    case "text":
      return html`${block.paragraphs.map((p) => html`<p>${p}</p>`)}`;
    case "links":
      if (block.links.length === 0) return "";
      return html`<ul class="page-links">
        ${block.links.map((l) => html`<li><a href="${l.href}">${l.label}</a></li>`)}
      </ul>`;
  }
}

/** The header's or footer's blocks; nothing when it has none to show. */
function blocksHtml(blocks: readonly DrawnBlock[] | undefined): SafeHtml | string {
  if (blocks === undefined || blocks.length === 0) return "";
  return html`<div class="site-blocks">${blocks.map(blockHtml)}</div>`;
}

/** The records tried below collections for their pictures, per Collections block (S-398). */
export const MAX_BELOW_PICTURE_TRIES = 12;

/**
 * What may be drawn of a site's stored pages, header and footer (S-551,
 * D-761): the parts that passed core's full check, kept by the stored object
 * itself. `letIn` puts a part here, either because its mark says these very
 * contents passed today's checks, or because the full check, loaded then and
 * only then, accepted it. Everything below draws from `passedPart` alone, so
 * a stored part nobody checked is never drawn: it reads as refused.
 */
/** `value` is undefined for a part core refused. */
const passedParts = new WeakMap<object, { readonly kind: SitePartKind; readonly value: unknown }>();

/** Lets a stored part in if it is marked or passes the full check now. */
async function letIn(
  kind: SitePartKind,
  stored: unknown,
  passed: ReadonlySet<string> | undefined,
): Promise<void> {
  if (typeof stored !== "object" || stored === null || passedParts.has(stored)) return;
  if (sitePartPassed(kind, stored, passed)) {
    passedParts.set(stored, { kind, value: stored });
    return;
  }
  const { checkSitePart } = await import("@oculus/core/site-checks");
  const checked = checkSitePart(kind, stored);
  // A refusal is kept too, so a look kept between visits isn't checked again.
  passedParts.set(stored, { kind, value: checked.ok ? checked.value : undefined });
}

interface PassedPart {
  readonly page: SitePage;
  readonly global: GlobalBlock;
  readonly exhibit: ExhibitWords;
  readonly header_footer: SiteHeaderFooter;
}

/** A stored part as it may be drawn; undefined when it was refused, or never checked. */
function passedPart<K extends SitePartKind>(kind: K, stored: unknown): PassedPart[K] | undefined {
  if (typeof stored !== "object" || stored === null) return undefined;
  const part = passedParts.get(stored);
  return part?.kind === kind ? (part.value as PassedPart[K] | undefined) : undefined;
}

/** The images a header shows that may be served now (T-206b): the site's own, and records' by record. */
interface HeaderPictures {
  readonly images: ReadonlyMap<string, PageImage>;
  readonly media: ReadonlyMap<string, PageMedia>;
}
/** By the header and footer as read, so a look kept for the next visitors keeps them too. */
const headerPicturesRead = new WeakMap<SiteHeaderFooter, HeaderPictures>();
/** The same, for the pictures on the pages the site arranged (S-1120). */
const partPicturesRead = new WeakMap<SiteHeaderFooter, ReadonlyMap<string, PageMedia>>();

/** A site's look made ready to draw: its header and footer let in, and what draws them loaded. */
export async function readyLook(stored: PublicSiteLook): Promise<void> {
  await letIn("header_footer", stored.headerFooter, stored.passed);
  const checked = checkedHeaderFooter(stored);
  if (checked === undefined) return;
  if (checked.pageParts !== undefined) await loadPageParts();
  const parts = [checked.header, checked.footer];
  if (parts.some((p) => p.blueprint !== undefined)) await loadBlueprintEngine();
  if (parts.some((p) => p.layout !== undefined)) await loadLayoutEngine();
}

/** A site's page made ready to draw: it, its global blocks and exhibit let in, and what draws it loaded. */
export async function readyPage(found: PublicSitePage): Promise<void> {
  await letIn("page", found.page, found.passed);
  for (const global of Object.values(found.globals)) await letIn("global", global, found.passed);
  await letIn("exhibit", found.exhibit?.exhibit, found.passed);
  if (found.exhibit?.own !== undefined) await readyExhibit(found.exhibit.own);
  const page = passedPart("page", found.page);
  if (page?.blueprint !== undefined) await loadBlueprintEngine();
  if (page?.layout !== undefined) await loadLayoutEngine();
  if (page?.lesson !== undefined) await loadLessons();
}

/** An exhibit with its own header made ready to draw (T-207c). */
async function readyExhibit(own: PublicExhibit): Promise<void> {
  await letIn("exhibit", own.exhibit, own.passed);
  if (passedPart("exhibit", own.exhibit)?.header?.blueprint !== undefined)
    await loadBlueprintEngine();
}

/** The header and footer that may be drawn; none when there are none or core refuses them. */
function checkedHeaderFooter(stored: PublicSiteLook): SiteHeaderFooter | undefined {
  return passedPart("header_footer", stored.headerFooter);
}

/** The notice's text while it runs at `now`; none when core refuses the document. */
function noticeOf(stored: PublicSiteLook, now: number): string | undefined {
  const checked = checkedHeaderFooter(stored);
  if (checked === undefined || !noticeRunning(checked.notice, now)) return undefined;
  return checked.notice?.text;
}

/** The item page's tab labels as the site renamed them (S-213); none when core refuses the document. */
function itemTabsOf(stored: PublicSiteLook): ItemTabLabels | undefined {
  return checkedHeaderFooter(stored)?.itemTabs;
}

/** The pages the site arranged (T-205f), each added link kept only where it may be shown. */
function pagePartsOf(stored: PublicSiteLook): Look["pageParts"] {
  const checked = checkedHeaderFooter(stored);
  const parts = checked?.pageParts;
  if (checked === undefined || parts === undefined) return undefined;
  const pictures = partPicturesRead.get(checked);
  const records = new Set(stored.publicRecords ?? []);
  return Object.freeze(
    Object.fromEntries(
      Object.entries(parts).map(([key, entries]) => [
        key,
        entries.flatMap((e): DrawnEntry[] => {
          if ("part" in e) return [e];
          if (e.block.type !== "media") {
            return [{ block: drawnBlock(e.block, records, stored.pageAddresses ?? {}) }];
          }
          // A picture (S-1120): only one that may be served now; otherwise nothing, never named.
          const { mediaId, description, caption } = e.block;
          const shown = pictures?.get(mediaId);
          return shown === undefined
            ? []
            : [
                {
                  picture: { ...shown, description, ...(caption === undefined ? {} : { caption }) },
                  ...(e.beside === undefined ? {} : { beside: e.beside }),
                },
              ];
        }),
      ]),
    ),
  );
}

/**
 * The footer's links to the site's live legal pages (T-088d, D-170): each
 * of `LEGAL_PAGES` whose fixed place a live page holds, in that order, with
 * its fixed label, in the page's language. Only addresses that are page
 * addresses count.
 */
function legalOf(stored: PublicSiteLook, language?: string): readonly DrawnLink[] {
  const addresses = Object.values(stored.pageAddresses ?? {}).filter((a) => isPageAddress(a));
  return Object.freeze(
    legalPagesAmong(addresses).map((l) =>
      Object.freeze({ label: pt(language, `public.legal.${l.kind}`), href: l.address }),
    ),
  );
}

/** The site's stored header and footer as drawn; none when core refuses them. */
function headerFooterOf(stored: PublicSiteLook): Look["headerFooter"] {
  const checked = checkedHeaderFooter(stored);
  if (checked === undefined) return undefined;
  const records = new Set(stored.publicRecords ?? []);
  const addresses = stored.pageAddresses ?? {};
  const header = checked.header.layout;
  const footer = checked.footer.layout;
  const { blueprint: headerElements } = checked.header;
  const pictures = headerPicturesRead.get(checked);
  const { blueprint: footerElements } = checked.footer;
  return Object.freeze({
    header: Object.freeze(checked.header.blocks.map((b) => drawnBlock(b, records, addresses))),
    footer: Object.freeze(checked.footer.blocks.map((b) => drawnBlock(b, records, addresses))),
    ...headerSettings(checked.header),
    ...(pictures === undefined ? {} : { pictures }),
    ...(header === undefined &&
    footer === undefined &&
    headerElements === undefined &&
    footerElements === undefined
      ? {}
      : {
          built: Object.freeze({
            ...(header === undefined ? {} : { header }),
            ...(footer === undefined ? {} : { footer }),
            ...(headerElements === undefined && footerElements === undefined
              ? {}
              : {
                  blueprint: Object.freeze({
                    ...(headerElements === undefined ? {} : { header: headerElements }),
                    ...(footerElements === undefined ? {} : { footer: footerElements }),
                  }),
                }),
            records,
            addresses,
          }),
        }),
  });
}

/**
 * Where a link goes, or `undefined` when it may not be shown: a record that
 * isn't public on the site, a page that isn't live (D-159, D-161), a
 * standard page the site hides (`hidden`) or hasn't published (T-205c).
 */
export function hrefOf(
  link: SiteMenuLink,
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
  hidden: ReadonlySet<string> = new Set(),
): string | undefined {
  switch (link.type) {
    case "standard": {
      const page = standardPage(link.page);
      if (page === undefined || hidden.has(page.key)) return undefined;
      // One of the site's own is there only while it is live.
      return page.kind !== "own" || Object.values(pageAddresses).includes(page.address)
        ? page.address
        : undefined;
    }
    case "home":
      return "/";
    case "record":
      // Another site's, in an exhibit, leads to its page there (T-207j).
      return recordHref(publicRecords, link.recordId);
    case "page": {
      const address = Object.hasOwn(pageAddresses, link.pageId)
        ? pageAddresses[link.pageId]
        : undefined;
      return address !== undefined && isSitePageAddress(address) ? address : undefined;
    }
    case "search":
      return `/search?q=${encodeURIComponent(link.query)}`;
    case "url":
      return link.url;
  }
}

/** The links of a list that may be shown, in order. */
export function drawnLinks(
  items: readonly SiteMenuEntry[],
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
  hidden?: ReadonlySet<string>,
): readonly DrawnLink[] {
  const out: DrawnLink[] = [];
  for (const item of items) {
    const href = hrefOf(item.link, publicRecords, pageAddresses, hidden);
    if (href !== undefined) out.push(Object.freeze({ label: item.label, href }));
  }
  return Object.freeze(out);
}

/**
 * A menu's items as drawn (T-131v): links that may be shown, and drop-downs
 * with the links of theirs that may; a drop-down left with none becomes its
 * own link, or nothing.
 */
export function drawnMenu(
  items: readonly SiteMenuItem[],
  records: ReadonlySet<string>,
  addresses: Readonly<Record<string, string>>,
  hidden?: ReadonlySet<string>,
): readonly DrawnMenuItem[] {
  const out: DrawnMenuItem[] = [];
  for (const item of items) {
    const href =
      item.link === undefined ? undefined : hrefOf(item.link, records, addresses, hidden);
    const children =
      item.children === undefined ? [] : drawnLinks(item.children, records, addresses, hidden);
    if (children.length > 0) {
      out.push(
        Object.freeze({ label: item.label, ...(href === undefined ? {} : { href }), children }),
      );
    } else if (href !== undefined) {
      out.push(Object.freeze({ label: item.label, href }));
    }
  }
  return Object.freeze(out);
}

/** A letter as its capital, or as it is when its capital is more than one character ("ǰ", S-1563). */
function capitalOf(letter: string): string {
  const capital = letter.toUpperCase();
  return Array.from(capital).length === 1 ? capital : letter;
}

/** Whether the site hides this standard page (T-205a): it, and all under it, isn't there. */
function hides(stored: PublicSiteLook, key: HideablePageKey): boolean {
  return stored.hiddenPages?.includes(key) === true;
}

/** The site's stored menus as drawn: checked by core again; none when core refuses them. */
function menusOf(stored: PublicSiteLook): Look["menus"] {
  if (stored.menus === null || stored.menus === undefined) return undefined;
  const menus = validateSiteMenus(stored.menus);
  if (!menus.ok) return undefined;
  const hidden = hiddenPagesOf(stored.hiddenPages);
  const records = new Set(stored.publicRecords ?? []);
  const addresses = stored.pageAddresses ?? {};
  const { main, footer, more } = menus.value;
  return Object.freeze({
    main: drawnMenu(main, records, addresses, hidden),
    footer: drawnMenu(footer, records, addresses, hidden),
    ...(more === undefined
      ? {}
      : {
          more: new Map(
            more.map(({ id, name, items }) => [
              id,
              { name, items: drawnMenu(items, records, addresses, hidden) },
            ]),
          ),
        }),
  });
}

/**
 * What a page of an exhibit with its own header is drawn from (T-207c): the
 * site's stored look with the exhibit's header and menus in place of the
 * site's own, its secondary menus included; the footer, its menu and the
 * rest are the site's. Undefined when the exhibit has no header of its own,
 * or core refuses it.
 */
function exhibitLook(stored: PublicSiteLook, own: PublicExhibit): PublicSiteLook | undefined {
  const exhibit = passedPart("exhibit", own.exhibit);
  if (exhibit?.header === undefined) return undefined;
  const { blocks, blueprint } = exhibit.header;
  const site = checkedHeaderFooter(stored);
  // Both halves passed the full check, so what they make together has.
  const headerFooter: SiteHeaderFooter = {
    ...(site ?? { footer: { blocks: [] } }),
    header: {
      blocks,
      ...(blueprint === undefined ? {} : { blueprint }),
      ...headerSettings(exhibit.header),
    },
  };
  passedParts.set(headerFooter, { kind: "header_footer", value: headerFooter });
  const menus = validateSiteMenus(stored.menus ?? {});
  return {
    ...stored,
    headerFooter,
    menus: {
      main: exhibit.menu ?? [],
      footer: menus.ok ? menus.value.footer : [],
      ...(exhibit.more === undefined ? {} : { more: exhibit.more }),
    },
    pageAddresses: { ...stored.pageAddresses, ...own.pageAddresses },
    publicRecords: [...(stored.publicRecords ?? []), ...own.publicRecords],
  };
}

/**
 * A look with an exhibit's own colours and fonts over it (T-207h, D-1063),
 * the site's kept beside them for the footer. The site's own when they can't
 * be read over them, as after a change of the site's theme: never drawn
 * below the contrast minimum, whatever was stored.
 */
function withExhibitLook(look: Look, own: ExhibitLook | undefined): Look {
  if (own === undefined) return look;
  const { colors, fonts } = look;
  const its = { ...colors, ...own.colors };
  if (contrastReport(its, look.header.style).problems.length > 0) return look;
  return { ...look, colors: its, fonts: { ...fonts, ...own.fonts }, siteLook: { colors, fonts } };
}

/** The look of an exhibit's pages, from the site's look made with `exhibitLook` (T-207c). */
function asExhibit(look: Look, own: PublicExhibit): Look {
  const exhibit = passedPart("exhibit", own.exhibit);
  const { title, address } = own.cover;
  if (exhibit === undefined || !isPageAddress(address)) return look;
  return Object.freeze({
    ...withExhibitLook(look, exhibit.look),
    // One with nothing in its menu that may be shown still leads to its main page.
    ...(look.menus === undefined || look.menus.main.length > 0
      ? {}
      : { menus: { ...look.menus, main: [{ label: title, href: address }] } }),
    exhibit: {
      id: exhibit.id,
      title: exhibit.title,
      address,
      ...(exhibit.header?.back === undefined ? {} : { back: exhibit.header.back }),
    },
  });
}

/** How wide a page's body may get (John, 2026-12-26, S-2100): 1,280 pixels. */
export const PAGE_WIDTH = "80rem";

/** Cards on one page of an archival unit's contents (S-2102): full rows of two, three and four. */
export const CONTENTS_CARDS = 24;
/** Parts listed on one page of an archival unit's contents (T-080c). */
export const CONTENTS_PAGE = 25;
/** A finding aid's tree: at most this many parts, this many levels deep. */
export const TREE_PARTS = 150;
export const TREE_DEPTH = 3;
/**
 * A finding aid's tree: at most this many parts read, shown or skipped as
 * not public (S-412), so hidden parts cost against a bound too.
 */
export const TREE_PART_READS = 2 * TREE_PARTS;
/**
 * The most parts of one series (or other part with parts) a finding aid's
 * tree shows (John, 2026-12-09, S-432): the rest are a link away, on the
 * part's own page, a page of `CONTENTS_PAGE` at a time.
 */
export const TREE_PREVIEW = 10;
/** The most scans of one page of parts read as public output before their pictures show (S-427). */
export const MAX_PART_PICTURE_CHECKS = 12;

/** The starter a site with no theme draws with (T-081c): Reading Room. */
function defaultTheme(): Theme {
  const theme = starterTheme(DEFAULT_STARTER_THEME_KEY);
  // Only a mistake in core's starters can get here; core's tests run every one.
  if (theme === undefined) throw new Error("The default starter theme is missing.");
  return theme;
}
const DEFAULT_THEME = defaultTheme();

/**
 * The look of a site that has chosen no theme, or whose theme core no
 * longer accepts: the default starter, Reading Room (T-081c), which passes
 * D-132's contrast check with no pair near the line (core's tests).
 */
export const DEFAULT_LOOK: Omit<Look, "siteName" | "logo"> = Object.freeze({
  colors: DEFAULT_THEME.colors,
  fonts: DEFAULT_THEME.fonts,
  text: DEFAULT_THEME.text,
  shape: DEFAULT_THEME.shape,
  header: DEFAULT_THEME.header,
  footer: DEFAULT_THEME.footer,
  layouts: DEFAULT_THEME.layouts,
});

// Maps, not objects: a name outside the list (`constructor`) finds nothing.
const SPACING: ReadonlyMap<string, number> = new Map([
  ["compact", 0.75],
  ["regular", 1],
  ["roomy", 1.35],
]);
const RULES: ReadonlyMap<string, string> = new Map([
  ["none", "none"],
  ["thin", "1px solid"],
  ["thick", "4px solid"],
  ["double", "4px double"],
]);

/**
 * The site's search and sharing settings as its pages use them (T-088c2,
 * D-169): the defaults before any were saved; stored ones core refuses ask
 * not to be indexed, with no description (the manager may have asked).
 */
function searchOf(stored: PublicSiteLook): SiteSearchSettings {
  if (stored.search === null || stored.search === undefined) return DEFAULT_SITE_SEARCH;
  const checked = validateSiteSearchSettings(stored.search);
  return checked.ok ? checked.value : { indexing: "ask_not", description: "" };
}

/** The version of a site's own icon, by its stored search settings, read once for each look (S-1290). */
const iconVersionsRead = new WeakMap<object, number | null>();
const searchObject = (stored: PublicSiteLook): object | undefined =>
  typeof stored.search === "object" && stored.search !== null ? stored.search : undefined;
function iconVersionOf(stored: PublicSiteLook): Pick<Look, "iconVersion" | "shareImage"> {
  const settings = searchObject(stored);
  const version = settings === undefined ? undefined : iconVersionsRead.get(settings);
  const shareImage = settings === undefined ? undefined : shareImagesRead.get(settings);
  return {
    ...(version === undefined || version === null ? {} : { iconVersion: version }),
    ...(shareImage === undefined || shareImage === null ? {} : { shareImage }),
  };
}
/** The picture a site is shared with, by its stored search settings, read once for each look (S-2860). */
const shareImagesRead = new WeakMap<object, SharedImage | null>();

/**
 * Browse with more than one filter, or a later page of one: a list drawn
 * each time (D-1147), in more mixes than a shared host could draw for a
 * robot. Every record in them is in the sitemap and on Browse itself.
 */
const BROWSE_MIXES = "Disallow: /browse?*&";

/**
 * What a robot gains nothing from, on a site that wants to be found (S-1427):
 * each record's page links to itself in other forms (its data, its tabs, its
 * library format), to a form about it and to searches of its subjects, every
 * one drawn when asked and never kept. Robots followed them all, several for
 * each record. Its page, pictures and files stay open to them, and every
 * record is in the sitemap.
 */
const NOT_FOR_ROBOTS = [
  "Disallow: /records/*?",
  "Disallow: /records/*/mods",
  "Disallow: /records/*/ead",
  "Disallow: /records/*/marc",
  "Disallow: /records/*/eac-cpf",
  "Disallow: /iiif/",
  "Disallow: /search?",
  // A letter, a tab, a search or one subject of a list (S-2900, S-2920).
  "Disallow: /people?",
  "Disallow: /subjects?",
  "Disallow: /collections?",
  "Disallow: /site/messages/",
  "Disallow: /site/transcribe/",
  "Disallow: /site/account",
];

/** A site's `robots.txt` (RFC 9309) for its search settings. */
export function robotsTxt(search: SiteSearchSettings, origin?: string): string {
  return search.indexing === "ask_not"
    ? [
        "# This site asks search engines not to index it: its pages say noindex.",
        "User-agent: *",
        "Disallow: /records/*/files/",
        "Disallow: /iiif/",
        "Disallow: /site/images/",
        BROWSE_MIXES,
        "",
      ].join("\n")
    : [
        "User-agent: *",
        "Allow: /",
        BROWSE_MIXES,
        ...NOT_FOR_ROBOTS,
        // S-440d: the XML sitemap, which carries each address's last-changed day.
        ...(origin === undefined ? [] : ["", `Sitemap: ${origin}/sitemap.xml`]),
        "",
      ].join("\n");
}

/** The most addresses one sitemap holds (sitemaps.org: 50,000 a file). */
export const MAX_SITEMAP_URLS = 50_000;

/**
 * A site's sitemap (T-088c4a, D-169), in the sitemaps.org text format: one
 * address a line, UTF-8; its home page, its own pages and the records public
 * on it, at most `MAX_SITEMAP_URLS`, pages first. Only addresses: no title,
 * no date. Plain text rather than XML, which the server sends only through
 * checked makers (D-058).
 */
export function sitemapText(
  origin: string,
  pageAddresses: readonly string[],
  recordIds: readonly string[],
): string {
  const urls = [
    `${origin}/`,
    ...[...new Set(pageAddresses)]
      .filter((a) => isPageAddress(a))
      .sort()
      .map((a) => `${origin}${a}`),
    ...recordIds.filter((id) => isRecordId(id)).map((id) => `${origin}/records/${id}`),
  ].slice(0, MAX_SITEMAP_URLS);
  return `${urls.join("\n")}\n`;
}

/** Text as XML character data: `&`, `<`, `>`, `"` and `'` as entities. */
function xmlText(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c] ?? c,
  );
}

/** A stored day the sitemap may show: `YYYY-MM-DD`, a real date. */
function isSitemapDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * A site's XML sitemap (S-440d, D-564; amends D-169 and D-428): the same
 * addresses as `sitemapText`, in the same order and to the same limit, each
 * with the day its public page last changed (`<lastmod>`, `YYYY-MM-DD`, no
 * time of day) when one is stored. The home page carries no day. Through
 * `sitemapXmlReply`'s checks only.
 */
export function sitemapXml(
  origin: string,
  pages: readonly { readonly address: string; readonly day?: string | undefined }[],
  records: readonly { readonly id: string; readonly day?: string | null | undefined }[],
  /** A later part of a big site's (S-440c): the home page is in the first. */
  later = false,
): string {
  const seen = new Set<string>();
  const pageUrls = pages
    .filter((p) => isPageAddress(p.address) && !seen.has(p.address) && seen.add(p.address))
    .sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0))
    .map((p) => ({ loc: `${origin}${p.address}`, day: p.day }));
  const urls = [
    ...(later ? [] : [{ loc: `${origin}/`, day: undefined as string | null | undefined }]),
    ...pageUrls,
    ...records
      .filter((r) => isRecordId(r.id))
      .map((r) => ({ loc: `${origin}/records/${r.id}`, day: r.day })),
  ].slice(0, MAX_SITEMAP_URLS);
  const body = urls.map(({ loc, day }) =>
    isSitemapDay(day)
      ? `<url><loc>${xmlText(loc)}</loc><lastmod>${day}</lastmod></url>`
      : `<url><loc>${xmlText(loc)}</loc></url>`,
  );
  return `${SITEMAP_PROLOGUE}\n${body.join("\n")}${body.length === 0 ? "" : "\n"}</urlset>\n`;
}

const sumOf = (counts: ReadonlyMap<string, number>): number =>
  [...counts.values()].reduce((sum, n) => sum + n, 0);

/** What one part of a big site's sitemap aims to hold: small enough for the web server to keep (4 MB). */
export const SITEMAP_PART_URLS = 20_000;

/**
 * The parts a big site's records are listed in (S-440c), from how many
 * start with each three characters: neighbouring groups gathered until a
 * part would pass `most`. Together they are every ID there can be, so a
 * record published since is in one of them, and in one only.
 */
export function sitemapParts(
  counts: ReadonlyMap<string, number>,
  most: number,
): readonly SitemapRange[] {
  const parts: { from: string; to: string }[] = [];
  let held = 0;
  for (let n = 0; n < 4096; n++) {
    const start = n.toString(16).padStart(3, "0");
    const more = counts.get(start) ?? 0;
    const last = parts.at(-1);
    if (last === undefined || (held > 0 && more > 0 && held + more > most)) {
      parts.push({ from: start, to: start });
      held = more;
    } else {
      last.to = start;
      held += more;
    }
  }
  return parts;
}

/** The index naming a big site's parts (S-440c): its pages' first, then its records'. */
export function sitemapIndexXml(origin: string, parts: number): string {
  const body = Array.from(
    { length: parts },
    (_, n) =>
      `<sitemap><loc>${xmlText(`${origin}/sitemap.xml?part=${String(n + 1)}`)}</loc></sitemap>\n`,
  ).join("");
  return `${SITEMAP_INDEX_PROLOGUE}\n${body}</sitemapindex>\n`;
}

/** The longest description a page gives (D-169's limit for the site's own). */
const PAGE_DESCRIPTION_LENGTH = 300;

/** A value as one line of a description: spaces collapsed, cut at a word within the limit. */
export function descriptionText(value: string, length: number = PAGE_DESCRIPTION_LENGTH): string {
  const line = value.replace(/\s+/g, " ").trim();
  const points = Array.from(line);
  if (points.length <= length) return line;
  const cut = points.slice(0, length - 1).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The site's look with the theme being tried on in its place (S-2830), with
 * the site's own color changes where words can be read with them.
 */
function triedOn(stored: PublicSiteLook): PublicSiteLook {
  const { key = "", theme } = visitorRequest()?.trying ?? {};
  if (theme === undefined) return stored;
  // A look saved from Design (its SaveLook.tsx) has the site's colors of that day in it.
  if (key.startsWith("copy-")) return { ...stored, theme, adjustments: {} };
  const [checked, own] = [validateTheme(theme), validateThemeAdjustments(stored.adjustments ?? {})];
  const fits =
    checked.ok &&
    own.ok &&
    contrastReport(effectiveTheme(checked.value, own.value).colors, checked.value.header.style)
      .problems.length === 0;
  return { ...stored, theme, adjustments: fits ? stored.adjustments : {} };
}

/** The look a site draws with: its checked theme and adjustments, or the default. */
export function lookOf(
  stored: PublicSiteLook,
  logoShown: boolean,
  now = Date.now(),
  drafts = false,
): Look {
  const logo =
    stored.logo !== null && logoShown
      ? {
          description: stored.logo.description,
          width: stored.logo.width,
          height: stored.logo.height,
          version: stored.logo.version,
        }
      : undefined;
  const menus = menusOf(stored);
  const headerFooter = headerFooterOf(stored);
  const notice = noticeOf(stored, now);
  const itemTabs = itemTabsOf(stored);
  const pageParts = pagePartsOf(stored);
  const languages = languageOfLook(stored, drafts);
  const legal = legalOf(stored, languages.language);
  const base = {
    siteName: stored.siteName,
    logo,
    ...(menus === undefined ? {} : { menus }),
    ...(headerFooter === undefined ? {} : { headerFooter }),
    ...(notice === undefined ? {} : { notice }),
    ...(itemTabs === undefined ? {} : { itemTabs }),
    ...(pageParts === undefined ? {} : { pageParts }),
    ...(legal.length === 0 ? {} : { legal }),
    ...(Object.values(stored.pageAddresses ?? {}).includes(READING_PAGE_ADDRESS)
      ? { reading: true as const }
      : {}),
    ...(stored.visitorSignIn === true ? { visitorSignIn: true as const } : {}),
    search: searchOf(stored),
    ...iconVersionOf(stored),
    // On unless the site turned it off (T-108, D-218).
    poweredBy: stored.footerCredit !== false,
    ...languages,
  };
  if (stored.theme === null) return Object.freeze({ ...DEFAULT_LOOK, ...base });
  const theme = validateTheme(stored.theme);
  const adjustments = validateThemeAdjustments(stored.adjustments ?? {});
  if (!theme.ok || !adjustments.ok) return Object.freeze({ ...DEFAULT_LOOK, ...base });
  const effective = effectiveTheme(theme.value, adjustments.value);
  // Never drawn below the contrast minimum, whatever was stored.
  if (contrastReport(effective.colors, theme.value.header.style).problems.length > 0) {
    return Object.freeze({ ...DEFAULT_LOOK, ...base });
  }
  return Object.freeze({
    ...base,
    colors: effective.colors,
    fonts: effective.fonts,
    text: theme.value.text,
    shape: theme.value.shape,
    header: theme.value.header,
    footer: theme.value.footer,
    layouts: theme.value.layouts,
  });
}

const HEX = /^#[0-9a-f]{6}$/;
const color = (value: string): string => {
  // Checked by core already; checked again here, since this goes into CSS.
  if (!HEX.test(value)) throw new Error("not a colour");
  return value;
};
/** A checked hex colour as `rgba()` at an opacity: the on-picture buttons' semi-opaque ground (S-429). */
const shade = (value: string, opacity: number): string => {
  const hex = color(value);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${String(r)},${String(g)},${String(b)},${String(opacity)})`;
};
const px = (value: number, min: number, max: number): string => {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error("not a size");
  return `${String(value)}px`;
};

/** The admin server's `lookCacheMs` (S-113): a page with its stylesheet and logo is one read of the look. */
export const PUBLIC_LOOK_CACHE_MS = 2_000;
/** The longest a look may be kept: a change always shows within this long. */
export const MAX_LOOK_CACHE_MS = 10_000;

/** The site's stylesheet, from checked values only (never text a person typed). */
/** A spacer's height for each theme spacing step, in rem before the theme's spacing scales it. */
const SPACER_REM: Readonly<Record<string, number>> = Object.freeze({
  "1": 0.25,
  "2": 0.5,
  "3": 0.75,
  "4": 1,
  "5": 1.5,
  "6": 2,
  "7": 3,
  "8": 4,
});

export function siteCss(look: Look): string {
  const c = look.colors;
  // The footer is the site's, on an exhibit's pages too (T-207h).
  const f = look.siteLook?.colors ?? c;
  const space = SPACING.get(look.shape.spacing) ?? 1;
  const unit = (n: number) => `${(n * space).toFixed(3)}rem`;
  const rule = (name: string) => RULES.get(name) ?? "none";
  const font = (name: string): string => {
    // T-081b's stacks (the bundled family first); a name outside D-132's
    // list (`constructor`) finds no text there, and nothing is written.
    const stack: unknown = fontStack(name as ThemeFont);
    if (typeof stack !== "string") throw new Error("not a font");
    return stack;
  };
  const weight = (value: number): string => {
    if (!Number.isInteger(value) || value < 100 || value > 900) throw new Error("not a weight");
    return String(value);
  };
  // In a header or footer of Blueprint's editor, its own links keep their own look (T-199e).
  const drawnHere = (part: "header" | "footer"): string =>
    look.headerFooter?.built?.blueprint?.[part] === undefined
      ? ""
      : ':not(:where([class^="bpb-"],.bpb-heading a,.bpb-text a))';
  return [
    ...fontFaces([
      ...new Set(
        [look.fonts, look.siteLook?.fonts ?? look.fonts].flatMap((f) => [
          f.heading,
          f.body,
          f.mono,
        ]),
      ),
    ]),
    ":root{color-scheme:light}",
    `html{font-size:${px(look.text.baseSize, 16, 22)}}`,
    `body{margin:0;background:${color(c.page)};color:${color(c.text)};font-family:${font(look.fonts.body)};line-height:1.6}`,
    `h1,h2,h3{color:${color(c.heading)};font-family:${font(look.fonts.heading)};font-weight:${weight(look.text.headingWeight)};text-transform:${look.text.headingCase === "uppercase" ? "uppercase" : "none"};line-height:1.25}`,
    `a{color:${color(c.link)};text-decoration:underline}`,
    `a:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    // No browser's triangle on anything that opens (John, 2026-12-24, S-983): its words are
    // underlined instead, as a link's are, but where it is drawn as a button.
    'summary{list-style:none}summary::-webkit-details-marker{display:none}summary::marker{content:""}',
    ":is(.advanced-search,.item-transcript,.page-video,.page-accordion,.page-tabs) summary,.fa-title{text-decoration:underline;text-underline-offset:0.2em}",
    `code,pre{font-family:${font(look.fonts.mono)}}`,
    `.skip{position:absolute;left:-10000px;top:0;background:${color(c.accent)};color:${color(c.onAccent)};padding:${unit(0.5)}}`,
    ".skip:focus{left:0;z-index:1}",
    // `bar` draws the header on its own colour; `plain` on the page's (S-117;
    // its text is checked on `page` for that style only); `centered` centres
    // it; `sidebar` puts it beside the content on wide screens (below).
    `.site-header{background:${look.header.style === "plain" ? "transparent" : color(c.headerBackground)};color:${color(c.headerText)};padding:${unit(1)} ${unit(1.25)};border-bottom:${rule(look.header.rule)} ${color(c.border)};display:flex;gap:${unit(1)};align-items:center;${look.header.style === "centered" ? "justify-content:center;text-align:center" : ""}}`,
    `.site-header a${drawnHere("header")}{color:${color(c.headerTitle)};text-decoration:none;font-family:${font(look.fonts.heading)};font-size:1.4rem;font-weight:${weight(look.text.headingWeight)}}`,
    ".site-logo{max-height:3.5rem;width:auto;height:auto}",
    `main{max-width:${PAGE_WIDTH};margin:0 auto;padding:${unit(2)} ${unit(1.25)}}`,
    `.panel{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1.25)}}`,
    `.muted{color:${color(c.muted)}}`,
    `.site-footer{background:${color(f.footerBackground)};color:${color(f.footerText)};border-top:${rule(look.footer.rule)} ${color(f.border)};padding:${unit(1.25)};font-size:0.9rem}`,
    `.site-footer a${drawnHere("footer")}{color:${color(f.footerText)}}`,
    ".site-header{flex-wrap:wrap}.site-header .site-blocks{flex-basis:100%}",
    `.site-blocks p{margin:${unit(0.25)} 0}`,
    // News and events lists (T-088j2).
    `.news-list{list-style:none;padding:0}.news-list li{margin:0 0 ${unit(1.25)}}.news-list h2{margin:0 0 ${unit(0.25)}}.news-list .news-picture{float:left;width:9rem;height:6rem;object-fit:cover;margin:0 1rem .5rem 0}.news-list li::after{content:"";display:block;clear:both}article>.news-picture{display:block;max-width:100%;height:auto;margin:0 0 1rem}`,
    `.pager{display:flex;gap:${unit(1.25)};margin-top:${unit(1.25)}}`,
    // The dated notice (T-088b): the text colour on the surface, a pair the contrast check holds at 4.5:1.
    `.site-notice{background:${color(c.surface)};color:${color(c.text)};border-bottom:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.highlight)};padding:${unit(0.5)} ${unit(1.25)};font-weight:600}`,
    `.site-notice p{margin:0;max-width:${PAGE_WIDTH}}`,
    `.site-header .site-blocks a{font-family:inherit;font-size:1rem;font-weight:400;text-decoration:underline}`,
    `.site-header .site-blocks h2,.site-header .site-blocks h3{color:${color(c.headerTitle)};font-size:1.1rem;margin:${unit(0.25)} 0}`,
    `.site-footer .site-blocks h2,.site-footer .site-blocks h3{color:${color(f.footerText)};font-size:1rem;margin:${unit(0.5)} 0 ${unit(0.25)}}`,
    `.page-image{margin:${unit(1.25)} 0}.page-image img{max-width:100%;height:auto}`,
    `.page-image figcaption{color:${color(c.muted)};font-size:0.9rem}.page-image figcaption :is(.bpb-caption,.bpb-source){display:block}`,
    // In the page builder the boxes are already spaced, so a picture adds none of its own; and a line
    // under its caption, such as where it is from, sits with it (S-2710).
    `.bpb-widget__inner>.page-image{margin:0}.bpb-widget:has(>.bpb-widget__inner>.page-image figcaption)+.bpb-widget-text-editor:has(.bpb-text>p:only-child>a){margin-top:calc(${unit(0.35)} - var(--bpb-widgets-space,20px))}`,
    // Pictures added to an arranged page (S-1120): nothing for a site without one.
    ...(pagePartsEngine !== undefined &&
    Object.values(look.pageParts ?? {}).some((list) => list.some((e) => "picture" in e))
      ? [pagePartsEngine.PART_PICTURE_CSS]
      : []),
    // The default home page (D-222, T-113): search hero, type tiles, picture cards.
    `.home-hero{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(2)} ${unit(1.5)};margin:0 0 ${unit(2)}}`,
    `.home-hero{text-align:center}.home-hero .home-lead{margin-left:auto;margin-right:auto}.home-search label{text-align:left}.home-hero h1{margin:0 0 ${unit(0.5)};font-size:clamp(1.8rem,4vw,2.6rem)}.home-lead{font-size:1.15rem;max-width:44rem;margin:0 0 ${unit(1.25)}}`,
    `.home-search{display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:${unit(0.75)};max-width:48rem;margin:0 auto}.home-search label{display:block;font-weight:700;margin-bottom:${unit(0.25)}}`,
    `.home-search-q{flex:1 1 26rem}.home-search input,.home-search select{width:100%;box-sizing:border-box;font:inherit;padding:${unit(0.6)} ${unit(0.75)};background:${color(c.inputBackground)};color:${color(c.text)};border:2px solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.home-search-type{flex:0 1 12rem}.home-search button{font:inherit;font-weight:700;padding:${unit(0.6)} ${unit(1.5)};background:${color(c.accent)};color:${color(c.onAccent)};border:2px solid ${color(c.accent)};border-radius:${px(look.shape.corner, 0, 12)};cursor:pointer}`,
    `.home-tries{display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1)};margin:${unit(1)} 0 0}.home-tries span{color:${color(c.muted)}}`,
    `.home-section{margin:${unit(2)} 0}.home-section-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:${unit(0.5)}}.home-section-head h2{margin:0 0 ${unit(0.75)}}`,
    `.home-tiles,.home-cards{list-style:none;margin:0;padding:0;display:grid;gap:${unit(1)}}.home-tiles{grid-template-columns:repeat(auto-fill,minmax(12rem,1fr))}.home-cards{grid-template-columns:repeat(auto-fill,minmax(11rem,1fr))}`,
    `.home-tiles a,.home-cards a{display:flex;flex-direction:column;gap:${unit(0.25)};height:100%;box-sizing:border-box;background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1)};text-decoration:none;color:${color(c.text)}}`,
    `.home-tiles a:hover,.home-cards a:hover{border-color:${color(c.link)}}.home-tile-name,.home-card-title{color:${color(c.link)};font-weight:700;text-decoration:underline}.home-tile-icon{display:block;width:3rem;height:3rem}`,
    `.home-cards a>.home-card-empty{display:flex;align-items:center;justify-content:center;padding:0;background:${color(c.page)};border-bottom:1px solid ${color(c.border)}}.home-card-empty img{width:35%;max-width:6rem;height:auto;opacity:0.85}.home-cards a{padding:0;overflow:hidden}.home-cards a>span{padding:0 ${unit(0.75)}}.home-cards a>span:last-child{padding-bottom:${unit(0.75)}}`,
    `.home-card-picture{display:block;box-sizing:border-box;width:100%;max-width:100%;aspect-ratio:4/3;object-fit:cover;background:${color(c.border)};margin-bottom:${unit(0.5)}}`,
    // Search: centered, a wide box, and the advanced search (S-193).
    `.site-search,.page-search{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:${unit(0.5)};margin:${unit(1.25)} auto}.page-search{max-width:48rem}.site-search label,.page-search label{flex-basis:100%;text-align:center;font-weight:700}`,
    `.site-search input,.page-search input{flex:1 1 26rem;min-width:0;box-sizing:border-box;font:inherit;font-size:1.1rem;padding:${unit(0.7)} ${unit(1)};background:${color(c.inputBackground)};color:${color(c.text)};border:2px solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.site-search button,.page-search button,.adv-go button{font:inherit;margin-top:0;font-weight:700;padding:${unit(0.7)} ${unit(1.5)};background:${color(c.accent)};color:${color(c.onAccent)};border:2px solid ${color(c.accent)};border-radius:${px(look.shape.corner, 0, 12)};cursor:pointer}`,
    `.search-advanced-link{text-align:center;margin:${unit(0.5)} 0 0;font-size:0.95rem}`,
    `.home-search+.advanced-search{margin-top:${unit(0.75)}}.advanced-search{margin:0 auto ${unit(1.5)};text-align:left}.page-search~.advanced-search{max-width:48rem}.advanced-search summary{text-align:center;cursor:pointer;color:${color(c.link)};font-weight:600}`,
    `.adv-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:${unit(0.25)} ${unit(1)};margin-top:${unit(0.75)};background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1)}}`,
    `.adv-field{margin:0}.adv-field label{display:block;font-weight:600;margin-bottom:${unit(0.25)}}.adv-field input,.adv-field select{width:100%;box-sizing:border-box;font:inherit;padding:${unit(0.5)} ${unit(0.6)};background:${color(c.inputBackground)};color:${color(c.text)};border:2px solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)}}.adv-go{grid-column:1/-1;text-align:center;margin:${unit(0.5)} 0 0}`,
    // The browse page's page numbers (S-193).
    `.page-numbers{margin:${unit(2)} 0 ${unit(1)}}.page-numbers ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:${unit(0.5)}}`,
    `.page-numbers a,.page-numbers span{display:inline-block;min-width:2.5rem;box-sizing:border-box;text-align:center;padding:${unit(0.4)} ${unit(0.75)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};background:${color(c.surface)}}`,
    `.page-numbers a{color:${color(c.link)};text-decoration:none;font-weight:600}.page-numbers a:hover{border-color:${color(c.link)}}.page-numbers .pn-here{background:${color(c.accent)};color:${color(c.onAccent)};border-color:${color(c.accent)};font-weight:700}.page-numbers .pn-off{color:${color(c.muted)}}.page-numbers .pn-gap{border-color:transparent;background:transparent}`,
    // A list's search or box to narrow it, and cards or a plain list (S-2480, S-2490).
    `.list-tools{display:flex;flex-wrap:wrap;gap:${unit(0.75)} ${unit(1.5)};align-items:flex-end;justify-content:space-between;margin:${unit(1)} 0 ${unit(1.25)}}.list-tools[hidden]{display:none}.list-tools form,.list-narrow{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:center;flex:1 1 20rem;max-width:36rem;margin:0}.list-tools label{flex-basis:100%;font-weight:700}.list-tools input[type=search]{flex:1 1 12rem;min-width:0;min-height:2.75rem;box-sizing:border-box;font:inherit;padding:${unit(0.4)} ${unit(0.75)};background:${color(c.inputBackground)};color:${color(c.text)};border:2px solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)}}.list-tools form button{min-height:2.75rem;margin:0}.list-said{flex-basis:100%;margin:0}.list-said:empty{display:none}`,
    `.list-views{display:flex}.list-views :is(a,button){display:inline-flex;align-items:center;box-sizing:border-box;min-height:2.75rem;margin:0 0 0 -2px;padding:0 ${unit(1)};font:inherit;font-weight:600;text-decoration:none;color:${color(c.link)};background:${color(c.surface)};border:2px solid ${color(c.link)};border-radius:0;cursor:pointer}.list-views :is([aria-current],[aria-pressed=true]){color:${color(c.surface)};background:${color(c.link)}}`,
    `.collection-cards.as-list{gap:0;grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr));column-gap:${unit(2)}}.as-list>.collection-card{background:none;border:0;border-bottom:1px solid ${color(c.border)};border-radius:0}.as-list :is(.collection-card-picture,.in-person,.collection-card-view,.collection-card-body>p){display:none}.as-list .collection-card-body{padding:${unit(0.6)} 0}.collection-card[hidden]{display:none}`,
    `.collection-cards{list-style:none;margin:0;padding:0;display:grid;gap:${unit(1.25)};grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))}`,
    `.collection-card{display:flex;flex-direction:column;overflow:hidden;background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.collection-card-picture{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:${color(c.border)}}.collection-card-empty{display:flex;align-items:center;justify-content:center;background:${color(c.page)};border-bottom:1px solid ${color(c.border)}}.collection-card-empty img{width:30%;max-width:5rem;height:auto;opacity:0.85}`,
    `.collection-card-body{display:flex;flex-direction:column;flex:1;gap:${unit(0.5)};padding:${unit(1)}}.collection-card-body p{margin:0}.collection-card-title{margin:0;font-size:1.15rem}.collection-card-body .collection-card-view{margin-top:auto;padding-top:${unit(0.5)}}`,
    `.collection-card-view a{display:inline-block;padding:${unit(0.4)} ${unit(0.9)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.link)};border-radius:${px(look.shape.corner, 0, 12)};font-weight:700;text-decoration:none}.collection-card-view a:hover{background:${color(c.link)};color:${color(c.surface)}}`,
    `.home-card-type{font-size:0.8rem;text-transform:uppercase;letter-spacing:0.04em;color:${color(c.muted)}}`,
    // The collection blocks (T-085a).
    `.page-feature{margin:${unit(1.25)} 0}.page-feature img{display:block;max-width:100%;height:auto}.page-feature figcaption{margin-top:${unit(0.5)}}`,
    `.page-feature figcaption span{display:block;color:${color(c.muted)};font-size:0.9rem}`,
    `.page-items,.page-tree,.page-facets{margin:${unit(1.25)} 0}`,
    // The theme blocks (T-086a).
    `.page-decades,.page-filmstrip,.page-departures,.page-postcard,.page-map,.page-collections,.page-institution,.page-people{margin:${unit(1.25)} 0}`,
    // A holding institution's details (S-492): label above value, in a column.
    `.people-cards{list-style:none;margin:0;padding:0;display:grid;gap:${unit(1.25)};grid-template-columns:repeat(auto-fill,minmax(12rem,1fr))}.people-cards a,.people-cards span{display:block}.people-cards img{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:cover;margin-bottom:${unit(0.5)}}.person-page>img{display:block;width:100%;max-width:20rem;height:auto}`,
    `.institution-details{margin:0;display:grid;gap:${unit(0.75)}}.institution-details dt{font-weight:600}.institution-details dd{margin:0}`,
    `.page-map svg.map{display:block;width:100%;height:auto;max-width:48rem;border:1px solid ${color(c.border)};background:${color(c.surface)}}`,
    `.page-map .pin{fill:${color(c.link)};stroke:#ffffff;stroke-width:3}.page-map .pin-approximate{fill:#ffffff;stroke:${color(c.link)};stroke-width:3;stroke-dasharray:4 3}.page-map a:focus .pin{stroke:${color(c.text)};stroke-width:5}.page-map .pin-here{fill:${color(c.accent)}}.page-map .pin-count{fill:#ffffff;font-size:13px;font-weight:700;pointer-events:none}.page-map .pin-count-dark{fill:${color(c.link)}}.page-tour .route,.page-tour .route-edge{fill:none;stroke:${color(c.link)};stroke-width:4;stroke-linejoin:round;stroke-linecap:round}.page-tour .route-edge{stroke:#ffffff;stroke-width:8}.place-map svg,.page-tour svg{overflow:hidden}@media (max-width:40rem){.page-map .pin{r:14px}.page-map .pin-here{r:18px}.page-tour .pin{r:22px}.page-tour .pin-count{font-size:23px;transform:translateY(4px)}.page-tour .route{stroke-width:7}.page-tour .route-edge{stroke-width:12}.page-tour .me{r:15px}}.page-tour .me{fill:#1a73e8;stroke:#ffffff;stroke-width:3}.tour-stops li{margin:${unit(0.5)} 0;padding-left:${unit(0.25)}}.tour-directions{display:inline-block;padding:${unit(0.5)} 0;margin-left:${unit(0.5)}}.tour-me button,.old-map-tools button{font:inherit;padding:${unit(0.5)} ${unit(1)};min-height:2.75rem}.old-map-outline{fill:${color(c.link)};fill-opacity:0.18;stroke:${color(c.link)};stroke-width:4;stroke-linejoin:round}.old-map-fade{display:flex;flex-wrap:wrap;align-items:center;gap:${unit(0.5)}}.old-map-fade label{font-weight:600;flex:1 0 100%}.old-map-fade input{flex:1 1 10rem;min-height:2.75rem}.old-map-fade output{flex:0 0 8rem}.old-map-places{margin:0}.old-map-places dt{font-weight:600}.old-map-places dd{margin:0 0 ${unit(0.75)}}.place-map svg.map{margin:0}.year-form{display:flex;flex-wrap:wrap;align-items:center;gap:${unit(0.75)};margin:${unit(1)} 0}.year-form input[type=number]{width:6rem}.year-slider{flex:1 1 14rem}.year-slider input{width:100%;min-height:2.75rem}main:has(.full-map){max-width:none}.live-pin{background:${color(c.link)};color:#ffffff;border:3px solid #ffffff}.live-pin-approximate{background:#ffffff;border:3px dashed ${color(c.link)}}.live-pin-here{background:${color(c.accent)}}.live-pin-approximate{color:${color(c.link)}}.live-route{fill:none;stroke:${color(c.link)};stroke-width:5}.live-route-edge{fill:none;stroke:#ffffff;stroke-width:9}`,
    `.decade-bar{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)}}.decade-bar li{border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.25)} ${unit(0.75)}}`,
    `.filmstrip{list-style:none;padding:0;margin:0;display:flex;gap:${unit(0.5)};overflow-x:auto}.filmstrip li{flex:0 0 10rem}.filmstrip img{display:block;width:100%;height:7rem;object-fit:cover}.filmstrip span{display:block;font-size:0.9rem}`,
    `.departures{border-collapse:collapse;width:100%}.departures th,.departures td{text-align:left;padding:${unit(0.5)};border-bottom:1px solid ${color(c.border)}}`,
    `.page-postcard{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};padding:${unit(1)};display:grid;gap:${unit(1)}}.page-postcard img{display:block;max-width:100%;height:auto}`,
    "@media (min-width:48rem){.page-postcard{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}}",
    `.postcard-message{font-style:italic;white-space:pre-line}`,
    // The page builder's own widgets (T-131n, D-513): theme values only.
    `.page-button{margin:${unit(1)} 0}.page-button a.button,.page-hero a.button{display:inline-block;padding:${unit(0.5)} ${unit(1.25)};background:${color(c.accent)};color:${color(c.onAccent)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.accent)};border-radius:${px(look.shape.corner, 0, 12)};text-decoration:none;font-weight:700}`,
    `.page-button a.button.secondary{background:transparent;color:${color(c.link)};border-color:${color(c.link)}}`,
    ...SPACER_SIZES.map((n) => `.spacer-${n}{height:${unit(SPACER_REM[n] ?? 1)}}`),
    `.page-divider{border:0;border-top:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};margin:${unit(1.5)} 0}`,
    `.page-gallery{margin:${unit(1.25)} 0}.gallery{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(12rem,1fr));gap:${unit(1)}}.gallery figure{margin:0}.gallery img{display:block;width:100%;height:auto}.gallery figcaption{color:${color(c.muted)};font-size:0.9rem}`,
    `.item-recording{margin:${unit(1)} 0}.item-recording :is(audio,video){display:block;width:100%;max-width:48rem}.item-recording video{max-height:80vh;background:#000000}.item-transcript{max-width:48rem}.item-transcript summary{cursor:pointer;font-weight:700;padding:${unit(0.5)} 0}`,
    `.page-video{margin:${unit(1.25)} 0}.page-video iframe{display:block;width:100%;aspect-ratio:16/9;border:0;margin-top:${unit(0.5)}}`,
    `.page-video summary,.page-accordion summary,.page-tabs summary{cursor:pointer;font-weight:700;padding:${unit(0.5)} 0}`,
    `.page-accordion details,.page-tabs details{border-bottom:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)}}`,
    `.page-accordion,.page-tabs{margin:${unit(1.25)} 0}`,
    `.page-icons{list-style:none;padding:0;margin:${unit(1)} 0;display:grid;gap:${unit(0.75)}}.page-icons li{display:flex;align-items:center;gap:${unit(0.75)}}.page-icons svg{flex:0 0 2.5rem;width:2.5rem;height:2.5rem}`,
    `.page-hero{position:relative;margin:${unit(1.25)} 0;display:grid}.page-hero>img{grid-area:1/1;width:100%;height:100%;min-height:16rem;object-fit:cover}`,
    // The words sit on the theme's surface colour, never straight on the picture, so they read as the theme does.
    `.page-hero .hero-words{grid-area:1/1;align-self:end;margin:${unit(1)};max-width:36rem;background:${color(c.surface)};color:${color(c.text)};padding:${unit(1)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    `.page-hero .hero-words h2{margin-top:0}`,
    // A page's popup (T-088g): a box at the foot of the window, never over the whole page.
    `.site-popup{position:fixed;inset:auto ${unit(1)} ${unit(1)} auto;max-width:min(28rem,calc(100vw - 2rem));max-height:60vh;overflow:auto;margin:0;background:${color(c.surface)};color:${color(c.text)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(1)}}`,
    `.site-popup h2{margin-top:0;font-size:1.2rem}`,
    `.site-popup .popup-note{font-size:0.85rem;margin:${unit(0.75)} 0}`,
    `.site-popup form{margin:0}`,
    `.site-popup button{font:inherit;padding:${unit(0.5)} ${unit(1)};background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};cursor:pointer}`,
    // Exhibits (T-088i1).
    // An exhibit's items from the organization's other sites (T-207j).
    `.from-site{display:block;font-size:0.9rem}.from-sites{margin:${unit(1.5)} 0}`,
    `.exhibit-of{color:${color(c.muted)}}.exhibit-menu,.exhibit-pager{margin:${unit(1.5)} 0}`,
    // Its photos open full screen (S-2430), and its links to records show a card first (S-2440).
    `.photo-larger{position:relative;display:block;width:fit-content;max-width:100%}.photo-larger img{cursor:zoom-in}.photo-larger-button{position:absolute;top:0.5rem;right:0.5rem;display:grid;place-items:center;width:2.75rem;height:2.75rem;margin:0;padding:0;border:2px solid ${color(c.link)};border-radius:50%;background:${color(c.surface)};color:${color(c.link)};cursor:zoom-in}.photo-larger-button::before{content:"";width:0.95rem;height:0.95rem;box-sizing:border-box;background:linear-gradient(currentColor,currentColor) 0 0/0.5rem 2px,linear-gradient(currentColor,currentColor) 0 0/2px 0.5rem,linear-gradient(currentColor,currentColor) 100% 100%/0.5rem 2px,linear-gradient(currentColor,currentColor) 100% 100%/2px 0.5rem;background-repeat:no-repeat}.photo-larger-button[aria-busy]{opacity:0.6}`,
    `.link-card{position:fixed;z-index:30;box-sizing:border-box;width:20rem;max-width:calc(100vw - 1rem);max-height:80vh;overflow:auto;background:${color(c.surface)};color:${color(c.text)};border:1px solid ${color(c.border)};border-radius:${px(Math.max(look.shape.corner, 4), 0, 12)};font-size:0.95rem;line-height:1.45}.link-card[hidden]{display:none}.link-card>img{display:block;width:100%;height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;aspect-ratio:3/2;object-fit:cover}.link-card-words{padding:${unit(0.75)} ${unit(1)} 0}.link-card-words p{margin:0 0 ${unit(0.35)}}.link-card-kind{font-size:0.85rem;color:${color(c.muted)}}.link-card-name{font-weight:700;color:${color(c.heading)}}.link-card-row{display:flex;gap:${unit(0.5)};padding:${unit(0.5)} ${unit(1)} ${unit(1)}}.link-card-open,.link-card .link-card-close{display:inline-flex;align-items:center;box-sizing:border-box;min-height:2.75rem;margin:0;padding:0 ${unit(1.25)};border:2px solid ${color(c.accent)};border-radius:${px(look.shape.corner, 0, 12)};background:${color(c.accent)};color:${color(c.onAccent)};font:inherit;font-weight:700;text-decoration:none;cursor:pointer}.link-card .link-card-close{border-color:${color(c.link)};background:${color(c.surface)};color:${color(c.link)}}@media (hover:hover){.link-card .link-card-close{display:none}}@media (max-width:30rem){.link-card{left:0.5rem!important;right:0.5rem;top:auto!important;bottom:0.5rem;width:auto}}`,
    // The list of its pages (S-2420), and each picture with the words beside it (S-2410), in a box.
    `.exhibit-menu,.bpb-boxed>.bpb-container,.bpb-boxed>.bpb-con__inner{box-sizing:border-box;background:${color(c.surface)};color:${color(c.text)};border:1px solid ${color(c.border)};border-radius:${px(Math.max(look.shape.corner, 4), 0, 12)};padding:clamp(1rem,3vw,1.75rem)}.exhibit-menu>h2:first-child{margin-top:0}.exhibit-menu>:last-child{margin-bottom:0}.bpb-boxed .exhibit-menu{margin:0;padding:0;border:0;background:none}`,
    // Its pages by chapter (S-2300): side by side with room, each opened at a tap
    // without. A browser that can't show a closed one's pages keeps the taps.
    `.exhibit-chapters{display:grid;gap:0 ${unit(2)}}.exhibit-chapters h3{display:none;margin:${unit(0.75)} 0 0}.exhibit-chapters summary{box-sizing:border-box;min-height:44px;padding:${unit(0.6)} 0;border-top:1px solid ${color(c.border)};font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:space-between}.exhibit-chapters summary::after{content:"";flex:none;width:0.45em;height:0.45em;margin:0 0.4em 0.2em;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}.exhibit-chapters [open]>summary::after{transform:rotate(225deg);margin-bottom:-0.2em}.exhibit-chapters summary:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}.exhibit-chapters ul{list-style:none;margin:0 0 ${unit(1)};padding:0}.exhibit-chapters li{margin:0}.exhibit-chapters li a{display:inline-block;padding:${unit(0.35)} 0}`,
    "@media (min-width:48rem){.exhibit-chapters{grid-template-columns:repeat(auto-fit,minmax(max(13rem,28%),1fr))}}",
    "@supports selector(::details-content){@media (min-width:48rem){.exhibit-chapters h3{display:block}.exhibit-chapters li a{padding:0.05rem 0}.exhibit-chapters ul{margin-bottom:0.5rem}.exhibit-chapters summary{display:none}.exhibit-chapters details::details-content{content-visibility:visible;display:block}}}",
    // Its pages' Previous and Next, as buttons (S-1300): the last is always the
    // way on, so it is the filled one. Each colour pair is one a theme is checked for.
    `.exhibit-pager{display:flex;justify-content:space-between;gap:${unit(1)}}.exhibit-pager a{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:44px;max-width:calc(50% - ${unit(0.5)});padding:${unit(0.5)} ${unit(1.25)};border:2px solid ${color(c.link)};border-radius:${px(look.shape.corner, 0, 12)};color:${color(c.link)};font-weight:700;text-align:center;text-decoration:none;overflow-wrap:anywhere}`,
    `.exhibit-pager a:last-child{margin-inline-start:auto;background:${color(c.accent)};color:${color(c.onAccent)};border-color:${color(c.accent)}}.exhibit-pager a:hover{text-decoration:underline}`,
    // Drawn among the page's own boxes (S-2730), where links have the text's colour.
    `.bpb nav.exhibit-pager a:not(.bpb-button){color:${color(c.link)}}.bpb nav.exhibit-pager a:not(.bpb-button):last-child{color:${color(c.onAccent)}}.bpb-boxed+.bpb-boxed>:is(.bpb-container,.bpb-con__inner){margin-top:${unit(0.75)}}`,
    "@media (max-width:47.99rem){.exhibit-pager{flex-direction:column}.exhibit-pager a:nth-child(n){max-width:none;margin:0}}",
    // The item page (T-080b): side by side on wide screens, stacked otherwise.
    `.item-body{display:grid;gap:${unit(1.5)}}`,
    "@media (min-width:48rem){.layout-side .item-body{grid-template-columns:minmax(0,2fr) minmax(0,1fr)}}",
    `dl.fields{margin:0}dl.fields dt{font-weight:700;margin-top:${unit(0.75)}}dl.fields dd{margin:0}`,
    `.files{padding-left:${unit(1.25)}}`,
    // The item page's images and their deep zoom (T-058d, D-163).
    `.item-images{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:${unit(1.5)};margin-bottom:${unit(1.5)}}`,
    // The picture is a plain image first, with one toolbar under it (S-429;
    // John, 2026-12-09: phone option B's controls): Previous, "1 of 2" and
    // Next on the left, Zoom on the right.
    `figure.zoom{margin:0;min-width:0;width:fit-content;max-width:100%;border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};background:${color(c.surface)};box-sizing:border-box}figure.zoom:has(.zooming){width:100%}`,
    ".zoom-stage{position:relative;display:block;width:fit-content;max-width:100%;min-width:0;line-height:0}.zoom-stage.zooming{width:100%}",
    ".zoom-stage>img.zoom-picture{display:block;max-width:100%;height:auto}.zoom-stage.opens>.zoom-picture{cursor:zoom-in}",
    // A picture drawn adjusted (S-437b4) is sized as the picture is.
    ".zoom-stage>svg.zoom-picture{display:block;max-width:100%;height:auto}.gallery-thumbs svg{width:auto;height:3rem;max-width:6rem}",
    // "Who's in this photo"'s outline (T-195b): placed by /site/tags.js.
    `.tag-outline{position:absolute;box-sizing:border-box;border:3px solid ${color(c.accent)};outline:2px solid ${color(c.surface)};pointer-events:none}.zooming .tag-outline{display:none}`,
    `.photo-tags ul{margin:0;padding-left:1.2em}.photo-tags li[data-file]{cursor:default}.photo-tags li[data-file]:focus-visible{outline:2px solid ${color(c.accent)}}`,
    // Words looked for on the pictures (T-157c): the same outline, by /site/tags.js.
    `.word-find{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:end;margin:0 0 ${unit(1)}}.word-hits{margin:0 0 ${unit(1)};padding-left:1.4em}.word-hits li[data-file]{cursor:default}.word-hits li[data-file]:focus-visible{outline:2px solid ${color(c.accent)}}`,
    // The book view (T-157d): two pages side by side, one under the other on a narrow screen.
    `.book-link{margin:${unit(0.5)} 0 0}.item-book{display:grid;gap:${unit(1)}}.book-nav{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:center}.book-nav .pic-btn{display:inline-flex;align-items:center;gap:4px;width:auto;padding:0 8px}.book-go{display:flex;gap:${unit(0.5)};align-items:end;margin-left:auto}.book-go input{width:5em}`,
    // A newspaper title's years and a year's issues (T-118).
    `.issue-years,.issue-days{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1)}}.issue-years li{display:flex;flex-direction:column}`,
    ".book-spread{display:flex;gap:4px;justify-content:center;align-items:flex-start}.book-spread figure.book-page{flex:0 1 auto;max-width:50%}.book-spread figure.book-page:only-child{max-width:100%}.book-page figcaption{text-align:center;line-height:normal;padding:4px}",
    "@media (max-width:40em){.book-spread{flex-direction:column;align-items:center}.book-spread figure.book-page{max-width:100%}}",
    `.book-thumbs{display:flex;flex-wrap:wrap;gap:4px;list-style:none;margin:0;padding:0}.book-thumbs img{display:block;height:4rem;width:auto}.book-thumbs a{display:block;border:2px solid transparent;min-width:2rem;min-height:2rem;text-align:center}.book-thumbs a[aria-current]{border-color:${color(c.accent)}}`,
    `.pic-bar{display:flex;align-items:center;justify-content:space-between;gap:${unit(0.5)};min-height:44px;padding:4px 6px;border-top:1px solid ${color(c.border)}}`,
    ".pic-steps{display:flex;align-items:center;gap:4px}",
    ".pic-bar:not(:has(.pic-steps,.pic-btn:not([hidden]))){display:none}",
    ".pic-actions{display:flex;gap:4px;margin-left:auto}figure.zoom:has(.zooming) .pic-actions{visibility:hidden}figure.zoom:has(.zooming) .pic-bar:not(:has(.pic-steps)){display:none}",
    `.pic-btn{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:none;color:${color(c.heading)};cursor:pointer;text-decoration:none;line-height:0}`,
    `.pic-btn:hover{background:${shade(c.heading, 0.1)}}`,
    ".pic-btn[hidden]{display:none}",
    ".pic-btn:disabled{opacity:.45;cursor:default}",
    `.pic-btn:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    ".pic-btn svg{display:block;width:22px;height:22px}",
    ".pic-count{min-width:44px;text-align:center;font-size:0.9rem}",
    // Deep zoom is a view over the picture, shown only once its own picture has drawn.
    `.zoom-view{display:none;position:relative;overflow:hidden;width:100%;height:min(70vh,40rem);background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};box-sizing:border-box;touch-action:pan-y;cursor:grab;user-select:none;line-height:normal}`,
    ".zoom-view.zoomed{touch-action:none}",
    `.zoom-view:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    ".zoom-stage.zooming>img.zoom-picture,.zoom-stage.zooming .pic-actions{display:none}.zoom-stage.zooming .zoom-view{display:block}",
    ".zoom-under,.zoom-tile{position:absolute;max-width:none;pointer-events:none}",
    ".zoom-layer,.zoom-turn{position:absolute;inset:0}",
    ".zoom-tools{position:absolute;right:8px;bottom:8px;z-index:3;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}",
    "@media (prefers-reduced-motion:no-preference){.zoom-tile{transition:opacity .15s}}",
    // The larger picture (S-625), /site/zoom.js's dialog, the same everywhere: the whole window, dark behind
    // the picture, with its story beside it (S-2740, John's choice C).
    `.zoom-overlay{box-sizing:border-box;position:fixed;inset:0;margin:0;padding:0;overflow:hidden;max-width:none;max-height:none;width:100vw;height:100vh;height:100dvh;border:0;border-radius:0;background:#111312}.zoom-overlay[open]{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr) 23rem}.overlay-bar{position:absolute;z-index:4;top:${unit(1)};right:${unit(1)};padding:0;border:0}html:has(.zoom-overlay[open]){overflow:hidden}.overlay-stage{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;min-height:0;overflow:hidden;background:#111312}.overlay-stage>.overlay-plain{width:100%;height:100%;object-fit:contain}.overlay-stage[aria-busy]{opacity:.5}.overlay-stage>.zoom-view{display:block;height:100%;border:0;border-radius:0;background:#111312}`,
    `.overlay-bar .overlay-close,.story-steps button{display:inline-flex;align-items:center;justify-content:center;gap:0.4rem;box-sizing:border-box;width:auto;min-height:2.75rem;margin:0;padding:0 ${unit(1)};border:2px solid ${color(c.link)};border-radius:${px(look.shape.corner, 0, 12)};background:${color(c.surface)};color:${color(c.link)};font:inherit;font-weight:700;line-height:1.2;cursor:pointer}.story-steps svg{width:20px;height:20px}.story-steps .story-next{border-color:${color(c.accent)};background:${color(c.accent)};color:${color(c.onAccent)}}`,
    `.overlay-story{box-sizing:border-box;display:flex;flex-direction:column;gap:${unit(0.75)};min-width:0;overflow:auto;padding:5rem ${unit(1.5)} ${unit(1.5)};background:${color(c.surface)};color:${color(c.text)}}.story-words{margin-bottom:auto;overflow-wrap:anywhere}.story-words h2{margin:0 0 ${unit(0.75)};font-size:1.5rem;line-height:1.25;color:${color(c.heading)}}.story-words p{margin:0 0 ${unit(0.75)}}.overlay-count{margin:0;font-weight:700}.story-thumbs{position:relative;flex:none;display:flex;gap:${unit(0.5)};list-style:none;margin:0;padding:3px;overflow-x:auto}.story-thumbs li{flex:none;margin:0}.story-thumbs button{display:block;width:5.25rem;height:3.9rem;margin:0;padding:0;border:3px solid transparent;border-radius:4px;overflow:hidden;background:none;cursor:pointer}.story-thumbs button[aria-current=true]{border-color:${color(c.link)}}.story-thumbs :is(img,svg){display:block;width:100%;height:100%;object-fit:cover}.story-steps{flex:none;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:${unit(0.5)}}.overlay-story :is(button,a,input):focus-visible{outline:3px solid ${color(c.link)};outline-offset:2px}.story-thumbs button:focus-visible{outline-offset:0}`,
    // Turning it to look (S-2790): three buttons, an angle by hand, and back again.
    `.story-turn{flex:none;display:flex;flex-direction:column;gap:${unit(0.5)};padding:${unit(0.75)};border:1px solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)}}.story-turn p{margin:0;font-size:0.85rem}.turn-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:${unit(0.5)}}.story-turn button{box-sizing:border-box;min-height:2.75rem;margin:0;padding:0.35rem;border:1px solid ${color(c.link)};border-radius:${px(look.shape.corner, 0, 12)};background:${color(c.surface)};color:${color(c.link)};font:inherit;font-size:0.85rem;font-weight:700;line-height:1.2;cursor:pointer}.turn-steps button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0.2rem}.turn-hand{display:grid;grid-template-columns:1fr auto;font-size:0.9rem;font-weight:700}.turn-hand input{grid-column:1/-1;width:100%;min-height:2.75rem;margin:0;accent-color:${color(c.link)}}`,
    `.overlay-stage .zoom-tools{right:auto;left:50%;transform:translateX(-50%);bottom:${unit(1)};flex-wrap:nowrap;align-items:center;gap:0;padding:4px;border-radius:2rem;background:#2a2e2c;color:#ffffff}.overlay-stage .zoom-tools .pic-btn{margin:0;border:0;background:none;color:#ffffff}.overlay-stage .zoom-tools .pic-btn:hover{background:#474d4a}.overlay-stage .zoom-tools .pic-btn:focus-visible,.overlay-stage .zoom-view:focus-visible{outline:3px solid #ffffff;outline-offset:-3px}.zoom-percent{min-width:3.75rem;text-align:center;font-weight:700}`,
    `@media (max-width:48rem) and (min-height:32rem){.zoom-overlay[open]{grid-template:minmax(0,1fr) auto/minmax(0,1fr)}.overlay-story{max-height:52dvh;padding:${unit(1)};border-radius:1rem 1rem 0 0}.story-words{margin:0}.story-words h2{font-size:1.25rem;margin-bottom:${unit(0.35)}}.story-turn{gap:${unit(0.25)};padding:${unit(0.5)}}.story-turn p{display:none}.turn-steps button{flex-direction:row}.story-thumbs{order:1}}@media (max-height:32rem){.zoom-overlay[open]{grid-template-columns:minmax(0,1fr) 17rem}}`,
    // Several pictures in one viewer (John, 2026-12-07): small pictures in one scrolling row.
    `.gallery-pager{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:${unit(0.5)}}.gallery-pager[hidden]{display:none}`,
    `.gallery-thumbs{list-style:none;margin:0;padding:0;display:flex;flex-wrap:nowrap;gap:${unit(0.5)};overflow-x:auto;justify-content:flex-start;min-width:0}.gallery-thumbs li{flex:none}.gallery-thumbs button{padding:2px;border:2px solid transparent;background:none;cursor:pointer;line-height:0}.gallery-thumbs button[aria-current=true]{border-color:${color(c.accent)}}.gallery-thumbs img{width:auto;height:3rem;max-width:6rem;object-fit:cover}`,
    // "Available to view in person" (T-132c, D-404): its own look is /site/in-person.css.
    `.home-cards a>.in-person,.collection-card>.in-person{margin-bottom:${unit(0.5)};padding:0}`,
    // An embed page (T-167, D-493): the site's look in another website's frame, no header or footer.
    `body.embed{margin:0;padding:${unit(1)}}body.embed main{max-width:none;margin:0;padding:0}.embed-search{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:end;margin-bottom:${unit(1)}}.embed-item{display:grid;gap:${unit(1)};grid-template-columns:repeat(auto-fit,minmax(14rem,1fr))}.embed-item img{max-width:100%;height:auto}.embed-from{margin-top:${unit(1)};font-size:0.9em}`,
    `.zoom-view{position:relative;overflow:hidden;width:100%;height:min(70vh,40rem);background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};touch-action:pan-y;cursor:grab;user-select:none}`,
    ".zoom-view.zoomed{touch-action:none}",
    `.zoom-view:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    ".zoom-under,.zoom-tile{position:absolute;max-width:none;pointer-events:none}",
    ".zoom-layer{position:absolute;inset:0}",
    `.zoom-tools{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:center;margin-top:${unit(0.5)}}`,
    "@media (prefers-reduced-motion:no-preference){.zoom-tile{transition:opacity .15s}}",
    // Contents of an archival unit (T-080c): a list, a grid or a tree.
    `.contents.grid{list-style:none;padding:0;display:grid;gap:${unit(0.75)};grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))}`,
    `.contents.grid li{background:${color(c.surface)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.75)}}`,
    // S-428: contents entries as a list without bullets, each set off by a rule.
    `ul.contents:not(.grid){list-style:none;padding:0;margin:0}ul.contents:not(.grid)>li{padding:${unit(0.75)} 0;border-top:1px solid ${color(c.border)}}.part-entry-body a{overflow-wrap:anywhere}.description-facts{margin-top:${unit(1)}}`,
    // A part as a catalogue entry (S-427): thumbnail left, text right, wrapping when narrow.
    // A finding aid (S-432): series folded to one line each, compact rows inside.
    `.fa-tree,.fa-rows{list-style:none;margin:0;padding:0}.fa-tree>li{border-top:1px solid ${color(c.border)}}.fa-tree>li:last-child{border-bottom:1px solid ${color(c.border)}}.fa-leaf{padding:${unit(0.5)} 0}`,
    `.fa-series>summary{cursor:pointer;padding:${unit(0.75)} 0;min-height:44px;box-sizing:border-box}.fa-series>summary:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}.fa-title{font-weight:700;color:${color(c.heading)}}.fa-facts{display:block;font-size:0.9rem}`,
    `.fa-body{padding:0 0 ${unit(0.75)} 1.1rem}.fa-open{margin:0 0 ${unit(0.5)}}.fa-rows>li{padding:${unit(0.35)} 0;border-top:1px dotted ${color(c.border)}}.fa-rows .fa-rows{padding-left:${unit(1)}}.fa-rows a,.fa-leaf a{overflow-wrap:anywhere}.fa-more{margin:${unit(0.5)} 0 0;font-weight:600}`,
    `.part-entry{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:flex-start}.part-entry-picture{flex:0 0 auto;width:4.5rem;height:4.5rem;object-fit:cover;background:${color(c.border)}}.part-entry-body{flex:1 1 12rem;min-width:0}.part-entry-facts,.part-entry-count{display:block;font-size:0.9rem}`,
    `.pager{display:flex;gap:${unit(1)};margin-top:${unit(1)}}`,
    `.browse{padding-left:${unit(1.25)}}`,
    `label{display:block;font-weight:600;margin-bottom:${unit(0.25)}}`,
    `input[type=password]{font:inherit;color:${color(c.text)};background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)};width:100%;max-width:24rem;box-sizing:border-box}`,
    `input:focus-visible,button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `input[aria-invalid=true]{border-color:${color(c.highlight)};border-width:2px}`,
    `button{font:inherit;font-weight:600;color:${color(c.onAccent)};background:${color(c.accent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)} ${unit(1.25)};margin-top:${unit(0.75)};cursor:pointer}`,
    `.error{color:${color(c.highlight)};font-weight:600}`,
    `.site-nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1.25)}}`,
    `.site-header .site-nav :is(a,summary){font-family:${font(look.fonts.heading)};font-size:1rem;font-weight:400;text-transform:${look.text.navigationCase === "uppercase" ? "uppercase" : "none"};text-decoration:none}`,
    // No line under the menu's names (John, 2026-12-26, S-2100) but where they are pointed at or tabbed to.
    ".site-header .site-nav summary{text-decoration:none}.site-header .site-nav :is(a,summary):is(:hover,:focus-visible){text-decoration:underline;text-underline-offset:0.2em}",
    `.site-footer .site-nav{margin-bottom:${unit(0.75)}}`,
    // Drop-downs in the main menu (T-131v, D-516): a details opened by click, tap or keys; on
    // wide screens a panel under its heading, also opened on hover where details content can be
    // shown by CSS; in the phone's menu a list under its heading.
    `.site-nav .has-sub{position:relative}.site-nav summary{cursor:pointer;min-height:24px;text-decoration:underline;text-underline-offset:0.2em}.site-nav summary:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `.site-nav .sub-menu{display:flex;flex-direction:column;gap:${unit(0.4)};padding:${unit(0.5)} 0 0 ${unit(1)}}`,
    `@media (min-width:48rem){.site-nav .sub-menu{position:absolute;top:100%;left:0;z-index:20;min-width:14rem;padding:${unit(0.75)};background:${color(c.headerBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.border)};border-radius:${px(look.shape.corner, 0, 12)}}.site-footer .site-nav .sub-menu{position:static;background:none;border:0}}`,
    // One that would run off the screen's right edge opens to the left instead (S-2600), placed
    // by its heading against the screen; its room below is made ample, so only its width decides.
    // Not in a menu the page builder scales or turns: that is its own frame, not
    // the screen; nor in a side header, whose menu has the page beside it.
    ...(look.header.style === "sidebar"
      ? []
      : [
          "@supports (anchor-scope:--a) and (position-try-fallbacks:flip-inline){@media (min-width:48rem){.site-header .site-nav:where(:not(.bpb-has-transform *)) .has-sub{position:static;anchor-name:--sub;anchor-scope:--sub}.site-header .site-nav:where(:not(.bpb-has-transform *)) .sub-menu{position:fixed;position-anchor:--sub;top:anchor(bottom);bottom:-200vh;left:anchor(left);align-self:start;max-width:22rem;position-try-fallbacks:flip-inline}}}",
        ]),
    "@media (hover:hover) and (min-width:48rem){.site-header .site-nav .has-sub:hover details::details-content{content-visibility:visible;display:block}}",
    `.site-footer .site-legal ul{gap:${unit(0.25)} ${unit(1)};font-size:0.85rem}`,
    `.site-footer .reading-link{font-size:0.85rem}.item-reading-link{margin:${unit(1.5)} 0}`,
    // "Powered by Oculus" (T-108): the footer's own colours, like the legal links.
    // The last line: the site's name and the credit side by side (S-2700).
    `.footer-end{display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:${unit(0.25)} ${unit(1)};margin-top:${unit(1)};padding-top:${unit(1)};border-top:1px solid ${color(f.border)};font-size:0.85rem}.site-footer .footer-end p{margin:0}`,
    `.site-footer .powered-by{border-left:1px solid;padding-left:${unit(1)}}`,
    `.page-links{padding-left:1.25rem}`,
    // The edit bar (T-087a, D-166): the skip link's checked pair of colours.
    `.editor-bar{background:${color(c.accent)};color:${color(c.onAccent)};display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1.25)};align-items:center;padding:${unit(0.5)} ${unit(1.25)}}`,
    ".editor-bar p,.editor-bar form{margin:0}",
    `.editor-bar a,.editor-bar button{color:${color(c.onAccent)};text-decoration:underline;font:inherit}`,
    `.editor-bar button{background:transparent;border:1px solid ${color(c.onAccent)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.125)} ${unit(0.5)};cursor:pointer}`,
    `.editor-bar a:focus-visible,.editor-bar button:focus-visible{outline:3px solid ${color(c.onAccent)};outline-offset:2px}`,
    // Forms on a site's pages (T-088h2): the theme's checked input colours.
    // Other people's descriptions of an item (T-174), side by side where there is room.
    `.voices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:${unit(1)};align-items:start;margin-bottom:${unit(1.5)}}.voice h3{margin-top:0}.voice{overflow-wrap:anywhere}`,
    `.site-form{margin:${unit(1.25)} 0}.form-field{margin:0 0 ${unit(1)}}`,
    `.form-field label{display:block;font-weight:700;margin-bottom:${unit(0.25)}}`,
    `.form-field input,.form-field textarea{box-sizing:border-box;width:100%;max-width:40rem;font:inherit;color:${color(c.text)};background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)}}`,
    `.form-field input:focus-visible,.form-field textarea:focus-visible,.site-form button:focus-visible{outline:3px solid ${color(c.accent)};outline-offset:2px}`,
    `.site-form button{font:inherit;background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)};padding:${unit(0.5)} ${unit(1.25)};cursor:pointer}`,
    `.problem{font-weight:700;border-left:4px solid ${color(c.accent)};padding-left:${unit(0.5)};margin:${unit(0.25)} 0}`,
    ".trap{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}",
    // The item message form's choices (T-196a), and its link on an item's page.
    `.site-form fieldset{border:0;padding:0}.site-form legend{font-weight:700;margin-bottom:${unit(0.25)}}.site-form .choice{display:block;font-weight:400;margin:${unit(0.25)} 0}`,
    `.item-message-link{margin:${unit(1.5)} 0}`,
    // Volunteer transcription (T-140c): the page beside its form, side by side when there is room.
    `.transcribe-link{margin:${unit(1.5)} 0 0}.transcribe-progress progress{width:100%;max-width:40rem;height:${unit(0.75)}}`,
    `.transcribe{display:grid;gap:${unit(1.25)}}@media (min-width:60rem){.transcribe{grid-template-columns:1fr 1fr;align-items:start}}`,
    `.transcribe-image img{max-width:100%;height:auto;border:1px solid ${color(c.border)}}.transcribe-form textarea{min-height:24rem}`,
    `.transcribe-table input{min-width:7rem;max-width:none}.transcribe-pages li{margin:${unit(0.25)} 0}`,
    // A site's dictionary (T-175b): the A to Z, then the words by language.
    `.dictionary-letters{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)}}.dictionary-letters a[aria-current]{font-weight:700}.dictionary-list{list-style:none;padding:0;display:grid;gap:${unit(1)}}.dictionary-entry{border-bottom:1px solid ${color(c.border)};padding-bottom:${unit(0.75)}}.dictionary-entry h3{margin:0 0 ${unit(0.25)}}`,
    // A site's Books page (T-149e2): the search box, then one card a book.
    `.book-search{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:end;margin:${unit(1)} 0}.book-search label{flex-basis:100%;font-weight:700}`,
    ".subject-list{columns:16rem;padding-left:1.25rem}.subject-list li{break-inside:avoid;margin:0 0 0.35rem}",
    `.book-list{list-style:none;padding:0;display:grid;gap:${unit(1)}}.book-card{border-bottom:1px solid ${color(c.border)};padding-bottom:${unit(0.75)}}.book-card h2{margin:0 0 ${unit(0.25)}}.book-card dl{display:grid;grid-template-columns:max-content 1fr;gap:0 ${unit(0.75)};margin:${unit(0.25)} 0 0}.book-card dt{font-weight:700}`,
    // The deed of gift form (T-067c1): fields, problems beside them, and the honeypot out of sight.
    `.field{margin:${unit(1)} 0}.field label,.field legend{display:block;font-weight:700}`,
    `.field input[type=text],.field input[type=email],.field input[type=tel],.field input[type=date],.field textarea,.items input{width:100%;max-width:40rem;box-sizing:border-box;padding:${unit(0.4)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};background:${color(c.inputBackground)};color:${color(c.text)};border-radius:${px(look.shape.corner, 0, 12)}}`,
    // The signature pad (T-067c2a): as wide as the fields, never wider than the screen; drawing doesn't scroll.
    `.sign-pad{display:block;width:100%;max-width:40rem;height:auto;aspect-ratio:10/3;box-sizing:border-box;touch-action:none;background:${color(c.inputBackground)};border:${px(look.shape.borderWidth, 1, 4)} solid ${color(c.inputBorder)};border-radius:${px(look.shape.corner, 0, 12)};margin:${unit(0.5)} 0}`,
    // Steps and the language choice (T-067c2b).
    `.step{margin:${unit(1)} 0}.step-count{font-weight:700}.step-nav{display:flex;gap:${unit(0.75)};margin-top:${unit(1)}}`,
    `.languages ul{list-style:none;margin:0 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(1)}}.languages [aria-current]{font-weight:700;text-decoration:none}`,
    "[hidden]{display:none!important}",
    // The home page banner of falling icons (John, 2026-12-07).
    homeBannerCss(),
    headerBandCss(look),
    secondaryMenuCss(look),
    stayingMenuCss(look),
    // An exhibit's link back to the main site, on a line of its own above its name (T-207c).
    ...(look.exhibit === undefined
      ? []
      : [
          `.site-header>.site-link{flex-basis:100%;grid-column:1/-1}.site-header a.site-link{color:${color(c.headerText)};padding:${unit(0.25)} 0}`,
        ]),
    // Files sent with the form (T-067c2c2).
    `.files input[type=file]{display:block;margin:${unit(0.5)} 0}.file-list{margin:${unit(0.5)} 0;padding-left:${unit(1.25)}}.file-list button{margin-left:${unit(0.5)};padding:${unit(0.2)} ${unit(0.6)}}.file-status{min-height:1.6em}`,
    // Focus rings where the page colours aren't behind them (S-113): `accent`
    // is never checked against the header or the footer, so a theme whose
    // header is its accent colour hid the ring (WCAG 2.4.7, 1.4.11). Each is
    // drawn in the text colour D-132's pairs already check on that ground.
    // On the page and on panels the ring is the text colour (T-077a): checked
    // at 4.5:1 on both and on a box's own background, where `accent` (a
    // brand's colour, often bright) is checked against none of them.
    `a:focus-visible,input:focus-visible,button:focus-visible{outline-color:${color(c.text)}}`,
    `.site-header a:focus-visible{outline-color:${color(c.headerTitle)}}`,
    // The sidebar header (S-117): a column beside the content from 48rem up.
    // The page's order is unchanged (header, main, footer), so keyboards and
    // screen readers read it as a bar would be read; only the grid moves it
    // (on `.site-shell`, which holds the three; the notice and the edit bar
    // stay above it, full width). Below 48rem it stays the bar above.
    ...(look.header.style === "sidebar"
      ? [
          `@media (min-width:48rem){body.header-sidebar .site-shell{display:grid;min-height:100vh;grid-template-columns:16rem minmax(0,1fr);grid-template-rows:1fr auto;grid-template-areas:"header main" "header footer"}.header-sidebar .site-header{grid-area:header;flex-direction:column;align-items:flex-start;align-self:stretch;border-bottom:0;border-right:${rule(look.header.rule)} ${color(c.border)}}.header-sidebar main{grid-area:main;width:100%;box-sizing:border-box}.header-sidebar .site-footer{grid-area:footer}}`,
        ]
      : []),
    `.site-footer a:focus-visible{outline-color:${color(f.footerText)}}`,
    // The main menu and the footer centred, for every site (John, 2026-12-07;
    // the default layout, not one site's setting). Bar and plain headers keep
    // the name on the left and centre the menu across the page from 48rem up
    // (a three-column grid); below that, name and menu stack, both centred.
    // The sidebar header keeps its column; the centred style already centres.
    `.site-brand{display:flex;align-items:center;gap:${unit(0.75)}}`,
    look.header.style === "sidebar"
      ? ".site-footer .site-nav ul{justify-content:center}"
      : ".site-nav ul{justify-content:center}",
    ".site-footer{text-align:center}.site-footer .site-blocks{margin-left:auto;margin-right:auto}",
    "@media (max-width:47.99rem){.site-header{justify-content:center;text-align:center}.site-header .site-nav{flex-basis:100%}.site-header .site-nav ul{justify-content:center}}",
    ...(look.header.style === "bar" || look.header.style === "plain"
      ? [
          "@media (min-width:48rem){.site-header{display:grid;grid-template-columns:1fr auto 1fr;align-items:center}.site-header .site-brand{grid-column:1;justify-self:start}.site-header .site-nav{grid-column:2}.site-header .site-blocks{grid-column:1/-1}}",
        ]
      : []),
    // The phone menu (S-437): below 48rem the main menu folds behind a
    // "Menu" button beside the site's name and opens as a list.
    ".menu-toggle,.menu-button{display:none}",
    `@media (max-width:47.99rem){.site-header{position:relative;flex-wrap:wrap;justify-content:space-between;text-align:left}.menu-toggle{display:block;position:absolute;width:1px;height:1px;margin:0;opacity:0;pointer-events:none}.menu-button{display:inline-flex;align-items:center;gap:${unit(0.4)};min-height:44px;padding:0 ${unit(0.75)};margin-left:auto;border:1px solid currentColor;border-radius:${px(look.shape.corner, 0, 12)};color:${color(c.headerText)};font-weight:700;cursor:pointer;user-select:none}.menu-button svg{display:block}.menu-toggle:focus-visible+.menu-button{outline:3px solid ${color(c.accent)};outline-offset:2px}.site-header .site-nav{display:none;flex-basis:100%;text-align:left}.site-header .nav-always .site-nav{display:block}.menu-toggle:checked~.site-nav{display:block}.site-header .site-nav ul{flex-direction:column;flex-wrap:nowrap;gap:0;justify-content:flex-start}.site-header .site-nav a{display:block;padding:${unit(0.7)} 0;border-top:1px solid ${color(c.border)}}}`,
    // The search's two views, fine-tuning, chips and help notes (S-203), and the item page's facts and tabs (S-204).
    ...searchAndItemCss({
      color: (v) => color(v),
      px,
      unit,
      colors: c,
      corner: px(look.shape.corner, 0, 12),
      border: px(look.shape.borderWidth, 1, 4),
    }),
    // The theme's shadow on what is drawn as a box (S-113): none, soft or offset.
    ...(look.shape.shadow === "soft"
      ? [
          ".panel,.contents.grid li{box-shadow:0 1px 3px rgba(0,0,0,0.2)}",
          ".link-card{box-shadow:0 6px 24px rgba(0,0,0,0.28)}",
        ]
      : look.shape.shadow === "offset"
        ? [
            `.panel,.contents.grid li{box-shadow:4px 4px 0 ${color(c.border)}}.link-card{box-shadow:4px 4px 0 ${color(c.border)}}`,
          ]
        : []),
    "",
    // A header or footer built in the page builder (T-131p, D-514): laid out by its own rules.
    `.site-header-built{display:block}.site-header-built .builder-page{width:100%}.site-footer-built .builder-page{width:100%}`,
    `.site-search{display:flex;flex-wrap:wrap;gap:${unit(0.5)};align-items:center}.site-search input{font:inherit;padding:${unit(0.4)};border:1px solid ${color(c.inputBorder)};background:${color(c.inputBackground)};color:${color(c.text)}}.site-search button{font:inherit;padding:${unit(0.4)} ${unit(0.9)};background:${color(c.accent)};color:${color(c.onAccent)};border:0;border-radius:${px(look.shape.corner, 0, 12)}}`,
    ...(["header", "footer"] as const).flatMap((part) => {
      const built = look.headerFooter?.built?.[part];
      if (built === undefined) return [];
      const linked = part === "footer" ? { ...look, ...look.siteLook } : look;
      return [layoutEngine().layoutCss(built, styleThemeOf(linked))];
    }),
    // What the footer would take from the page around it, in the site's own look (T-207h).
    ...(look.siteLook === undefined
      ? []
      : [
          `.site-footer{font-family:${font(look.siteLook.fonts.body)}}.site-footer :is(h1,h2,h3){font-family:${font(look.siteLook.fonts.heading)}}`,
          `.site-footer .muted{color:${color(f.muted)}}.site-footer .site-nav summary:focus-visible{outline-color:${color(f.accent)}}`,
          `.site-footer .site-search input{border-color:${color(f.inputBorder)};background:${color(f.inputBackground)};color:${color(f.text)}}.site-footer .site-search button{background:${color(f.accent)};color:${color(f.onAccent)}}`,
        ]),
  ].join("\n");
}

/** A menu as a navigation landmark; nothing when it has no links to show. */
function nav(name: string, links: readonly DrawnMenuItem[] | undefined): SafeHtml | string {
  if (links === undefined || links.length === 0) return "";
  return html`<nav class="site-nav" aria-label="${name}">
    <ul>
      ${links.map((l) => ("children" in l ? dropDownHtml(l) : html`<li><a href="${l.href}">${l.label}</a></li>`))}
    </ul>
  </nav>`;
}

/**
 * A menu with no Menu button of its own (T-131t review): kept shown on
 * phones, where the header hides the menu its button opens.
 */
function shownNav(name: string, links: readonly DrawnMenuItem[] | undefined): SafeHtml | string {
  const drawn = nav(name, links);
  return drawn === "" ? "" : html`<div class="nav-always">${drawn}</div>`;
}

/** One of the site's menus outside the header's own place for it (T-206c); nothing for one that is gone. */
function siteMenuHtml(look: Look, menu: unknown): SafeHtml | string {
  if (menu === "footer") {
    return shownNav(pt(look.language, "public.nav.footer"), look.menus?.footer);
  }
  if (typeof menu !== "string" || menu === "" || menu === "main") {
    return shownNav(pt(look.language, "public.nav.main"), mainMenuOf(look));
  }
  const other = look.menus?.more?.get(menu);
  return other === undefined ? "" : shownNav(other.name, other.items);
}

/** The main menu's links: the site's, or the usual ones while it has none. */
const mainMenuOf = (look: Look): readonly DrawnMenuItem[] =>
  look.menus === undefined || look.menus.main.length === 0
    ? defaultMainMenu(look.language)
    : look.menus.main;

/**
 * The header's secondary menus inside the phone's Menu button (T-206c),
 * under their own names; on wider screens they are where the header has them.
 */
function foldedMenus(look: Look, ids: readonly string[]): SafeHtml | string {
  const drawn = ids.flatMap((id) => {
    const menu = look.menus?.more?.get(id);
    return menu === undefined || menu.items.length === 0 ? [] : [menu];
  });
  if (drawn.length === 0) return "";
  return html`<div class="nav-fold">
    ${drawn.map(
      (menu) =>
        html`<p aria-hidden="true">${menu.name}</p>
          ${nav(menu.name, menu.items)}`,
    )}
  </div>`;
}

/**
 * A drop-down in a menu (T-131v, D-516), with no script: a \`details\` whose
 * summary opens it by click, tap, Enter or Space (its state announced as
 * expanded or collapsed), on wide screens also on hover where the browser
 * can show a details' content by CSS; inside the phone's menu it opens as
 * a list. The heading's own link, when it has one, is its first entry.
 */
function dropDownHtml(item: DrawnDropDown): SafeHtml {
  return html`<li class="has-sub">
    <details>
      <summary>${item.label}</summary>
      <ul class="sub-menu">
        ${item.href === undefined ? "" : html`<li><a href="${item.href}">${item.label}</a></li>`}
        ${item.children.map((c) => html`<li><a href="${c.href}">${c.label}</a></li>`)}
      </ul>
    </details>
  </li>`;
}

/** The project's repository, which every public site's footer links to unless turned off (T-108). */
export const OCULUS_PROJECT_URL = "https://github.com/hirejohndougan-art/Oculus";

/**
 * The footer's last line (T-108, D-218): a plain link to the project, no
 * image, script or request to GitHub from the visitor's browser, and no
 * tracking. The wording is fixed (on or off, never edited).
 */
export function poweredByHtml(words = pt("en", "public.powered_by")): SafeHtml {
  return html`<p class="powered-by">
    <a href="${OCULUS_PROJECT_URL}" rel="noopener">${words}</a>
  </p>`;
}

/**
 * The icon in every public page's head (T-109, D-219; S-161, D-499): the
 * site's own image when its managers chose one (served as a site image, by
 * its ID, under the scan rules, so a copy that is gone is just no icon),
 * else the Oculus icon, served by the site's own host (public-icons.ts).
 */
const OCULUS_ICON_LINKS = html`<link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="icon" href="/oculus-icon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />`;

function iconLinks(favicon: string | undefined, version: number | undefined): SafeHtml {
  if (favicon === undefined || !isRecordId(favicon)) return OCULUS_ICON_LINKS;
  // At its version when it was read (S-1290), so browsers and the web server may keep it.
  const href = `/site/media/${favicon}${version === undefined ? "" : `?v=${String(version)}`}`;
  return html`<link rel="icon" href="${href}" /> <link rel="apple-touch-icon" href="${href}" />`;
}

/** The picture a page is shared with (T-088c4b): `og:image` and its size and text. */
export interface SharedImage {
  readonly url: string;
  /** Its media type: a rendering's JPEG, or the original's own type (S-399). */
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

/** Opens the menu on a phone with no script; its label, the Menu button, follows it. */
const MENU_TOGGLE = html`<input type="checkbox" id="menu-toggle" class="menu-toggle" />`;

/** Three lines, the phone menu's button (S-437). */
const MENU_ICON = html`<svg
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 24 24"
  width="22"
  height="22"
  aria-hidden="true"
  focusable="false"
>
  <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
</svg>`;

/** Where an exhibit's own stylesheets are: `<exhibit>.css` and `<exhibit>-blueprint.css` (T-207c). */
export const EXHIBIT_STYLES_PATH = "/site/exhibit-styles";

/** Where a look's stylesheet is: the site's, or, with an exhibit's own header, the exhibit's. */
function lookStylesheet(look: Look, sheet: "site" | "blueprint"): string {
  if (look.exhibit === undefined) return sheet === "site" ? "/site.css" : "/site/blueprint.css";
  return `${EXHIBIT_STYLES_PATH}/${look.exhibit.id}${sheet === "site" ? "" : "-blueprint"}.css`;
}

/** The name in a header: the site's, or the exhibit's on its own pages. */
function brandHtml(look: Look, logo: SafeHtml | string): SafeHtml {
  const { address = "/", title = look.siteName } = look.exhibit ?? {};
  return html`<span class="site-brand">${logo}<a href="${address}">${title}</a></span>`;
}

/** An exhibit's link back to the main site (T-207c); nothing on the site's own pages. */
function siteLinkHtml(look: Look, words?: unknown): SafeHtml | string {
  if (look.exhibit === undefined) return "";
  const said = typeof words === "string" && words.trim() !== "" ? words : look.exhibit.back;
  return html`<a class="site-link" href="/"
    >${said ?? pt(look.language, "public.exhibit.back", { site: look.siteName })}</a
  >`;
}

/** A whole page on the site's layout. */
export function layout(
  look: Look,
  page: {
    readonly title: string;
    readonly main: SafeHtml;
    /**
     * How the page is shared and listed (T-088c2, D-169): its own address
     * (canonical and `og:url`), and a description of its own (else the
     * site's).
     */
    readonly share?: {
      readonly url?: string;
      readonly description?: string;
      /**
       * The picture shown when the page is shared (T-088c4b, D-169): an
       * absolute address on the site's own host, its size and its text
       * description. Only an item page's own public picture.
       */
      readonly image?: SharedImage;
    };
    /** The language of the page's own wording (T-089); English when left out. */
    readonly lang?: string;
    /** The skip link's words in that language. */
    readonly skip?: string;
    /** "Powered by Oculus" in that language (T-108). */
    readonly poweredBy?: string;
    /**
     * The banner of falling icons above the header (John, 2026-12-07): on
     * every page since 2026-12-10 ("put that on all pages across the site");
     * `false` leaves it out.
     */
    readonly banner?: boolean;
    /** A builder page's own stylesheet (T-131d): a path on the site, from 'self'. */
    readonly stylesheet?: string;
    /** A page of Blueprint's editor (T-199e): its sections reach the window's edges. */
    readonly blueprint?: true;
    /** The page's content alone, for paper (T-209d): its header and footer aren't shown. */
    readonly alone?: true;
  },
): SafeHtml {
  const search = look.search ?? DEFAULT_SITE_SEARCH;
  const description = descriptionText(page.share?.description ?? search.description);
  const url = page.share?.url;
  const image = page.share?.image ?? look.shareImage;
  const head = html`${search.indexing === "ask_not" ? html`<meta name="robots" content="noindex" />` : ""}
    ${description === "" ? "" : html`<meta name="description" content="${description}" />`}
    ${url === undefined ? "" : html`<link rel="canonical" href="${url}" />`}
    ${alternateLinks(look, url)}
    <meta property="og:site_name" content="${look.siteName}" />
    <meta property="og:title" content="${page.title}" />
    <meta property="og:type" content="website" />
    ${url === undefined ? "" : html`<meta property="og:url" content="${url}" />`}
    ${description === "" ? "" : html`<meta property="og:description" content="${description}" />`}
    ${
      image === undefined
        ? ""
        : html`<meta property="og:image" content="${image.url}" />
            <meta property="og:image:type" content="${image.type}" />
            <meta property="og:image:width" content="${image.width}" />
            <meta property="og:image:height" content="${image.height}" />
            <meta property="og:image:alt" content="${image.alt}" />`
    }`;
  // A header or footer built in the page builder (T-131p, D-514): each
  // widget drawn here, from the site's own name, logo and menus.
  const built = look.headerFooter?.built;
  // The phone's Menu button (its ID is the page's one) belongs to the
  // header's first main menu; a header not built draws its own.
  let mainMenuDrawn = built?.header === undefined && built?.blueprint?.header === undefined;
  // Its secondary menus fold into that button on a phone, when a phone shows it (T-206c).
  const inHeader =
    built?.blueprint?.header === undefined || look.menus?.more === undefined
      ? undefined
      : blueprintEngine().headerMenus(built.blueprint.header);
  const folded = inHeader?.folds === true ? inHeader.secondary : [];
  const drawBuilt = (widget: WidgetNode, part: "header" | "footer") =>
    drawPart({ ...widget.settings, type: widget.widget } as unknown as HeaderFooterWidget, part);
  const drawPart = (
    block: HeaderFooterWidget,
    part: "header" | "footer",
  ): readonly (SafeHtml | string)[] => {
    const records = built?.records ?? new Set<string>();
    const addresses = built?.addresses ?? {};
    switch (block.type) {
      case "logo":
        return [brandHtml(look, logo)];
      case "menu": {
        // A menu with no Menu button of its own is always shown, phones included.
        const menu: string = block.menu;
        if (menu !== "main") {
          const drawn = siteMenuHtml(look, menu);
          return part === "header" && folded.includes(menu) && drawn !== ""
            ? [html`<div class="nav-folded">${drawn}</div>`]
            : [drawn];
        }
        if (mainMenuDrawn || part === "footer") return [siteMenuHtml(look, "main")];
        mainMenuDrawn = true;
        return [
          html`${MENU_TOGGLE}<label for="menu-toggle" class="menu-button"
              >${MENU_ICON}<span>${pt(look.language, "public.menu")}</span></label
            >${nav(pt(look.language, "public.nav.main"), mainMenuOf(look))}${foldedMenus(look, folded)}`,
        ];
      }
      case "sitesearch":
        return [
          // The box sits inside its label, so it needs no ID of its own.
          html`<form class="site-search" action="/search" method="get" role="search">
            <label
              >${block.label ?? pt(look.language, "public.search.label")}
              <input name="q" type="search" maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
            /></label>
            <button type="submit">${pt(look.language, "public.search.submit")}</button>
          </form>`,
        ];
      case "heading":
      case "text":
      case "links":
        return [blockHtml(drawnBlock(block, records, addresses))];
      case "richtext":
        return [richTextHtml(block.content, records, addresses)];
      case "button":
      case "spacer":
      case "divider":
      case "icons":
        return [builderBlockHtml(block, look.language, records, addresses, new Map(), new Map())];
    }
  };
  /** A header or footer of Blueprint's editor (T-199e): its logo, menus and kept blocks drawn as above. */
  const drawBlueprintPart = (page: BlueprintPage, part: "header" | "footer"): SafeHtml => {
    const records = built?.records ?? new Set<string>();
    const addresses = built?.addresses ?? {};
    return html`<div class="bpb">
      ${blueprintEngine().blueprintHtml(
        part === "header" ? blueprintEngine().headerPage(page) : page,
        look,
        {
          href: (l) => hrefOf(l, records, addresses),
          images: look.headerFooter?.pictures?.images ?? new Map(),
          media: look.headerFooter?.pictures?.media ?? new Map(),
          records,
        },
        {
          richText: (content) => richTextParts(content, records, addresses),
          own: (element, s) => {
            if (element.widgetType === "site-link") return html`${siteLinkHtml(look, s.label)}`;
            const block = (
              element.widgetType === "site-logo"
                ? { type: "logo" }
                : element.widgetType === "nav-menu"
                  ? { type: "menu", menu: s.menu === "" ? "main" : (s.menu ?? "main") }
                  : s.block
            ) as HeaderFooterWidget | undefined;
            return block === undefined ? undefined : html`${drawPart(block, part)}`;
          },
        },
      )}
    </div>`;
  };
  const logo =
    look.logo === undefined
      ? ""
      : html`<img
          class="site-logo"
          src="/site/logo?v=${look.logo.version}"
          alt="${look.logo.description}"
          width="${look.logo.width}"
          height="${look.logo.height}"
        />`;
  // The home page's title is the site's name: name it once (S-173).
  const pageTitle = page.title === look.siteName ? page.title : `${page.title} · ${look.siteName}`;
  const band = page.banner === false ? "" : headerBandHtml(look);
  const bandPlace = headerBandPlace(look);
  const behind = band !== "" && bandPlace === "behind" ? " picture-behind" : "";
  const home = onOwnHome(look) ? " on-home" : "";
  const bodyClass = `header-${look.header.style}${behind}${home}`;
  // The menu stays in view (T-209a): the part of the header that has it is all that stays.
  const stays = look.headerFooter?.sticky === true;
  const usualHeader = (): SafeHtml => {
    const back = siteLinkHtml(look);
    const blocks = blocksHtml(look.headerFooter?.header);
    // The phone menu (John, 2026-12-10, S-437): a "Menu" button that opens the main menu.
    // A checkbox and its label, so it works with no script on every page.
    const bar = html`${brandHtml(look, logo)}${MENU_TOGGLE}<label
        for="menu-toggle"
        class="menu-button"
        >${MENU_ICON}<span>${pt(look.language, "public.menu")}</span></label
      >${nav(pt(look.language, "public.nav.main"), mainMenuOf(look))}`;
    if (!stays) {
      return html`<header class="site-header" role="banner">${back}${bar} ${blocks}</header>`;
    }
    const line = (part: SafeHtml | string) =>
      part === "" ? "" : html`<div class="site-header">${part}</div>`;
    return html`<header class="header-stays" role="banner">
      ${line(back)}
      <div class="site-header stay-bar">${bar}</div>
      ${line(blocks)}
    </header>`;
  };
  const stayClass = stays ? " header-stays" : "";
  const builtHeader =
    built?.blueprint?.header === undefined
      ? undefined
      : drawBlueprintPart(built.blueprint.header, "header");
  // Slides that turn by themselves (S-2510): their script, where there are any.
  const turning = [builtHeader, page.main].some((part) =>
    String(part ?? "").includes(' data-turns="'),
  );
  // An exhibit's cards (S-3800): what makes them a deck, where there are any.
  const cards = String(page.main).includes(" data-cards>");
  /** The footer the site made: its built one, or its blocks and menu. */
  const ownFooter = html`${
    built?.blueprint?.footer !== undefined
      ? drawBlueprintPart(built.blueprint.footer, "footer")
      : built?.footer === undefined
        ? html`${blocksHtml(look.headerFooter?.footer)}
          ${nav(pt(look.language, "public.nav.footer"), look.menus?.footer)}`
        : html`<div class="site-footer-built">
            ${builderLayoutHtml(built.footer, (w) => drawBuilt(w, "footer"))}
          </div>`
  }`;
  return html`<!doctype html>
    <html
      lang="${page.lang ?? look.language ?? "en"}"
      dir="${pageDirection(page.lang ?? look.language)}"
    >
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${pageTitle}</title>
        ${head}
        <link rel="stylesheet" href="${lookStylesheet(look, "site")}?v=${siteCssVersion(look)}" />
        ${
          page.blueprint === true || built?.blueprint !== undefined
            ? html`<link
                rel="stylesheet"
                href="${lookStylesheet(look, "blueprint")}?v=${blueprintEngine().blueprintSiteCss(look).version}"
              />`
            : ""
        }
        ${page.stylesheet === undefined ? "" : html`<link rel="stylesheet" href="${page.stylesheet}" />`}
        ${iconLinks(search.favicon, look.iconVersion)}
      </head>
      <body class="${page.alone === true ? `${bodyClass} alone` : bodyClass}">
        <a class="skip" href="#main">${page.skip ?? pt(look.language, "public.skip")}</a>
        <!--oculus-editor-bar-->
        ${
          look.notice === undefined
            ? ""
            : html`<aside class="site-notice" aria-label="${pt(look.language, "public.notice")}">
                <p>${look.notice}</p>
              </aside>`
        }
        ${bandPlace === "below" ? "" : band}
        <div class="site-shell">
          ${stays && behind !== "" ? html`<div class="header-room"></div>` : ""}
          ${
            builtHeader !== undefined
              ? html`<header class="site-header site-header-bp${stayClass}" role="banner">
                  ${builtHeader}
                </header>`
              : built?.header === undefined
                ? usualHeader()
                : html`<header class="site-header site-header-built${stayClass}" role="banner">
                    ${builderLayoutHtml(built.header, (w) => drawBuilt(w, "header"))}
                  </header>`
          }
          ${bandPlace === "below" ? band : ""}
          ${
            page.blueprint === true
              ? html`<main id="main" class="blueprint-page" tabindex="-1">${page.main}</main>`
              : html`<main id="main" tabindex="-1">${page.main}</main>`
          }
          <footer class="site-footer" role="contentinfo">
            ${ownFooter}
            ${look.legal === undefined ? "" : html`<div class="site-legal">${nav(pt(look.language, "public.nav.legal"), look.legal)}</div>`}
            ${
              // One link is enough when the site's own footer has it (S-2700).
              ownFooter.toString().includes(`${READING_PAGE_ADDRESS}"`)
                ? ""
                : readingLinkHtml(look, "reading-link")
            }
            ${
              look.visitorSignIn === true
                ? nav(pt(look.language, "public.account.title"), [
                    { label: pt(look.language, "public.account.link"), href: "/site/account" },
                  ])
                : ""
            }
            ${languageSwitchHtml(look)}
            <div class="footer-end">
              <p>${look.siteName}</p>
              ${look.poweredBy === false ? "" : poweredByHtml(page.poweredBy ?? pt(look.language, "public.powered_by"))}
            </div>
          </footer>
        </div>
        ${turning ? html`<script src="/site/slides.js?v=${blueprintEngine().SLIDES_VERSION}"></script>` : ""}
        ${cards ? html`<script src="/site/cards.js?v=${blueprintEngine().CARDS_VERSION}"></script>` : ""}
      </body>
    </html> `;
}

/** A stored file's ID (as T-058a's download route checks it). */
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The most image blocks' records (and site images) read for one page
 * (T-084d4): core's cap on a builder page's pictures (T-131t review), so a
 * gallery and a banner on one page all show.
 */
export const MAX_PAGE_IMAGES = MAX_PAGE_PICTURES;

/** An image block's picture: the record's file to show (T-084d4). */
export interface PageImage {
  readonly recordId: string;
  readonly fileId: string;
}

/** An image of the site's own media a page shows (T-088e2, D-171). */
export interface PageMedia {
  readonly mediaId: string;
  readonly version: number;
  readonly width: number;
  readonly height: number;
  /** Where it came from (S-2760). */
  readonly citation?: PictureCitation;
}

/** Loaded with the first picture that has a citation (S-188's start-up budget). */
let citations: typeof import("@oculus/core/picture-citation") | undefined;

/** What a picture's citation says to visitors, in the site's language. */
export const citedIn = (media: PageMedia, language: string | undefined): CitedSource | undefined =>
  media.citation === undefined
    ? undefined
    : citations?.citedSource(media.citation, (from) =>
        pt(language, "public.picture.source", { from }),
      );

/**
 * What a page's collection blocks show (T-085a), read for the request:
 * each featured record as its own page reads it (missing when it isn't
 * public on the site now), and the site's most recent records.
 */
export interface PageCollections {
  readonly featured: ReadonlyMap<string, BrowseEntry>;
  /** Newest first; as many as the largest recent block asks for, each with its main photo (S-193). */
  readonly recent: readonly HomeCard[];
  /** The whole site's facet counts, for a facets block (T-085b). */
  readonly facets?: SearchFacets;
  /** Each item grid's or finding-aid tree's unit, by the block's place on the page (T-085b). */
  readonly units?: ReadonlyMap<number, PageUnit>;
  /** Every decade the site shows, earliest first, for a decade bar (T-086a). */
  readonly decades?: readonly FacetCount[];
  /** The film strips' frames: each chosen record public on the site with an image (T-086a). */
  readonly frames?: ReadonlyMap<string, PageFrame>;
  /** The maps' places and tile provider (T-086b1): read only when the page has a map. */
  readonly map?: PageMap;
  /** The site's top-level collections, for a Collections block (S-370): read only when the page has one. */
  readonly collectionCards?: readonly CollectionCard[];
  /** Each "Random items" block's records (S-189b), by the block's place on the page. */
  readonly random?: ReadonlyMap<number, readonly HomeCard[]>;
  /** Each holding institution block's record (S-492), by record ID: read only when the page has one. */
  readonly institutions?: ReadonlyMap<string, PageInstitution>;
  /** Each record whose files a page shows (T-200d3), by record ID, and what draws them. */
  readonly recordFiles?: {
    readonly records: ReadonlyMap<string, PageRecordFiles>;
    readonly draw: typeof recordFilesHtml;
  };
  /** The records maps (S-494): one view for each setting of "Use linked places" the page's blocks use. */
  readonly recordMaps?: PageRecordMaps;
  /** The site's listed people (T-201), with the module that draws them: read only when a block shows them. */
  readonly people?: {
    readonly data: SitePeople;
    readonly draw: typeof personnelBlockHtml;
  };
  /** Each Exhibit Card element's cards (S-1320), by its ID, and what draws them: read only for a page with one. */
  readonly exhibitCards?: {
    readonly byElement: ReadonlyMap<string, ExhibitCards>;
    readonly draw: typeof exhibitCardsHtml;
    /** The rules of the cards, for the page builder's preview, which can't load them by address. */
    readonly css: string;
  };
}

/** A page's records maps, read and laid out (S-494, D-639); drawn by the module that read them. */
export interface PageRecordMaps {
  readonly address: string;
  readonly views: ReadonlyMap<boolean, RecordMapView>;
  readonly draw: typeof recordMapHtml;
  /** Whether the site has its full map, which says what is at a pin (S-3121). */
  readonly fullMap: boolean;
}

/** A public record's files on a page (T-200d3): all of them, and its recordings when they play there. */
export interface PageRecordFiles {
  readonly id: string;
  readonly title: string;
  readonly files: readonly {
    readonly id: string;
    /** On this host. */
    readonly url: string;
    readonly size: number;
    readonly mediaType: string;
  }[];
  readonly recordings: readonly RecordingShown[];
}

/** A holding institution's title and visiting details from its public output (S-492). */
export interface PageInstitution {
  readonly id: string;
  readonly title: string;
  readonly details: Readonly<Partial<Record<InstitutionKey, string>>>;
}

/** The most records whose files one page shows (T-200d3). */
export const MAX_PAGE_RECORD_FILES = 12;

/** The most holding institution blocks read for one page (S-492). */
export const MAX_PAGE_INSTITUTIONS = 4;

/**
 * A holding institution block (S-492): the record's address, contact line,
 * opening times, access, accessibility and holdings summary, each under its
 * label, in `INSTITUTION_KEYS`' order; long text keeps its line breaks.
 * Nothing when the record isn't public here or has none of them.
 */
function institutionBlockHtml(
  heading: string | undefined,
  entry: PageInstitution | undefined,
  language: string | undefined,
): SafeHtml | "" {
  if (entry === undefined) return "";
  const rows = INSTITUTION_KEYS.flatMap((key) => {
    const value = entry.details[key];
    return value === undefined ? [] : [{ key, value }];
  });
  if (rows.length === 0) return "";
  return html`<section class="page-institution">
    <h2><a href="/records/${entry.id}">${heading ?? entry.title}</a></h2>
    <dl class="institution-details">
      ${rows.map(
        (r) =>
          html`<div>
            <dt>${pt(language, `public.institution.${r.key}`)}</dt>
            <dd>
              ${r.value.split(/\r?\n/).map((line, i) => (i === 0 ? line : html`<br />${line}`))}
            </dd>
          </div>`,
      )}
    </dl>
  </section>`;
}

/**
 * One collection's card (S-370): read through the public reader, with its
 * description shortened and, when it has one, a picture (its own, or the
 * first of a few records filed in it that has one).
 */
export interface CollectionCard {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** The picture's file, and the record it belongs to when that isn't the collection. */
  readonly fileId?: string;
  readonly pictureOf?: string;
  /** No picture shown because a hidden asset stands for it (T-132c). */
  readonly inPerson?: boolean;
  /** How many of the items the site shows are in it (S-2930). */
  readonly items?: number;
}

/** How long a collection card's description runs before it is shortened (S-370). */
export const COLLECTION_CARD_DESCRIPTION_LENGTH = 220;

/**
 * A collection card's "View collection" link, on one line as the page's
 * other links are (its words in the page's language, T-139a3).
 */
function collectionViewLink(language: string | undefined, id: string, title: string): SafeHtml {
  const named = pt(language, "public.collection.view_named", { title });
  const view = pt(language, "public.collection.view");
  return html`<a href="/records/${id}" aria-label="${named}">${view}</a>`;
}

/**
 * The buttons under an exhibit's page (S-1300), each on one line (T-139a3):
 * Previous, then Next, or on the last page the way back to the main page.
 * The stylesheet fills the last one. An exhibit of one page has only the
 * way back, which Previous would lead to as well.
 */
function exhibitPagerHtml(
  language: string | undefined,
  label: string,
  cover: { readonly address: string; readonly title: string },
  before: { readonly address: string; readonly title: string } | undefined,
  after: { readonly address: string; readonly title: string } | undefined,
): SafeHtml {
  const words = (key: "previous" | "next" | "main", title: string) =>
    pt(language, `public.exhibit.${key}`, { title });
  const previous = after === undefined && before === cover ? undefined : before;
  return html`<nav class="exhibit-pager" aria-label="${label}">
    ${previous === undefined ? "" : html`<a href="${previous.address}" rel="prev">${words("previous", previous.title)}</a>`}
    ${after === undefined ? html`<a href="${cover.address}">${words("main", cover.title)}</a>` : html`<a href="${after.address}" rel="next">${words("next", after.title)}</a>`}
  </nav>`;
}

/**
 * The Collections block (S-370): the site's collections as cards, each with
 * its picture (or the archive icon), its title linking to it, its
 * description shortened, and a View link. Nothing when the site has none.
 */
export function collectionCardsHtml(
  heading: string | undefined,
  cards: readonly CollectionCard[] | undefined,
  language?: string,
  /** The box and the views /site/lists.js shows; the Collections page has its own (S-2930). */
  tools = (cards?.length ?? 0) >= FEWEST_TO_NARROW,
): SafeHtml | "" {
  if (cards === undefined || cards.length === 0) return "";
  return html`<section class="page-collections">
    ${heading === undefined ? "" : html`<h2>${heading}</h2>`}
    ${tools ? collectionTools(language) : ""}
    <ul class="collection-cards">
      ${cards.map(
        (c) =>
          html`<li class="collection-card">
            ${
              c.fileId === undefined && c.inPerson === true
                ? inPersonHtml(c.id, "card", language)
                : c.fileId === undefined
                  ? html`<span
                      class="collection-card-picture collection-card-empty"
                      aria-hidden="true"
                      ><img
                        src="/site/artifact-icons/archive-box.svg"
                        alt=""
                        width="64"
                        height="64"
                    /></span>`
                  : html`<img
                      class="collection-card-picture"
                      src="/site/images/${c.pictureOf ?? c.id}/${c.fileId}?size=card"
                      alt=""
                      loading="lazy"
                    />`
            }
            <div class="collection-card-body">
              <h3 class="collection-card-title"><a href="/records/${c.id}">${c.title}</a></h3>
              ${c.items === undefined ? "" : html`<p class="muted">${pt(language, "public.collections.items", { count: c.items })}</p>`}
              ${c.description === undefined ? "" : html`<p>${c.description}</p>`}
              <p class="collection-card-view">${collectionViewLink(language, c.id, c.title)}</p>
            </div>
          </li>`,
      )}
    </ul>
    ${tools ? html`<script src="/site/lists.js?v=${LISTS_VERSION}"></script>` : ""}
  </section>`;
}

/** Fewer collections than this are seen at a glance, with nothing to narrow them by. */
const FEWEST_TO_NARROW = 5;

/** The box that narrows the collections, and cards or a plain list (S-2490): shown by /site/lists.js. */
function collectionTools(language?: string): SafeHtml {
  return html`<div
    class="list-tools"
    data-list-tools
    data-shown="${pt(language, "public.list_tools.shown", { n: "{n}", total: "{total}" })}"
    hidden
  >
    <p class="list-narrow">
      <label for="collections-q">${pt(language, "public.list_tools.collections")}</label>
      <input id="collections-q" type="search" maxlength="100" autocomplete="off" />
    </p>
    <div class="list-views" role="group" aria-label="${pt(language, "public.list_tools.view")}">
      <button type="button" data-view="cards" aria-pressed="true">
        ${pt(language, "public.list_tools.cards")}
      </button>
      <button type="button" data-view="list" aria-pressed="false">
        ${pt(language, "public.list_tools.list")}
      </button>
    </div>
    <p class="list-said muted" aria-live="polite"></p>
  </div>`;
}

/** What a page's map blocks show (T-086b1, D-179). */
export interface PageMap {
  /** The install's tile provider, or `null` for none (the maps draw only their lists). */
  readonly tiles: MapTiles | null;
  /** Each chosen place public on the site, as its own page reads it. */
  readonly places: ReadonlyMap<string, BrowseEntry>;
  /** Of those, each with a public position; `approximate` when it isn't marked exact (T-210b). */
  readonly points: ReadonlyMap<string, MapPoint & { readonly approximate?: true }>;
  /** Draws a tour (T-214), when the page has one. */
  readonly tour?: typeof import("./public-tour.js").tourHtml;
  /** Makes a map one that moves (S-3120). */
  readonly live?: Pick<typeof import("./live-map.js"), "liveMapHtml" | "livePoint">;
}

/** A map block: the tiles and pins (when there is a provider and a position), then the places as a list, then the credit. */
function mapBlockHtml(
  block: Extract<SitePageBlock, { readonly type: "map" }>,
  records: ReadonlySet<string>,
  map: PageMap | undefined,
  index: number,
  language?: string,
): SafeHtml | string {
  if (map === undefined) return "";
  const shown = block.places.flatMap(({ recordId }) => {
    const entry = records.has(recordId) ? map.places.get(recordId) : undefined;
    return entry === undefined ? [] : [entry];
  });
  if (shown.length === 0) return "";
  if (block.tour !== undefined && map.tour !== undefined) {
    return map.tour({ ...block, tour: block.tour }, shown, map, {
      index,
      script: TOUR_VERSION,
      ...(language === undefined ? {} : { language }),
    });
  }
  const pinned = shown.flatMap((e) => {
    const point = map.points.get(e.id);
    return point === undefined ? [] : [{ entry: e, point }];
  });
  const layout =
    map.tiles === null || pinned.length === 0
      ? undefined
      : mapLayout(
          pinned.map((p) => p.point),
          map.tiles.maxZoom,
        );
  const tiles = map.tiles;
  const heading = block.heading ?? pt(language, "public.block.map");
  const id = `page-map-${String(index + 1)}`;
  const picture =
    layout === undefined || tiles === null
      ? ""
      : html`<svg
          class="map"
          viewBox="0 0 ${MAP_WIDTH} ${MAP_HEIGHT}"
          role="group"
          aria-labelledby="${id}"
        >
          ${layout.tiles.map(
            (t) =>
              html`<image
                href="${tileUrl(tiles, t.z, t.x, t.y)}"
                x="${t.left}"
                y="${t.top}"
                width="${TILE_SIZE}"
                height="${TILE_SIZE}"
              />`,
          )}
          ${pinned.map((p, n) => {
            const at = layout.points[n];
            const { title } = p.entry;
            const label =
              p.point.approximate === true
                ? pt(language, "public.map.approximate_named", { title })
                : title;
            return at === undefined
              ? ""
              : html`<a href="/records/${p.entry.id}"
                  ><title>${label}</title
                  ><circle
                    class="${p.point.approximate === true ? "pin pin-approximate" : "pin"}"
                    cx="${at.left}"
                    cy="${at.top}"
                    r="9"
                /></a>`;
          })}
        </svg>`;
  const live = picture === "" ? undefined : map.live;
  const still = html`${picture}
    <ul class="map-places">
      ${shown.map((e) => {
        const point = map.points.get(e.id);
        return html`<li
          ${point === undefined || live === undefined ? "" : live.livePoint(point, { approximate: point.approximate === true })}
        >
          <a href="/records/${e.id}">${e.title}</a>${
            point?.approximate === true
              ? html` <span class="muted">${pt(language, "public.map.approximate")}</span>`
              : ""
          }
        </li>`;
      })}
    </ul>
    ${
      picture === "" || tiles === null
        ? ""
        : html`<p class="muted map-credit">
            ${pt(language, "public.map.credit")}
            ${
              tiles.attributionUrl === undefined
                ? tiles.attribution
                : html`<a href="${tiles.attributionUrl}">${tiles.attribution}</a>`
            }
          </p>`
    }`;
  const intro = html`<h2 id="${id}">${heading}</h2>`;
  return (
    live?.liveMapHtml(intro, still, {
      tiles,
      kind: "places-map",
      label: heading,
      id,
      ...(language === undefined ? {} : { language }),
    }) ?? html`<section class="page-map">${intro} ${still}</section>`
  );
}

/** A film strip's frame (T-086a): a chosen record public on the site, with its first image. */
export interface PageFrame {
  readonly id: string;
  readonly title: string;
  readonly fileId: string;
}

/** The most film-strip frames read for one page (T-086a). */
export const MAX_PAGE_FRAMES = 24;

/** The unit an item grid or finding-aid tree shows: its public title and its public parts. */
export interface PageUnit {
  readonly recordId: string;
  readonly title: string;
  readonly contents: UnitContents;
}

const NO_COLLECTIONS: PageCollections = { featured: new Map(), recent: [] };

/** The most item grids and finding-aid trees read for one page (T-085b). */
export const MAX_PAGE_UNITS = 4;

/** A decade bar (T-086a): each decade the site shows as a link to its search, earliest first. */
function decadesBlockHtml(
  named: string | undefined,
  decades: readonly FacetCount[] | undefined,
  language?: string,
) {
  if (decades === undefined || decades.length === 0) return "";
  const heading = named ?? pt(language, "public.search.by_decade_long");
  return html`<nav aria-label="${heading}" class="page-decades">
    <h2>${heading}</h2>
    <ol class="decade-bar">
      ${decades.map(
        (d) =>
          html`<li>
            <a href="${searchHref("", { decade: Number(d.value) })}"
              >${facetLabel("decade", Number(d.value), language)}</a
            >
            <span class="muted">(${d.count})</span>
          </li>`,
      )}
    </ol>
  </nav>`;
}

/** A page's facets block: each facet's commonest values as links to the site's search. */
function facetsBlockHtml(
  heading: string,
  facets: SearchFacets | undefined,
  language?: string,
): SafeHtml | string {
  if (facets === undefined) return "";
  const groups: [keyof PublicSearchFilters, readonly FacetCount[]][] = [
    ["type", facets.types],
    ["subject", facets.subjects],
    // The commonest ten, as before S-203 (whose date bars read up to 60).
    ["decade", [...facets.decades].sort((a, b) => b.count - a.count).slice(0, 10)],
  ];
  const shown = groups.filter(([, counts]) => counts.length > 0);
  if (shown.length === 0) return "";
  return html`<nav aria-label="${heading}" class="facets page-facets">
    <h2>${heading}</h2>
    ${shown.map(
      ([facet, counts]) =>
        html`<h3>${facetHeading(facet, language)}</h3>
          <ul>
            ${counts.map((c) => {
              const value = facet === "decade" ? Number(c.value) : c.value;
              const label = facetLabel(facet, value, language);
              return html`<li>
                <a href="${searchHref("", { [facet]: value })}">${label}</a>
                <span class="muted">(${c.count})</span>
              </li>`;
            })}
          </ul>`,
    )}
  </nav>`;
}

/** The most featured blocks' records read for one page (T-085a). */
export const MAX_PAGE_FEATURES = 12;

/** One of the site's own pages (D-161), drawn from its checked blocks. */
/**
 * The page's blocks with each placed global block's blocks in its place
 * (T-088f1, D-172). A global block is drawn only as the read gave it for
 * this page (`found.globals`) and only if core accepts it whole and its ID
 * is the one placed; otherwise it is left out, never drawn half-checked.
 */
export function pageBlocksWithGlobals(page: SitePage, found: PublicSitePage): PageBlock[] {
  const blocksOf = globalBlocksOf(found);
  // A builder page's widgets count as its blocks (T-131d), in reading order.
  return blocksOfPage(page).flatMap((block) =>
    block.type === "global" ? [...blocksOf(block.globalId)] : [block],
  );
}

/**
 * Formatted text (T-131o, D-247): paragraphs and lists the server writes
 * itself, each piece of text escaped, bold as `strong`, italic as `em`, and
 * a link only where the menus' rules would show it (a record public on the
 * site, a live page); a link that may not be shown is drawn as its words.
 */
export function richTextHtml(
  content: readonly RichBlock[],
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): SafeHtml {
  return html`<div class="rich-text">${richTextParts(content, publicRecords, pageAddresses)}</div>`;
}

/** The paragraphs and lists alone, for a place that has its own element (T-199e). */
export function richTextParts(
  content: readonly RichBlock[],
  publicRecords: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
): SafeHtml {
  const run = (r: RichRun): SafeHtml => {
    let out: SafeHtml = html`${r.text}`;
    if (r.italic === true) out = html`<em>${out}</em>`;
    if (r.bold === true) out = html`<strong>${out}</strong>`;
    return out;
  };
  // Words next to each other with one link are one link, whatever is bold in them (S-1896).
  const line = (runs: readonly RichRun[]) =>
    linkedPieces(runs).map(({ link, runs: own }) => {
      const words = own.map(run);
      const href = link === undefined ? undefined : hrefOf(link, publicRecords, pageAddresses);
      return href === undefined ? html`${words}` : html`<a href="${href}">${words}</a>`;
    });
  return html`${content.map((b) =>
    b.type === "paragraph"
      ? html`<p>${line(b.runs)}</p>`
      : b.ordered
        ? html`<ol>
            ${b.items.map((item) => html`<li>${line(item)}</li>`)}
          </ol>`
        : html`<ul>
            ${b.items.map((item) => html`<li>${line(item)}</li>`)}
          </ul>`,
  )}`;
}

/** A site image's width and height attributes. */
/** A picture's caption, with where it is from under it when that is known (S-2760). */
function captionHtml(caption: string | undefined, cited: CitedSource | undefined): SafeHtml | "" {
  if (cited === undefined)
    return caption === undefined ? "" : html`<figcaption>${caption}</figcaption>`;
  const line =
    cited.href === undefined ? cited.line : html`<a href="${cited.href}">${cited.line}</a>`;
  return html`<figcaption>
    ${caption === undefined ? "" : html`<span class="bpb-caption">${caption}</span> `}<span
      class="bpb-source"
      data-by="${cited.by ?? ""}"
      >${line}</span
    >
  </figcaption>`;
}

function sized(size: PageMedia): SafeHtml {
  return html`width="${size.width}" height="${size.height}"`;
}

/**
 * The page builder's own widgets (T-131n, D-513), each from markup the
 * server writes itself, every word escaped, and no script: a button is a
 * link (drawn only where its link may be shown); a gallery and a hero show
 * only pictures the public file rules serve; accordions and tabs are
 * `details` (tabs as a row of them, each opening its panel); a video is
 * loaded only when its `details` is opened (a lazy iframe in a closed
 * `details` isn't fetched), from the provider's privacy-enhanced address,
 * with a link to its transcript where it has one; icons are the artifact
 * icons' fixed drawings beside their words.
 */
export function builderBlockHtml(
  block: BuilderBlock,
  language: string | undefined,
  records: ReadonlySet<string>,
  pageAddresses: Readonly<Record<string, string>>,
  images: ReadonlyMap<string, PageImage>,
  media: ReadonlyMap<string, PageMedia>,
): SafeHtml | "" {
  // One <img> for both kinds of picture; its address is worked out first.
  const img = (src: string, alt: string, size?: PageMedia): SafeHtml =>
    html`<img src="${src}" alt="${alt}" ${size === undefined ? "" : sized(size)} />`;
  const picture = (p: Picture): SafeHtml | "" => {
    if ("recordId" in p) {
      const image = isShown(records, p.recordId) ? images.get(p.recordId) : undefined;
      return image === undefined
        ? ""
        : img(pictureSrc(records, image.recordId, image.fileId), p.description);
    }
    const shown = media.get(p.mediaId);
    return shown === undefined
      ? ""
      : img(`/site/media/${shown.mediaId}?v=${String(shown.version)}`, p.description, shown);
  };
  const citedOf = (mediaId: string) => {
    const shown = media.get(mediaId);
    return shown === undefined ? undefined : citedIn(shown, language);
  };
  const link = (label: string, to: MenuItem["link"], className: string): SafeHtml | "" => {
    const href = hrefOf(to, records, pageAddresses);
    return href === undefined ? "" : html`<a href="${href}" class="${className}">${label}</a>`;
  };
  const panel = (item: Panel): SafeHtml => html`${item.paragraphs.map((p) => html`<p>${p}</p>`)}`;
  switch (block.type) {
    case "button":
      return html`<p class="page-button">
        ${link(block.label, block.link, block.look === "secondary" ? "button secondary" : "button")}
      </p>`;
    case "spacer":
      return html`<div aria-hidden="true" class="page-spacer spacer-${block.size}"></div>`;
    case "divider":
      return html`<hr class="page-divider" />`;
    case "gallery": {
      const shown = block.items.flatMap((item) => {
        const img = picture(item);
        return img === ""
          ? []
          : [
              html`<li>
                <figure>
                  ${img}${captionHtml(
                    item.caption,
                    "mediaId" in item ? citedOf(item.mediaId) : undefined,
                  )}
                </figure>
              </li>`,
            ];
      });
      if (shown.length === 0) return "";
      return html`<section class="page-gallery">
        ${block.heading === undefined ? "" : html`<h2>${block.heading}</h2>`}
        <ul class="gallery">
          ${shown}
        </ul>
      </section>`;
    }
    case "video":
      return html`<section class="page-video">
        <details>
          <summary>${pt(language, "public.builder.play_video", { title: block.title })}</summary>
          <iframe
            loading="lazy"
            referrerpolicy="strict-origin-when-cross-origin"
            allow="fullscreen; picture-in-picture"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            src="${videoEmbedUrl(block)}"
            title="${block.title}"
          ></iframe>
        </details>
        ${
          block.transcript === undefined
            ? ""
            : html`<p>
                ${link(pt(language, "public.builder.transcript"), block.transcript, "transcript")}
              </p>`
        }
      </section>`;
    case "accordion":
      return html`<div class="page-accordion">
        ${block.items.map(
          (item) =>
            html`<details>
              <summary>${item.title}</summary>
              ${panel(item)}
            </details>`,
        )}
      </div>`;
    case "tabs":
      return html`<div class="page-tabs">
        ${block.items.map(
          // The first tab is open, the others closed: each opens its own panel.
          (item, i) =>
            i === 0
              ? html`<details open>
                  <summary>${item.title}</summary>
                  ${panel(item)}
                </details>`
              : html`<details>
                  <summary>${item.title}</summary>
                  ${panel(item)}
                </details>`,
        )}
      </div>`;
    case "icons":
      return html`<ul class="page-icons">
        ${block.items.map((item) => html`<li>${artifactIconHtml(item.icon, 40)}<span>${item.text}</span></li>`)}
      </ul>`;
    case "hero": {
      const img = picture(block.picture);
      return html`<section class="page-hero${img === "" ? " no-picture" : ""}">
        ${img}
        <div class="hero-words">
          <h2>${block.heading}</h2>
          ${block.text === undefined ? "" : html`<p>${block.text}</p>`}
          ${
            block.button === undefined
              ? ""
              : html`<p>${link(block.button.label, block.button.link, "button")}</p>`
          }
        </div>
      </section>`;
    }
  }
}

/** The theme values a builder page's stylesheet is written with (T-131d, D-247). */
export function styleThemeOf(look: Look): StyleTheme {
  return {
    colors: look.colors,
    fontStack: (role) => fontStack(look.fonts[role]),
    spacing: SPACING.get(look.shape.spacing) ?? 1,
    corner: look.shape.corner,
    borderWidth: look.shape.borderWidth,
  };
}

/** Where a builder page's stylesheet is served (T-131d). */
export const PAGE_STYLES_PATH = "/site/page-styles";

/** A builder page's stylesheet and its version, worked out once per checked layout. */
const layoutStyles = new WeakMap<PageLayout, WeakMap<Look, { css: string; version: string }>>();
export function pageStyles(layout: PageLayout, look: Look): { css: string; version: string } {
  let byLook = layoutStyles.get(layout);
  if (byLook === undefined) {
    byLook = new WeakMap();
    layoutStyles.set(layout, byLook);
  }
  let styles = byLook.get(look);
  if (styles === undefined) {
    const css = layoutEngine().layoutCss(layout, styleThemeOf(look));
    styles = { css, version: assetVersion(css) };
    byLook.set(look, styles);
  }
  return styles;
}

/**
 * A builder page's sections, columns, boxes and widgets (T-131d, D-247):
 * each node a plain element with its class (`bl-<id>`, styled by the page's
 * stylesheet, never inline), sections as `<section>`, every widget drawn by
 * `drawWidget` exactly as the simple editor's block is.
 */
export function builderLayoutHtml(
  layout: PageLayout,
  drawWidget: (widget: WidgetNode) => readonly (SafeHtml | string)[],
): SafeHtml {
  const node = (n: LayoutNode): SafeHtml => {
    const className = `bl bl-${n.id}`;
    switch (n.kind) {
      case "section":
        return html`<section class="${className}">${n.children.map(node)}</section>`;
      case "widget":
        return html`<div class="${className}">${drawWidget(n)}</div>`;
      case "column":
      case "box":
        return html`<div class="${className}">${n.children.map(node)}</div>`;
    }
  };
  return html`<div class="builder-page">${layout.sections.map(node)}</div>`;
}

/** A global block's blocks by ID; none for one refused or missing. */
function globalBlocksOf(found: PublicSitePage): (id: string) => readonly PageBlock[] {
  const known = new Map<string, readonly PageBlock[]>();
  return (id) => {
    let blocks = known.get(id);
    if (blocks === undefined) {
      const stored = Object.hasOwn(found.globals, id) ? found.globals[id] : undefined;
      const global = passedPart("global", stored);
      // A form is never drawn from a global block (S-399): its seal
      // and its post belong to the page that holds it.
      blocks = global?.id === id ? global.blocks.filter((b) => b.type !== "form") : [];
      known.set(id, blocks);
    }
    return blocks;
  };
}

/**
 * The blocks of the page's popup (T-088g, D-177): its global block's, or
 * none when it has no popup or its global block can't be drawn.
 */
export function popupBlocks(page: SitePage, found: PublicSitePage): readonly PageBlock[] {
  return page.popup === undefined ? [] : globalBlocksOf(found)(page.popup.globalId);
}

/** The engine that draws Blueprint's elements, loaded the first time a site has some (T-199e). */
let engine: typeof import("./public-blueprint.js") | undefined;
export async function loadBlueprintEngine(): Promise<void> {
  engine ??= await import("./public-blueprint.js");
}
function blueprintEngine(): typeof import("./public-blueprint.js") {
  if (engine === undefined) throw new Error("the page builder's drawing engine isn't loaded");
  return engine;
}

/** What lays out and styles pages of the first page builder (T-131), loaded the first time a site has one (S-551). */
let layouts:
  | (Pick<typeof import("@oculus/core/builder"), "layoutBlocks"> &
      Pick<typeof import("@oculus/core/builder-styles"), "layoutCss">)
  | undefined;
export async function loadLayoutEngine(): Promise<void> {
  if (layouts !== undefined) return;
  const { layoutBlocks } = await import("@oculus/core/builder");
  const { layoutCss } = await import("@oculus/core/builder-styles");
  layouts = { layoutBlocks, layoutCss };
}
function layoutEngine(): NonNullable<typeof layouts> {
  if (layouts === undefined) throw new Error("the page builder's layout engine isn't loaded");
  return layouts;
}

/** What puts an arranged page's parts in order, loaded the first time a site has one (T-205f). */
let pagePartsEngine: typeof import("./public-page-parts.js") | undefined;
export async function loadPageParts(): Promise<void> {
  pagePartsEngine ??= await import("./public-page-parts.js");
}

/** A page as the site arranged it: how to draw it, and the wording it gave a part. */
export interface Arranged {
  readonly words: (part: string) => string | undefined;
  /** Whether the site left the part out. */
  readonly off: (part: string) => boolean;
  readonly draw: (
    how: "arrangedRecord" | "arrangedHome" | "arrangedPanel" | "arrangedList" | "arrangedSearch",
    pieces: Pieces,
  ) => SafeHtml;
}

/** What a page as read shows of other sites' items, kept by the page itself (T-207j). */
const elsewhereRead = new WeakMap<PublicSitePage, ReadonlyMap<string, FromSite>>();

/** The records a page may show: the site's own, and an exhibit's from other sites. */
const recordsOf = (found: PublicSitePage): PageRecords =>
  new PageRecords(found.publicRecords, elsewhereRead.get(found));

/** What draws and finds the organization's other sites' items and exhibits, once a page needs it (T-207j). */
let elsewhereModule: typeof import("./public-elsewhere.js") | undefined;
const loadElsewhere = async () => (elsewhereModule ??= await import("./public-elsewhere.js"));

/** A place's page and the map by year, once a page needs them (T-211, T-212). */
type PlacePages = ReturnType<typeof import("./public-places.js").placePages>;

/** How the site arranged a page; undefined when it didn't, and the page is drawn as usual. */
export function arrangedPage(look: Look, key: ArrangedPageKey): Arranged | undefined {
  const entries = look.pageParts?.[key];
  const engine = pagePartsEngine;
  if (entries === undefined || engine === undefined) return undefined;
  return {
    words: (part) =>
      entries
        .flatMap((e) => ("part" in e && e.part === part ? (e.words ?? []) : []))[0]
        ?.replaceAll("{site}", () => look.siteName),
    off: (part) => entries.some((e) => "part" in e && e.part === part && e.off === true),
    draw: (how, pieces) => engine[how](entries, pieces, blockHtml),
  };
}

/** A page's blocks, as core's `pageBlocks` lists them, with only what this page needs loaded. */
function blocksOfPage(page: SitePage): readonly SitePageBlock[] {
  if (page.blueprint !== undefined) {
    return blueprintEngine()
      .elementBlocks(page.blueprint.elements)
      .map((b) => b.block);
  }
  return page.layout === undefined ? page.blocks : layoutEngine().layoutBlocks(page.layout);
}

/**
 * What a page needs read to be drawn (T-209d): its blocks, and a lesson's
 * records, which are drawn beside them and never as blocks.
 */
function blocksToRead(page: SitePage, found: PublicSitePage): PageBlock[] {
  return [
    ...pageBlocksWithGlobals(page, found),
    ...popupBlocks(page, found),
    ...(page.lesson?.records ?? []).map((recordId): PageBlock => ({
      type: "featured",
      recordId,
      description: "",
    })),
  ];
}

/** An Exhibit Card element that shows every exhibit on view (S-1320). */
const EVERY_CARD: WidgetElement = {
  id: "cards",
  elType: "widget",
  widgetType: "exhibit-card",
  settings: { which: "all" },
};
/** What reads and draws exhibits' cards, loaded the first time a page has one (S-1320). */
let exhibitCards: typeof import("./public-exhibit-cards.js") | undefined;
async function loadExhibitCards(): Promise<typeof import("./public-exhibit-cards.js")> {
  exhibitCards ??= await import("./public-exhibit-cards.js");
  return exhibitCards;
}

/** What draws a lesson's page and the Lessons list, loaded the first time a site has one (T-209d). */
let lessons: typeof import("./public-lessons.js") | undefined;
export async function loadLessons(): Promise<typeof import("./public-lessons.js")> {
  lessons ??= await import("./public-lessons.js");
  return lessons;
}

/** The page's form block (at most one, T-088h1), if it has one. */
function formOfPage(page: SitePage): Extract<PageBlock, { readonly type: "form" }> | undefined {
  for (const block of blocksOfPage(page)) if (block.type === "form") return block;
  return undefined;
}

export function sitePage(
  look: Look,
  page: SitePage,
  found: PublicSitePage,
  images: ReadonlyMap<string, PageImage> = new Map(),
  media: ReadonlyMap<string, PageMedia> = new Map(),
  collections: PageCollections = NO_COLLECTIONS,
  form?: FormState,
  status: 200 | 422 | 429 = 200,
  closed: ReadonlySet<string> = new Set(),
  /** The site's address, such as https://archive.example.org, for links that share the page. */
  origin?: string,
  /** A lesson's printable version (T-209d): its content alone. */
  print = false,
): PageReply {
  const records = recordsOf(found);
  const draw = (block: PageBlock, index: number) => {
    switch (block.type) {
      case "heading":
      case "text":
      case "links":
        return blockHtml(drawnBlock(block, records, found.pageAddresses));
      case "richtext":
        return richTextHtml(block.content, records, found.pageAddresses);
      case "image": {
        const image = isShown(records, block.recordId) ? images.get(block.recordId) : undefined;
        if (image === undefined) return "";
        return html`<figure class="page-image">
          <img
            src="${pictureSrc(records, image.recordId, image.fileId)}"
            alt="${block.description}"
          />${block.caption === undefined ? "" : html`<figcaption>${block.caption}</figcaption>`}
        </figure>`;
      }
      case "media": {
        // Only an image of this site the public file rules serve; otherwise nothing, never named.
        const shown = media.get(block.mediaId);
        if (shown === undefined) return "";
        return html`<figure class="page-image">
          <img
            src="/site/media/${shown.mediaId}?v=${shown.version}"
            alt="${block.description}"
            width="${shown.width}"
            height="${shown.height}"
          />${captionHtml(block.caption, citedIn(shown, look.language))}
        </figure>`;
      }
      case "search": {
        // A search box (T-085a): to the site's own search page, no script.
        const id = `page-search-${String(index + 1)}`;
        return html`<form class="page-search" action="/search" method="get" role="search">
            <label for="${id}">${block.label ?? pt(look.language, "public.search.label")}</label>
            <input id="${id}" name="q" type="search" maxlength="${MAX_PUBLIC_SEARCH_QUERY}" />
            <button type="submit">${pt(look.language, "public.search.submit")}</button>
          </form>
          ${advancedPanel({}, undefined, {}, false, undefined, look.language)}`;
      }
      case "featured": {
        // Shown only while the record is public on the site (D-080).
        const entry = isShown(records, block.recordId)
          ? collections.featured.get(block.recordId)
          : undefined;
        if (entry === undefined) return "";
        const image = images.get(block.recordId);
        const href = recordHref(records, entry.id) ?? "";
        return html`<figure class="page-feature">
          ${
            image === undefined
              ? ""
              : html`<a href="${href}"
                  ><img
                    src="${pictureSrc(records, image.recordId, image.fileId)}"
                    alt="${block.description || entry.title}"
                /></a>`
          }
          <figcaption>
            <a href="${href}">${entry.title}</a>
            ${elsewhereModule?.fromSiteHtml(records, entry.id, look.language) ?? ""}
            ${block.caption === undefined ? "" : html`<span>${block.caption}</span>`}
          </figcaption>
        </figure>`;
      }
      case "recent": {
        const entries = collections.recent.slice(0, block.count);
        if (entries.length === 0) return "";
        return html`<section class="page-recent">
          <h2>${block.heading ?? pt(look.language, "public.home.recent")}</h2>
          ${homeCards(entries, undefined, look.language)}
          <p><a href="/browse">${pt(look.language, "public.block.browse_all")}</a></p>
        </section>`;
      }
      case "random": {
        // A few public records at random (S-189b), as the home page's "From the collection".
        const entries = collections.random?.get(index) ?? [];
        if (entries.length === 0) return "";
        return html`<section class="page-random home-section">
          <h2>${block.heading ?? pt(look.language, "public.home.random")}</h2>
          ${randomCards(entries, block.count, undefined, look.language)}
        </section>`;
      }
      case "facets":
        return facetsBlockHtml(
          block.heading ?? pt(look.language, "public.home.browse_collection"),
          collections.facets,
          look.language,
        );
      case "items": {
        // A grid of the unit's public parts; nothing while it isn't public here.
        const unit = records.has(block.recordId) ? collections.units?.get(index) : undefined;
        if (unit === undefined || unit.contents.parts.length === 0) return "";
        const href = `/records/${unit.recordId}`;
        return html`<section class="page-items">
          <h2><a href="${href}">${unit.title}</a></h2>
          <ul class="contents grid">
            ${unit.contents.parts.map(
              (p) => html`<li><a href="/records/${p.id}">${p.title}</a></li>`,
            )}
          </ul>
          ${unit.contents.next ? html`<p><a href="${href}">${pt(look.language, "public.block.see_all_in", { title: unit.title })}</a></p>` : ""}
        </section>`;
      }
      case "decades":
        return decadesBlockHtml(block.heading, collections.decades, look.language);
      case "collections":
        return collectionCardsHtml(block.heading, collections.collectionCards, look.language);
      case "filmstrip": {
        // The chosen records public here that have an image, in a row.
        const shown = block.frames.flatMap((f) => {
          const frame = isShown(records, f.recordId)
            ? collections.frames?.get(f.recordId)
            : undefined;
          return frame === undefined ? [] : [frame];
        });
        if (shown.length === 0) return "";
        return html`<section class="page-filmstrip">
          ${block.heading === undefined ? "" : html`<h2>${block.heading}</h2>`}
          <ul class="filmstrip">
            ${shown.map(
              (f) =>
                html`<li>
                  <a href="${recordHref(records, f.id) ?? ""}"
                    ><img src="${pictureSrc(records, f.id, f.fileId, true)}" alt="" /><span
                      >${f.title}</span
                    ></a
                  >${elsewhereModule?.fromSiteHtml(records, f.id, look.language) ?? ""}
                </li>`,
            )}
          </ul>
        </section>`;
      }
      case "departures": {
        // The newest records as a departure board: date, record, type.
        const entries = collections.recent.slice(0, block.count);
        if (entries.length === 0) return "";
        return html`<section class="page-departures">
          <h2>${block.heading ?? pt(look.language, "public.block.arrivals")}</h2>
          <table class="departures">
            <thead>
              <tr>
                <th scope="col">${pt(look.language, "public.block.date")}</th>
                <th scope="col">${pt(look.language, "public.block.record")}</th>
                <th scope="col">${pt(look.language, "public.block.type")}</th>
              </tr>
            </thead>
            <tbody>
              ${entries.map(
                (e) =>
                  html`<tr>
                    <td>${e.date === undefined ? "" : dateWords(e.date, look.language)}</td>
                    <td><a href="/records/${e.id}">${e.title}</a></td>
                    <td>
                      ${e.type === undefined ? "" : facetLabel("type", e.type, look.language)}
                    </td>
                  </tr>`,
              )}
            </tbody>
          </table>
        </section>`;
      }
      case "postcard": {
        // Shown only while the record is public on the site (D-080).
        const entry = isShown(records, block.recordId)
          ? collections.featured.get(block.recordId)
          : undefined;
        if (entry === undefined) return "";
        const image = images.get(block.recordId);
        const href = recordHref(records, entry.id) ?? "";
        return html`<figure class="page-postcard">
          ${
            image === undefined
              ? ""
              : html`<a href="${href}"
                  ><img
                    src="${pictureSrc(records, image.recordId, image.fileId)}"
                    alt="${block.description || entry.title}"
                /></a>`
          }
          <figcaption>
            <a href="${href}">${entry.title}</a>
            ${elsewhereModule?.fromSiteHtml(records, entry.id, look.language) ?? ""}
            ${block.message === undefined ? "" : html`<p class="postcard-message">${block.message}</p>`}
          </figcaption>
        </figure>`;
      }
      case "map":
        return mapBlockHtml(block, records, collections.map, index, look.language);
      case "recordmap": {
        const maps = collections.recordMaps;
        const view = maps?.views.get(block.linkedPlaces === true);
        return maps === undefined || view === undefined
          ? ""
          : maps.draw(view, {
              ...(block.heading === undefined ? {} : { heading: block.heading }),
              index,
              address: maps.address,
              fullMap: maps.fullMap,
              ...(look.language === undefined ? {} : { language: look.language }),
            });
      }
      case "personnel":
        return collections.people === undefined
          ? ""
          : collections.people.draw(block, collections.people.data);
      case "recordfiles": {
        // Shown only while the record is public on the site (D-080).
        const files = records.has(block.recordId)
          ? collections.recordFiles?.records.get(block.recordId)
          : undefined;
        return files === undefined
          ? ""
          : (collections.recordFiles?.draw(block, files, index, look.language) ?? "");
      }
      case "institution":
        // Shown only while the record is public on the site (D-080).
        return institutionBlockHtml(
          block.heading,
          records.has(block.recordId) ? collections.institutions?.get(block.recordId) : undefined,
          look.language,
        );
      case "tree": {
        const unit = records.has(block.recordId) ? collections.units?.get(index) : undefined;
        if (unit === undefined || unit.contents.parts.length === 0) return "";
        return html`<section class="page-tree">
          <h2><a href="/records/${unit.recordId}">${unit.title}</a></h2>
          ${treeHtml(look, unit.contents.parts)}
          ${unit.contents.cut ? html`<p class="muted">${pt(look.language, "public.part.cut")}</p>` : ""}
        </section>`;
      }
      case "form":
        // Drawn only where forms are taken (T-088h2, D-173), with its seal.
        return form === undefined ? "" : formHtml(block, page.id, form, look.language);
      case "button":
      case "spacer":
      case "divider":
      case "gallery":
      case "video":
      case "accordion":
      case "tabs":
      case "icons":
      case "hero":
        return builderBlockHtml(block, look.language, records, found.pageAddresses, images, media);
    }
  };
  // A page of Blueprint's editor (T-199e): core's engine draws it, and each
  // of Oculus's own widgets is the block it stands for, by the number it has
  // among the page's blocks (`pageBlocksWithGlobals`), as its records were read.
  const shownNow = {
    language: look.language,
    href: (l: SiteMenuLink) => hrefOf(l, records, found.pageAddresses),
    images,
    media,
    records,
  };
  const drawElements = (built: BlueprintPage): SafeHtml => {
    const engine = blueprintEngine();
    const own = new Map<string, (() => SafeHtml | string)[]>();
    for (const { block, elementId, decoration } of engine.elementBlocks(built.elements)) {
      for (const b of block.type === "global" ? blocksOf(block.globalId) : [block]) {
        const index = drawn++;
        if (decoration !== true) {
          own.set(elementId, [...(own.get(elementId) ?? []), () => draw(b, index)]);
        }
      }
    }
    const recordTitle = (id: string) =>
      collections.featured.get(id)?.title ?? collections.frames?.get(id)?.title;
    const elements = engine.withoutEmptySources(built, shownNow, recordTitle);
    const sources =
      found.exhibit !== undefined && found.exhibit.at > 0 && !print
        ? engine.sourcesSection(elements.elements)
        : undefined;
    const pager = sources === undefined ? "" : exhibitHtml(found, look.language, false).bottom;
    return html`<div class="bpb bpb-doc">
      ${engine.blueprintHtml(elements, look, shownNow, {
        ...(sources === undefined || pager === ""
          ? {}
          : { above: { id: sources, what: html`${pager}` } }),
        richText: (content) => richTextParts(content, records, found.pageAddresses),
        recordTitle,
        own: (element, s) => {
          if (element.widgetType === "nav-menu") return html`${siteMenuHtml(look, s.menu)}`;
          if (element.widgetType === "exhibit-pages") {
            const list = exhibitPagesHtml(found, look.language, s.heading);
            listsPages ||= list !== "";
            return html`${list}`;
          }
          if (element.widgetType === "exhibit-card") {
            const cards = collections.exhibitCards;
            const these = cards?.byElement.get(element.id);
            return cards === undefined || these === undefined
              ? html``
              : cards.draw(these, look.language);
          }
          const blocks = own.get(element.id);
          return blocks === undefined ? undefined : html`${blocks.map((one) => one())}`;
        },
        ...(origin === undefined
          ? {}
          : { page: { url: `${origin}${page.address}`, title: page.title } }),
        here: { title: page.title, address: page.address },
        ...(found.pages === undefined ? {} : { pages: found.pages }),
        ...(passedPart("exhibit", found.exhibit?.exhibit) === undefined ? {} : { inExhibit: true }),
      })}
    </div>`;
  };
  /** Whether the page itself lists its exhibit's pages (T-207e), so they aren't listed again under it. */
  let listsPages = false;
  // Each block drawn gets the next number (search boxes' IDs), in reading order.
  let drawn = 0;
  const drawNext = (block: PageBlock) => draw(block, drawn++);
  const blocksOf = globalBlocksOf(found);
  const blocks =
    page.blueprint !== undefined
      ? [drawElements(page.blueprint)]
      : page.layout === undefined
        ? pageBlocksWithGlobals(page, found).map(drawNext)
        : [
            builderLayoutHtml(page.layout, (w) =>
              (w.widget === "global"
                ? blocksOf(String(w.settings.globalId))
                : [{ ...w.settings, type: w.widget } as unknown as PageBlock]
              ).map(drawNext),
            ),
          ];
  // The page's popup (T-088g, D-177): a non-modal box after the page's own
  // content, so it is read after it and covers nothing for screen readers.
  // Its Close button posts a plain form (no script) that sets one small
  // functional cookie, so the box isn't shown again to that visitor
  // (T-088g2, D-203); the box says so, in a notice a visitor can read first.
  const shown = popupBlocks(page, found);
  const popup =
    page.popup === undefined || shown.length === 0 || closed.has(page.popup.globalId)
      ? ""
      : html`<dialog open class="site-popup" aria-labelledby="site-popup-title">
          <h2 id="site-popup-title">${page.popup.title}</h2>
          ${shown.map(drawNext)}
          <p class="popup-note muted">${pt(look.language, "public.popup.cookie")}</p>
          <form method="post" action="${POPUP_CLOSE_PATH}">
            <input type="hidden" name="popup" value="${page.popup.globalId}" />
            <input type="hidden" name="return" value="${page.address}" />
            <button type="submit">${pt(look.language, "public.close")}</button>
          </form>
        </dialog>`;
  // A page with a map may load images from the tile provider (T-086b1).
  const tiles =
    collections.map?.tiles ??
    [...(collections.recordMaps?.views.values() ?? [])].find((v) => v.tiles !== null)?.tiles;
  const drawsMap =
    tiles !== undefined &&
    tiles !== null &&
    // The popup's too (S-177): a map there draws now that its data is read.
    (blocks.some((b) => b.toString().includes('class="map"')) ||
      popup.toString().includes('class="map"'));
  // Drawn once: at the end, unless they are above the page's sources (S-2730).
  const exhibit = {
    ...exhibitHtml(found, look.language, listsPages),
    ...(blocks.some((b) => b.toString().includes('class="exhibit-pager"')) ? { bottom: "" } : {}),
  };
  const lesson =
    page.lesson === undefined || lessons === undefined
      ? undefined
      : lessons.lessonHtml(
          look,
          { address: page.address, lesson: page.lesson },
          {
            titles: new Map(
              page.lesson.records.flatMap((id) => {
                const entry = isShown(records, id) ? collections.featured.get(id) : undefined;
                return entry === undefined ? [] : [[id, entry.title] as const];
              }),
            ),
            images,
            records,
            from: (id) => elsewhereModule?.fromSiteHtml(records, id, look.language) ?? "",
            print,
          },
        );
  return pageReply(
    status,
    layout(look, {
      title: page.title,
      ...(print ? { alone: true as const, banner: false } : {}),
      main: print
        ? html`<h1>${page.title}</h1>
            ${lesson?.top} ${blocks} ${lesson?.bottom}
            ${elsewhereModule?.elsewhereHtml(records, look.language) ?? ""}
            <p class="muted">
              ${pt(look.language, "public.lessons.from_site", { site: look.siteName, address: `${origin ?? ""}${page.address}` })}
            </p>`
        : html`<h1${overTitle(page) ? html` class="title-over"` : ""}>${page.title}</h1>
            ${exhibit.top} ${lesson?.top} ${blocks} ${lesson?.bottom}
            ${elsewhereModule?.elsewhereHtml(records, look.language) ?? ""}
            ${exhibit.bottom}${popup}${readsExhibit(found, blocks) ? exhibitScript(look.language) : ""}`,
      ...(page.blueprint !== undefined
        ? {
            blueprint: true as const,
            stylesheet: `${PAGE_STYLES_PATH}/${page.id}.css?v=${blueprintEngine().blueprintPageVersion(page, shownNow)}`,
          }
        : page.layout === undefined
          ? {}
          : {
              stylesheet: `${PAGE_STYLES_PATH}/${page.id}.css?v=${pageStyles(page.layout, look).version}`,
            }),
    }),
    {
      editPageId: page.id,
      // A builder page's Edit page opens the builder (T-131q).
      ...(isBuilderPage(page) ? { editInBuilder: true } : {}),
      ...(drawsMap ? { imageOrigin: tileOrigin(tiles) } : {}),
      // A video (T-131n) plays in a frame from YouTube's or Vimeo's privacy-enhanced address.
      ...([...blocks, popup].some((b) => b.toString().includes('class="page-video"'))
        ? { videos: true }
        : {}),
      // A recording (T-200d3) plays this host's own file, as on its item's page.
      ...([...blocks, popup].some((b) => b.toString().includes('class="item-recording"'))
        ? { recordings: true }
        : {}),
      // A search box's advanced panel (S-196) loads /site/search.js; exhibits' cards that fade, their own (S-1320).
      // An exhibit's page, its own (S-2430).
      ...((found.exhibit !== undefined && !print) ||
      blocks.some((b) =>
        /class="advanced-search"|data-tour=|data-random-more|data-list-tools|class="xcards-bar"/.test(
          b.toString(),
        ),
      )
        ? { script: true }
        : {}),
    },
  );
}

/** Whether the page's first section hides the title above it (S-3720): only screen readers get it. */
function overTitle(page: SitePage): boolean {
  return page.blueprint?.elements[0]?.settings.over_title === "yes";
}

/** Whether an exhibit's page has anything its script serves: a picture to open, or a link to a record. */
function readsExhibit(found: PublicSitePage, blocks: unknown): boolean {
  if (passedPart("exhibit", found.exhibit?.exhibit) === undefined) return false;
  return /<img|\/records\//.test(String(blocks));
}

/** What an exhibit's page loads for its photos and links (S-2430, S-2440), with its words. */
function exhibitScript(language?: string): SafeHtml {
  const words = {
    ...viewerWords(language),
    "data-w-zoom-script": `/site/zoom.js?v=${ZOOM_VERSION}`,
    "data-w-open-larger": pt(language, "public.image.open_larger", { title: "{title}" }),
    "data-w-open": pt(language, "public.link_card.open"),
    "data-w-loading": pt(language, "public.link_card.loading"),
    "data-w-new-tab": pt(language, "public.blueprint.new_tab"),
    // The story beside a photo (S-2740).
    "data-w-status": pt(language, "public.image.status", { n: "{n}", total: "{total}" }),
    "data-w-show": pt(language, "public.image.show", { n: "{n}", total: "{total}" }),
    "data-w-previous": pt(language, "public.image.previous"),
    "data-w-next": pt(language, "public.image.next"),
    "data-w-see-record": pt(language, "public.image.see_record"),
  };
  return html`<script src="/site/exhibit.js?v=${EXHIBIT_VERSION}" ${attributes(words)}></script>`;
}

/** The picture viewer's words, as data for the one script that serves every language. */
const viewerWords = (language?: string) => ({
  "data-w-zoom-in": pt(language, "public.image.zoom_in"),
  "data-w-zoom-out": pt(language, "public.image.zoom_out"),
  "data-w-zoom-fit": pt(language, "public.image.zoom_fit"),
  "data-w-zoom-close": pt(language, "public.image.zoom_close"),
  "data-w-zoomed": pt(language, "public.image.zoomed", { percent: "{percent}" }),
  "data-w-help": pt(language, "public.image.zoom_help", { title: "{title}" }),
  "data-w-larger": pt(language, "public.image.larger"),
  "data-w-close-larger": pt(language, "public.image.close"),
  "data-w-close": pt(language, "public.close"),
  "data-w-story-previous": pt(language, "public.pager.previous"),
  "data-w-story-next": pt(language, "public.pager.next"),
  // Turning it to look (S-2790).
  "data-w-turn-photo": pt(language, "public.image.turn"),
  "data-w-turn-left": pt(language, "public.image.turn_left"),
  "data-w-turn-right": pt(language, "public.image.turn_right"),
  "data-w-turn-flip": pt(language, "public.image.turn_flip"),
  "data-w-turn-hand": pt(language, "public.image.turn_hand"),
  "data-w-turn-degrees": pt(language, "public.image.turn_degrees", { n: "{n}" }),
  "data-w-turn-restore": pt(language, "public.image.turn_restore"),
  "data-w-turn-note": pt(language, "public.image.turn_note"),
});

/** "1 March 2026" for `2026-03-01`. */
function dayWords(day: string, language?: string): string {
  const [year = "", m, d] = day.split("-");
  return pt(language, "public.date.day_first", {
    day: String(Number(d)),
    month: monthName(Number(m), language),
    year,
  });
}

/** The days an exhibit is on view, in words; undefined for one with none set. */
export function exhibitDays(
  { opensOn, closesOn }: { readonly opensOn?: string; readonly closesOn?: string },
  language?: string,
): string | undefined {
  if (opensOn !== undefined && closesOn !== undefined) {
    return pt(language, "public.exhibit.on_view", {
      from: dayWords(opensOn, language),
      to: dayWords(closesOn, language),
    });
  }
  if (opensOn !== undefined) {
    return pt(language, "public.exhibit.on_view_from", { from: dayWords(opensOn, language) });
  }
  return closesOn === undefined
    ? undefined
    : pt(language, "public.exhibit.on_view_until", { to: dayWords(closesOn, language) });
}

/**
 * The list of an exhibit's pages, on its cover: under everything else, or
 * where the page has the element for it (T-207e), with its own heading.
 * Nothing on any other page.
 */
function exhibitPagesHtml(
  found: PublicSitePage,
  language?: string,
  heading?: unknown,
): SafeHtml | string {
  if (found.exhibit?.at !== 0) return "";
  const exhibit = passedPart("exhibit", found.exhibit.exhibit);
  // Only addresses core would accept become links (never `javascript:` and the like).
  const [, ...pages] = found.exhibit.parts.filter((p) => isPageAddress(p.address));
  if (exhibit === undefined || pages.length === 0) return "";
  const said = typeof heading === "string" ? heading.trim() : "";
  const label = pt(language, "public.exhibit.label", { title: exhibit.title });
  const top = html`<h2>${said === "" ? pt(language, "public.exhibit.contents") : said}</h2>`;
  const linkOf = (p: ExhibitPart) => html`<li><a href="${p.address}">${p.title}</a></li>`;
  const chapters = exhibitChapters(exhibit.menu, pages, pt(language, "public.exhibit.more_pages"));
  if (chapters === undefined) {
    return html`<nav class="exhibit-menu" aria-label="${label}">
      ${top}
      <ol>
        ${pages.map(linkOf)}
      </ol>
    </nav>`;
  }
  // One of the heading and the summary shows: the heading where there is room
  // for every chapter open, the summary where each opens at a tap.
  return html`<nav class="exhibit-menu" aria-label="${label}">
    ${top}
    <div class="exhibit-chapters">
      ${chapters.map(
        (c) =>
          html`<div>
            <h3>${c.name}</h3>
            <details>
              <summary>${c.name}</summary>
              <ul>
                ${c.pages.map(linkOf)}
              </ul>
            </details>
          </div>`,
      )}
    </div>
  </nav>`;
}

/**
 * An exhibit's pages by chapter (S-2300): each drop-down of its menu is one,
 * with the live pages under it in the menu's order, and pages in none come
 * last, under `rest`. Every page is there once. Undefined with fewer than two
 * drop-downs that hold pages, when one plain list says as much.
 */
function exhibitChapters(
  menu: Exhibit["menu"],
  pages: readonly ExhibitPart[],
  rest: string,
): readonly { readonly name: string; readonly pages: readonly ExhibitPart[] }[] | undefined {
  const left = new Map(pages.map((p) => [p.id, p]));
  const chapters: { name: string; pages: ExhibitPart[] }[] = [];
  for (const { label, link, children } of menu ?? []) {
    const its: ExhibitPart[] = [];
    // The drop-down's own page first, then those under it.
    const links =
      children === undefined || children.length === 0 ? [] : [link, ...children.map((c) => c.link)];
    for (const to of links) {
      const page = to?.type === "page" ? left.get(to.pageId) : undefined;
      if (page === undefined) continue;
      left.delete(page.id);
      its.push(page);
    }
    if (its.length > 0) chapters.push({ name: label, pages: its });
  }
  if (chapters.length < 2) return undefined;
  if (left.size > 0) chapters.push({ name: rest, pages: [...left.values()] });
  return chapters;
}

/**
 * A page's exhibit (T-088i1, D-175): on its cover, the summary, the days it
 * is on view and the exhibit's own menu; on one of its pages, where it
 * belongs and buttons to the page before and after. Nothing when the page is
 * in no exhibit or core refuses the stored one.
 */
function exhibitHtml(
  found: PublicSitePage,
  language: string | undefined,
  /** Its cover lists its pages with an element of its own (T-207e). */
  listed: boolean,
): { top: SafeHtml | string; bottom: SafeHtml | string } {
  const none = { top: "", bottom: "" };
  if (found.exhibit === undefined) return none;
  const exhibit = passedPart("exhibit", found.exhibit.exhibit);
  if (exhibit === undefined) return none;
  const { at, of } = found.exhibit;
  // Only addresses core would accept become links (never `javascript:` and the like).
  const [cover, ...pages] = found.exhibit.parts.filter((p) => isPageAddress(p.address));
  if (cover === undefined) return none;
  const label = pt(language, "public.exhibit.label", { title: exhibit.title });
  if (at === 0) {
    const days = exhibitDays(exhibit, language);
    return {
      top: html`${exhibit.summary === undefined ? "" : html`<p class="exhibit-summary">${exhibit.summary}</p>`}
      ${days === undefined ? "" : html`<p class="muted">${days}</p>`}`,
      bottom: listed ? "" : exhibitPagesHtml(found, language),
    };
  }
  // The cover, then the page before this one (when that isn't the cover), and the one after.
  const before = at > 1 ? pages[0] : cover;
  const after = pages[at > 1 ? 1 : 0];
  // Built here so Prettier can't wrap the template and add spaces to the line.
  const partOf = pt(language, "public.exhibit.part_of");
  const pageOf = pt(language, "public.exhibit.page_of", { page: at, pages: of });
  const link = html`<a href="${cover.address}">${exhibit.title}</a>`;
  return {
    top: html`<p class="exhibit-of">${partOf} ${link}${pageOf}</p>`,
    bottom: exhibitPagerHtml(language, label, cover, before, after),
  };
}

/**
 * The address a request's path asks for, as pages store theirs (lower
 * case, no trailing slash, no query), or `undefined` when it can't be one.
 */
export function addressOf(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  const path = url.split(/[?#]/, 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const trimmed = decoded.length > 1 && decoded.endsWith("/") ? decoded.slice(0, -1) : decoded;
  const address = trimmed.toLowerCase();
  return isSitePageAddress(address) ? address : undefined;
}

/** What a news or events address asks for (T-088j2), or undefined when it isn't one. */
export type NewsAddress =
  | { readonly kind: "news"; readonly page: number }
  | { readonly kind: "post"; readonly slug: string }
  | { readonly kind: "events"; readonly page: number }
  | { readonly kind: "event"; readonly id: string };

/** The most pages of news or events reached by `?page=`. */
export const MAX_NEWS_PAGES = 50;

/**
 * `/news`, `/news/<slug>`, `/events` and `/events/<id>` (a trailing slash
 * ignored); the lists take `?page=N` (1 to `MAX_NEWS_PAGES`), once. Anything
 * else under them, a malformed or repeated page, or a page on one item, is
 * undefined: the same page-not-found page as every unknown path.
 */
export function newsAddressOf(url: string | undefined): NewsAddress | undefined {
  if (url === undefined) return undefined;
  const [rawPath = "", query = ""] = url.split("#", 1)[0]?.split("?", 2) ?? [];
  let path: string;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    return undefined;
  }
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const parts = path.split("/").slice(1);
  if (parts[0] !== "news" && parts[0] !== "events") return undefined;
  const params = new URLSearchParams(query);
  const pages = params.getAll("page");
  if (pages.length > 1) return undefined;
  let page = 1;
  if (pages.length === 1) {
    const text = pages[0] ?? "";
    if (!/^[1-9][0-9]{0,2}$/.test(text) || Number(text) > MAX_NEWS_PAGES) return undefined;
    page = Number(text);
  }
  if (parts.length === 1) return { kind: parts[0] === "news" ? "news" : "events", page };
  if (parts.length !== 2 || pages.length > 0) return undefined;
  const item = parts[1] ?? "";
  if (parts[0] === "news") return isNewsSlug(item) ? { kind: "post", slug: item } : undefined;
  return isRecordId(item) ? { kind: "event", id: item } : undefined;
}

/** A news or events address back as its path, without its page (S-626). */
export function newsPath(asked: NewsAddress): string {
  switch (asked.kind) {
    case "post":
      return `/news/${asked.slug}`;
    case "event":
      return `/events/${asked.id}`;
    default:
      return `/${asked.kind}`;
  }
}

/** A post's day, written out ("1 December 2026"). */
export function newsDay(date: string, language?: string): string {
  return dayWords(date, language);
}

/** The parts of `date` in `zone` that `options` asks for, by type. */
function partsOf(
  date: Date,
  zone: string,
  options: Intl.DateTimeFormatOptions,
  language = "en-GB",
): Partial<Record<Intl.DateTimeFormatPartTypes, string>> {
  const out: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const part of new Intl.DateTimeFormat(language, {
    ...options,
    timeZone: zone,
  }).formatToParts(date)) {
    out[part.type] = part.value;
  }
  return out;
}

/** "Thursday 10 December 2026" in `zone`, put together from parts (ICU's punctuation varies). */
function dayIn(date: Date, zone: string, language?: string): string {
  const english = /^en(?:-|$)/i.test(language ?? "en");
  const p = partsOf(
    date,
    zone,
    { weekday: "long", day: "numeric", month: "long", year: "numeric" },
    english ? undefined : language,
  );
  return pt(language, "public.event.day", {
    weekday: p.weekday ?? "",
    day: p.day ?? "",
    month: p.month ?? "",
    year: p.year ?? "",
  });
}

/** "18:00" in `zone`. */
function timeIn(date: Date, zone: string): string {
  const p = partsOf(date, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${p.hour ?? ""}:${p.minute ?? ""}`;
}

/** An event's time in the organization's zone ("Thursday 10 December 2026, 12:00 to 13:30 CST"). */
export function eventTime(event: SiteEvent, timeZone: string, language?: string): string {
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
  } catch {
    zone = "UTC";
  }
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  // The zone's short name as American English writes it ("CST"; British English gives "GMT-6").
  const name =
    new Intl.DateTimeFormat("en-US", { timeZoneName: "short", timeZone: zone })
      .formatToParts(end)
      .find((p) => p.type === "timeZoneName")?.value ?? zone;
  const day = dayIn(start, zone, language);
  const lastDay = dayIn(end, zone, language);
  const times = { day, from: timeIn(start, zone), to: timeIn(end, zone), zone: name };
  return day === lastDay
    ? pt(language, "public.event.one_day", times)
    : pt(language, "public.event.days", { ...times, lastDay });
}

function pager(look: Look, base: string, page: number, more: boolean): SafeHtml | string {
  if (page <= 1 && !more) return "";
  return html`<nav class="pager" aria-label="${pt(look.language, "public.pager.label")}">
    ${page > 1 ? html`<a href="${base}?page=${page - 1}" rel="prev">${pt(look.language, "public.pager.newer")}</a>` : ""}
    ${
      more && page < MAX_NEWS_PAGES
        ? html`<a href="${base}?page=${page + 1}" rel="next"
            >${pt(look.language, "public.pager.older")}</a
          >`
        : ""
    }
  </nav>`;
}

/**
 * A list's page (T-205e): the title, its words and the rest one after
 * another in their usual order, or as the site arranged them, with its
 * wording. A title that says more than the page's name (a search's results,
 * one letter's words) is `fixed`: no wording replaces it.
 */
export function listPage(
  look: Look,
  key: ArrangedPageKey,
  page: {
    /** The page's heading, and what the browser's tab says when that is something else. */
    readonly title: string;
    readonly tab?: string;
    /** After the tab's words: "page 2". */
    readonly suffix?: string;
    readonly fixed?: boolean;
    /** The words under the title, quieter than the rest unless they are `plain`. */
    readonly lead?: string | undefined;
    readonly plain?: true;
    /** 503: what it lists isn't ready yet; 404: nothing has what was asked for. */
    readonly status?: 200 | 404 | 503;
    /** It loads one of the site's own scripts. */
    readonly script?: boolean;
    /** Where its map's tiles come from (T-211). */
    readonly imageOrigin?: string | undefined;
    /** Its other parts, in their usual order. */
    readonly parts: Pieces;
  },
): PageReply {
  const arranged = arrangedPage(look, key);
  const own = page.fixed === true ? undefined : arranged?.words("title");
  const lead = arranged?.words("lead") ?? page.lead;
  const pieces: Pieces = {
    title: html`<h1>${own ?? page.title}</h1>`,
    lead:
      lead === undefined
        ? ""
        : page.plain === true
          ? html`<p>${lead}</p>`
          : html`<p class="muted">${lead}</p>`,
    ...page.parts,
  };
  return pageReply(
    page.status ?? 200,
    layout(look, {
      title: `${own ?? page.tab ?? page.title}${page.suffix ?? ""}`,
      main:
        arranged === undefined
          ? html`${Object.values(pieces).map((piece) => html`${piece} `)}`
          : arranged.draw("arrangedList", pieces),
    }),
    {
      ...(page.script === true ? { script: true } : {}),
      ...(page.imageOrigin === undefined ? {} : { imageOrigin: page.imageOrigin }),
    },
  );
}

/** A post's picture where the site may show it now (S-2850). */
export interface NewsPicture {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}
const newsPicture = (picture: NewsPicture | undefined, alt?: string): SafeHtml | "" =>
  picture === undefined
    ? ""
    : html`<img
        class="news-picture"
        src="${picture.src}"
        alt="${alt ?? picture.alt}"
        width="${picture.width}"
        height="${picture.height}"
      />`;

/** The site's news (T-088j2): one page of published posts, newest first. */
export function newsListPage(
  look: Look,
  list: { readonly posts: readonly NewsPost[]; readonly page: number; readonly more: boolean },
  pictures: ReadonlyMap<string, NewsPicture> = new Map(),
): PageReply {
  const items = list.posts.map(
    (post) =>
      html`<li>
        ${newsPicture(pictures.get(post.mediaId ?? ""), "")}
        <h2><a href="/news/${post.slug}">${post.title}</a></h2>
        <p class="muted">
          <time datetime="${post.date}">${newsDay(post.date, look.language)}</time>
        </p>
        <p>${post.paragraphs[0] ?? ""}</p>
      </li>`,
  );
  return listPage(look, "news", {
    title: pt(look.language, "public.news.title"),
    parts: {
      list:
        list.posts.length === 0
          ? html`<p>${pt(look.language, "public.news.none")}</p>`
          : html`<ul class="news-list">
              ${items}
            </ul>`,
      page_numbers: pager(look, "/news", list.page, list.more),
    },
  });
}

/** One published news post (T-088j2). */
export function newsPostPage(look: Look, post: NewsPost, picture?: NewsPicture): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: post.title,
      main: html`<article>
        <h1>${post.title}</h1>
        <p class="muted">
          <time datetime="${post.date}">${newsDay(post.date, look.language)}</time>
        </p>
        ${newsPicture(picture)} ${post.paragraphs.map((p) => html`<p>${p}</p>`)}
        <p><a href="/news">${pt(look.language, "public.news.all")}</a></p>
      </article>`,
    }),
  );
}

/** The site's coming events (T-088j2): published ones not yet over, soonest first. */
export function eventsListPage(
  look: Look,
  list: {
    readonly events: readonly { readonly id: string; readonly event: SiteEvent }[];
    readonly page: number;
    readonly more: boolean;
    readonly timeZone: string;
  },
): PageReply {
  const items = list.events.map(
    ({ id, event }) =>
      html`<li>
        <h2><a href="/events/${id}">${event.title}</a></h2>
        <p>
          <time datetime="${event.startsAt}">${eventTime(event, list.timeZone, look.language)}</time
          >${event.place === undefined ? "" : html`<br />${event.place}`}
        </p>
      </li>`,
  );
  return listPage(look, "events", {
    title: pt(look.language, "public.events.title"),
    parts: {
      list:
        list.events.length === 0
          ? html`<p>${pt(look.language, "public.events.none")}</p>`
          : html`<ul class="news-list">
              ${items}
            </ul>`,
      page_numbers: pager(look, "/events", list.page, list.more),
    },
  });
}

/** One published event (T-088j2), its time in the organization's zone. */
export function eventPage(look: Look, event: SiteEvent, timeZone: string): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: event.title,
      main: html`<article>
        <h1>${event.title}</h1>
        <p>
          <time datetime="${event.startsAt}">${eventTime(event, timeZone, look.language)}</time>
        </p>
        ${event.place === undefined ? "" : html`<p>${event.place}</p>`}
        ${event.paragraphs.map((p) => html`<p>${p}</p>`)}
        <p><a href="/events">${pt(look.language, "public.events.all")}</a></p>
      </article>`,
    }),
  );
}

/** The page-not-found page (D-133): the same for every path nothing answers. */
/** What the default home page shows from the collection (D-222, T-113). */
/**
 * A home page card: a record, and the picture shown for it when it has one:
 * its own first image, or for an item its first scan's (S-182, S-189).
 */
export type HomeCard = BrowseEntry & {
  /** How far it is from the place whose page shows it (T-213). */
  readonly away?: string;
  readonly fileId?: string;
  /**
   * No picture shown because a published asset standing for it is hidden
   * from the public (T-132c): "Available to view in person" instead.
   */
  readonly inPerson?: boolean;
  /** The record the picture belongs to, when it isn't the card's own (a scan). */
  readonly pictureOf?: string;
  /** The words searched for, found on its pages (S-454): its link asks the item page to mark them. */
  readonly findWords?: string;
};

export interface HomeContent {
  /** The newest public records, each with its first served image when it has one. */
  readonly recent: readonly HomeCard[];
  /** A few records picked at random on each visit (S-189), shown as the same cards. */
  readonly random?: readonly HomeCard[];
  /** The site's public types, subjects and decades, with counts. */
  readonly facets?: SearchFacets;
}

/** How many "Random items" blocks one page reads (S-189b); later ones show nothing. */
export const MAX_PAGE_RANDOM_BLOCKS = 3;

/** How many records the home page's "From the collection" shows (S-189). */
export const HOME_RANDOM_COUNT = 4;
/** How many others of its collection an item's page shows (S-1020). */
export const MORE_FROM_COUNT = 4;
/** How many random records a page that may be saved carries, to show others at each visit (S-1004). */
export const RANDOM_POOL = 40;

/** How many of the newest records the default home page shows (T-113). */
export const HOME_RECENT_COUNT = 8;

/** The header's menu when the site has none of its own (T-113). */
export function defaultMainMenu(language?: string): readonly DrawnLink[] {
  return [
    { label: pt(language, "public.nav.home"), href: "/" },
    { label: pt(language, "public.nav.browse"), href: "/browse" },
    { label: pt(language, "public.search.submit"), href: "/search" },
  ];
}

/**
 * The home page of a site with no live page at `/` (D-222), laid out like
 * the archive home in the mockup (T-113): a search hero with the site's
 * description and a few subjects to try, the public types as tiles, the
 * newest records as picture cards, and the decades. Everything comes from
 * what is public on the site; a section with nothing to show is left out. A
 * live page at `/` replaces it.
 */
export function defaultHomePage(look: Look, home: HomeContent = { recent: [] }): PageReply {
  const arranged = arrangedPage(look, "home");
  const lead =
    look.search?.description !== undefined && look.search.description !== ""
      ? look.search.description
      : pt(look.language, "public.home.lead", { site: look.siteName });
  const types = home.facets?.types ?? [];
  const tries = (home.facets?.subjects ?? []).slice(0, 4);
  const title = html`<h1 id="home-title">${look.siteName}</h1>`;
  const searchLabel = arranged?.words("search") ?? pt(look.language, "public.search.label");
  const leadHtml = html`<p class="home-lead">${arranged?.words("lead") ?? lead}</p>`;
  const search = html`<form class="home-search" action="/search" method="get" role="search">
    <div class="home-search-q">
      <label for="home-q">${searchLabel}</label>
      <input
        id="home-q"
        name="q"
        type="search"
        maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
        placeholder="${pt(look.language, "public.search.placeholder")}"
      />
    </div>
    ${
      types.length === 0
        ? ""
        : html`<div class="home-search-type">
            <label for="home-type">${pt(look.language, "public.search.type")}</label>
            <select id="home-type" name="type">
              <option value="">${pt(look.language, "public.search.all_types")}</option>
              ${types.map(
                (t) =>
                  html`<option value="${t.value}">
                    ${facetLabel("type", t.value, look.language)}
                  </option>`,
              )}
            </select>
          </div>`
    }
    <button type="submit">${pt(look.language, "public.search.submit")}</button>
  </form>`;
  const advanced = advancedPanel({}, home.facets, {}, false, home.facets?.decades, look.language);
  const triesHtml =
    tries.length === 0
      ? ""
      : html`<p class="home-tries">
          <span>${pt(look.language, "public.home.try")}</span>
          ${tries.map(
            (t) => html`<a href="${searchHref("", { subject: t.value })}">${t.value}</a>`,
          )}
        </p>`;
  const headings = {
    types: arranged?.words("types") ?? pt(look.language, "public.home.browse_collection"),
    recent: arranged?.words("recent") ?? pt(look.language, "public.home.recent"),
    random: arranged?.words("random") ?? pt(look.language, "public.home.random"),
  };
  const typeTiles =
    types.length === 0
      ? ""
      : html`<section class="home-section" aria-labelledby="home-types">
          <div class="home-section-head">
            <h2 id="home-types">${headings.types}</h2>
            <a href="/browse">${pt(look.language, "public.home.browse_everything")}</a>
          </div>
          <ul class="home-tiles">
            ${types.map(
              (t) =>
                html`<li>
                  <a href="${searchHref("", { type: t.value })}"
                    ><img
                      class="home-tile-icon"
                      src="/site/artifact-icons/${categoryIconFor(look.search, t.value, facetLabel("type", t.value))}.svg"
                      alt=""
                      width="48"
                      height="48"
                    /><span class="home-tile-name"
                      >${facetLabel("type", t.value, look.language)}</span
                    ><span class="muted"
                      >${pt(look.language, "public.home.records", { count: t.count })}</span
                    ></a
                  >
                </li>`,
            )}
          </ul>
        </section>`;
  const recent =
    home.recent.length === 0
      ? html`<section class="home-section panel">
          <h2>${pt(look.language, "public.home.collection")}</h2>
          <p>
            ${pt(look.language, "public.home.empty")}
            <a href="/search">${pt(look.language, "public.search.label")}</a>
          </p>
        </section>`
      : html`<section class="home-section" aria-labelledby="home-recent">
          <div class="home-section-head">
            <h2 id="home-recent">${headings.recent}</h2>
            <a href="/browse">${pt(look.language, "public.home.browse_everything")}</a>
          </div>
          ${homeCards(home.recent, look.search, look.language)}
        </section>`;
  const random =
    home.random === undefined || home.random.length === 0
      ? ""
      : html`<section class="home-section" aria-labelledby="home-random">
          <div class="home-section-head">
            <h2 id="home-random">${headings.random}</h2>
            <a href="/browse">${pt(look.language, "public.home.browse_everything")}</a>
          </div>
          ${randomCards(home.random, HOME_RANDOM_COUNT, look.search, look.language)}
        </section>`;
  const decades = decadesBlockHtml(arranged?.words("decades"), home.facets?.decades, look.language);
  return pageReply(
    200,
    layout(look, {
      title: look.siteName,
      main:
        arranged === undefined
          ? html`<section class="home-hero" aria-labelledby="home-title">
                ${title} ${leadHtml} ${search} ${advanced} ${triesHtml}
              </section>
              ${typeTiles}${random}${recent}${decades}`
          : // Arranged by the site (T-205g).
            arranged.draw("arrangedHome", {
              title,
              lead: leadHtml,
              search,
              advanced,
              tries: triesHtml,
              types: typeTiles,
              random,
              recent,
              decades,
            }),
      banner: true,
    }),
    { script: true },
  );
}

/**
 * The icon a browse category shows (T-124i): the site's own choice for the
 * record type, else the name-based guess.
 */
function categoryIconFor(
  search: SiteSearchSettings | undefined,
  type: string,
  label: string,
): string {
  const chosen = search?.categoryIcons?.[type];
  return chosen !== undefined && isArtifactIconId(chosen) ? chosen : artifactIconFor(label);
}

/** The home page's picture cards (T-113, S-189). */
function homeCards(
  cards: readonly HomeCard[],
  search?: SiteSearchSettings,
  language?: string,
): SafeHtml {
  return html`<ul class="home-cards">
    ${cards.map(
      (e) =>
        html`<li>
          <a href="${resultHref(e)}">
            ${
              e.fileId === undefined && e.inPerson === true
                ? inPersonHtml(e.id, "card", language)
                : e.fileId === undefined
                  ? html`<span class="home-card-picture home-card-empty" aria-hidden="true"
                      ><img
                        src="/site/artifact-icons/${categoryIconFor(search, e.type ?? "", e.type === undefined ? "" : facetLabel("type", e.type))}.svg"
                        alt=""
                        width="64"
                        height="64"
                    /></span>`
                  : html`<img
                      class="home-card-picture"
                      src="/site/images/${e.pictureOf ?? e.id}/${e.fileId}?size=card"
                      alt=""
                      loading="lazy"
                    />`
            }
            ${e.type === undefined ? "" : html`<span class="home-card-type">${facetLabel("type", e.type, language)}</span>`}
            <span class="home-card-title">${e.title}</span>
            ${e.date === undefined ? "" : html`<span class="muted">${dateWords(e.date, language)}</span>`}
            ${e.away === undefined ? "" : html`<span class="muted">${e.away}</span>`}
          </a>
        </li>`,
    )}
  </ul>`;
}

/**
 * Records picked at random (S-189): the first `count` as cards. A page that
 * may be saved carries more of them (S-1004), in a `<template>` whose
 * pictures no browser loads: /site/random.js shows another few at each
 * visit, so a saved page's picks still change. Without scripts, the first.
 */
function randomCards(
  cards: readonly HomeCard[],
  count: number,
  search?: SiteSearchSettings,
  language?: string,
): SafeHtml {
  const more = cards.slice(count);
  return html`${homeCards(cards.slice(0, count), search, language)}${
    more.length === 0
      ? ""
      : html`<template data-random-more>${homeCards(more, search, language)}</template>
          <script src="/site/random.js?v=${RANDOM_VERSION}"></script>`
  }`;
}

/**
 * The thumbnail a card shows under a largest public side (T-158b, D-432):
 * the 480-pixel one, or the 160-pixel one when the cap is smaller (the
 * smallest cap, 200, is above it), so a card never shows more than the cap.
 */
export function cardSizeUnder(largestSide: number | undefined): "medium" | "small" {
  return largestSide !== undefined && largestSide < THUMBNAIL_BOXES.medium ? "small" : "medium";
}

/**
 * A public card's picture (S-194, D-270): the content's cached medium
 * thumbnail (480 pixels, M-003's cache), or `undefined`, and then the
 * original is served. Nothing is decoded here: a miss (or a placeholder
 * whose wait is over) leaves a note for the background job, best effort.
 */
async function cardPicture(
  organizationId: OrganizationId,
  file: {
    readonly sha256: string;
    readonly size: number;
    readonly mediaType: string;
    /** The file's recipe (S-437b3, D-430): the card is the adjusted picture. */
    readonly adjust?: ImageAdjustment | undefined;
    /** A largest public side (T-158b): below the card's 480 pixels, the small one. */
    readonly largestSide?: number | undefined;
  },
  store: FileStore,
  /** A watermark (T-158d2): the card is the marked picture. */
  mark?: ThumbnailMark,
): Promise<Uint8Array | undefined> {
  if (file.size > MAX_THUMBNAIL_SOURCE_BYTES) return undefined;
  const size = cardSizeUnder(file.largestSide);
  const cached = await store
    .readThumbnail(organizationId, file.sha256, size, await thumbnailAdjustKeyOf(file.adjust, mark))
    .catch(() => undefined);
  if (cached instanceof Uint8Array) return cached;
  const waiting =
    cached === "none" ||
    (cached !== undefined && Date.now() - cached.timedOutAt < THUMBNAIL_RETRY_MS);
  if (!waiting) {
    await store
      .wantThumbnail(organizationId, file.sha256, size, {
        mediaType: file.mediaType,
        bytes: file.size,
        adjust: file.adjust,
        mark,
      })
      .catch(() => undefined);
  }
  return undefined;
}

export function notFoundPage(look: Look): PageReply {
  const { language } = look;
  const arranged = arrangedPage(look, "not_found");
  const heading = arranged?.words("title") ?? pt(language, "public.not_found.title");
  const title = html`<h1>${heading}</h1>`;
  const message = html`<p>
    ${arranged?.words("message") ?? pt(language, "public.not_found.text")}
  </p>`;
  // On every missing page alike (D-133): it says nothing about this address.
  const account =
    look.visitorSignIn === true
      ? html`<p>
          ${pt(language, "public.account.not_found")}
          <a href="/site/account">${pt(language, "public.account.link")}</a>
        </p>`
      : "";
  const homeWords =
    arranged?.words("home") ?? pt(language, "public.go_home", { site: look.siteName });
  const home = html`<p><a href="/">${homeWords}</a></p>`;
  return pageReply(
    404,
    layout(look, {
      title: heading,
      main:
        arranged === undefined
          ? html`${title}
              <div class="panel">${message} ${account} ${home}</div>`
          : arranged.draw("arrangedPanel", {
              title,
              message,
              // A new site has this from the start, and any other once it arranges the page (T-205g).
              search: html`<form class="page-search" action="/search" method="get" role="search">
                <label for="missing-q"
                  >${arranged.words("search") ?? pt(language, "public.search.label")}</label
                >
                <input
                  id="missing-q"
                  name="q"
                  type="search"
                  maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
                />
                <button type="submit">${pt(language, "public.search.submit")}</button>
              </form>`,
              account,
              home,
            }),
    }),
  );
}

/**
 * Logo streams one client address may have open at once (Stage 2 review):
 * more than a published file's four, since every visitor behind one address
 * loads the logo with a page, but never without end.
 */
export const MAX_LOGO_STREAMS = 16;

/**
 * Streams of a site's own images (`/site/media`, `/site/images`) one
 * client address may have open at once (S-412): a page loads many at once
 * (a gallery, a page of cards), so more than the logo's, but never without
 * end; each kept to the minimum rate as the logo is.
 */
export const MAX_SITE_IMAGE_STREAMS = 32;

/** "14 KB", "3.1 MB": a file's size for people. */
export function sizeText(bytes: number, language?: string): string {
  if (bytes < 1024) return pt(language, "public.file.bytes", { count: bytes });
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit] ?? "TB"}`;
}

/** What kind of file it is, in words, by its sniffed type. */
export function kindText(mediaType: string, language?: string): string {
  if (mediaType.startsWith("image/")) {
    return pt(language, "public.file.image", { format: mediaType.slice(6).toUpperCase() });
  }
  if (mediaType === "application/pdf") return "PDF";
  if (mediaType.startsWith("audio/")) return pt(language, "public.file.audio");
  if (mediaType.startsWith("video/")) return pt(language, "public.file.video");
  if (mediaType === "text/plain") return pt(language, "public.file.text");
  return pt(language, "public.file.other");
}

/**
 * A public record's page (T-080b): its title, its public Dublin Core values
 * with their labels, its files to download (and its IIIF manifest when it
 * has images), and where a shared item comes from. Only `publicOutput`'s
 * public forms reach it (never `staffWarnings`); every value is escaped.
 */
/** A part of an archival unit as its page lists it: only parts whose public output read. */
export interface ContentsPart {
  readonly id: string;
  readonly title: string;
  readonly parts?: readonly ContentsPart[];
  /** What the part's public output says of it (S-427), shown as a catalogue entry. */
  readonly date?: string;
  readonly medium?: string;
  readonly identifier?: string;
  /** Its first public picture's file, when it has one (S-427). */
  readonly fileId?: string;
  /** The scan it is the picture of, when the picture is a scan's. */
  readonly pictureOf?: string;
  /** More of its parts than `parts` lists are public (a finding aid's preview, S-432). */
  readonly more?: boolean;
}

/** An archival unit's contents (T-080c): one page of its parts, or a tree of them. */
export interface UnitContents {
  /** The unit's own level (fonds, collection, series, file, item): the edit bar's words (S-907a). */
  readonly level?: string;
  readonly kind: "list" | "tree" | "cards";
  readonly parts: readonly ContentsPart[];
  /** The page's parts as picture cards (S-2102), when `kind` says so. */
  readonly cards?: readonly HomeCard[];
  /** The unit's own page, where a visitor may switch between cards and the list. */
  readonly switches?: boolean;
  /** The list's page (from 1), and whether pages come before and after it. */
  readonly page: number;
  readonly previous: boolean;
  readonly next: boolean;
  /** The tree stopped at its limit: not every part is shown. */
  readonly cut: boolean;
}

/**
 * A part as a short catalogue entry (S-427): a small picture when it has
 * one, its title linking to it, then on one line its date, medium and
 * identifier; a unit part with parts shown below it says how many instead of
 * a picture. Only fields the public output already has.
 */
function partEntryHtml(look: Look, p: ContentsPart): SafeHtml {
  const known = p.parts === undefined ? 0 : p.parts.length;
  const facts = [
    p.date === undefined ? undefined : dateWords(p.date, look.language),
    p.medium,
    p.identifier,
  ].filter((v): v is string => v !== undefined && v !== "");
  return html`<div class="part-entry${p.fileId === undefined ? "" : " has-picture"}">
    ${
      p.fileId === undefined
        ? ""
        : html`<img
            class="part-entry-picture"
            alt=""
            loading="lazy"
            src="${`/site/images/${p.pictureOf ?? p.id}/${p.fileId}?size=card`}"
          />`
    }
    <div class="part-entry-body">
      <a href="/records/${p.id}">${p.title}</a>
      ${
        facts.length === 0
          ? ""
          : html`<span class="part-entry-facts muted">${facts.join(" \u00b7 ")}</span>`
      }
      ${
        p.fileId === undefined && known > 0
          ? html`<span class="part-entry-count muted"
              >${pt(look.language, "public.part.count", { count: known })}</span
            >`
          : ""
      }
    </div>
  </div>`;
}

/** A part as one compact finding-aid row (S-432): its title, then its date, medium and identifier. */
function partRowHtml(p: ContentsPart, language?: string): SafeHtml {
  const facts = partFacts(p, language);
  return html`<a href="/records/${p.id}">${p.title}</a>${
      facts.length === 0 ? "" : html` <span class="fa-facts muted">${facts.join(" \u00b7 ")}</span>`
    }`;
}

function partFacts(p: ContentsPart, language?: string): string[] {
  return [
    p.date === undefined ? undefined : dateWords(p.date, language),
    p.medium,
    p.identifier,
  ].filter((v): v is string => v !== undefined && v !== "");
}

/** A part's parts as compact rows, nested; "See every part" when only some are listed. */
function rowsHtml(look: Look, parent: ContentsPart): SafeHtml {
  const parts = parent.parts ?? [];
  return html`${
    parts.length === 0
      ? ""
      : html`<ul class="fa-rows">
          ${parts.map(
            (p) =>
              html`<li>
                ${partRowHtml(p, look.language)}${p.parts === undefined && p.more !== true ? "" : rowsHtml(look, p)}
              </li>`,
          )}
        </ul>`
  }${
    parent.more === true
      ? html`<p class="fa-more">
          <a href="/records/${parent.id}"
            >${pt(look.language, "public.part.see_all", { title: parent.title })}</a
          >
        </p>`
      : ""
  }`;
}

/**
 * A finding aid's tree (S-432, John, 2026-12-09: "the list is a mile long"):
 * each top-level part with parts (a series) folded to one line, its title,
 * dates and extent; opened, its parts as compact rows without pictures, a
 * preview of `TREE_PREVIEW` at most, the rest on the series' own page.
 * Folding is HTML's own `details`, so it works with scripts off.
 */
function treeHtml(look: Look, parts: readonly ContentsPart[]): SafeHtml {
  return html`<ul class="fa-tree">
    ${parts.map((p) => {
      if (p.parts === undefined && p.more !== true)
        return html`<li class="fa-leaf">${partRowHtml(p, look.language)}</li>`;
      const facts = partFacts(p, look.language);
      return html`<li>
        <details class="fa-series">
          <summary>
            <span class="fa-title">${p.title}</span>${
              facts.length === 0
                ? ""
                : html` <span class="fa-facts muted">${facts.join(" \u00b7 ")}</span>`
            }
          </summary>
          <div class="fa-body">
            <p class="fa-open"><a href="/records/${p.id}">${p.title}</a></p>
            ${rowsHtml(look, p)}
          </div>
        </details>
      </li>`;
    })}
  </ul>`;
}

/** The contents section of an archival unit's page. */
/**
 * "Search this collection" (S-433): the site's search, narrowed to the
 * unit by its public title, which the search index holds as a collection
 * of every record the site shows below it. Nothing for a title the search
 * wouldn't take as a collection.
 */
function unitSearchHtml(look: Look, collection: string | undefined): SafeHtml | "" {
  if (!isFacetValue(collection)) return "";
  return html`<form class="page-search unit-search" action="/search" method="get" role="search">
    <label for="unit-search">${pt(look.language, "public.unit_search.label")}</label>
    <input id="unit-search" name="q" type="search" maxlength="${MAX_PUBLIC_SEARCH_QUERY}" />
    <input type="hidden" name="collection" value="${collection}" />
    <button type="submit">${pt(look.language, "public.search.submit")}</button>
  </form>`;
}

function contentsHtml(
  look: Look,
  recordId: string,
  contents: UnitContents,
  /** The unit's public title, for "Search this collection" (S-433). */
  collection?: string,
  /** The site's own heading (T-205f). */
  named?: string,
): SafeHtml {
  const count = contents.cards?.length ?? contents.parts.length;
  if (count === 0 && !contents.previous) return html``;
  const listClass = look.layouts.collection === "grid" ? "contents grid" : "contents";
  // The list keeps its place in the address; cards are the page as it opens (S-2102).
  const href = (page: number, cards = contents.kind === "cards") => {
    const query = [
      ...(contents.switches === true && !cards ? ["view=list"] : []),
      ...(page > 1 ? [`page=${String(page)}`] : []),
    ].join("&");
    return `/records/${recordId}${query === "" ? "" : `?${query}`}#item-contents`;
  };
  const list =
    contents.kind === "cards"
      ? homeCards(contents.cards ?? [], look.search, look.language)
      : contents.kind === "tree"
        ? treeHtml(look, contents.parts)
        : html`<ul class="${listClass}">
            ${contents.parts.map((p) => html`<li>${partEntryHtml(look, p)}</li>`)}
          </ul>`;
  const body = html`${count === 0 ? "" : list}
  ${contents.cut ? html`<p class="muted">${pt(look.language, "public.part.cut")}</p>` : ""}
  ${count === 0 ? html`<p class="muted">${pt(look.language, "public.part.none_more")}</p>` : ""}
  ${
    contents.previous || contents.next
      ? html`<nav aria-label="${pt(look.language, "public.contents.pages")}" class="pager">
          ${
            contents.previous
              ? html`<a href="${href(contents.page - 1)}" rel="prev"
                  >${pt(look.language, "public.pager.previous_page")}</a
                >`
              : ""
          }
          <span>${pt(look.language, "public.pager.page", { page: contents.page })}</span>
          ${
            contents.next
              ? html`<a href="${href(contents.page + 1)}" rel="next"
                  >${pt(look.language, "public.pager.next_page")}</a
                >`
              : ""
          }
        </nav>`
      : ""
  }`;
  const heading =
    named ??
    pt(
      look.language,
      contents.kind === "tree" ? "public.item.finding_aid" : "public.contents.title",
    );
  const choice = (cards: boolean, words: string) =>
    cards === (contents.kind === "cards")
      ? html`<li><span class="view-here" aria-current="page">${words}</span></li>`
      : html`<li><a href="${href(1, cards)}">${words}</a></li>`;
  const views =
    contents.switches === true
      ? html`<div class="view-switch">
          <nav aria-label="${pt(look.language, "public.search.view_label")}">
            <ul>
              ${choice(true, pt(look.language, "public.contents.cards"))}
              ${choice(false, pt(look.language, "public.contents.list"))}
            </ul>
          </nav>
        </div>`
      : "";
  return html`<section class="panel" aria-labelledby="item-contents">
    <div class="results-head">
      <h2 id="item-contents">${heading}</h2>
      ${views}
    </div>
    ${unitSearchHtml(look, collection)} ${body}
  </section>`;
}

/** The published records that name a person, group or place (T-080e): one page of them. */
export interface EntityNaming {
  /** "person", "organization", "family" or "place". */
  readonly noun: string;
  readonly records: readonly NamingPart[];
  readonly page: number;
  readonly previous: boolean;
  readonly next: boolean;
}

/**
 * One record that names a person, group or place, with the inverse labels
 * of the relationship types its public links to it name (T-155b3b, D-524):
 * "photographed by" on the photographer's page.
 */
export interface NamingPart extends ContentsPart {
  readonly relations?: readonly string[];
}

function namingHtml(
  recordId: string,
  naming: EntityNaming,
  language?: string,
  /** The site's own heading (T-205f). */
  named?: string,
): SafeHtml {
  if (naming.records.length === 0 && !naming.previous) return html``;
  const heading = named ?? pt(language, "public.naming.title", { noun: naming.noun });
  return html`<section class="panel" aria-labelledby="item-naming">
    <h2 id="item-naming">${heading}</h2>
    <ul class="contents">
      ${naming.records.map((p) =>
        p.relations === undefined || p.relations.length === 0
          ? html`<li><a href="/records/${p.id}">${p.title}</a></li>`
          : html`<li>
              <span class="relation">${p.relations.join(", ")}:</span>
              <a href="/records/${p.id}">${p.title}</a>
            </li>`,
      )}
    </ul>
    ${naming.records.length === 0 ? html`<p class="muted">${pt(language, "public.naming.none_more")}</p>` : ""}
    ${
      naming.previous || naming.next
        ? html`<nav aria-label="${pt(language, "public.naming.pages")}" class="pager">
            ${
              naming.previous
                ? html`<a href="/records/${recordId}?page=${naming.page - 1}" rel="prev"
                    >${pt(language, "public.pager.previous_page")}</a
                  >`
                : ""
            }
            <span>${pt(language, "public.pager.page", { page: naming.page })}</span>
            ${
              naming.next
                ? html`<a href="/records/${recordId}?page=${naming.page + 1}" rel="next"
                    >${pt(language, "public.pager.next_page")}</a
                  >`
                : ""
            }
          </nav>`
        : ""
    }
  </section>`;
}

/**
 * A term's values as the item page lists them: the Identifier is the item's
 * own number, never the page's address (S-183), which Dublin Core and
 * OAI-PMH still carry; a record with no number shows no Identifier.
 */
function shownValues(term: string, values: unknown, address: string): unknown {
  if (term !== "identifier" || !Array.isArray(values)) return values;
  return (values as unknown[]).filter((v) => v !== address);
}

/** One exhibition as a public item page lists it (S-274): never curators, notes, cases or positions. */
export interface ExhibitionShown {
  readonly title: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
}

/** The most exhibitions an item page lists (S-274). */
export const MAX_ITEM_EXHIBITIONS = 20;

/** The most characters of a recording's transcript an item page shows (T-141e1 review). */
export const MAX_TRANSCRIPT_CHARACTERS = 50_000;

const SHOWN_TRACK_KINDS: ReadonlySet<string> = new Set([
  "captions",
  "subtitles",
  "descriptions",
  "chapters",
]);

/** Whether a stored track's kind is one a `<track>` takes (all of D-363's). */
function isShownTrackKind(kind: string): boolean {
  return SHOWN_TRACK_KINDS.has(kind);
}

/** One `<track>` of a recording on a public item page (T-141e1). */
export interface RecordingTrackShown {
  readonly id: string;
  readonly kind: "captions" | "subtitles" | "descriptions" | "chapters";
  /** `""` for chapters in no particular language. */
  readonly language: string;
  readonly label: string;
}

/** One of the collection's own recordings on its public item page (T-141e1, D-523). */
export interface RecordingShown {
  readonly fileId: string;
  /** The record the file belongs to, when it isn't the page's own: one of its scans (T-200d3). */
  readonly recordId?: string;
  /** The sniffed type, one of the service's `PLAY_TYPES`. */
  readonly mediaType: string;
  readonly tracks: readonly RecordingTrackShown[];
  /** The first captions track's words, cue by cue, as plain text (D-363: the transcript). */
  readonly transcript: readonly string[];
}

/**
 * The recordings a public item page plays (T-141e1, D-523): the browser's
 * own player with its controls (no script), the file from this host's
 * `/play` address with byte ranges, each track from `/tracks/<id>`, the
 * first captions track on by default, and the transcript as plain text in
 * a `details` under it.
 */
export function recordingsHtml(
  look: Look,
  recordId: string,
  recordings: readonly RecordingShown[],
): SafeHtml | "" {
  if (recordings.length === 0) return "";
  const lang = look.language;
  return html`<section class="item-recordings" aria-labelledby="item-recordings">
    <h2 id="item-recordings">${pt(lang, "public.item.recordings")}</h2>
    ${recordingPlayers(lang, recordId, recordings, (n) => pt(lang, "public.item.recording_n", { n }))}
  </section>`;
}

/** Each recording's player and transcript, named by `nameOf` its number (from 1). */
export function recordingPlayers(
  lang: string | undefined,
  recordId: string,
  recordings: readonly RecordingShown[],
  nameOf: (n: number) => string,
): readonly SafeHtml[] {
  return recordings.map((r, n) => {
    const base = `/records/${r.recordId ?? recordId}/files/${r.fileId}`;
    const firstCaptions = r.tracks.find((t) => t.kind === "captions")?.id;
    const tracks = r.tracks.map(
      (t) =>
        html`<track
          kind="${t.kind}"
          src="${base}/tracks/${t.id}"
          label="${t.label}"
          ${t.language === "" ? "" : html`srclang="${t.language}"`}
          ${t.id === firstCaptions ? "default" : ""}
        />`,
    );
    const name = nameOf(n + 1);
    const fallback = html`<a href="${base}" download
      >${pt(lang, "public.item.recording_download")}</a
    >`;
    const player = r.mediaType.startsWith("video/")
      ? html`<video controls preload="none" src="${base}/play" aria-label="${name}">
          ${tracks}${fallback}
        </video>`
      : html`<audio controls preload="none" src="${base}/play" aria-label="${name}">
          ${tracks}${fallback}
        </audio>`;
    return html`<figure class="item-recording">
      ${player}
      <figcaption>${name}</figcaption>
      ${
        r.transcript.length === 0
          ? ""
          : html`<details class="item-transcript">
              <summary>${pt(lang, "public.item.transcript")}</summary>
              ${r.transcript.map((line) => html`<p>${line}</p>`)}
            </details>`
      }
    </figure>`;
  });
}

/**
 * A record's TK and BC Labels and Notices (T-173b, D-600), as text readable
 * with scripts off: each one's name and short form, the community that
 * applied it, and the community's own wording marked with its language.
 * Local Contexts' icons and standard wording aren't shown (D-502's addendum:
 * they come with the Hub, T-173c).
 */
export function culturalLabelsHtml(
  look: Look,
  labels: readonly PublicCulturalLabel[] | undefined,
): SafeHtml | "" {
  if (labels === undefined || labels.length === 0) return "";
  const lang = look.language;
  return html`<section class="item-labels" aria-labelledby="item-labels">
    <h2 id="item-labels">${pt(lang, "public.item.labels")}</h2>
    <p class="muted">${pt(lang, "public.item.labels_about")}</p>
    <ul>
      ${labels.map(
        (l) =>
          html`<li
            class="item-label item-label-${l.code.startsWith("notice_") ? "notice" : l.code.slice(0, 2)}"
          >
            <strong>${l.name}</strong
            >${l.abbreviation === "" ? "" : html` <abbr>${`(${l.abbreviation})`}</abbr>`}
            ${l.community === "" ? "" : html`<span class="item-label-by">${pt(lang, "public.item.label_by", { community: l.community })}</span>`}
            ${
              l.text === ""
                ? ""
                : l.language === null
                  ? html`<p>${l.text}</p>`
                  : html`<p lang="${l.language}">${l.text}</p>`
            }
          </li>`,
      )}
    </ul>
  </section>`;
}

/**
 * Other people's descriptions of the item, beside the record's own (T-174,
 * D-661), as text readable with scripts off: each one's title, who it is
 * credited to, its words, dates, names and author, marked with its
 * language. Never mixed into the record's own; nothing says that one is
 * kept back.
 */
export function communityRecordsHtml(
  look: Look,
  voices: readonly PublicCommunityRecord[] | undefined,
): SafeHtml | "" {
  if (voices === undefined || voices.length === 0) return "";
  const lang = look.language;
  return html`<section class="item-voices" aria-labelledby="item-voices">
    <h2 id="item-voices">${pt(lang, "public.voices.title")}</h2>
    <p class="muted">${pt(lang, "public.voices.about", { site: look.siteName })}</p>
    <div class="voices">
      ${voices.map((v) => {
        // None given: the page's own, as it would be read anyway.
        const own = v.language ?? lang ?? "en";
        return html`<article
          class="voice panel"
          id="voice-${v.id}"
          aria-labelledby="voice-title-${v.id}"
        >
          <h3 id="voice-title-${v.id}" lang="${own}">${v.title}</h3>
          <p class="voice-by">
            <strong>${pt(lang, `public.voices.by.${v.voice}`, { who: v.credit })}</strong
            >${v.author === "" || v.author === v.credit ? "" : html`<br />${pt(lang, "public.voices.author", { who: v.author })}`}
          </p>
          ${
            v.membersOnly === true
              ? html`<p class="muted">${pt(lang, "public.voices.members_only")}</p>`
              : ""
          }
          <div lang="${own}">
            ${v.description
              .split(/\n{2,}/)
              .filter((p) => p.trim() !== "")
              .map(
                (p) =>
                  html`<p>
                    ${p.split("\n").map((line, i) => (i === 0 ? html`${line}` : html`<br />${line}`))}
                  </p>`,
              )}
          </div>
          ${
            v.dates === "" && v.names.length === 0
              ? ""
              : html`<dl>
                  ${
                    v.dates === ""
                      ? ""
                      : html`<dt>${pt(lang, "public.voices.dates")}</dt>
                          <dd lang="${own}">${v.dates}</dd>`
                  }
                  ${
                    v.names.length === 0
                      ? ""
                      : html`<dt>${pt(lang, "public.voices.names")}</dt>
                          ${v.names.map((n) => html`<dd lang="${own}">${n}</dd>`)}`
                  }
                </dl>`
          }
        </article>`;
      })}
    </div>
  </section>`;
}

/** "Exhibition history" (S-274): each exhibition's title and dates, as text. */
export function exhibitionHistoryHtml(
  look: Look,
  exhibitions: readonly ExhibitionShown[],
): SafeHtml | "" {
  if (exhibitions.length === 0) return "";
  const when = (e: ExhibitionShown): string =>
    e.opensOn === undefined
      ? ""
      : e.closesOn === undefined
        ? pt(look.language, "public.item.exhibition_from", { from: e.opensOn })
        : pt(look.language, "public.item.exhibition_dates", { from: e.opensOn, to: e.closesOn });
  return html`<section class="item-exhibitions" aria-labelledby="item-exhibitions">
    <h3 id="item-exhibitions">${pt(look.language, "public.item.exhibitions")}</h3>
    <ul>
      ${exhibitions.map((e) => {
        const dates = when(e);
        return html`<li>${e.title}${dates === "" ? "" : html`, ${dates}`}</li>`;
      })}
    </ul>
  </section>`;
}

/** The people tagged in an item's photos, and a person's own tagged photos (T-195b, D-471). */
export interface ItemTags {
  /** Public tags on the record's photos (0550's `public_photo_tags`). */
  readonly tags: readonly PublicPhotoTag[];
  /** For a person, family or organization: the public photos they are tagged in. */
  readonly photosOf?: readonly PublicTaggedPhoto[];
}

/** A tag's name as the public reads it: the person's title, the name typed, or "Unidentified". */
function tagName(language: string | undefined, tag: PublicPhotoTag): string {
  return tag.personTitle ?? tag.name ?? pt(language, "public.tags.unidentified");
}

/**
 * "Who's in this photo" (T-195b, D-471): every public tag, in the order the
 * reader gives them, with the person's page linked when the tag names one
 * public on the site, the name typed, or "Unidentified" and its note. Each
 * item carries its file and box for `/site/tags.js` to outline; without the
 * script the list shows the same names and links. Tags on a file the page
 * doesn't show as a picture (a PDF's pages) are listed without a box.
 */
function photoTagsHtml(
  language: string | undefined,
  view: PublicItemView,
  tags: readonly PublicPhotoTag[],
): SafeHtml | "" {
  if (tags.length === 0) return "";
  const pictures = shownPictures(view).map((p) => p.file.id);
  const files = new Set(tags.map((t) => t.fileId));
  const several = files.size > 1;
  return html`<section class="photo-tags" aria-labelledby="item-photo-tags">
    <h2 id="item-photo-tags">
      ${pt(language, several ? "public.tags.title_many" : "public.tags.title")}
    </h2>
    <ul>
      ${tags.map((tag) => {
        const n = pictures.indexOf(tag.fileId);
        const boxed = n >= 0 && tag.page === undefined;
        const name = tagName(language, tag);
        const where =
          several && n >= 0 ? pt(language, "public.tags.picture", { n: n + 1 }) : undefined;
        const box = [tag.x, tag.y, tag.w, tag.h].map(String).join(",");
        // Built as data, so the page's own words stay in the catalogs.
        const attributes: Record<string, string> = boxed
          ? {
              "data-file": tag.fileId,
              "data-box": box,
              ...(tag.personId === undefined ? { tabindex: "0" } : {}),
            }
          : {};
        return html`<li
          ${Object.entries(attributes).map(([name, value]) => html`${name}="${value}" `)}
        >
          ${tag.personId === undefined ? name : html`<a href="/records/${tag.personId}">${name}</a>`}
          ${tag.note === undefined ? "" : html`<span class="muted">(${tag.note})</span>`}
          ${where === undefined ? "" : html`<span class="muted">${where}</span>`}
        </li>`;
      })}
    </ul>
  </section>`;
}

/** "Where to find it" on a book's page (T-149e): call numbers by scheme, copy, shelf. */
const BOOK_PLACE_LABELS = [
  ["lc_call_number", "public.books.lc_call_number"],
  ["dewey_number", "public.books.dewey_number"],
  ["local_call_number", "public.books.local_call_number"],
  ["copy_number", "public.books.copy_number"],
  ["shelf_location", "public.books.shelf_location"],
] as const;

function bookPlaceHtml(language: string | undefined, view: PublicItemView): SafeHtml | "" {
  const place = view.bookPlace;
  if (place === undefined) return "";
  const rows = BOOK_PLACE_LABELS.flatMap(([key, label]) => {
    const value = place[key];
    return value === undefined || value === "" ? [] : [{ label, value }];
  });
  if (rows.length === 0) return "";
  return html`<section class="panel book-place" aria-labelledby="item-book-place">
    <h2 id="item-book-place">${pt(language, "public.books.where")}</h2>
    <dl>
      ${rows.map(
        (r) =>
          html`<dt>${pt(language, r.label)}</dt>
            <dd>${r.value}</dd>`,
      )}
    </dl>
  </section>`;
}

/** The public photos a person, family or organization is tagged in (T-195b), on their page. */
function photosOfHtml(
  language: string | undefined,
  photos: readonly PublicTaggedPhoto[],
): SafeHtml | "" {
  if (photos.length === 0) return "";
  const seen = new Set<string>();
  const links = photos.filter((p) => {
    const id = p.itemId ?? p.assetId;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return html`<section class="panel" aria-labelledby="item-tagged-in">
    <h2 id="item-tagged-in">${pt(language, "public.tags.photos_of")}</h2>
    <ul class="contents">
      ${links.map(
        (p) => html`<li><a href="/records/${p.itemId ?? p.assetId}">${p.assetTitle}</a></li>`,
      )}
    </ul>
  </section>`;
}

export function itemPage(
  look: Look,
  view: PublicItemView,
  contents?: UnitContents,
  naming?: EntityNaming,
  /**
   * The public host's own origin (`https://archive.example`), for the
   * shared picture's absolute address (T-088c4b); left out, the page has
   * no `og:image`.
   */
  origin?: string,
  /** The people tagged in its photos, and the photos a person is tagged in (T-195b). */
  tagged?: ItemTags,
  /** The exhibitions it was in (S-274): titles and dates only, oldest first. */
  exhibitions: readonly ExhibitionShown[] = [],
  /** Its recordings the page plays (T-141e1), the site's own items only. */
  recordings: readonly RecordingShown[] = [],
  /**
   * `messages`: the "Do you know more about this item? · Report a problem" link (T-196a).
   * `newspaper`: a newspaper title's years of issues (T-118), drawn by public-newspapers.ts.
   */
  extras?: {
    readonly messages?: boolean;
    /** Open for volunteer transcription on the site (T-140c). */
    readonly transcribe?: boolean;
    /** Signed-in visitors may put it in their lists (T-172e). */
    readonly save?: boolean;
    readonly newspaper?: SafeHtml;
    /** Others of the collection it is in (S-1020). */
    readonly more?: MoreFromCollection;
    /** The published exhibits that use it (T-207k). */
    readonly seenIn?: readonly SeenIn[];
    /** A place's dates, map, photos, people, stories and what is near (T-212). */
    readonly place?: PlaceParts;
    /** Its pictures that are maps laid over today's (T-215). */
    readonly oldMaps?: ReturnType<typeof oldMapLinksHtml>;
    /** A person's, group's or place's page as a card (S-2910). */
    readonly name?: NamePieces;
  },
  now = Date.now(),
): PageReply {
  const titles = view.dublinCore.title ?? [];
  const title = titles[0] ?? pt(look.language, "public.embed.untitled");
  // The Identifier is the item's own number, never the page's address (S-183).
  const dc = Object.fromEntries(
    Object.entries(view.dublinCore).map(([term, values]) => [
      term,
      shownValues(term, values, view.id),
    ]),
  ) as Readonly<Record<string, readonly string[] | undefined>>;
  const images = view.files.some((f) => MANIFEST_IMAGE_TYPES.has(f.mediaType));
  // With no picture to show, a hidden asset's placeholder in its place (T-132c).
  const several = shownPictures(view).length > 1;
  // Several pictures read as a book on request (T-157d), with a link to it otherwise.
  const shownPicture =
    several && view.book !== undefined
      ? bookHtml(look.language, title, view)
      : several
        ? html`<div class="item-pictures">
            ${picturesOf(look.language, title, view)}
            <p class="book-link">
              <a href="/records/${view.recordId}?book=1"
                >${pt(look.language, "public.book.read")}</a
              >
            </p>
          </div>`
        : picturesOf(look.language, title, view);
  const pictures =
    shownPicture === "" && view.inPerson === true
      ? html`<section class="item-images">
          ${inPersonHtml(view.recordId, "page", look.language)}
        </section>`
      : shownPicture;
  const layoutName = look.layouts.item === "stack" ? "stack" : "side";
  // Shared and listed by its own address and description (T-088c2).
  const summary = view.dublinCore.description?.find((v) => v.trim() !== "");
  // Shared with its first picture (T-088c4b): the one the page shows first.
  const image =
    origin === undefined ? undefined : sharedImageOf(look.language, origin, title, view);
  const ownUrl = /^https?:\/\//.test(view.id) ? view.id : undefined;
  const shareParts = {
    ...(ownUrl === undefined ? {} : { url: ownUrl }),
    ...(summary === undefined ? {} : { description: summary }),
    ...(image === undefined ? {} : { image }),
  };
  const share = Object.keys(shareParts).length === 0 ? undefined : shareParts;
  // Who, when, where and what beside the picture (S-204, D-269); the rest folded (T-204j).
  const name = extras?.name;
  const noun =
    name === undefined
      ? itemNoun(dc, look.language)
      : pt(look.language, `public.noun.${name.noun}`);
  const kind = itemKind(dc, look.language);
  const contact = contactOf(look);
  // Its public links' relationship labels (T-155b3b, D-524).
  const relations: ItemRelations | undefined =
    view.relations === undefined || view.relations.length === 0
      ? undefined
      : new Map(
          view.relations.flatMap((r) => {
            if (r.term !== "identifier") return [[relationKey(r.term, r.index), r.label] as const];
            // The page's own address is taken out of Identifier (shownValues),
            // so a value's place there moves up by each address before it.
            const ids = view.dublinCore.identifier ?? [];
            if (ids[r.index] === view.id) return [];
            const before = ids.slice(0, r.index).filter((v) => v === view.id).length;
            return [[relationKey(r.term, r.index - before), r.label] as const];
          }),
        );
  // Every fold is drawn, shut but the one the address asks for (T-204j).
  const details = detailsPanel({
    dc,
    ...(relations === undefined ? {} : { relations }),
    recordId: view.recordId,
    place: naming?.noun === "place",
    contact,
    ...(view.partOf === undefined ? {} : { partOf: view.partOf }),
    files: view.files.map((f) => ({
      url: f.url,
      kind: kindText(f.mediaType, look.language),
      size: sizeText(f.size, look.language),
    })),
    // Another site's item has its manifest there (T-215).
    manifest: images && view.membersOnly !== true && view.sharedFrom === undefined,
    ...(view.membersOnly === true ? { membersOnly: true as const } : {}),
    // Only an archival unit's page has contents; only units have an EAD,
    // and a MARC record beside it (S-237, T-135a's route).
    ead: contents !== undefined,
    marcLabel: pt(look.language, "public.item.marc"),
    // The whole finding aid as a PDF (T-152d, T-152b's route), on every unit's page.
    printLabel: pt(look.language, "public.item.print_finding_aid"),
    language: look.language,
  });
  const fields = aboutPanel(dc, noun, contact, look.language, relations);
  const shownIn = exhibitionHistoryHtml(look, exhibitions);
  // The day it is read, for the citations; the script sets the visitor's own.
  const today = new Date(now).toISOString().slice(0, 10);
  const subjects = subjectsPanel(dc, relations);
  const rights = rightsPanel(dc, relations, look.language);
  const seen = elsewhereModule?.seenInHtml(extras?.seenIn ?? [], look.language) ?? "";
  const panels: readonly ItemPanel[] = [
    // An empty fold is left out, never shown blank (S-625).
    ...(fields === "" && shownIn === ""
      ? []
      : [{ tab: "about" as const, body: html`${fields}${shownIn}` }]),
    ...(subjects === "" ? [] : [{ tab: "subjects" as const, body: subjects }]),
    ...(rights === "" ? [] : [{ tab: "rights" as const, body: rights }]),
    {
      tab: "citations",
      body: citationsPanel(
        citationSource(dc, look.siteName, ownUrl, today, look.language),
        look.language,
        name !== undefined,
      ),
    },
    { tab: "details", body: details },
    // The published exhibits that use it, beside the rest (S-2500).
    ...(seen === "" ? [] : [{ tab: "seen" as const, body: seen }]),
  ];
  const hasScript = true;
  const arranged = arrangedPage(
    look,
    contents !== undefined ? "collection" : naming !== undefined ? "entity" : "item",
  );
  const { language } = look;
  // A name's own pictures, to look at closely: the frame shows one of them (S-2910).
  const ownPictures =
    name === undefined || pictures === ""
      ? ""
      : html`<section class="name-pictures" aria-labelledby="name-pictures">
          <h2 id="name-pictures">${pt(look.language, "public.names.pictures")}</h2>
          ${pictures}
        </section>`;
  // The page's parts, each drawn once and put in its usual place or, when the
  // site arranged this kind of page (T-205f), where the site put it.
  const parts = {
    picture: name === undefined ? pictures : html`${name.frame}${ownPictures}`,
    title: html`${
      name !== undefined
        ? name.title
        : html`${kind === undefined ? "" : html`<p class="item-kind">${kind}</p>`}
            <h1>${titles.length > 1 ? titles.join(" / ") : title}</h1>`
    }
    ${
      view.sharedFrom === undefined
        ? ""
        : html`<p class="muted">
            ${pt(language, "public.item.shared_from", { site: view.sharedFrom.site, organization: view.sharedFrom.organization })}
          </p>`
    }
    ${
      view.membersOnly === true
        ? html`<p class="muted">${pt(language, "public.account.members_only")}</p>`
        : ""
    }`,
    part_of:
      view.partOf === undefined
        ? ""
        : html`<p class="part-of">
            ${arranged?.words("part_of") ?? pt(language, "public.item.part_of")}
            <a href="${view.partOf.url}">${view.partOf.title}</a>
          </p>`,
    description: html`${extras?.oldMaps ?? ""}${itemStory(dc, language)}`,
    download: itemDownload(view.recordId, view.files, language, arranged?.off("details") !== true),
    actions: itemActions(
      view.recordId,
      extras?.messages === true,
      language,
      arranged?.off("citations") !== true,
    ),
    facts: html`${name?.facts ?? ""}${itemFacts(dc, language)}${extras?.place?.facts ?? ""}`,
    rights_beside: itemRights(dc, language),
    book_place: bookPlaceHtml(language, view),
    photo_tags: tagged === undefined ? "" : photoTagsHtml(language, view, tagged.tags),
    save: extras?.save === true ? saveLinkHtml(language, view.recordId) : "",
    labels: culturalLabelsHtml(look, view.culturalLabels),
    community: communityRecordsHtml(look, view.communityRecords),
    recordings: recordingsHtml(look, view.recordId, recordings),
    texts: pageTextsHtml(view, language),
    newspaper: extras?.newspaper ?? "",
    contents:
      contents === undefined
        ? ""
        : contentsHtml(look, view.recordId, contents, titles[0], arranged?.words("contents")),
    related:
      naming === undefined
        ? ""
        : html`${arranged === undefined ? "" : (extras?.place?.sections ?? "")}${
            name === undefined ? "" : html`${name.records}${name.beside}`
          }${namingHtml(
            view.recordId,
            extras?.place === undefined
              ? naming
              : {
                  ...naming,
                  // Those shown above as photos or people aren't listed again.
                  records: naming.records.filter((r) => extras.place?.shown.has(r.id) !== true),
                },
            language,
            arranged?.words("related"),
          )}`,
    photos_of: tagged?.photosOf === undefined ? "" : photosOfHtml(language, tagged.photosOf),
    transcribe: extras?.transcribe === true ? transcribeLinkHtml(language, view.recordId) : "",
    messages:
      extras?.messages !== true ? "" : (name?.tell ?? messageLinkHtml(language, view.recordId)),
    reading: readingLinkHtml(look, "item-reading-link"),
    more_from:
      extras?.more === undefined
        ? ""
        : moreFromHtml(look, extras.more, arranged?.words("more_from")),
  };
  const labels = itemTabLabels(noun, look.itemTabs, language);
  const arrangedParts = (page: Arranged): SafeHtml =>
    page.draw("arrangedRecord", {
      ...parts,
      ...Object.fromEntries(
        panels.map((p) => [
          p.tab,
          itemFold(
            openPanel(
              view.tab,
              // One the site left off its page can't be the one that is open.
              panels.filter((shown) => !page.off(shown.tab)),
            ),
            p,
            {
              ...labels,
              [p.tab]: page.words(p.tab)?.replaceAll("{type}", () => noun) ?? labels[p.tab],
            },
          ),
        ]),
      ),
    });
  return pageReply(
    200,
    layout(look, {
      title: name?.said ?? title,
      ...(share === undefined ? {} : { share }),
      main: html`<article
        class="item layout-${layoutName}${contents === undefined ? "" : " is-unit"}${name === undefined ? "" : " is-name"}"
      >
        ${name?.back ?? ""}
        ${
          arranged !== undefined
            ? arrangedParts(arranged)
            : name !== undefined
              ? html`<div class="name-card">
                    ${name.frame}
                    <div class="name-card-words">
                      ${parts.title} ${parts.part_of} ${parts.description} ${parts.facts}
                      ${parts.rights_beside} ${parts.photo_tags} ${parts.save}
                    </div>
                  </div>
                  ${parts.labels} ${parts.community} ${parts.recordings}
                  ${extras?.place?.sections ?? ""} ${name.records} ${name.beside} ${parts.photos_of}
                  ${ownPictures} ${parts.transcribe} ${parts.messages}
                  ${itemFolds(view.tab, panels, labels)} ${parts.texts} ${parts.download}
                  ${parts.reading}`
              : html`<div class="item-top${pictures === "" ? "" : " has-picture"}">
                    ${pictures}
                    <div class="item-head">
                      ${parts.title} ${parts.part_of} ${parts.download} ${parts.actions}
                      ${parts.facts} ${parts.rights_beside} ${parts.book_place} ${parts.photo_tags}
                      ${parts.save}
                    </div>
                  </div>
                  ${parts.description} ${extras?.place?.sections ?? ""} ${parts.labels}
                  ${parts.community} ${parts.recordings} ${itemFolds(view.tab, panels, labels)}
                  ${parts.texts} ${parts.newspaper} ${parts.contents} ${parts.related}
                  ${parts.photos_of} ${parts.transcribe} ${parts.messages} ${parts.reading}
                  ${parts.more_from}`
        }
        ${
          (tagged !== undefined && tagged.tags.length > 0) ||
          (view.wordHits !== undefined && view.wordHits.hits.length > 0)
            ? html`<script src="/site/tags.js?v=${TAGS_VERSION}"></script>`
            : ""
        }
        ${
          view.files.some((f) => f.image !== undefined)
            ? html`<script src="/site/zoom.js?v=${ZOOM_VERSION}"></script>`
            : ""
        }
        <script src="/site/search.js?v=${SEARCH_VERSION}"></script>
      </article>`,
    }),
    {
      script: hasScript,
      recordings: recordings.length > 0,
      ...(extras?.place?.imageOrigin === undefined
        ? {}
        : { imageOrigin: extras.place.imageOrigin }),
      // A shared item's record is its home site's to edit, not this one's.
      ...(view.sharedFrom === undefined
        ? { editRecord: editedRecord(view, contents, naming) }
        : {}),
    },
  );
}

/** A few others of an item's collection, and the collection itself (S-1020). */
export interface MoreFromCollection {
  readonly collection: { readonly id: string; readonly title: string };
  readonly cards: readonly HomeCard[];
}

/** "More from this collection" (S-1020): the site's usual picture cards. */
function moreFromHtml(look: Look, more: MoreFromCollection, words?: string): SafeHtml | "" {
  if (more.cards.length === 0) return "";
  return html`<section class="home-section item-more-from" aria-labelledby="item-more-from">
    <div class="home-section-head">
      <h2 id="item-more-from">${words ?? pt(look.language, "public.item.more_from")}</h2>
      <a href="/records/${more.collection.id}"
        >${pt(look.language, "public.item.more_from_all", { title: more.collection.title })}</a
      >
    </div>
    ${homeCards(more.cards, look.search, look.language)}
  </section>`;
}

/**
 * What the edit bar says a record's page opens (S-907a), from what the page
 * already shows: a unit by its level, a person, group or place, a scan or a
 * recording's file (only those have files of their own), or an item.
 */
function editedRecord(
  view: PublicItemView,
  contents: UnitContents | undefined,
  naming: EntityNaming | undefined,
): EditRecord {
  const id = view.recordId;
  const own = view.files.filter((f) => f.url.includes(`/records/${id}/files/`));
  if (view.partOf !== undefined || own.length > 0) {
    const pictured = own.every(
      (f) => f.mediaType.startsWith("image/") || f.mediaType === "application/pdf",
    );
    const itemId = /\/records\/([0-9a-f-]{36})$/.exec(view.partOf?.url ?? "")?.[1];
    return { id, as: pictured ? "scan" : "file", ...(itemId === undefined ? {} : { itemId }) };
  }
  if (contents !== undefined) {
    const { level } = contents;
    if (level === "fonds" || level === "collection") return { id, as: "collection" };
    if (level === "series") return { id, as: "series" };
    return { id, as: level === "file" ? "folder" : "item" };
  }
  if (naming === undefined) return { id, as: "item" };
  if (naming.noun === "person" || naming.noun === "place") return { id, as: naming.noun };
  return { id, as: "group" };
}

/**
 * "Save to your lists" (T-172e): the same link for everyone, so the page
 * says nothing of who is asking; someone not signed in is asked to first.
 */
function saveLinkHtml(language: string | undefined, recordId: string): SafeHtml {
  return html`<p class="item-save-link">
    <a href="/site/account/save/${recordId}" rel="nofollow"
      >${pt(language, "public.lists.save_link")}</a
    >
  </p>`;
}

/** "How to read our records" (S-426), while the site has that page live. */
function readingLinkHtml(look: Look, name: string): SafeHtml | "" {
  return look.reading === true
    ? html`<p class="${name}">
        <a href="${READING_PAGE_ADDRESS}">${pt(look.language, "public.reading.link")}</a>
      </p>`
    : "";
}

/** "Help transcribe this item" (T-140c): one link to its pages, which work with scripts off. */
function transcribeLinkHtml(language: string | undefined, recordId: string): SafeHtml {
  return html`<p class="transcribe-link">
    <a href="/site/transcribe/${recordId}" rel="nofollow"
      >${pt(language, "public.transcribe.link")}</a
    >
  </p>`;
}

/**
 * "Do you know more about this item? · Report a problem" (T-196a): one link
 * to the form, which works with scripts off.
 */
function messageLinkHtml(language: string | undefined, recordId: string): SafeHtml {
  return html`<p class="item-message-link">
    <a href="/site/messages/${recordId}"
      >${pt(language, "public.message.link_more")} ·
      ${pt(language, "public.message.link_problem")}</a
    >
  </p>`;
}

/**
 * "Text of this page" (T-117e, D-402): the text of the shown files' pages
 * staff published, each marked "Read by machine; may contain mistakes"
 * while no person has checked it. Plain text, escaped; paragraphs and lines
 * as the text has them.
 */
function pageTextsHtml(view: PublicItemView, language?: string): SafeHtml | "" {
  const texts = (view.pageTexts ?? []).filter((t) => t.text.trim() !== "");
  if (texts.length === 0) return "";
  const fileNumber = new Map(view.files.map((f, n) => [f.id, n + 1]));
  const several = texts.length > 1;
  // Folded (T-204j), but open for someone looking for words in it.
  return html`<details
    class="item-fold page-texts"
    id="item-text"
    ${view.wordHits === undefined ? "" : "open"}
  >
    <summary>
      <h2 id="item-page-text">
        ${pt(language, several ? "public.item.text_pages" : "public.item.text_page")}
      </h2>
    </summary>
    ${shownPictures(view).length > 0 ? wordFindHtml(view, language) : ""}
    ${texts.map(
      (t) =>
        html`<section class="page-text">
          ${
            several
              ? html`<h3>
                  ${pt(language, t.page > 1 ? "public.item.file_page" : "public.item.file", { file: fileNumber.get(t.fileId) ?? 1, page: t.page })}
                </h3>`
              : ""
          }
          ${t.machine ? html`<p class="muted">${pt(language, "public.item.machine_read")}</p>` : ""}
          ${t.text
            .split(/\n{2,}/)
            .filter((p) => p.trim() !== "")
            .map(
              (p) =>
                html`<p>
                  ${p.split("\n").map((line, i) => (i === 0 ? html`${line}` : html`<br />${line}`))}
                </p>`,
            )}
        </section>`,
    )}
  </details>`;
}

/**
 * "Find words on the pictures" (T-157c): a form that asks the item page
 * again with `?q=`, and the places found, each on its numbered picture and
 * carrying its file and box for `/site/tags.js` to outline (the first one
 * at once); without the script the list says where each word is. Only the
 * pictures the page shows, without a recipe (S-453), have places.
 */
function wordFindHtml(view: PublicItemView, language?: string): SafeHtml {
  const pictures = shownPictures(view).map((p) => p.file.id);
  const found = view.wordHits;
  const fraction = (n: number): string => {
    const clamped = Math.min(1, Math.max(0, n));
    return clamped === 0 || clamped === 1 ? String(clamped) : clamped.toFixed(6);
  };
  return html`<form class="word-find" method="get" action="/records/${view.recordId}" role="search">
      ${view.book === undefined ? "" : html`<input type="hidden" name="book" value="found" />`}
      <label
        >${pt(language, "public.item.find_words")}
        <input type="search" name="q" maxlength="200" value="${found?.query ?? ""}"
      /></label>
      <button type="submit">${pt(language, "public.item.find")}</button>
    </form>
    ${
      found === undefined
        ? ""
        : found.hits.length === 0
          ? html`<p class="word-hits-none" role="status">
              ${pt(language, "public.item.words_none", { q: found.query })}
            </p>`
          : html`<p role="status">
                ${pt(language, "public.item.words_found", {
                  count: found.hits.length,
                  q: found.query,
                })}
              </p>
              <ol class="word-hits">
                ${found.hits.map((hit) => {
                  const n = pictures.indexOf(hit.fileId);
                  const words = pt(language, "public.item.word_on_picture", {
                    word: hit.word,
                    n: n + 1,
                  });
                  // In the book view each place is a link to its page (T-157d).
                  const linked = view.book !== undefined;
                  const attributes: Record<string, string> = {
                    "data-file": hit.fileId,
                    "data-box": hit.box.map(fraction).join(","),
                    ...(linked ? {} : { tabindex: "0" }),
                  };
                  return html`<li
                    ${Object.entries(attributes).map(([name, value]) => html`${name}="${value}" `)}
                  >
                    ${linked ? html`<a href="${bookUrl(view.recordId, n + 1, found.query)}">${words}</a>` : words}
                  </li>`;
                })}
              </ol>`
    }`;
}

/** The site's contact page, when its menus link one (S-203, S-204): a path on the site. */
export function contactOf(look: Look): string | undefined {
  // Drop-downs' links too (T-131v).
  const others = [...(look.menus?.more?.values() ?? [])].flatMap((menu) => menu.items);
  const links = [...(look.menus?.main ?? []), ...(look.menus?.footer ?? []), ...others].flatMap(
    (item): readonly { label: string; href?: string }[] =>
      "children" in item ? [item, ...item.children] : [item],
  );
  return links.find(
    (link) =>
      link.href !== undefined &&
      /contact/i.test(link.label) &&
      link.href.startsWith("/") &&
      !link.href.startsWith("//"),
  )?.href;
}

/** The widest picture an item page shows before zooming (T-058d): a listed size. */
export const PAGE_PICTURE_SIDE = 1200;

/** The listed size an item page shows a picture at (T-058d): the largest within `PAGE_PICTURE_SIDE`. */
function pictureSize(image: PublicImageService): { width: number; height: number } {
  const fitting = image.sizes.filter(
    (z) => z.width <= PAGE_PICTURE_SIDE && z.height <= PAGE_PICTURE_SIDE,
  );
  return fitting.at(-1) ?? image.sizes[0] ?? { width: 1, height: 1 };
}

/**
 * A picture shown directly with a recipe (S-437b4): the original drawn
 * turned, mirrored, cropped and toned by SVG attributes (no inline styles,
 * which the public pages' policy refuses), at `width` × `height`. `id`
 * names its filter, so it must be unique on the page.
 */
function drawnPicture(
  drawn: NonNullable<PublicImageService["drawn"]>,
  original: { readonly width: number; readonly height: number },
  url: string,
  options: {
    readonly id: string;
    readonly className: string;
    readonly alt: string;
    readonly width: number;
    readonly height: number;
    readonly marked?: PublicImageService["marked"];
  },
): SafeHtml {
  const filtered = drawn.greyscale || drawn.tone !== undefined;
  const table = { type: "table", tableValues: drawn.tone ?? "" };
  const filter = filtered
    ? html`<filter ${attributes({ id: options.id, "color-interpolation-filters": "sRGB" })}
        >${
          drawn.greyscale
            ? html`<feColorMatrix ${attributes({ type: "saturate", values: "0" })} />`
            : ""
        }${
          drawn.tone === undefined
            ? ""
            : html`<feComponentTransfer
                ><feFuncR ${attributes(table)} /><feFuncG ${attributes(table)} /><feFuncB
                  ${attributes(table)}
              /></feComponentTransfer>`
        }</filter
      >`
    : "";
  const svg = attributes({
    class: `${options.className} drawn-picture`,
    viewBox: drawn.viewBox,
    width: options.width,
    height: options.height,
    preserveAspectRatio: "xMidYMid meet",
    ...(options.alt === ""
      ? { "aria-hidden": "true" }
      : { role: "img", "aria-label": options.alt }),
    focusable: "false",
  });
  const image = attributes({
    href: url,
    width: original.width,
    height: original.height,
    preserveAspectRatio: "none",
    ...(drawn.transform === "" ? {} : { transform: drawn.transform }),
    ...(filtered ? { filter: `url(#${options.id})` } : {}),
  });
  // A watermark (T-158d2b), drawn over the picture where it is shown directly.
  const marked = options.marked;
  const shadow = marked && {
    d: marked.shadow,
    fill: "#000",
    "fill-opacity": Math.round(marked.opacity * 60) / 100,
  };
  const white = marked && { d: marked.white, fill: "#fff", "fill-opacity": marked.opacity };
  const mark =
    shadow === undefined || white === undefined
      ? ""
      : html`<path ${attributes(shadow)} /><path ${attributes(white)} />`;
  return html`<svg ${svg}>
    ${filter}
    <image ${image} />
    ${mark}
  </svg>`;
}

/**
 * Attributes from names and values, each value escaped as the page's
 * template escapes it (for markup whose attributes are chosen in code).
 */
function attributes(pairs: Readonly<Record<string, string | number>>): SafeHtml {
  return html`${Object.entries(pairs).map(([name, value]) => html`${name}="${value}" `)}`;
}

/** The size a drawn picture is shown at: its own, within `PAGE_PICTURE_SIDE`. */
function drawnSize(
  drawn: NonNullable<PublicImageService["drawn"]>,
  side: number,
): { width: number; height: number } {
  const longer = Math.max(drawn.width, drawn.height);
  if (longer <= side) return { width: drawn.width, height: drawn.height };
  return {
    width: Math.max(1, Math.round((drawn.width * side) / longer)),
    height: Math.max(1, Math.round((drawn.height * side) / longer)),
  };
}

/** The pictures an item page shows (T-058d): its files with an image service, in order. */
function shownPictures(view: PublicItemView) {
  return view.files.flatMap((f) => (f.image === undefined ? [] : [{ file: f, image: f.image }]));
}

/** A picture's text description: the item's title, numbered when there are several. */
function pictureAlt(language: string | undefined, title: string, n: number, count: number): string {
  return count === 1 ? title : pt(language, "public.image.alt", { title, n: n + 1, total: count });
}

/**
 * The picture an item page is shared with (T-088c4b, D-169): its first
 * picture, exactly as the page shows it (the same size, from the same
 * image service, with the same text description), at an absolute address
 * on the site's own host. `view.files` holds only what the public may have
 * (the public reader's files of a record public on the site, none waiting
 * for approval, none a scan refused), and a picture only for the site's own
 * items, so a private or unpublished file can't be the one; none when the
 * page shows no picture.
 */
function sharedImageOf(
  language: string | undefined,
  origin: string,
  title: string,
  view: PublicItemView,
): SharedImage | undefined {
  const shown = shownPictures(view);
  const first = shown[0];
  if (!first?.image.service.startsWith("/")) return undefined;
  const alt = pictureAlt(language, title, 0, shown.length);
  // The original itself where pictures are shown directly (S-185), with its
  // own type and size (S-399), not a rendering's.
  if (first.image.direct === true) {
    return {
      url: first.file.url,
      type: first.file.mediaType,
      width: first.image.width,
      height: first.image.height,
      alt,
    };
  }
  const size = pictureSize(first.image);
  return {
    url: `${origin}${first.image.service}/full/${String(size.width)},${String(size.height)}/0/default.jpg`,
    type: "image/jpeg",
    width: size.width,
    height: size.height,
    alt,
  };
}

/** One of the on-picture buttons' stroke icons: decorative, the button's label names it. */
function pictureIcon(path: string): SafeHtml {
  return html`<svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d="${path}" />
  </svg>`;
}

const ICON_PREVIOUS = "M15 5l-7 7 7 7";
const ICON_NEXT = "M9 5l7 7-7 7";
const ICON_ZOOM =
  "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20M8 10.5h5M10.5 8v5";

/**
 * The item's images (T-058d, D-163; S-429): each a plain picture from its
 * IIIF image service (the largest listed size within `PAGE_PICTURE_SIDE`),
 * which is in the page as an ordinary image and stays there whatever the
 * script does; `/site/zoom.js` only adds deep zoom over it, once the
 * viewer's own picture has drawn. The controls are one bar under the
 * picture (John, 2026-12-09, phone option B): Previous, "1 of 2" and Next
 * on the left (links to the other picture, which the script turns into
 * flipping through), and Zoom (the script unhides it) on the right. Its text description is the
 * item's title (numbered when there are several): no file name ever shows.
 */
function picturesOf(
  language: string | undefined,
  title: string,
  view: PublicItemView,
): SafeHtml | "" {
  const shown = shownPictures(view);
  if (shown.length === 0) return "";
  const several = shown.length > 1;
  const count = shown.length;
  // The viewer's words travel as data on the section, so the one script
  // (`/site/zoom.js`) serves every language.
  const words = {
    ...viewerWords(language),
    ...(several
      ? {
          "data-w-previous": pt(language, "public.image.previous"),
          "data-w-next": pt(language, "public.image.next"),
        }
      : {}),
    "data-w-status": pt(language, "public.image.status", { n: "{n}", total: "{total}" }),
    "data-w-show": pt(language, "public.image.show", { n: "{n}", total: "{total}" }),
  };
  const wordAttributes = html`${Object.entries(words).map(
    ([name, value]) => html`${name}="${value}" `,
  )}`;
  // Several pictures are one viewer you flip through (John, 2026-12-07):
  // /site/zoom.js shows one at a time, with the arrows on the picture and
  // small pictures to choose from; without it every picture shows, one
  // below the other, each with its arrows linking to its neighbours.
  const pager = several
    ? html`<div class="gallery-pager" hidden>
        <span class="visually-hidden gallery-status" aria-live="polite"
          >${pt(language, "public.image.status", { n: 1, total: count })}</span
        >
        <ul class="gallery-thumbs">
          ${shown.map(({ file, image }, n) => {
            const small = image.sizes[0] ?? { width: 1, height: 1 };
            const label = pt(language, "public.image.show", { n: n + 1, total: count });
            if (image.drawn !== undefined) {
              return html`<li>
                <button ${attributes({ type: "button", "data-show": n, "aria-label": label })}>
                  ${drawnPicture(image.drawn, image, file.url, {
                    id: `drawn-${String(n + 1)}-small`,
                    className: "gallery-thumb",
                    alt: "",
                    marked: image.marked,
                    ...drawnSize(image.drawn, Math.max(small.width, small.height)),
                  })}
                </button>
              </li>`;
            }
            return html`<li>
              <button type="button" data-show="${n}" aria-label="${label}">
                <img
                  src="${image.direct === true ? file.url : `${image.service}/full/${String(small.width)},${String(small.height)}/0/default.jpg`}"
                  data-original="${file.url}"
                  alt=""
                  loading="lazy"
                  width="${small.width}"
                  height="${small.height}"
                />
              </button>
            </li>`;
          })}
        </ul>
      </div>`
    : "";
  return html`<section
    class="item-images"
    aria-label="${pt(language, "public.image.label")}"
    ${wordAttributes}
    ${several ? html`data-gallery` : ""}
  >
    ${shown.map(({ file, image }, n) => {
      const size = pictureSize(image);
      const alt = pictureAlt(language, title, n, count);
      const before = (n + count - 1) % count;
      const after = (n + 1) % count;
      return html`<figure
        class="zoom"
        id="item-image-${n + 1}"
        ${attributes(image.drawn === undefined ? { "data-zoom": image.service } : { "data-drawn": "1" })}
        data-width="${image.width}"
        data-height="${image.height}"
        data-tile="${image.tileWidth}"
        data-factors="${image.scaleFactors.join(",")}"
        data-original="${file.url}"
        ${image.direct === true ? html`data-direct="1"` : ""}
      >
        <div class="zoom-stage">
          ${
            image.drawn === undefined
              ? html`<img
                  class="zoom-picture"
                  src="${image.direct === true ? file.url : `${image.service}/full/${String(size.width)},${String(size.height)}/0/default.jpg`}"
                  ${n === 0 ? "" : html`loading="lazy"`}
                  alt="${alt}"
                  width="${size.width}"
                  height="${size.height}"
                />`
              : drawnPicture(image.drawn, image, file.url, {
                  id: `drawn-${String(n + 1)}`,
                  className: "zoom-picture",
                  alt,
                  marked: image.marked,
                  ...drawnSize(image.drawn, PAGE_PICTURE_SIDE),
                })
          }
        </div>
        <div class="pic-bar">
          ${
            several
              ? html`<span class="pic-steps"
                  ><a
                    class="pic-btn pic-prev"
                    href="#item-image-${before + 1}"
                    data-step="-1"
                    aria-label="${pt(language, "public.image.previous")}"
                    >${pictureIcon(ICON_PREVIOUS)}</a
                  >
                  <span class="pic-count" aria-hidden="true"
                    >${pt(language, "public.image.count", { n: n + 1, total: count })}</span
                  >
                  <a
                    class="pic-btn pic-next"
                    href="#item-image-${after + 1}"
                    data-step="1"
                    aria-label="${pt(language, "public.image.next")}"
                    >${pictureIcon(ICON_NEXT)}</a
                  ></span
                >`
              : ""
          }
          <span class="pic-actions">
            <button
              type="button"
              class="pic-btn"
              data-zoom-open
              hidden
              aria-label="${pt(language, "public.image.zoom")}"
            >
              ${pictureIcon(ICON_ZOOM)}
            </button>
          </span>
        </div>
      </figure>`;
    })}
    ${pager}
  </section>`;
}

/**
 * The spread of a book view that shows page `n` (from 0): the first page
 * alone, as a book's cover, then two pages side by side (2 and 3, 4 and
 * 5, …); the last page alone when it has no partner.
 */
export function bookSpread(n: number, count: number): readonly number[] {
  if (count < 1) return [];
  const page = Math.min(Math.max(0, n), count - 1);
  if (page === 0) return [0];
  const left = page % 2 === 1 ? page : page - 1;
  return left + 1 < count ? [left, left + 1] : [left];
}

/** The address of an item's book view at page `n` (from 1), keeping the words looked for. */
function bookUrl(recordId: string, n: number, query?: string): string {
  return `/records/${recordId}?book=${String(n)}${query === undefined ? "" : `&q=${encodeURIComponent(query)}`}`;
}

/** The page a book view opens at (from 0): the one asked for, or the first with a place found. */
function bookPageOf(view: PublicItemView, shown: ReturnType<typeof shownPictures>): number {
  if (view.book === "found") {
    const first = view.wordHits?.hits[0]?.fileId;
    const n = shown.findIndex((p) => p.file.id === first);
    return Math.max(0, n);
  }
  return Math.min(Math.max(0, (view.book ?? 1) - 1), shown.length - 1);
}

/**
 * The book view (T-157d): an item's pictures as the pages of a book, the
 * spread that holds the page asked for (`bookSpread`), with Previous and
 * Next, "Pages 2–3 of 10", a form to go to a page and a row of small pages
 * to choose from, every one a plain link or form, so it works with the
 * keyboard, a screen reader and no script. Each page is a figure the photo
 * tags' and found words' outlines fit (`/site/tags.js`), with its page
 * number as its caption and the picture's usual text description.
 */
function bookHtml(language: string | undefined, title: string, view: PublicItemView): SafeHtml {
  const shown = shownPictures(view);
  const count = shown.length;
  const spread = bookSpread(bookPageOf(view, shown), count);
  const first = spread[0] ?? 0;
  const last = spread[spread.length - 1] ?? first;
  const query = view.wordHits?.query;
  const at = (n: number): string => bookUrl(view.recordId, n + 1, query);
  const where =
    first === last
      ? pt(language, "public.book.page", { n: first + 1, total: count })
      : pt(language, "public.book.pages", { first: first + 1, last: last + 1, total: count });
  return html`<section class="item-book" aria-label="${pt(language, "public.book.label")}">
    <nav class="book-nav" aria-label="${pt(language, "public.book.nav")}">
      ${
        first > 0
          ? html`<a class="pic-btn book-prev" rel="prev" href="${at(first - 1)}"
              >${pictureIcon(ICON_PREVIOUS)}<span>${pt(language, "public.book.previous")}</span></a
            >`
          : ""
      }
      <span class="book-where" aria-live="polite">${where}</span>
      ${
        last < count - 1
          ? html`<a class="pic-btn book-next" rel="next" href="${at(last + 1)}"
              ><span>${pt(language, "public.book.next")}</span>${pictureIcon(ICON_NEXT)}</a
            >`
          : ""
      }
      <form class="book-go" method="get" action="/records/${view.recordId}">
        <label
          >${pt(language, "public.book.go")}
          <input
            ${attributes({
              type: "number",
              name: "book",
              min: 1,
              max: count,
              value: first + 1,
              inputmode: "numeric",
            })}
        /></label>
        ${query === undefined ? "" : html`<input type="hidden" name="q" value="${query}" />`}
        <button type="submit">${pt(language, "public.book.go_button")}</button>
      </form>
    </nav>
    <div class="book-spread">
      ${spread.map((n) => {
        const page = shown[n];
        if (page === undefined) return "";
        const { file, image } = page;
        const alt = pictureAlt(language, title, n, count);
        const size = pictureSize(image);
        return html`<figure class="zoom book-page" data-original="${file.url}">
          <div class="zoom-stage">
            ${
              image.drawn === undefined
                ? html`<img
                    class="zoom-picture"
                    src="${image.direct === true ? file.url : `${image.service}/full/${String(size.width)},${String(size.height)}/0/default.jpg`}"
                    alt="${alt}"
                    width="${size.width}"
                    height="${size.height}"
                  />`
                : drawnPicture(image.drawn, image, file.url, {
                    id: `book-drawn-${String(n + 1)}`,
                    className: "zoom-picture",
                    alt,
                    marked: image.marked,
                    ...drawnSize(image.drawn, PAGE_PICTURE_SIDE),
                  })
            }
          </div>
          <figcaption>${pt(language, "public.book.page", { n: n + 1, total: count })}</figcaption>
        </figure>`;
      })}
    </div>
    <ol class="book-thumbs" aria-label="${pt(language, "public.book.all_pages")}">
      ${shown.map(({ file, image }, n) => {
        const small = image.sizes[0] ?? { width: 1, height: 1 };
        const current = spread.includes(n);
        const link = {
          href: at(n),
          "aria-label": pt(language, "public.book.page", { n: n + 1, total: count }),
          ...(current ? { "aria-current": "page" } : {}),
        };
        return html`<li>
          <a ${attributes(link)}>
            ${
              image.drawn === undefined
                ? html`<img
                    src="${image.direct === true ? file.url : `${image.service}/full/${String(small.width)},${String(small.height)}/0/default.jpg`}"
                    alt=""
                    loading="lazy"
                    width="${small.width}"
                    height="${small.height}"
                  />`
                : html`<span class="book-thumb-number">${n + 1}</span>`
            }
          </a>
        </li>`;
      })}
    </ol>
    <p><a href="/records/${view.recordId}">${pt(language, "public.book.back")}</a></p>
  </section>`;
}

/** One record on the browse page: its address and public title. */
export interface BrowseEntry {
  readonly id: string;
  readonly title: string;
  /** Its public type and date, when its public output has them. */
  readonly type?: string;
  readonly date?: string;
  /** Its first public identifier, place and collection (S-203's Research view). */
  readonly identifier?: string;
  readonly place?: string;
  readonly collection?: string;
}

/** How many records a browse page lists (S-193: cards, so a multiple of 2, 3 and 4). */
export const BROWSE_PAGE_SIZE = 24;
/** The last browse page there is: no further than `MAX_SHOWN_OFFSET` records in. */
export const MAX_BROWSE_PAGE = Math.floor(MAX_SHOWN_OFFSET / BROWSE_PAGE_SIZE) + 1;

/**
 * The listing pages: Browse, the site's items (S-2930), and "People and
 * places" (S-2900), whose two addresses open the list at its first tab or
 * its places (public-name-lists.ts). Each record on them is read through the
 * public reader, so only public output is ever shown: a donor's address or
 * phone, held in staff-only fields, never.
 */
export const LISTINGS = Object.freeze(["/browse", "/people", "/places"] as const);

/** The install's portal page (T-161b, D-489): a search box and one page of results. */
export function portalPage(
  look: Look,
  q: string,
  page: number,
  found: {
    readonly results: readonly {
      readonly url: string;
      readonly title: string;
      readonly organization: string;
      readonly site: string;
    }[];
    readonly more: boolean;
  },
): PageReply {
  const lang = look.language;
  const title = pt(lang, "public.portal.title");
  const href = (n: number) =>
    `/portal?${new URLSearchParams({ ...(q === "" ? {} : { q }), page: String(n) }).toString()}`;
  const list =
    found.results.length === 0
      ? html`<p class="muted">
          ${pt(lang, page > 1 ? "public.portal.no_more" : "public.portal.none")}
        </p>`
      : html`<ol class="portal-results">
          ${found.results.map(
            (r) =>
              html`<li>
                <a href="${r.url}"
                  >${r.title === "" ? pt(lang, "public.portal.untitled") : r.title}</a
                >
                <span class="muted"
                  >${pt(lang, "public.portal.held_by", {
                    site: r.site,
                    organization: r.organization,
                  })}</span
                >
              </li>`,
          )}
        </ol>`;
  const pager =
    page > 1 || found.more
      ? html`<nav class="pager" aria-label="${pt(lang, "public.pager.label")}">
          ${page > 1 ? html`<a href="${href(page - 1)}" rel="prev">${pt(lang, "public.portal.previous")}</a>` : ""}
          ${found.more ? html`<a href="${href(page + 1)}" rel="next">${pt(lang, "public.portal.next")}</a>` : ""}
        </nav>`
      : "";
  return pageReply(
    200,
    layout(look, {
      title: page === 1 ? title : pt(lang, "public.portal.title_page", { page }),
      main: html`<h1>${title}</h1>
        <p class="muted">${pt(lang, "public.portal.lead")}</p>
        <form role="search" method="get" action="/portal">
          <label for="portal-q">${pt(lang, "public.portal.label")}</label>
          <input id="portal-q" name="q" type="search" maxlength="200" value="${q}" />
          <button type="submit">${pt(lang, "public.search.submit")}</button>
        </form>
        ${list} ${pager}`,
    }),
  );
}

/** The places page's views (T-211): the list, the map by year and, where there are any, old maps (T-215). */
function placeViewsHtml(
  now: "list" | "map" | "oldmaps",
  language: string | undefined,
  oldMaps: boolean,
): SafeHtml {
  const one = (view: "list" | "map" | "oldmaps", href: string) => {
    const words =
      view === "oldmaps"
        ? pt(language, "public.oldmap.view")
        : pt(language, `public.yearmap.view_${view}`);
    return view === now
      ? html`<li>
          <strong aria-current="true">${words}</strong>
        </li>`
      : html`<li><a href="${href}">${words}</a></li>`;
  };
  return html`<nav aria-label="${pt(language, "public.yearmap.views")}">
    <ul class="decade-bar">
      ${one("list", "/places")} ${one("map", "/places?view=map")}
      ${oldMaps ? one("oldmaps", "/places?view=oldmaps") : ""}
    </ul>
  </nav>`;
}

/**
 * The site's browse page (T-080d1; cards and numbered pages, S-193, John
 * 2026-12-04): its items (S-2930; John, 2026-12-27: "browse should be
 * items"), those with a picture first and then the most recently changed,
 * as picture cards like the home page's and page numbers at the bottom, with
 * the way to its collections and to its people and places. Every title is
 * the record's public title, escaped.
 */
export function browsePage(
  look: Look,
  cards: readonly HomeCard[],
  page: number,
  pages: number,
  /** Browse's filters (S-1060): as drawn, the chosen ones in words, and their pages' addresses. */
  narrowed: {
    readonly filters?: SafeHtml | "";
    readonly words?: string;
    readonly href?: (n: number) => string;
  } = {},
): PageReply {
  const say = (key: string) => pt(look.language, key);
  const { words = "" } = narrowed;
  const none = words === "" ? "public.listing.browse.none" : "public.search.nothing_limits";
  // The subject box's suggestions (S-2103).
  const suggests = String(narrowed.filters ?? "").includes("data-choices");
  const list =
    cards.length === 0
      ? html`<p class="muted">${say(page === 1 ? none : "public.naming.none_more")}</p>`
      : homeCards(cards, look.search, look.language);
  return listPage(look, "browse", {
    title: say("public.listing.browse.heading"),
    tab: say("public.listing.browse.title"),
    suffix: `${words}${page === 1 ? "" : pt(look.language, "public.search.page_suffix", { page })}`,
    lead: say("public.listing.browse.lead"),
    // Not a page there is, so it is never kept or counted (S-1060).
    ...(words !== "" && cards.length === 0 && page === 1 ? { status: 404 } : {}),
    script: suggests,
    parts: {
      ...(narrowed.filters === undefined ? {} : { filters: narrowed.filters }),
      list: html`<ul class="browse-others">
          <li><a href="/collections">${say("public.collections.title")}</a></li>
          <li><a href="/people">${say("public.names.title")}</a></li>
        </ul>
        <nav aria-label="${say("public.listing.records")}">${list}</nav>`,
      page_numbers: html`${pageNumbers(
        page,
        // Nor how many there would be, where none can be shown.
        words !== "" && cards.length === 0 ? 1 : pages,
        narrowed.href,
        look.language,
      )}${suggests ? html`<script src="/site/search.js?v=${SEARCH_VERSION}"></script>` : ""}`,
    },
  });
}

/**
 * Numbered pages under a list (S-193): Previous, the first and last pages,
 * two either side of this one (gaps shown as an ellipsis), and Next. Nothing
 * for a single page.
 */
export function pageNumbers(
  page: number,
  pages: number,
  href: (n: number) => string = (n) => (n === 1 ? "/browse" : `/browse?page=${String(n)}`),
  language?: string,
  /** What these are the pages of, where a page has two lists. */
  label = pt(language, "public.pager.label"),
): SafeHtml {
  if (pages <= 1) return html``;
  const pageLabel = (n: number) => pt(language, "public.pager.page", { page: n });
  const shown: (number | "gap")[] = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - page) <= 2) shown.push(n);
    else if (shown[shown.length - 1] !== "gap") shown.push("gap");
  }
  return html`<nav class="page-numbers" aria-label="${label}">
    <ul>
      ${
        page > 1
          ? html`<li>
              <a href="${href(page - 1)}" rel="prev">${pt(language, "public.pager.previous")}</a>
            </li>`
          : html`<li>
              <span class="pn-off" aria-hidden="true"
                >${pt(language, "public.pager.previous")}</span
              >
            </li>`
      }
      ${shown.map((n) =>
        n === "gap"
          ? html`<li><span class="pn-gap" aria-hidden="true">…</span></li>`
          : n === page
            ? html`<li><span class="pn-here" aria-current="page">${String(n)}</span></li>`
            : html`<li>
                <a href="${href(n)}" aria-label="${pageLabel(n)}">${String(n)}</a>
              </li>`,
      )}
      ${
        page < pages
          ? html`<li>
              <a href="${href(page + 1)}" rel="next">${pt(language, "public.pager.next")}</a>
            </li>`
          : html`<li>
              <span class="pn-off" aria-hidden="true">${pt(language, "public.pager.next")}</span>
            </li>`
      }
    </ul>
  </nav>`;
}

/** A browse page number in a URL: 1 to `MAX_BROWSE_PAGE`, no leading zero. */
export function parseBrowsePage(value: string | undefined): number | "bad" {
  if (value === undefined) return 1;
  if (!/^[1-9][0-9]{0,3}$/.test(value)) return "bad";
  const page = Number(value);
  return page > MAX_BROWSE_PAGE ? "bad" : page;
}

/** How many hits a search page lists. */
export const SEARCH_PAGE_SIZE = 20;
/** The last search page there is: no further than `MAX_PUBLIC_SEARCH_OFFSET` hits in. */
export const MAX_SEARCH_PAGE = Math.floor(MAX_PUBLIC_SEARCH_OFFSET / SEARCH_PAGE_SIZE) + 1;

/** What the search page shows: nothing asked yet, a search too long to run, or hits. */
export type SearchOutcome =
  | { readonly kind: "form" }
  | { readonly kind: "too_long"; readonly query: string }
  | {
      readonly kind: "hits";
      readonly query: string;
      readonly filters: PublicSearchFilters;
      readonly entries: readonly BrowseEntry[];
      readonly page: number;
      readonly more: boolean;
      /** Counts of the hits' facet values (T-080d3); left out when they couldn't be read. */
      readonly facets?: SearchFacets;
    };

/** The address of a search: the words, the facets chosen, and the page past the first. */
export function searchHref(query: string, filters: PublicSearchFilters, page = 1): string {
  const parts: string[] = [];
  if (query !== "") parts.push(`q=${encodeURIComponent(query)}`);
  if (filters.type !== undefined) parts.push(`type=${encodeURIComponent(filters.type)}`);
  if (filters.subject !== undefined) parts.push(`subject=${encodeURIComponent(filters.subject)}`);
  if (filters.decade !== undefined) parts.push(`decade=${String(filters.decade)}`);
  if (page > 1) parts.push(`page=${String(page)}`);
  return parts.length === 0 ? "/search" : `/search?${parts.join("&")}`;
}

const DCMI_TYPE = "http://purl.org/dc/dcmitype/";

/** A facet value as a visitor reads it: a DCMI type's name, a decade as "1950s". */
function facetLabel(
  facet: keyof PublicSearchFilters,
  value: string | number,
  language?: string,
): string {
  if (facet === "decade") {
    return pt(language, "public.recordmap.decade_name", { decade: String(value) });
  }
  const text = String(value);
  if (facet === "type" && !/^en(?:-|$)/i.test(language ?? "en")) return typeWords(text, language);
  return facet === "type" && text.startsWith(DCMI_TYPE)
    ? text.slice(DCMI_TYPE.length).replace(/([a-z])([A-Z])/g, "$1 $2")
    : text;
}

/** Each facet's heading, by its key in the catalog. */
const FACET_HEADINGS: Readonly<Record<keyof PublicSearchFilters, string>> = Object.freeze({
  type: "public.search.type",
  subject: "public.search.subject",
  decade: "public.item.date",
  place: "public.item.place",
  collection: "public.search.collection",
  image: "public.search.picture",
  from: "public.search.from",
  to: "public.search.to",
  ranges: "public.search.range",
});

function facetHeading(facet: keyof PublicSearchFilters, language?: string): string {
  return pt(language, FACET_HEADINGS[facet]);
}

function facetPanel(
  query: string,
  filters: PublicSearchFilters,
  facets: SearchFacets,
  language?: string,
): SafeHtml {
  const groups: [keyof PublicSearchFilters, readonly FacetCount[]][] = [
    ["type", facets.types],
    ["subject", facets.subjects],
    ["decade", facets.decades],
  ];
  const shown = groups.filter(
    ([facet, counts]) => filters[facet] === undefined && counts.length > 0,
  );
  if (shown.length === 0) return html``;
  return html`<nav aria-label="${pt(language, "public.search.narrow")}" class="facets">
    <h2>${pt(language, "public.search.narrow")}</h2>
    ${shown.map(
      ([facet, counts]) =>
        html`<h3>${facetHeading(facet, language)}</h3>
          <ul>
            ${counts.map((c) => {
              const value = facet === "decade" ? Number(c.value) : c.value;
              return html`<li>
                <a href="${searchHref(query, { ...filters, [facet]: value })}"
                  >${facetLabel(facet, value, language)}</a
                >
                <span class="muted">(${c.count})</span>
              </li>`;
            })}
          </ul>`,
    )}
  </nav>`;
}

/** The facets chosen in `filters`, with their values, in a fixed order. */
function chosenOf(filters: PublicSearchFilters): [keyof PublicSearchFilters, string | number][] {
  return (["type", "subject", "decade"] as const).flatMap((facet) => {
    const value = filters[facet];
    return value === undefined
      ? []
      : [[facet, value] as [keyof PublicSearchFilters, string | number]];
  });
}

/** `filters` without `facet`. */
function without(
  filters: PublicSearchFilters,
  facet: keyof PublicSearchFilters,
): PublicSearchFilters {
  return Object.fromEntries(Object.entries(filters).filter(([key]) => key !== facet));
}

function chosenFilters(query: string, filters: PublicSearchFilters, language?: string): SafeHtml {
  const chosen = chosenOf(filters);
  if (chosen.length === 0) return html``;
  return html`<ul class="chosen" aria-label="${pt(language, "public.search.chosen")}">
    ${chosen.map(
      ([facet, value]) =>
        html`<li>
          ${facetHeading(facet, language)}: ${facetLabel(facet, value, language)}
          <a href="${searchHref(query, without(filters, facet))}"
            >${pt(language, "public.search.remove")}</a
          >
        </li>`,
    )}
  </ul>`;
}

function entryList(
  entries: readonly BrowseEntry[],
  className: string,
  language?: string,
): SafeHtml {
  return html`<ul class="${className}">
    ${entries.map(
      (e) =>
        html`<li>
          <a href="/records/${e.id}">${e.title}</a>
          ${
            e.type === undefined && e.date === undefined
              ? ""
              : html`<span class="muted"
                  >${[
                    e.type === undefined ? undefined : typeWords(e.type, language),
                    e.date === undefined ? undefined : dateWords(e.date, language),
                  ]
                    .filter((x) => x !== undefined)
                    .join(", ")}</span
                >`
          }
        </li>`,
    )}
  </ul>`;
}

/**
 * The site's search page (T-080d2): a search form (no script) and, for a
 * search, the matching records the site shows, best match first, each
 * linking to its page, with a link to the next page. What the visitor typed
 * comes back only escaped, in the form and the heading.
 */
export function searchPage(
  look: Look,
  outcome: SearchOutcome,
  siteFacets?: SearchFacets,
  advanced: AdvancedSearch = {},
  /** Every decade on the site, for the advanced search's list (S-196). */
  siteDecades?: readonly FacetCount[],
): PageReply {
  const query = outcome.kind === "form" ? "" : outcome.query;
  const filters = outcome.kind === "hits" ? outcome.filters : {};
  // The chosen facets go with the next search, so typing new words keeps them.
  const kept = chosenOf(filters).map(
    ([facet, value]) => html`<input type="hidden" name="${facet}" value="${String(value)}" />`,
  );
  // Centered, with a wide box (S-193, John 2026-12-04), and advanced search under it.
  const form = html`<form class="site-search" action="/search" method="get" role="search">
      <label for="q">${pt(look.language, "public.search.label")}</label>
      <input
        id="q"
        name="q"
        type="search"
        maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
        value="${Object.keys(advanced).length > 0 ? "" : query}"
      />
      ${kept}
      <button type="submit">${pt(look.language, "public.search.submit")}</button>
    </form>
    ${advancedPanel(filters, siteFacets, advanced, true, siteDecades, look.language)}`;
  let results: SafeHtml | string = "";
  if (outcome.kind === "too_long") {
    results = html`<p role="status">
      ${pt(look.language, "public.search.too_long", { max: MAX_PUBLIC_SEARCH_QUERY })}
    </p>`;
  } else if (outcome.kind === "hits") {
    const { entries, page, more, facets } = outcome;
    const heading =
      query === ""
        ? pt(look.language, "public.search.results")
        : pt(look.language, "public.search.results_for", { query });
    results = html`<h2>
        ${heading}${page > 1 ? pt(look.language, "public.search.page_suffix", { page }) : ""}
      </h2>
      ${chosenFilters(query, filters, look.language)}
      ${
        entries.length === 0
          ? html`<p class="muted" role="status">
              ${pt(look.language, page === 1 ? "public.search.no_match" : "public.portal.no_more")}
            </p>`
          : html`<nav aria-label="${pt(look.language, "public.search.results")}">
              ${entryList(entries, "browse", look.language)}
            </nav>`
      }
      ${
        more && page < MAX_SEARCH_PAGE
          ? html`<p>
              <a href="${searchHref(query, filters, page + 1)}" rel="next"
                >${pt(look.language, "public.search.more")}</a
              >
            </p>`
          : ""
      }
      ${
        page > 1
          ? html`<p>
              <a href="${searchHref(query, filters)}"
                >${pt(look.language, "public.search.back_to_first")}</a
              >
            </p>`
          : ""
      }
      ${facets === undefined || page > 1 ? "" : facetPanel(query, filters, facets, look.language)}`;
  }
  const title =
    outcome.kind !== "hits"
      ? pt(look.language, "public.search.submit")
      : query === ""
        ? pt(look.language, "public.search.results_title")
        : pt(look.language, "public.search.title_query", { query });
  return pageReply(
    200,
    layout(look, {
      title,
      main: html`<h1>${pt(look.language, "public.search.submit")}</h1>
        ${form} ${results}
        <p><a href="/browse">${pt(look.language, "public.search.browse_every")}</a></p>`,
    }),
    { script: true },
  );
}

/** What an advanced search was given (S-193): each part's words, as typed. */
export interface AdvancedSearch {
  readonly all?: string;
  readonly phrase?: string;
  readonly any?: string;
  readonly none?: string;
}

/** The advanced search's word boxes, in order. */
const ADVANCED_FIELDS = [
  ["all", "public.search.words_all"],
  ["phrase", "public.search.words_phrase"],
  ["any", "public.search.words_any"],
  ["none", "public.search.words_none"],
] as const;

/**
 * An advanced search's parts from a search address (S-193), or "bad" for
 * one given twice or holding a control character. Empty parts are left out.
 */
export function parseAdvancedSearch(
  query: Readonly<Record<string, unknown>>,
): AdvancedSearch | "bad" {
  const out: Record<string, string> = {};
  for (const [name] of ADVANCED_FIELDS) {
    const raw = query[name];
    if (raw === undefined) continue;
    if (typeof raw !== "string") return "bad";
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(raw)) return "bad";
    const words = raw.trim().replace(/\s+/g, " ");
    if (words !== "") out[name] = words;
  }
  return out;
}

/**
 * An advanced search as one search the index understands (S-193): web
 * search syntax, where words are all required, a quoted phrase is exact,
 * `or` joins alternatives and a leading `-` leaves a word out. Quotes and
 * dashes the visitor typed are dropped from each part, so a part can't
 * change another's meaning.
 */
export function advancedQueryText(parts: AdvancedSearch): string {
  const typed = (text: string | undefined) =>
    (text ?? "")
      .replace(/["-]/g, " ")
      .split(" ")
      .filter((w) => w !== "");
  const words = (text: string | undefined) => typed(text).filter((w) => w.toLowerCase() !== "or");
  const out: string[] = [];
  out.push(...words(parts.all));
  // Between quotes "or" is a word like any other: without it "now or never" is never found (S-1591).
  const phrase = typed(parts.phrase);
  if (phrase.length > 0) out.push(`"${phrase.join(" ")}"`);
  const any = words(parts.any);
  if (any.length > 0) out.push(any.join(" or "));
  out.push(...words(parts.none).map((w) => `-${w}`));
  return out.join(" ");
}

/**
 * The advanced search (S-193): word boxes and the site's own types,
 * subjects and decades to narrow by, in a panel that opens without a
 * script. It searches the same index as the box above it.
 */
function advancedPanel(
  filters: PublicSearchFilters,
  facets: SearchFacets | undefined,
  advanced: AdvancedSearch,
  open = false,
  decades?: readonly FacetCount[],
  language?: string,
  /** The page loads /site/search.js itself. */
  scripted = false,
): SafeHtml {
  // Short lists (types, decades) stay lists; one the page didn't read is
  // filled by /site/search.js when the panel opens (S-196).
  const select = (
    name: "type" | "decade",
    facet: "types" | "decades",
    label: string,
    values: readonly FacetCount[],
    words: (v: string) => string,
  ) => {
    // One chosen by a link that the list no longer offers stays chosen (S-3600).
    const chosen = String(filters[name] ?? "");
    const kept = chosen !== "" && !values.some((v) => v.value === chosen);
    return html`<p class="adv-field">
      <label for="adv-${name}">${label}</label>
      <select id="adv-${name}" name="${name}" data-facet="${facet}">
        <option value="">${pt(language, "public.search.any")}</option>
        ${values.map(
          (v) =>
            html`<option value="${v.value}" ${chosen === v.value ? html`selected` : ""}>
              ${words(v.value)}
            </option>`,
        )}
        ${kept ? html`<option value="${chosen}" selected>${words(chosen)}</option>` : ""}
      </select>
    </p>`;
  };
  // Subjects can run to hundreds: typed, with suggestions as you type (S-196).
  const subject = html`<p class="adv-field">
    <label for="adv-subject">${pt(language, "public.search.subject")}</label>
    <input
      id="adv-subject"
      name="subject"
      type="text"
      list="adv-subject-list"
      data-facet="subjects"
      autocomplete="off"
      maxlength="${MAX_FACET_VALUE}"
      placeholder="${pt(language, "public.search.subject_placeholder")}"
      value="${filters.subject ?? ""}"
    />
    <datalist id="adv-subject-list">
      ${(facets?.subjects ?? []).map((v) => html`<option value="${v.value}"></option>`)}
    </datalist>
  </p>`;
  const decadeValues = [...(decades ?? facets?.decades ?? [])].sort(
    (a, b) => Number(a.value) - Number(b.value),
  );
  const isOpen = open || Object.keys(advanced).length > 0;
  const name = pt(language, "public.search.advanced");
  // A group of form fields needs a name of its own: the summary isn't one (S-973).
  const state = isOpen ? html`open` : "";
  return html`<details id="advanced-search" class="advanced-search" aria-label="${name}" ${state}>
      <summary>${name}</summary>
      <form action="/search" method="get" class="adv-form" data-choices="/search/choices">
        ${ADVANCED_FIELDS.map(
          ([name, label]) =>
            html`<p class="adv-field">
              <label for="adv-${name}">${pt(language, label)}</label>
              <input
                id="adv-${name}"
                name="${name}"
                type="text"
                maxlength="${MAX_PUBLIC_SEARCH_QUERY}"
                value="${advanced[name] ?? ""}"
              />
            </p>`,
        )}
        ${select("type", "types", pt(language, "public.search.type"), facets?.types ?? [], (v) => typeWords(v, language))}
        ${subject}
        ${select("decade", "decades", pt(language, "public.search.decade"), decadeValues, (v) => facetLabel("decade", v, language))}
        <p class="adv-go"><button type="submit">${pt(language, "public.search.submit")}</button></p>
      </form>
    </details>
    ${scripted ? "" : html`<script src="/site/search.js?v=${SEARCH_VERSION}"></script>`}`;
}

/**
 * The facets chosen in a search's address: one value of each at most, each a
 * value the index could hold (`isFacetValue`; a decade as a multiple of 10).
 */
export function parseSearchFilters(
  query: Readonly<Record<string, unknown>>,
): PublicSearchFilters | "bad" {
  // `null`: given, but not as one text (repeated, say).
  const one = (name: string): string | undefined | null => {
    const raw = query[name];
    if (raw === undefined) return undefined;
    return typeof raw === "string" ? raw : null;
  };
  const type = one("type");
  const subject = one("subject");
  const decadeText = one("decade");
  if (type === null || subject === null || decadeText === null) return "bad";
  if (type !== undefined && !isFacetValue(type)) return "bad";
  if (subject !== undefined && !isFacetValue(subject)) return "bad";
  let decade: number | undefined;
  if (decadeText !== undefined) {
    if (!/^(0|[1-9][0-9]{0,2}0)$/.test(decadeText)) return "bad";
    decade = Number(decadeText);
    if (!isDecade(decade)) return "bad";
  }
  return {
    ...(type === undefined ? {} : { type }),
    ...(subject === undefined ? {} : { subject }),
    ...(decade === undefined ? {} : { decade }),
  };
}

/** A search page number in a URL: 1 to `MAX_SEARCH_PAGE`, no leading zero. */
export function parseSearchPage(value: string | undefined): number | "bad" {
  if (value === undefined) return 1;
  if (!/^[1-9][0-9]{0,2}$/.test(value)) return "bad";
  const page = Number(value);
  return page > MAX_SEARCH_PAGE ? "bad" : page;
}

/** A browse paging point in a URL: `<stamp>_<record ID>`, from a listed (public) record. */
const BROWSE_POINT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

export function parseBrowsePoint(value: string | undefined): ShownRecord | "bad" | undefined {
  if (value === undefined) return undefined;
  const m = BROWSE_POINT.exec(value);
  if (m?.[1] === undefined || m[2] === undefined || Number.isNaN(Date.parse(m[1]))) return "bad";
  return { stamp: m[1], id: m[2] };
}

/** The longest return path the password form carries back. */
export const RETURN_PATH_MAX = 2048;

/**
 * Where a visitor goes after unlocking a site: a path on this same host
 * (with its query), or `/`. Anything that could leave the host (`//x`,
 * `/\x`, a scheme, a backslash or a control character anywhere), or is
 * too long, is `/`: never an open redirect.
 */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > RETURN_PATH_MAX) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  // Browsers read a backslash as "/", and URL parsers drop tabs and newlines.
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (ch === "\\" || code < 0x20 || code === 0x7f) return "/";
  }
  let url: URL;
  try {
    url = new URL(value, "http://site.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "http://site.invalid") return "/";
  // "/.//x" is "//x" once dot segments go: checked again after parsing.
  const path = `${url.pathname}${url.search}`;
  return path.startsWith("//") || path.length > RETURN_PATH_MAX ? "/" : path;
}

/** What the password page tells the visitor, besides asking. */
export type PasswordPageState =
  | { readonly kind: "ask" }
  | { readonly kind: "wrong" }
  | { readonly kind: "throttled"; readonly retryAfterSeconds: number };

/**
 * The password page (D-152, D-133): what every page request on a site with
 * a password gets until the visitor has entered it, whatever the path, so
 * it never tells whether anything is there. It names the site only. The
 * form posts the password and the path to come back to (`safeReturnPath`)
 * to `/site/unlock` on the same host (the page's policy allows forms to
 * this origin only). `403`, not `401`: there is no HTTP authentication
 * scheme to name in `WWW-Authenticate` (RFC 9110 §15.5.2).
 */
export function passwordPage(
  look: Look,
  options: { readonly state: PasswordPageState; readonly returnTo: string },
): PageReply {
  const state = options.state;
  const returnTo = safeReturnPath(options.returnTo);
  let error: SafeHtml | string = "";
  if (state.kind === "wrong") {
    error = html`<p class="error" id="password-error">
      ${pt(look.language, "public.password.wrong")}
    </p>`;
  } else if (state.kind === "throttled") {
    const seconds = Number.isFinite(state.retryAfterSeconds)
      ? Math.max(1, Math.ceil(state.retryAfterSeconds))
      : 60;
    const minutes = Math.ceil(seconds / 60);
    error = html`<p class="error" id="password-error">
      ${pt(look.language, "public.password.throttled", { minutes })}
    </p>`;
  }
  const invalid =
    state.kind === "ask" ? "" : html` aria-invalid="true" aria-describedby="password-error"`;
  const { language } = look;
  const arranged = arrangedPage(look, "password");
  const heading = arranged?.words("title") ?? pt(language, "public.password.title");
  const title = html`<h1>${heading}</h1>`;
  const message = html`<p>
    ${arranged?.words("message") ?? pt(language, "public.password.lead", { site: look.siteName })}
  </p>`;
  const form = html`<form method="post" action="/site/unlock">
    <input type="hidden" name="return" value="${returnTo}" />
    <label for="site-password">${pt(language, "public.password.label")}</label>
    <input
      type="password"
      id="site-password"
      name="password"
      autocomplete="current-password"
      maxlength="1024"
      required${invalid}
    />
    <button type="submit">${pt(language, "public.password.open")}</button>
  </form>`;
  const ask = html`<p class="muted">
    ${arranged?.words("ask") ?? pt(language, "public.password.ask", { site: look.siteName })}
  </p>`;
  return pageReply(
    403,
    layout(look, {
      title: `${state.kind === "ask" ? "" : pt(language, "public.password.error_prefix")}${heading}`,
      main:
        arranged === undefined
          ? html`${title}
              <div class="panel">${message} ${error} ${form} ${ask}</div>`
          : // What went wrong stays with the box it is about, wherever that goes.
            arranged.draw("arrangedPanel", { title, message, form: html`${error} ${form}`, ask }),
    }),
  );
}

/**
 * The restricted page (D-152, D-133): what every page request on a site a
 * site manager has closed to the public gets, whatever the path. The same
 * bytes for every path; it names the site only, never a record, and links
 * nowhere inside the site (all of it is closed). `403`.
 */
export function restrictedPage(look: Look): PageReply {
  const { language } = look;
  const arranged = arrangedPage(look, "restricted");
  const heading = arranged?.words("title") ?? pt(language, "public.restricted.title");
  const title = html`<h1>${heading}</h1>`;
  const message = html`<p>
    ${arranged?.words("message") ?? pt(language, "public.restricted.text", { site: look.siteName })}
  </p>`;
  return pageReply(
    403,
    layout(look, {
      title: heading,
      main:
        arranged === undefined
          ? html`${title}
              <div class="panel">${message}</div>`
          : arranged.draw("arrangedPanel", { title, message }),
    }),
  );
}

/** Where the password page's form posts (D-152). */
export const UNLOCK_PATH = "/site/unlock";

/** Where a popup's Close button posts (T-088g2, D-203). */
export const POPUP_CLOSE_PATH = "/site/popup/close";
/** How long a visitor's analytics ID and their answer to the notice are kept (T-203): one year. */
const INSIGHT_COOKIE_SECONDS = 365 * 24 * 60 * 60;
/** How long a closed popup stays closed: one year (the cookie's limit is 400 days). */
export const POPUP_CLOSED_SECONDS = 365 * 24 * 60 * 60;
/** The most closed popups the cookie remembers: 12 IDs of 36 characters and their separators fit its 512. */
const POPUPS_REMEMBERED = 12;

/**
 * The popups a visitor has closed, from the cookie's value: record IDs
 * joined by `_` (a UUID holds only hex digits and `-`, so the separator
 * can't be inside one). Anything that isn't a record ID is dropped, so a
 * cookie planted with other text closes nothing and leaks nothing into a page.
 */
export function closedPopups(value: string | undefined): ReadonlySet<string> {
  if (value === undefined) return new Set();
  return new Set(value.split("_").filter((id) => isRecordId(id)));
}

/** The cookie's value once `popupId` is closed too: the newest last, the oldest forgotten past the limit. */
export function withClosedPopup(value: string | undefined, popupId: string): string {
  const ids = [...closedPopups(value)].filter((id) => id !== popupId);
  ids.push(popupId);
  return ids.slice(-POPUPS_REMEMBERED).join("_");
}

/** A gate answer as a route's result: the page, or a fixed refusal with its JSON code. */
function answerOf(answer: PublicGateAnswer): PageReply {
  if ("page" in answer) return answer.page;
  throw new Refusal(answer.status, answer.json.error);
}

/**
 * Makes and queues the donor's copy of a form just taken (T-067f4b, D-157),
 * in the background. Only the address the donor typed, normalized as an
 * account's is (a malformed one sends nothing); nothing is logged but the
 * message kind and a fixed code, never the address.
 */
function sendDeedCopy(
  forms: Pick<RecordService, "deedCopyForDonor">,
  deliver: (message: DeedCopyMailInput) => Promise<void>,
  context: ServiceContext,
  submissionId: string,
  log: ((record: ApiLogRecord) => void) | undefined,
): Promise<void> {
  const note = (code: string): void => {
    try {
      log?.({ event: "mail_refused", operation: "deed_copy", code });
    } catch {
      // Logging can't stop anything here.
    }
  };
  return (async () => {
    const copy = await forms.deedCopyForDonor(context, submissionId);
    if (!copy.ok) {
      note("no_copy");
      return;
    }
    if (copy.value === null) return;
    const email = normalizeEmail(copy.value.email.trim());
    if (email === undefined) {
      note("bad_address");
      return;
    }
    await deliver({ ...copy.value, email });
  })().catch(() => {
    // The mailer has logged a refusal by its kind and code already.
  });
}

export interface PublicPageOptions {
  /** The public reader's pool (D-080). */
  readonly db: Database;
  /** Usage statistics (T-151, D-631): searches counted, never who searched. */
  readonly usage?: UsageCounter;
  /**
   * The writer's pool, for a site's public access and visitors' unlocks
   * (T-080f3, D-152): a visitor's try writes counters and an unlock, which
   * the public reader can't. Without it there is no gate (tests of pages
   * alone); `buildAdminServer` always gives it.
   */
  readonly accessDb?: Database;
  /**
   * S-258: the web server may keep cards' copies (`cardCopiesDir`: Oculus
   * reaches the web folder to take them away). Only a card of a site open
   * to everyone is marked.
   */
  readonly cardCopies?: boolean;
  /**
   * When a public read last failed in this process (S-1004): a page drawn
   * around a failure may lack a part, so it isn't saved.
   */
  readonly faultedAt?: () => number | undefined;
  readonly sites: readonly PublicSite[];
  /** The install's portal site (T-161, D-489): only its host answers `/portal`. */
  readonly portalSiteId?: string;
  /** The files folder, and the scanner's limit while scanning is on, for the logo. */
  readonly files?: {
    readonly store: FileStore;
    readonly scanLimitBytes?: number;
    /** Limits on the logo's streams (defaults: `MAX_LOGO_STREAMS` a client, the staff side's minimum rate); tests change them. */
    /** The site's own images' per-client count (S-412); default `MAX_SITE_IMAGE_STREAMS`. */
    readonly imageStreams?: { readonly perClient?: number };
    readonly logoStreams?: {
      readonly perClient?: number;
      readonly minBytes?: number;
      readonly windowMs?: number;
    };
  };
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /** Counts kept in the database in one-request mode (T-111b, D-236): the deed form's limits. */
  readonly sharedCounts?: SharedCounts;
  /**
   * One request per process (shared hosting, D-225): nothing kept between
   * requests, so the no-results page leaves out what costs a scan of the
   * site's words each time (S-412): the spelling suggestion, the subjects
   * nearest the words typed and the decades.
   */
  readonly oneRequest?: boolean;
  /**
   * The public record routes' limiter (`publicApiRoutes({ limiter })`), so
   * pages, the stylesheet and the logo count against the same per-client
   * `public` limit as record reads (D-147). Left out: one of its own.
   */
  readonly limiter?: SessionRateLimiter;
  /**
   * How long a site's look, once read, answers the requests that follow
   * (S-113), in milliseconds: a page and the stylesheet and logo it loads
   * then cost one read, not three. 0 (the default here) reads it every
   * time; the admin server sets `PUBLIC_LOOK_CACHE_MS`. A change of theme,
   * logo or site name shows on the public site within this long.
   */
  readonly lookCacheMs?: number;
  /**
   * Whether visitors may also be offered languages whose catalog is a draft
   * still waiting for review (T-139a4b, D-611), as a site offers them: for a
   * test install where the fluent reviewer reads the pages
   * (`OCULUS_PUBLIC_DRAFT_LANGUAGES=on`). Off: only reviewed catalogs.
   */
  readonly draftLanguages?: boolean;
  readonly timeLimitMs?: number;
  /** The public pool's read slots, shared with the record reads and OAI-PMH. */
  readonly slots?: ReadSlots;
  /**
   * The staff connection, only to list which records a site shows (its
   * stored OAI datestamps, S-041) for the browse page (T-080d1); each is
   * then read through the public reader; and to search the public search
   * index (T-080d2) for IDs, each read the same way. Left out, `/browse`
   * and `/search` are 404.
   */
  readonly listDb?: Database;
  /** The bundled font files (T-081b); read from `packages/api/fonts` when not given. */
  readonly fonts?: PublicFonts;
  /**
   * The edit bar (T-087a, D-166): the passes the staff API makes, and the
   * admin's origin its links lead to. Without it no bar is ever shown.
   */
  readonly editor?: {
    readonly passes: EditorPasses;
    readonly adminOrigin: string;
    /** An installed theme by its key, to be tried on (S-2830). */
    readonly theme?: (key: string) => Promise<unknown>;
    /**
     * For a site at a path on the admin's own host (D-230), where the staff
     * session comes with every request (S-998, D-981): what the person
     * signed in to the admin may do on the site, or `undefined` for nobody.
     * It alone decides the bar there; `"pass"` for a site on a host of its
     * own, where the session never comes and a pass from the admin decides.
     */
    readonly signedIn?: (
      cookies: string,
      site: PublicSite,
    ) => Promise<EditorMay | undefined> | "pass" | undefined;
  };
  /**
   * The records public on a site's host as of the background count
   * (`PublicSubjects.shownFor`, T-088c4a): its sitemap lists them. Left out,
   * or null for a site not counted yet, the sitemap lists the site's pages
   * only.
   */
  readonly shownRecords?: (origin: string) => readonly string[] | null | undefined;
  /** The most addresses one sitemap holds before it is cut into parts, and a part's (S-440c); smaller for tests. */
  readonly sitemapLimits?: { readonly whole: number; readonly part: number };
  /**
   * Forms on the site's pages (T-088h2, D-173): the service's
   * `receivePublicSubmission`; without it forms are left out of pages.
   */
  readonly forms?: {
    readonly submit: RecordService["receivePublicSubmission"];
    readonly seal?: SubmissionSeal;
    /** Milliseconds now, for the seal and the counts (tests). */
    readonly clock?: () => number;
  };
  /**
   * "Do you know more about this item? · Report a problem" (T-196a): the
   * service's `itemMessageTarget` and `receiveItemMessage`, and the seal for
   * its form. Left out, item pages have no such link and no form is served.
   */
  readonly itemMessages?: {
    readonly seal: SubmissionSeal;
    readonly target: RecordService["itemMessageTarget"];
    readonly submit: RecordService["receiveItemMessage"];
    /** A message with a photo or document (T-196c2b); left out, the form takes no file. */
    readonly submitWithFile?: RecordService["receiveItemMessageWithFile"];
    /** A message with a web link (S-3360): its code, emailed, typed, and sent again. */
    readonly deliverCode?: (message: VisitorMessageCodeMailInput) => Promise<void>;
    readonly confirm?: RecordService["confirmItemMessage"];
    readonly anotherCode?: RecordService["anotherItemMessageCode"];
    /** Milliseconds now, for the seal and the counts (tests). */
    readonly clock?: () => number;
  };
  /**
   * An invited community's own description of an item (T-174, D-661): the
   * service's two public operations. Left out, no such form is served.
   */
  readonly communityRecords?: {
    readonly form: RecordService["communityInvitationForLink"];
    readonly submit: RecordService["receiveCommunityRecord"];
  };
  /**
   * Volunteer transcription on the public item page (T-140c, D-606): the
   * service's public transcription operations and the seal for its form.
   * Left out, item pages offer no transcription and no form is served.
   */
  readonly transcriptions?: {
    readonly seal: SubmissionSeal;
    readonly target: RecordService["transcriptionTarget"];
    readonly openHere: RecordService["transcriptionOpenHere"];
    readonly submit: RecordService["receiveTranscription"];
    readonly credits: RecordService["transcriptionCredits"];
    /** Milliseconds now, for the seal and the counts (tests). */
    readonly clock?: () => number;
  };
  /**
   * Emails a visitor their code for signing in (T-172c, D-658): the
   * mailer's `deliverVisitorCode` when mail is set up. Left out, no one can
   * ask for one. The pages need `accessDb` too, and the site's setting on.
   */
  readonly deliverVisitorCode?: (message: VisitorCodeMailInput) => Promise<void>;
  /**
   * Visitors' sign-in with Google or Microsoft (S-655): the keyring their
   * details are sealed with, and a site's own address as visitors reach it,
   * from its origin here (a path site's is under the admin's host). Left out, no
   * site offers either.
   */
  readonly visitorProviders?: {
    readonly keyring: SecretKeyring;
    readonly addressOf: (origin: string) => string | undefined;
    /** Reaches the providers (tests give a made-up one). */
    readonly fetch?: typeof fetch;
  };
  /**
   * The online deed of gift form (T-067c1): the service's form operations,
   * run as `system:deed-form`. Left out, no form is served.
   */
  readonly deedForms?: Pick<
    RecordService,
    | "deedFormForSite"
    | "deedFormsForSite"
    | "submitDeedForm"
    | "mayAddDeedFormFile"
    | "addDeedFormFile"
    | "heldDeedFormFiles"
    | "removeDeedFormFile"
    | "deedFormForLink"
    | "deedCopyForDonor"
  >;
  /**
   * Queues the donor's emailed copy (T-067f4b, D-157): the mailer's
   * `deliverDeedCopy` when mail is set up (D-085). Left out, no copy is sent.
   */
  readonly deliverDeedCopy?: (message: DeedCopyMailInput) => Promise<void>;
  /**
   * Visitor analytics (T-203, D-970): the install's key for them. Left out
   * (or with no `accessDb`), no site counts anything.
   */
  readonly insightsKey?: Uint8Array;
  /** The form seal's key (tests); a fresh random key per process otherwise. */
  readonly formSeal?: FormSeal;
  /**
   * Show the form's own wording in languages whose translation isn't
   * approved yet (T-089): for reading a draft on a test install, never on a
   * live one (`OCULUS_DEED_FORM_DRAFT_WORDING=on`).
   */
  readonly deedFormDraftWording?: boolean;
}

/** The visitors' own pages (visitor-pages.ts, T-172c): 8 KiB form posts, answered with a redirect. */
const VISITOR_ROUTES: readonly (readonly ["GET" | "POST", string, VisitorPage])[] = [
  ["GET", "/site/account", "account"],
  ["POST", "/site/account/code", "askCode"],
  ["GET", "/site/account/code", "codeForm"],
  ["POST", "/site/account/sign-in", "signIn"],
  ["POST", "/site/account/sign-out", "signOut"],
  ["GET", "/site/account/delete", "deleteForm"],
  ["POST", "/site/account/delete", "delete"],
  ["GET", "/site/account/items", "items"],
  ["GET", "/site/account/groups/:groupId", "group"],
  ["POST", "/site/account/groups/:groupId/add", "addMember"],
  ["POST", "/site/account/groups/:groupId/remove", "removeMember"],
  // With a Google or Microsoft account (S-655, D-801); each comes back to an address of its own.
  ["POST", "/site/account/provider/:provider", "providerStart"],
  ["GET", "/site/account/provider/:provider/callback", "providerCallback"],
  ["POST", "/site/account/provider/:provider/remove", "providerRemove"],
  // Their favourites and saved lists (visitor-list-pages.ts, T-172e, D-667).
  ["GET", "/site/account/lists", "lists"],
  ["POST", "/site/account/lists", "makeList"],
  ["GET", "/site/account/lists/:listId", "list"],
  ["POST", "/site/account/lists/:listId/remove", "removeFromList"],
  ["POST", "/site/account/lists/:listId/rename", "renameList"],
  ["GET", "/site/account/lists/:listId/delete", "deleteListForm"],
  ["POST", "/site/account/lists/:listId/delete", "deleteList"],
  ["GET", "/site/account/save/:recordId", "saveForm"],
  ["POST", "/site/account/save/:recordId", "save"],
];

/** The header carrying the form page's seal on a file upload or removal (T-067c2c2). */
export const FORM_SEAL_HEADER = "x-oculus-form-seal";
/** The header naming the file block a file is sent to. */
export const FILE_BLOCK_HEADER = "x-oculus-file-block";
/** The most a message post may be: a 10 MiB file and the form's text (T-196c2b, D-610). */
export const MESSAGE_POST_MAX_BYTES = 10 * 1024 * 1024 + 64 * 1024;

/** Files sent (or taken off) per client address per hour (D-158), counted here. */
export const DEED_FORM_FILE_SENDS_PER_HOUR = 60;

/** The key a form's held files are kept under: the SHA-256 of its page's seal (D-158). */
export function formKeyOf(sealToken: string): string {
  return createHash("sha256").update(sealToken).digest("hex");
}

/** A refusal the form's script shows as it is: a code and plain words. */
function fileProblem(
  reply: { status(code: number): unknown },
  status: number,
  code: string,
  message: string,
): { readonly error: string; readonly message: string } {
  reply.status(status);
  return { error: code, message };
}

/** A donor's link's secret, from `?t=` on the link's routes (T-067d1); `undefined` elsewhere. */
function linkOf(request: OculusRequest): string | undefined {
  const path = request.path;
  if (path !== "/deed-of-gift/link" && !path.startsWith("/deed-of-gift/link/")) return undefined;
  const value = request.query.t;
  return typeof value === "string" ? value.slice(0, 64) : "";
}

/**
 * Tablet mode (T-067d2): a donor's link opened with `&tablet=1` on a tablet
 * staff hand over in person; after sending, the page asks for the tablet
 * back and shows nothing of what was sent.
 */
function tabletOf(request: OculusRequest): boolean {
  return linkOf(request) !== undefined && request.query.tablet === "1";
}

/** `{ link }` for a request on a link's routes, `{}` otherwise. */
function linkPart(request: OculusRequest): { readonly link?: string } {
  const link = linkOf(request);
  return link === undefined ? {} : { link };
}

/** HTTP statuses for the service's file codes; anything else is 422. */
const FILE_STATUS: Readonly<Record<string, number>> = {
  not_permitted: 403,
  unknown_deed_template: 404,
  unknown_file: 404,
  unknown_block: 400,
  invalid_form: 400,
  invalid_file_name: 400,
  invalid_media_type: 400,
  file_too_large: 413,
  too_large_to_scan: 413,
  too_many_files: 413,
  form_files_too_large: 413,
  file_type_not_accepted: 415,
  files_unavailable: 503,
  quota_exceeded: 507,
  disk_full: 507,
};

/** The service's first problem, as `fileProblem` (its words are written for people), in the form's language where there are words for its code (T-089). */
function serviceProblem(
  reply: { status(code: number): unknown },
  issues: readonly { readonly code: string; readonly message: string }[],
  words: DeedFormWords,
): { readonly error: string; readonly message: string } {
  const first = issues[0];
  const code = first?.code ?? "refused";
  return fileProblem(
    reply,
    FILE_STATUS[code] ?? 422,
    code,
    fileProblemWords(words, code, first?.message ?? words.notSent),
  );
}

/** A sent file's name (`x-oculus-file-name`, percent-encoded UTF-8); "untitled" when unusable. */
function fileNameOf(request: OculusRequest): string {
  const raw = request.headers["x-oculus-file-name"];
  if (typeof raw !== "string" || raw.length > 2048) return "untitled";
  try {
    return cleanFileName(decodeURIComponent(raw)) ?? "untitled";
  } catch {
    return "untitled";
  }
}

/** Deed forms taken per client address per hour, and per site per day (D-150), counted here. */
class DeedFormCounter {
  readonly #counts = new Map<string, number[]>();
  readonly #clock: () => number;
  constructor(clock: () => number) {
    this.#clock = clock;
  }
  /** Whether one more is allowed under `limit` in `windowMs`; counts it when it is. */
  take(key: string, limit: number, windowMs: number): boolean {
    const now = this.#clock();
    const recent = (this.#counts.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      this.#counts.set(key, recent);
      return false;
    }
    recent.push(now);
    this.#counts.set(key, recent);
    // Bounded: the oldest key goes when there are too many.
    if (this.#counts.size > 50_000) {
      const oldest = this.#counts.keys().next().value;
      if (oldest !== undefined) this.#counts.delete(oldest);
    }
    return true;
  }
}

/**
 * The public pages' routes (the stylesheet and the logo) and the
 * page-not-found page for `buildServer({ notFoundPage })`.
 */
/** What the page builder asks of the organization's other sites (T-207j): only what is public there. */
export interface BuilderElsewhere {
  readonly find: (siteId: string, words: string) => Promise<readonly OfferedItem[]>;
  readonly one: (
    siteId: string,
    recordId: string,
  ) => Promise<(OfferedItem & { readonly picture: boolean }) | undefined>;
  /** Its picture as a card; undefined when it has none to show. */
  readonly picture: (siteId: string, recordId: string) => Promise<FileReply | undefined>;
}

/** What the page builder asks to see drawn: elements not saved yet, and the look being drafted. */
export interface PreviewInput {
  readonly part: "page" | "header" | "footer";
  readonly elements: readonly unknown[];
  readonly globals: readonly unknown[];
  readonly look?: Pick<Look, "colors" | "fonts">;
  /** The page is one of an exhibit's: items from other sites are drawn (T-207j). */
  readonly inExhibit?: boolean;
  /** The site's menus as drafted, when they are (T-206c): checked here again. */
  readonly menus?: unknown;
  /** The exhibit whose own header this is (T-207d), as its draft has it, and where its main page is. */
  readonly exhibit?: {
    readonly exhibit: Exhibit;
    readonly address: string;
    /** Its own pages' addresses as drafted, by ID. */
    readonly pages: Readonly<Record<string, string>>;
  };
  /** The exhibit whose main page this is (T-207e), and its pages in order as drafted, that one first. */
  readonly mainPageOf?: {
    readonly id: string;
    readonly title: string;
    readonly pages: PageInExhibit["parts"];
    /** Its header and menu as drafted, for the list of its pages (S-2300). */
    readonly parts?: Pick<Exhibit, "header" | "menu">;
  };
  /** The colours and fonts of the exhibit this page is in, as drafted (T-207h). */
  readonly exhibitLook?: ExhibitLook;
  /**
   * The header and footer a page is shown between while it is built (S-2970):
   * asked with no elements, for the header as it is in the draft.
   */
  readonly around?: true;
}
export type BuilderPreview = (
  siteId: string,
  input: PreviewInput,
) => Promise<Preview | "refused" | undefined>;

export interface Preview {
  readonly html: string;
  /** The site's stylesheet, and the colours and fonts it is made with. */
  readonly css: string;
  readonly look: Pick<Look, "colors" | "fonts">;
  /** The body text size in CSS pixels, for the size check. */
  readonly baseSize: number;
  /** Where the site's own files (its fonts) are: its public address. */
  readonly origin: string;
  /** With `around`: the styles of a header and footer made in the page builder. */
  readonly aroundCss?: string;
}

/** The most records an exhibit's editor is offered at once. */
const SHOWN_RECORDS = 20;
/** The most records a preview checks: as many as a page may show pictures of. */
const MAX_PREVIEW_RECORDS = MAX_PAGE_PICTURES;
/** A page's ID and address in a preview: never a stored page's. */
const PREVIEW_ID = "00000000-0000-4000-8000-000000000000";

/** `value` without some of what it holds. */
function leaving<T extends object, K extends keyof T>(value: T, ...keys: readonly K[]): Omit<T, K> {
  const out = { ...value };
  for (const key of keys) Reflect.deleteProperty(out, key);
  return out;
}

/** The records a value names, wherever it does. */
function recordsNamed(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) recordsNamed(v, out);
  else if (typeof value === "object" && value !== null) {
    for (const [key, v] of Object.entries(value)) {
      if (key === "recordId" && typeof v === "string" && isRecordId(v)) out.add(v);
      else recordsNamed(v, out);
    }
  }
  return out;
}

export function publicPages(options: PublicPageOptions): {
  readonly routes: OculusRoute[];
  /** The pages `publicApiRoutes` answers with when a page is asked for (T-080b). */
  readonly hooks: PublicPageHooks;
  /** Oculus's own widgets as a site's public page would draw them, for the page builder (T-199e). */
  readonly preview: BuilderPreview;
  /** The records visitors find by these words, and one's picture, for an exhibit's editor (T-207f). */
  readonly shownRecords: (
    siteId: string,
    words: string,
  ) => Promise<readonly { readonly recordId: string; readonly title: string }[] | undefined>;
  /** What one says of itself where it is put on a page (S-2750); undefined when visitors can't see it. */
  readonly shownSource: (siteId: string, recordId: string) => Promise<RecordSource | undefined>;
  readonly shownPicture: (
    siteId: string,
    recordId: string,
    request: OculusRequest,
  ) => Promise<ReturnType<typeof fileReply> | undefined>;
  /** One of the site's own pictures, or its logo, as visitors have it, for an exhibit's editor (S-1311). */
  readonly shownImage: (
    siteId: string,
    image: string,
    request: OculusRequest,
  ) => Promise<ReturnType<typeof fileReply> | undefined>;
  /** Items of the organization's other sites, for the page builder (T-207j). */
  readonly elsewhere: BuilderElsewhere;
  /** The Subjects page (T-205e) of the host's site, from the counts it serves; null: none to show yet. */
  readonly subjectsPage: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly query: OculusRequest["query"];
    },
    subjects: readonly { readonly label: string; readonly records: number }[] | null,
  ) => Promise<PageReply | undefined>;
  readonly notFoundPage: (request: {
    readonly protocol: string;
    readonly host: string;
    readonly accept: string | undefined;
    readonly ip: string;
    readonly url?: string;
    /** The Cookie header (T-088g2: the popups a visitor has closed). */
    readonly cookie?: string;
    /** For counting the page (S-626): a request without it isn't counted. */
    readonly visit?: UsageRequest;
  }) => Promise<PageReply | undefined>;
  /**
   * Resolves once every donor's copy asked for so far is made and handed to
   * the mailer (S-1420): in one-request mode the process, and its database
   * connections, end right after the reply, so the server waits for it as it
   * closes. Never rejects.
   */
  readonly settled: () => Promise<void>;
  /** The gate for `buildServer({ publicGate })` (T-080f3); `undefined` without `accessDb`. */
  readonly gate:
    ((request: PublicGateRequest) => Promise<PublicGateAnswer | undefined>) | undefined;
  /**
   * A page's body as sent on a public host (`buildServer({ pageBody })`):
   * with the edit bar for an editor of the host's site (D-166), else without.
   */
  readonly pageBody: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly cookie: unknown;
      readonly url?: string;
    },
    page: PageReply,
  ) => string | Promise<string>;
  /**
   * Whether a page may be saved for the next visitors, and what the front
   * is told (`buildServer({ pageCopy })`, S-1004, D-983): a `PageCopyNote`.
   */
  readonly pageCopy: (
    request: {
      readonly protocol: string;
      readonly host: string;
      readonly url: string;
      readonly cookie: unknown;
      readonly routed: boolean;
    },
    page: PageReply,
  ) => Promise<string | undefined>;
} {
  const { whole: sitemapWhole, part: sitemapPart } = options.sitemapLimits ?? {
    whole: MAX_SITEMAP_URLS,
    part: SITEMAP_PART_URLS,
  };
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter =
    options.limiter ??
    new SessionRateLimiter({ ...DEFAULT_RATE_LIMITS, ...options.rateLimits }, options.clock);
  const log = options.log ?? (() => undefined);
  const clock = options.clock ?? Date.now;
  const deedSeal = options.formSeal ?? new FormSeal();
  const deedCounter = new DeedFormCounter(clock);
  /** Donors' copies being made after their replies (S-1420). */
  const deedCopies = new Set<Promise<void>>();
  // One-request mode (T-111b, D-236): the deed form's limits counted in the
  // database, so they hold across requests (a fixed window there).
  const deedTake = (key: string, limit: number, windowMs: number): Promise<boolean> =>
    options.sharedCounts === undefined
      ? Promise.resolve(deedCounter.take(key, limit, windowMs))
      : options.sharedCounts.take("deedForm", key, limit, windowMs);
  const timeLimit = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
  const sharedSlots = options.slots ?? new ReadSlots(PUBLIC_POOL_SIZE);
  /**
   * The read slots, noting for the request being answered that it was refused
   * one (S-1593): what was to be read is left out of its page, so the page
   * isn't saved for the next visitors (`pageCopy`).
   */
  const slots = {
    take: (): boolean => {
      if (sharedSlots.take()) return true;
      const asked = visitorRequest();
      if (asked !== undefined) asked.busy = true;
      return false;
    },
    wait: (): Promise<boolean> => sharedSlots.wait(),
    give: (): void => {
      sharedSlots.give();
    },
  };
  const logoLimits = options.files?.logoStreams;
  const perClient = logoLimits?.perClient ?? MAX_LOGO_STREAMS;
  const logoStreams = new StreamCounter({
    minBytes: logoLimits?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: logoLimits?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });
  // A site's own images (S-412): counted per client and kept to the
  // minimum rate, as the logo's streams are.
  const imageStreams = new StreamCounter({
    minBytes: logoLimits?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: logoLimits?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
  });
  const perClientImages = options.files?.imageStreams?.perClient ?? MAX_SITE_IMAGE_STREAMS;
  /**
   * Holds one of the client's image streams (S-412) until the reply is
   * over: `release` (given to the reply as `ended`, or called when nothing
   * is sent), or 429 past the client's count.
   */
  const holdImageStream = (request: OculusRequest): (() => void) => {
    const client = `client:${clientKey(request.ip)}`;
    if (imageStreams.count(client) >= perClientImages) {
      throw new Refusal(429, "too_many_downloads");
    }
    return imageStreams.hold([client]);
  };
  const fonts = options.fonts ?? loadPublicFonts();
  const icons = loadPublicIcons();
  const forms = options.forms;
  const formClock = forms?.clock ?? Date.now;
  const seal = forms?.seal ?? new SubmissionSeal();
  const formCounts = new FormCounter(formClock);
  // The item message form's own counts (T-196a), kept apart from the site forms'.
  const messageClock = options.itemMessages?.clock ?? Date.now;
  const messageCounts = new FormCounter(messageClock);
  // The transcription form's own counts (T-140c), kept apart from the others.
  const transcribeClock = options.transcriptions?.clock ?? Date.now;
  const transcribeCounts = new FormCounter(transcribeClock);
  // The visitors' sign-in's own counts (T-172c), kept apart from the forms'.
  const visitorCounts = new FormCounter(options.clock ?? Date.now);
  /** The clock the notice is shown by (T-088b); the rate limiter's too. */
  const now = (): number => (options.clock ?? Date.now)();

  /** A site's look for the request being answered, in its visitor's language (T-139a4b). */
  const siteLook = (stored: PublicSiteLook, logoShown: boolean, at = Date.now()): Look =>
    lookOf(triedOn(stored), logoShown, at, options.draftLanguages === true);

  /** Whether the logo may be sent and shown: as staff may open a file (D-113). */
  const logoServed = (stored: PublicSiteLook): boolean => imageServed(stored.logo);

  /** Whether a site's image (its logo or media) may be sent and shown: as staff may open a file. */
  const imageServed = (image: PublicSiteMedia | null | undefined): boolean => {
    if (image === null || image === undefined || options.files === undefined) return false;
    const scanLimit = options.files.scanLimitBytes;
    const state = shownScanState(
      scanLimit !== undefined,
      image.scan,
      scanLimit === undefined ? undefined : { bytes: image.size, scanLimit },
    );
    return (
      state === "clean" ||
      state === "not_scanned" ||
      state === "not_yet_scanned" ||
      state === "too_large_to_scan"
    );
  };

  // Each site's look as last read, kept for `lookCacheMs` (S-113): one entry
  // a site this server serves, so never more than `options.sites`. Timed by
  // the process's own steady clock, never the wall clock or a test's.
  const lookCacheMs = Math.max(0, Math.min(MAX_LOOK_CACHE_MS, options.lookCacheMs ?? 0));
  const looks = new Map<
    string,
    { readonly from: number; readonly at: number; readonly look: PublicSiteLook }
  >();
  /**
   * When the look for this page must have been read (S-1004): a page that
   * may be saved is never drawn from one read before it was asked for, which
   * a change may have made old, or its copy would show it for an hour.
   */
  const lookSince = (): number => {
    const asked = options.cardCopies === true ? visitorRequest() : undefined;
    if (asked?.at === undefined) return -Infinity;
    return (pageCopyKind(asked.url, true) ?? pageCopyKind(asked.url, false)) === undefined
      ? -Infinity
      : asked.at;
  };

  // Visitor analytics (T-203): its module, loaded once a site counts
  // something, and what each site counts as its look was last read. A page's
  // look is always read before the page is sent (`pageBody`).
  let insights: typeof import("./public-insights.js") | undefined;
  const loadInsights = async () => (insights ??= await import("./public-insights.js"));
  const counting = new Map<string, PublicSiteLook["insights"]>();
  const mapAsked = (url: string | undefined): boolean =>
    url !== undefined && /[?&]oculus-map=1(?:&|$)/.test(url);

  /** The site's look; `undefined` when it can't be read now (no slot free, a fault). */
  const read = async (site: PublicSite): Promise<PublicSiteLook | undefined> => {
    const look = await readLook(site);
    if (options.insightsKey !== undefined && look !== undefined) {
      counting.set(site.siteId, look.insights);
      if (look.insights !== undefined || mapAsked(visitorRequest()?.url)) await loadInsights();
    }
    // The catalogs of the languages the site offers its visitors (T-139a4b),
    // so the page and the switcher's names show in them; loaded once each.
    if (look !== undefined) {
      for (const language of visitorLanguageOf(look.languages, options.draftLanguages === true)
        .offered) {
        await loadPublicWords(language);
      }
      await readyLook(look);
      await readHeaderPictures(site, look);
      await readIconVersion(site, look);
    }
    return look;
  };

  /**
   * What a record shows this visitor (S-468): each value in their language
   * where it holds one, else in the site's, else as it is.
   */
  const inTheirLanguage = async <T extends Parameters<typeof publicOutputIn>[0]>(
    site: PublicSite,
    output: T,
  ): Promise<T> => {
    if (output.translations === undefined) return output;
    const languages = (await read(site))?.languages;
    const { language } = visitorLanguageOf(languages, options.draftLanguages === true);
    return publicOutputIn(output, [language, languages?.default ?? "en"]);
  };

  /** A public record as this visitor reads it. */
  const readShown = async (
    site: PublicSite,
    id: RecordId,
    /** What its public output must have, asked before it is put in the visitor's language (S-1060). */
    having?: (dublinCore: Readonly<Record<string, readonly string[]>>) => boolean,
  ): ReturnType<typeof readPublicRecord> => {
    const read = await readPublicRecord(options.db, site.organizationId, site.siteId, id, {
      baseUrl: `${site.origin}/records/`,
      ...timeLimit,
    });
    if (!read.ok) return read;
    if (having?.(read.value.dublinCore) === false) {
      return { ok: false, issues: [] };
    }
    return { ok: true, value: await inTheirLanguage(site, read.value) };
  };

  /** A list's public records as this visitor reads them, read together (S-1421); any other is left out. */
  const readShownList = async (
    site: PublicSite,
    ids: readonly string[],
    having?: Parameters<typeof readShown>[2],
  ): Promise<Map<string, PublicOutput>> => {
    const read = await readPublicRecords(
      options.db,
      site.organizationId,
      site.siteId,
      ids.filter((id) => isRecordId(id)),
      { baseUrl: `${site.origin}/records/`, ...timeLimit },
    );
    const shown = new Map<string, PublicOutput>();
    for (const [id, output] of read) {
      if (having?.(output.dublinCore) === false) continue;
      shown.set(id, await inTheirLanguage(site, output));
    }
    return shown;
  };

  const readLook = async (site: PublicSite): Promise<PublicSiteLook | undefined> => {
    // The words the pages show (T-139a3), loaded when the first page is made.
    await loadPublicWords();
    if (lookCacheMs > 0) {
      const kept = looks.get(site.siteId);
      if (
        kept !== undefined &&
        performance.now() - kept.at < lookCacheMs &&
        kept.from >= lookSince()
      ) {
        return kept.look;
      }
    }
    // A read slot or none at all: requests never queue behind slow reads (S-037).
    if (!slots.take()) return undefined;
    const from = performance.now();
    try {
      // Kept for the visitors that follow, so never read as the one asking (T-172c).
      const look = await asAnyone(() =>
        readPublicSiteLook(options.db, site.organizationId, site.siteId, timeLimit),
      );
      // Timed from when the answer came, so a slow read isn't served longer for it.
      if (lookCacheMs > 0 && look !== undefined) {
        looks.set(site.siteId, { from, at: performance.now(), look });
      }
      return look;
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicSiteLook",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /** A part's title from its public output; `undefined` when its output doesn't read (D-114's holds, a missing mapping …). */
  const partTitle = async (site: PublicSite, id: string): Promise<string | undefined> =>
    (await partText(site, id))?.title;

  /**
   * A part's catalogue text from its public output (S-427): the title, the
   * date as the cards read it, the medium (first Format, else first Type)
   * and the identifier (never the page's own address). The same one read as
   * its title; `undefined` when its output doesn't read.
   */
  const partText = async (
    site: PublicSite,
    id: string,
    language?: string,
  ): Promise<PartText | undefined> => {
    if (!isRecordId(id)) return undefined;
    const out = await readShown(site, id);
    return out.ok ? partTextFrom(site, id, out.value, language) : undefined;
  };

  /** `partText` for a page of a unit's parts, read together (S-1421); one that isn't public is left out. */
  const partTexts = async (
    site: PublicSite,
    parts: readonly { readonly id: string }[],
    language?: string,
  ): Promise<ReadonlyMap<string, PartText>> => {
    const shown = await readShownList(
      site,
      parts.map((p) => p.id),
    );
    return new Map(
      [...shown].map(([id, output]) => [id, partTextFrom(site, id, output, language)] as const),
    );
  };

  interface PartText {
    readonly title: string;
    readonly date?: string;
    readonly medium?: string;
    readonly identifier?: string;
  }
  const partTextFrom = (
    site: PublicSite,
    id: string,
    output: PublicOutput,
    /** The page's, for a type's name (S-1597). */
    language?: string,
  ): PartText => {
    const dc = output.dublinCore as Readonly<Record<string, readonly string[]>>;
    const date = dc.date?.[0] ?? dc.created?.[0];
    const format = dc.format?.[0]?.trim();
    const type = typesShown(dc.type ?? [])[0];
    const medium =
      format !== undefined && format !== ""
        ? format
        : type === undefined
          ? undefined
          : facetLabel("type", type, language);
    const identifier = dc.identifier?.find((v) => v !== `${site.origin}/records/${id}`);
    return {
      title: dc.title?.[0] ?? "Untitled",
      ...(date === undefined ? {} : { date }),
      ...(medium === undefined ? {} : { medium }),
      ...(identifier === undefined ? {} : { identifier }),
    };
  };

  /**
   * The first public picture of each of a page of parts (S-427), as the cards
   * choose it (`cardOf`): the part's own image, else its first published
   * scan's. One staff query names the scans, ONE public read answers the
   * files of the parts and scans together (the public files rules, as for a
   * card), and a scan is shown only after its own public output reads (a held
   * scan is never hinted at), for at most `MAX_PART_PICTURE_CHECKS` of a
   * page. A part with none, or a failed read, has none.
   */
  const partPictures = async (
    site: PublicSite,
    ids: readonly string[],
    /** The most scans read as public output before their pictures show. */
    most = MAX_PART_PICTURE_CHECKS,
  ): Promise<ReadonlyMap<string, { readonly fileId: string; readonly pictureOf?: string }>> => {
    const files = options.files;
    const listDb = options.listDb;
    const found = new Map<string, { fileId: string; pictureOf?: string }>();
    const parts = ids.filter((id): id is RecordId => isRecordId(id)).slice(0, MAX_FILES_BATCH);
    if (files === undefined || parts.length === 0) return found;
    try {
      const scans =
        listDb === undefined
          ? new Map<RecordId, RecordId>()
          : await listFirstScanCandidates(listDb, site.organizationId, site.siteId, parts);
      const everyone = [...new Set([...parts, ...scans.values()])].slice(0, MAX_FILES_BATCH);
      const listed = await readPublicRecordsFiles(
        options.db,
        site.organizationId,
        site.siteId,
        everyone,
        timeLimit,
      );
      const firstImage = (id: RecordId): string | undefined =>
        listed
          .get(id)
          ?.find(
            (f) =>
              MANIFEST_IMAGE_TYPES.has(f.mediaType) && publicFileServed(f, files.scanLimitBytes),
          )?.id;
      const byScan: { readonly id: RecordId; readonly scan: RecordId; readonly fileId: string }[] =
        [];
      for (const id of parts) {
        const own = firstImage(id);
        if (own !== undefined) {
          found.set(id, { fileId: own });
          continue;
        }
        const scan = scans.get(id);
        const fileId = scan === undefined ? undefined : firstImage(scan);
        if (scan !== undefined && fileId !== undefined && byScan.length < most) {
          byScan.push({ id, scan, fileId });
        }
      }
      // The scans' own public output, read together (S-1421).
      const readable = await readShownList(
        site,
        byScan.map((s) => s.scan),
      );
      for (const { id, scan, fileId } of byScan) {
        if (readable.has(scan)) found.set(id, { fileId, pictureOf: scan });
      }
    } catch {
      // No pictures: the entries still show, on a page that isn't saved.
      picturesMissedAt = now();
    }
    return found;
  };

  /** Each part with its picture, from one read for the page (S-427). */
  const withPictures = async (
    site: PublicSite,
    parts: readonly ContentsPart[],
  ): Promise<ContentsPart[]> => {
    const ids: string[] = [];
    const walk = (list: readonly ContentsPart[]): void => {
      for (const p of list) {
        ids.push(p.id);
        if (p.parts !== undefined) walk(p.parts);
      }
    };
    walk(parts);
    const pictures = await partPictures(site, ids);
    if (pictures.size === 0) return [...parts];
    const attach = (list: readonly ContentsPart[]): ContentsPart[] =>
      list.map((p) => {
        const picture = pictures.get(p.id);
        return {
          ...p,
          ...picture,
          ...(p.parts === undefined ? {} : { parts: attach(p.parts) }),
        };
      });
    return attach(parts);
  };

  /**
   * An archival unit's contents (T-080c): a tree (fonds and collections,
   * when the theme's finding-aid layout is a tree) of at most
   * `TREE_PARTS` parts `TREE_DEPTH` levels deep, or one page of
   * `CONTENTS_PAGE` parts. Only parts whose own public output reads are
   * shown. `undefined` for a record that isn't a published archival unit
   * here, or when the reads can't be made now.
   */
  /**
   * A newspaper title's years of issues for its own page (T-118, D-444):
   * the list of years linking to `/newspapers/:id?year=`, or `undefined`
   * when the record isn't a newspaper title the site shows with a dated
   * issue, or the read can't be made now. Candidates from the search index
   * as the last pass left it (`@oculus/db/newspapers`), loaded on first use.
   */
  const newspaperYears = async (
    site: PublicSite,
    recordId: string,
    look: Look,
  ): Promise<SafeHtml | undefined> => {
    const listDb = options.listDb;
    if (listDb === undefined || !isRecordId(recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const { newspaperIssueYears } = await import("@oculus/db/newspapers");
      const found = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return newspaperIssueYears(tx, site.organizationId, site.siteId, recordId);
      });
      if (found === undefined || found.years.length === 0) return undefined;
      const { issueYearsHtml, newspaperHref } = await import("./public-newspapers.js");
      return html`<section class="panel newspaper-years" aria-labelledby="item-newspaper">
        <h2 id="item-newspaper">${pt(look.language, "public.newspaper.browse")}</h2>
        ${issueYearsHtml(look.language, recordId, found.years)}
        <p>
          <a href="${newspaperHref(recordId)}"
            >${pt(look.language, "public.newspaper.all_issues")}</a
          >
        </p>
      </section>`;
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNewspaper",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  const unitContents = async (
    site: PublicSite,
    recordId: string,
    look: Look,
    page: number,
    // A page's item grid or finding-aid tree (T-085b) asks for its shape.
    shape: "auto" | "list" | "tree" = "auto",
    pageSize = CONTENTS_PAGE,
    // The unit's own page (S-2102): cards, or its list a page at a time, with a switch between them.
    view?: "cards" | "list",
  ): Promise<UnitContents | undefined> => {
    if (!isRecordId(recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const first = await readPublicRecordContents(
        options.db,
        site.organizationId,
        site.siteId,
        recordId,
        { offset: 0, limit: 1, ...timeLimit },
      );
      if (first === undefined) return undefined;
      if (view === "cards") {
        const contents = await readPublicRecordContents(
          options.db,
          site.organizationId,
          site.siteId,
          recordId,
          { offset: (page - 1) * CONTENTS_CARDS, limit: CONTENTS_CARDS, ...timeLimit },
        );
        if (contents === undefined) return undefined;
        const entries = await entriesOf(
          site,
          contents.children.map((child) => child.id),
        );
        const pictures = await partPictures(
          site,
          entries.map((e) => e.id),
          CONTENTS_CARDS,
        );
        return {
          ...(first.level === null ? {} : { level: first.level }),
          kind: "cards",
          parts: [],
          cards: await withPlaceholders(
            site,
            entries.map((e) => ({ ...e, ...pictures.get(e.id) })),
          ),
          switches: true,
          page,
          previous: page > 1,
          next: contents.more,
          cut: false,
        };
      }
      const switches = view === undefined ? {} : { switches: true };
      const tree =
        shape === "tree" ||
        (shape === "auto" &&
          look.layouts.findingAid === "tree" &&
          (first.level === "fonds" || first.level === "collection"));
      if (!tree) {
        const contents = await readPublicRecordContents(
          options.db,
          site.organizationId,
          site.siteId,
          recordId,
          { offset: (page - 1) * pageSize, limit: pageSize, ...timeLimit },
        );
        if (contents === undefined) return undefined;
        const texts = await partTexts(site, contents.children, look.language);
        const parts: ContentsPart[] = contents.children.flatMap((child) => {
          const text = texts.get(child.id);
          return text === undefined ? [] : [{ id: child.id, ...text }];
        });
        return {
          ...(first.level === null ? {} : { level: first.level }),
          kind: "list",
          ...switches,
          parts: await withPictures(site, parts),
          page,
          previous: page > 1,
          next: contents.more,
          cut: false,
        };
      }
      let budget = TREE_PARTS;
      // Reads of parts, shown or skipped (S-412): a part that isn't public
      // costs its read too, so a unit of mostly hidden parts can't make the
      // tree read on without end.
      let reads = TREE_PART_READS;
      let cut = false;
      let next = false;
      // Of both, what the page's own top-level parts still to come need (S-1590):
      // one series with many parts never takes the place of the series after it.
      let held = 0;
      const level = async (
        id: RecordId,
        depth: number,
      ): Promise<{ parts: ContentsPart[]; more: boolean }> => {
        const contents = await readPublicRecordContents(
          options.db,
          site.organizationId,
          site.siteId,
          id,
          // The top level a page at a time on the unit's own page (S-2102),
          // whole (to the budget) on a page of the site's; below it, a
          // preview of each part's parts, the rest on that part's own page (S-432).
          {
            offset: depth === 1 && view !== undefined ? (page - 1) * pageSize : 0,
            limit: Math.max(
              1,
              Math.min(
                budget - held,
                depth > 1 ? TREE_PREVIEW : view === undefined ? 200 : pageSize,
              ),
            ),
            ...timeLimit,
          },
        );
        if (contents === undefined) return { parts: [], more: false };
        if (contents.more && depth === 1) {
          if (view === undefined) cut = true;
          else next = true;
        }
        const texts = await partTexts(
          site,
          contents.children.slice(0, Math.max(0, reads - held)),
          look.language,
        );
        const parts: ContentsPart[] = [];
        let more = contents.more;
        if (depth === 1) held = contents.children.length;
        for (const child of contents.children) {
          if (depth === 1) held -= 1;
          if (budget - held <= 0 || reads - held <= 0) {
            cut = true;
            more = true;
            break;
          }
          reads -= 1;
          const text = texts.get(child.id);
          if (text === undefined) continue;
          budget -= 1;
          const room = budget - held > 0 && reads - held > 0;
          if (child.hasChildren && depth < TREE_DEPTH && !room) cut = true;
          const below =
            child.hasChildren && depth < TREE_DEPTH && room
              ? await level(child.id, depth + 1)
              : { parts: [], more: child.hasChildren };
          parts.push({
            id: child.id,
            ...text,
            ...(below.parts.length > 0 ? { parts: below.parts } : {}),
            ...(below.more ? { more: true } : {}),
          });
        }
        return { parts, more };
      };
      // A finding aid's rows carry no pictures (S-432): no picture reads.
      const { parts } = await level(recordId, 1);
      return {
        ...(first.level === null ? {} : { level: first.level }),
        kind: "tree",
        ...switches,
        parts,
        page: view === undefined ? 1 : page,
        previous: view !== undefined && page > 1,
        next,
        cut,
      };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicContents",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * A listed record as its own page reads it (D-080): `undefined` when it
   * isn't public on the site now, so a record that stopped being public
   * since the last pass is left out.
   */
  // The search page's counts, facets and the site's words (S-203, D-268):
  // kept a short while per site and address, so a page and its next
  // clicks ask the index once (S-188).
  const searchCache = new SearchCache(clock);
  // Embed pages' reads (T-167, D-493): the websites a site lets frame
  // them, and the IDs a search or browse page lists, kept a minute per site
  // and address. Every listed record is still read again on each request.
  const embedCache = new SearchCache(clock, 60_000, 500);

  /**
   * The records in the search index that stopped being public since the last
   * pass (S-1270), read at each request: search's and the home page's lists
   * and counts leave them out.
   */
  const goneNow = async (site: PublicSite, listDb: Database): Promise<NotPublicNow> => {
    const { notPublicNow } = await import("@oculus/db/browse-filters");
    return notPublicNow(listDb, site.organizationId, site.siteId, timeLimit);
  };

  /**
   * What the no-results page offers (S-203 part 6): a spelling suggestion
   * from the site's own public words, the public subjects nearest the words
   * typed, and the site's decades, places and collections, with counts; the
   * contact page when the site's menus link one. Each part that can't be
   * read is left out.
   */
  const noResultsHelpOf = async (
    site: PublicSite,
    look: Look,
    state: SearchState,
    listDb: Database,
    gone: NotPublicNow | undefined,
    cached: <T>(key: string, load: () => Promise<T>) => Promise<T>,
    siteFacetsOf: () => Promise<SearchFacets | undefined>,
  ): Promise<NoResultsHelp> => {
    const typedWords = state.q
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3)
      .slice(0, 3);
    let suggestion: string | undefined;
    // In one-request mode nothing is kept between requests (S-412).
    // Nor is any value told of while what is public now can't be read (S-1270).
    const scans = options.oneRequest !== true && gone !== undefined;
    const nowOnly = gone === undefined ? {} : { gone };
    if (scans && state.q.trim() !== "") {
      try {
        // A read that fails or runs out of time is kept as none, so a large
        // site doesn't scan its words again on every search that finds nothing.
        const words = await cached("site-words", () =>
          wordsOfSite(listDb, site.organizationId, site.siteId, { ...nowOnly, ...timeLimit }).catch(
            (): readonly FacetCount[] => [],
          ),
        );
        suggestion = spellingSuggestion(state.q, words);
      } catch {
        suggestion = undefined;
      }
    }
    const subjects = new Map<string, number>();
    for (const word of scans ? typedWords : []) {
      try {
        const found = await cached(`near-subjects ${word}`, () =>
          facetChoices(listDb, site.organizationId, site.siteId, "subjects", word, {
            limit: 6,
            ...nowOnly,
            ...timeLimit,
          }),
        );
        for (const c of found) subjects.set(c.value, c.count);
      } catch {
        // Left out.
      }
    }
    let decades: readonly FacetCount[] = [];
    try {
      if (scans) {
        decades = await cached("site-decades", () =>
          decadesOfSite(listDb, site.organizationId, site.siteId, { ...nowOnly, ...timeLimit }),
        );
      }
    } catch {
      decades = [];
    }
    const siteFacets = await siteFacetsOf();
    const contact = contactOf(look);
    return {
      ...(suggestion === undefined ? {} : { suggestion }),
      subjects: [...subjects]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      decades: decades.slice(0, 16),
      places: (siteFacets?.places ?? []).slice(0, 8),
      collections: (siteFacets?.collections ?? []).slice(0, 8),
      ...(contact === undefined ? {} : { contact }),
    };
  };

  /**
   * The exhibitions a published object was in (S-274), for a site that
   * chose to show them: read with the staff connection (the public reader
   * has no privilege on exhibitions) for this record only, after the public
   * reader showed the record; only installed and closed ones, and only
   * their titles and opening and closing days. A failure shows none.
   */
  // A published record's recordings (T-141e1, D-523): only files the public
  // reader already served on this page (`view.files`), of a type a browser
  // plays; their tracks read with the staff connection after that, as the
  // exhibitions are. A failure shows the players without tracks, never an error.
  const recordingsOf = async (
    site: PublicSite,
    view: Pick<PublicItemView, "recordId" | "files">,
    language: string,
  ): Promise<readonly RecordingShown[]> => {
    const played = view.files.filter((f) => PLAY_TYPES.has(f.mediaType));
    if (played.length === 0 || !isRecordId(view.recordId)) return [];
    const { MAX_PAGE_RECORDINGS, readFileTrack, readTracksOfFiles } =
      await import("@oculus/db/on-demand");
    // A scan's recording is kept, and played, under the scan's own record
    // (T-200d3), which is in the address the item route made for it.
    const shown = played.slice(0, MAX_PAGE_RECORDINGS).map((f) => {
      const owner = /\/records\/([^/]+)\/files\//.exec(f.url)?.[1];
      return {
        id: f.id,
        mediaType: f.mediaType,
        owner: isRecordId(owner) ? owner : (view.recordId as RecordId),
      };
    });
    const placed = (f: (typeof shown)[number]) => ({
      fileId: f.id,
      mediaType: f.mediaType,
      ...(f.owner === view.recordId ? {} : { recordId: f.owner }),
    });
    const plain = shown.map((f) => Object.freeze({ ...placed(f), tracks: [], transcript: [] }));
    const listDb = options.listDb;
    if (listDb === undefined) return plain;
    try {
      const { cueText, readWebVtt } = await import("@oculus/core/webvtt");
      return await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        const org = site.organizationId;
        const tracks = [];
        for (const owner of new Set(shown.map((f) => f.owner))) {
          const ids = shown.filter((f) => f.owner === owner).map((f) => f.id);
          tracks.push(...(await readTracksOfFiles(tx, org, owner, ids)));
        }
        const out: RecordingShown[] = [];
        for (const f of shown) {
          const own = tracks
            .filter((t) => t.fileId === f.id && isShownTrackKind(t.kind))
            .map((t) =>
              Object.freeze({
                id: t.id,
                kind: t.kind as RecordingTrackShown["kind"],
                language: t.language,
                label: t.label,
              }),
            );
          // The page's own language first (then the first in order): the
          // default captions and the transcript.
          const primary = language.toLowerCase().split("-")[0] ?? "";
          const captions =
            own.find(
              (t) => t.kind === "captions" && t.language.toLowerCase().split("-")[0] === primary,
            ) ?? own.find((t) => t.kind === "captions");
          if (captions !== undefined) {
            own.splice(own.indexOf(captions), 1);
            own.unshift(captions);
          }
          let transcript: readonly string[] = [];
          if (captions !== undefined) {
            const stored = await readFileTrack(tx, org, f.owner, f.id, captions.id);
            const read = stored === undefined ? undefined : readWebVtt(stored.vtt);
            if (read?.ok === true) {
              // At most MAX_TRANSCRIPT_CHARACTERS on the page (review): the
              // whole text stays in the captions track itself.
              let left = MAX_TRANSCRIPT_CHARACTERS;
              const lines: string[] = [];
              for (const cue of read.cues) {
                const line = cueText(cue.text);
                if (line === "") continue;
                if (line.length > left) break;
                lines.push(line);
                left -= line.length;
              }
              transcript = lines;
            }
          }
          out.push(Object.freeze({ ...placed(f), tracks: own, transcript }));
        }
        return out;
      });
    } catch (error) {
      log({
        event: "service_error",
        operation: "itemRecordings",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
      return plain;
    }
  };

  const exhibitionHistory = async (
    site: PublicSite,
    recordId: string,
  ): Promise<readonly ExhibitionShown[]> => {
    const listDb = options.listDb;
    if (listDb === undefined || !isRecordId(recordId)) return [];
    try {
      const { exhibitionsOfRecord } = await import("@oculus/db/on-demand");
      const stored = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return exhibitionsOfRecord(tx, site.organizationId, recordId);
      });
      const day = (v: unknown): string | undefined =>
        typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
      const out: ExhibitionShown[] = [];
      for (const row of stored) {
        const d = row.definition as Readonly<Record<string, unknown>> | null;
        if (d === null || typeof d !== "object") continue;
        if (d.status !== "installed" && d.status !== "closed") continue;
        if (typeof d.title !== "string" || d.title.trim() === "") continue;
        const opensOn = day(d.opensOn);
        const closesOn = day(d.closesOn);
        out.push({
          title: d.title,
          ...(opensOn === undefined ? {} : { opensOn }),
          ...(closesOn === undefined || d.status !== "closed" ? {} : { closesOn }),
        });
        if (out.length >= MAX_ITEM_EXHIBITIONS) break;
      }
      return out.sort((a, b) => (a.opensOn ?? "").localeCompare(b.opensOn ?? ""));
    } catch (error) {
      log({
        event: "service_error",
        operation: "itemExhibitions",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
      return [];
    }
  };

  const entryOf = async (
    site: PublicSite,
    id: string,
    having?: Parameters<typeof readShown>[2],
  ): Promise<BrowseEntry | undefined> => {
    if (!isRecordId(id)) return undefined;
    const result = await readShown(site, id, having);
    return result.ok ? entryFrom(site, id, result.value) : undefined;
  };

  /** `entryOf` for a page's list, in its order, read together (S-1421). */
  const entriesOf = async (
    site: PublicSite,
    ids: readonly string[],
    having?: Parameters<typeof readShown>[2],
  ): Promise<BrowseEntry[]> => {
    const shown = await readShownList(site, ids, having);
    return ids.flatMap((id) => {
      const output = shown.get(id);
      return output === undefined ? [] : [entryFrom(site, id, output)];
    });
  };

  /** The first `most` of `ids` that are public, reading no more of them than it must (S-1421). */
  const firstEntriesOf = async (
    site: PublicSite,
    ids: readonly string[],
    most: number,
  ): Promise<BrowseEntry[]> => {
    const entries: BrowseEntry[] = [];
    for (let at = 0; at < ids.length && entries.length < most;) {
      const some = ids.slice(at, at + most - entries.length);
      at += some.length;
      entries.push(...(await entriesOf(site, some)));
    }
    return entries;
  };

  const entryFrom = (site: PublicSite, id: string, output: PublicOutput): BrowseEntry => {
    const dc = output.dublinCore as Readonly<Record<string, readonly string[]>>;
    const type = typesShown(dc.type ?? [])[0];
    const date = dc.date?.[0] ?? dc.created?.[0];
    // The item's own number, never its page's address (S-183).
    const address = `${site.origin}/records/${id}`;
    const identifier = dc.identifier?.find((v) => v !== address);
    const place = dc.spatial?.[0] ?? dc.coverage?.[0];
    const collection = dc.isPartOf?.[0];
    return {
      id,
      title: dc.title?.[0] ?? "Untitled",
      ...(type === undefined ? {} : { type }),
      ...(date === undefined ? {} : { date }),
      ...(identifier === undefined ? {} : { identifier }),
      ...(place === undefined ? {} : { place }),
      ...(collection === undefined ? {} : { collection }),
    };
  };

  /** Runs a read of another site's item as someone who hasn't signed in: a visit here is no visit there. */
  const readAt = <T>(home: PublicSite, here: PublicSite, work: () => Promise<T>): Promise<T> =>
    home.siteId === here.siteId ? work() : asAnyone(work);

  /** The organization's other sites, for an exhibit's items from them (T-207j). */
  let elsewhereRules: ReturnType<typeof import("./public-elsewhere.js").otherSites> | undefined;
  const elsewhere = async () =>
    (elsewhereRules ??= (await loadElsewhere()).otherSites({
      db: options.db,
      sites: options.sites,
      accessDb: options.accessDb,
      listDb: options.listDb,
      ...timeLimit,
      titleOn: async (home, id) => (await asAnyone(() => entryOf(home, id)))?.title,
    }));

  let placeRules: PlacePages | undefined;
  const placeDeps: PlaceDeps = {
    db: options.db,
    listDb: options.listDb,
    ...timeLimit,
    read: (site, ids) => readShownList(site, ids),
    entry: (site, id, output) => entryFrom(site, id, output),
    cards: (site, entries) => cardsOf(site, entries),
    drawCards: (cards, language) => homeCards(cards, undefined, language),
    exhibitsOf: async (site, id) => (await elsewhere()).exhibitsOf(site, id),
  };
  const placesOf = async (): Promise<PlacePages> =>
    (placeRules ??= (await import("./public-places.js")).placePages(placeDeps));

  /** The site's full map (S-3120), and what is at one of its pins. */
  const fullMapPage = async (
    site: PublicSite,
    look: Look,
    url: string,
  ): Promise<PageReply | undefined | "unavailable"> => {
    const query = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "");
    const asked = query.getAll("at");
    const at = asked[0];
    if (asked.length > 1 || (at !== undefined && !isRecordId(at))) return undefined;
    const group = query.getAll("here");
    const here = group[0]?.split(",");
    if (group.length > 1 || (at !== undefined && here !== undefined)) return undefined;
    if (!slots.take()) return "unavailable";
    try {
      const { MAX_HERE, fullMapPages } = await import("./public-map.js");
      if (here !== undefined && (here.length > MAX_HERE || !here.every(isRecordId))) {
        return undefined;
      }
      const pages = fullMapPages(placeDeps, await placesOf());
      const { language } = look;
      if (at !== undefined) {
        const pin = await pages.at(site, at, language);
        if (pin === undefined) return undefined;
        return listPage(look, "map", {
          title: pt(language, "public.fullmap.title"),
          suffix: ` · ${pin.title}`,
          parts: { list: pin.body },
        });
      }
      if (here !== undefined) {
        const some = await pages.here(site, here, language);
        if (some === undefined) return undefined;
        return listPage(look, "map", {
          title: pt(language, "public.fullmap.title"),
          parts: { list: some.body },
        });
      }
      const map = await pages.map(site, language);
      return listPage(look, "map", {
        title: pt(language, "public.fullmap.title"),
        lead: pt(language, "public.fullmap.lead"),
        imageOrigin: map.imageOrigin,
        parts: { list: map.body },
      });
    } catch (error) {
      failed("fullMap", error);
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  let oldMapModule: typeof import("./public-old-maps.js") | undefined;
  const loadOldMaps = async () => (oldMapModule ??= await import("./public-old-maps.js"));
  const oldMaps = async () =>
    (await loadOldMaps()).oldMapPages({
      db: options.db,
      ...timeLimit,
      read: readShownList,
      entry: entryFrom,
    });
  /** Whether the places page offers old maps (T-215); a failure offers none. */
  const anyOldMaps = async (site: PublicSite): Promise<boolean> => {
    try {
      return await (await oldMaps()).any(site);
    } catch (error) {
      failed("oldMaps", error);
      return false;
    }
  };
  /** An item's page's links to its old maps (T-215); a failure leaves them out, never the page. */
  const oldMapLinks = async (site: PublicSite, view: PublicItemView, language?: string) => {
    if (
      view.sharedFrom !== undefined ||
      view.membersOnly === true ||
      !view.files.some((f) => f.image !== undefined) ||
      !slots.take()
    ) {
      return "";
    }
    try {
      const module = await loadOldMaps();
      const maps = await module.oldMapsOf(options.db, site, view, timeLimit);
      return module.oldMapLinksHtml(view.recordId, maps, language);
    } catch (error) {
      failed("oldMapLinks", error);
      return "";
    } finally {
      slots.give();
    }
  };
  /** One old map over today's (T-215): `?oldmap=<file>` on its item's page. */
  const oldMapPage = async (
    site: PublicSite,
    view: PublicItemView,
    fileId: string,
    look: Look,
  ): Promise<PageReply> => {
    if (view.sharedFrom !== undefined || view.membersOnly === true) return notFoundPage(look);
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const page = await (await oldMaps()).mapPage(site, view, fileId, look.language);
      if (page === undefined) return notFoundPage(look);
      return pageReply(200, layout(look, { title: page.title, main: page.body }), {
        script: page.script,
        ...(page.imageOrigin === undefined ? {} : { imageOrigin: page.imageOrigin }),
      });
    } catch (error) {
      throw failed("oldMapPage", error);
    } finally {
      slots.give();
    }
  };

  /** What a place's page adds (T-212); a failure leaves the page as any other name's. */
  const placeParts = async (
    site: PublicSite,
    view: PublicItemView,
    language: string | undefined,
  ): Promise<PlaceParts | undefined> => {
    const stored = await read(site);
    if (!slots.take()) return undefined;
    try {
      const { placesWithin } = await import("./public-places.js");
      return await (
        await placesOf()
      ).parts(
        site,
        {
          id: view.recordId,
          title: view.dublinCore.title?.[0] ?? pt(language, "public.embed.untitled"),
          ...(view.placeHistory === undefined ? {} : { history: view.placeHistory }),
          fullMap: stored !== undefined && !hides(stored, "map"),
          within: placesWithin(site.origin, view.dublinCore, view.placeJsonLd),
          first: (view.contentsPage ?? 1) === 1 && view.contentsView !== "list",
        },
        language,
      );
    } catch (error) {
      failed("placeParts", error);
      return undefined;
    } finally {
      slots.give();
    }
  };

  /** The published exhibits that use a record (T-207k); a failure leaves them out, never the page. */
  const seenIn = async (site: PublicSite, recordId: string): Promise<readonly SeenIn[]> => {
    if (!slots.take()) return [];
    try {
      return await (await elsewhere()).exhibitsOf(site, recordId);
    } catch (error) {
      log({
        event: "service_error",
        operation: "seenIn",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return [];
    } finally {
      slots.give();
    }
  };

  /**
   * What the page's collection blocks show (T-085a): each featured record
   * that is public on the site, read as its own page reads it (at most
   * `MAX_PAGE_FEATURES`), and the site's newest records for the recent
   * blocks (the browse page's list, `listDb`). A block whose read fails or
   * is refused for load shows nothing; the rest of the page is still drawn.
   */
  /**
   * A record's files as its own page lists them (T-200d3): its own, or for an
   * item with none, its published scans' (S-182), each scan read through the
   * public reader first. Its recordings with their tracks when they are to
   * play. Undefined when it isn't public or has none.
   */
  const recordFilesOf = async (
    site: PublicSite,
    id: string,
    play: boolean,
    language: string,
  ): Promise<PageRecordFiles | undefined> => {
    const stored = options.files;
    if (stored === undefined || !isRecordId(id)) return undefined;
    const entry = await entryOf(site, id);
    if (entry === undefined) return undefined;
    const files: { id: string; url: string; size: number; mediaType: string }[] = [];
    const add = (owner: string, list: readonly PublicFile[]) => {
      for (const f of list)
        files.push({
          id: f.id,
          url: `/records/${owner}/files/${f.id}`,
          size: f.size,
          mediaType: f.mediaType,
        });
    };
    add(id, await publicFilesOf(site, id, stored.scanLimitBytes, true));
    if (files.length === 0 && options.listDb !== undefined) {
      for (const scan of await listScanCandidates(
        options.listDb,
        site.organizationId,
        site.siteId,
        id,
        MAX_PAGE_RECORD_FILES,
      ))
        add(scan, await publicFilesOf(site, scan, stored.scanLimitBytes));
    }
    if (files.length === 0) return undefined;
    return {
      id,
      title: entry.title,
      files,
      recordings: play ? await recordingsOf(site, { recordId: id, files }, language) : [],
    };
  };

  /** A page's collection blocks' data, and its exhibit cards' (S-1320). */
  const pageCollections = async (
    ...asked: Parameters<typeof blockCollections>
  ): Promise<PageCollections> => {
    const [site, page, found, look] = asked;
    const collections = await blockCollections(...asked);
    const exhibitCards = await pageExhibitCards(site, page, found, look);
    return exhibitCards === undefined ? collections : { ...collections, exhibitCards };
  };

  /**
   * The cards of a page's Exhibit Card elements (S-1320): published exhibits
   * only, each read as its own page reads it. One that can't be read is left
   * out, never the page.
   */
  const pageExhibitCards = async (
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
    look: Look,
  ): Promise<PageCollections["exhibitCards"]> => {
    if (page.blueprint === undefined) return undefined;
    const elements: WidgetElement[] = [];
    for (const e of blueprintEngine().pageElements(page.blueprint.elements))
      if (e.elType === "widget" && e.widgetType === "exhibit-card") elements.push(e);
    return elements.length === 0
      ? undefined
      : exhibitCardsOf(site, elements, found.pageAddresses, look);
  };

  /** How an exhibit's card is read: as the exhibit's own page is. */
  const cardReads = (
    site: PublicSite,
    pageAddresses: Readonly<Record<string, string>>,
    look: Look,
  ): CardReads => ({
    addressOf: (id) => pageAddresses[id],
    onView: async () => {
      if (!slots.take()) return [];
      try {
        const { readPublicExhibits } = await import("@oculus/db/on-demand");
        const { organizationId: org, siteId } = site;
        const asked = { now: new Date(now()), past: false };
        return (await readPublicExhibits(options.db, org, siteId, asked, timeLimit)).exhibits.map(
          (e) => e.address,
        );
      } finally {
        slots.give();
      }
    },
    exhibitAt: async (address) => {
      const at = await readPage(site, address);
      if (at === undefined || at === "unavailable" || at.exhibit === undefined) return undefined;
      const id = passedPart("exhibit", at.exhibit.exhibit)?.id;
      const own = at.exhibit.own ?? (id === undefined ? undefined : await readExhibitOf(site, id));
      if (own === undefined || own === "unavailable") return undefined;
      const exhibit = passedPart("exhibit", own.exhibit);
      const main = at.exhibit.at === 0 ? passedPart("page", at.page) : undefined;
      if (exhibit === undefined || !isPageAddress(own.cover.address)) return undefined;
      return {
        exhibit,
        address: own.cover.address,
        publicRecords: new Set(own.publicRecords),
        ...(main === undefined
          ? {}
          : { first: { blocks: pageBlocksWithGlobals(main, at), records: recordsOf(at) } }),
      };
    },
    pictures: async (blocks, records) => {
      const images = await imagesOf(site, blocks, records);
      const media = await mediaOf(site, blocks);
      return {
        images: images === "unavailable" ? new Map() : images,
        media: media === "unavailable" ? new Map() : media,
      };
    },
    src: (records, image) => pictureSrc(records, image.recordId, image.fileId),
    look,
    lookOf: (own) => {
      const its = withExhibitLook(look, own);
      return its === look ? undefined : its;
    },
    failed: (error) => {
      log({
        event: "service_error",
        operation: "pageExhibitCards",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
    },
  });

  const exhibitCardsOf = async (
    site: PublicSite,
    elements: readonly WidgetElement[],
    pageAddresses: Readonly<Record<string, string>>,
    look: Look,
  ): Promise<NonNullable<PageCollections["exhibitCards"]>> => {
    const cards = await loadExhibitCards();
    const byElement = await cards.readExhibitCards(elements, cardReads(site, pageAddresses, look));
    return {
      byElement,
      draw: cards.exhibitCardsHtml,
      css: cards.allCardsCss(look, byElement),
    };
  };

  const blockCollections = async (
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
    look: Look,
    query?: Readonly<Record<string, unknown>>,
    /** How many records a random block's page carries at least (S-1004). */
    randomAtLeast = 0,
  ): Promise<PageCollections> => {
    const records = recordsOf(found);
    // Another site's item is read as its own page there reads it (T-207j).
    const home = (id: string): PublicSite => fromSite(records, id)?.site ?? site;
    // The blocks as drawn (S-177): the page's own with its global blocks'
    // in place, then its popup's, so a block inside a global block or popup
    // gets its data and a unit's index is the one `sitePage` looks up.
    const blocks = blocksToRead(page, found);
    const wanted = [
      ...new Set(
        blocks.flatMap((b) =>
          (b.type === "featured" || b.type === "postcard") && isShown(records, b.recordId)
            ? [b.recordId]
            : [],
        ),
      ),
    ].slice(0, MAX_PAGE_FEATURES + (page.lesson?.records.length ?? 0));
    const recentCount = Math.max(
      0,
      ...blocks.map((b) => (b.type === "recent" || b.type === "departures" ? b.count : 0)),
    );
    const wantsFacets = blocks.some((b) => b.type === "facets");
    const wantsDecades = blocks.some((b) => b.type === "decades");
    const wantsCollectionCards = blocks.some((b) => b.type === "collections");
    // "Random items" blocks (S-189b), the first few only.
    const randomBlocks = blocks
      .map((b, index) => ({ b, index }))
      .filter(({ b }) => b.type === "random")
      .slice(0, MAX_PAGE_RANDOM_BLOCKS);
    // The maps' places public here (at most 50 in all).
    const placeIds = [
      ...new Set(
        blocks.flatMap((b) =>
          b.type === "map" ? b.places.map((p) => p.recordId).filter((id) => records.has(id)) : [],
        ),
      ),
    ].slice(0, MAX_MAP_POINTS);
    // Item grids and trees of units public here, the first few only.
    const unitBlocks = blocks
      .map((b, index) => ({ b, index }))
      .filter(({ b }) => (b.type === "items" || b.type === "tree") && records.has(b.recordId))
      .slice(0, MAX_PAGE_UNITS);
    // Film-strip frames public here, the first few only.
    const frameIds = [
      ...new Set(
        blocks.flatMap((b) =>
          b.type === "filmstrip"
            ? b.frames.map((f) => f.recordId).filter((id) => isShown(records, id))
            : [],
        ),
      ),
    ].slice(0, MAX_PAGE_FRAMES);
    // Holding institutions public here, the first few only (S-492).
    const institutionIds = [
      ...new Set(
        blocks.flatMap((b) =>
          b.type === "institution" && records.has(b.recordId) ? [b.recordId] : [],
        ),
      ),
    ].slice(0, MAX_PAGE_INSTITUTIONS);
    // Records whose files the page shows (T-200d3): recordings, or all to download.
    const fileBlocks = blocks.flatMap((b) =>
      b.type === "recordfiles" && records.has(b.recordId) ? [b] : [],
    );
    const fileRecordIds = [...new Set(fileBlocks.map((b) => b.recordId))].slice(
      0,
      MAX_PAGE_RECORD_FILES,
    );
    // The records maps (S-494): one read for each "Use linked places" setting used.
    const recordMapKinds = [
      ...new Set(blocks.flatMap((b) => (b.type === "recordmap" ? [b.linkedPlaces === true] : []))),
    ];
    // The site's people (T-201): a failure leaves them out, never the page.
    const wantsPeople = blocks.some((b) => b.type === "personnel");
    const people = wantsPeople ? await sitePeople(site) : undefined;
    const withPeople =
      people === undefined || people === "unavailable"
        ? {}
        : { people: { data: people.data, draw: people.module.personnelBlockHtml } };
    if (
      recordMapKinds.length === 0 &&
      institutionIds.length === 0 &&
      fileRecordIds.length === 0 &&
      wanted.length === 0 &&
      recentCount === 0 &&
      !wantsFacets &&
      !wantsDecades &&
      !wantsCollectionCards &&
      unitBlocks.length === 0 &&
      frameIds.length === 0 &&
      placeIds.length === 0 &&
      randomBlocks.length === 0
    ) {
      return wantsPeople ? { ...NO_COLLECTIONS, ...withPeople } : NO_COLLECTIONS;
    }
    const featured = new Map<string, BrowseEntry>();
    const recent: HomeCard[] = [];
    let facets: SearchFacets | undefined;
    let decades: readonly FacetCount[] | undefined;
    let collectionCards: CollectionCard[] | undefined;
    const units = new Map<number, PageUnit>();
    const frames = new Map<string, PageFrame>();
    const institutions = new Map<string, PageInstitution>();
    const recordFiles = new Map<string, PageRecordFiles>();
    let map: PageMap | undefined;
    // Each grid or tree takes its own read slot, as the unit's own page does.
    for (const { b, index } of unitBlocks) {
      if (b.type !== "items" && b.type !== "tree") continue;
      try {
        const contents =
          b.type === "items"
            ? await unitContents(site, b.recordId, look, 1, "list", b.count)
            : await unitContents(site, b.recordId, look, 1, "tree");
        if (contents === undefined) continue;
        if (!slots.take()) continue;
        let title: string | undefined;
        try {
          title = await partTitle(site, b.recordId);
        } finally {
          slots.give();
        }
        if (title !== undefined) units.set(index, { recordId: b.recordId, title, contents });
      } catch (error) {
        log({
          event: "service_error",
          operation: "pageUnits",
          name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
        });
      }
    }
    // Each "Random items" block (S-189b): candidates picked at random as the
    // home page's (staff-listed, bounded by the time limit), each read again
    // through the public reader; a failure leaves that block empty, never the page.
    const random = new Map<number, HomeCard[]>();
    const randomDb = options.listDb;
    if (randomDb !== undefined) {
      for (const { b, index } of randomBlocks) {
        if (b.type !== "random") continue;
        if (!slots.take()) break;
        try {
          const ids = await randomDb.transaction(async (tx) => {
            await tx.execute(
              sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
            );
            return listRandomShownOnSite(
              tx,
              site.organizationId,
              site.siteId,
              Math.max(b.count, randomAtLeast),
              b.kind,
            );
          });
          const cards = await cardsOf(site, await entriesOf(site, ids));
          random.set(index, await withPlaceholders(site, cards));
        } catch (error) {
          log({
            event: "service_error",
            operation: "pageRandom",
            name: isDatabaseTimeout(error)
              ? "timeout"
              : error instanceof Error
                ? error.constructor.name.slice(0, 40)
                : "unknown",
          });
        } finally {
          slots.give();
        }
      }
    }
    if (!slots.take()) return { featured, recent, units, random, ...withPeople };
    try {
      // Each frame read as its own page reads it, with its first image the
      // public file rules serve; one without either is left out.
      const files = options.files;
      if (files !== undefined) {
        for (const id of frameIds) {
          const entry = await readAt(home(id), site, () => entryOf(home(id), id));
          if (entry === undefined) continue;
          const [file] = await readAt(home(id), site, () =>
            publicImages(home(id), id, files.scanLimitBytes, true),
          );
          if (file !== undefined) frames.set(id, { id, title: entry.title, fileId: file.id });
        }
      }
      for (const id of wanted) {
        const entry = await readAt(home(id), site, () => entryOf(home(id), id));
        if (entry !== undefined) featured.set(id, entry);
      }
      for (const id of institutionIds) {
        if (!isRecordId(id)) continue;
        const result = await readShown(site, id);
        if (!result.ok || result.value.institution === undefined) continue;
        const title = (result.value.dublinCore as Readonly<Record<string, readonly string[]>>)
          .title?.[0];
        institutions.set(id, {
          id,
          title: title ?? "Untitled",
          details: result.value.institution,
        });
      }
      for (const id of fileRecordIds) {
        const played = fileBlocks.some((b) => b.recordId === id && b.show === "play");
        const shown = await recordFilesOf(site, id, played, look.language ?? "en");
        if (shown !== undefined) recordFiles.set(id, shown);
      }
      const listDb = options.listDb;
      if (recentCount > 0 && listDb !== undefined) {
        // A few extra, for those no longer public since the last pass.
        const shown = await listShownOnSite(listDb, site.organizationId, site.siteId, {
          limit: Math.min(recentCount * 2, BROWSE_PAGE_SIZE + 1),
          skipScans: true,
        });
        const entries = await firstEntriesOf(
          site,
          shown.map((candidate) => candidate.id),
          recentCount,
        );
        // Each a card with the record's main photo, as on Browse (S-193); the
        // placeholders for all of them in one read (S-416).
        recent.push(...(await withPlaceholders(site, await cardsOf(site, entries))));
      }
      if ((wantsFacets || wantsDecades) && listDb !== undefined) {
        const counted = { gone: await goneNow(site, listDb), ...timeLimit };
        if (wantsFacets) {
          facets = await facetsOfSite(listDb, site.organizationId, site.siteId, counted);
        }
        if (wantsDecades) {
          decades = await decadesOfSite(listDb, site.organizationId, site.siteId, counted);
        }
      }
      if (wantsCollectionCards && listDb !== undefined) {
        collectionCards = await collectionCardsOf(site, listDb);
      }
      if (placeIds.length > 0) {
        const places = new Map<string, BrowseEntry>();
        for (const entry of await entriesOf(site, placeIds)) places.set(entry.id, entry);
        const points = new Map<string, MapPoint & { readonly approximate?: true }>();
        for (const p of await readPublicPlacePoints(
          options.db,
          site.organizationId,
          site.siteId,
          [...places.keys()],
          timeLimit,
        )) {
          const point = { lat: p.lat, lng: p.lng };
          if (!isMapPoint(point)) continue;
          points.set(p.id, p.approximate === true ? { ...point, approximate: true } : point);
        }
        // The provider: the default when the settings don't name one, none
        // when the stored one isn't one core accepts.
        const stored = await readPublicMapTiles(options.db, timeLimit);
        const checked = stored.set ? validateMapTiles(stored.tiles) : undefined;
        const tiles = checked === undefined ? DEFAULT_MAP_TILES : checked.ok ? checked.value : null;
        const tour =
          placeIds.length > 0 && blocks.some((b) => b.type === "map" && b.tour !== undefined)
            ? (await import("./public-tour.js")).tourHtml
            : undefined;
        const live = points.size === 0 ? undefined : await import("./live-map.js");
        map = {
          tiles,
          places,
          points,
          ...(tour === undefined ? {} : { tour }),
          ...(live === undefined ? {} : { live }),
        };
      }
    } catch (error) {
      log({
        event: "service_error",
        operation: "pageCollections",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
    } finally {
      slots.give();
    }
    const drawnFiles =
      recordFiles.size === 0
        ? {}
        : {
            recordFiles: {
              records: recordFiles,
              draw: (await import("./public-record-files.js")).recordFilesHtml,
            },
          };
    const recordMaps =
      recordMapKinds.length === 0
        ? undefined
        : await recordMapsOf(site, page.address, recordMapKinds, query);
    return {
      featured,
      recent,
      units,
      frames,
      ...(recordMaps === undefined ? {} : { recordMaps }),
      ...(map === undefined ? {} : { map }),
      ...(facets === undefined ? {} : { facets }),
      ...(decades === undefined ? {} : { decades }),
      ...(collectionCards === undefined ? {} : { collectionCards }),
      ...(institutions.size === 0 ? {} : { institutions }),
      ...drawnFiles,
      ...withPeople,
      random,
    };
  };

  /**
   * A page's records maps (S-494, D-639): the site's public points read once,
   * then each setting of "Use linked places" the page uses laid out, with the
   * filters and page in the visitor's query. A failure or a busy server leaves
   * the maps out, never the page.
   */
  const recordMapsOf = async (
    site: PublicSite,
    address: string,
    kinds: readonly boolean[],
    query: Readonly<Record<string, unknown>> | undefined,
  ): Promise<PageRecordMaps | undefined> => {
    const look = await read(site);
    if (!slots.take()) return undefined;
    try {
      const [module, onDemand] = await Promise.all([
        import("./record-map.js"),
        import("@oculus/db/on-demand"),
      ]);
      const stored = await readPublicMapTiles(options.db, timeLimit);
      const checked = stored.set ? validateMapTiles(stored.tiles) : undefined;
      const tiles = checked === undefined ? DEFAULT_MAP_TILES : checked.ok ? checked.value : null;
      const points = await options.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return onDemand.readPublicRecordPoints(tx, site.organizationId, site.siteId);
      });
      const listDb = options.listDb;
      const reads = {
        points,
        facts: async (ids: readonly string[]) =>
          listDb === undefined
            ? new Map()
            : onDemand.mapDocumentsOfSite(listDb, site.organizationId, site.siteId, ids, timeLimit),
        record: async (id: string, linksTo?: string) => {
          if (!isRecordId(id)) return undefined;
          const out = await readShown(site, id);
          if (!out.ok) return undefined;
          const title = out.value.dublinCore.title?.[0] ?? "Untitled";
          if (linksTo === undefined) return { title, links: false };
          const link = `${site.origin}/records/${linksTo}`;
          const published = JSON.stringify([out.value.dublinCore, out.value.jsonLd]);
          return { title, links: published.includes(JSON.stringify(link).slice(1, -1)) };
        },
      };
      const ask = module.recordMapAsk(query);
      const views = new Map<boolean, RecordMapView>();
      for (const linkedPlaces of kinds) {
        views.set(linkedPlaces, await module.readRecordMap(reads, { tiles, linkedPlaces, ask }));
      }
      return {
        address,
        views,
        draw: module.recordMapHtml,
        fullMap: look !== undefined && !hides(look, "map"),
      };
    } catch (error) {
      log({
        event: "service_error",
        operation: "pageRecordMaps",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * The site's collections for a Collections block (S-370): the published
   * top-level collections and fonds (candidates from the staff connection,
   * each read again through the public reader and left out when it isn't
   * public), each with its description and a picture: its own, else the
   * first of a few published records filed in it that has one.
   */
  const collectionCardsOf = async (
    site: PublicSite,
    listDb: Database,
  ): Promise<CollectionCard[]> => {
    const cards: CollectionCard[] = [];
    // A picture from below a collection costs a card's reads per record
    // tried: at most `MAX_BELOW_PICTURE_TRIES` for the whole block (S-398:
    // 60 collections each trying three was over two thousand reads a visit).
    let belowTries = 0;
    for (const id of await listTopCollectionCandidates(listDb, site.organizationId, site.siteId)) {
      const result = await readShown(site, id);
      if (!result.ok) continue;
      const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
      const title = dc.title?.[0] ?? "Untitled";
      const text = dc.description?.[0];
      let picture: { fileId?: string; pictureOf?: string; inPerson?: boolean } = {};
      const own = await cardOf(site, { id, title });
      if (own.fileId !== undefined) {
        picture = {
          fileId: own.fileId,
          ...(own.pictureOf === undefined ? {} : { pictureOf: own.pictureOf }),
        };
      } else if (belowTries < MAX_BELOW_PICTURE_TRIES) {
        for (const below of await listCollectionPictureCandidates(
          listDb,
          site.organizationId,
          site.siteId,
          id,
        )) {
          if (belowTries >= MAX_BELOW_PICTURE_TRIES) break;
          belowTries += 1;
          const entry = await entryOf(site, below);
          if (entry === undefined) continue;
          const card = await cardOf(site, entry, false);
          if (card.fileId !== undefined) {
            picture = { fileId: card.fileId, pictureOf: card.pictureOf ?? below };
            break;
          }
        }
        // The collection's own hidden asset, when nothing filed in it has a picture.
        if (picture.fileId === undefined && own.inPerson === true) picture = { inPerson: true };
      }
      cards.push({
        id,
        title,
        ...(text === undefined || text.trim() === ""
          ? {}
          : { description: descriptionText(text, COLLECTION_CARD_DESCRIPTION_LENGTH) }),
        ...picture,
      });
    }
    return cards;
  };

  /**
   * The main picture of a name (S-2880) for its card and the list, when the
   * site serves that file now: the part staff chose, or where the person is
   * in it, as long as the picture is as it was uploaded.
   */
  const mainPictureOf = async (site: PublicSite, id: string): Promise<NamePicture | undefined> => {
    const { files } = options;
    if (files === undefined || !isRecordId(id)) return undefined;
    const { organizationId, siteId } = site;
    const found = await readPublicMainPicture(options.db, organizationId, siteId, id, timeLimit);
    if (found === undefined) return undefined;
    const { assetId, fileId, itemId, title, part, tag } = found;
    const file = (await publicImages(site, assetId, files.scanLimitBytes)).find(
      (f) => f.id === fileId,
    );
    if (file === undefined) return undefined;
    return {
      src: `/site/images/${assetId}/${fileId}?size=card`,
      href: `/records/${itemId ?? assetId}`,
      alt: title,
      ...(part === undefined ? {} : { part }),
      ...(tag === undefined || file.adjust !== undefined ? {} : { spot: tag }),
    };
  };
  /** How the lists of names, collections and subjects read what they draw (S-2900). */
  const listReads = {
    ...timeLimit,
    read: readShownList,
    entry: entryFrom,
    cards: (site: PublicSite, entries: readonly BrowseEntry[]) => cardsOf(site, entries),
    picture: mainPictureOf,
  };

  /** What a name's page shows as a card (S-2910); a failure leaves it as an item's. */
  const namePieces = async (
    site: PublicSite,
    view: PublicItemView,
    look: Look,
    live: PublicNaming,
    shown: ReadonlySet<string> | undefined,
  ): Promise<NamePieces | undefined> => {
    if (!slots.take()) return undefined;
    try {
      const { nameCards } = await import("./public-name-card.js");
      return await nameCards({
        db: options.db,
        listDb: options.listDb,
        ...listReads,
        drawCards: (cards, language) => homeCards(cards, look.search, language),
      }).pieces(
        site,
        view,
        live,
        {
          messages: options.itemMessages !== undefined && view.membersOnly !== true,
          related: arrangedPage(look, "entity")?.words("related"),
          ...(shown === undefined ? {} : { shown }),
        },
        look.language,
      );
    } catch (error) {
      failed("publicName", error);
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * A person's, group's or place's page (S-2910): what it is, a place's own
   * parts, and its card; without the card, the records that name it as
   * before (T-080e). Undefined for anything else.
   */
  const nameOf = async (site: PublicSite, view: PublicItemView, look: Look) => {
    if (!isRecordId(view.recordId)) return undefined;
    const kind = await readPublicRecordsNaming(
      options.db,
      site.organizationId,
      site.siteId,
      view.recordId,
      { offset: 0, limit: 200, ...timeLimit },
    ).catch((error: unknown) => {
      failed("publicNaming", error);
      return undefined;
    });
    if (kind === undefined) return undefined;
    const place = kind.kind === "place" ? await placeParts(site, view, look.language) : undefined;
    const name = await namePieces(site, view, look, kind, place?.shown);
    const naming: EntityNaming | undefined =
      name === undefined
        ? await entityNaming(site, view.recordId, view.contentsPage ?? 1)
        : { noun: name.noun, records: [], page: 1, previous: false, next: false };
    return {
      ...(naming === undefined ? {} : { naming }),
      ...(place === undefined ? {} : { place }),
      ...(name === undefined ? {} : { name }),
    };
  };

  /** `/people` and `/places` (S-2900): the "People and places" list. */
  const namesListed = async (
    site: PublicSite,
    path: "/people" | "/places",
    query: Readonly<Record<string, unknown>>,
  ): Promise<PageReply> => {
    const { answerNames, askedNames } = await import("./public-name-lists.js");
    const asked = askedNames(path, query);
    const { listDb } = options;
    if (asked === "bad" || listDb === undefined) throw new Refusal(404, "not_found");
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const look = siteLook(stored, logoServed(stored), now());
      // The places' third view, where staff show an old map (T-215).
      const withOldMaps = asked.list === "places" && (await anyOldMaps(site));
      return await answerNames(
        { listDb, ...listReads },
        site,
        look,
        asked,
        placeViewsHtml("list", look.language, withOldMaps),
        withOldMaps,
      );
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw failed("browse", error);
    } finally {
      slots.give();
    }
  };

  /** The places page's map by year (T-211): `?view=map`, with `&year=1925` for one year. */
  const yearMapPage = async (
    site: PublicSite,
    query: Readonly<Record<string, unknown>>,
  ): Promise<PageReply> => {
    if (query.view === "oldmaps" && query.year === undefined) {
      const stored = await read(site);
      if (stored === undefined) throw new Refusal(503, "unavailable");
      if (!slots.take()) throw new Refusal(503, "busy");
      try {
        const look = siteLook(stored, logoServed(stored), now());
        const { language } = look;
        const maps = await oldMaps();
        // Off until staff show one: then as any address that isn't there.
        if (!(await maps.any(site))) return notFoundPage(look);
        return listPage(look, "places", {
          title: pt(language, "public.names.title"),
          tab: pt(language, "public.oldmap.view"),
          lead: pt(language, "public.oldmap.lead"),
          parts: {
            list: html`${placeViewsHtml("oldmaps", language, true)}${await maps.list(site, language)}`,
          },
        });
      } catch (error) {
        throw failed("oldMaps", error);
      } finally {
        slots.give();
      }
    }
    const { view, year: asked = "" } = query;
    const thisYear = new Date(now()).getUTCFullYear();
    if (view !== "map" || typeof asked !== "string" || !/^(?:[1-9]\d{0,3})?$/.test(asked)) {
      throw new Refusal(404, "not_found");
    }
    const year = asked === "" ? undefined : Number(asked);
    if (year !== undefined && year > thisYear) throw new Refusal(404, "not_found");
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const look = siteLook(stored, logoServed(stored), now());
      const { language } = look;
      const map = await (
        await placesOf()
      ).yearMap(site, year, thisYear, language, YEAR_MAP_VERSION, !hides(stored, "map"));
      const say = (key: string) => pt(language, key);
      return listPage(look, "places", {
        title: say("public.names.title"),
        tab: say("public.yearmap.heading"),
        ...(year === undefined ? {} : { suffix: ` · ${String(year)}` }),
        lead: say("public.yearmap.lead"),
        script: true,
        imageOrigin: map.imageOrigin,
        parts: {
          list: html`${placeViewsHtml("map", language, await anyOldMaps(site))}${map.body}`,
        },
      });
    } catch (error) {
      throw failed("yearMap", error);
    } finally {
      slots.give();
    }
  };

  const failed = (operation: string, error: unknown): Refusal => {
    log({
      event: "service_error",
      operation,
      name: isDatabaseTimeout(error)
        ? "timeout"
        : error instanceof Error
          ? error.constructor.name.slice(0, 40)
          : "unknown",
    });
    return new Refusal(503, isDatabaseTimeout(error) ? "busy" : "unavailable");
  };

  /**
   * One page of the published records that name agent or place `recordId`
   * (T-080e): candidates from 0153, each listed only when its own public
   * output links to the agent or place (a link in a staff-only field, or to
   * a record its output may not link to, isn't). `undefined` for anything
   * that isn't a published agent or place here.
   */
  const entityNaming = async (
    site: PublicSite,
    recordId: string,
    page: number,
  ): Promise<EntityNaming | undefined> => {
    if (!isRecordId(recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const naming = await readPublicRecordsNaming(
        options.db,
        site.organizationId,
        site.siteId,
        recordId,
        { offset: (page - 1) * CONTENTS_PAGE, limit: CONTENTS_PAGE, ...timeLimit },
      );
      if (naming === undefined) return undefined;
      const link = `${site.origin}/records/${recordId}`;
      const records: { id: string; title: string; keys: string[] }[] = [];
      for (const id of naming.records) {
        const out = await readShown(site, id);
        if (!out.ok) continue;
        const published = JSON.stringify([out.value.dublinCore, out.value.jsonLd]);
        if (!published.includes(JSON.stringify(link).slice(1, -1))) continue;
        // The relationship types of its public links to this record (T-155b3b):
        // only links its public output writes, matched by this record's URL.
        const keys = [
          ...new Set(
            (out.value.relations ?? []).filter((r) => r.url === link).map((r) => r.relation),
          ),
        ];
        records.push({ id, title: out.value.dublinCore.title?.[0] ?? "Untitled", keys });
      }
      const named = records.flatMap((r) => r.keys);
      const labels =
        named.length === 0
          ? new Map<string, PublicRelationLabels>()
          : await readPublicRelationLabels(options.db, site.organizationId, named, timeLimit).catch(
              () => new Map<string, PublicRelationLabels>(),
            );
      const parts: NamingPart[] = records.map(({ id, title, keys }) => {
        const inverse = [...new Set(keys.flatMap((k) => labels.get(k)?.inverseLabel ?? []))];
        return inverse.length === 0 ? { id, title } : { id, title, relations: inverse };
      });
      const noun =
        naming.kind === "place"
          ? "place"
          : naming.agentType === "organization" || naming.agentType === "family"
            ? naming.agentType
            : "person";
      return { noun, records: parts, page, previous: page > 1, next: naming.more };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNaming",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /**
   * The public tags on a record's photos, and for a person, family or
   * organization the public photos they are tagged in (T-195b, D-471),
   * through the public reader's functions only. A shared item's tags stay
   * with its home site. `undefined` when the reads are busy or fail: the
   * page is drawn without them.
   */
  const itemTags = async (
    site: PublicSite,
    view: PublicItemView,
    agent: boolean,
  ): Promise<ItemTags | undefined> => {
    if (view.sharedFrom !== undefined || !isRecordId(view.recordId)) return undefined;
    if (!slots.take()) return undefined;
    try {
      const tags = await readPublicPhotoTags(
        options.db,
        site.organizationId,
        site.siteId,
        view.recordId,
        timeLimit,
      );
      const photosOf = agent
        ? await readPublicPhotosOfPerson(
            options.db,
            site.organizationId,
            site.siteId,
            view.recordId,
            {
              offset: 0,
              limit: 100,
              ...timeLimit,
            },
          )
        : undefined;
      return { tags, ...(photosOf === undefined ? {} : { photosOf }) };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicPhotoTags",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /** The site a request's host names, if it is one of the public sites. */
  const siteAt = (protocol: string, host: string): PublicSite | undefined => {
    let origin: string | undefined;
    try {
      const url = new URL(`${protocol}://${host}`);
      // As the routes read it (`originOf`): a Host that carries a path is no site's.
      origin =
        url.username === "" && url.password === "" && url.pathname === "/" ? url.origin : undefined;
    } catch {
      origin = undefined;
    }
    return origin === undefined ? undefined : byOrigin.get(origin);
  };

  /**
   * The look for a locked site's pages; the default one (named) when it can't
   * be read. No link to a record in its menus, header or footer (T-205g): a
   * link's words name the record, and someone kept out may not be told it.
   */
  const lookFor = async (site: PublicSite): Promise<Look | undefined> => {
    const stored = await read(site);
    if (stored === undefined) return undefined;
    const look = siteLook({ ...stored, publicRecords: [] }, logoServed(stored), now());
    // Nor a picture but the logo (S-1595): someone kept out is sent none, so
    // each would be a broken one. The tab has the Oculus icon.
    const { headerFooter, search = DEFAULT_SITE_SEARCH } = look;
    return Object.freeze({
      ...leaving(look, "iconVersion", "shareImage", "headerFooter"),
      search: leaving(search, "favicon"),
      ...(headerFooter === undefined ? {} : { headerFooter: leaving(headerFooter, "pictures") }),
    });
  };

  /**
   * What a locked or restricted site answers for any path (D-152): the
   * password or restricted page for a page request, one JSON 403 for data;
   * the plain JSON when the look can't be read.
   */
  const closedAnswer = async (
    site: PublicSite,
    effective: "password" | "restricted",
    request: { readonly accept: string | undefined; readonly path: string },
    state: PasswordPageState = { kind: "ask" },
    returnTo?: string,
  ): Promise<PublicGateAnswer> => {
    const json: PublicGateAnswer = {
      status: 403,
      json: { error: effective === "password" ? "site_locked" : "site_restricted" },
    };
    if (!wantsPage(request.accept)) return json;
    const look = await lookFor(site);
    if (look === undefined) return json;
    const asked = visitorRequest();
    return {
      page:
        effective === "password"
          ? passwordPage(look, {
              state,
              // The whole address asked for, its query too (S-1595): a search, or a language chosen.
              returnTo: returnTo ?? asked?.touch ?? asked?.url ?? request.path,
            })
          : restrictedPage(look),
    };
  };

  /**
   * The theme the person tries on (S-2830), for every page and stylesheet of
   * this request: only with the cookie the admin's pass left, so nobody else
   * ever sees it.
   */
  const tryOn = async (request: PublicGateRequest, site: PublicSite): Promise<void> => {
    if (request.method !== "GET" || editor?.theme === undefined) return;
    const key = editor.passes.lookTried(
      readOculusCookie(request.cookie, OCULUS_COOKIES.look),
      site.siteId,
    );
    const asked = key === undefined ? undefined : visitorRequest();
    if (key === undefined || asked === undefined) return;
    const checked = validateTheme(await editor.theme(key).catch(() => undefined));
    if (checked.ok) asked.trying = { key, name: checked.value.name, theme: checked.value };
  };

  const accessDb = options.accessDb;
  const RATE_LIMITED: PublicGateAnswer = { status: 429, json: { error: "rate_limited" } };
  const gate =
    accessDb === undefined
      ? undefined
      : async (request: PublicGateRequest): Promise<PublicGateAnswer | undefined> => {
          const site = siteAt(request.protocol, request.host);
          if (site === undefined) return undefined;
          await tryOn(request, site);
          // Served while locked: the page's own look, and the form's post.
          if (
            (request.method === "GET" || request.method === "HEAD") &&
            (request.path === "/site.css" ||
              request.path === "/site/logo" ||
              // The Oculus icon (T-109): the same for every site, so the locked page's tab has it.
              Object.hasOwn(PUBLIC_ICON_FILES, request.path.slice(1)) ||
              // Scripts, fonts and artifact icons, the same for every site and
              // visitor (S-398): no access read for them on every request.
              // (The stylesheet above carries the site's theme: kept for the
              // locked page's own look.)
              isSharedStaticPath(request.path))
          ) {
            return undefined;
          }
          if (request.method === "POST" && request.path === UNLOCK_PATH) return undefined;
          // The public rate limit first (S-412): a client past it costs no
          // read of the site's access (nor its look). Only looked at here,
          // not counted: a request let through is counted by its route.
          const client = clientKey(request.ip);
          if (limiter.atLimit(client, "public")) return RATE_LIMITED;
          const state = await readPublicAccess(accessDb, site.organizationId, site.siteId);
          if (state?.effective === "open") return undefined;
          if (state?.effective === "password") {
            const token = readOculusCookie(request.cookie, OCULUS_COOKIES.visitor);
            if (await visitorUnlocked(accessDb, site.organizationId, site.siteId, token)) {
              return undefined;
            }
          }
          // Answered here, so no route counts it: counted now, once, before
          // the closed page's look is read.
          if (!limiter.take(client, "public")) return RATE_LIMITED;
          // A site that can't be found any more: closed, never open.
          return closedAnswer(site, state?.effective ?? "restricted", request);
        };

  /**
   * The record's image files the public may see on the site: its public
   * output must read (every rule of `readPublicRecord`), then its files as
   * the download route lists them, images only, the scan rules applied.
   * Run while holding a read slot.
   */
  const publicImages = async (
    site: PublicSite,
    recordId: string,
    scanLimitBytes: number | undefined,
    /**
     * The record was just read as public through the public reader (a
     * card's entry, `entryOf`): its output isn't read again (S-398).
     */
    readAlready = false,
  ): Promise<readonly PublicFile[]> =>
    (await publicFilesOf(site, recordId, scanLimitBytes, readAlready)).filter((f) =>
      MANIFEST_IMAGE_TYPES.has(f.mediaType),
    );

  /** Every file of the record the public may have on the site, by the same rules. */
  const publicFilesOf = async (
    site: PublicSite,
    recordId: string,
    scanLimitBytes: number | undefined,
    readAlready = false,
  ): Promise<readonly PublicFile[]> => {
    if (!isRecordId(recordId)) return [];
    if (!readAlready) {
      const output = await readShown(site, recordId);
      if (!output.ok) return [];
    }
    const listed = await readPublicRecordFiles(
      options.db,
      site.organizationId,
      site.siteId,
      recordId,
      timeLimit,
    );
    return listed.filter((f) => publicFileServed(f, scanLimitBytes));
  };

  /**
   * What the default home page shows (D-222, T-113): the newest public
   * records (each with its first served image, when it has one), the
   * site's facets and decades, read as a page with those blocks would read
   * them. A failure leaves the page with nothing from the collection,
   * never an error page.
   */
  /**
   * A home card's picture: the record's own first image, or for an item with
   * none, its first published scan's (S-189). Scans are staff-listed
   * candidates only (S-182); each is read through the public reader.
   */
  // Takes only an entry just read through the public reader (`entryOf`, or
  // `readPublicRecord` ok): its own images skip that read (S-398).
  const cardOf = async (
    site: PublicSite,
    entry: BrowseEntry,
    /** Whether a picture-less card asks for the placeholder (T-132c); not for a collection's tries. */
    placeholder = true,
  ): Promise<HomeCard> => {
    const files = options.files;
    if (files === undefined) return { ...entry };
    try {
      // The entry was read through the public reader just now (entryOf).
      const own = (await publicImages(site, entry.id, files.scanLimitBytes, true))[0];
      if (own !== undefined) return { ...entry, fileId: own.id };
      const listDb = options.listDb;
      if (listDb === undefined || !isRecordId(entry.id)) return { ...entry };
      for (const scanId of await listScanCandidates(
        listDb,
        site.organizationId,
        site.siteId,
        entry.id,
        3,
      )) {
        const picture = (await publicImages(site, scanId, files.scanLimitBytes))[0];
        if (picture !== undefined) return { ...entry, fileId: picture.id, pictureOf: scanId };
      }
      // No picture: a hidden asset's placeholder when one stands for it (T-132c).
      if (placeholder && (await inPersonFor(site, entry.id))) return { ...entry, inPerson: true };
    } catch {
      // No picture: the card still shows, on a page that isn't saved.
      picturesMissedAt = now();
    }
    return { ...entry };
  };

  /**
   * `cardOf` for a page's list of entries just read through the public
   * reader (S-1421): their files in one read, and those of the first scan of
   * each that has no picture of its own in another. A scan's picture shows
   * only when the scan's own public output reads, as in `cardOf`, which is
   * asked for the few whose first scan can't be shown. Placeholders are the
   * caller's (`withPlaceholders`). When a read fails the cards still show,
   * without pictures, and the page isn't saved for the next visitors.
   */
  const cardsOf = async (
    site: PublicSite,
    entries: readonly BrowseEntry[],
  ): Promise<HomeCard[]> => {
    const files = options.files;
    const cards: HomeCard[] = entries.map((e) => ({ ...e }));
    if (files === undefined || cards.length === 0) return cards;
    const firstImages = async (ids: readonly string[]): Promise<ReadonlyMap<string, string>> => {
      const images = new Map<string, string>();
      const wanted = ids.filter((id) => isRecordId(id));
      for (let at = 0; at < wanted.length; at += MAX_FILES_BATCH) {
        const listed = await readPublicRecordsFiles(
          options.db,
          site.organizationId,
          site.siteId,
          wanted.slice(at, at + MAX_FILES_BATCH),
          timeLimit,
        );
        for (const [id, list] of listed) {
          const first = list.find(
            (f) =>
              MANIFEST_IMAGE_TYPES.has(f.mediaType) && publicFileServed(f, files.scanLimitBytes),
          );
          if (first !== undefined) images.set(id, first.id);
        }
      }
      return images;
    };
    try {
      const own = await firstImages(cards.map((c) => c.id));
      const bare = cards.filter((c) => !own.has(c.id)).map((c) => c.id);
      const scans =
        options.listDb === undefined || bare.length === 0
          ? new Map<string, RecordId>()
          : ((await listFirstScanCandidates(
              options.listDb,
              site.organizationId,
              site.siteId,
              bare,
            )) as ReadonlyMap<string, RecordId>);
      const scanIds = [...new Set(scans.values())];
      const readable = await readShownList(site, scanIds);
      const theirs = await firstImages(scanIds.filter((id) => readable.has(id)));
      const out: HomeCard[] = [];
      for (const card of cards) {
        const fileId = own.get(card.id);
        const scan = scans.get(card.id);
        const scanFile = scan === undefined ? undefined : theirs.get(scan);
        if (fileId !== undefined) out.push({ ...card, fileId });
        else if (scan === undefined) out.push(card);
        else if (scanFile !== undefined) {
          out.push({ ...card, fileId: scanFile, pictureOf: scan });
        } else out.push(await cardOf(site, card, false));
      }
      return out;
    } catch {
      picturesMissedAt = now();
      return cards;
    }
  };

  /**
   * Whether a published asset hidden from the public stands for a record
   * the caller has read as public (T-132c, D-404): the record itself, or a
   * scan of it whose own public output reads (every rule of
   * `readPublicRecord`, as before its files), so a held scan is never
   * hinted at.
   */
  const inPersonFor = async (site: PublicSite, recordId: string): Promise<boolean> => {
    if (!isRecordId(recordId)) return false;
    const assetId = await readPublicHiddenAsset(
      options.db,
      site.organizationId,
      site.siteId,
      recordId,
      timeLimit,
    );
    if (assetId === undefined) return false;
    if (assetId === recordId) return true;
    const output = await readPublicRecord(options.db, site.organizationId, site.siteId, assetId, {
      baseUrl: `${site.origin}/records/`,
      ...timeLimit,
    });
    return output.ok;
  };

  /**
   * A page of cards' "Available to view in person" placeholders (T-132c,
   * D-404) in one read (S-416): the picture-less cards' records asked
   * together (`readPublicHiddenAssets`), then, for each one an asset other
   * than itself stands for, that asset's own public output, as
   * `inPersonFor` does. A failure leaves the cards as they are.
   */
  const withPlaceholders = async (
    site: PublicSite,
    cards: readonly HomeCard[],
  ): Promise<HomeCard[]> => {
    const bare = cards
      .filter((c) => c.fileId === undefined && c.inPerson !== true && isRecordId(c.id))
      .map((c) => c.id)
      .slice(0, MAX_HIDDEN_ASSET_IDS);
    if (options.files === undefined || bare.length === 0) return [...cards];
    try {
      const found = await readPublicHiddenAssets(
        options.db,
        site.organizationId,
        site.siteId,
        bare,
        timeLimit,
      );
      const shown = new Set<string>();
      for (const [recordId, assetId] of found) {
        if (assetId === recordId) {
          shown.add(recordId);
          continue;
        }
        const output = await readPublicRecord(
          options.db,
          site.organizationId,
          site.siteId,
          assetId,
          { baseUrl: `${site.origin}/records/`, ...timeLimit },
        );
        if (output.ok) shown.add(recordId);
      }
      return cards.map((c) => (shown.has(c.id) ? { ...c, inPerson: true } : c));
    } catch {
      picturesMissedAt = now();
      return [...cards];
    }
  };

  /**
   * A few others of the collection an item is in (S-1020). The staff
   * connection only names candidates; the collection and each item are read
   * again through the public reader, their pictures in one read together. A
   * collection that isn't public here, no others, no free read slot or a
   * failure: no section, never an error.
   */
  const moreFromCollection = async (
    site: PublicSite,
    recordId: string,
  ): Promise<MoreFromCollection | undefined> => {
    const listDb = options.listDb;
    if (listDb === undefined || !isRecordId(recordId) || !slots.take()) return undefined;
    try {
      const found = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        // Twice as many as shown: some may no longer be public.
        return listBesideOnSite(
          tx,
          site.organizationId,
          site.siteId,
          recordId,
          MORE_FROM_COUNT * 2,
        );
      });
      if (found === undefined) return undefined;
      const collection = await entryOf(site, found.parentId);
      if (collection === undefined) return undefined;
      const entries = await firstEntriesOf(site, found.ids, MORE_FROM_COUNT);
      if (entries.length === 0) return undefined;
      const pictures = await partPictures(
        site,
        entries.map((e) => e.id),
      );
      const cards = await withPlaceholders(
        site,
        entries.map((e) => ({ ...e, ...pictures.get(e.id) })),
      );
      return { collection: { id: collection.id, title: collection.title }, cards };
    } catch (error) {
      log({
        event: "service_error",
        operation: "itemMoreFrom",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
      return undefined;
    } finally {
      slots.give();
    }
  };

  /** A picture as a page shows it: its card, or the original where that may be shown. */
  const sendImage = async (
    owner: PublicSite,
    file: PublicFile,
    files: NonNullable<PublicPageOptions["files"]>,
    ended: () => void,
    how: {
      readonly card: boolean;
      readonly membersOnly: boolean;
      /** Whether the web server may keep a copy of its card. */
      readonly copied: boolean;
    },
  ) => {
    // A card's picture (S-194, D-270): the cached 480-pixel thumbnail,
    // made in the background job, never here; until it exists, the
    // original, and a note so the job makes it.
    if (how.card && THUMBNAIL_TYPES.has(file.mediaType)) {
      const card = await cardPicture(
        owner.organizationId,
        file,
        files.store,
        file.watermark === undefined
          ? undefined
          : file.watermark.kind === "logo"
            ? // The logo's cells when made (T-158d2b2b2), loaded only for a logo.
              await (
                await import("./logo-watermark.js")
              ).pictureMarkOf({
                store: files.store,
                text: watermarkTextOf(owner),
                mark: file.watermark,
                organizationId: owner.organizationId,
                owner: owner.organizationId,
                logo: async () => (await read(owner))?.logo,
                scanLimitBytes: files.scanLimitBytes,
              })
            : { text: watermarkTextOf(owner), mark: file.watermark },
      );
      if (card !== undefined) {
        // S-258: the web server keeps a copy only of a site open to
        // everyone (never one behind a password or restricted).
        let copy = false;
        // With scanning on, only a content found clean (a later infected
        // verdict takes the copies away, S-258's onInfected).
        if (
          options.cardCopies === true &&
          how.copied &&
          !how.membersOnly &&
          (files.scanLimitBytes === undefined || file.scan?.state === "clean")
        ) {
          copy =
            options.accessDb === undefined ||
            (await readPublicAccess(options.accessDb, owner.organizationId, owner.siteId)
              .then((a) => a?.effective === "open")
              .catch(() => false));
          // The web server can't tell when a season ends (T-172c), so with any there is no copy.
          if (copy && options.accessDb !== undefined) {
            const { readPublicDay } = await import("@oculus/db/on-demand");
            copy = await readPublicDay(options.accessDb, owner.organizationId)
              .then((day) => day?.seasons === false)
              .catch(() => false);
          }
        }
        return fileReply({
          webServerCopy: copy,
          body: card,
          size: card.byteLength,
          mediaType: "image/jpeg",
          fileName: "image",
          disposition: "inline",
          ended,
          // S-188d: the visitor's browser keeps it five minutes (paging
          // back, the next visit to the same cards); a withdrawal
          // reaches it within them, as IIIF's images (S-089b2).
          ...(how.membersOnly ? {} : { browserCache: "short" as const }),
        });
      }
    }
    // Under a largest public side (T-158b, D-432) the original stays
    // staff-only, a watermarked picture (T-158d2) is never shown
    // unmarked, and an adjusted one never as uploaded (S-437b4b): a
    // card's thumbnail or nothing, until the background job makes it.
    if (
      file.largestSide !== undefined ||
      file.watermark !== undefined ||
      (file.adjust !== undefined && how.card)
    ) {
      throw new Refusal(404, "not_found");
    }
    const open = await files.store.openContent(owner.organizationId, file.sha256, file.size);
    if (open === undefined) {
      log({ event: "service_error", operation: "pageImage", name: "missing_copy" });
      throw new Refusal(503, "unavailable");
    }
    return fileReply({
      body: imageStreams.wrap([], open),
      size: file.size,
      mediaType: file.mediaType,
      fileName: "image",
      disposition: "inline",
      ...(how.membersOnly ? {} : { browserCache: "short" as const }),
      ended,
    });
  };

  const homeContent = async (
    site: PublicSite,
    look: Look,
    randomAtLeast = 0,
  ): Promise<HomeContent> => {
    const page: SitePage = {
      id: "default-home",
      title: look.siteName,
      address: HOME_PAGE_ADDRESS,
      blocks: [
        { type: "recent", count: HOME_RECENT_COUNT },
        { type: "facets" },
        { type: "decades" },
      ],
    };
    const found: PublicSitePage = { page, globals: {}, pageAddresses: {}, publicRecords: [] };
    try {
      const got = await pageCollections(site, page, found, look);
      // Already cards with their pictures (pageCollections' cardOf): not read
      // again (S-177; that was up to 8 × 1 to 7 more reads per home visit).
      const recent = got.recent.slice(0, HOME_RECENT_COUNT);
      // A few at random on each visit (S-189), read like the rest; a failure
      // leaves the section out, never the page.
      const random: HomeCard[] = [];
      const listDb = options.listDb;
      if (listDb !== undefined) {
        try {
          // ORDER BY random() walks every stamp of the site: bounded like
          // Browse's filtered reads (S-398), a slow one leaving the section out.
          const ids = await listDb.transaction(async (tx) => {
            await tx.execute(
              sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
            );
            return listRandomShownOnSite(
              tx,
              site.organizationId,
              site.siteId,
              Math.max(HOME_RANDOM_COUNT, randomAtLeast),
            );
          });
          const cards = await cardsOf(site, await entriesOf(site, ids));
          random.push(...(await withPlaceholders(site, cards)));
        } catch {
          random.length = 0;
        }
      }
      const base = random.length === 0 ? { recent } : { recent, random };
      return got.facets === undefined
        ? base
        : { ...base, facets: { ...got.facets, decades: got.decades ?? got.facets.decades } };
    } catch (error) {
      log({
        event: "service_error",
        operation: "homeContent",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return { recent: [] };
    }
  };

  /**
   * The pictures a site's header shows (T-206b), read once for each look: a
   * site whose header has none reads nothing. Those that can't be read now
   * are left out of this visit's page, and read again for the next.
   */
  const readHeaderPictures = async (site: PublicSite, look: PublicSiteLook): Promise<void> => {
    const checked = checkedHeaderFooter(look);
    if (checked === undefined) return;
    await readPartPictures(site, checked);
    if (headerPicturesRead.has(checked)) return;
    const { blueprint, picture, homePicture } = checked.header;
    const blocks =
      blueprint === undefined
        ? []
        : blueprintEngine()
            .elementBlocks(blueprint.elements)
            .map((b) => b.block);
    const media = await mediaOf(site, [
      ...[picture, homePicture].flatMap((p) =>
        p?.mediaId === undefined
          ? []
          : [{ type: "media" as const, mediaId: p.mediaId, description: "" }],
      ),
      ...blocks,
    ]);
    // A record's picture (S-2950) only while the record is public here, as a page's is.
    const ofRecords = [picture, homePicture].flatMap((p) =>
      p?.recordId === undefined
        ? []
        : [{ type: "image" as const, recordId: p.recordId, description: "" }],
    );
    const images = await imagesOf(
      site,
      [...ofRecords, ...blocks],
      new Set(look.publicRecords ?? []),
    );
    if (media === "unavailable" || images === "unavailable") return;
    if (media.size + images.size > 0) headerPicturesRead.set(checked, { images, media });
  };

  /**
   * The version of the icon a site chose (S-1290), for its address, and the
   * picture it is shared with (S-2860): a site
   * with none reads nothing. When it can't be read now, or the image is gone,
   * the icon is linked without one, as an address nothing keeps.
   */
  const readIconVersion = async (site: PublicSite, look: PublicSiteLook): Promise<void> => {
    const settings = searchObject(look);
    const { favicon, shareImage } = searchOf(look);
    if (options.files === undefined || settings === undefined) return;
    const icons = favicon !== undefined && !iconVersionsRead.has(settings);
    const shares = shareImage !== undefined && !shareImagesRead.has(settings);
    if (!(icons || shares) || !slots.take()) return;
    const at = (id: string) =>
      readPublicSiteMedia(options.db, site.organizationId, site.siteId, id, timeLimit);
    try {
      if (icons) iconVersionsRead.set(settings, (await at(favicon))?.version ?? null);
      if (shares) {
        const image = await at(shareImage);
        shareImagesRead.set(
          settings,
          image === undefined || !imageServed(image)
            ? null
            : {
                url: `${site.origin}/site/media/${shareImage}?v=${String(image.version)}`,
                type: image.mediaType,
                width: image.width,
                height: image.height,
                alt: image.description,
              },
        );
      }
    } catch (error) {
      log({
        event: "service_error",
        operation: "siteIcon",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
    } finally {
      slots.give();
    }
  };

  /** When pictures of an arranged page last couldn't be read: no page drawn then is saved. */
  let picturesMissedAt: number | undefined;

  /**
   * The site's own images on the pages it arranged (S-1120), read together
   * once for each look: a site that added none reads nothing. One that was
   * removed, or may not be served now, isn't among them, so it isn't drawn.
   */
  const readPartPictures = async (site: PublicSite, checked: SiteHeaderFooter): Promise<void> => {
    if (options.files === undefined || partPicturesRead.has(checked)) return;
    const wanted = Object.values(checked.pageParts ?? {}).flatMap((entries) =>
      entries.flatMap((e) => ("block" in e && e.block.type === "media" ? [e.block.mediaId] : [])),
    );
    if (wanted.length === 0) return;
    if (!slots.take()) {
      picturesMissedAt = now();
      return;
    }
    try {
      const found = await readPublicSiteMediaList(
        options.db,
        site.organizationId,
        site.siteId,
        wanted,
        timeLimit,
      );
      const shown = new Map<string, PageMedia>();
      for (const [mediaId, image] of found) {
        if (!imageServed(image)) continue;
        const { version, width, height } = image;
        shown.set(mediaId, Object.freeze({ mediaId, version, width, height }));
      }
      partPicturesRead.set(checked, shown);
    } catch (error) {
      picturesMissedAt = now();
      log({
        event: "service_error",
        operation: "partPictures",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
    } finally {
      slots.give();
    }
  };

  /**
   * The picture of each image block whose record is public on the site: its
   * first image file the public file rules serve (T-084d4). At most
   * `MAX_PAGE_IMAGES` records are read for a page.
   */
  const pageImages = (
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
  ): Promise<ReadonlyMap<string, PageImage> | "unavailable"> =>
    imagesOf(site, blocksToRead(page, found), recordsOf(found));

  /** What an exhibit's pages are drawn with, its header's pictures read; undefined without its own header. */
  const lookOfExhibit = async (
    site: PublicSite,
    stored: PublicSiteLook,
    own: PublicExhibit,
  ): Promise<Look | undefined> => {
    const made = exhibitLook(stored, own);
    if (made === undefined) return undefined;
    await readHeaderPictures(site, made);
    return asExhibit(siteLook(made, logoServed(made), now()), own);
  };

  const imagesOf = async (
    site: PublicSite,
    blocks: readonly SitePageBlock[],
    records: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, PageImage> | "unavailable"> => {
    const out = new Map<string, PageImage>();
    const files = options.files;
    if (files === undefined) return out;
    const wanted = [
      ...new Set(
        blocks.flatMap((b) =>
          (b.type === "image" || b.type === "featured" || b.type === "postcard") &&
          isShown(records, b.recordId)
            ? [b.recordId]
            : isBuilderBlockType(b.type)
              ? builderBlockPictures(b as BuilderBlock).flatMap((p) =>
                  "recordId" in p && isShown(records, p.recordId) ? [p.recordId] : [],
                )
              : [],
        ),
      ),
    ].slice(0, MAX_PAGE_IMAGES);
    if (wanted.length === 0) return out;
    if (!slots.take()) return "unavailable";
    try {
      for (const recordId of wanted) {
        const home = fromSite(records, recordId)?.site ?? site;
        const [file] = await readAt(home, site, () =>
          publicImages(home, recordId, files.scanLimitBytes),
        );
        if (file !== undefined) out.set(recordId, Object.freeze({ recordId, fileId: file.id }));
      }
      return out;
    } catch (error) {
      log({
        event: "service_error",
        operation: "pageImages",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /**
   * The site's media a page's media blocks show (T-088e2): each image of the
   * site the public file rules serve, at most `MAX_PAGE_IMAGES` read.
   */
  const pageMedia = (
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
  ): Promise<ReadonlyMap<string, PageMedia> | "unavailable"> =>
    // The blocks as drawn, global blocks' and the popup's too (S-177).
    mediaOf(site, [...pageBlocksWithGlobals(page, found), ...popupBlocks(page, found)]);

  const mediaOf = async (
    site: PublicSite,
    drawn: readonly SitePageBlock[],
  ): Promise<ReadonlyMap<string, PageMedia> | "unavailable"> => {
    const out = new Map<string, PageMedia>();
    if (options.files === undefined) return out;
    const wanted = [
      ...new Set(
        drawn.flatMap((b) =>
          b.type === "media"
            ? [b.mediaId]
            : isBuilderBlockType(b.type)
              ? builderBlockMediaIds(b as BuilderBlock)
              : [],
        ),
      ),
    ].slice(0, MAX_PAGE_IMAGES);
    if (wanted.length === 0) return out;
    if (!slots.take()) return "unavailable";
    try {
      for (const mediaId of wanted) {
        const image = await readPublicSiteMedia(
          options.db,
          site.organizationId,
          site.siteId,
          mediaId,
          timeLimit,
        );
        if (image !== undefined && imageServed(image)) {
          const cited = Object.keys(image.citation ?? {}).length > 0;
          if (cited) citations ??= await import("@oculus/core/picture-citation");
          out.set(
            mediaId,
            Object.freeze({
              mediaId,
              version: image.version,
              width: image.width,
              height: image.height,
              ...(cited ? { citation: image.citation } : {}),
            }),
          );
        }
      }
      return out;
    } catch (error) {
      log({
        event: "service_error",
        operation: "pageMedia",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /**
   * The site's listed people (T-201, D-730) as the public reader gives them,
   * with the photos it may serve now; "unavailable" when busy or it fails.
   */
  const sitePeople = async (site: PublicSite) => {
    if (!slots.take()) return "unavailable" as const;
    try {
      const [module, core, onDemand] = await Promise.all([
        import("./public-personnel.js"),
        import("@oculus/core/personnel"),
        import("@oculus/db/on-demand"),
      ]);
      const stored = await options.db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return onDemand.readPublicPersonnel(tx, site.organizationId, site.siteId);
      });
      const { types, people } = core.publicPeopleOf(stored);
      const photos = new Map<string, PersonPhoto>();
      const wanted = people.flatMap((p) => (p.photoMediaId === undefined ? [] : [p.photoMediaId]));
      if (options.files !== undefined) {
        for (const id of [...new Set(wanted)].slice(0, module.MAX_PERSONNEL_PHOTOS)) {
          const image = await readPublicSiteMedia(
            options.db,
            site.organizationId,
            site.siteId,
            id,
            timeLimit,
          );
          if (image === undefined || !imageServed(image)) continue;
          photos.set(id, {
            src: `/site/media/${id}?v=${String(image.version)}`,
            alt: image.description,
            width: image.width,
            height: image.height,
          });
        }
      }
      return { module, data: { types, people, photos } };
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicPeople",
        name: isDatabaseTimeout(error)
          ? "timeout"
          : error instanceof Error
            ? error.constructor.name.slice(0, 40)
            : "unknown",
      });
      return "unavailable" as const;
    } finally {
      slots.give();
    }
  };

  /** `/profiles` or one person's page there (T-201); undefined when there is none. */
  const profilesPage = async (
    site: PublicSite,
    look: Look,
    slug: string | undefined,
  ): Promise<PageReply | undefined | "unavailable"> => {
    const found = await sitePeople(site);
    if (found === "unavailable") return found;
    const person = slug === undefined ? undefined : found.data.people.find((p) => p.slug === slug);
    const drawn =
      slug === undefined
        ? found.module.peoplePageHtml(found.data, look.language)
        : person === undefined
          ? undefined
          : found.module.profilePageHtml(person, found.data, look.language);
    return drawn === undefined ? undefined : pageReply(200, layout(look, drawn));
  };

  /**
   * A news or events page (T-088j2): published posts and events only, each
   * checked by core again (one core refuses is left out of a list, and its
   * own address is the page-not-found page). `undefined`: nothing there.
   */
  const newsPage = async (
    site: PublicSite,
    look: Look,
    address: NewsAddress,
  ): Promise<PageReply | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      const at = { organizationId: site.organizationId, siteId: site.siteId };
      const picturesOf = async (posts: readonly NewsPost[]) => {
        const out = new Map<string, NewsPicture>();
        if (options.files === undefined) return out;
        for (const id of new Set(posts.flatMap((p) => p.mediaId ?? []))) {
          const image = await readPublicSiteMedia(
            options.db,
            at.organizationId,
            at.siteId,
            id,
            timeLimit,
          );
          if (image === undefined || !imageServed(image)) continue;
          out.set(id, {
            src: `/site/media/${id}?v=${String(image.version)}`,
            alt: image.description,
            width: image.width,
            height: image.height,
          });
        }
        return out;
      };
      switch (address.kind) {
        case "news": {
          const list = await readPublicNews(
            options.db,
            at.organizationId,
            at.siteId,
            address.page,
            timeLimit,
          );
          if (list === undefined) return undefined;
          if (address.page > 1 && list.posts.length === 0) return undefined;
          const posts = list.posts.flatMap((doc) => {
            const post = validateNewsPost(doc);
            return post.ok ? [post.value] : [];
          });
          return newsListPage(
            look,
            { posts, page: address.page, more: list.more },
            await picturesOf(posts),
          );
        }
        case "post": {
          const doc = await readPublicNewsPost(
            options.db,
            at.organizationId,
            at.siteId,
            address.slug,
            timeLimit,
          );
          const post = doc === undefined ? undefined : validateNewsPost(doc);
          return post?.ok === true && post.value.slug === address.slug
            ? newsPostPage(
                look,
                post.value,
                (await picturesOf([post.value])).get(post.value.mediaId ?? ""),
              )
            : undefined;
        }
        case "events": {
          const list = await readPublicEvents(
            options.db,
            at.organizationId,
            at.siteId,
            new Date(now()),
            address.page,
            timeLimit,
          );
          if (list === undefined) return undefined;
          if (address.page > 1 && list.events.length === 0) return undefined;
          const events = list.events.flatMap(({ id, document }) => {
            const event = validateSiteEvent(document);
            return event.ok ? [{ id, event: event.value }] : [];
          });
          return eventsListPage(look, {
            events,
            page: address.page,
            more: list.more,
            timeZone: list.timeZone,
          });
        }
        case "event": {
          const found = await readPublicEvent(
            options.db,
            at.organizationId,
            at.siteId,
            address.id,
            timeLimit,
          );
          const event = found === undefined ? undefined : validateSiteEvent(found.document);
          return found !== undefined && event?.ok === true
            ? eventPage(look, event.value, found.timeZone)
            : undefined;
        }
      }
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNews",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /** The site's live page at `address`; "unavailable" when it can't be read now. */
  const readPage = (site: PublicSite, address: string) =>
    readPageBy(site, () =>
      readPublicSitePage(options.db, site.organizationId, site.siteId, address, timeLimit),
    );

  /** A page of the exhibit an open preview link shows (T-207l), its main page without an address. */
  const readPreview = async (site: PublicSite, secret: string, address?: string) => {
    const { previewSecretHash, readPreviewBorrowed, readPreviewPage } =
      await import("@oculus/db/on-demand");
    const hash = previewSecretHash(secret);
    if (hash === undefined) return undefined;
    const { organizationId: org, siteId } = site;
    return readPageBy(
      site,
      () => readPreviewPage(options.db, org, siteId, hash, address, timeLimit),
      (ids) => readPreviewBorrowed(options.db, org, siteId, hash, ids, timeLimit),
    );
  };

  /** Which of these records an exhibit shows from another site: a live one, or a preview link's. */
  const borrowedFrom = async (
    site: PublicSite,
    ids: readonly string[],
  ): Promise<Readonly<Record<string, string>>> => {
    const { organizationId: org, siteId } = site;
    const secret = previewAsked();
    if (secret === undefined) return readBorrowedRecords(options.db, org, siteId, ids, timeLimit);
    const { previewSecretHash, readPreviewBorrowed } = await import("@oculus/db/on-demand");
    const hash = previewSecretHash(secret) ?? "";
    return readPreviewBorrowed(options.db, org, siteId, hash, ids, timeLimit);
  };

  /** The preview link a request is under, by the address it asked for. */
  const previewAsked = (): string | undefined => previewSecret(visitorRequest()?.touch);

  const readPageBy = async <T extends PublicSitePage>(
    site: PublicSite,
    read: () => Promise<T | undefined>,
    borrowed = (ids: readonly string[]) =>
      readBorrowedRecords(options.db, site.organizationId, site.siteId, ids, timeLimit),
  ): Promise<T | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      const found = await read();
      if (found === undefined) return found;
      await readyPage(found);
      if (found.exhibit !== undefined) {
        // An exhibit's items from the organization's other sites (T-207j).
        const ids = [...recordsNamed([found.page, found.globals])].filter(
          (id) => !found.publicRecords.includes(id),
        );
        const homes = await borrowed(ids);
        if (Object.keys(homes).length > 0)
          elsewhereRead.set(found, await (await elsewhere()).shownFrom(site, homes, ids));
      }
      return found;
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicSitePage",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /** One of the site's published exhibits; undefined for any other; "unavailable" when it can't be read now. */
  const readExhibitOf = async (
    site: PublicSite,
    exhibitId: string,
  ): Promise<PublicExhibit | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      const own = await readPublicExhibit(
        options.db,
        site.organizationId,
        site.siteId,
        exhibitId,
        timeLimit,
      );
      if (own !== undefined) await readyExhibit(own);
      return own;
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicExhibit",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /** Where these of the site's live pages are, by ID; "unavailable" when they can't be read now. */
  const pagesNamed = async (
    site: PublicSite,
    ids: readonly string[],
  ): Promise<Readonly<Record<string, string>> | "unavailable"> => {
    if (ids.length === 0) return {};
    if (!slots.take()) return "unavailable";
    try {
      return await readPublicPageAddresses(
        options.db,
        site.organizationId,
        site.siteId,
        ids,
        timeLimit,
      );
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicPageAddresses",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /** Some of the site's live pages by address, and how many it has, for its sitemap. */
  const listedPages = async (site: PublicSite, offset: number, limit: number) => {
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const range = { offset, limit };
      return await listPublicPages(options.db, site.organizationId, site.siteId, range, timeLimit);
    } catch (error) {
      log({
        event: "service_error",
        operation: "listPublicPages",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      throw new Refusal(503, "unavailable");
    } finally {
      slots.give();
    }
  };

  /** Where the site's live page of this ID is; undefined when there is none. */
  const addressOfPage = async (site: PublicSite, id: string): Promise<string | undefined> => {
    if (!isRecordId(id)) return undefined;
    const addresses = await pagesNamed(site, [id]);
    if (addresses === "unavailable") throw new Refusal(503, "unavailable");
    return addresses[id];
  };

  /** Where the site's old link `path` now goes; "unavailable" when it can't be read now. */
  const readRedirect = async (
    site: PublicSite,
    path: string,
  ): Promise<{ readonly to: string } | undefined | "unavailable"> => {
    if (!slots.take()) return "unavailable";
    try {
      const to = await readPublicSiteRedirect(
        options.db,
        site.organizationId,
        site.siteId,
        path,
        timeLimit,
      );
      return to === undefined ? undefined : { to };
    } catch (error) {
      log({
        event: "service_error",
        operation: "readPublicSiteRedirect",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  };

  /**
   * The site's redirect for the request's path (T-088a, D-167), whatever
   * the request accepts: a redirect reply, `undefined` when there's none,
   * "unavailable" when it can't be read now. A stored target core no
   * longer accepts is never sent.
   */
  const redirectFor = async (
    site: PublicSite,
    url: string | undefined,
  ): Promise<PageReply | undefined | "unavailable"> => {
    const path = url === undefined ? undefined : redirectFromPath(url);
    if (path === undefined || path === "/") return undefined;
    const found = await readRedirect(site, path);
    if (found === undefined || found === "unavailable") return found;
    return redirectTarget(found.to) === found.to ? redirectReply(found.to) : undefined;
  };

  const siteOf = (request: OculusRequest): PublicSite => {
    const origin = originOf(request);
    const site = origin === undefined ? undefined : byOrigin.get(origin);
    if (site === undefined) throw new Refusal(404, "not_found");
    if (!limiter.take(clientKey(request.ip), "public")) throw new Refusal(429, "rate_limited");
    return site;
  };

  /** The click map's site, for someone with the edit bar's cookie who may change the design (T-203). */
  const mapStart = (
    request: OculusRequest,
  ): { readonly site: PublicSite; readonly db: Database } => {
    const site = siteOf(request);
    const may = editor?.passes.barShown(request.cookies[OCULUS_COOKIES.editor], site.siteId);
    if (may?.design !== true || options.accessDb === undefined) {
      throw new Refusal(404, "not_found");
    }
    return { site, db: options.accessDb };
  };

  /**
   * What every embed page starts from (T-167, D-493): the site, the embed
   * module, the websites the site lets frame it (none: 404, so embedding
   * is off until a manager lists one) and the parts of its look the frame
   * uses.
   */
  const embedStart = async (request: OculusRequest) => {
    const site = siteOf(request);
    if (!wantsPage(request.headers.accept)) throw new Refusal(404, "not_found");
    const embed = await import("./public-embed.js");
    if (!slots.take()) throw new Refusal(503, "busy");
    let stored: unknown;
    try {
      stored = await embedCache.get(`${site.siteId} origins`, () =>
        readPublicSiteEmbedOrigins(options.db, site.organizationId, site.siteId),
      );
    } catch (error) {
      throw failed("readPublicSiteEmbedOrigins", error);
    } finally {
      slots.give();
    }
    const origins = embed.embedOrigins(stored);
    if (origins.length === 0) throw new Refusal(404, "not_found");
    const kept = await read(site);
    if (kept === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(kept, logoServed(kept), now());
    return {
      site,
      embed,
      origins,
      look: {
        siteName: look.siteName,
        language: look.language,
        stylesheet: `/site.css?v=${siteCssVersion(look)}`,
      },
    };
  };

  /** A card as the embed pages draw it. */
  const embedCardOf = (card: HomeCard) => ({
    id: card.id,
    title: card.title,
    ...(card.type === undefined ? {} : { type: card.type }),
    ...(card.date === undefined ? {} : { date: card.date }),
    ...(card.fileId === undefined ? {} : { fileId: card.fileId }),
    ...(card.pictureOf === undefined ? {} : { pictureOf: card.pictureOf }),
  });

  /**
   * One embed page of cards: the IDs from `list` (a page and one more,
   * kept a minute), each read again through the public reader now, so a
   * record withdrawn since is left out at once.
   */
  const embedCards = async (
    site: PublicSite,
    key: string,
    list: () => Promise<readonly string[]>,
  ) => {
    const { EMBED_PAGE_SIZE } = await import("./public-embed.js");
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const ids = await embedCache.get(`${site.siteId} ${key}`, list);
      const cards = await cardsOf(site, await entriesOf(site, ids.slice(0, EMBED_PAGE_SIZE)));
      return { cards: cards.map(embedCardOf), more: ids.length > EMBED_PAGE_SIZE };
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw failed("embed", error);
    } finally {
      slots.give();
    }
  };

  /** The form page's own wording for a template (T-089): its language's approved wording, else English. */
  const wordsFor = (template: { readonly language: string }): DeedFormWords =>
    deedFormWords(template.language, { drafts: options.deedFormDraftWording === true });

  /**
   * Where a file sent from the form goes (T-067c2c2): the site's offered
   * form, a seal this server made for it (opened at most 24 hours ago; the
   * 15-second wait applies to sending the form, not its files), the file
   * block named, within the per-address limit. A problem as plain words.
   */
  const fileTarget = async (
    request: OculusRequest,
  ): Promise<
    | {
        readonly forms: NonNullable<PublicPageOptions["deedForms"]>;
        readonly store: FileStore;
        readonly context: ServiceContext;
        readonly words: DeedFormWords;
        readonly target: {
          readonly siteId: string;
          readonly templateId: string;
          readonly formKey: string;
          readonly blockId: string;
          readonly link?: string;
        };
      }
    | { readonly status: number; readonly error: string; readonly message: string }
  > => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const store = options.files?.store;
    if (forms === undefined) throw new Refusal(404, "not_found");
    if (linkOf(request) === undefined) {
      const stored = await read(site);
      if (stored === undefined) throw new Refusal(503, "unavailable");
      if (deedHidden(stored, request)) throw new Refusal(404, "not_found");
    }
    const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
    const form = await formOf(forms, context, site, request);
    if (!form.ok) throw new Refusal(404, "not_found");
    // Problems in the form's own language (T-089), by their code.
    const words = wordsFor(form.value.template);
    if (store === undefined) {
      return {
        status: 503,
        error: "files_unavailable",
        message: fileProblemWords(
          words,
          "files_unavailable",
          "Files can't be taken here. Please send them to the organization separately.",
        ),
      };
    }
    const token = request.headers[FORM_SEAL_HEADER];
    const sealed =
      typeof token === "string"
        ? deedSeal.check(
            token,
            {
              siteId: site.siteId,
              templateId: form.value.templateId,
              version: form.value.approvedVersion,
            },
            clock(),
          )
        : "broken";
    if (typeof token !== "string" || (sealed !== "ok" && sealed !== "too_soon")) {
      return {
        status: 403,
        error: "form_expired",
        message: fileProblemWords(
          words,
          "form_expired",
          "This form was opened too long ago. Reload the page and add the files again.",
        ),
      };
    }
    if (
      !(await deedTake(`files:${clientKey(request.ip)}`, DEED_FORM_FILE_SENDS_PER_HOUR, 3_600_000))
    ) {
      return {
        status: 429,
        error: "too_many_files",
        // The address's hourly limit; the service's own `too_many_files` is a form's count.
        message: fileProblemWords(
          words,
          "too_many_sends",
          "Too many files have been sent from here. Please send the rest separately.",
        ),
      };
    }
    return {
      forms,
      store,
      context,
      words,
      target: {
        siteId: site.siteId,
        templateId: form.value.templateId,
        formKey: formKeyOf(token),
        blockId: (request.headers[FILE_BLOCK_HEADER] ?? "").slice(0, 40),
        ...linkPart(request),
      },
    };
  };

  /**
   * The form a request is for: a form the site offers (`/deed-of-gift/:templateId`)
   * or the one a donor's link opens (`/deed-of-gift/link/:token`, T-067d1, D-160).
   */
  const formOf = (
    forms: NonNullable<PublicPageOptions["deedForms"]>,
    context: ServiceContext,
    site: PublicSite,
    request: OculusRequest,
  ) =>
    linkOf(request) === undefined
      ? forms.deedFormForSite(context, site.siteId, request.params.templateId ?? "")
      : forms.deedFormForLink(context, site.siteId, linkOf(request));

  /** Where the form is sent: the address it was opened at. */
  const actionOf = (request: OculusRequest, form: { readonly templateId: string }): string =>
    linkOf(request) === undefined
      ? `/deed-of-gift/${form.templateId}`
      : `/deed-of-gift/link?t=${encodeURIComponent(linkOf(request) ?? "")}${tabletOf(request) ? "&tablet=1" : ""}`;

  /**
   * Whether this is the site's own deed form while the site hides it
   * (T-205a). The link staff gave one donor (T-067d1) still opens: it was
   * never on the site's pages.
   */
  const deedHidden = (stored: PublicSiteLook, request: OculusRequest): boolean =>
    linkOf(request) === undefined && hides(stored, "deed");

  /** The form page (T-067c1); anything not offered is the page-not-found page (D-133). */
  const showDeedForm = async (request: OculusRequest): Promise<unknown> => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(stored, logoServed(stored), clock());
    const form =
      forms === undefined || deedHidden(stored, request)
        ? undefined
        : await formOf(
            forms,
            { organizationId: site.organizationId, actor: DEED_FORM_ACTOR },
            site,
            request,
          );
    // Anything not offered: the page-not-found page (D-133).
    if (!form?.ok) return notFoundPage(look);
    const now = clock();
    const key = {
      siteId: site.siteId,
      templateId: form.value.templateId,
      version: form.value.approvedVersion,
    };
    return deedFormPage(
      look,
      {
        ...form.value,
        seal: deedSeal.seal(key, now),
        action: actionOf(request, form.value),
        words: wordsFor(form.value.template),
      },
      form.value.today,
    );
  };

  /** The form sent: checked, then taken or shown again with its problems (D-150). */
  const takeDeedForm = async (request: OculusRequest): Promise<unknown> => {
    const site = siteOf(request);
    const forms = options.deedForms;
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(stored, logoServed(stored), clock());
    const context = { organizationId: site.organizationId, actor: DEED_FORM_ACTOR };
    const form =
      forms === undefined || deedHidden(stored, request)
        ? undefined
        : await formOf(forms, context, site, request);
    if (forms === undefined || !form?.ok) return notFoundPage(look);
    const body = request.body;
    const fields: Record<string, string> =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    const now = clock();
    const today = form.value.today;
    const key = {
      siteId: site.siteId,
      templateId: form.value.templateId,
      version: form.value.approvedVersion,
    };
    // The seal as sent, when it is good: the page shown again keeps it, so
    // the files held for it (T-067c2c2, D-158) stay with the form.
    const sealed = deedSeal.check(fields.seal, key, now);
    const kept = sealed === "ok" || sealed === "too_soon" ? fields.seal : undefined;
    const words = wordsFor(form.value.template);
    const again = async (problems: Record<string, string[]>, status: 422 | 429 = 422) => {
      const held =
        kept === undefined ? undefined : await forms.heldDeedFormFiles(context, formKeyOf(kept));
      const state: DeedFormState = {
        ...form.value,
        seal: kept ?? deedSeal.seal(key, now),
        fields,
        problems,
        files: held?.ok === true ? held.value : [],
        action: actionOf(request, form.value),
        words,
      };
      return deedFormPage(look, state, today, status);
    };
    // The honeypot: a person never fills it in.
    if ((fields.website ?? "") !== "") {
      return again({ "": [words.notSent] });
    }
    if (sealed === "too_soon") {
      return again({ "": [words.readFirst] });
    }
    if (sealed !== "ok") {
      return again({ "": [words.openedTooLongAgo] });
    }
    if (
      !(await deedTake(
        `client:${clientKey(request.ip)}`,
        DEED_FORM_LIMITS.perAddressPerHour,
        3_600_000,
      )) ||
      !(await deedTake(`site:${site.siteId}`, DEED_FORM_LIMITS.perSitePerDay, 86_400_000))
    ) {
      return again({ "": [words.tooManyForms(form.value.organizationName)] }, 429);
    }
    const result = await forms.submitDeedForm(context, {
      siteId: site.siteId,
      templateId: form.value.templateId,
      answers: answersFromForm(form.value.template, fields),
      ...(kept === undefined ? {} : { formKey: formKeyOf(kept) }),
      ...linkPart(request),
      clientAddress: request.ip,
      userAgent: (request.headers["user-agent"] ?? "").slice(0, 500),
    });
    if (!result.ok) {
      const problems: Record<string, string[]> = {};
      const blocks = form.value.template.sections.flatMap((s) => s.blocks);
      for (const issue of result.issues) {
        const block =
          issue.path[0] === "answers" && typeof issue.path[1] === "string" ? issue.path[1] : "";
        // In the form's own language, by the problem's code (T-089).
        const said = problemWords(
          words,
          issue,
          blocks.find((b) => b.id === block),
        );
        if (!(problems[block] ??= []).includes(said)) problems[block].push(said);
      }
      return again(problems);
    }
    // After the form is stored, off the reply's path: the donor's copy
    // (T-067f4b). Nothing here can change or hold up the reply.
    if (options.deliverDeedCopy !== undefined) {
      const sending = sendDeedCopy(
        forms,
        options.deliverDeedCopy,
        context,
        result.value.id,
        log,
      ).finally(() => deedCopies.delete(sending));
      deedCopies.add(sending);
    }
    if (tabletOf(request)) return deedHandBackPage(look, form.value.organizationName, words);
    return deedReceivedPage(
      look,
      { title: form.value.template.title, organizationName: form.value.organizationName },
      result.value,
      words,
    );
  };

  /** One file sent from the form's script (T-067c2c2, D-158), as JSON. */
  const takeFile = async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
    const sent = await fileTarget(request);
    if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
    const { forms, store, context, target, words } = sent;
    const problem = (status: number, code: string, message: string) =>
      fileProblem(reply, status, code, fileProblemWords(words, code, message));
    const upload = request.upload;
    if (upload === undefined) throw new Refusal(400, "bad_body");
    const declared = upload.declaredBytes;
    if (declared === 0) return problem(400, "empty_file", "The file is empty.");
    const check = await forms.mayAddDeedFormFile(context, target, {
      ...(declared === undefined ? {} : { declaredBytes: declared }),
    });
    if (!check.ok) return serviceProblem(reply, check.issues, words);
    const received = await store.receive(context.organizationId, upload.chunks(), {
      signal: request.signal,
      usedBytes: check.value.usedBytes,
      maxBytes: check.value.maxFileBytes,
    });
    if (!received.ok) {
      switch (received.code) {
        case "empty_file":
          return problem(400, "empty_file", "The file is empty.");
        case "quota_exceeded":
        case "disk_full":
          return problem(
            507,
            "no_room",
            `Files can't be taken now. Please send them to the organization separately.`,
          );
        default:
          return problem(413, "file_too_large", "Each file can be at most 25 MB.");
      }
    }
    const result = await forms.addDeedFormFile(context, target, received.file, {
      name: fileNameOf(request),
      ...(typeof request.headers["x-oculus-file-type"] === "string"
        ? { claimedType: request.headers["x-oculus-file-type"].slice(0, 255) }
        : {}),
      clientAddress: request.ip,
    });
    if (!result.ok) return serviceProblem(reply, result.issues, words);
    reply.status(result.value.created ? 201 : 200);
    const file = result.value.file;
    return { file: { id: file.id, name: file.name, size: file.size } };
  };

  /** One held file taken off before the form is sent. */
  const dropFile = async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
    const sent = await fileTarget(request);
    if ("error" in sent) return fileProblem(reply, sent.status, sent.error, sent.message);
    const result = await sent.forms.removeDeedFormFile(
      sent.context,
      sent.target.formKey,
      request.params.fileId ?? "",
    );
    if (!result.ok) return serviceProblem(reply, result.issues, sent.words);
    return { removed: true };
  };

  const editor = options.editor;

  /** The edit bar's page: a pass that can't be taken (run out, used, another site's). */
  const passRefused = async (site: PublicSite): Promise<PageReply> => {
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(stored, logoServed(stored), now());
    return pageReply(
      403,
      layout(look, {
        title: pt(look.language, "public.link_expired.title"),
        main: html`<h1>${pt(look.language, "public.link_expired.title")}</h1>
          <div class="panel">
            <p>${pt(look.language, "public.link_expired.text")}</p>
            <p><a href="/">${pt(look.language, "public.go_home", { site: look.siteName })}</a></p>
          </div>`,
      }),
    );
  };

  /**
   * A form post on one of the site's live pages (T-088h2, D-173): the
   * honeypot, the seal, the counts, then the service; refused, the page
   * again with what was typed and why; taken, the thank-you page.
   */
  /** What the item message module needs for one request (T-196a); 404 when the form is off. */
  const messageRequest = async (
    request: OculusRequest,
    post: boolean,
  ): Promise<ItemMessageRequest> => {
    const site = siteOf(request);
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(stored, logoServed(stored), now());
    const messages = options.itemMessages;
    const recordId = request.params.recordId ?? "";
    if (messages === undefined || !isRecordId(recordId)) throw new Refusal(404, "not_found");
    const body = request.body;
    const fields: Record<string, string> =
      post && typeof body === "object" && body !== null && !Array.isArray(body)
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    // A multipart post (T-196c2b): its bytes go to the form's module unread.
    const upload = post ? request.upload : undefined;
    const boundary = multipartBoundary(request.headers["content-type"]);
    const store = options.files?.store;
    return {
      site,
      look,
      recordId,
      client: clientKey(request.ip),
      ...(post ? { fields } : {}),
      ...(upload !== undefined && boundary !== undefined
        ? { multipart: { boundary, chunks: () => upload.chunks() } }
        : {}),
      ...(store === undefined ? {} : { store }),
      messages,
      counts: messageCounts,
      ...(options.sharedCounts === undefined ? {} : { shared: options.sharedCounts }),
      now: messageClock(),
      notFound: () => notFoundPage(look),
    };
  };

  /** What the invited description's module needs for one request (T-174); 404 when it is off. */
  const communityRequest = async (
    request: OculusRequest,
    post: boolean,
  ): Promise<CommunityRecordRequest> => {
    const site = siteOf(request);
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const operations = options.communityRecords;
    if (operations === undefined) throw new Refusal(404, "not_found");
    const body = request.body;
    const fields: Record<string, string> =
      post && typeof body === "object" && body !== null && !Array.isArray(body)
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    const token = post ? fields.t : request.query.t;
    return {
      site,
      look: siteLook(stored, logoServed(stored), now()),
      token: typeof token === "string" ? token : "",
      ...(post ? { fields } : {}),
      form: operations.form,
      submit: operations.submit,
    };
  };

  /** What the transcription module needs for one request (T-140c); 404 when it is off. */
  const transcribeRequest = async (
    request: OculusRequest,
    post: boolean,
  ): Promise<TranscribeRequest> => {
    const site = siteOf(request);
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    const look = siteLook(stored, logoServed(stored), now());
    const transcriptions = options.transcriptions;
    const recordId = request.params.recordId ?? "";
    if (transcriptions === undefined || !isRecordId(recordId)) {
      throw new Refusal(404, "not_found");
    }
    const body = request.body;
    const fields: Record<string, string> =
      post && typeof body === "object" && body !== null && !Array.isArray(body)
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    const one = (value: unknown): string | undefined =>
      typeof value === "string" ? value : undefined;
    const file = post ? undefined : one(request.query.file);
    const page = post ? undefined : one(request.query.page);
    return {
      site,
      look,
      recordId,
      ...(file === undefined ? {} : { fileId: file }),
      ...(page === undefined ? {} : { page }),
      client: clientKey(request.ip),
      ...(post ? { fields } : {}),
      transcriptions,
      counts: transcribeCounts,
      ...(options.sharedCounts === undefined ? {} : { shared: options.sharedCounts }),
      now: transcribeClock(),
      notFound: () => notFoundPage(look),
    };
  };

  /** One of the visitors' own pages (T-172c, D-658), by its own module, loaded on first use. */
  const visitorRoute =
    (which: VisitorPage) =>
    async (request: OculusRequest, reply: OculusReply): Promise<PageReply | undefined> => {
      const site = siteOf(request);
      const stored = await read(site);
      if (stored === undefined) throw new Refusal(503, "unavailable");
      const look = siteLook(stored, logoServed(stored), now());
      const accessDb = options.accessDb;
      if (accessDb === undefined || stored.visitorSignIn !== true) return notFoundPage(look);
      const token = request.cookies[OCULUS_COOKIES.visitorSession];
      const providers = options.visitorProviders;
      const address = providers?.addressOf(site.origin);
      return (await import("./visitor-pages.js")).visitorPage(
        {
          ...(providers === undefined || address === undefined
            ? {}
            : {
                providers: {
                  keyring: providers.keyring,
                  address,
                  failed: (code: string) => {
                    log({
                      event: "provider_sign_in_failed",
                      operation: "visitorProviderSignIn",
                      code,
                    });
                  },
                  ...(providers.fetch === undefined ? {} : { fetch: providers.fetch }),
                },
              }),
          site,
          look,
          db: accessDb,
          request,
          reply,
          client: clientKey(request.ip),
          ...(options.deliverVisitorCode === undefined
            ? {}
            : { deliver: options.deliverVisitorCode }),
          counts: visitorCounts,
          ...(options.sharedCounts === undefined ? {} : { shared: options.sharedCounts }),
          recordText: async (id) => {
            if (!slots.take()) throw new Refusal(503, "busy");
            try {
              return await asVisitor(token, () => partText(site, id, look.language));
            } catch (error) {
              throw failed("visitorItems", error);
            } finally {
              slots.give();
            }
          },
          notFound: () => notFoundPage(look),
        },
        which,
      );
    };

  const takeForm = async (request: OculusRequest): Promise<PageReply> => {
    const site = siteOf(request);
    const stored = await read(site);
    if (stored === undefined) throw new Refusal(503, "unavailable");
    let look = siteLook(stored, logoServed(stored));
    const pageId = request.params.pageId ?? "";
    const address = await addressOfPage(site, pageId);
    if (forms === undefined || address === undefined || !isSitePageAddress(address)) {
      return notFoundPage(look);
    }
    const found = await readPage(site, address);
    if (found === "unavailable") throw new Refusal(503, "unavailable");
    const checked = passedPart("page", found?.page);
    const page = checked?.id === pageId ? checked : undefined;
    const block = page === undefined ? undefined : formOfPage(page);
    if (found === undefined || page === undefined || block === undefined) {
      return notFoundPage(look);
    }
    // A form on an exhibit's page answers as the exhibit does (T-207c).
    if (found.exhibit?.own !== undefined) {
      look = (await lookOfExhibit(site, stored, found.exhibit.own)) ?? look;
    }
    const body = request.body;
    const fields: Record<string, string> =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? Object.fromEntries(
            Object.entries(body as Record<string, unknown>).filter(
              (e): e is [string, string] => typeof e[1] === "string",
            ),
          )
        : {};
    const now = formClock();
    const client = `client:${clientKey(request.ip)}`;
    const whole = `site:${site.siteId}`;
    // One-request mode (S-177): counted in the database, as the deed form's
    // limits are (each try counts there), since this process's own counts
    // start empty on every request; otherwise counted here once taken.
    const shared = options.sharedCounts;
    /**
     * A refused post counted for its address (S-412): true while the
     * address is within `refusedPerAddressPerHour`, so the page is drawn
     * again whole; false past it (or when the count can't be kept).
     */
    const refusedCounted = async (): Promise<boolean> => {
      const key = `refused:${client}`;
      const limit = FORM_LIMITS.refusedPerAddressPerHour;
      try {
        if (shared !== undefined)
          return await shared.take("siteFormRefused", key, limit, 3_600_000);
        if (!formCounts.allows(key, limit, 3_600_000)) return false;
        formCounts.count(key);
        return true;
      } catch {
        return false;
      }
    };
    const again = async (
      problems: Record<string, readonly string[]>,
      status: 422 | 429 = 422,
    ): Promise<PageReply> => {
      // Counted first (S-412): past the address's refusals, the page and
      // the form again without the reads of its pictures, media and
      // collections.
      const drawn = await refusedCounted();
      if (drawn && page.address === HOME_PAGE_ADDRESS) await loadArtifactIconDrawings();
      const images = drawn ? await pageImages(site, page, found) : "unavailable";
      // The page's other blocks as a visit draws them (the site's media,
      // T-088e2; the collection and theme blocks, T-085 and T-086).
      const media = drawn ? await pageMedia(site, page, found) : "unavailable";
      const collections = drawn ? await pageCollections(site, page, found, look) : undefined;
      return sitePage(
        look,
        page,
        found,
        images === "unavailable" ? new Map() : images,
        media === "unavailable" ? new Map() : media,
        collections,
        { token: seal.seal(site.siteId, page.id, now), fields, problems },
        drawn ? status : 429,
        closedPopups(request.cookies[OCULUS_COOKIES.popups]),
        site.origin,
      );
    };
    const say = (key: string, values?: Readonly<Record<string, string>>) =>
      pt(look.language, key, values);
    // The honeypot: a person never fills it in.
    if ((fields.website ?? "") !== "") {
      return again({ "": [say("public.form.not_sent")] });
    }
    const token = fields.t;
    const sealed = seal.check(token, site.siteId, page.id, now);
    if (sealed === "spent") return formSentPage(look, page, true);
    if (sealed === "too_soon") {
      return again({ "": [say("public.form.check_first")] });
    }
    if (sealed !== "ok" || token === undefined) {
      return again({
        "": [say("public.form.opened_long_ago")],
      });
    }
    const allowed =
      shared === undefined
        ? formCounts.allows(client, FORM_LIMITS.perAddressPerHour, 3_600_000) &&
          formCounts.allows(whole, FORM_LIMITS.perSitePerDay, 86_400_000)
        : (await shared.take("siteForm", client, FORM_LIMITS.perAddressPerHour, 3_600_000)) &&
          (await shared.take("siteForm", whole, FORM_LIMITS.perSitePerDay, 86_400_000));
    if (!allowed) {
      return again(
        {
          "": [say("public.form.too_many", { site: look.siteName })],
        },
        429,
      );
    }
    const result = await forms.submit(
      { organizationId: site.organizationId, actor: PUBLIC_FORM_ACTOR },
      site.siteId,
      page.id,
      answersFromPost(fields),
      SubmissionSeal.nonceOf(token),
    );
    if (!result.ok) {
      // Spent in the database by another post of this seal (S-399, D-400).
      if (result.issues.some((i) => i.code === "seal_spent")) {
        seal.spend(token, now);
        return formSentPage(look, page, true);
      }
      if (result.issues.some((i) => i.code === "too_many_submissions")) {
        return again(
          {
            "": [say("public.form.site_full", { site: look.siteName })],
          },
          429,
        );
      }
      const problems: Record<string, string[]> = {};
      for (const issue of result.issues) {
        // By the field it concerns; anything else (a field the form hasn't) for the form.
        const field = issue.path[0];
        const about = FORM_FIELDS[block.kind].find((f) => f.key === field);
        (problems[about?.key ?? ""] ??= []).push(
          about === undefined
            ? say("public.form.not_sent")
            : fieldProblem(about, issue, look.language),
        );
      }
      return again(problems);
    }
    // Spent (here too, to answer a repeat without asking) and counted once taken.
    seal.spend(token, now);
    if (shared === undefined) {
      formCounts.count(client);
      formCounts.count(whole);
    }
    return formSentPage(look, page);
  };

  /**
   * What someone who may edit only an exhibit can put in it (T-207f): the
   * records visitors of the site find by these words, each as its own page
   * names it. Undefined when it can't be read now.
   */
  const shownRecords = async (
    siteId: string,
    words: string,
  ): Promise<readonly { readonly recordId: string; readonly title: string }[] | undefined> => {
    const site = options.sites.find((s) => s.siteId === siteId);
    const listDb = options.listDb;
    if (site === undefined || listDb === undefined) return undefined;
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const ids = await searchShownOnSite(listDb, site.organizationId, site.siteId, words, {
        limit: SHOWN_RECORDS,
        offset: 0,
        ...timeLimit,
      });
      const out: { recordId: string; title: string }[] = [];
      for (const id of ids) {
        const entry = await entryOf(site, id);
        if (entry !== undefined) out.push({ recordId: id, title: entry.title });
      }
      return out;
    } finally {
      slots.give();
    }
  };

  /**
   * What an item put on a page says of itself (S-2750): its caption, its
   * source and its entry in the page's sources, all from its public output
   * on this site, or on the organization's other site it is public on.
   */
  const shownSource = async (
    siteId: string,
    recordId: string,
  ): Promise<RecordSource | undefined> => {
    const site = options.sites.find((s) => s.siteId === siteId);
    if (site === undefined || !isRecordId(recordId)) return undefined;
    if (!slots.take()) throw new Refusal(503, "busy");
    try {
      const { recordSource } = await import("./record-source.js");
      const look = await read(site);
      const language = look?.languages?.default;
      const of = async (home: PublicSite, name: string) => {
        const shown = await asAnyone(() => readShown(home, recordId));
        return shown.ok ? recordSource(shown.value, name, language) : undefined;
      };
      const here = await of(site, look?.siteName ?? site.siteName ?? "");
      if (here !== undefined) return here;
      const from = (await (await elsewhere()).one(siteId, recordId))?.from;
      return from === undefined ? undefined : await of(from.site, from.siteName);
    } finally {
      slots.give();
    }
  };

  /** The first picture of a record public on the site, as its card shows it; undefined for none. */
  const shownPicture = async (siteId: string, recordId: string, request: OculusRequest) => {
    const site = options.sites.find((s) => s.siteId === siteId);
    const files = options.files;
    if (site === undefined || files === undefined || !isRecordId(recordId)) return undefined;
    const release = holdImageStream(request);
    try {
      if (!slots.take()) throw new Refusal(503, "busy");
      let file: PublicFile | undefined;
      try {
        [file] = await publicImages(site, recordId, files.scanLimitBytes);
      } finally {
        slots.give();
      }
      if (file === undefined) {
        release();
        return undefined;
      }
      return await sendImage(site, file, files, release, {
        card: true,
        membersOnly: false,
        copied: true,
      });
    } catch (error) {
      release();
      throw error;
    }
  };

  /**
   * One of the site's own pictures by its ID, or its `logo`, as `/site/media/`
   * and `/site/logo` send it (S-1311); undefined where they would answer 404.
   */
  const shownImage = async (siteId: string, wanted: string, request: OculusRequest) => {
    const site = options.sites.find((s) => s.siteId === siteId);
    const files = options.files;
    if (site === undefined || files === undefined) return undefined;
    if (wanted !== "logo" && !isRecordId(wanted)) return undefined;
    const release = holdImageStream(request);
    try {
      if (!slots.take()) throw new Refusal(503, "busy");
      let image: PublicSiteMedia | undefined;
      try {
        if (wanted === "logo") {
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          image = stored.logo !== null && logoServed(stored) ? stored.logo : undefined;
        } else {
          const { organizationId } = site;
          const found = await readPublicSiteMedia(
            options.db,
            organizationId,
            site.siteId,
            wanted,
            timeLimit,
          );
          image = found !== undefined && imageServed(found) ? found : undefined;
        }
      } finally {
        slots.give();
      }
      if (image === undefined) {
        release();
        return undefined;
      }
      const open = await files.store.openContent(site.organizationId, image.sha256, image.size);
      if (open === undefined) throw new Refusal(503, "unavailable");
      return fileReply({
        body: open,
        size: image.size,
        mediaType: image.mediaType,
        fileName: wanted === "logo" ? "logo" : "image",
        disposition: "inline",
        ended: release,
      });
    } catch (error) {
      release();
      throw error;
    }
  };

  /**
   * The page builder's own-widget preview (T-199e): the elements checked by
   * core as a save would be, then the whole public page drawn with them, by
   * the public rules (a record that isn't public shows nothing). Nothing is
   * stored, and a form in it can't be sent (it has no seal).
   */
  const preview: BuilderPreview = async (siteId, input) => {
    const site = options.sites.find((s) => s.siteId === siteId);
    if (site === undefined) return undefined;
    const stored = await read(site);
    if (stored === undefined) return undefined;
    await loadBlueprintEngine();
    const { idsNamed } = await import("@oculus/core/site-checks");
    const blueprint = { v: 1, elements: input.elements };
    // The menus as they are being drafted (T-206c), so a new one can be seen where it is put.
    const named = input.menus === undefined ? {} : await pagesNamed(site, idsNamed(input.menus));
    if (named === "unavailable") return undefined;
    const menus =
      input.menus === undefined
        ? undefined
        : menusOf({
            ...stored,
            menus: input.menus,
            pageAddresses: { ...stored.pageAddresses, ...named },
          });
    // A page of an exhibit has the exhibit's own colours and fonts (T-207h).
    const look = withExhibitLook(
      {
        ...siteLook(stored, logoServed(stored), now()),
        ...input.look,
        ...(menus === undefined ? {} : { menus }),
      },
      input.exhibitLook,
    );
    const { baseSize } = look.text;
    const { origin } = site;
    const aroundCssOf = (its: Look) =>
      input.around === true ? { aroundCss: blueprintEngine().blueprintSiteCss(its).css } : {};
    const lookPart = { colors: look.colors, fonts: look.fonts };
    if (input.exhibit !== undefined) {
      // An exhibit's own header (T-207d), as it would be on the exhibit's pages.
      const { exhibit, address } = input.exhibit;
      const { picture } = exhibit.header ?? {};
      // Its own words, as its row holds them: its pages are rows of their own (T-208b).
      const { id, title, menu, more, look: itsLook } = exhibit;
      const drafted = {
        id,
        title,
        ...(menu === undefined ? {} : { menu }),
        ...(more === undefined ? {} : { more }),
        ...(itsLook === undefined ? {} : { look: itsLook }),
        header:
          input.around === true && exhibit.header !== undefined
            ? exhibit.header
            : { blocks: [], blueprint, ...(picture === undefined ? {} : { picture }) },
      };
      const addresses = await pagesNamed(site, idsNamed(drafted));
      if (addresses === "unavailable") return undefined;
      const own: PublicExhibit = {
        exhibit: drafted,
        passed: new Set(),
        cover: { title, address },
        pageAddresses: { ...addresses, ...input.exhibit.pages },
        publicRecords: [],
      };
      await readyExhibit(own);
      const made = exhibitLook(stored, own);
      if (made === undefined) return "refused";
      const its = asExhibit({ ...siteLook(made, logoServed(made), now()), ...input.look }, own);
      const page = layout(its, { title: "", main: html``, banner: input.around === true });
      const { colors, fonts } = its;
      return {
        html: page.toString(),
        css: siteCss(its),
        look: { colors, fonts },
        baseSize,
        origin,
        ...aroundCssOf(its),
      };
    }
    if (input.part !== "page") {
      const empty = { blocks: [] };
      const draft = { header: empty, footer: empty, [input.part]: { blocks: [], blueprint } };
      await letIn("header_footer", draft, undefined);
      const checked = passedPart("header_footer", draft);
      if (checked === undefined) return "refused";
      const drawn = checked[input.part].blueprint;
      const addresses = await pagesNamed(site, idsNamed(drawn));
      if (addresses === "unavailable") return undefined;
      const own = Object.freeze({
        ...look,
        headerFooter: {
          header: [],
          footer: [],
          built: {
            blueprint: drawn === undefined ? {} : { [input.part]: drawn },
            records: new Set(stored.publicRecords ?? []),
            addresses,
          },
        },
      });
      const page = layout(own, { title: "", main: html``, banner: false });
      return {
        html: page.toString(),
        css: siteCss(own),
        look: lookPart,
        baseSize,
        origin,
      };
    }
    const draft = {
      id: PREVIEW_ID,
      // Never shown: only its widgets are taken from the page.
      title: "1",
      address: "/preview",
      blocks: [],
      blueprint,
    };
    await letIn("page", draft, undefined);
    const page = passedPart("page", draft);
    if (page === undefined) return "refused";
    const globals: Record<string, unknown> = {};
    for (const one of input.globals) {
      await letIn("global", one, undefined);
      const global = passedPart("global", one);
      if (global !== undefined) globals[global.id] = one;
    }
    // Read together (S-1451): this is asked for again as each of Oculus's own elements changes.
    const publicRecords: string[] = (
      await entriesOf(site, [...recordsNamed([page, globals])].slice(0, MAX_PREVIEW_RECORDS))
    ).map((entry) => entry.id);
    const pageAddresses = await pagesNamed(site, idsNamed([page, globals]));
    if (pageAddresses === "unavailable") return undefined;
    let exhibit: PageInExhibit | undefined;
    if (input.mainPageOf !== undefined) {
      const { id, title, pages, parts } = input.mainPageOf;
      exhibit = { exhibit: { id, title, ...parts }, at: 0, of: pages.length - 1, parts: pages };
      await letIn("exhibit", exhibit.exhibit, undefined);
    }
    const found: PublicSitePage = {
      page: draft,
      globals,
      pageAddresses,
      publicRecords,
      ...(exhibit === undefined ? {} : { exhibit }),
    };
    if (input.inExhibit === true) {
      const ids = [...recordsNamed([page, globals])].filter((id) => !publicRecords.includes(id));
      const homes = await (await elsewhere()).homesOf(site, ids);
      elsewhereRead.set(found, await (await elsewhere()).shownFrom(site, homes, ids));
    }
    const images = await pageImages(site, page, found);
    const media = await pageMedia(site, page, found);
    if (images === "unavailable" || media === "unavailable") return undefined;
    const collections = await pageCollections(site, page, found, look);
    const reply = sitePage(
      look,
      page,
      found,
      images,
      media,
      collections,
      { token: "" },
      200,
      new Set(),
      site.origin,
    );
    // Asked with no elements as the page builder opens, for the styles alone:
    // with those of the exhibits' cards on view (S-1320), which it can't load by address.
    const cards =
      input.elements.length > 0 ? "" : (await exhibitCardsOf(site, [EVERY_CARD], {}, look)).css;
    return {
      html: reply.body,
      css: siteCss(look) + cards,
      look: lookPart,
      baseSize,
      origin,
      ...aroundCssOf(look),
    };
  };

  /** An item from another site and its picture there, the first it shows, for the page builder. */
  const elsewhereItem = async (siteId: string, recordId: string) => {
    const item = await (await elsewhere()).one(siteId, recordId);
    if (item === undefined) return undefined;
    const { from, ...offered } = item;
    const [file] =
      options.files === undefined
        ? []
        : await asAnyone(() => publicImages(from.site, recordId, options.files?.scanLimitBytes));
    return { offered, owner: from.site, file };
  };
  const forBuilder: BuilderElsewhere = {
    find: async (siteId, words) => (await elsewhere()).find(siteId, words),
    one: async (siteId, recordId) => {
      const found = await elsewhereItem(siteId, recordId);
      return found === undefined
        ? undefined
        : { ...found.offered, picture: found.file !== undefined };
    },
    picture: async (siteId, recordId) => {
      const { files } = options;
      const found = await elsewhereItem(siteId, recordId);
      if (files === undefined || found?.file === undefined) return undefined;
      return sendImage(found.owner, found.file, files, () => undefined, {
        card: true,
        // Kept by nobody: it answers to whoever may change the design.
        membersOnly: true,
        copied: false,
      });
    },
  };

  return {
    preview,
    shownRecords,
    shownSource,
    shownPicture,
    shownImage,
    elsewhere: forBuilder,
    routes: countedRoutes([
      {
        // The edit bar (T-087a, D-166): a pass from the admin becomes the
        // bar's cookie on this host, then on to the page asked for.
        method: "GET",
        path: "/site/editor",
        handler: async (request, reply) => {
          const site = siteOf(request);
          if (editor === undefined) throw new Refusal(404, "not_found");
          const pass = request.query.pass;
          const may = editor.passes.takePass(pass, site.siteId);
          if (may === undefined) return passRefused(site);
          const to = request.query.to;
          const landing = (typeof to === "string" ? landingPath(to) : undefined) ?? "/";
          reply.setCookie(OCULUS_COOKIES.editor, editor.passes.barCookie(site.siteId, may));
          // A theme to try on (S-2830), signed by the admin for this site; without one, none.
          const tried = may.design
            ? editor.passes.lookTried(request.query.look, site.siteId)
            : undefined;
          if (tried === undefined) {
            if (request.cookies[OCULUS_COOKIES.look] !== undefined) {
              reply.clearCookie(OCULUS_COOKIES.look);
            }
          } else reply.setCookie(OCULUS_COOKIES.look, editor.passes.lookCookie(site.siteId, tried));
          reply.status(303).header("location", landing);
          return {};
        },
      },
      {
        // The same with the pass in the path, and on to the home page: for the
        // desktop launcher, which hands an address to the system (S-907b).
        method: "GET",
        path: "/site/editor/:pass",
        handler: (request, reply) => {
          const site = siteOf(request);
          if (editor === undefined) throw new Refusal(404, "not_found");
          const may = editor.passes.takePass(request.params.pass, site.siteId);
          if (may === undefined) return passRefused(site);
          reply.setCookie(OCULUS_COOKIES.editor, editor.passes.barCookie(site.siteId, may));
          reply.status(303).header("location", "/");
          return {};
        },
      },
      {
        // "Hide this bar": a form post from the bar, back to the home page.
        method: "POST",
        path: "/site/editor/leave",
        form: true,
        handler: (request, reply) => {
          siteOf(request);
          reply.clearCookie(OCULUS_COOKIES.editor);
          if (request.cookies[OCULUS_COOKIES.look] !== undefined) {
            reply.clearCookie(OCULUS_COOKIES.look);
          }
          reply.status(303).header("location", "/");
          return {};
        },
      },
      {
        // "Stop trying it" (S-2830): the site as visitors see it again, the bar still there.
        method: "POST",
        path: "/site/editor/look/leave",
        form: true,
        handler: (request, reply) => {
          siteOf(request);
          reply.clearCookie(OCULUS_COOKIES.look);
          reply.status(303).header("location", "/");
          return {};
        },
      },
      {
        // What search engines are asked (T-088c2, D-169). Asked not to
        // index, pages stay open to crawling so their noindex tag is seen;
        // files, images and manifests, which carry no tag, are closed.
        method: "GET",
        path: "/robots.txt",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          reply.type("text/plain; charset=utf-8");
          return robotsTxt(searchOf(stored), site.origin);
        },
      },
      {
        // The site's sitemap (T-088c4a, D-169): none while it asks not to be indexed.
        method: "GET",
        path: "/sitemap.txt",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (searchOf(stored).indexing === "ask_not") throw new Refusal(404, "not_found");
          // Its records (S-440): what Browse lists, kept in the database by
          // the background pass (so one-request mode has them too), each
          // still public now; the background count's in-process list only
          // where there is no listing connection.
          let records: readonly string[];
          const listDb = options.listDb;
          const listed = await listedPages(site, 0, MAX_SITEMAP_URLS);
          const own = 1 + listed.count;
          if (listDb !== undefined) {
            if (!slots.take()) throw new Refusal(503, "busy");
            try {
              // Too many for one file: the text format has no index, so the
              // XML one takes over (S-440c).
              const counts = await countSitemapRecords(listDb, site.organizationId, site.siteId, {
                ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
              });
              if (own + sumOf(counts) > sitemapWhole) return redirectReply("/sitemap.xml");
              records = await listSitemapRecords(listDb, site.organizationId, site.siteId, {
                ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
              });
            } catch (error) {
              log({
                event: "service_error",
                operation: "sitemapRecords",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
              throw new Refusal(503, "unavailable");
            } finally {
              slots.give();
            }
          } else {
            records = options.shownRecords?.(site.origin) ?? [];
            if (own + records.length > sitemapWhole) return redirectReply("/sitemap.xml");
          }
          // S-440b: the web server may keep it with the cards (taken away
          // with them by any change, and by the cron run within the hour),
          // only for a site open to everyone, as a card (S-258).
          if (
            options.cardCopies === true &&
            (options.accessDb === undefined ||
              (await readPublicAccess(options.accessDb, site.organizationId, site.siteId)
                .then((a) => a?.effective === "open")
                .catch(() => false)))
          ) {
            reply.header("x-oculus-card-copy", "1");
          }
          reply.type("text/plain; charset=utf-8");
          return sitemapText(
            site.origin,
            listed.pages.map((p) => p.address),
            records,
          );
        },
      },
      {
        // The site's XML sitemap (S-440d, D-564): the same addresses, each
        // with the day its public page last changed, as the background pass
        // stored it (day only, in the organization's time zone). The same
        // rules as /sitemap.txt; robots.txt names this one. Past one file's
        // 50,000 addresses it is the index of its parts instead (S-440c):
        // `?part=1` the site's pages (and as many after it as
        // they need, T-208b), the others its records by ID. An
        // address with a part there isn't is not found, so only as many
        // parts as there are can ever be asked for or kept.
        method: "GET",
        path: "/sitemap.xml",
        handler: async (request) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (searchOf(stored).indexing === "ask_not") throw new Refusal(404, "not_found");
          const asked = request.query.part;
          if (
            asked !== undefined &&
            !(typeof asked === "string" && /^[1-9][0-9]{0,3}$/.test(asked))
          ) {
            throw new Refusal(404, "not_found");
          }
          const part = asked === undefined ? undefined : Number(asked);
          // Its pages too, past what one part holds (T-208b): this part's, or all for one file.
          const listed = await listedPages(
            site,
            part === undefined ? 0 : (part - 1) * sitemapPart,
            part === undefined ? MAX_SITEMAP_URLS : sitemapPart,
          );
          const own = 1 + listed.count;
          const pageParts = Math.max(1, Math.ceil(listed.count / sitemapPart));
          const pagesPart = part !== undefined && part <= pageParts;
          let records: readonly { readonly id: string; readonly day?: string | null }[] = [];
          let pageDays: Readonly<Record<string, string>> = {};
          /** The part's records, or how many parts there are: only on a site too big for one file. */
          let range: SitemapRange | undefined;
          let index: number | undefined;
          const place = (counts: ReadonlyMap<string, number>): void => {
            if (own + sumOf(counts) <= sitemapWhole) {
              if (part !== undefined) throw new Refusal(404, "not_found");
              return;
            }
            const parts = sitemapParts(counts, sitemapPart);
            if (part === undefined) index = parts.length + pageParts;
            else if (!pagesPart) {
              range = parts[part - pageParts - 1];
              if (range === undefined) throw new Refusal(404, "not_found");
            }
          };
          const listDb = options.listDb;
          if (listDb !== undefined) {
            if (!slots.take()) throw new Refusal(503, "busy");
            try {
              const timeLimit =
                options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };
              place(await countSitemapRecords(listDb, site.organizationId, site.siteId, timeLimit));
              if (index === undefined) {
                const listedDays = await listSitemapDays(listDb, site.organizationId, site.siteId, {
                  ...timeLimit,
                  // The pages' own part lists no record: one is the least that can be asked for.
                  ...(pagesPart ? { limit: 1 } : {}),
                  ...(range === undefined ? {} : { range }),
                });
                records = pagesPart ? [] : listedDays.records;
                pageDays = listedDays.pageDays;
              }
            } catch (error) {
              if (error instanceof Refusal) throw error;
              log({
                event: "service_error",
                operation: "sitemapRecords",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
              throw new Refusal(503, "unavailable");
            } finally {
              slots.give();
            }
          } else {
            const shown = options.shownRecords?.(site.origin) ?? [];
            const counts = new Map<string, number>();
            for (const id of shown) {
              counts.set(id.slice(0, 3), (counts.get(id.slice(0, 3)) ?? 0) + 1);
            }
            place(counts);
            const { from, to } = range ?? { from: "000", to: "fff" };
            records = pagesPart
              ? []
              : shown
                  .filter((id) => id.slice(0, 3) >= from && id.slice(0, 3) <= to)
                  .map((id) => ({ id }));
          }
          const cardCopy =
            options.cardCopies === true &&
            (options.accessDb === undefined ||
              (await readPublicAccess(options.accessDb, site.organizationId, site.siteId)
                .then((a) => a?.effective === "open")
                .catch(() => false)));
          const pages = listed.pages.map(({ id, address }) => ({
            address,
            day: Object.hasOwn(pageDays, id) ? pageDays[id] : undefined,
          }));
          const xml =
            index !== undefined
              ? sitemapIndexXml(site.origin, index)
              : range !== undefined
                ? sitemapXml(site.origin, [], records, true)
                : sitemapXml(site.origin, pages, records, part !== undefined && part > 1);
          return sitemapXmlReply(xml, { cardCopy });
        },
      },
      {
        // A form on one of the site's pages (T-088h2, D-173).
        method: "POST",
        path: "/site/forms/:pageId",
        form: true,
        handler: (request) => takeForm(request),
      },
      // "Do you know more about this item? · Report a problem" (T-196a): the
      // form for a record public on the site, drawn and taken by its own
      // module, loaded on first use.
      {
        method: "GET",
        path: "/site/messages/:recordId",
        handler: async (request) => {
          const r = await messageRequest(request, false);
          return (await import("./item-message-page.js")).showItemMessage(r);
        },
      },
      {
        method: "POST",
        path: "/site/messages/:recordId",
        form: true,
        // A photo or document with the message (T-196c2b): a multipart post,
        // streamed to the form's module; its form posts as before.
        formFiles: true,
        upload: { maxBytes: MESSAGE_POST_MAX_BYTES },
        handler: async (request) => {
          const r = await messageRequest(request, true);
          return (await import("./item-message-page.js")).takeItemMessage(r);
        },
      },
      // An invited community's own description of an item (T-174, D-661),
      // opened from its one-time link, by its own module, loaded on first use.
      {
        method: "GET",
        path: "/site/community-record",
        handler: async (request) => {
          const r = await communityRequest(request, false);
          return (await import("./community-record-page.js")).showCommunityRecordForm(r);
        },
      },
      {
        method: "POST",
        path: "/site/community-record",
        form: true,
        handler: async (request) => {
          const r = await communityRequest(request, true);
          return (await import("./community-record-page.js")).takeCommunityRecord(r);
        },
      },
      // Visitors' sign-in, their groups and what those let them see (T-172c, D-658).
      ...VISITOR_ROUTES.map(([method, path, which]): OculusRoute => ({
        method,
        path,
        ...(method === "POST" ? { form: true, credentials: true } : {}),
        handler: visitorRoute(which),
      })),
      // Volunteer transcription (T-140c, D-606): an open record's pages and
      // the form, drawn and taken by their own module, loaded on first use.
      {
        method: "GET",
        path: "/site/transcribe/:recordId",
        handler: async (request) => {
          const r = await transcribeRequest(request, false);
          return (await import("./transcribe-page.js")).showTranscribe(r);
        },
      },
      {
        method: "POST",
        path: "/site/transcribe/:recordId",
        form: true,
        handler: async (request) => {
          const r = await transcribeRequest(request, true);
          return (await import("./transcribe-page.js")).takeTranscribe(r);
        },
      },
      {
        method: "GET",
        path: "/site/volunteers",
        handler: async (request) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = siteLook(stored, logoServed(stored), now());
          const transcriptions = options.transcriptions;
          if (transcriptions === undefined) return notFoundPage(look);
          return (await import("./transcribe-page.js")).showVolunteers({
            site,
            look,
            credits: transcriptions.credits,
          });
        },
      },
      // The Oculus icon (T-109, D-219): fixed files from memory, the same for every site.
      ...Object.entries(PUBLIC_ICON_FILES).map(([name, type]): OculusRoute => ({
        method: "GET",
        path: `/${name}`,
        handler: (request) => {
          siteOf(request);
          const body = icons.get(name);
          if (body === undefined) throw new Refusal(404, "not_found");
          return fileReply({
            body,
            size: body.byteLength,
            mediaType: type,
            fileName: name,
            disposition: "inline",
            ownAsset: true,
          });
        },
      })),
      {
        // An artifact icon (T-124, D-237): fixed drawings from @oculus/core,
        // by exact id, the same for every site; the browse tiles show them.
        method: "GET",
        path: "/site/artifact-icons/:file",
        handler: async (request) => {
          siteOf(request);
          const file = request.params.file ?? "";
          const id = file.endsWith(".svg") ? file.slice(0, -4) : "";
          if (!isArtifactIconId(id)) throw new Refusal(404, "not_found");
          await loadArtifactIconDrawings();
          const body = Buffer.from(artifactIconSvg(id, 64), "utf8");
          return fileReply({
            body,
            size: body.byteLength,
            mediaType: "image/svg+xml",
            fileName: file,
            disposition: "inline",
            ownAsset: true,
          });
        },
      },
      {
        // A builder page's stylesheet (T-131d, D-247): written from the live
        // page's checked layout and the site's theme, never from a draft.
        method: "GET",
        path: `${PAGE_STYLES_PATH}/:file`,
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const file = request.params.file ?? "";
          const pageId = file.endsWith(".css") ? file.slice(0, -4) : "";
          // Under a preview link, one of its exhibit's pages as drafted (T-207l).
          const secret = previewAsked();
          const cover = secret === undefined ? undefined : await readPreview(site, secret);
          if (cover === "unavailable") throw new Refusal(503, "unavailable");
          const address =
            secret === undefined
              ? await addressOfPage(site, pageId)
              : cover?.exhibit?.parts.find((p) => p.id === pageId)?.address;
          if (address === undefined || !isSitePageAddress(address)) {
            throw new Refusal(404, "not_found");
          }
          const found =
            secret === undefined
              ? await readPage(site, address)
              : await readPreview(site, secret, address);
          if (found === "unavailable") throw new Refusal(503, "unavailable");
          const checked = passedPart("page", found?.page);
          if (found !== undefined && checked?.id === pageId && checked.blueprint !== undefined) {
            // Its background pictures only as the page itself may show them now.
            const images = await pageImages(site, checked, found);
            const media = await pageMedia(site, checked, found);
            if (images === "unavailable" || media === "unavailable") {
              throw new Refusal(503, "unavailable");
            }
            const records = recordsOf(found);
            reply.type("text/css; charset=utf-8");
            return blueprintEngine().blueprintPageCss(checked.blueprint.elements, {
              href: (l) => hrefOf(l, records, found.pageAddresses),
              images,
              media,
              records,
            });
          }
          const layoutOf = checked?.id === pageId ? checked.layout : undefined;
          if (layoutOf === undefined) throw new Refusal(404, "not_found");
          reply.type("text/css; charset=utf-8");
          const own = found?.exhibit?.own;
          const its = own === undefined ? undefined : await lookOfExhibit(site, stored, own);
          return pageStyles(layoutOf, its ?? siteLook(stored, logoServed(stored), now())).css;
        },
      },
      {
        // The stylesheets of a published exhibit with its own header (T-207c): never one nobody published.
        method: "GET",
        path: `${EXHIBIT_STYLES_PATH}/:file`,
        handler: async (request, reply) => {
          const site = siteOf(request);
          const named = /^([0-9a-f-]{36})(-blueprint|-card)?\.css$/.exec(request.params.file ?? "");
          if (named === null) throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const secret = previewAsked();
          const cover = secret === undefined ? undefined : await readPreview(site, secret);
          if (cover === "unavailable") throw new Refusal(503, "unavailable");
          const own =
            secret === undefined ? await readExhibitOf(site, named[1] ?? "") : cover?.exhibit?.own;
          if (own === "unavailable") throw new Refusal(503, "unavailable");
          if (named[2] === "-card") {
            // Its card's own colours and fonts (S-1320), wherever on the site the card is shown.
            const its = own === undefined ? undefined : passedPart("exhibit", own.exhibit);
            const base = siteLook(stored, logoServed(stored), now());
            const drawn = withExhibitLook(base, its?.look);
            if (its === undefined || drawn === base) throw new Refusal(404, "not_found");
            reply.type("text/css; charset=utf-8");
            return (await loadExhibitCards()).cardCss(its.id, drawn);
          }
          const look = own === undefined ? undefined : await lookOfExhibit(site, stored, own);
          if (look?.exhibit === undefined || look.exhibit.id !== named[1]) {
            throw new Refusal(404, "not_found");
          }
          if (named[2] !== undefined) await loadBlueprintEngine();
          reply.type("text/css; charset=utf-8");
          return named[2] === undefined
            ? siteCss(look)
            : blueprintEngine().blueprintSiteCss(look).css;
        },
      },
      {
        // The page builder's widgets' stylesheet, with the theme and a built header and footer (T-199e).
        method: "GET",
        path: "/site/blueprint.css",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          await loadBlueprintEngine();
          const { css, version } = blueprintEngine().blueprintSiteCss(
            siteLook(stored, logoServed(stored), now()),
          );
          // S-1290: the web server may keep it at this version, by the cards' rules.
          if (
            request.query.v === version &&
            options.cardCopies === true &&
            (options.accessDb === undefined ||
              (await readPublicAccess(options.accessDb, site.organizationId, site.siteId)
                .then((a) => a?.effective === "open")
                .catch(() => false)))
          ) {
            reply.header("x-oculus-card-copy", "1");
          }
          reply.type("text/css; charset=utf-8");
          return css;
        },
      },
      {
        // The widgets' shapes and divider patterns (T-199e): an exact name from core's list.
        method: "GET",
        path: "/site/blueprint/:file",
        handler: async (request) => {
          siteOf(request);
          await loadBlueprintEngine();
          const file = request.params.file ?? "";
          const drawing = blueprintEngine().blueprintAsset(file);
          if (drawing === undefined) throw new Refusal(404, "not_found");
          const body = Buffer.from(drawing, "utf8");
          return fileReply({
            body,
            size: body.byteLength,
            mediaType: "image/svg+xml",
            fileName: file,
            disposition: "inline",
            ownAsset: true,
          });
        },
      },
      {
        method: "GET",
        path: "/site.css",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          reply.type("text/css; charset=utf-8");
          return siteCss(siteLook(stored, logoServed(stored), now()));
        },
      },
      {
        // The site's records, newest change first (T-080d1): a page only.
        // A bundled font (T-081b): an exact name from the table, from memory.
        method: "GET",
        path: "/site/fonts/:file",
        handler: (request) => {
          siteOf(request);
          const name = request.params.file ?? "";
          const body = FONT_FILE_NAMES.includes(name) ? fonts.get(name) : undefined;
          if (body === undefined) throw new Refusal(404, "not_found");
          return fileReply({
            body,
            size: body.byteLength,
            mediaType: "font/woff2",
            fileName: name,
            disposition: "inline",
          });
        },
      },
      ...LISTINGS.map((path): OculusRoute => ({
        method: "GET",
        path,
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          // Old "More records" links (before S-193) go back to the first page.
          const raw = request.query.before;
          const rawPage = request.query.page;
          if (Array.isArray(raw) || Array.isArray(rawPage)) throw new Refusal(404, "not_found");
          if (raw !== undefined) {
            if (parseBrowsePoint(typeof raw === "string" ? raw : undefined) === "bad") {
              throw new Refusal(404, "not_found");
            }
            return redirectReply(path);
          }
          const page = parseBrowsePage(typeof rawPage === "string" ? rawPage : undefined);
          if (page === "bad") throw new Refusal(404, "not_found");
          if (path === "/places" && request.query.view !== undefined) {
            return yearMapPage(site, request.query);
          }
          if (path !== "/browse") return namesListed(site, path, request.query);
          // Browse's filters (S-1060), loaded with the first Browse page.
          const narrowing = await import("./public-browse-filters.js");
          const chosen = narrowing.askedFilters(request.query);
          if (chosen === "bad") throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (!slots.take()) throw new Refusal(503, "busy");
          const cards: HomeCard[] = [];
          let pages: number;
          let choices: BrowseFound | undefined;
          try {
            const narrowed = hasFilters(chosen);
            const { browseFiltered } = await import("@oculus/db/browse-filters");
            try {
              choices = await browseFiltered(listDb, site.organizationId, site.siteId, chosen, {
                offset: (page - 1) * BROWSE_PAGE_SIZE,
                limit: narrowed ? BROWSE_PAGE_SIZE : 0,
                timeLimitMs: options.timeLimitMs ?? 5_000,
              });
            } catch (error) {
              if (narrowed) throw error;
              // Browse without its filters rather than no page; and no copy of it is kept.
              failed("browseFilters", error);
            }
            const filtered = narrowed ? choices : undefined;
            const reads = async (db: Queryable) => {
              if (filtered !== undefined) {
                return {
                  lastPage: Math.min(
                    MAX_BROWSE_PAGE,
                    Math.max(1, Math.ceil(filtered.total / BROWSE_PAGE_SIZE)),
                  ),
                  found: filtered.ids.map((id) => ({ id })),
                };
              }
              const total = await countShownOnSite(db, site.organizationId, site.siteId, {
                skipScans: true,
                items: true,
              });
              const lastPage = Math.min(
                MAX_BROWSE_PAGE,
                Math.max(1, Math.ceil(total / BROWSE_PAGE_SIZE)),
              );
              // Listed a page at a time, then each read as its own page reads
              // it: a record that stopped being public since the last pass is
              // left out. Each card gets the record's main photo (S-193).
              const found =
                page <= lastPage
                  ? await listShownOnSite(db, site.organizationId, site.siteId, {
                      offset: (page - 1) * BROWSE_PAGE_SIZE,
                      limit: BROWSE_PAGE_SIZE,
                      skipScans: true,
                      items: true,
                    })
                  : [];
              return { lastPage, found };
            };
            // Under a time limit (S-396): items are told from the other kinds by
            // walking the stamps, and a read that overruns answers "busy".
            const read1 = await listDb.transaction(async (tx) => {
              await tx.execute(
                sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
              );
              return reads(tx);
            });
            pages = read1.lastPage;
            const shown = read1.found;
            if (page <= pages) {
              // Read together (S-1421), and the page's placeholders in one read (S-416).
              const entries = await entriesOf(
                site,
                shown.map((candidate) => candidate.id),
                filtered === undefined ? undefined : (dc) => narrowing.stillHas(chosen, dc),
              );
              cards.push(...(await withPlaceholders(site, await cardsOf(site, entries))));
            }
          } catch (error) {
            throw failed("browse", error);
          } finally {
            slots.give();
          }
          if (page > pages) throw new Refusal(404, "not_found");
          const look = siteLook(stored, logoServed(stored), now());
          return browsePage(look, cards, page, pages, {
            // Nothing on the page can be read: no value or count is told (S-203).
            filters: narrowing.browseFilters(
              chosen,
              cards.length === 0 ? undefined : choices,
              look.language,
            ),
            words: narrowing.filterWords(chosen, look.language),
            href: (n) => narrowing.browseHref(chosen, n),
          });
        },
      })),
      {
        // The site's collections (S-2930): its own live page of them when it
        // has one, and never both.
        method: "GET",
        path: "/collections",
        handler: async (request) => {
          const site = siteOf(request);
          const { listDb } = options;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          const { answerCollections, askedCollections } =
            await import("./public-collections-page.js");
          const asked = askedCollections(request.query);
          if (asked === "bad") throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (!slots.take()) throw new Refusal(503, "busy");
          try {
            const own = standardPage("collections")?.address ?? "";
            const { organizationId, siteId } = site;
            if (
              (await readPublicSitePage(options.db, organizationId, siteId, own, timeLimit)) !==
              undefined
            ) {
              // For now: that page may be taken down one day.
              return redirectReply(own, 302);
            }
            return await answerCollections(
              { listDb, ...listReads },
              site,
              siteLook(stored, logoServed(stored), now()),
              asked,
            );
          } catch (error) {
            if (error instanceof Refusal) throw error;
            throw failed("collections", error);
          } finally {
            slots.give();
          }
        },
      },
      {
        // A site's library books (T-149e2): by title with where to find each,
        // and a search by title or call number. Drawn by its own module,
        // loaded on first use.
        method: "GET",
        path: "/books",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          const rawPage = request.query.page;
          const rawQ = request.query.q;
          if (Array.isArray(rawPage) || Array.isArray(rawQ)) throw new Refusal(404, "not_found");
          const page = parseBrowsePage(typeof rawPage === "string" ? rawPage : undefined);
          const q = typeof rawQ === "string" ? rawQ.normalize("NFC").trim() : "";
          if (
            page === "bad" ||
            (q !== "" && page !== 1) ||
            q.length > MAX_BOOK_SEARCH ||
            // eslint-disable-next-line no-control-regex
            /[\u0000-\u001f\u007f]/.test(q)
          ) {
            throw new Refusal(404, "not_found");
          }
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (hides(stored, "books")) {
            return notFoundPage(siteLook(stored, logoServed(stored), now()));
          }
          if (!slots.take()) throw new Refusal(503, "busy");
          const { bookMatches, booksPage } = await import("./public-books.js");
          const books: ShownBook[] = [];
          let pages = 1;
          let more = false;
          try {
            // Candidates under the public read time limit, then each read
            // through the public reader: only its public output is shown, and
            // a search keeps only books whose public title or call number
            // matches (a staff-only call number never finds a book).
            const found = await listDb.transaction(async (tx) => {
              await tx.execute(
                sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
              );
              if (q !== "") {
                return listShownBooks(tx, site.organizationId, site.siteId, { limit: 100, q });
              }
              const total = await countShownBooks(tx, site.organizationId, site.siteId);
              pages = Math.min(MAX_BROWSE_PAGE, Math.max(1, Math.ceil(total / BROWSE_PAGE_SIZE)));
              return page <= pages
                ? listShownBooks(tx, site.organizationId, site.siteId, {
                    offset: (page - 1) * BROWSE_PAGE_SIZE,
                    limit: BROWSE_PAGE_SIZE,
                  })
                : [];
            });
            for (const candidate of found) {
              if (!isRecordId(candidate.id)) continue;
              const result = await readShown(site, candidate.id);
              if (!result.ok) continue;
              const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
              const creator = dc.creator?.[0];
              const date = dc.date?.[0];
              const book = {
                id: candidate.id,
                title: dc.title?.[0] ?? "Untitled",
                ...(creator === undefined ? {} : { creator }),
                ...(date === undefined ? {} : { date }),
                ...(result.value.bookPlace === undefined ? {} : { place: result.value.bookPlace }),
              };
              if (q !== "" && !bookMatches(book, q)) continue;
              if (q !== "" && books.length >= BROWSE_PAGE_SIZE * 2) {
                more = true;
                break;
              }
              books.push(book);
            }
          } catch (error) {
            throw failed("browse", error);
          } finally {
            slots.give();
          }
          if (page > pages) throw new Refusal(404, "not_found");
          return booksPage(siteLook(stored, logoServed(stored), now()), books, {
            page,
            pages,
            q,
            more,
          });
        },
      },
      {
        // A site's dictionary (T-175b): its dictionary entries A to Z, by
        // language, with a recording of their own played on the page, and
        // the word lists that hold them. Drawn by its own module, loaded on
        // first use.
        method: "GET",
        path: "/dictionary",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined || !wantsPage(request.headers.accept)) {
            throw new Refusal(404, "not_found");
          }
          const rawPage = request.query.page;
          const rawLetter = request.query.letter;
          if (Array.isArray(rawPage) || Array.isArray(rawLetter)) {
            throw new Refusal(404, "not_found");
          }
          const page = parseBrowsePage(typeof rawPage === "string" ? rawPage : undefined);
          const letter =
            typeof rawLetter === "string" ? capitalOf(rawLetter.normalize("NFC")) : undefined;
          if (
            page === "bad" ||
            (letter !== undefined &&
              // eslint-disable-next-line no-control-regex
              (Array.from(letter).length !== 1 || /[\s\u0000-\u001f\u007f]/u.test(letter)))
          ) {
            throw new Refusal(404, "not_found");
          }
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (hides(stored, "dictionary")) {
            return notFoundPage(siteLook(stored, logoServed(stored), now()));
          }
          if (!slots.take()) throw new Refusal(503, "busy");
          const { dictionaryPage } = await import("./public-dictionary.js");
          const words: ShownWord[] = [];
          const lists: ShownWordList[] = [];
          let letters: string[] = [];
          let pages = 1;
          try {
            // Candidates under the public read time limit, then each read
            // through the public reader: only its public output is shown.
            const found = await listDb.transaction(async (tx) => {
              await tx.execute(
                sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
              );
              letters = await shownWordLetters(tx, site.organizationId, site.siteId);
              const total = await countShownWords(tx, site.organizationId, site.siteId, letter);
              pages = Math.min(MAX_BROWSE_PAGE, Math.max(1, Math.ceil(total / BROWSE_PAGE_SIZE)));
              const listed =
                page <= pages
                  ? await listShownWords(tx, site.organizationId, site.siteId, {
                      offset: (page - 1) * BROWSE_PAGE_SIZE,
                      limit: BROWSE_PAGE_SIZE,
                      ...(letter === undefined ? {} : { letter }),
                    })
                  : [];
              const held = await listShownWordLists(tx, site.organizationId, site.siteId, 50);
              return { listed, held };
            });
            const scanLimitBytes = options.files?.scanLimitBytes;
            for (const candidate of found.listed) {
              if (!isRecordId(candidate.id)) continue;
              const result = await readShown(site, candidate.id);
              if (!result.ok) continue;
              const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
              const spoken = dc.language?.[0];
              // Its own first recording a browser plays, as its page serves it.
              const played =
                options.files === undefined
                  ? undefined
                  : (
                      await readPublicRecordFiles(
                        options.db,
                        site.organizationId,
                        site.siteId,
                        candidate.id,
                        timeLimit,
                      )
                    ).find(
                      (f) => PLAY_TYPES.has(f.mediaType) && publicFileServed(f, scanLimitBytes),
                    );
              words.push({
                id: candidate.id,
                title: dc.title?.[0] ?? "Untitled",
                ...(spoken === undefined ? {} : { language: spoken }),
                ...(result.value.dictionaryEntry === undefined
                  ? {}
                  : { entry: result.value.dictionaryEntry }),
                ...(played === undefined
                  ? {}
                  : { recording: { fileId: played.id, mediaType: played.mediaType } }),
              });
            }
            for (const candidate of found.held) {
              if (!isRecordId(candidate.id)) continue;
              const result = await readShown(site, candidate.id);
              if (!result.ok) continue;
              const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
              lists.push({ id: candidate.id, title: dc.title?.[0] ?? "Untitled" });
            }
          } catch (error) {
            throw failed("browse", error);
          } finally {
            slots.give();
          }
          if (page > pages) throw new Refusal(404, "not_found");
          return dictionaryPage(siteLook(stored, logoServed(stored), now()), words, {
            page,
            pages,
            letters,
            lists,
            ...(letter === undefined ? {} : { letter }),
          });
        },
      },
      {
        // A newspaper title's issues by year and date (T-118, D-444): its
        // years, or one year's issues, each linking to the issue's own page
        // as a book. Drawn by its own module, loaded on first use.
        method: "GET",
        path: "/newspapers/:titleId",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          const titleId = request.params.titleId ?? "";
          const rawYear = request.query.year;
          if (
            listDb === undefined ||
            !wantsPage(request.headers.accept) ||
            !isRecordId(titleId) ||
            Array.isArray(rawYear) ||
            (rawYear !== undefined && !/^[1-9][0-9]{0,3}$/.test(String(rawYear)))
          ) {
            throw new Refusal(404, "not_found");
          }
          const year = rawYear === undefined ? undefined : Number(rawYear);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          if (hides(stored, "newspapers")) {
            return notFoundPage(siteLook(stored, logoServed(stored), now()));
          }
          if (!slots.take()) throw new Refusal(503, "busy");
          const { newspaperPage } = await import("./public-newspapers.js");
          const { listNewspaperIssues, newspaperIssueYears } =
            await import("@oculus/db/newspapers");
          let page: Parameters<typeof newspaperPage>[1] | undefined;
          try {
            // The title through the public reader: only a title public on
            // the site now has a page, and only its public title is shown.
            const title = await readShown(site, titleId);
            if (title.ok) {
              const dc = title.value.dublinCore as Readonly<Record<string, readonly string[]>>;
              const name = dc.title?.[0] ?? "Untitled";
              page = await listDb.transaction(async (tx) => {
                await tx.execute(
                  sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
                );
                const found = await newspaperIssueYears(
                  tx,
                  site.organizationId,
                  site.siteId,
                  titleId,
                );
                if (found === undefined) return undefined;
                const base = {
                  titleId,
                  title: name,
                  searchable: isFacetValue(name),
                  years: found.years,
                  undated: found.undated,
                };
                if (year === undefined) return base;
                if (!found.years.some((y) => y.year === year)) return undefined;
                const listed = await listNewspaperIssues(
                  tx,
                  site.organizationId,
                  site.siteId,
                  titleId,
                  year,
                );
                return listed === undefined ? undefined : { ...base, year: { year, ...listed } };
              });
            }
          } catch (error) {
            throw failed("newspaper", error);
          } finally {
            slots.give();
          }
          if (page === undefined) throw new Refusal(404, "not_found");
          return newspaperPage(siteLook(stored, logoServed(stored), now()), page);
        },
      },
      {
        // The install's portal (T-161b, D-489): on the portal site's host only,
        // the sites organizations put in it, read as `/portal.json` reads them.
        method: "GET",
        path: "/portal",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (
            options.portalSiteId === undefined ||
            site.siteId !== options.portalSiteId ||
            listDb === undefined ||
            !wantsPage(request.headers.accept)
          ) {
            throw new Refusal(404, "not_found");
          }
          const { portalQuery, readPortal } = await import("./public-portal.js");
          const asked = portalQuery(request.query.q, request.query.page);
          if (asked === undefined) throw new Refusal(404, "not_found");
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = siteLook(stored, logoServed(stored), now());
          if (!slots.take()) throw new Refusal(503, "busy");
          try {
            const found = await readPortal(
              { reader: options.db, staffDb: listDb, sites: options.sites, ...timeLimit },
              asked.q,
              asked.page,
            );
            return portalPage(look, asked.q, asked.page, found);
          } catch (error) {
            throw failed("portal", error);
          } finally {
            slots.give();
          }
        },
      },
      // Embed pages (T-167, D-493): search, a set, the newest records and one
      // item, framed only by the websites the site lists (404 when none).
      {
        method: "GET",
        path: "/embed/search",
        handler: async (request) => {
          const { site, embed, origins, look } = await embedStart(request);
          const listDb = options.listDb;
          if (listDb === undefined) throw new Refusal(404, "not_found");
          const search = embed.embedSearchOf(request.query);
          if (search === undefined) throw new Refusal(404, "not_found");
          if (!embed.embedSearchAsks(search)) {
            return embed.embedSearchPage(look, site.origin, origins, search, undefined);
          }
          const filters = {
            ...(search.collection === undefined ? {} : { collection: search.collection }),
            ...(search.type === undefined ? {} : { type: search.type }),
            ...(search.subject === undefined ? {} : { subject: search.subject }),
          };
          // By a community's own description too (T-174), read now: the kept
          // answer is kept by it, as the search page's.
          const described = await recordsDescribedWith(
            listDb,
            site.organizationId,
            site.siteId,
            search.q,
            timeLimit,
          );
          const key = JSON.stringify([search.q, filters, search.page, described]);
          const found = await embedCards(site, `search ${key}`, () =>
            searchShownOnSite(listDb, site.organizationId, site.siteId, search.q, {
              described,
              limit: embed.EMBED_PAGE_SIZE + 1,
              offset: (search.page - 1) * embed.EMBED_PAGE_SIZE,
              filters,
              ...timeLimit,
            }),
          );
          return embed.embedSearchPage(look, site.origin, origins, search, found);
        },
      },
      {
        method: "GET",
        path: "/embed/browse",
        handler: async (request) => {
          const { site, embed, origins, look } = await embedStart(request);
          const listDb = options.listDb;
          if (listDb === undefined) throw new Refusal(404, "not_found");
          const page = embed.embedPage(request.query.page);
          if (page === undefined) throw new Refusal(404, "not_found");
          const found = await embedCards(site, `browse ${String(page)}`, async () =>
            (
              await listShownOnSite(listDb, site.organizationId, site.siteId, {
                offset: (page - 1) * embed.EMBED_PAGE_SIZE,
                limit: embed.EMBED_PAGE_SIZE + 1,
                skipScans: true,
                items: true,
              })
            ).map((c) => c.id),
          );
          return embed.embedBrowsePage(look, site.origin, origins, page, found);
        },
      },
      {
        method: "GET",
        path: "/embed/records/:id",
        handler: async (request) => {
          const { site, embed, origins, look } = await embedStart(request);
          const id = request.params.id ?? "";
          if (!isRecordId(id)) throw new Refusal(404, "not_found");
          if (!slots.take()) throw new Refusal(503, "busy");
          let card: HomeCard;
          let description: string | undefined;
          try {
            const result = await readShown(site, id);
            if (!result.ok) throw new Refusal(404, "not_found");
            const dc = result.value.dublinCore as Readonly<Record<string, readonly string[]>>;
            description = dc.description?.[0] ?? dc.abstract?.[0];
            const entry = await entryOf(site, id);
            if (entry === undefined) throw new Refusal(404, "not_found");
            card = await cardOf(site, entry, false);
          } catch (error) {
            if (error instanceof Refusal) throw error;
            throw failed("embed", error);
          } finally {
            slots.give();
          }
          return embed.embedRecordPage(look, site.origin, origins, embedCardOf(card), description);
        },
      },
      {
        // Search what the site shows (T-080d2, D-153; facets T-080d3, D-155):
        // a page, or its CSV (S-203). Search first, narrow after (S-203, D-268).
        method: "GET",
        path: "/search",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          const format = request.query.format;
          if (format !== undefined && format !== "csv") throw new Refusal(404, "not_found");
          if (listDb === undefined || (format !== "csv" && !wantsPage(request.headers.accept))) {
            throw new Refusal(404, "not_found");
          }
          const rawQuery = request.query.q;
          if (Array.isArray(rawQuery)) throw new Refusal(404, "not_found");
          const advanced = parseAdvancedSearch(request.query);
          if (advanced === "bad") throw new Refusal(404, "not_found");
          // An advanced search (S-193) is one search of the same index.
          const typed = typeof rawQuery === "string" ? rawQuery.trim() : "";
          const baseQuery =
            typed === "" && Object.keys(advanced).length > 0 ? advancedQueryText(advanced) : typed;
          // eslint-disable-next-line no-control-regex
          if (/[\u0000-\u001f\u007f]/.test(baseQuery)) throw new Refusal(404, "not_found");
          const limits = tidyLimits(request.query);
          const parsed = parseSearchState(limits.query, baseQuery, MAX_RESULTS_PAGE);
          if (parsed === "bad") throw new Refusal(404, "not_found");
          let state: SearchState = parsed;
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const look = siteLook(stored, logoServed(stored), now());
          // The view: the address's, else the visitor's last choice (a
          // first-party cookie set by SEARCH_VIEW_PATH, no tracking), else
          // the theme's (S-203).
          const remembered = request.cookies[OCULUS_COOKIES.searchView];
          const view: SearchView =
            state.view ??
            (remembered === "research" || remembered === "browse"
              ? remembered
              : look.layouts.search === "research"
                ? "research"
                : "browse");
          const draw: SearchDrawing = {
            ...(look.language === undefined ? {} : { language: look.language }),
            layout: (page) => layout(look, page),
            cards: (cards) => homeCards(cards, look.search, look.language),
            pageNumbers: (page, pages, href) => pageNumbers(page, pages, href, look.language),
            scriptSrc: `/site/search.js?v=${SEARCH_VERSION}`,
            leftOut: limits.leftOut,
            // The whole advanced search (S-2103): open until something is searched for.
            advanced: (open, siteFacets) =>
              advancedPanel(
                parsed.filters,
                siteFacets,
                advanced,
                open,
                undefined,
                look.language,
                true,
              ),
            arranged: arrangedPage(look, "search"),
          };
          // What stopped being public since the last pass (S-1270), asked at
          // every search: no list or count holds it, and nothing kept from
          // before it (or from before the pass) is used. When it can't be
          // read, the page is drawn without its lists and counts.
          let gone: NotPublicNow | undefined;
          if (slots.take()) {
            try {
              gone = await goneNow(site, listDb);
            } catch (error) {
              failed("searchGone", error);
            } finally {
              slots.give();
            }
          }
          const nowOnly = gone === undefined ? {} : { gone };
          const at = `${site.siteId} ${gone?.stamp ?? ""}`;
          const cached = <T>(key: string, load: () => Promise<T>): Promise<T> =>
            searchCache.get(`${at} ${key}`, load);
          // An optional read: in a slot of its own (none free, it is left
          // out), cached, and a failure left out too.
          const optional = async <T>(
            key: string,
            load: () => Promise<T>,
          ): Promise<T | undefined> => {
            if (!slots.take()) return undefined;
            try {
              return await cached(key, load);
            } catch {
              return undefined;
            } finally {
              slots.give();
            }
          };
          const readSiteFacets = () =>
            facetsOfSite(listDb, site.organizationId, site.siteId, { ...nowOnly, ...timeLimit });
          const siteFacetsOf = async (): Promise<SearchFacets | undefined> => {
            if (gone === undefined) return undefined;
            try {
              return await cached("site-facets", readSiteFacets);
            } catch {
              return undefined;
            }
          };
          // A subject from a link or the old advanced search (S-196): kept
          // when the site has it exactly; else matched to the site's own
          // whatever its case, or searched for as words. When the check
          // can't run (no slot free), the subject is kept as given.
          const typedSubject = state.filters.subject;
          if (typedSubject !== undefined) {
            const exactly = await optional(`subject-count ${typedSubject}`, () =>
              countSearch(listDb, site.organizationId, site.siteId, "", {
                filters: { subject: typedSubject },
                ...nowOnly,
                ...timeLimit,
              }),
            );
            if (exactly === 0) {
              const choices = await optional(`subject-match ${typedSubject.toLowerCase()}`, () =>
                facetChoices(listDb, site.organizationId, site.siteId, "subjects", typedSubject, {
                  limit: MAX_FACET_CHOICES,
                  ...nowOnly,
                  ...timeLimit,
                }),
              );
              if (choices !== undefined) {
                const wanted = typedSubject.trim().toLowerCase();
                const found = choices.find((c) => c.value.toLowerCase() === wanted)?.value;
                const rest = filtersWithout(state.filters, "subject");
                state =
                  found === undefined
                    ? {
                        ...state,
                        filters: rest,
                        q: `${state.q} ${typedSubject.replace(/["-]/g, " ")}`.trim(),
                      }
                    : { ...state, filters: { ...rest, subject: found } };
              }
            }
          }
          // What the words name, by kind (T-218): of a plain search's first
          // page, and never while what is public now can't be read.
          const only = request.query.kind;
          const plain =
            state.page === 1 &&
            state.q.trim() !== "" &&
            state.q.length <= MAX_PUBLIC_SEARCH_QUERY &&
            state.part === undefined &&
            !state.exact &&
            state.conditions.length === 0 &&
            !hasFilters(state.filters);
          const byKind = async (how: "first" | "all") => {
            const kinds = await import("./public-search-kinds.js");
            const limit = how === "all" ? kinds.KIND_ALL : kinds.KIND_FIRST;
            const groups =
              gone === undefined || !plain || !slots.take()
                ? undefined
                : await kinds
                    .readFoundGroups({ listDb, ...listReads }, site, state.q, limit, look.language)
                    .catch((error: unknown) => {
                      failed("searchKinds", error);
                      return undefined;
                    })
                    .finally(() => {
                      slots.give();
                    });
            return { kinds, groups };
          };
          if (only !== undefined) {
            const { kinds, groups } = await byKind("all");
            if (!kinds.isFoundKind(only) || !plain || format === "csv") {
              throw new Refusal(404, "not_found");
            }
            return searchResultsPage(draw, state, view, undefined, {
              only: kinds.foundKindHtml(state.q, only, groups, look.language),
            });
          }
          if (!isSearch(state)) {
            if (format === "csv") throw new Refusal(404, "not_found");
            const siteFacets =
              gone === undefined ? undefined : await optional("site-facets", readSiteFacets);
            return searchResultsPage(draw, state, view, undefined, {
              ...(siteFacets === undefined ? {} : { siteFacets }),
            });
          }
          if (state.q.length > MAX_PUBLIC_SEARCH_QUERY) {
            if (format === "csv") throw new Refusal(404, "not_found");
            return searchResultsPage(draw, state, view, undefined, { tooLong: true });
          }
          // T-192c: a range on a field this site doesn't offer, or in the wrong unit, likewise.
          const offeredFields = await optional("sort-fields", () =>
            sortableFieldsOf(listDb, site.organizationId, site.siteId),
          );
          if (offeredFields !== undefined) {
            for (const [field, range] of Object.entries(state.filters.ranges ?? {})) {
              const offered = offeredFields.find((f) => f.key === field);
              const unit =
                offered?.kind === "duration"
                  ? "duration"
                  : offered?.kind === undefined
                    ? "date"
                    : "number";
              if (offered === undefined || unit !== range.unit) throw new Refusal(404, "not_found");
            }
          }
          const words = searchWordsOf(state);
          const narrowing = {
            filters: state.filters,
            ...(state.part === undefined ? {} : { part: state.part }),
          };
          // S-214: the organization's sortable public fields (keys and labels
          // only), an optional read, cached with the page's other reads.
          const readSortFields = () =>
            optional("sort-fields", () =>
              sortableFieldsOf(listDb, site.organizationId, site.siteId),
            );
          // A field sort this site doesn't offer is an address no page of
          // ours makes: refused before the search runs (S-398), not after;
          // read here only when a field sort is asked for.
          const asked = sortOptionsOf(state.sort).fieldSort;
          let sortFields = asked === undefined ? undefined : await readSortFields();
          if (
            asked !== undefined &&
            sortFields !== undefined &&
            !sortFields.some((f) => f.key === asked.field)
          ) {
            throw new Refusal(404, "not_found");
          }
          // The items a community's own description finds (T-174, D-661): read
          // now, never kept, and part of the key of every answer that is
          // kept, so one withdrawn or hidden leaves the counts at once too.
          // A signed-in visitor's groups find by what they may read (S-658):
          // only this read is made as them, so what is kept by their list
          // answers nobody whose own list differs.
          const visitorSession = request.cookies[OCULUS_COOKIES.visitorSession];
          const describedFor = async (
            s: SearchState,
            as: string | undefined,
          ): Promise<readonly string[]> =>
            s.part === undefined
              ? recordsDescribedWith(listDb, site.organizationId, site.siteId, searchWordsOf(s), {
                  ...timeLimit,
                  ...(as === undefined ? {} : { visitorSession: as }),
                })
              : [];
          const describedWith = (s: SearchState) => describedFor(s, visitorSession);
          if (!slots.take()) throw new Refusal(503, "busy");
          const entries: ResultEntry[] = [];
          let described: readonly string[];
          // Whether some were found only by what this visitor's groups may
          // read: such a search isn't counted (D-658).
          let membersOnly = false;
          let more: boolean;
          let total: number | undefined;
          let facets: SearchFacets | undefined;
          try {
            // IDs only from the index, a page and one more; each then read
            // as its own page reads it.
            described = await describedWith(state);
            if (visitorSession !== undefined && described.length > 0) {
              const anyones = new Set(await describedFor(state, undefined));
              membersOnly = described.some((id) => !anyones.has(id));
            }
            const ids = await searchShownOnSite(listDb, site.organizationId, site.siteId, words, {
              described,
              ...nowOnly,
              limit: RESULTS_PAGE_SIZE + 1,
              offset: (state.page - 1) * RESULTS_PAGE_SIZE,
              ...narrowing,
              ...sortOptionsOf(state.sort),
              ...timeLimit,
            });
            more = ids.length > RESULTS_PAGE_SIZE;
            const read = await entriesOf(site, ids.slice(0, RESULTS_PAGE_SIZE));
            entries.push(...(format === "csv" ? read : await cardsOf(site, read)));
            // The page's placeholders in one read (S-416).
            if (format !== "csv") {
              entries.splice(0, entries.length, ...(await withPlaceholders(site, entries)));
              // Results found by their pages' text link to the item page
              // with the words, so it marks them (S-454): one read for the
              // page, cached with its other reads, left off when it fails.
              // The words travel only as long as the item page reads them.
              const asked = state.q.trim();
              if (asked !== "" && asked.length <= MAX_ITEM_FIND_WORDS && entries.length > 0) {
                const shown = entries.map((e) => e.id);
                const found = await cached(
                  `word-hits ${JSON.stringify([asked, shown])}`,
                  async () => {
                    const { recordsWithPublicWordHits } = await import("@oculus/db/on-demand");
                    return recordsWithPublicWordHits(
                      options.db,
                      site.organizationId,
                      site.siteId,
                      shown,
                      asked,
                      timeLimit,
                    );
                  },
                ).catch(() => new Set<string>());
                entries.splice(
                  0,
                  entries.length,
                  ...entries.map((e) => (found.has(e.id) ? { ...e, findWords: asked } : e)),
                );
              }
            }
          } catch (error) {
            slots.give();
            throw failed("search", error);
          }
          if (format === "csv") {
            slots.give();
            const csv = Buffer.from(resultsCsv(site.origin, entries, look.language), "utf8");
            return fileReply({
              body: csv,
              size: csv.byteLength,
              mediaType: "text/csv",
              fileName: "search-results.csv",
              disposition: "attachment",
            });
          }
          // Counts and facets: of the public index only, cached with the page
          // for a short while, and left off rather than fail the page (S-188).
          const key = stateHref(withState(state, { view: undefined, sort: "relevance" }));
          const count = async (s: SearchState): Promise<number | undefined> => {
            if (gone === undefined) return undefined;
            try {
              const by = s === state ? described : await describedWith(s);
              return await cached(
                `count ${stateHref(withState(s, { view: undefined, sort: "relevance" }))} ${by.join()}`,
                () =>
                  countSearch(listDb, site.organizationId, site.siteId, searchWordsOf(s), {
                    described: by,
                    ...nowOnly,
                    filters: s.filters,
                    ...(s.part === undefined ? {} : { part: s.part }),
                    ...timeLimit,
                  }),
              );
            } catch {
              return undefined;
            }
          };
          // A slot of its own, after the results' (its reads never queue behind them).
          const groupsHtml = async (): Promise<SafeHtml | ""> => {
            if (!plain) return "";
            const { kinds, groups } = await byKind("first");
            return groups === undefined
              ? ""
              : kinds.foundGroupsHtml(state.q, groups, look.language);
          };
          let before: number | undefined;
          const chipCounts = new Map<string, number>();
          let noResults: NoResultsHelp | undefined;
          try {
            // Nothing readable on this page: no counts of the index at all,
            // so a record withdrawn since the last pass is never counted
            // where nothing is shown (S-203's review).
            if (entries.length === 0) {
              total = state.page === 1 ? 0 : undefined;
              if (state.page === 1) {
                noResults = await noResultsHelpOf(
                  site,
                  look,
                  state,
                  listDb,
                  gone,
                  cached,
                  siteFacetsOf,
                );
                // A search that found nothing, counted (T-151): what people look for.
                options.usage?.count(
                  request,
                  {
                    organizationId: site.organizationId,
                    siteId: site.siteId,
                    kind: "search_empty",
                    subject: state.q,
                  },
                  site.origin,
                );
              }
              return searchResultsPage(
                draw,
                state,
                view,
                {
                  state,
                  view,
                  entries,
                  more: false,
                  ...(total === undefined ? {} : { total }),
                  ...(noResults === undefined ? {} : { noResults }),
                },
                { groups: await groupsHtml() },
              );
            }
            total = await count(state);
            try {
              if (gone !== undefined)
                facets = await cached(`facets ${key} ${described.join()}`, () =>
                  facetsOfSearch(listDb, site.organizationId, site.siteId, words, {
                    described,
                    ...nowOnly,
                    ...narrowing,
                    ...timeLimit,
                  }),
                );
            } catch {
              facets = undefined;
            }
            const undo = stateBefore(state);
            if (undo !== undefined && isSearch(undo)) before = await count(undo);
            // Chip counts on the first page (and later ones only when cached
            // already would need a peek; they don't change between pages).
            if (view === "research" && state.page === 1) {
              for (const chip of chipsOf(state).slice(0, MAX_CHIP_COUNTS)) {
                if (!isSearch(chip.without)) continue;
                const n = await count(chip.without);
                if (n !== undefined) chipCounts.set(chip.key, n);
              }
            }
          } finally {
            slots.give();
          }
          sortFields ??= await readSortFields();
          // A search's first page counted (T-151), never who searched.
          if (state.page === 1 && !membersOnly) {
            options.usage?.count(
              request,
              {
                organizationId: site.organizationId,
                siteId: site.siteId,
                kind: "search",
                subject: state.q,
              },
              site.origin,
            );
          }
          return searchResultsPage(
            draw,
            state,
            view,
            {
              state,
              view,
              entries,
              more,
              ...(total === undefined ? {} : { total }),
              ...(facets === undefined ? {} : { facets }),
              ...(before === undefined ? {} : { before }),
              chipCounts,
              ...(noResults === undefined ? {} : { noResults }),
              ...(sortFields === undefined ? {} : { sortFields }),
            },
            { groups: await groupsHtml() },
          );
        },
      },
      {
        // The search's view switch (S-203, D-268): keeps the visitor's
        // choice in a small first-party cookie on the site's own host
        // ("browse" or "research", nothing else) and sends them back to the
        // search (`safeReturnPath`: this host only). Reads nothing.
        method: "GET",
        path: SEARCH_VIEW_PATH,
        handler: (request: OculusRequest, reply: OculusReply) => {
          siteOf(request);
          const view = request.query.view;
          const back = request.query.return;
          if ((view !== "browse" && view !== "research") || Array.isArray(back)) {
            throw new Refusal(404, "not_found");
          }
          const to = safeReturnPath(back);
          reply.setCookie(OCULUS_COOKIES.searchView, view, { maxAgeSeconds: SEARCH_VIEW_SECONDS });
          reply.status(303).header("location", to.startsWith("/search") ? to : "/search");
          return undefined;
        },
      },
      {
        // The language switcher (T-139a4b, D-611): keeps the visitor's
        // choice in a small first-party cookie on the site's own host (a
        // language the site offers, nothing else) and sends them back to
        // the page they were on (`safeReturnPath`: this host only).
        method: "GET",
        path: LANGUAGE_PATH,
        handler: async (request: OculusRequest, reply: OculusReply) => {
          const site = siteOf(request);
          const asked = request.query.lang;
          const back = request.query.return;
          if (typeof asked !== "string" || Array.isArray(back)) {
            throw new Refusal(404, "not_found");
          }
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          const offered = visitorLanguageOf(
            stored.languages,
            options.draftLanguages === true,
          ).offered;
          if (!offered.includes(asked)) throw new Refusal(404, "not_found");
          reply.setCookie(OCULUS_COOKIES.language, asked, { maxAgeSeconds: LANGUAGE_SECONDS });
          reply.status(303).header("location", safeReturnPath(back));
          return undefined;
        },
      },
      {
        method: "GET",
        path: "/site/logo",
        handler: async (request) => {
          const site = siteOf(request);
          const files = options.files;
          if (files === undefined) throw new Refusal(404, "not_found");
          // Counted per client from here until the reply is over, and kept
          // to the minimum rate, as a published file is (T-058a, S-035).
          const client = `client:${clientKey(request.ip)}`;
          if (logoStreams.count(client) >= perClient) {
            throw new Refusal(429, "too_many_downloads");
          }
          const release = logoStreams.hold([client]);
          try {
            const stored = await read(site);
            if (stored === undefined) throw new Refusal(503, "unavailable");
            const logo = stored.logo;
            if (logo === null || !logoServed(stored)) throw new Refusal(404, "not_found");
            const open = await files.store.openContent(site.organizationId, logo.sha256, logo.size);
            if (open === undefined) {
              log({ event: "service_error", operation: "publicLogo", name: "missing_copy" });
              throw new Refusal(503, "unavailable");
            }
            return fileReply({
              body: logoStreams.wrap([], open),
              size: logo.size,
              mediaType: logo.mediaType,
              fileName: "logo",
              disposition: "inline",
              ended: release,
              // S-188d: the logo is on every page; its address names its
              // version, so when the asked one is the current one the
              // visitor's browser keeps it a day and asks Oculus once.
              ...(request.query.v === String(logo.version) ? { browserCache: "day" as const } : {}),
            });
          } catch (error) {
            release();
            throw error;
          }
        },
      },
      {
        // A popup's Close button (T-088g2, D-203): a small form post on the
        // site's own host (the server's Origin check holds it to this
        // origin). It adds the popup's ID to the host-only functional cookie
        // and answers 303 to the page it came from (`safeReturnPath`). It
        // reads nothing from the site and writes nothing but the cookie.
        method: "POST" as const,
        path: POPUP_CLOSE_PATH,
        form: true,
        credentials: true,
        handler: (request: OculusRequest, reply: OculusReply) => {
          siteOf(request);
          const body = request.body as Record<string, unknown> | undefined;
          const popup = body?.popup;
          if (typeof popup === "string" && isRecordId(popup)) {
            reply.setCookie(
              OCULUS_COOKIES.popups,
              withClosedPopup(request.cookies[OCULUS_COOKIES.popups], popup),
              { maxAgeSeconds: POPUP_CLOSED_SECONDS },
            );
          }
          reply.status(303).header("location", safeReturnPath(body?.return));
          return undefined;
        },
      },
      ...(accessDb === undefined
        ? []
        : [
            {
              // A visitor's try at a site's password (D-152): an 8 KiB HTML
              // form post on the site's own host (the server's Origin check
              // holds it to this origin). The right password: a new token
              // in the host-only cookie and a 303 back to the page asked
              // for (`safeReturnPath`). Otherwise the password page says why.
              method: "POST" as const,
              path: UNLOCK_PATH,
              form: true,
              credentials: true,
              handler: async (request: OculusRequest, reply: OculusReply) => {
                const site = siteOf(request);
                const body = request.body as Record<string, unknown> | undefined;
                const password = body?.password;
                const back = safeReturnPath(body?.return);
                const pageRequest = { accept: request.headers.accept, path: back };
                const done = await unlockSiteForVisitor(accessDb, {
                  organizationId: site.organizationId,
                  siteId: site.siteId,
                  password: typeof password === "string" ? password : "",
                  address: request.ip,
                });
                if (done.ok) {
                  reply.setCookie(OCULUS_COOKIES.visitor, done.token, {
                    maxAgeSeconds: VISITOR_UNLOCK_SECONDS,
                  });
                  reply.status(303).header("location", back);
                  return undefined;
                }
                switch (done.code) {
                  case "not_locked":
                    reply.status(303).header("location", back);
                    return undefined;
                  case "unknown_site":
                  case "restricted":
                    return answerOf(await closedAnswer(site, "restricted", pageRequest));
                  case "throttled":
                    reply.header("retry-after", String(Math.max(1, done.retryAfterSeconds)));
                    return answerOf(
                      await closedAnswer(
                        site,
                        "password",
                        pageRequest,
                        { kind: "throttled", retryAfterSeconds: done.retryAfterSeconds },
                        back,
                      ),
                    );
                  case "busy":
                    throw new Refusal(503, "busy");
                  default:
                    return answerOf(
                      await closedAnswer(site, "password", pageRequest, { kind: "wrong" }, back),
                    );
                }
              },
            },
          ]),
      {
        // An image of the site's own media, shown inline (T-088e2, D-171):
        // this site's only, by its ID, under the logo's scan rules.
        method: "GET",
        path: "/site/media/:mediaId",
        handler: async (request) => {
          const site = siteOf(request);
          const files = options.files;
          if (files === undefined) throw new Refusal(404, "not_found");
          const mediaId = request.params.mediaId ?? "";
          if (!isRecordId(mediaId)) throw new Refusal(404, "not_found");
          const release = holdImageStream(request);
          try {
            if (!slots.take()) throw new Refusal(503, "busy");
            let image: PublicSiteMedia | undefined;
            try {
              image = await readPublicSiteMedia(
                options.db,
                site.organizationId,
                site.siteId,
                mediaId,
                timeLimit,
              );
            } catch (error) {
              log({
                event: "service_error",
                operation: "publicMedia",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
              throw new Refusal(503, "unavailable");
            } finally {
              slots.give();
            }
            if (image === undefined || !imageServed(image)) throw new Refusal(404, "not_found");
            const open = await files.store.openContent(
              site.organizationId,
              image.sha256,
              image.size,
            );
            if (open === undefined) {
              log({ event: "service_error", operation: "publicMedia", name: "missing_copy" });
              throw new Refusal(503, "unavailable");
            }
            // S-996: the web server may keep it at this version, by the
            // cards' rules (S-258): only on a site open to everyone, and with
            // scanning on only one found clean.
            const current = request.query.v === String(image.version);
            const kept =
              current &&
              options.cardCopies === true &&
              (files.scanLimitBytes === undefined || image.scan?.state === "clean") &&
              (options.accessDb === undefined ||
                (await readPublicAccess(options.accessDb, site.organizationId, site.siteId)
                  .then((a) => a?.effective === "open")
                  .catch(() => false)));
            return fileReply({
              body: imageStreams.wrap([], open),
              size: image.size,
              mediaType: image.mediaType,
              fileName: "image",
              disposition: "inline",
              ended: release,
              // S-177: as the logo (S-188d): page blocks name the image's
              // version, so the current one is kept a day by the browser
              // instead of a Node start per image per view on a shared host.
              ...(current ? { browserCache: "day" as const } : {}),
              webServerCopy: kept,
            });
          } catch (error) {
            release();
            throw error;
          }
        },
      },
      {
        // An image of a site's page, shown inline (T-084d4).
        method: "GET",
        path: "/site/images/:recordId/:fileId",
        handler: async (request) => {
          const site = siteOf(request);
          const files = options.files;
          if (files === undefined) throw new Refusal(404, "not_found");
          const recordId = request.params.recordId ?? "";
          const fileId = request.params.fileId ?? "";
          if (!isRecordId(recordId) || !FILE_ID.test(fileId)) throw new Refusal(404, "not_found");
          const release = holdImageStream(request);
          // Shown only to this signed-in visitor (T-172c): nothing keeps a copy.
          let membersOnly = false;
          try {
            if (!(await slots.wait())) throw new Refusal(503, "busy");
            let file: PublicFile | undefined;
            // Whose picture it is: another site's, in an exhibit of this one (T-207j).
            let owner = site;
            try {
              const found = async () =>
                (await publicImages(owner, recordId, files.scanLimitBytes)).find(
                  (f) => f.id === fileId,
                );
              file = await found();
              const token = request.cookies[OCULUS_COOKIES.visitorSession];
              if (file === undefined && token !== undefined) {
                file = await asVisitor(token, found);
                membersOnly = file !== undefined;
              }
              if (file === undefined) {
                const homes = await borrowedFrom(site, [recordId]);
                const from = (await (await elsewhere()).shownFrom(site, homes, [recordId])).get(
                  recordId,
                );
                if (from !== undefined) {
                  owner = from.site;
                  file = await asAnyone(found);
                }
              }
            } catch (error) {
              log({
                event: "service_error",
                operation: "pageImage",
                name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
              });
              throw new Refusal(503, "unavailable");
            } finally {
              slots.give();
            }
            if (file === undefined) throw new Refusal(404, "not_found");
            return await sendImage(owner, file, files, release, {
              card: request.query.size === "card",
              membersOnly,
              // Never a web server's copy of another site's: that site's own changes clear its own.
              copied: owner.siteId === site.siteId,
            });
          } catch (error) {
            release();
            throw error;
          }
        },
      },
      // The drawing pad's script (T-067c2a): the only script a public page loads.
      {
        method: "GET",
        path: "/deed-of-gift/sign.js",
        handler: (request) => {
          siteOf(request);
          if (options.deedForms === undefined) throw new Refusal(404, "not_found");
          return SIGN_ASSET;
        },
      },
      // The same script with its words in another language (T-089): only a
      // language whose wording a form here may use; any other is not found.
      ...Object.keys(SIGN_ASSETS).map((language) => ({
        method: "GET" as const,
        path: signScriptPath(language),
        handler: (request: OculusRequest) => {
          siteOf(request);
          if (
            options.deedForms === undefined ||
            !(APPROVED_WORDINGS.has(language) || options.deedFormDraftWording === true)
          ) {
            throw new Refusal(404, "not_found");
          }
          return SIGN_ASSETS[language];
        },
      })),
      // Files sent with the online deed form (T-067c2c2, D-158): one at a
      // time from the form's script, held for the page's seal, as JSON.
      {
        method: "POST",
        path: "/deed-of-gift/:templateId/files",
        upload: { maxBytes: DEED_FORM_FILE_MAX_BYTES },
        handler: takeFile,
      },
      {
        method: "DELETE",
        path: "/deed-of-gift/:templateId/files/:fileId",
        handler: dropFile,
      },
      // The item page's deep zoom (T-058d, D-163), loaded only by a page showing an image.
      {
        method: "GET",
        path: "/site/zoom.js",
        handler: (request) => {
          siteOf(request);
          return ZOOM_ASSET;
        },
      },
      // "Available to view in person"'s own look (T-132c, D-404), linked
      // only by a page that draws it: fixed, the same for every site.
      {
        method: "GET",
        path: "/site/in-person.css",
        handler: (request, reply) => {
          siteOf(request);
          reply.type("text/css; charset=utf-8");
          return IN_PERSON_STYLE;
        },
      },
      // The advanced search's type-ahead (S-196), loaded only by a page with the panel.
      {
        method: "GET",
        path: "/site/search.js",
        handler: (request) => {
          siteOf(request);
          return SEARCH_ASSET;
        },
      },
      {
        method: "GET",
        path: "/site/random.js",
        handler: (request) => {
          siteOf(request);
          return RANDOM_ASSET;
        },
      },
      {
        method: "GET",
        path: "/site/lists.js",
        handler: (request) => {
          siteOf(request);
          return LISTS_ASSET;
        },
      },
      // The map by year's slider (T-211), loaded only by that map.
      {
        method: "GET",
        path: "/site/year-map.js",
        handler: (request) => {
          siteOf(request);
          return YEAR_MAP_ASSET;
        },
      },
      // A tour's "Show where I am" (T-214), loaded only by a page with one.
      {
        method: "GET",
        path: "/site/tour.js",
        handler: (request) => {
          siteOf(request);
          return TOUR_ASSET;
        },
      },
      // The moving map of an old map's page (T-215), loaded only by that page.
      {
        method: "GET",
        path: "/site/old-map.js",
        handler: async (request) => {
          siteOf(request);
          const built = (await loadOldMaps()).oldMapAssets();
          if (built === null) throw new Refusal(404, "not_found");
          return built.script;
        },
      },
      {
        method: "GET",
        path: "/site/old-map.css",
        handler: async (request, reply) => {
          siteOf(request);
          const built = (await loadOldMaps()).oldMapAssets();
          if (built === null) throw new Refusal(404, "not_found");
          reply.type("text/css; charset=utf-8");
          return built.css;
        },
      },
      // A public map that moves (S-3120), loaded only by a page with one.
      {
        method: "GET",
        path: "/site/live-map.js",
        handler: async (request) => {
          siteOf(request);
          const built = (await import("./live-map.js")).liveMapAssets();
          if (built === null) throw new Refusal(404, "not_found");
          return built.script;
        },
      },
      {
        method: "GET",
        path: "/site/live-map.css",
        handler: async (request, reply) => {
          siteOf(request);
          const built = (await import("./live-map.js")).liveMapAssets();
          if (built === null) throw new Refusal(404, "not_found");
          reply.type("text/css; charset=utf-8");
          return built.css;
        },
      },
      // An exhibit's photos full screen and its links' cards (S-2430, S-2440), loaded only by its pages.
      {
        method: "GET",
        path: "/site/exhibit.js",
        handler: (request) => {
          siteOf(request);
          return EXHIBIT_ASSET;
        },
      },
      // Exhibits' cards (S-1320): their look with the site's colours, and what
      // fades several, both linked only by a page that shows them.
      {
        method: "GET",
        path: "/site/exhibit-cards.css",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const stored = await read(site);
          if (stored === undefined) throw new Refusal(503, "unavailable");
          reply.type("text/css; charset=utf-8");
          return (await loadExhibitCards()).cardsCss(siteLook(stored, logoServed(stored), now()));
        },
      },
      {
        method: "GET",
        path: "/site/exhibit-cards.js",
        handler: async (request) => {
          siteOf(request);
          return (await loadExhibitCards()).CARDS_ASSET;
        },
      },
      // What turns slides by themselves (S-2510), linked only by a page that has some.
      {
        method: "GET",
        path: "/site/slides.js",
        handler: async (request) => {
          siteOf(request);
          await loadBlueprintEngine();
          return blueprintEngine().SLIDES_ASSET;
        },
      },
      // What makes an exhibit's cards a deck (S-3800), linked only by a page that has some.
      {
        method: "GET",
        path: "/site/cards.js",
        handler: async (request) => {
          siteOf(request);
          await loadBlueprintEngine();
          return blueprintEngine().CARDS_ASSET;
        },
      },
      // Visitor analytics (T-203, D-970): the script a counted page loads, its
      // one message, the visitor's answer to the notice, and the click map
      // for those who may change the site's design (the edit bar's cookie).
      {
        method: "GET",
        path: "/site/insights.js",
        handler: async (request) => {
          siteOf(request);
          return (await loadInsights()).INSIGHTS_ASSET;
        },
      },
      {
        method: "POST",
        path: "/site/insights/hit",
        handler: async (request, reply) => {
          const site = siteOf(request);
          const { accessDb, insightsKey: key } = options;
          reply.status(204);
          if (accessDb === undefined || key === undefined) return undefined;
          const on = (await read(site))?.insights;
          if (
            on?.counting !== true ||
            !isVisitor({ headers: request.headers }) ||
            request.cookies[OCULUS_COOKIES.insightsChoice] === "essential" ||
            (on.ask && request.cookies[OCULUS_COOKIES.insightsChoice] !== "all")
          ) {
            return undefined;
          }
          // Where each request starts Oculus, the front keeps the next ones (S-1428).
          if (options.cardCopies === true) {
            const note: HitNote = {
              organizationId: site.organizationId,
              siteId: site.siteId,
              ask: on.ask,
              bots: BOT_AGENT.source,
            };
            void reply.header(HIT_KEEP_HEADER, JSON.stringify(note));
          }
          const client = `${site.siteId} ${clientKey(request.ip)}`;
          if (!(await deedTake(`insights ${client}`, 300, 10 * 60_000))) return undefined;
          const { readHit } = await loadInsights();
          const answer = await readHit({
            body: request.body,
            key,
            site,
            ownHost: new URL(site.origin).hostname,
            insights: on,
            cookie: request.cookies[OCULUS_COOKIES.insights],
            now: now(),
            mayBeNew: () => deedTake(`insights-new ${client}`, 300, 24 * 60 * 60_000),
          });
          if (answer.visit === undefined) return undefined;
          try {
            const { addInsights } = await import("@oculus/db/insights");
            await addInsights(accessDb, answer.visit);
          } catch (error) {
            throw failed("addInsights", error);
          }
          if (answer.cookie !== undefined) {
            reply.setCookie(OCULUS_COOKIES.insights, answer.cookie, {
              maxAgeSeconds: INSIGHT_COOKIE_SECONDS,
            });
          }
          return undefined;
        },
      },
      {
        method: "POST",
        path: "/site/insights/choice",
        handler: (request, reply) => {
          siteOf(request);
          const body = request.body as { readonly choice?: unknown } | undefined;
          const choice = body?.choice;
          if (choice !== "all" && choice !== "essential") throw new Refusal(400, "bad_request");
          reply.setCookie(OCULUS_COOKIES.insightsChoice, choice, {
            maxAgeSeconds: INSIGHT_COOKIE_SECONDS,
          });
          // Declined: they are forgotten here at once.
          if (choice === "essential") reply.clearCookie(OCULUS_COOKIES.insights);
          reply.status(204);
          return undefined;
        },
      },
      ...["/site/heatmap", "/site/heatmap/:device", "/site/heatmap/:device/*"].map(
        (path): OculusRoute => ({
          method: "GET",
          path,
          handler: async (request) => {
            const { site, db } = mapStart(request);
            const stored = await read(site);
            if (stored === undefined) throw new Refusal(503, "unavailable");
            const module = await loadInsights();
            const device = request.params.device ?? request.query.device ?? "desktop";
            const asked = request.query.page ?? `/${request.params["*"] ?? ""}`;
            const page = module.countedAddress(typeof asked === "string" ? asked : undefined);
            if (page === undefined || !module.isMapDevice(device)) {
              throw new Refusal(404, "not_found");
            }
            const { heatmapPages } = await import("@oculus/db/insights");
            return module.heatmapPage({
              siteName: stored.siteName,
              language: siteLook(stored, false).language,
              pages: await heatmapPages(db, site.organizationId, site.siteId),
              page,
              device,
            });
          },
        }),
      ),
      {
        method: "GET",
        path: "/site/heatmap-data",
        handler: async (request) => {
          const { site, db } = mapStart(request);
          const module = await loadInsights();
          const { page, device, layout } = request.query;
          if (
            typeof page !== "string" ||
            page.length > 200 ||
            !module.isMapDevice(device) ||
            typeof layout !== "string" ||
            !/^[0-9a-f]{16}$/.test(layout)
          ) {
            throw new Refusal(400, "bad_query");
          }
          const { heatmapOf, INSIGHT_DEVICES } = await import("@oculus/db/insights");
          const number = INSIGHT_DEVICES.indexOf(device) as 0 | 1 | 2;
          return module.mapAnswer(
            await heatmapOf(db, site.organizationId, site.siteId, page, number, layout),
          );
        },
      },
      {
        method: "GET",
        path: "/site/heatmap.js",
        handler: async (request) => {
          siteOf(request);
          return (await loadInsights()).HEATMAP_ASSET;
        },
      },
      {
        method: "GET",
        path: "/site/heatmap.css",
        handler: async (request, reply) => {
          siteOf(request);
          reply.type("text/css; charset=utf-8");
          return (await loadInsights()).HEATMAP_STYLE;
        },
      },
      // "Who's in this photo"'s outlines (T-195b), loaded only by a page that lists tags.
      {
        method: "GET",
        path: "/site/tags.js",
        handler: (request) => {
          siteOf(request);
          return TAGS_ASSET;
        },
      },
      // An exhibit's touch screen's script and look (T-207q), loaded only by its pages.
      {
        method: "GET",
        path: "/site/touch.js",
        handler: async (request) => {
          siteOf(request);
          return scriptAsset((await import("./touch-script.js")).TOUCH_SCRIPT);
        },
      },
      {
        method: "GET",
        path: "/site/touch.css",
        handler: async (request, reply) => {
          siteOf(request);
          reply.type("text/css; charset=utf-8");
          return (await import("./public-touch.js")).TOUCH_CSS;
        },
      },
      {
        // The line at the top of a preview's pages (T-207l).
        method: "GET",
        path: "/site/preview.css",
        handler: async (request, reply) => {
          siteOf(request);
          reply.type("text/css; charset=utf-8");
          return (await import("./public-preview.js")).PREVIEW_CSS;
        },
      },
      // The site's subjects, types or decades holding what was typed, for
      // the advanced search (S-196): public values only, a few at a time.
      {
        method: "GET",
        path: "/search/choices",
        handler: async (request) => {
          const site = siteOf(request);
          const listDb = options.listDb;
          if (listDb === undefined) throw new Refusal(404, "not_found");
          const facet = request.query.facet;
          const typed = request.query.q ?? "";
          if (
            (facet !== "types" && facet !== "subjects" && facet !== "decades") ||
            typeof typed !== "string" ||
            typed.length > MAX_FACET_VALUE ||
            // eslint-disable-next-line no-control-regex
            /[\u0000-\u001f\u007f]/.test(typed)
          ) {
            throw new Refusal(404, "not_found");
          }
          // The language of the page the list is on; English for one with no catalog.
          const asked = request.query.lang;
          const language =
            typeof asked === "string" && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(asked)
              ? asked
              : undefined;
          await loadPublicWords(language);
          if (!slots.take()) throw new Refusal(503, "busy");
          try {
            const found = await facetChoices(
              listDb,
              site.organizationId,
              site.siteId,
              facet,
              typed,
              {
                gone: await goneNow(site, listDb),
                limit: facet === "subjects" ? 20 : MAX_FACET_CHOICES,
                ...timeLimit,
              },
            );
            return {
              choices: found.map((c) => ({
                value: c.value,
                label:
                  facet === "types"
                    ? typeWords(c.value, language)
                    : facet === "decades"
                      ? facetLabel("decade", c.value, language)
                      : c.value,
              })),
            };
          } catch (error) {
            throw failed("search", error);
          } finally {
            slots.give();
          }
        },
      },
      // The online deed of gift form (T-067c1, D-150): shown, then taken.
      {
        method: "GET",
        path: "/deed-of-gift/:templateId",
        handler: (request) => showDeedForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/:templateId",
        form: true,
        handler: (request) => takeDeedForm(request),
      },
      // The same form opened from a donor's link (T-067d1, D-160): shown,
      // taken once, and its files. The link's secret is in the query string
      // (`?t=`), which the server never logs, never in the path.
      {
        method: "GET",
        path: "/deed-of-gift/link",
        handler: (request) => showDeedForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/link",
        form: true,
        handler: (request) => takeDeedForm(request),
      },
      {
        method: "POST",
        path: "/deed-of-gift/link/files",
        upload: { maxBytes: DEED_FORM_FILE_MAX_BYTES },
        handler: takeFile,
      },
      {
        method: "DELETE",
        path: "/deed-of-gift/link/files/:fileId",
        handler: dropFile,
      },
    ]),
    hooks: {
      pictureMissed() {
        picturesMissedAt = now();
      },
      async item(site, shown) {
        const stored = await read(site);
        if (stored === undefined) return undefined;
        const view = await inTheirLanguage(site, shown);
        // Opened on an exhibit's touch screen (T-207q): drawn with the exhibit's own header.
        const asked = visitorRequest()?.touch;
        const usual = siteLook(stored, logoServed(stored), now());
        const touch = asked === undefined ? undefined : await touchedExhibit(site, usual, asked);
        if (touch === "unavailable") return undefined;
        if (asked !== undefined && touch?.place.item !== view.recordId) return notFoundPage(usual);
        const own = touch?.own;
        const look =
          own === undefined ? usual : ((await lookOfExhibit(site, stored, own)) ?? usual);
        if (view.oldMap !== undefined) {
          return touch === undefined
            ? oldMapPage(site, view, view.oldMap, look)
            : notFoundPage(usual);
        }
        // A shared item's parts stay with its home site.
        const contents =
          view.sharedFrom === undefined
            ? await unitContents(
                site,
                view.recordId,
                look,
                view.contentsPage ?? 1,
                "auto",
                CONTENTS_PAGE,
                view.contentsView ?? "cards",
              )
            : undefined;
        // A person, group or place: the records that name it (T-080e).
        const named =
          view.sharedFrom === undefined && contents === undefined
            ? await nameOf(site, view, look)
            : undefined;
        const { naming, place } = named ?? {};
        // The exhibitions a published object was in (S-274), when the site chose to show them.
        const exhibitions =
          view.sharedFrom === undefined && look.search?.exhibitionHistory === true
            ? await exhibitionHistory(site, view.recordId)
            : [];
        // Its recordings (T-141e1), tracks read once the public reader showed it.
        const recordings =
          view.sharedFrom === undefined
            ? await recordingsOf(site, view, look.language ?? "en")
            : [];
        // A newspaper title's years of issues (T-118): asked only of a unit's page.
        const newspaper =
          contents === undefined || hides(stored, "newspapers")
            ? undefined
            : await newspaperYears(site, view.recordId, look);
        const tagged = await itemTags(site, view, naming !== undefined && naming.noun !== "place");
        // Others of its collection (S-1020): on an item's page only, never a
        // unit's, a name's, a scan's, a shared item's or one kept to groups.
        const more =
          contents === undefined &&
          naming === undefined &&
          view.partOf === undefined &&
          view.sharedFrom === undefined &&
          view.membersOnly !== true &&
          // Not looked for when the site leaves it off its item pages (T-205f).
          arrangedPage(look, "item")?.off("more_from") !== true
            ? await moreFromCollection(site, view.recordId)
            : undefined;
        // Open for volunteer transcription here (T-140c): a shared item's belongs to its home site.
        // A failure leaves the link out, never the item page (review).
        let transcribe = false;
        if (
          options.transcriptions !== undefined &&
          view.sharedFrom === undefined &&
          view.membersOnly !== true
        ) {
          try {
            const open = await options.transcriptions.openHere(
              { organizationId: site.organizationId, actor: "system:public-transcription" },
              site.siteId,
              view.recordId,
            );
            transcribe = open.ok && open.value;
          } catch {
            transcribe = false;
          }
        }
        const drawn = itemPage(
          look,
          view,
          contents,
          naming,
          site.origin,
          tagged,
          exhibitions,
          recordings,
          {
            // A shared item's messages belong to its home site (T-196a).
            // The form is for a record everyone may see: one shown to a
            // visitor's groups only has none (T-172c).
            messages:
              options.itemMessages !== undefined &&
              view.sharedFrom === undefined &&
              view.membersOnly !== true,
            transcribe,
            // A shared item is saved on its home site (T-172e).
            save: look.visitorSignIn === true && view.sharedFrom === undefined,
            ...(newspaper === undefined ? {} : { newspaper }),
            ...(more === undefined ? {} : { more }),
            ...(place === undefined ? {} : { place }),
            oldMaps: await oldMapLinks(site, view, look.language),
            ...(named?.name === undefined ? {} : { name: named.name }),
            // Another organization's item is never in this one's exhibits.
            ...(view.sharedFrom === undefined ? { seenIn: await seenIn(site, view.recordId) } : {}),
          },
          now(),
        );
        if (touch === undefined) return drawn;
        const { from } = touch.place;
        const known = touch.parts.some(
          (p) => touch.touchName(touch.place.cover, p.address) === from,
        );
        return redrawnPage(drawn, (body) =>
          touch.touchBody(body, {
            ...touch.view,
            regular: `${site.origin}/records/${view.recordId}`,
            ...(known && from !== undefined ? { from } : {}),
          }),
        );
      },
      async notFound(site) {
        const stored = await read(site);
        return stored === undefined
          ? undefined
          : notFoundPage(siteLook(stored, logoServed(stored), now()));
      },
    },
    settled: async () => {
      await Promise.allSettled([...deedCopies]);
    },
    gate,
    pageBody(request, page) {
      const site = siteAt(request.protocol, request.host);
      // A preview counts nobody and has no edit bar (T-207l).
      if (site === undefined || previewSecret(request.url) !== undefined) return pageBodyWith(page);
      const plain = (): string => pageBodyWith(page, undefined, tailOf(site, request, page));
      if (editor === undefined) return plain();
      const withBar = (may: EditorMay | undefined, signedIn: boolean): string => {
        if (may === undefined) return plain();
        // In the click map's frame (T-203): the page as visitors see it, no bar.
        if (may.design && mapAsked(request.url) && insights !== undefined) {
          return pageBodyWith(page, undefined, insights.mapTail(page.body));
        }
        const trying = visitorRequest()?.trying?.name;
        return pageBodyWith(
          page,
          editorBar(
            {
              signedIn,
              adminOrigin: editor.adminOrigin,
              siteId: site.siteId,
              may,
              ...(page.editRecord === undefined ? {} : { record: page.editRecord }),
              ...(page.editPageId === undefined ? {} : { pageId: page.editPageId }),
              ...(page.editInBuilder === true ? { builder: true } : {}),
              ...(trying === undefined ? {} : { trying }),
            },
            // The bar speaks the language of the page it is drawn on.
            /<html\s+lang="([\w-]+)"/.exec(page.body)?.[1],
          ),
        );
      };
      const cookies = typeof request.cookie === "string" ? request.cookie : undefined;
      // Signed in to the admin on this same host: always the bar, until sign-out (S-998).
      const signedIn =
        editor.signedIn === undefined ? "pass" : editor.signedIn(cookies ?? "", site);
      if (signedIn === undefined) return plain();
      if (signedIn !== "pass") return signedIn.then((may) => withBar(may, true), plain);
      const cookie = readOculusCookie(cookies, OCULUS_COOKIES.editor);
      return withBar(editor.passes.barShown(cookie, site.siteId), false);
    },
    async subjectsPage(request, subjects) {
      const site = byOrigin.get(`${request.protocol}://${request.host}`);
      const stored = site === undefined ? undefined : await read(site);
      if (site === undefined || stored === undefined) return undefined;
      const look = siteLook(stored, logoServed(stored), now());
      const { answerSubjects, subjectsPage } = await import("./public-subject-pages.js");
      const { listDb } = options;
      if (listDb === undefined) {
        const listed = subjects?.map(({ label, records }) => ({
          head: label,
          records,
          headings: [{ heading: label, records }],
        }));
        return subjectsPage(look, listed ?? null, request.query);
      }
      if (!slots.take()) throw new Refusal(503, "busy");
      try {
        return await answerSubjects(
          {
            listDb,
            ...listReads,
            cards: async (at: PublicSite, entries: readonly BrowseEntry[]) =>
              withPlaceholders(at, await cardsOf(at, entries)),
            drawCards: (cards: readonly HomeCard[], language?: string) =>
              homeCards(cards, look.search, language),
          },
          site,
          look,
          subjects,
          request.query,
        );
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw failed("subjects", error);
      } finally {
        slots.give();
      }
    },
    async pageCopy(request, page) {
      if (options.cardCopies !== true || !isShownPage(page)) return undefined;
      // A form carries a seal of its own, good once and for a time; an embed
      // page and one with other sites' rules are never everyone's.
      if (page.posts === true || page.frameAncestors !== undefined) return undefined;
      if (page.formOrigins !== undefined || !isPlainVisitor(request.cookie)) return undefined;
      const kind = pageCopyKind(request.url, request.routed);
      const site = siteAt(request.protocol, request.host);
      if (kind === undefined || site === undefined) return undefined;
      const failed = options.faultedAt?.();
      if (failed !== undefined && now() - failed < 60_000) return undefined;
      if (picturesMissedAt !== undefined && now() - picturesMissedAt < 60_000) return undefined;
      if (visitorRequest()?.busy === true) return undefined;
      // Only a site open to everyone, asked now, as a card's copy (S-258).
      if (options.accessDb !== undefined) {
        const access = await readPublicAccess(options.accessDb, site.organizationId, site.siteId);
        if (access?.effective !== "open") return undefined;
      }
      // Nor past the organization's day, when an item's season may end (T-172c).
      const day =
        options.accessDb === undefined
          ? undefined
          : await (
              await import("@oculus/db/on-demand")
            ).readPublicDay(options.accessDb, site.organizationId);
      if (options.accessDb !== undefined && (day === undefined || day.justBegan)) return undefined;
      const stored = await read(site);
      if (stored === undefined) return undefined;
      // A notice starts and ends by the clock: no page outlives it by more than an hour.
      const long = kind.kind === "record" && checkedHeaderFooter(stored)?.notice === undefined;
      const place = { organizationId: site.organizationId, siteId: site.siteId };
      const news = newsAddressOf(request.url);
      const address = news === undefined ? addressOf(request.url) : newsPath(news);
      const list = /^([^?]+)(?:\?page=1)?$/.exec(request.url)?.[1];
      let visit: PageCopyNote["visit"];
      if (kind.kind === "record") visit = { ...place, kind: "view", subject: kind.recordId };
      else if (request.routed) {
        if (list !== undefined && COUNTED_LISTS.has(list)) {
          visit = { ...place, kind: "page", subject: list };
        }
      } else if (address !== undefined) visit = { ...place, kind: "page", subject: address };
      const shownIn = languagesOfPage(stored.languages, options.draftLanguages === true);
      const note: PageCopyNote = {
        seconds: Math.max(
          1,
          Math.min(
            long ? RECORD_COPY_SECONDS : PAGE_COPY_SECONDS,
            day?.secondsLeft ?? RECORD_COPY_SECONDS,
          ),
        ),
        // Drawn in the language this visitor's browser asked for (T-139a4b).
        ...(shownIn === undefined ? {} : { languages: shownIn }),
        ...(options.usage === undefined || visit === undefined
          ? {}
          : { visit, bots: BOT_AGENT.source }),
      };
      return JSON.stringify(note);
    },
    async notFoundPage(request) {
      const drawn = await answerPage(request);
      const site = siteAt(request.protocol, request.host);
      // The home page, the site's own pages and its news (S-626), only where
      // one is there: a visitor's made-up address is never kept.
      if (
        site !== undefined &&
        request.visit !== undefined &&
        isShownPage(drawn) &&
        previewSecret(request.url) === undefined
      ) {
        const news = newsAddressOf(request.url);
        const later = news !== undefined && "page" in news && news.page > 1;
        const address = news === undefined ? addressOf(request.url) : newsPath(news);
        if (address !== undefined && !later) countPage(request.visit, site, address);
      }
      // One nothing answers is counted too, for an old link to send on (S-2860).
      // A list's page past its last is no address of its own.
      const missed =
        drawn?.status === 404 && request.url !== undefined && !/[?&]page=/.test(request.url)
          ? missedAddress(request.url)
          : undefined;
      if (site !== undefined && request.visit !== undefined && missed !== undefined) {
        options.usage?.count(
          request.visit,
          {
            organizationId: site.organizationId,
            siteId: site.siteId,
            kind: "missed",
            subject: missed,
          },
          site.origin,
        );
      }
      return drawn;
    },
  };

  /** What a page ends with where the site counts its visitors (T-203); nothing for a page not found. */
  function tailOf(
    site: PublicSite,
    request: { readonly cookie: unknown; readonly url?: string },
    page: PageReply,
  ): SafeHtml | undefined {
    const on = counting.get(site.siteId);
    const key = options.insightsKey;
    if (on === undefined || key === undefined || insights === undefined) return undefined;
    if (page.status !== 200 || request.url === undefined) return undefined;
    return insights.insightsTail({
      insights: on,
      key,
      siteId: site.siteId,
      url: request.url,
      body: page.body,
      choice: readOculusCookie(
        typeof request.cookie === "string" ? request.cookie : undefined,
        OCULUS_COOKIES.insightsChoice,
      ),
      language: /<html\s+lang="([\w-]+)"/.exec(page.body)?.[1],
    });
  }

  async function answerPage(
    request: Parameters<ReturnType<typeof publicPages>["notFoundPage"]>[0],
  ): Promise<PageReply | undefined> {
    // The home page (D-222) answers every GET of `/` as a page, whatever
    // the request accepts, as D-109's fixed home page did.
    const wantsHtml = wantsPage(request.accept) || addressOf(request.url) === HOME_PAGE_ADDRESS;
    const site = siteAt(request.protocol, request.host);
    if (site === undefined) return undefined;
    // Braked like every public read; past it, the plain JSON 404.
    if (!limiter.take(clientKey(request.ip), "public")) return undefined;
    // Data, not a page: only an old link's redirect (T-088a), else the JSON 404.
    if (!wantsHtml) {
      const moved = await redirectFor(site, request.url);
      return moved === "unavailable" ? undefined : moved;
    }
    const stored = await read(site);
    // The site's name can't be read: the plain JSON 404 rather than a half page.
    if (stored === undefined) return undefined;
    const look = siteLook(stored, logoServed(stored), now());
    // The site's news and events (T-088j2, D-176)?
    const news = newsAddressOf(request.url);
    if (news !== undefined) {
      if (hides(stored, news.kind === "news" || news.kind === "post" ? "news" : "events")) {
        return notFoundPage(look);
      }
      const drawn = await newsPage(site, look, news);
      if (drawn === "unavailable") return undefined;
      return drawn ?? notFoundPage(look);
    }
    // One of the site's own pages (T-084d3, D-161)?
    const address = addressOf(request.url);
    // A page that may be saved carries more random records to pick from (S-1004).
    const randomAtLeast =
      options.cardCopies === true &&
      isPlainVisitor(request.cookie) &&
      pageCopyKind(request.url ?? "", false) !== undefined
        ? RANDOM_POOL
        : 0;
    // Only the home page draws icons (its banner): the drawings load then (S-243).
    if (address === HOME_PAGE_ADDRESS) await loadArtifactIconDrawings();
    if (address !== undefined) {
      const found = await readPage(site, address);
      if (found === "unavailable") return undefined;
      if (found !== undefined) {
        const page = passedPart("page", found.page);
        // A stored page core refuses is never drawn as it is.
        if (page?.address === address) {
          // A lesson's printable version (T-209d).
          const print =
            page.lesson !== undefined && /[?&]print=1(?:[&#]|$)/.test(request.url ?? "");
          return ownPage(site, stored, look, page, found, request, print, false, randomAtLeast);
        }
      }
    }
    // An unpublished exhibit's preview link (T-207l).
    const secret = previewSecret(request.url);
    if (secret !== undefined) {
      const drawn = await previewed(site, stored, look, request, secret);
      return drawn === "unavailable" ? undefined : drawn;
    }
    // An exhibit's touch screen (T-207q), where the site has no page of its own.
    if (request.url?.includes("/touch") === true) {
      const drawn = await touchScreen(site, stored, look, request);
      if (drawn === "unavailable") return undefined;
      if (drawn !== undefined) return drawn;
    }
    // The home page with no live page at `/` (D-222): the site's own
    // welcome in its theme, never a page-not-found.
    if (address === HOME_PAGE_ADDRESS) {
      return defaultHomePage(
        { ...look, onHome: true },
        await homeContent(site, look, randomAtLeast),
      );
    }
    // An old link the site redirects (T-088a, D-167): after its own pages.
    const moved = await redirectFor(site, request.url);
    if (moved === "unavailable") return undefined;
    if (moved !== undefined) return moved;
    // The site's people (T-201): after its own pages and redirects, so one of
    // its own at `/profiles` stays what it was.
    const profile = /^\/profiles(?:\/([a-z0-9-]{1,80}))?\/?(?:[?#]|$)/.exec(request.url ?? "");
    if (profile !== null) {
      const drawn = await profilesPage(site, look, profile[1]);
      if (drawn === "unavailable") return undefined;
      if (drawn !== undefined) return drawn;
    }
    // Six standard pages (T-205c, T-207e, T-209d, T-216, S-3120), after the site's own pages and redirects for the same reason.
    const list = /^\/(map|newspapers|deed-of-gift|exhibits|lessons|partners)\/?(?:[?#]|$)/.exec(
      request.url ?? "",
    )?.[1];
    const key = list === "deed-of-gift" ? "deed" : (list as Exclude<HideablePageKey, "deed">);
    if (list !== undefined && !hides(stored, key)) {
      const drawn = await standardList(site, stored, look, list, request.url ?? "");
      if (drawn === "unavailable") return undefined;
      if (drawn !== undefined) return drawn;
    }
    // An old link to an exhibit that has closed (S-2940): that, and nothing else of it.
    if (address !== undefined) {
      const closed = await exhibitClosed(site, address);
      if (closed === "unavailable") return undefined;
      if (closed)
        return (await import("./public-exhibits.js")).closedPage(look, !hides(stored, "exhibits"));
    }
    return notFoundPage(look);
  }

  /** Whether a past exhibit had a page, or its touch screen, at this address. */
  async function exhibitClosed(
    site: PublicSite,
    address: string,
  ): Promise<boolean | "unavailable"> {
    if (!slots.take()) return "unavailable";
    try {
      const { readPublicExhibitClosed } = await import("@oculus/db/on-demand");
      const at = address.replace(/\/touch(?:\/.*)?$/, "");
      const { organizationId, siteId } = site;
      return await readPublicExhibitClosed(options.db, organizationId, siteId, at, timeLimit);
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicExhibitClosed",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  }

  /** The site's published exhibits (T-207e); `undefined`: no such page of them. */
  async function exhibitList(
    site: PublicSite,
    look: Look,
    url: string,
  ): Promise<PageReply | undefined | "unavailable"> {
    const { exhibitsPage, exhibitsPageAsked } = await import("./public-exhibits.js");
    const asked = exhibitsPageAsked(url);
    if (asked === undefined) return undefined;
    if (!slots.take()) return "unavailable";
    const found: ShownExhibit[] = [];
    try {
      const { readPublicExhibits } = await import("@oculus/db/on-demand");
      // Those still on view, or with no last day: one that closed leaves the site (S-2940).
      const { organizationId: org, siteId } = site;
      const today = new Date(now());
      for (let page = 1; page <= EXHIBIT_READS; page++) {
        const which = { now: today, past: false, page };
        const some = await readPublicExhibits(options.db, org, siteId, which, timeLimit);
        found.push(...some.exhibits);
        if (some.exhibits.length === 0 || found.length >= some.total) break;
      }
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicExhibits",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
    const cards = await loadExhibitCards();
    const shownAt = cards.cardReader(cardReads(site, {}, look));
    return exhibitsPage(look, found, asked, { ...cards, shownAt });
  }

  /**
   * An exhibit's page with the names in its text linked to their records
   * (S-2450), each asked of the public reader first. As it was when the
   * exhibit has that off, or when the names can't be read now.
   */
  async function withNames(
    site: PublicSite,
    page: SitePage,
    found: PublicSitePage,
  ): Promise<readonly [SitePage, PublicSitePage]> {
    const { listDb } = options;
    const { blueprint } = page;
    const exhibit = passedPart("exhibit", found.exhibit?.exhibit);
    if (listDb === undefined || blueprint === undefined || exhibit === undefined) {
      return [page, found];
    }
    if (exhibit.linkNames === false || !slots.take()) return [page, found];
    try {
      const { linkNames, nameIndex, namedOn } = await import("./public-name-links.js");
      const { organizationId, siteId } = site;
      const listed = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return listNamedCandidates(tx, organizationId, siteId);
      });
      const index = nameIndex(listed);
      const known = new Set<string>(found.publicRecords);
      const named = namedOn(blueprint, index);
      // Read together (S-1451): one by one, a page of forty names was hundreds of questions a visit.
      const read = await readPublicRecords(
        options.db,
        organizationId,
        siteId,
        named.filter((id) => isRecordId(id)).filter((id) => !known.has(id)),
        { baseUrl: `${site.origin}/records/`, ...timeLimit },
      );
      const readNow = new Set<string>(read.keys());
      const shown = named.filter((id) => known.has(id) || readNow.has(id));
      if (shown.length === 0) return [page, found];
      const linked: PublicSitePage = {
        ...found,
        publicRecords: [...new Set([...found.publicRecords, ...shown])],
      };
      const from = elsewhereRead.get(found);
      if (from !== undefined) elsewhereRead.set(linked, from);
      return [{ ...page, blueprint: linkNames(blueprint, index, new Set(shown)) }, linked];
    } catch (error) {
      failed("nameLinks", error);
      return [page, found];
    } finally {
      slots.give();
    }
  }

  /** One of the site's own pages, drawn with its exhibit's header if it has one; `undefined`: can't be read now. */
  async function ownPage(
    site: PublicSite,
    stored: PublicSiteLook,
    siteLook: Look,
    pageAsStored: SitePage,
    foundAsStored: PublicSitePage,
    request: { readonly url?: string; readonly cookie?: string },
    /** A lesson's printable version (T-209d). */
    print = false,
    /** Under a preview link (T-207l): its form can't be sent, and it opens no popup. */
    preview = false,
    /** How many records a random block's page carries at least (S-1004). */
    randomAtLeast = 0,
  ): Promise<PageReply | undefined> {
    const [page, found] = await withNames(site, pageAsStored, foundAsStored);
    const own = found.exhibit?.own;
    // An exhibit's page has the exhibit's own header and menus (T-207c).
    const look =
      own === undefined ? siteLook : ((await lookOfExhibit(site, stored, own)) ?? siteLook);
    const images = await pageImages(site, page, found);
    if (images === "unavailable") return undefined;
    const media = await pageMedia(site, page, found);
    if (media === "unavailable") return undefined;
    const collections = await pageCollections(
      site,
      page,
      found,
      look,
      // Its records maps' filters and page (S-494): from the address asked for.
      Object.fromEntries(
        new URLSearchParams(/\?([^#]*)/.exec(request.url ?? "")?.[1] ?? "").entries(),
      ),
      randomAtLeast,
    );
    const form =
      forms !== undefined && formOfPage(page) !== undefined
        ? { token: preview ? "" : seal.seal(site.siteId, page.id, formClock()) }
        : undefined;
    // The home page, and an exhibit's main page, may have a header picture of their own (T-209a).
    const isHome = own === undefined ? page.address === HOME_PAGE_ADDRESS : found.exhibit?.at === 0;
    return sitePage(
      isHome ? { ...look, onHome: true } : look,
      page,
      found,
      images,
      media,
      collections,
      form,
      200,
      preview
        ? new Set(page.popup === undefined ? [] : [page.popup.globalId])
        : closedPopups(readOculusCookie(request.cookie, OCULUS_COOKIES.popups)),
      site.origin,
      print,
    );
  }

  /** A page of the exhibit a preview link shows (T-207l); the same page for any link that opens nothing. */
  async function previewed(
    site: PublicSite,
    stored: PublicSiteLook,
    look: Look,
    request: { readonly url?: string; readonly cookie?: string },
    secret: string,
  ): Promise<PageReply | "unavailable"> {
    const { previewAddress, previewClosedPage, previewName, previewPage } =
      await import("./public-preview.js");
    const url = request.url ?? "";
    const cover = await readPreview(site, secret);
    if (cover === "unavailable") return "unavailable";
    const name = previewName(url);
    if (cover?.exhibit?.at !== 0) return previewClosedPage(look);
    const { parts } = cover.exhibit;
    const address = name === undefined ? undefined : previewAddress(parts, name);
    if (address === undefined) return notFoundPage(look);
    const found = address === parts[0]?.address ? cover : await readPreview(site, secret, address);
    if (found === "unavailable") return "unavailable";
    const page = passedPart("page", found?.page);
    if (found === undefined || page?.address !== address) return notFoundPage(look);
    const print = page.lesson !== undefined && /[?&]print=1(?:[&#]|$)/.test(url);
    const drawn = await ownPage(site, stored, look, page, found, request, print, true);
    if (drawn === undefined) return "unavailable";
    return previewPage(drawn, {
      secret,
      parts,
      origin: site.origin,
      endsAt: found.endsAt,
      ...(look.language === undefined ? {} : { language: look.language }),
    });
  }

  /**
   * The exhibit a touch address is under (T-207q), and what of it is asked
   * for. Undefined when visitors can see no such exhibit: only its own main
   * page has a touch screen, and only while it is published.
   */
  async function touchedExhibit(site: PublicSite, look: Look, url: string | undefined) {
    const touch = await import("./public-touch.js");
    const place = touch.touchPlace(url);
    if (place === undefined) return undefined;
    const cover = await readPage(site, place.cover);
    if (cover === "unavailable") return "unavailable";
    const exhibit = passedPart("exhibit", cover?.exhibit?.exhibit);
    if (cover?.exhibit?.at !== 0 || exhibit === undefined) return undefined;
    const parts = cover.exhibit.parts.filter((p) => isPageAddress(p.address));
    const view = {
      cover: place.cover,
      parts,
      title: exhibit.title,
      origin: site.origin,
      ownHeader: exhibit.header !== undefined,
      idleMinutes: exhibit.touchMinutes ?? touch.TOUCH_IDLE_MINUTES,
      ...(look.language === undefined ? {} : { language: look.language }),
    };
    return { ...touch, place, cover, parts, view, own: cover.exhibit.own };
  }

  /** An exhibit's page on its touch screen (T-207q): drawn as for every visitor, then as public-touch.ts lets it be. */
  async function touchScreen(
    site: PublicSite,
    stored: PublicSiteLook,
    look: Look,
    request: { readonly url?: string; readonly cookie?: string },
  ): Promise<PageReply | undefined | "unavailable"> {
    const touch = await touchedExhibit(site, look, request.url);
    if (touch === undefined || touch === "unavailable") return touch;
    const { cover, parts, place, touchBody, touchName, view } = touch;
    if (place.item !== undefined) return undefined;
    const name = place.page ?? "";
    const address = parts.find((p) => touchName(place.cover, p.address) === name)?.address;
    if (address === undefined) return undefined;
    const found = address === place.cover ? cover : await readPage(site, address);
    if (found === "unavailable") return "unavailable";
    const page = passedPart("page", found?.page);
    if (found === undefined || page?.address !== address) return undefined;
    const drawn = await ownPage(site, stored, look, page, found, request);
    if (drawn === undefined) return "unavailable";
    return redrawnPage(drawn, (body) =>
      touchBody(body, { ...view, regular: `${site.origin}${address}`, page: name }),
    );
  }

  /** The site's newspaper titles, deed forms (T-205c) or published exhibits (T-207e); `undefined`: no such page of them. */
  async function standardList(
    site: PublicSite,
    stored: PublicSiteLook,
    look: Look,
    list: string,
    url: string,
  ): Promise<PageReply | undefined | "unavailable"> {
    if (list === "map") return fullMapPage(site, look, url);
    if (list === "exhibits") return exhibitList(site, look, url);
    if (list === "partners") return partnerList(site, look, url);
    const { deedFormsPage, newspapersPage } = await import("./public-standard-lists.js");
    if (list === "deed-of-gift") {
      const found = await options.deedForms?.deedFormsForSite(
        { organizationId: site.organizationId, actor: DEED_FORM_ACTOR },
        site.siteId,
      );
      // An install without the online form has no such page, as before.
      if (found?.ok !== true) return undefined;
      const contact = Object.values(stored.pageAddresses ?? {}).includes("/contact");
      return deedFormsPage(look, found.value, contact);
    }
    const listDb = options.listDb;
    if (listDb === undefined) return undefined;
    if (list === "lessons") return lessonsList(site, look, listDb, url);
    const asked = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "").getAll("page");
    const page = asked.length > 1 ? "bad" : parseBrowsePage(asked[0]);
    if (page === "bad") return undefined;
    if (!slots.take()) return "unavailable";
    try {
      const { listShownNewspaperTitles } = await import("@oculus/db/newspapers");
      const found = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return listShownNewspaperTitles(tx, site.organizationId, site.siteId, {
          offset: (page - 1) * BROWSE_PAGE_SIZE,
          limit: BROWSE_PAGE_SIZE,
        });
      });
      const pages = Math.max(1, Math.ceil(found.total / BROWSE_PAGE_SIZE));
      if (page > pages) return undefined;
      const titles: { id: string; title: string }[] = [];
      for (const id of found.ids) {
        // Through the public reader: only a title public now, by its public title.
        const title = (await partText(site, id))?.title;
        if (title !== undefined) titles.push({ id, title });
      }
      return newspapersPage(look, titles, { page, pages });
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicNewspaper",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  }

  /** The site's published lessons, narrowed as the address asks (T-209d). */
  async function lessonsList(
    site: PublicSite,
    look: Look,
    listDb: NonNullable<PublicPageOptions["listDb"]>,
    url: string,
  ): Promise<PageReply | undefined | "unavailable"> {
    const { LESSONS_ON_A_PAGE, askedLessons, lessonsPage } = await loadLessons();
    const asked = askedLessons(url);
    if (asked === undefined) return undefined;
    if (!slots.take()) return "unavailable";
    try {
      const { listPublishedLessons } = await import("@oculus/db/lessons");
      const found = await listDb.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_catalog.set_config('statement_timeout', ${String(options.timeLimitMs ?? 5_000)}, true)`,
        );
        return listPublishedLessons(tx, site.organizationId, site.siteId, {
          ...asked,
          offset: (asked.page - 1) * LESSONS_ON_A_PAGE,
          limit: LESSONS_ON_A_PAGE,
        });
      });
      return lessonsPage(look, found, asked);
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicLessons",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  }

  /** The site's partner collections (T-216); `undefined`: no partner is on, or no such page of them. */
  async function partnerList(
    site: PublicSite,
    look: Look,
    url: string,
  ): Promise<PageReply | undefined | "unavailable"> {
    const { PARTNER_RECORDS_ON_A_PAGE, askedPartners, partnersPage } =
      await import("./public-partners.js");
    const asked = askedPartners(url);
    if (asked === undefined) return undefined;
    if (!slots.take()) return "unavailable";
    try {
      const { readPublicPartners, readPublicPartnerRecords } =
        await import("@oculus/db/partner-collections");
      const { organizationId: org, siteId } = site;
      const partners = await readPublicPartners(options.db, org, siteId, timeLimit);
      if (partners.length === 0) return undefined;
      const { wordsQuery } = await import("@oculus/core/partner-collections");
      const query = wordsQuery(asked.text);
      const found =
        query === undefined && asked.partner === undefined
          ? undefined
          : await readPublicPartnerRecords(
              options.db,
              org,
              siteId,
              {
                ...(asked.partner === undefined ? {} : { partner: asked.partner }),
                ...(query === undefined ? {} : { query }),
                limit: PARTNER_RECORDS_ON_A_PAGE,
                offset: (asked.page - 1) * PARTNER_RECORDS_ON_A_PAGE,
              },
              timeLimit,
            );
      return partnersPage(look, partners, asked, found);
    } catch (error) {
      log({
        event: "service_error",
        operation: "publicPartners",
        name: error instanceof Error ? error.constructor.name.slice(0, 40) : "unknown",
      });
      return "unavailable";
    } finally {
      slots.give();
    }
  }

  /** Counts a page drawn for a visitor by its address (S-626): how many, never who. */
  function countPage(request: UsageRequest, site: PublicSite, address: string): void {
    options.usage?.count(
      request,
      { organizationId: site.organizationId, siteId: site.siteId, kind: "page", subject: address },
      site.origin,
    );
  }

  /** The routes, a list page's counted when its first page is drawn (S-626; paging isn't a new visit). */
  function countedRoutes(routes: OculusRoute[]): OculusRoute[] {
    if (options.usage === undefined) return routes;
    return routes.map((route) =>
      route.method !== "GET" || !COUNTED_LISTS.has(route.path)
        ? route
        : {
            ...route,
            handler: async (request, reply) => {
              const answer: unknown = await route.handler(request, reply);
              const page = request.query.page;
              // Narrowing Browse isn't a new visit either (S-1060).
              // Nor is a letter, a tab or a search of a list (S-2900).
              const narrowed = [...BROWSE_FILTERS, "letter", "list", "q", "view"].some(
                (name) => (request.query[name] ?? "") !== "",
              );
              // The site alone, never `siteOf`: that would count the visit against its limit twice (S-1594).
              const site = byOrigin.get(originOf(request) ?? "");
              if (
                site !== undefined &&
                isShownPage(answer) &&
                !narrowed &&
                (page === undefined || page === "1")
              ) {
                countPage(request, site, route.path);
              }
              return answer;
            },
          },
    );
  }
}

/** The lists a site draws at fixed addresses, counted as pages (S-626). */
const COUNTED_LISTS: ReadonlySet<string> = new Set([
  "/browse",
  "/people",
  "/places",
  "/collections",
  "/books",
  "/dictionary",
  "/portal",
  "/map",
]);

/** A page that was found and drawn: not a redirect, a page-not-found or a sign-in. */
function isShownPage(answer: unknown): answer is PageReply {
  return isPageReply(answer) && answer.status === 200 && answer.location === undefined;
}

// ---------------------------------------------------------------------------
// Folded in from home-banner.ts (one-request start-up budget, D-273).

/**
 * The home page's banner (John, 2026-12-07): a band the full width of the
 * screen above the site's header and menu, with the sign-in screen's
 * artifact icons falling through it (T-124), each falling, drifting and
 * turning at its own pace. Decoration only (`aria-hidden`); with "reduce
 * motion" on the icons stay still.
 *
 * The public pages allow no inline styles (style-src 'self'), so each
 * icon's place and pace are `nth-child` rules in the site's stylesheet
 * (`homeBannerCss`), fixed numbers; which drawings fall changes each day
 * (`homeBannerIcons`). The icons are drawn inline (`artifactIconHtml`), so
 * the band costs no extra requests: no script, nothing from elsewhere.
 */

/** How high the band is when nobody says, in pixels (core's HEADER_PICTURE_HEIGHTS, loaded only by staff). */
export const HEADER_BAND_HEIGHTS = { usual: 160, phone: 96 } as const;

/** How many icons are in the band at once. */
export const HOME_BANNER_ICONS = 36;
const SIZES = [32, 40, 48, 56] as const;
const DURATION_SECONDS = 9;

/** A small seeded generator, so the layout is the same on every page load. */
function seeded(seed: number): () => number {
  let state = seed % 2147483647 || 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** Whether this is a home page with a header picture of its own (T-209a). */
function onOwnHome(look: Look): boolean {
  return look.onHome === true && look.headerFooter?.homePicture !== undefined;
}

/** The picture of this page's header, as the site chose it. */
function headerPictureOf(look: Look): HeaderPicture | undefined {
  return onOwnHome(look) ? look.headerFooter?.homePicture : look.headerFooter?.picture;
}

/** Where a header's picture is (T-206b); beside a sidebar header there is only above. */
function headerBandPlace(
  look: Look,
  picture = headerPictureOf(look),
): "above" | "behind" | "below" {
  return look.header.style === "sidebar" ? "above" : (picture?.place ?? "above");
}

/** The header's picture (T-206b): the falling icons unless the site chose another, or none. */
function headerBandHtml(look: Look): SafeHtml | "" {
  const picture = headerPictureOf(look);
  switch (picture?.kind ?? "icons") {
    case "none":
      return "";
    case "color":
      return html`<div class="home-banner" aria-hidden="true"></div>`;
    case "image": {
      const image = look.headerFooter?.pictures?.images.get(picture?.recordId ?? "");
      if (image !== undefined) {
        return html`<div class="home-banner home-banner-image">
          <img
            src="${pictureSrc(new Set(), image.recordId, image.fileId)}"
            alt="${picture?.description ?? ""}"
          />
        </div>`;
      }
      const shown = look.headerFooter?.pictures?.media.get(picture?.mediaId ?? "");
      // One taken away, or not scanned yet: no band, never a broken picture.
      if (shown === undefined) return "";
      return html`<div class="home-banner home-banner-image">
        <img
          src="/site/media/${shown.mediaId}?v=${shown.version}"
          alt="${picture?.description ?? ""}"
          width="${shown.width}"
          height="${shown.height}"
        />
      </div>`;
    }
    case "icons":
      return html`<div class="home-banner" aria-hidden="true">
        ${homeBannerIcons().map((id) => html`<span>${artifactIconHtml(id)}</span>`)}
      </div>`;
  }
}

/**
 * The size, color and place of a header's picture the site chose (T-206b):
 * nothing for a site that chose nothing, so its stylesheet is as it was.
 * One stylesheet serves every page, so where the home page has a picture of
 * its own (T-209a) each picture's rules are for its own pages.
 */
function headerBandCss(look: Look): string {
  const { picture, homePicture } = look.headerFooter ?? {};
  if (homePicture === undefined) return bandRules(look, picture, "");
  return (
    bandRules(look, picture, "body:not(.on-home)") + bandRules(look, homePicture, "body.on-home")
  );
}

/**
 * One picture's rules, on the pages `body` chooses. Behind the header, the
 * header's parts keep the header's own ground, so their words are as easy
 * to read as without a picture.
 */
function bandRules(look: Look, picture: HeaderPicture | undefined, body: string): string {
  if (picture === undefined || picture.kind === "none") return "";
  const at = body === "" ? "" : `${body} `;
  const behind = `${body}.picture-behind`;
  const { usual, phone } = HEADER_BAND_HEIGHTS;
  const high = `${String(picture.height ?? usual)}px`;
  const low = `${String(picture.phoneHeight ?? phone)}px`;
  const c = look.colors;
  const ground = headerGround(look);
  const page =
    picture.width === "page" ? `;max-width:${PAGE_WIDTH};margin-left:auto;margin-right:auto` : "";
  const fill = picture.color === undefined ? "" : `;background:${color(c[picture.color])}`;
  // With a menu that stays in view (T-209a) the page begins under the picture whatever the
  // header's height; else the header is as high as the picture.
  const stays = look.headerFooter?.sticky === true;
  const holds = (height: string) =>
    stays
      ? `${behind} .header-room{height:${height}}`
      : `${behind} .site-header{min-height:${height}}`;
  const onPhones = (rules: string) => `@media (max-width:47.99rem){${rules}}`;
  return [
    `${at}.home-banner{height:${high}${page}${fill}}`,
    onPhones(`${at}.home-banner{height:${low}}`),
    ".home-banner-image img{display:block;width:100%;height:100%;object-fit:cover}",
    ...(headerBandPlace(look, picture) === "behind"
      ? [
          `${behind} .home-banner{position:absolute;left:0;right:0}.picture-behind .site-shell{position:relative}`,
          stays
            ? `${behind} .site-header:not(.stay-bar){background:none;position:relative}${holds(high)}`
            : `${behind} .site-header{background:none;min-height:${high};box-sizing:border-box;position:relative}`,
          // One built in the page builder: each of its elements has the ground, and the picture shows between them.
          `.picture-behind .site-header>:not(.menu-toggle,.bpb),.picture-behind .site-header-bp .bpb-widget{background:${ground};padding:0.5rem 0.75rem;box-sizing:border-box;border-radius:${px(look.shape.corner, 0, 12)}}`,
          onPhones(holds(low)),
        ]
      : []),
  ].join("");
}

/** The color a header is on: its own, or the page's where the theme gives it none. */
const headerGround = (look: Look): string =>
  color(look.header.style === "plain" ? look.colors.page : look.colors.headerBackground);

/**
 * The menu kept in view as visitors scroll (T-209a), for a header that asks
 * for it; nothing else's stylesheet changes. No script: the header itself is
 * laid out as if it weren't there (`display: contents`), so the row that has
 * the menu can stay at the top of the whole page, and the rest of the header
 * scrolls away as before.
 *
 * - It never covers what has the keyboard's focus: whatever is scrolled to
 *   stops below it (`scroll-padding`), and a menu left open closes as the
 *   focus moves on into the page.
 * - On a phone it is the name and the Menu button alone, and an open menu
 *   scrolls by itself. On a very low window (a phone on its side, or a page
 *   enlarged four times) nothing stays, so there is room to read.
 * - Beside a sidebar header there is nothing to cover: the column stays.
 */
function stayingMenuCss(look: Look): string {
  if (look.headerFooter?.sticky !== true) return "";
  const ground = headerGround(look);
  const line = `${RULES.get(look.header.rule) ?? "none"} ${color(look.colors.border)}`;
  const rows = ".header-stays>.bpb>*,.header-stays>.builder-page>*";
  const wide = "@media screen and (min-width:48rem)";
  const phone = "@media screen and (max-width:47.99rem)";
  // Each by itself: a browser that doesn't know `:has` leaves out only its own rule.
  const usual = ".header-stays>.site-header.stay-bar";
  const row = ".header-stays>.bpb>:has(.menu-toggle)";
  const bars = [usual, row, ".header-stays>.builder-page>:has(.menu-toggle)"];
  const bar = (rules: string, after = "") => bars.map((b) => `${b}${after}{${rules}}`).join("");
  // Room under the bar for what is scrolled to: more than a bar takes, and on a phone all it may take.
  const room = "10rem";
  const phoneRoom = "40vh";
  const isSide = look.header.style === "sidebar";
  const gone = ".site-shell:has(:is(main,.site-footer) :focus-visible) .header-stays";
  return [
    "header.header-stays,.header-stays>.bpb,.header-stays>.builder-page{display:contents}",
    // A row has the header's ground unless it has a color of its own; with a picture behind the
    // header only the menu's row does, and the picture shows around the rest.
    `:where(body:not(.picture-behind) :is(${rows}),${row}){background-color:${ground}}`,
    ".header-stays>.site-header:not(.stay-bar){border-bottom:0;padding-top:0.5rem;padding-bottom:0.5rem}",
    `${usual}{background-color:${ground}}`,
    bar(`border-bottom:${line};box-sizing:border-box`),
    ".header-room{float:left;width:0}.picture-behind main{clear:left}",
    `.picture-behind ${usual}{min-height:0;background:${ground}}.picture-behind ${usual}>:not(.menu-toggle,.menu-button){background:none;padding:0}`,
    ".picture-behind .header-stays>.site-header:not(.stay-bar){min-height:0}",
    `@media screen and (min-height:30rem){${isSide ? "@media (max-width:47.99rem)" : "@media all"}{html{scroll-padding-top:${room}}${bar("position:sticky;top:0;z-index:15")}}}`,
    // The drop-downs of a bar that stays can't be scrolled to: they scroll themselves.
    `${wide}{.header-stays .sub-menu{max-height:calc(100vh - 8rem);overflow-y:auto}}`,
    // Left open when the focus moved into the page: out of its way.
    `${gone} details[open]>.sub-menu{display:none}`,
    [
      `${phone}{html{scroll-padding-top:${phoneRoom}}`,
      bar(`max-height:${phoneRoom};overflow-y:auto`),
      `${usual}{padding-top:0.4rem;padding-bottom:0.4rem;flex-wrap:nowrap;gap:0.75rem}`,
      ".header-stays :is(.site-brand,.bpb-column){min-width:0}.header-stays .site-brand{overflow-wrap:anywhere}",
      ".header-stays .site-brand a{font-size:1.15rem;line-height:1.25}.header-stays .menu-button{flex:none;white-space:nowrap}",
      ".header-stays .site-logo{max-height:2.25rem}",
      // One built in the page builder: its columns side by side, two on one line, the menu's last.
      `${row}>.bpb-container{align-items:center;flex-wrap:wrap}${row}:not(:has(>.bpb-container>.bpb-column:nth-child(3),.menu-toggle:checked))>.bpb-container{flex-wrap:nowrap}`,
      `${row}>.bpb-container>.bpb-column{width:auto;flex:0 1 auto}${row}>.bpb-container>.bpb-column:has(.menu-toggle){margin-left:auto;flex:none}`,
      `${row}>.bpb-container>.bpb-column>.bpb-column__wrap{padding-top:0.3rem;padding-bottom:0.3rem}`,
      // Open, the menu has the whole screen, and lines of its own.
      bar("max-height:100vh;max-height:100dvh", ":has(.menu-toggle:checked)"),
      `${usual}:has(.menu-toggle:checked){flex-wrap:wrap}`,
      `${row}:has(.menu-toggle:checked)>.bpb-container{flex-wrap:wrap}${row}>.bpb-container>.bpb-column:has(.menu-toggle:checked){width:100%;flex-basis:100%}`,
      `${gone} .menu-toggle:checked~:is(.site-nav,.nav-fold){display:none}`,
      "}",
    ].join(""),
    ...(isSide
      ? [
          [
            `${wide}{.header-sidebar header.header-stays{display:block;grid-area:header;background:${ground};border-right:${line}}`,
            ".header-sidebar .header-stays>.site-header{border:0}",
            bar("position:sticky;top:0;z-index:1;max-height:100vh;overflow-y:auto;border-bottom:0"),
            ".header-sidebar .header-stays .sub-menu{position:static;max-height:none;background:none;border:0}}",
          ].join(""),
        ]
      : []),
  ].join("");
}

/**
 * Secondary menus (T-206c), for a site that has any: on a phone one in the
 * header shows inside the Menu button under its own name, and on a page a
 * menu's drop-downs open in the page, on the page's own ground.
 */
function secondaryMenuCss(look: Look): string {
  if (look.menus?.more === undefined) return "";
  return [
    ".nav-fold{display:none}main .site-nav .sub-menu{position:static;background:none;border:0}",
    "@media (max-width:47.99rem){.nav-folded{display:none}.menu-toggle:checked~.nav-fold{display:block;flex-basis:100%}.site-header .nav-fold .site-nav{display:block}.nav-fold p{margin:1rem 0 0.25rem;font-weight:700}}",
  ].join("");
}

/** The drawings falling today, one per icon place. */
export function homeBannerIcons(day: number = Math.floor(Date.now() / 86_400_000)): string[] {
  const drawings = ARTIFACT_ICONS.filter((icon) => icon.palette === "");
  if (drawings.length === 0) return [];
  const start = Math.abs(day * 37) % drawings.length;
  const out: string[] = [];
  for (let index = 0; index < HOME_BANNER_ICONS; index += 1) {
    const icon = drawings[(start + index * 7) % drawings.length];
    if (icon !== undefined) out.push(icon.id);
  }
  return out;
}

/** The band's rules: its size, the falling and turning, and each icon's place. */
export function homeBannerCss(): string {
  const random = seeded(20261207);
  const rules: string[] = [
    ".home-banner{position:relative;width:100%;height:10rem;overflow:hidden;background:#f3f5f9}",
    "@media (max-width:47.99rem){.home-banner{height:6rem}}",
    ".home-banner>span{position:absolute;top:-4rem;display:block;animation:home-fall 9s linear infinite;will-change:top,transform}",
    ".home-banner svg{display:block;width:100%;height:100%;transform:rotate(var(--turn));animation:inherit;animation-name:home-spin}",
    "@keyframes home-fall{from{top:-4rem;transform:translateX(0)}to{top:calc(100% + 1rem);transform:translateX(var(--drift))}}",
    "@keyframes home-spin{from{transform:rotate(var(--turn))}to{transform:rotate(calc(var(--turn) + var(--spin)))}}",
  ];
  for (let index = 0; index < HOME_BANNER_ICONS; index += 1) {
    const size = SIZES[Math.floor(random() * SIZES.length)] ?? 40;
    const duration = DURATION_SECONDS * (0.85 + random() * 0.3);
    const phase = (index * 0.6180339887) % 1; // even spacing in time
    const across = (index * 0.7548776662) % 1; // even spacing across
    const spin = (random() < 0.5 ? -1 : 1) * (120 + random() * 240);
    const drift = Math.round((random() * 2 - 1) * 30);
    const turn = Math.round(random() * 360);
    const rest = Math.round(((index * 0.569840291) % 1) * 80);
    rules.push(
      `.home-banner>span:nth-child(${String(index + 1)}){left:calc(${(across * 100).toFixed(2)}% - ${String(Math.round(size * 0.5))}px);width:${String(size)}px;height:${String(size)}px;animation-duration:${duration.toFixed(2)}s;animation-delay:${(-phase * duration).toFixed(2)}s;--drift:${String(drift)}px;--turn:${String(turn)}deg;--spin:${String(Math.round(spin))}deg;--rest:${String(rest)}%}`,
    );
  }
  rules.push(
    "@media (prefers-reduced-motion:reduce){.home-banner>span,.home-banner svg{animation:none}.home-banner>span{top:var(--rest)}}",
  );
  return rules.join("");
}
