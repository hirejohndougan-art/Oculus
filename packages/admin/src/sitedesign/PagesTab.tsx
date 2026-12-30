/**
 * Design › Pages (T-084d2, D-161): the site's own pages, such as "About
 * us" or "Visit", each a title, an address on the site (`/about`) and a
 * list of blocks: headings, text, a record's image with its required text
 * description, and lists of links. The lists are read a screenful at a time
 * and a page whole when it is opened (T-208c, D-1032); what is changed here
 * is saved together in the design's draft (`PUT /api/sites/:id/design/pages`,
 * D-149), each page with the version it was read at, and published with the
 * rest of the design.
 *
 * `?page=<id>` opens that page for editing (the public site's edit bar,
 * T-087a).
 *
 * The collection blocks (T-085c): a search box, browse facets, an item
 * grid, a finding-aid tree, a featured item and recent additions, each with
 * its settings; a record is chosen by its ID or found by words
 * (`GET /api/records?q=`, the staff list, so only records the person may
 * see). What visitors see of them is decided by the public pages (D-080).
 *
 * **Global blocks** (T-088f2, D-172): named lists of blocks kept with the
 * pages, edited once here and placed on any page as a "Global block"; one
 * still placed can't be removed (the pages that place it are named).
 *
 * A form block (T-088h3b, D-173) puts one of the three forms on a page (a
 * contact form, a research request or a donation offer, each with its
 * fixed fields), with an optional introduction; a page holds at most one.
 * What visitors send arrives in Public submissions.
 *
 * The server checks the pages whole (core's `validateSitePages`): addresses
 * the public site already uses are refused, and so is any markup; its
 * reasons are shown by the page and block they are about. Every value is
 * plain text, here and on the public pages.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { layoutBlocks, type PageLayout } from "@oculus/core/builder";
import { elementBlocks, type BlueprintPage } from "@oculus/core/blueprint";
import {
  HIDEABLE_PAGE_KEYS,
  keptPageAt,
  standardPage,
  type HideablePageKey,
  type StandardPageKey,
} from "@oculus/core/standard-page-list";
import { STARTER_PAGE_ADDRESSES, missingStandardPages } from "@oculus/core/starter-site";
import { EN_READING } from "@oculus/core/reading-words";
import { EMPTY_BUILT } from "../builder/pages";
import type { RichBlock, RichRun } from "../builder/richtext";
import { api, problemText } from "../api";
import { LATE_WORDS, addScreenWords, t } from "../i18n";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import type { ListedRecord } from "../records/model";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { usePublicAccess } from "../sitesettings/publicAccess";
import styles from "./SiteDesign.module.css";
import { LEGAL_FEATURES, bracketsIn, newLegalPage, type LegalFeature } from "./legal-starters";
import { PageList, ShowMore, type ListedPage } from "./PageList";
import { AskBeforeLeaving } from "./AskBeforeLeaving";
import { SaveProblems } from "./SaveProblems";
import { LessonFields, lessonOf, lessonRowOf, type LessonRow } from "./LessonFields";
import { PartPicker, type FreshPart } from "./PartPicker";
import {
  changedSince,
  namedParts,
  readPart,
  sitePagesKey,
  usePagesSummary,
  usePartList,
  useSavePages,
  type PagesSummary,
} from "./pageLists";
import { LinkFields, linkItemOf, linkRowOf, newKey, reasonsAt, type LinkRow } from "./links";
import {
  LEGAL_PAGES,
  MAX_FILMSTRIP_ITEMS,
  MAX_MAP_PLACES,
  MAX_GRID_ITEMS,
  MAX_POSTCARD_MESSAGE,
  FORM_KINDS,
  MAX_FORM_INTRO,
  MAX_MENU_LABEL,
  MAX_RECENT_ITEMS,
  MAX_RANDOM_ITEMS,
  RANDOM_KINDS,
  MAX_SEARCH_LABEL,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_TITLE,
  MAX_POPUP_TITLE,
  MAX_GLOBAL_BLOCK_BLOCKS,
  MAX_GLOBAL_BLOCK_NAME,
  type GlobalBlock,
  type FormKind,
  type RandomKind,
  type PageBlock,
  type SitePage,
  type SitePageBlock,
} from "./types";

addScreenWords(EN_READING, LATE_WORDS);

export type BlockType = SitePageBlock["type"];

/** One block as edited; only the fields of its type are sent. */
export interface BlockRow {
  readonly key: number;
  readonly type: BlockType;
  readonly level: "2" | "3";
  /** A heading's words, or a text block's paragraphs separated by blank lines. */
  readonly text: string;
  readonly recordId: string;
  readonly description: string;
  readonly caption: string;
  readonly links: readonly LinkRow[];
  /** An item grid's or recent additions' number of records, as typed. */
  readonly count: string;
  /** A film strip's record IDs, as typed (T-086c). */
  readonly frames: readonly string[];
  /** A placed global block's ID (T-088f1), kept as it is. */
  readonly globalId: string;
  /** A form block's kind (T-088h3b). */
  readonly kind: FormKind;
  /** A "Random items" block's kind of record, "" for any (S-189b). */
  readonly recordKind: RandomKind | "";
  /** A record's files: its recordings to play, or all of them to download (T-200d3). */
  readonly show: "play" | "download";
  /** A records map's "Use linked places' positions" (S-494, D-638): off when left out. */
  readonly linkedPlaces?: boolean;
  /** A map's tour, kept as the page builder made it (T-214). */
  readonly tour?: Extract<SitePageBlock, { readonly type: "map" }>["tour"];
}

interface PageRow {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly BlockRow[];
  /** The global block shown as the page's popup, or "" for none (T-088g). */
  readonly popupGlobalId: string;
  readonly popupTitle: string;
  /** A builder page's layout (T-131g), kept as read: only the builder edits it. */
  readonly layout?: PageLayout;
  readonly blueprint?: BlueprintPage;
  /** Kept as read (T-205a): the server refuses a page without them. */
  readonly locks?: SitePage["locks"];
  /** Not ready (T-205b): publishing leaves it out. */
  readonly draft?: true;
  /** What makes it a lesson for a class (T-209d); left out on any other page. */
  readonly lesson?: LessonRow;
}

export const BLOCK_CHOICES: readonly { id: BlockType; label: string }[] = [
  {
    id: "heading",
    get label() {
      return t("admin.sitedesign.pages_tab.heading");
    },
  },
  {
    id: "text",
    get label() {
      return t("admin.sitedesign.pages_tab.text");
    },
  },
  {
    id: "image",
    get label() {
      return t("admin.sitedesign.pages_tab.a_record_s_image");
    },
  },
  {
    id: "media",
    get label() {
      return t("admin.sitedesign.pages_tab.an_image_from_the_site_s");
    },
  },
  {
    id: "links",
    get label() {
      return t("admin.sitedesign.pages_tab.list_of_links");
    },
  },
  {
    id: "form",
    get label() {
      return t("admin.sitedesign.pages_tab.a_form");
    },
  },
];

/** The collection blocks (T-085): pages only, never headers and footers. */
export const COLLECTION_CHOICES: readonly { id: BlockType; label: string }[] = [
  {
    id: "search",
    get label() {
      return t("admin.sitedesign.pages_tab.search_box");
    },
  },
  {
    id: "facets",
    get label() {
      return t("admin.sitedesign.pages_tab.browse_facets");
    },
  },
  {
    id: "items",
    get label() {
      return t("admin.sitedesign.pages_tab.item_grid");
    },
  },
  {
    id: "tree",
    get label() {
      return t("admin.sitedesign.pages_tab.finding_aid_tree");
    },
  },
  {
    id: "featured",
    get label() {
      return t("admin.sitedesign.pages_tab.featured_item");
    },
  },
  {
    id: "recent",
    get label() {
      return t("admin.sitedesign.pages_tab.recent_additions");
    },
  },
  {
    id: "collections",
    get label() {
      return t("admin.sitedesign.pages_tab.collections");
    },
  },
  {
    id: "random",
    get label() {
      return t("pages.block.random");
    },
  },
  {
    id: "institution",
    get label() {
      return t("pages.block.institution");
    },
  },
  {
    id: "personnel",
    get label() {
      return t("pages.block.personnel");
    },
  },
  {
    id: "recordfiles",
    get label() {
      return t("pages.block.recordfiles");
    },
  },
];

/** The theme blocks (T-086): pages only, never headers and footers. */
export const THEME_CHOICES: readonly { id: BlockType; label: string }[] = [
  {
    id: "decades",
    get label() {
      return t("admin.sitedesign.pages_tab.decade_bar");
    },
  },
  {
    id: "filmstrip",
    get label() {
      return t("admin.sitedesign.pages_tab.film_strip");
    },
  },
  {
    id: "departures",
    get label() {
      return t("admin.sitedesign.pages_tab.departure_board");
    },
  },
  {
    id: "postcard",
    get label() {
      return t("admin.sitedesign.pages_tab.postcard");
    },
  },
  {
    id: "map",
    get label() {
      return t("admin.sitedesign.pages_tab.map");
    },
  },
  {
    id: "recordmap",
    get label() {
      return t("pages.block.recordmap");
    },
  },
];

