/**
 * Design › Pages (T-084d2, D-161): the site's own pages, such as "About
 * us" or "Visit", each a title, an address on the site (`/about`) and a
 * list of blocks: headings, text, a record's image with its required text
 * description, and lists of links. All the pages are saved together as a
 * draft (`PUT /api/sites/:id/design/pages`, D-149) over the live ones
 * (`GET /api/sites/:id/pages`) and published with the rest of the design.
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
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { missingStandardPages } from "@oculus/core/starter-site";
import { EN_READING } from "@oculus/core/reading-words";
import { EMPTY_BUILT } from "../builder/pages";
import type { RichBlock, RichRun } from "../builder/richtext";
import { api, problemText } from "../api";
import { LATE_WORDS, addScreenWords, t } from "../i18n";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import type { ListedRecord } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { usePublicAccess } from "../sitesettings/publicAccess";
import styles from "./SiteDesign.module.css";
import { LEGAL_FEATURES, bracketsIn, newLegalPage, type LegalFeature } from "./legal-starters";
import { PageList, type ListedPage } from "./PageList";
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
  MAX_PAGES,
  MAX_POPUP_TITLE,
  MAX_GLOBAL_BLOCK_BLOCKS,
  MAX_GLOBAL_BLOCK_NAME,
  MAX_GLOBAL_BLOCKS,
  type GlobalBlock,
  type FormKind,
  type RandomKind,
  type PageBlock,
  type PagesDraftView,
  type SiteDesignDraft,
  type SitePage,
  type SitePageBlock,
  type SitePages,
  type SitePagesView,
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

export function sitePagesKey(siteId: string) {
  return ["site", siteId, "pages"] as const;
}

export function siteHeaderFooterKey(siteId: string) {
  return ["site", siteId, "header-footer"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** The site's live pages (`enabled` false: not asked for yet). */
export function useSitePages(siteId: string, enabled = true) {
  return useQuery({
    queryKey: sitePagesKey(siteId),
    queryFn: () => api<SitePagesView>(`/api/sites/${encodeURIComponent(siteId)}/pages`),
    enabled,
  });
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
      return { ...row, text: textOf(block.heading), frames: block.places.map((p) => p.recordId) };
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

/** A global block as a page's Choice offers it. */
export interface GlobalChoice {
  readonly id: string;
  readonly name: string;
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
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  /** The site, for the blocks that choose from its media (T-088e3). */
  readonly siteId?: string;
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
                pages={props.pages}
                globals={props.globals}
                {...(props.siteId === undefined ? {} : { siteId: props.siteId })}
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
            onChange([
              ...blocks,
              adding === "global" ? { ...block, globalId: props.globals[0]?.id ?? "" } : block,
            ]);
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
      // Read again before the form shows them.
      await queries.invalidateQueries({ queryKey: designDraftKey(siteId) });
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      await queries.invalidateQueries({ queryKey: siteHeaderFooterKey(siteId) });
      return done;
    },
  });
}