/** The forms, as the Pages tab names them. */
export const FORM_NAMES: Readonly<Record<FormKind, string>> = {
  get contact() {
    return t("admin.sitedesign.pages_tab.contact_form");
  },
  get research_request() {
    return t("admin.sitedesign.pages_tab.research_request");
  },
  get donation_offer() {
    return t("admin.sitedesign.pages_tab.donation_offer");
  },
};

const FORM_HELP: Readonly<Record<FormKind, string>> = {
  get contact() {
    return t("admin.sitedesign.pages_tab.asks_for_a_name_an_email");
  },
  get research_request() {
    return t("admin.sitedesign.pages_tab.asks_for_a_name_an_email_2");
  },
  get donation_offer() {
    return t("admin.sitedesign.pages_tab.asks_for_a_name_an_email_3");
  },
};

export const BLOCK_NAMES: Readonly<Record<BlockType, string>> = {
  get heading() {
    return t("admin.sitedesign.pages_tab.heading");
  },
  get text() {
    return t("admin.sitedesign.pages_tab.text");
  },
  get image() {
    return t("admin.sitedesign.pages_tab.image");
  },
  get media() {
    return t("admin.sitedesign.pages_tab.site_image");
  },
  get links() {
    return t("admin.sitedesign.pages_tab.links");
  },
  get search() {
    return t("admin.sitedesign.pages_tab.search_box");
  },
  get facets() {
    return t("admin.sitedesign.pages_tab.browse_facets");
  },
  get items() {
    return t("admin.sitedesign.pages_tab.item_grid");
  },
  get tree() {
    return t("admin.sitedesign.pages_tab.finding_aid_tree");
  },
  get featured() {
    return t("admin.sitedesign.pages_tab.featured_item");
  },
  get recent() {
    return t("admin.sitedesign.pages_tab.recent_additions");
  },
  get collections() {
    return t("admin.sitedesign.pages_tab.collections");
  },
  get random() {
    return t("pages.block.random");
  },
  get decades() {
    return t("admin.sitedesign.pages_tab.decade_bar");
  },
  get filmstrip() {
    return t("admin.sitedesign.pages_tab.film_strip");
  },
  get departures() {
    return t("admin.sitedesign.pages_tab.departure_board");
  },
  get postcard() {
    return t("admin.sitedesign.pages_tab.postcard");
  },
  get map() {
    return t("admin.sitedesign.pages_tab.map");
  },
  get recordmap() {
    return t("pages.block.recordmap");
  },
  get institution() {
    return t("pages.block.institution");
  },
  get personnel() {
    return t("pages.block.personnel");
  },
  get recordfiles() {
    return t("pages.block.recordfiles");
  },
  get global() {
    return t("admin.sitedesign.pages_tab.global_block");
  },
  get form() {
    return t("admin.sitedesign.pages_tab.form");
  },
};

export function siteHeaderFooterKey(siteId: string) {
  return ["site", siteId, "header-footer"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

export function emptyBlock(type: BlockType): BlockRow {
  return {
    key: newKey(),
    type,
    level: "2",
    text: "",
    recordId: "",
    description: "",
    caption: "",
    links: type === "links" ? [linkRowOf({ label: "", link: { type: "home" } })] : [],
    count:
      type === "items"
        ? "12"
        : type === "recent" || type === "departures"
          ? "6"
          : type === "random"
            ? "4"
            : "",
    frames: type === "filmstrip" || type === "map" ? [""] : [],
    globalId: "",
    kind: "contact",
    recordKind: "",
    show: "play",
  };
}

/** A typed number as a number when it is a whole one; otherwise NaN (sent as null), for the server to refuse. */
function countOf(text: string): number {
  const n = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(n) ? n : Number.NaN;
}

const optional = (key: string, text: string) => (text.trim() === "" ? {} : { [key]: text });

export function blockRowOf(block: SitePageBlock): BlockRow {
  const row = emptyBlock(block.type);
  switch (block.type) {
    case "heading":
      return { ...row, level: block.level === 3 ? "3" : "2", text: block.text };
    case "text":
      return { ...row, text: block.paragraphs.join("\n\n") };
    case "image":
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: block.caption ?? "",
      };
    case "media":
      return {
        ...row,
        recordId: block.mediaId,
        description: block.description,
        caption: block.caption ?? "",
      };
    case "links":
      return { ...row, links: block.items.map(linkRowOf) };
    case "search":
      return { ...row, text: textOf(block.label) };
    case "facets":
      return { ...row, text: textOf(block.heading) };
    case "recent":
      return { ...row, text: textOf(block.heading), count: String(block.count) };
    case "random":
      return {
        ...row,
        text: textOf(block.heading),
        count: String(block.count),
        recordKind: block.kind ?? "",
      };
    case "items":
      return { ...row, recordId: block.recordId, count: String(block.count) };
    case "tree":
      return { ...row, recordId: block.recordId };
    case "institution":
      return { ...row, recordId: block.recordId, text: textOf(block.heading) };
    case "recordfiles":
      return {
        ...row,
        recordId: block.recordId,
        show: block.show,
        text: textOf(block.heading),
      };
    case "personnel":
      // The group is edited in the caption's place.
      return { ...row, text: textOf(block.heading), caption: textOf(block.group) };
    case "featured":
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: textOf(block.caption),
      };
    case "decades":
    case "collections":
      return { ...row, text: textOf(block.heading) };
    case "departures":
      return { ...row, text: textOf(block.heading), count: String(block.count) };
    case "filmstrip":
      return { ...row, text: textOf(block.heading), frames: block.frames.map((f) => f.recordId) };
    case "recordmap":
      return { ...row, text: textOf(block.heading), linkedPlaces: block.linkedPlaces === true };
    case "map":
      // A map's places are edited in the frames' list.
      return {
        ...row,
        text: textOf(block.heading),
        frames: block.places.map((p) => p.recordId),
        ...(block.tour === undefined ? {} : { tour: block.tour }),
      };
    case "postcard":
      // The message is edited in the caption's place.
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: textOf(block.message),
      };
    case "global":
      return { ...row, globalId: block.globalId };
    case "form":
      return { ...row, kind: block.kind, text: block.intro ?? "" };
  }
}

const textOf = (value: string | undefined): string => value ?? "";

/** A page's block as sent: a block, or a global block placed (T-088f). */
function pageBlockOf(row: BlockRow): SitePageBlock {
  return row.type === "global" ? { type: "global", globalId: row.globalId } : blockOf(row);
}

/** A block as sent (a header's, footer's or page's; never a global block placed). */
export function blockOf(row: BlockRow): PageBlock {
  switch (row.type) {
    case "heading":
      return { type: "heading", level: row.level === "3" ? 3 : 2, text: row.text };
    case "text":
      // Paragraphs are separated by blank lines; a single line break joins.
      return {
        type: "text",
        paragraphs: row.text
          .split(/\n\s*\n/)
          .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
          .filter((p) => p !== ""),
      };
    case "image":
      return {
        type: "image",
        recordId: row.recordId.trim(),
        description: row.description,
        ...(row.caption.trim() === "" ? {} : { caption: row.caption }),
      };
    case "media":
      return {
        type: "media",
        mediaId: row.recordId.trim(),
        description: row.description,
        ...(row.caption.trim() === "" ? {} : { caption: row.caption }),
      };
    case "links":
      return { type: "links", items: row.links.map(linkItemOf) };
    case "search":
      return { type: "search", ...optional("label", row.text) };
    case "facets":
      return { type: "facets", ...optional("heading", row.text) };
    case "recent":
      return { type: "recent", ...optional("heading", row.text), count: countOf(row.count) };
    case "random":
      return {
        type: "random",
        ...optional("heading", row.text),
        count: countOf(row.count),
        ...(row.recordKind === "" ? {} : { kind: row.recordKind }),
      };
    case "items":
      return { type: "items", recordId: row.recordId.trim(), count: countOf(row.count) };
    case "tree":
      return { type: "tree", recordId: row.recordId.trim() };
    case "institution":
      return {
        type: "institution",
        recordId: row.recordId.trim(),
        ...optional("heading", row.text),
      };
    case "recordfiles":
      return {
        type: "recordfiles",
        recordId: row.recordId.trim(),
        show: row.show,
        ...optional("heading", row.text),
      };
    case "personnel":
      return {
        type: "personnel",
        ...optional("heading", row.text),
        ...optional("group", row.caption),
      };
    case "featured":
      return {
        type: "featured",
        recordId: row.recordId.trim(),
        description: row.description,
        ...optional("caption", row.caption),
      };
    case "decades":
      return { type: "decades", ...optional("heading", row.text) };
    case "collections":
      return { type: "collections", ...optional("heading", row.text) };
    case "departures":
      return { type: "departures", ...optional("heading", row.text), count: countOf(row.count) };
    case "filmstrip":
      return {
        type: "filmstrip",
        ...optional("heading", row.text),
        frames: row.frames.map((id) => ({ recordId: id.trim() })),
      };
    case "recordmap":
      return {
        type: "recordmap",
        ...optional("heading", row.text),
        ...(row.linkedPlaces === true ? { linkedPlaces: true as const } : {}),
      };
    case "map":
      return {
        type: "map",
        ...optional("heading", row.text),
        places: row.frames.map((id) => ({ recordId: id.trim() })),
        ...(row.tour === undefined ? {} : { tour: row.tour }),
      };
    case "postcard":
      return {
        type: "postcard",
        recordId: row.recordId.trim(),
        description: row.description,
        ...optional("message", row.caption),
      };
    case "global":
      throw new TypeError("A global block placed is sent by pageBlockOf.");
    case "form":
      return {
        type: "form",
        kind: row.kind,
        ...(row.text.trim() === "" ? {} : { intro: row.text }),
      };
  }
}

function pageRowOf(page: SitePage): PageRow {
  return {
    id: page.id,
    title: page.title,
    address: page.address,
    blocks: page.blocks.map(blockRowOf),
    popupGlobalId: page.popup?.globalId ?? "",
    popupTitle: page.popup?.title ?? "",
    ...(page.layout === undefined ? {} : { layout: page.layout }),
    ...(page.blueprint === undefined ? {} : { blueprint: page.blueprint }),
    ...(page.locks === undefined ? {} : { locks: page.locks }),
    ...(page.draft === true ? { draft: true as const } : {}),
    ...(page.lesson === undefined ? {} : { lesson: lessonRowOf(page.lesson) }),
  };
}

/** Whether a page is built in the page builder, today's or Blueprint's. */
function isBuilt(row: { readonly layout?: PageLayout; readonly blueprint?: BlueprintPage }) {
  return row.layout !== undefined || row.blueprint !== undefined;
}

/** What a page holds as blocks: a builder page's widgets that are blocks, or a simple page's. */
function blocksOfRow(row: PageRow): readonly SitePageBlock[] {
  if (row.blueprint !== undefined) {
    return elementBlocks(row.blueprint.elements).map((b) => b.block as SitePageBlock);
  }
  return row.layout === undefined
    ? row.blocks.map(pageBlockOf)
    : // core's block types, which the admin's types.ts mirrors.
      (layoutBlocks(row.layout) as readonly SitePageBlock[]);
}

function pageOf(row: PageRow): SitePage {
  return {
    id: row.id,
    title: row.title,
    address: row.address.trim(),
    blocks: isBuilt(row) ? [] : row.blocks.map(pageBlockOf),
    ...(row.layout === undefined ? {} : { layout: row.layout }),
    ...(row.blueprint === undefined ? {} : { blueprint: row.blueprint }),
    ...(row.locks === undefined ? {} : { locks: row.locks }),
    ...(row.draft === true ? { draft: true as const } : {}),
    ...(row.lesson === undefined ? {} : { lesson: lessonOf(row.lesson) }),
    ...(row.popupGlobalId === ""
      ? {}
      : { popup: { globalId: row.popupGlobalId, title: row.popupTitle } }),
  };
}

interface GlobalRow {
  readonly id: string;
  readonly name: string;
  readonly blocks: readonly BlockRow[];
}

function globalRowOf(global: GlobalBlock): GlobalRow {
  return { id: global.id, name: global.name, blocks: global.blocks.map(blockRowOf) };
}

function globalOf(row: GlobalRow): GlobalBlock {
  return { id: row.id, name: row.name, blocks: row.blocks.map(blockOf) };
}

/**
 * What a global block may hold: the plain blocks. Not the site's media, a
 * form (one a page, T-088h1), nor the collection and theme blocks, which the public host reads for a page's
 * own blocks only (merge train, 2026-11-30; see REVIEW-LATER.md).
 */
const GLOBAL_CHOICES = BLOCK_CHOICES.filter((c) => c.id !== "media" && c.id !== "form");

/**
 * A list of blocks being edited (a page's or a global block's): each with
 * its fields, moved, removed, and new ones added from `choices`.
 */
function BlockList(props: {
  readonly blocks: readonly BlockRow[];
  readonly choices: readonly { id: BlockType; label: string }[];
  readonly max: number;
  /** Pages made on this screen and not saved yet, for its links. */
  readonly fresh: readonly FreshPart[];
  /** The site, for the blocks that choose from its pages and media (T-088e3). */
  readonly siteId: string;
  /** The server's reasons for block `b`. */
  readonly reasons: (b: number) => readonly string[];
  readonly onChange: (blocks: readonly BlockRow[]) => void;
  readonly empty: string;
}) {
  const { blocks, onChange } = props;
  const [adding, setAdding] = useState<BlockType>("text");
  return (
    <>
      {blocks.length === 0 ? <p className={records.meta}>{props.empty}</p> : null}
      <ol className={styles.menuList}>
        {blocks.map((block, b) => {
          const reasons = props.reasons(b);
          return (
            <li
              key={block.key}
              className={styles.menuRow}
              role="group"
              aria-label={t("admin.sitedesign.pages_tab.block_value_type", {
                value: b + 1,
                type: BLOCK_NAMES[block.type],
              })}
            >
              <BlockFields
                block={block}
                fresh={props.fresh}
                siteId={props.siteId}
                onChange={(changed) => {
                  onChange(blocks.map((x) => (x.key === block.key ? changed : x)));
                }}
              />
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  isDisabled={b === 0}
                  onPress={() => {
                    onChange(swap(blocks, b, -1));
                  }}
                >
                  {t("admin.sitedesign.pages_tab.move_up")}
                </Button>
                <Button
                  variant="secondary"
                  isDisabled={b === blocks.length - 1}
                  onPress={() => {
                    onChange(swap(blocks, b, 1));
                  }}
                >
                  {t("admin.sitedesign.pages_tab.move_down")}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    onChange(blocks.filter((x) => x.key !== block.key));
                  }}
                >
                  {t("admin.sitedesign.pages_tab.remove")}
                </Button>
              </div>
              {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
            </li>
          );
        })}
      </ol>
      <div className={settings.row}>
        <Choice
          label={t("admin.sitedesign.pages_tab.a_new_block")}
          value={adding}
          options={props.choices}
          onChange={(value) => {
            setAdding(props.choices.find((c) => c.id === value)?.id ?? "text");
          }}
        />
        <Button
          variant="secondary"
          isDisabled={
            blocks.length >= props.max ||
            // One form a page (T-088h3b).
            (adding === "form" && blocks.some((b) => b.type === "form"))
          }
          onPress={() => {
            const block = emptyBlock(adding);
            onChange([...blocks, block]);
          }}
        >
          {t("admin.sitedesign.pages_tab.add_the_block")}
        </Button>
      </div>
    </>
  );
}

export function swap<T>(list: readonly T[], index: number, by: -1 | 1): readonly T[] {
  const a = list[index];
  const b = list[index + by];
  if (a === undefined || b === undefined) return list;
  const copy = [...list];
  copy[index] = b;
  copy[index + by] = a;
  return copy;
}