export function PagesTab(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
}) {
  const live = useSitePages(props.siteId);
  const move = useMove(props.siteId);
  if (props.draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">{t("admin.sitedesign.pages_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.pages ?? live.data?.pages ?? { pages: [] };
  return (
    <PagesForm
      // The pages read again after the move: nothing typed is lost, as it waits for a save.
      key={move.data === undefined ? "before" : "moved"}
      siteId={props.siteId}
      draft={props.draft}
      live={live.data?.pages}
      start={start}
      move={move}
    />
  );
}

function PagesForm(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
  /** What visitors see now; undefined until it is read. */
  readonly live: SitePages | undefined;
  readonly start: SitePages;
  readonly move: ReturnType<typeof useMove>;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const [pages, setPages] = useState<readonly PageRow[]>(() => props.start.pages.map(pageRowOf));
  const [globals, setGlobals] = useState<readonly GlobalRow[]>(() =>
    (props.start.globals ?? []).map(globalRowOf),
  );
  /** The standard pages hidden from visitors (T-205a). */
  const [hidden, setHidden] = useState<readonly HideablePageKey[]>(props.start.hidden ?? []);
  // The edit bar's Edit page (T-087a) names the page to open: `?page=<id>`.
  const [search] = useSearchParams();
  /** The page or global block being edited (their IDs never collide). */
  const [editing, setEditing] = useState<string | undefined>(() => {
    const asked = search.get("page");
    return props.start.pages.some((p) => p.id === asked) ? (asked ?? undefined) : undefined;
  });
  const [saved, setSaved] = useState(false);
  // The starter wording's "include only if" features (T-102): picked from
  // what the site uses where the admin can tell, changed by the editor.
  const access = usePublicAccess(siteId);
  const [featureChoice, setFeatureChoice] = useState<Partial<Record<LegalFeature, boolean>>>({});
  const save = useMutation({
    mutationFn: async (body: SitePages) => {
      const reply = await api<{ pages: PagesDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/pages`,
        {
          method: "PUT",
          body,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, pages: reply.pages },
      }));
      return reply.pages;
    },
  });

  /** The pages still kept the way the builders before this one kept them. */
  const toMove = props.start.pages.filter((p) => p.blueprint === undefined).length;
  const unsaved =
    JSON.stringify(pages.map(pageOf)) !==
      JSON.stringify(props.start.pages.map((p) => pageOf(pageRowOf(p)))) ||
    JSON.stringify(hidden) !== JSON.stringify(props.start.hidden ?? []);
  const move = props.move;

  function changePage(id: string, update: (page: PageRow) => PageRow) {
    setSaved(false);
    setPages((old) => old.map((p) => (p.id === id ? update(p) : p)));
  }

  function changeGlobal(id: string, update: (global: GlobalRow) => GlobalRow) {
    setSaved(false);
    setGlobals((old) => old.map((g) => (g.id === id ? update(g) : g)));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    // The exhibits go back as they were read (T-088i1): this tab doesn't edit them.
    const exhibits = props.start.exhibits;
    save.mutate(
      {
        pages: pages.map(pageOf),
        ...(globals.length === 0 ? {} : { globals: globals.map(globalOf) }),
        ...(exhibits === undefined ? {} : { exhibits }),
        ...(hidden.length === 0 ? {} : { hidden }),
      },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  const index = pages.findIndex((p) => p.id === editing);
  const page = pages[index];
  const g = globals.findIndex((x) => x.id === editing);
  const global = globals[g];
  // What a link may point at: the pages as they are being edited.
  const choices: SitePage[] = pages.map((p) => ({
    id: p.id,
    title: p.title.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_page") : p.title,
    address: p.address,
    blocks: [],
  }));
  const globalChoices: GlobalChoice[] = globals.map((x) => ({
    id: x.id,
    name: x.name.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_global_block") : x.name,
  }));
  /** The pages (by title) that place global block `id`, or show it as their popup. */
  const placedOn = (id: string): string[] =>
    pages
      .filter(
        (p) =>
          p.popupGlobalId === id ||
          blocksOfRow(p).some((b) => b.type === "global" && b.globalId === id),
      )
      .map((p) => (p.title.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_page") : p.title));
  const detected: Readonly<Record<LegalFeature, boolean>> = {
    password: access.data?.access === "password",
    popups: pages.some((p) => p.popupGlobalId !== ""),
    maps: pages.some((p) => blocksOfRow(p).some((b) => b.type === "map" || b.type === "recordmap")),
    forms: pages.some((p) => blocksOfRow(p).some((b) => b.type === "form")),
    // Which deed templates a site offers isn't in the design: the editor says.
    deedForm: false,
  };
  const uses = (f: LegalFeature) => featureChoice[f] ?? detected[f];
  const picked = LEGAL_FEATURES.filter((f) => detected[f.id]);
  /** Adds a page made elsewhere, and opens it. */
  function addPage(page: SitePage) {
    setSaved(false);
    setPages((old) => [...old, pageRowOf(page)]);
    setEditing(page.id);
  }
  /** Adds legal page `legal` at its fixed place, a draft, from the starter wording or without it. */
  function addLegal(legal: (typeof LEGAL_PAGES)[number], starter: boolean) {
    const features = new Set(LEGAL_FEATURES.map((f) => f.id).filter(uses));
    addPage(newLegalPage(legal, crypto.randomUUID(), features, starter));
  }
  /** Starts a standard page of its own the site lacks, as a new site has it (T-205b), but a draft. */
  function startStandard(key: StandardPageKey) {
    const address = standardPage(key)?.address;
    const legal = LEGAL_PAGES.find((l) => l.address === address);
    if (legal !== undefined) {
      addLegal(legal, true);
      return;
    }
    const now = { pages: pages.map(pageOf) } as unknown as Parameters<
      typeof missingStandardPages
    >[0];
    const made = missingStandardPages(now, () => crypto.randomUUID(), t).find(
      (p) => p.address === address,
    );
    // core's page, whose blocks the admin's types.ts mirrors.
    if (made !== undefined) addPage(made as unknown as SitePage);
  }
  /** Whether a page is one the site always keeps (T-205a): saved at a standard page's address. */
  const isStandard = (id: string): boolean => {
    const was = props.start.pages.find((x) => x.id === id)?.address;
    return was !== undefined && keptPageAt(was) !== undefined;
  };
  const isLive = (id: string): boolean => props.live?.pages.some((p) => p.id === id) === true;
  const at = (...rest: (string | number)[]) => reasonsAt(save.error, ["pages", "pages", ...rest]);
  const atGlobal = (...rest: (string | number)[]) =>
    reasonsAt(save.error, ["pages", "globals", ...rest]);

  return (
    <form className={records.panel} aria-labelledby="pages-title" onSubmit={submit}>
      <h2 id="pages-title" className={records.sectionTitle}>
        {t("admin.sitedesign.pages_tab.pages")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.pages_tab.the_site_s_own_pages")}</p>
      {/* The switch-over (T-199g, D-634): the whole site at once, on the server, looking the same. */}
      {toMove > 0 || move.data !== undefined ? (
        <Note tone={move.data === undefined ? "blue" : "green"}>
          {move.data === undefined ? (
            <>
              {t("builder.pages.move_lead", { count: toMove })}{" "}
              <Button
                variant="secondary"
                isDisabled={move.isPending || unsaved}
                onPress={() => {
                  move.mutate();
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
        pages={pages.map((p, i): ListedPage => {
          const problems = reasonsAt(save.error, ["pages", "pages", i]);
          return {
            id: p.id,
            name: p.title.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_page") : p.title,
            address: p.address,
            state: p.draft === true ? "draft" : isLive(p.id) ? "live" : "unpublished",
            removable: !isStandard(p.id),
            ...(saved || props.start.pages.some((x) => x.id === p.id)
              ? {
                  link: (
                    <TextLink href={`/sites/${siteId}/design/pages/${p.id}/builder`}>
                      {t("builder.pages.open_in_builder")}
                    </TextLink>
                  ),
                }
              : {}),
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
        })}
        hidden={hidden}
        editing={editing}
        room={pages.length < MAX_PAGES}
        onEdit={setEditing}
        onRemove={(id) => {
          setSaved(false);
          setPages((old) => old.filter((x) => x.id !== id));
          if (editing === id) setEditing(undefined);
        }}
        onStart={startStandard}
        onHide={(key, hide) => {
          setSaved(false);
          setHidden((old) =>
            HIDEABLE_PAGE_KEYS.filter((k) => (k === key ? hide : old.includes(k))),
          );
        }}
      />
      <Button
        variant="secondary"
        isDisabled={pages.length >= MAX_PAGES}
        onPress={() => {
          const id = crypto.randomUUID();
          setSaved(false);
          setPages((old) => [
            ...old,
            // Every new page is made in the page builder.
            {
              id,
              title: "",
              address: "/",
              blocks: [],
              popupGlobalId: "",
              popupTitle: "",
              blueprint: EMPTY_BUILT,
            },
          ]);
          setEditing(id);
        }}
      >
        {t("admin.sitedesign.pages_tab.add_a_page")}
      </Button>
      <section className={styles.legal} aria-labelledby="legal-pages-title">
        <h3 id="legal-pages-title" className={records.sectionTitle}>
          {t("admin.sitedesign.pages_tab.legal_pages")}
        </h3>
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
            const there = pages.find((p) => p.address.trim() === legal.address);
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
                      isDisabled={pages.length >= MAX_PAGES}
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
                      isDisabled={pages.length >= MAX_PAGES}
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
                    {t("admin.sitedesign.pages_tab.the_page_what", {
                      what:
                        there.title.trim() === ""
                          ? t("admin.sitedesign.pages_tab.a_new_page")
                          : there.title,
                    })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {page === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>
            {page.title.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_page") : page.title}
          </legend>
          <BracketsLeft address={page.address} title={page.title} blocks={blocksOfRow(page)} />
          <TextInput
            label={t("admin.sitedesign.pages_tab.title")}
            value={page.title}
            maxLength={MAX_PAGE_TITLE}
            isRequired
            errors={at(index, "title")}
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
            errors={at(index, "address")}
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
          {at(index, "draft").length === 0 ? null : (
            <Note tone="amber">{at(index, "draft").join(" ")}</Note>
          )}
          <Note tone="blue">
            {t("builder.pages.builder_page")}{" "}
            {saved || props.start.pages.some((x) => x.id === page.id) ? (
              <TextLink href={`/sites/${siteId}/design/pages/${page.id}/builder`}>
                {t("builder.pages.open")}
              </TextLink>
            ) : (
              t("builder.pages.save_first")
            )}
          </Note>
          {["blocks", "layout", "blueprint"].some((key) => at(index, key).length > 0) ? (
            <Note tone="amber">{t("builder.pages.fix_in_builder")}</Note>
          ) : null}
          {globals.length === 0 && page.popupGlobalId === "" ? null : (
            <PopupFields
              row={page}
              globals={globalChoices}
              errors={(key) => at(index, "popup", key)}
              onChange={(change) => {
                changePage(page.id, (p) => ({ ...p, ...change }));
              }}
            />
          )}
        </fieldset>
      )}

      <h3 id="globals-title" className={records.sectionTitle}>
        {t("admin.sitedesign.pages_tab.global_blocks")}
      </h3>
      <p className={records.meta}>{t("admin.sitedesign.pages_tab.a_global_block_is_edited")}</p>
      {globals.length === 0 ? (
        <p className={records.meta}>{t("admin.sitedesign.pages_tab.this_site_has_no_global")}</p>
      ) : null}
      {globals.length === 0 ? null : (
        <ul className={styles.menuList} aria-labelledby="globals-title">
          {globals.map((x, i) => {
            const name =
              x.name.trim() === "" ? t("admin.sitedesign.pages_tab.a_new_global_block") : x.name;
            const where = placedOn(x.id);
            const problems = reasonsAt(save.error, ["pages", "globals", i]);
            return (
              <li
                key={x.id}
                className={styles.pageRow}
                role="group"
                aria-label={t("admin.sitedesign.pages_tab.global_block_name", { name })}
              >
                <span>
                  <strong>{name}</strong>{" "}
                  <span className={records.meta}>
                    {where.length === 0
                      ? t("admin.sitedesign.pages_tab.not_on_any_page")
                      : t("admin.sitedesign.pages_tab.on_where", { where: where.join(", ") })}
                  </span>
                </span>
                <div className={settings.row}>
                  <Button
                    variant="secondary"
                    isDisabled={editing === x.id}
                    onPress={() => {
                      setEditing(x.id);
                    }}
                  >
                    {t("admin.sitedesign.pages_tab.edit_name", { name })}
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={where.length > 0}
                    onPress={() => {
                      setSaved(false);
                      setGlobals((old) => old.filter((y) => y.id !== x.id));
                      if (editing === x.id) setEditing(undefined);
                    }}
                  >
                    {t("admin.sitedesign.pages_tab.remove_name", { name })}
                  </Button>
                </div>
                {where.length > 0 ? (
                  <p className={records.meta}>
                    {t("admin.sitedesign.pages_tab.to_remove_it_take_it_off", {
                      count: where.length,
                    })}
                  </p>
                ) : null}
                {problems.length > 0 && editing !== x.id ? (
                  <Note tone="amber">
                    {t("admin.sitedesign.pages_tab.this_global_block_needs_fixing")}
                  </Note>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant="secondary"
        isDisabled={globals.length >= MAX_GLOBAL_BLOCKS}
        onPress={() => {
          const id = crypto.randomUUID();
          setSaved(false);
          setGlobals((old) => [...old, { id, name: "", blocks: [emptyBlock("text")] }]);
          setEditing(id);
        }}
      >
        {t("admin.sitedesign.pages_tab.add_a_global_block")}
      </Button>
      {global === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>
            {global.name.trim() === ""
              ? t("admin.sitedesign.pages_tab.a_new_global_block")
              : global.name}
          </legend>
          <TextInput
            label={t("admin.sitedesign.pages_tab.name")}
            help={t("admin.sitedesign.pages_tab.for_you_and_other_staff")}
            value={global.name}
            maxLength={MAX_GLOBAL_BLOCK_NAME}
            isRequired
            errors={atGlobal(g, "name")}
            onChange={(name) => {
              changeGlobal(global.id, (x) => ({ ...x, name }));
            }}
          />
          <BlockList
            key={global.id}
            blocks={global.blocks}
            choices={GLOBAL_CHOICES}
            max={MAX_GLOBAL_BLOCK_BLOCKS}
            pages={choices}
            globals={globalChoices}
            reasons={(b) => atGlobal(g, "blocks", b)}
            empty={t("admin.sitedesign.pages_tab.a_global_block_holds_at_least")}
            onChange={(blocks) => {
              changeGlobal(global.id, (x) => ({ ...x, blocks }));
            }}
          />
        </fieldset>
      )}

      <Problems error={save.error} />
      {saved ? (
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
  readonly siteId: string | undefined;
  readonly value: string;
  readonly onChange: (recordId: string) => void;
}) {
  const [words, setWords] = useState("");
  const find = useMutation({
    mutationFn: async (q: string) =>
      (
        await api<{ records: ListedRecord[] }>(
          `/api/records?${new URLSearchParams({ q, limit: "10" }).toString()}`,
          props.siteId === undefined ? {} : { site: props.siteId },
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
  readonly row: PageRow;
  readonly globals: readonly GlobalChoice[];
  readonly errors: (key: string) => readonly string[];
  readonly onChange: (change: Pick<PageRow, "popupGlobalId" | "popupTitle">) => void;
}) {
  const { row } = props;
  const known = row.popupGlobalId === "" || props.globals.some((x) => x.id === row.popupGlobalId);
  const options = [
    { id: "", label: t("admin.sitedesign.pages_tab.no_popup") },
    ...props.globals.map((x) => ({ id: x.id, label: x.name })),
    ...(known
      ? []
      : [
          {
            id: row.popupGlobalId,
            label: t("admin.sitedesign.pages_tab.a_global_block_that_is_gone"),
          },
        ]),
  ];
  return (
    <fieldset className={styles.menu}>
      <legend className={records.sectionTitle}>{t("admin.sitedesign.pages_tab.popup")}</legend>
      <p className={records.meta}>{t("admin.sitedesign.pages_tab.show_one_of_your_global")}</p>
      <Choice
        label={t("admin.sitedesign.pages_tab.popup")}
        value={row.popupGlobalId}
        options={options}
        onChange={(popupGlobalId) => {
          props.onChange({ popupGlobalId, popupTitle: row.popupTitle });
        }}
      />
      {props.errors("globalId").length === 0 ? null : (
        <Note tone="amber">{props.errors("globalId").join(" ")}</Note>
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
  readonly pages: readonly SitePage[];
  /** The site's global blocks, for a page's "Global block" (T-088f2). */
  readonly globals?: readonly GlobalChoice[];
  readonly onChange: (block: BlockRow) => void;
  /** The site, for finding records (the collection blocks). */
  readonly siteId?: string;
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
                pages={props.pages}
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
      const globals = props.globals ?? [];
      // One the list doesn't have (removed meanwhile) is still offered, by
      // its ID, so the server's reason can be seen and the choice changed.
      const options = globals.some((x) => x.id === block.globalId)
        ? globals
        : [
            ...globals,
            {
              id: block.globalId,
              name: t("admin.sitedesign.pages_tab.a_global_block_that_is_gone"),
            },
          ];
      return (
        <>
          <Choice
            label={t("admin.sitedesign.pages_tab.global_block")}
            value={block.globalId}
            options={options.map((x) => ({ id: x.id, label: x.name }))}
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