/** Moves the whole site to the page builder's format, live and in draft (T-199g). */
function useMove(siteId: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const done = await api<{ kept: readonly string[] }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/to-blueprint`,
        { method: "POST", body: {} },
      );
      await queries.invalidateQueries({ queryKey: designDraftKey(siteId) });
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      await queries.invalidateQueries({ queryKey: siteHeaderFooterKey(siteId) });
      return done;
    },
  });
}

export function PagesTab(props: { readonly siteId: string }) {
  const summary = usePagesSummary(props.siteId, { features: true });
  if (summary.data === undefined) {
    return summary.error === null ? (
      <p role="status">{t("admin.sitedesign.pages_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(summary.error)}
      </Note>
    );
  }
  return <PagesForm key={props.siteId} siteId={props.siteId} summary={summary.data} />;
}

/** A page or global block opened here: as it was read, as it is being edited, and its version. */
interface Opened<T> {
  readonly row: T;
  /** As it was read, or last saved; undefined for one not saved yet. */
  readonly was: T | undefined;
  readonly version: number;
}

type OpenedList<T> = ReadonlyMap<string, Opened<T>>;

/** Puts one in, or changes it, leaving the rest and their order. */
function having<T>(list: OpenedList<T>, id: string, opened: Opened<T>): OpenedList<T> {
  return new Map([...list, [id, opened]]);
}

/** One taken off here, until it is saved: its version, and its name to say it by. */
type Taken = ReadonlyMap<string, { readonly name: string; readonly version: number }>;

function PagesForm(props: { readonly siteId: string; readonly summary: PagesSummary }) {
  const { siteId, summary } = props;
  // Only what is opened, added or taken off here is held; the lists are the server's (T-208c).
  const [pages, setPages] = useState<OpenedList<PageRow>>(new Map());
  const [globals, setGlobals] = useState<OpenedList<GlobalRow>>(new Map());
  const [gone, setGone] = useState<Taken>(new Map());
  /** The standard pages hidden or shown here since the last save (T-205a). */
  const [hides, setHides] = useState<Partial<Record<HideablePageKey, boolean>>>({});
  /** The page or global block being edited (their IDs never collide). */
  const [editing, setEditing] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  // The starter wording's "include only if" features (T-102): picked from
  // what the site uses where the admin can tell, changed by the editor.
  const access = usePublicAccess(siteId);
  const [featureChoice, setFeatureChoice] = useState<Partial<Record<LegalFeature, boolean>>>({});
  const queries = useQueryClient();
  const save = useSavePages(siteId);
  const move = useMove(siteId);
  const globalList = usePartList(siteId, { kind: "global" });

  /** The IDs of what the last save sent, in the order the server's reasons count them. */
  const [sent, setSent] = useState<{
    readonly pages: readonly string[];
    readonly globals: readonly string[];
    readonly remove: readonly string[];
  }>({ pages: [], globals: [], remove: [] });
  const reasonsFor = (list: "pages" | "globals", id: string, ...rest: (string | number)[]) => {
    const index = sent[list].indexOf(id);
    return index < 0 ? [] : reasonsAt(save.error, ["pages", list, index, ...rest]);
  };

  const changedPages = [...pages.values()].filter(
    (p) => p.was === undefined || JSON.stringify(pageOf(p.row)) !== JSON.stringify(pageOf(p.was)),
  );
  const changedGlobals = [...globals.values()].filter(
    (g) =>
      g.was === undefined || JSON.stringify(globalOf(g.row)) !== JSON.stringify(globalOf(g.was)),
  );
  const hidden = HIDEABLE_PAGE_KEYS.filter((key) => hides[key] ?? summary.hidden.includes(key));
  const hide = HIDEABLE_PAGE_KEYS.filter((k) => hides[k] === true && !summary.hidden.includes(k));
  const show = HIDEABLE_PAGE_KEYS.filter((k) => hides[k] === false && summary.hidden.includes(k));
  const unsaved =
    changedPages.length + changedGlobals.length + gone.size + hide.length + show.length > 0;

  function changePage(id: string, update: (page: PageRow) => PageRow) {
    setSaved(false);
    setPages((old) => {
      const opened = old.get(id);
      return opened === undefined ? old : having(old, id, { ...opened, row: update(opened.row) });
    });
  }

  function changeGlobal(id: string, update: (global: GlobalRow) => GlobalRow) {
    setSaved(false);
    setGlobals((old) => {
      const opened = old.get(id);
      return opened === undefined ? old : having(old, id, { ...opened, row: update(opened.row) });
    });
  }

  /** Reads one whole and opens it for editing; one opened before is as it was left. */
  async function open(kind: "page" | "global", id: string) {
    setProblem(null);
    if (!pages.has(id) && !globals.has(id)) {
      try {
        if (kind === "page") {
          const read = await readPart<SitePage>(siteId, id);
          const row = pageRowOf(read.document);
          setPages((old) => having(old, id, { row, was: row, version: read.version }));
        } else {
          const read = await readPart<GlobalBlock>(siteId, id);
          const row = globalRowOf(read.document);
          setGlobals((old) => having(old, id, { row, was: row, version: read.version }));
        }
      } catch (error) {
        setProblem(error);
        return;
      }
    }
    setEditing(id);
  }

  /** Adds a page made here, and opens it. */
  function addPage(row: PageRow) {
    setSaved(false);
    setPages((old) => having(old, row.id, { row, was: undefined, version: 0 }));
    setEditing(row.id);
  }

  /** Takes a page or global block off, when it is saved. */
  function takeOff(id: string, name: string, version: number) {
    setSaved(false);
    const drop = <T,>(old: OpenedList<T>) => new Map([...old].filter(([key]) => key !== id));
    const fresh = pages.get(id) ?? globals.get(id);
    setPages(drop);
    setGlobals(drop);
    // One never saved just goes.
    if (fresh === undefined || fresh.was !== undefined) {
      setGone((old) => new Map([...old, [id, { name, version }]]));
    }
    if (editing === id) setEditing(undefined);
  }

  // The edit bar's Edit page (T-087a) names the page to open: `?page=<id>`.
  const [search] = useSearchParams();
  const asked = search.get("page");
  const opening = useRef(false);
  useEffect(() => {
    if (asked === null || opening.current) return;
    opening.current = true;
    readPart<SitePage>(siteId, asked).then(
      (read) => {
        if (read.kind !== "page") return;
        const row = pageRowOf(read.document);
        setPages((old) => having(old, asked, { row, was: row, version: read.version }));
        setEditing(asked);
      },
      // One that is gone opens nothing: the list is there to choose from.
      () => undefined,
    );
  }, [asked, siteId]);

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    setProblem(null);
    if (!unsaved) {
      setSaved(true);
      return;
    }
    const remove = [...gone.keys()];
    const order = {
      pages: changedPages.map((p) => p.row.id),
      globals: changedGlobals.map((g) => g.row.id),
      remove,
    };
    setSent(order);
    // What is sent now: anything typed while it is being saved still waits (S-1456).
    const sentPages = new Map(changedPages.map((p) => [p.row.id, p.row]));
    const sentGlobals = new Map(changedGlobals.map((g) => [g.row.id, g.row]));
    save.mutate(
      {
        ...(changedPages.length === 0 ? {} : { pages: changedPages.map((p) => pageOf(p.row)) }),
        ...(changedGlobals.length === 0
          ? {}
          : { globals: changedGlobals.map((g) => globalOf(g.row)) }),
        ...(remove.length === 0 ? {} : { remove }),
        ...(hide.length === 0 ? {} : { hide }),
        ...(show.length === 0 ? {} : { show }),
        versions: Object.fromEntries([
          ...[...changedPages, ...changedGlobals].map((p) => [p.row.id, p.version]),
          ...[...gone].map(([id, { version }]) => [id, version]),
        ]) as Readonly<Record<string, number>>,
      },
      {
        onSuccess: ({ versions, moved = {} }) => {
          const now = <T,>(old: OpenedList<T>, sent: ReadonlyMap<string, T>): OpenedList<T> =>
            new Map(
              [...old].map(([id, p]) => {
                const version = versions[id];
                return [id, version === undefined ? p : { ...p, was: sent.get(id), version }];
              }),
            );
          // An exhibit's page is under its main page, whatever was typed (T-207a).
          const placed = (row: PageRow): PageRow => {
            const address = moved[row.id];
            return address === undefined ? row : { ...row, address };
          };
          setPages(
            (old) =>
              new Map(
                [...now(old, sentPages)].map(([id, p]) => [
                  id,
                  {
                    ...p,
                    row: placed(p.row),
                    was: p.was === undefined ? undefined : placed(p.was),
                  },
                ]),
              ),
          );
          setGlobals((old) => now(old, sentGlobals));
          setGone((old) => new Map([...old].filter(([id]) => !remove.includes(id))));
          setHides((old) =>
            Object.fromEntries(
              Object.entries(old).filter(([key, value]) => hides[key as HideablePageKey] !== value),
            ),
          );
          setSaved(true);
        },
      },
    );
  }

  const page = editing === undefined ? undefined : pages.get(editing)?.row;
  const global = editing === undefined ? undefined : globals.get(editing)?.row;
  const nameOf = (title: string) =>
    title.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_page") : title;
  const nameOfGlobal = (name: string) =>
    name.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_global_block") : name;
  /** The pages made here and not saved yet: a link may go to one. */
  const fresh: FreshPart[] = [...pages.values()]
    .filter((p) => p.was === undefined)
    .map((p) => ({ id: p.row.id, name: nameOf(p.row.title), address: p.row.address }));
  const used = summary.features;
  const detected: Readonly<Record<LegalFeature, boolean>> = {
    password: access.data?.access === "password",
    popups: used?.popups === true || [...pages.values()].some((p) => p.row.popupGlobalId !== ""),
    maps: used?.maps === true,
    forms: used?.forms === true,
    // Which deed templates a site offers isn't in the design: the editor says.
    deedForm: false,
  };
  const uses = (f: LegalFeature) => featureChoice[f] ?? detected[f];
  const picked = LEGAL_FEATURES.filter((f) => detected[f.id]);
  /** Adds legal page `legal` at its fixed place, a draft, from the starter wording or without it. */
  function addLegal(legal: (typeof LEGAL_PAGES)[number], starter: boolean) {
    const features = new Set(LEGAL_FEATURES.map((f) => f.id).filter(uses));
    addPage(pageRowOf(newLegalPage(legal, crypto.randomUUID(), features, starter)));
  }
  /** Starts a standard page of its own the site lacks, as a new site has it (T-205b), but a draft. */
  async function startStandard(key: StandardPageKey) {
    const address = standardPage(key)?.address;
    const legal = LEGAL_PAGES.find((l) => l.address === address);
    if (legal !== undefined) {
      addLegal(legal, true);
      return;
    }
    setProblem(null);
    try {
      // It links to others of the starting pages, where the site has them.
      const there = await namedParts(siteId, { addresses: STARTER_PAGE_ADDRESSES });
      const now = [...there, ...fresh].map((p) => ({ id: p.id, address: p.address ?? "" }));
      const made = missingStandardPages({ pages: now }, () => crypto.randomUUID(), t).find(
        (p) => p.address === address,
      );
      // core's page, whose blocks the admin's types.ts mirrors.
      if (made !== undefined) addPage(pageRowOf(made as unknown as SitePage));
    } catch (error) {
      setProblem(error);
    }
  }
  const standing = new Map(summary.standard.map((p) => [p.id, p]));
  /** Whether a page is one the site always keeps (T-205a): saved at a standard page's address. */
  const isStandard = (id: string): boolean => {
    const was = standing.get(id)?.address;
    return was !== undefined && keptPageAt(was) !== undefined;
  };
  const isLive = (id: string): boolean => standing.get(id)?.live === true;
  /** A page as its list shows it: as it is being edited here, else as the server has it. */
  const listed = (p: {
    readonly id: string;
    readonly name: string;
    readonly address?: string;
    readonly live: boolean;
    readonly waiting: boolean;
    readonly version: number;
    readonly exhibit?: { readonly name: string };
  }): ListedPage | undefined => {
    if (gone.has(p.id)) return undefined;
    const row = pages.get(p.id)?.row;
    const waiting = row === undefined ? p.waiting : row.draft === true;
    const problems = reasonsFor("pages", p.id);
    const isNew = pages.get(p.id)?.was === undefined && row !== undefined;
    return {
      id: p.id,
      name: row === undefined ? p.name : nameOf(row.title),
      address: row?.address ?? p.address ?? "",
      state: waiting ? "draft" : p.live ? "live" : "unpublished",
      removable: !isStandard(p.id),
      version: p.version,
      ...(p.exhibit === undefined ? {} : { exhibit: p.exhibit.name }),
      ...(isNew
        ? {}
        : {
            builder: `/sites/${siteId}/design/pages/${p.id}/builder`,
          }),
      ...(problems.length > 0 && editing !== p.id
        ? {
            problem: (
              <Note tone="amber">
                {t("admin.sitedesign.pages_tab.this_page_needs_fixing_choose")}
              </Note>
            ),
          }
        : {}),
    };
  };
  const at = (...rest: (string | number)[]) =>
    page === undefined ? [] : reasonsFor("pages", page.id, ...rest);
  const atGlobal = (...rest: (string | number)[]) =>
    global === undefined ? [] : reasonsFor("globals", global.id, ...rest);
  /** The global blocks: the server's, as edited here, then those added here. */
  const listedGlobals = [
    ...globalList.parts
      .filter((g) => !gone.has(g.id))
      .map((g) => ({
        id: g.id,
        name: nameOfGlobal(globals.get(g.id)?.row.name ?? g.name),
        version: g.version,
        placed: g.placedOn ?? { count: 0, names: [] },
      })),
    ...[...globals.values()]
      .filter((g) => g.was === undefined)
      .map((g) => ({
        id: g.row.id,
        name: nameOfGlobal(g.row.name),
        version: 0,
        placed: { count: 0, names: [] as readonly string[] },
      })),
  ];

  return (
    <form className={records.panel} aria-labelledby="pages-title" onSubmit={submit}>
      <h2 id="pages-title" className={records.sectionTitle}>
        {t("admin.sitedesign.pages_tab.pages")}
      </h2>
      <AskBeforeLeaving unsaved={unsaved} />
      {/* The switch-over (T-199g, D-634): the whole site at once, on the server, looking the same. */}
      {summary.older > 0 || move.data !== undefined ? (
        <Note tone={move.data === undefined ? "blue" : "green"}>
          {move.data === undefined ? (
            <>
              {t("builder.pages.move_lead", { count: summary.older })}{" "}
              <Button
                variant="secondary"
                isDisabled={move.isPending || unsaved}
                onPress={() => {
                  move.mutate(undefined, {
                    onSuccess: () => {
                      // What was opened is read again: each page has its new form now.
                      setPages(new Map());
                      setEditing(undefined);
                    },
                  });
                }}
              >
                {t("builder.pages.move")}
              </Button>
            </>
          ) : move.data.kept.length === 0 ? (
            t("builder.pages.moved")
          ) : (
            t("builder.pages.moved_but", { names: move.data.kept.join(", ") })
          )}
        </Note>
      ) : null}
      {move.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(move.error)}
        </Note>
      )}
      <PageList
        siteId={siteId}
        standard={summary.standard.flatMap((p) => listed({ ...p, version: 0 }) ?? [])}
        fresh={[...pages.values()].flatMap((p) =>
          p.was === undefined
            ? (listed({ ...p.row, name: "", live: false, waiting: false, version: 0 }) ?? [])
            : [],
        )}
        listed={listed}
        hidden={hidden}
        editing={editing}
        onCreate={() => {
          // Every new page is made in the page builder.
          addPage({
            id: crypto.randomUUID(),
            title: "",
            address: "/",
            blocks: [],
            popupGlobalId: "",
            popupTitle: "",
            blueprint: EMPTY_BUILT,
          });
        }}
        onEdit={(id) => void open("page", id)}
        onRemove={(p) => {
          const opened = pages.get(p.id);
          if (opened !== undefined || p.version > 0) {
            takeOff(p.id, p.name, opened?.version ?? p.version);
            return;
          }
          // The site's own home page, listed among the standard ones, comes with no version.
          readPart(siteId, p.id).then((read) => {
            takeOff(p.id, p.name, read.version);
          }, setProblem);
        }}
        onStart={(key) => void startStandard(key)}
        onHide={(key, hideIt) => {
          setSaved(false);
          setHides((old) => ({ ...old, [key]: hideIt }));
        }}
      />
      {gone.size === 0 ? null : (
        <div className={settings.row}>
          <p role="status" className={records.meta}>
            {t("page_list.taken_off", {
              names: [...gone.values()].map((g) => g.name).join(", "),
            })}
          </p>
          {/* One the server won't let go of would hold up every other change here. */}
          {[...gone].map(([id, { name }]) => (
            <Button
              key={id}
              variant="link"
              isDisabled={save.isPending}
              onPress={() => {
                save.reset();
                setGone((old) => new Map([...old].filter(([other]) => other !== id)));
              }}
            >
              {t("page_list.put_back", { name })}
            </Button>
          ))}
        </div>
      )}
      {page === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>{nameOf(page.title)}</legend>
          <BracketsLeft address={page.address} title={page.title} blocks={blocksOfRow(page)} />
          {/* Below a long list: it comes into view, ready to type in. */}
          <TextInput
            key={page.id}
            autoFocus
            label={t("admin.sitedesign.pages_tab.title")}
            value={page.title}
            maxLength={MAX_PAGE_TITLE}
            isRequired
            errors={at("title")}
            onChange={(title) => {
              changePage(page.id, (p) => ({ ...p, title }));
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.address")}
            help={t(
              isStandard(page.id)
                ? "admin.sitedesign.pages_tab.standard_address"
                : "admin.sitedesign.pages_tab.alone_makes_this_the_site",
            )}
            isReadOnly={isStandard(page.id)}
            value={page.address}
            maxLength={MAX_PAGE_ADDRESS}
            isRequired
            errors={at("address")}
            onChange={(address) => {
              changePage(page.id, (p) => ({ ...p, address }));
            }}
          />
          {isStandard(page.id) && isLive(page.id) ? null : (
            <CheckboxField
              isSelected={page.draft === true}
              onChange={(draft) => {
                changePage(page.id, (p) => {
                  const next: { -readonly [K in keyof PageRow]: PageRow[K] } = { ...p };
                  if (draft) next.draft = true;
                  else delete next.draft;
                  return next;
                });
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("page_list.draft_check")}
              </CheckboxButton>
            </CheckboxField>
          )}
          {at("draft").length === 0 ? null : <Note tone="amber">{at("draft").join(" ")}</Note>}
          <Note tone="blue">
            {t("builder.pages.builder_page")}{" "}
            {pages.get(page.id)?.was === undefined ? (
              t("builder.pages.save_first")
            ) : (
              <TextLink href={`/sites/${siteId}/design/pages/${page.id}/builder`}>
                {t("builder.pages.open")}
              </TextLink>
            )}
          </Note>
          {["blocks", "layout", "blueprint"].some((key) => at(key).length > 0) ? (
            <Note tone="amber">{t("builder.pages.fix_in_builder")}</Note>
          ) : null}
          {isStandard(page.id) ? null : (
            <LessonFields
              siteId={siteId}
              row={page.lesson}
              errors={(...key) => at("lesson", ...key)}
              onChange={(lesson) => {
                changePage(page.id, (p) => {
                  const next: { -readonly [K in keyof PageRow]: PageRow[K] } = { ...p };
                  if (lesson === undefined) delete next.lesson;
                  else next.lesson = lesson;
                  return next;
                });
              }}
            />
          )}
          {listedGlobals.length === 0 && page.popupGlobalId === "" ? null : (
            <PopupFields
              siteId={siteId}
              fresh={listedGlobals.filter((g) => g.version === 0)}
              row={page}
              errors={(key) => at("popup", key)}
              onChange={(change) => {
                changePage(page.id, (p) => ({ ...p, ...change }));
              }}
            />
          )}
        </fieldset>
      )}

      <section aria-labelledby="legal-pages-title">
        <details>
          <summary id="legal-pages-title">{t("admin.sitedesign.pages_tab.legal_pages")}</summary>
          <p className={records.meta}>
            {t("admin.sitedesign.pages_tab.the_privacy_notice_terms_of")}
          </p>
          <Note tone="amber">{t("admin.sitedesign.pages_tab.the_starter_wording_is_a")}</Note>
          <fieldset className={styles.legalFeatures}>
            <legend className={records.meta}>
              {t("admin.sitedesign.pages_tab.the_starter_wording_describes_these")}
            </legend>
            {LEGAL_FEATURES.map((f) => (
              <label key={f.id} className={styles.legalCheck}>
                <input
                  type="checkbox"
                  checked={uses(f.id)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setFeatureChoice((old) => ({ ...old, [f.id]: checked }));
                  }}
                />
                {f.label}
              </label>
            ))}
            <p className={records.meta}>
              {picked.length === 0
                ? t("admin.sitedesign.pages_tab.nothing_was_ticked_from_the")
                : t("admin.sitedesign.pages_tab.ticked_from_the_site_s_settings", {
                    picked: picked.map((f) => f.label).join("; "),
                  })}
            </p>
          </fieldset>
          <ul className={styles.menuList}>
            {LEGAL_PAGES.map((legal) => {
              const there =
                [...pages.values()].find((p) => p.row.address.trim() === legal.address)?.row
                  .title ?? summary.standard.find((p) => p.address === legal.address)?.name;
              return (
                <li key={legal.kind} className={styles.pageRow}>
                  <span>
                    <strong>{legal.title}</strong>{" "}
                    <span className={records.meta}>{legal.address}</span>
                  </span>
                  {there === undefined ? (
                    <div className={styles.legalButtons}>
                      <Button
                        variant="secondary"
                        onPress={() => {
                          addLegal(legal, true);
                        }}
                      >
                        {t("admin.sitedesign.pages_tab.add_the_title_from_the_starter", {
                          title: legal.title.toLowerCase(),
                        })}
                      </Button>
                      <Button
                        variant="secondary"
                        onPress={() => {
                          addLegal(legal, false);
                        }}
                      >
                        {t("admin.sitedesign.pages_tab.add_the_title", {
                          title: legal.title.toLowerCase(),
                        })}
                      </Button>
                    </div>
                  ) : (
                    <span className={records.meta}>
                      {t("admin.sitedesign.pages_tab.the_page_what", { what: nameOf(there) })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      </section>
      <details>
        <summary id="globals-title">{t("admin.sitedesign.pages_tab.global_blocks")}</summary>
        <p className={records.meta}>{t("admin.sitedesign.pages_tab.a_global_block_is_edited")}</p>
        {globalList.loaded && listedGlobals.length === 0 ? (
          <p className={records.meta}>{t("admin.sitedesign.pages_tab.this_site_has_no_global")}</p>
        ) : null}
        {listedGlobals.length === 0 ? null : (
          <ul className={styles.menuList} aria-labelledby="globals-title">
            {listedGlobals.map(({ id, name, version, placed }) => {
              const problems = [
                ...reasonsFor("globals", id),
                ...reasonsAt(save.error, ["pages", "remove", sent.remove.indexOf(id)]),
              ];
              return (
                <li
                  key={id}
                  className={styles.pageRow}
                  role="group"
                  aria-label={t("admin.sitedesign.pages_tab.global_block_name", { name })}
                >
                  <span>
                    <strong>{name}</strong>{" "}
                    <span className={records.meta}>
                      {placed.count === 0
                        ? t("admin.sitedesign.pages_tab.not_on_any_page")
                        : placed.count > placed.names.length
                          ? t("page_list.on_more", {
                              where: placed.names.join(", "),
                              count: placed.count - placed.names.length,
                            })
                          : t("admin.sitedesign.pages_tab.on_where", {
                              where: placed.names.join(", "),
                            })}
                    </span>
                  </span>
                  <div className={settings.row}>
                    <Button
                      variant="secondary"
                      isDisabled={editing === id}
                      onPress={() => void open("global", id)}
                    >
                      {t("admin.sitedesign.pages_tab.edit_name", { name })}
                    </Button>
                    <Button
                      variant="secondary"
                      isDisabled={placed.count > 0}
                      onPress={() => {
                        takeOff(id, name, globals.get(id)?.version ?? version);
                      }}
                    >
                      {t("admin.sitedesign.pages_tab.remove_name", { name })}
                    </Button>
                  </div>
                  {placed.count > 0 ? (
                    <p className={records.meta}>
                      {t("admin.sitedesign.pages_tab.to_remove_it_take_it_off", {
                        count: placed.count,
                      })}
                    </p>
                  ) : null}
                  {problems.length > 0 && editing !== id ? (
                    <Note tone="amber">
                      {t("admin.sitedesign.pages_tab.this_global_block_needs_fixing")}
                    </Note>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <ShowMore list={globalList} />
        <Button
          variant="secondary"
          onPress={() => {
            const id = crypto.randomUUID();
            setSaved(false);
            setGlobals((old) =>
              having(old, id, {
                row: { id, name: "", blocks: [emptyBlock("text")] },
                was: undefined,
                version: 0,
              }),
            );
            setEditing(id);
          }}
        >
          {t("admin.sitedesign.pages_tab.add_a_global_block")}
        </Button>
      </details>
      {global === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>{nameOfGlobal(global.name)}</legend>
          <TextInput
            label={t("admin.sitedesign.pages_tab.name")}
            help={t("admin.sitedesign.pages_tab.for_you_and_other_staff")}
            value={global.name}
            maxLength={MAX_GLOBAL_BLOCK_NAME}
            isRequired
            errors={atGlobal("name")}
            onChange={(name) => {
              changeGlobal(global.id, (x) => ({ ...x, name }));
            }}
          />
          <BlockList
            key={global.id}
            siteId={siteId}
            blocks={global.blocks}
            choices={GLOBAL_CHOICES}
            max={MAX_GLOBAL_BLOCK_BLOCKS}
            fresh={fresh}
            reasons={(b) => atGlobal("blocks", b)}
            empty={t("admin.sitedesign.pages_tab.a_global_block_holds_at_least")}
            onChange={(blocks) => {
              changeGlobal(global.id, (x) => ({ ...x, blocks }));
            }}
          />
        </fieldset>
      )}

      <SaveProblems
        error={save.error ?? problem}
        onReload={async () => {
          const held = [...changedPages, ...changedGlobals];
          const theirs = await changedSince<SitePage | GlobalBlock>(siteId, [
            ...held.map((p) => [p.row.id, p.version] as const),
            ...[...gone].map(([id, { version }]) => [id, version] as const),
          ]);
          // Theirs in place of what was typed here; one they took off goes. The rest stays as typed.
          const take = <T,>(old: OpenedList<T>, rowOf: (document: never) => T): OpenedList<T> =>
            new Map(
              [...old].flatMap(([id, p]) => {
                if (!theirs.has(id)) return [[id, p] as const];
                const now = theirs.get(id);
                if (now === undefined) return [];
                const row = rowOf(now.document as never);
                return [[id, { row, was: row, version: now.version }] as const];
              }),
            );
          setPages((old) => take(old, pageRowOf));
          setGlobals((old) => take(old, globalRowOf));
          setGone((old) => new Map([...old].filter(([id]) => !theirs.has(id))));
          await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
          save.reset();
        }}
      />
      {saved && !unsaved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.pages_tab.pages_saved_in_the_draft")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.pages_tab.save_pages")}
        </Button>
      </div>
    </form>
  );
}

/**
 * A record chosen by its ID, or found by words in the staff list (at most
 * 10 shown) and chosen with Use.
 */
/** A page builder's formatted text, each paragraph or list item as its words. */
function richTexts(block: { readonly type: string }): readonly string[] {
  if (block.type !== "richtext") return [];
  const { content } = block as unknown as { readonly content: readonly RichBlock[] };
  const words = (runs: readonly RichRun[]) => runs.map((r) => r.text).join("");
  return content.flatMap((c) => (c.type === "paragraph" ? [words(c.runs)] : c.items.map(words)));
}

/**
 * A legal page's words still in [square brackets] (T-102), listed above
 * its fields so they are easy to find: the starter wording's are to fill
 * in, and publishing refuses a legal page that still holds one of them.
 */
function BracketsLeft(props: {
  readonly address: string;
  readonly title: string;
  readonly blocks: readonly SitePageBlock[];
}) {
  if (!LEGAL_PAGES.some((l) => l.address === props.address.trim())) return null;
  const texts = [
    props.title,
    ...props.blocks.flatMap((b) =>
      b.type === "heading" ? [b.text] : b.type === "text" ? b.paragraphs : richTexts(b),
    ),
  ];
  const left = [...new Set(texts.flatMap((t) => bracketsIn(t, true)))];
  if (left.length === 0) return null;
  return (
    <Note tone="amber">
      {`${t("admin.sitedesign.pages_tab.still_in_square_brackets_on_this", { left: left.length })}: `}
      {left.map((b, i) => (
        <span key={b}>
          {i === 0 ? "" : "; "}
          <mark>{b}</mark>
        </span>
      ))}
    </Note>
  );
}

function RecordChoice(props: {
  readonly label: string;
  readonly help: string;
  readonly siteId: string;
  readonly value: string;
  readonly onChange: (recordId: string) => void;
}) {
  const [words, setWords] = useState("");
  const find = useMutation({
    mutationFn: async (q: string) =>
      (
        await api<{ records: ListedRecord[] }>(
          `/api/records?${new URLSearchParams({ q, limit: "10" }).toString()}`,
          { site: props.siteId },
        )
      ).records,
  });
  return (
    <div className={styles.blockLinks}>
      <TextInput
        label={props.label}
        help={props.help}
        value={props.value}
        isRequired
        onChange={props.onChange}
      />
      <div className={settings.row}>
        <TextInput
          label={t("admin.sitedesign.pages_tab.find_a_record_by_words")}
          value={words}
          onChange={setWords}
        />
        <Button
          variant="secondary"
          isDisabled={words.trim() === "" || find.isPending}
          onPress={() => {
            find.mutate(words.trim());
          }}
        >
          {t("admin.sitedesign.pages_tab.find")}
        </Button>
      </div>
      {find.error === null ? null : <Note tone="amber">{problemText(find.error)}</Note>}
      {find.data === undefined ? null : find.data.length === 0 ? (
        <p className={records.meta} role="status">
          {t("admin.sitedesign.pages_tab.no_records_match")}
        </p>
      ) : (
        <ul className={styles.menuList} aria-label={t("admin.sitedesign.pages_tab.records_found")}>
          {find.data.map((r) => (
            <li key={r.recordId} className={settings.row}>
              <span>{r.title}</span>
              <Button
                variant="secondary"
                isDisabled={r.recordId === props.value}
                onPress={() => {
                  props.onChange(r.recordId);
                }}
              >
                {r.recordId === props.value
                  ? t("admin.sitedesign.pages_tab.chosen")
                  : t("admin.sitedesign.pages_tab.use_title", { title: r.title })}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * A page's popup (T-088g, D-177): one of the site's global blocks shown
 * over the page in a box visitors close, with its title.
 */
function PopupFields(props: {
  readonly siteId: string;
  readonly row: PageRow;
  /** Global blocks made on this screen and not saved yet. */
  readonly fresh: readonly FreshPart[];
  readonly errors: (key: string) => readonly string[];
  readonly onChange: (change: Pick<PageRow, "popupGlobalId" | "popupTitle">) => void;
}) {
  const { row } = props;
  return (
    <fieldset className={styles.menu}>
      <legend className={records.sectionTitle}>{t("admin.sitedesign.pages_tab.popup")}</legend>
      <p className={records.meta}>{t("admin.sitedesign.pages_tab.show_one_of_your_global")}</p>
      <PartPicker
        siteId={props.siteId}
        kind="global"
        label={t("admin.sitedesign.pages_tab.popup")}
        value={row.popupGlobalId}
        fresh={props.fresh}
        gone={t("admin.sitedesign.pages_tab.a_global_block_that_is_gone")}
        errors={props.errors("globalId")}
        onChange={(popupGlobalId) => {
          props.onChange({ popupGlobalId, popupTitle: row.popupTitle });
        }}
      />
      {row.popupGlobalId === "" ? null : (
        <Button
          variant="secondary"
          onPress={() => {
            props.onChange({ popupGlobalId: "", popupTitle: row.popupTitle });
          }}
        >
          {t("admin.sitedesign.pages_tab.no_popup")}
        </Button>
      )}
      {row.popupGlobalId === "" ? null : (
        <TextInput
          label={t("admin.sitedesign.pages_tab.popup_title")}
          help={t("admin.sitedesign.pages_tab.shown_at_the_top_of")}
          value={row.popupTitle}
          maxLength={MAX_POPUP_TITLE}
          isRequired
          errors={props.errors("title")}
          onChange={(popupTitle) => {
            props.onChange({ popupGlobalId: row.popupGlobalId, popupTitle });
          }}
        />
      )}
    </fieldset>
  );
}

export function BlockFields(props: {
  readonly block: BlockRow;
  /** Pages made on this screen and not saved yet, for its links. */
  readonly fresh?: readonly FreshPart[];
  readonly onChange: (block: BlockRow) => void;
  /** The site, for its pages, and for finding records (the collection blocks). */
  readonly siteId: string;
}) {
  const { block, onChange } = props;
  switch (block.type) {
    case "heading":
      return (
        <>
          <Choice
            label={t("admin.sitedesign.pages_tab.size")}
            value={block.level}
            options={[
              { id: "2", label: t("admin.sitedesign.pages_tab.section_heading") },
              { id: "3", label: t("admin.sitedesign.pages_tab.smaller_heading") },
            ]}
            onChange={(value) => {
              onChange({ ...block, level: value === "3" ? "3" : "2" });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading")}
            value={block.text}
            maxLength={200}
            isRequired
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
        </>
      );
    case "text":
      return (
        <TextInput
          label={t("admin.sitedesign.pages_tab.text")}
          help={t("admin.sitedesign.pages_tab.plain_text_leave_a_blank")}
          multiline
          value={block.text}
          isRequired
          onChange={(text) => {
            onChange({ ...block, text });
          }}
        />
      );
    case "image":
    case "media":
      return (
        <>
          <TextInput
            label={
              block.type === "media"
                ? t("admin.sitedesign.pages_tab.the_site_image_s_id")
                : t("admin.sitedesign.pages_tab.the_digital_asset_s_record")
            }
            help={
              block.type === "media"
                ? t("admin.sitedesign.pages_tab.one_of_this_site_s")
                : t("admin.sitedesign.pages_tab.its_first_image_shows_while")
            }
            value={block.recordId}
            isRequired
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.what_the_image_shows_in")}
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.caption_optional")}
            value={block.caption}
            maxLength={500}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "form":
      return (
        <>
          <Choice
            label={t("admin.sitedesign.pages_tab.which_form")}
            value={block.kind}
            options={FORM_KINDS.map((id) => ({ id, label: FORM_NAMES[id] }))}
            onChange={(value) => {
              const kind = FORM_KINDS.find((k) => k === value) ?? "contact";
              onChange({ ...block, kind });
            }}
          />
          <p className={records.meta}>
            {t("admin.sitedesign.pages_tab.kind_what_visitors_send_arrives_in", {
              kind: FORM_HELP[block.kind],
            })}
          </p>
          <TextInput
            label={t("admin.sitedesign.pages_tab.introduction_optional")}
            help={t("admin.sitedesign.pages_tab.plain_text_shown_above_the")}
            multiline
            value={block.text}
            maxLength={MAX_FORM_INTRO}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
        </>
      );
    case "links":
      return (
        <div className={styles.blockLinks}>
          {block.links.map((row, i) => (
            <div
              key={row.key}
              className={settings.row}
              role="group"
              aria-label={t("admin.sitedesign.pages_tab.link_value", { value: i + 1 })}
            >
              <LinkFields
                row={row}
                siteId={props.siteId}
                {...(props.fresh === undefined ? {} : { fresh: props.fresh })}
                maxLabel={MAX_MENU_LABEL}
                onChange={(changed) => {
                  onChange({
                    ...block,
                    links: block.links.map((r) => (r.key === row.key ? changed : r)),
                  });
                }}
              />
              <Button
                variant="secondary"
                isDisabled={block.links.length === 1}
                onPress={() => {
                  onChange({ ...block, links: block.links.filter((r) => r.key !== row.key) });
                }}
              >
                {t("admin.sitedesign.pages_tab.remove_link")}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            isDisabled={block.links.length >= 20}
            onPress={() => {
              onChange({
                ...block,
                links: [...block.links, linkRowOf({ label: "", link: { type: "home" } })],
              });
            }}
          >
            {t("admin.sitedesign.pages_tab.add_a_link")}
          </Button>
        </div>
      );
    case "search":
      return (
        <TextInput
          label={t("admin.sitedesign.pages_tab.search_box_label_optional")}
          help={t("admin.sitedesign.pages_tab.left_empty_search_the_collection")}
          value={block.text}
          maxLength={MAX_SEARCH_LABEL}
          onChange={(text) => {
            onChange({ ...block, text });
          }}
        />
      );
    case "collections":
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <p className={records.meta}>
            {t("admin.sitedesign.pages_tab.the_site_s_published_collections")}
          </p>
        </>
      );
    case "random":
      return (
        <>
          <TextInput
            label={t("pages.random.heading")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <TextInput
            label={t("pages.random.count")}
            help={t("pages.random.count_help", { max: MAX_RANDOM_ITEMS })}
            value={block.count}
            isRequired
            onChange={(count) => {
              onChange({ ...block, count });
            }}
          />
          <Choice
            label={t("pages.random.kind")}
            value={block.recordKind === "" ? "any" : block.recordKind}
            options={[
              { id: "any", label: t("pages.random.kind_any") },
              ...RANDOM_KINDS.map((k) => ({ id: k, label: t(`pages.random.kind_${k}`) })),
            ]}
            onChange={(id) => {
              const kind = RANDOM_KINDS.find((k) => k === id);
              onChange({ ...block, recordKind: kind ?? "" });
            }}
          />
          <p className={records.meta}>{t("pages.random.lead")}</p>
        </>
      );
    case "facets":
    case "recent":
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          {block.type === "recent" ? (
            <TextInput
              label={t("admin.sitedesign.pages_tab.how_many_records")}
              help={t("admin.sitedesign.pages_tab.1_to_max_recent_items_number", {
                MAX_RECENT_ITEMS,
              })}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : (
            <p className={records.meta}>
              {t("admin.sitedesign.pages_tab.the_site_s_browse_facets")}
            </p>
          )}
        </>
      );
    case "items":
    case "tree":
      return (
        <>
          <RecordChoice
            label={
              block.type === "items"
                ? t("admin.sitedesign.pages_tab.the_collection_s_record_id")
                : t("admin.sitedesign.pages_tab.the_fonds_record_id")
            }
            help={
              block.type === "items"
                ? t("admin.sitedesign.pages_tab.its_published_parts_show_as")
                : t("admin.sitedesign.pages_tab.its_published_finding_aid_tree")
            }
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          {block.type === "items" ? (
            <TextInput
              label={t("admin.sitedesign.pages_tab.how_many_items")}
              help={t("admin.sitedesign.pages_tab.1_to_max_grid_items_number", { MAX_GRID_ITEMS })}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : null}
        </>
      );
    case "recordfiles":
      return (
        <>
          <RecordChoice
            label={t("pages.recordfiles.record")}
            help={t("pages.recordfiles.record_help")}
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <Choice
            label={t("pages.recordfiles.show")}
            value={block.show}
            options={[
              { id: "play", label: t("pages.recordfiles.play") },
              { id: "download", label: t("pages.recordfiles.download") },
            ]}
            onChange={(show) => {
              onChange({ ...block, show: show === "download" ? "download" : "play" });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            help={t("pages.institution.heading_help")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
        </>
      );
    case "institution":
      return (
        <>
          <RecordChoice
            label={t("pages.institution.record")}
            help={t("pages.institution.record_help")}
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            help={t("pages.institution.heading_help")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
        </>
      );
    case "personnel":
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <TextInput
            label={t("pages.personnel.group")}
            help={t("pages.personnel.group_help")}
            value={block.caption}
            maxLength={60}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
          <p className={records.meta}>{t("pages.personnel.help")}</p>
        </>
      );
    case "featured":
      return (
        <>
          <RecordChoice
            label={t("admin.sitedesign.pages_tab.the_featured_record_s_id")}
            help={t("admin.sitedesign.pages_tab.shown_with_its_image_and")}
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.what_the_image_shows_in")}
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.caption_optional")}
            value={block.caption}
            maxLength={500}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "decades":
    case "departures":
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            help={
              block.type === "decades"
                ? t("admin.sitedesign.pages_tab.left_empty_browse_by_decade")
                : t("admin.sitedesign.pages_tab.left_empty_latest_arrivals")
            }
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          {block.type === "departures" ? (
            <TextInput
              label={t("admin.sitedesign.pages_tab.how_many_records")}
              help={t("admin.sitedesign.pages_tab.1_to_max_recent_items_number_2", {
                MAX_RECENT_ITEMS,
              })}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : (
            <p className={records.meta}>
              {t("admin.sitedesign.pages_tab.every_decade_the_site_s")}
            </p>
          )}
        </>
      );
    case "recordmap":
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            help={t("pages.recordmap.heading_help")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <p className={records.meta}>{t("pages.recordmap.help")}</p>
          <CheckboxField
            isSelected={block.linkedPlaces === true}
            onChange={(value) => {
              onChange({ ...block, linkedPlaces: value });
            }}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("pages.recordmap.linked_places")}
            </CheckboxButton>
          </CheckboxField>
          <p className={records.meta}>{t("pages.recordmap.linked_places_help")}</p>
        </>
      );
    case "filmstrip":
    case "map": {
      const isMap = block.type === "map";
      const item = isMap
        ? t("admin.sitedesign.pages_tab.place")
        : t("admin.sitedesign.pages_tab.frame");
      const max = isMap ? MAX_MAP_PLACES : MAX_FILMSTRIP_ITEMS;
      return (
        <>
          <TextInput
            label={t("admin.sitedesign.pages_tab.heading_optional")}
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <p className={records.meta}>
            {isMap
              ? t("admin.sitedesign.pages_tab.each_place_shows_as_a")
              : t("admin.sitedesign.pages_tab.each_record_shows_by_its")}
          </p>
          {block.frames.map((recordId, i) => (
            <div
              key={i}
              className={settings.row}
              role="group"
              aria-label={`${item} ${String(i + 1)}`}
            >
              <RecordChoice
                label={t("admin.sitedesign.pages_tab.item_value_record_id", { item, value: i + 1 })}
                help={
                  isMap
                    ? t("admin.sitedesign.pages_tab.a_place_record_with_its")
                    : t("admin.sitedesign.pages_tab.a_digital_asset_with_an")
                }
                siteId={props.siteId}
                value={recordId}
                onChange={(id) => {
                  onChange({ ...block, frames: block.frames.map((x, n) => (n === i ? id : x)) });
                }}
              />
              <Button
                variant="secondary"
                isDisabled={block.frames.length === 1}
                onPress={() => {
                  onChange({ ...block, frames: block.frames.filter((_, n) => n !== i) });
                }}
              >
                {t("admin.sitedesign.pages_tab.remove_item_value", {
                  item: item.toLowerCase(),
                  value: i + 1,
                })}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            isDisabled={block.frames.length >= max}
            onPress={() => {
              onChange({ ...block, frames: [...block.frames, ""] });
            }}
          >
            {isMap
              ? t("admin.sitedesign.pages_tab.add_a_place")
              : t("admin.sitedesign.pages_tab.add_a_frame")}
          </Button>
        </>
      );
    }
    case "postcard":
      return (
        <>
          <RecordChoice
            label={t("admin.sitedesign.pages_tab.the_postcard_s_record_id")}
            help={t("admin.sitedesign.pages_tab.shown_with_its_image_its")}
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.what_the_image_shows_in")}
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label={t("admin.sitedesign.pages_tab.message_optional")}
            multiline
            value={block.caption}
            maxLength={MAX_POSTCARD_MESSAGE}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "global": {
      return (
        <>
          <PartPicker
            siteId={props.siteId}
            kind="global"
            label={t("admin.sitedesign.pages_tab.global_block")}
            value={block.globalId}
            gone={t("admin.sitedesign.pages_tab.a_global_block_that_is_gone")}
            onChange={(globalId) => {
              onChange({ ...block, globalId });
            }}
          />
          <p className={records.meta}>
            {t("admin.sitedesign.pages_tab.shared_with_other_pages_edit")}
          </p>
        </>
      );
    }
  }
}
