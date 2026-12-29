/**
 * The page builder's own widgets (T-131n, D-513): buttons, spacers,
 * dividers, image galleries, video embeds, accordions, tabs, icon lists and
 * a hero banner. Checked data like every block (site-pages.ts calls
 * `checkBuilderBlock`, builder-block-check.ts, for these types): plain text, the menus' links,
 * records and site images by ID, a theme spacing step, one of the artifact
 * icons, a YouTube or Vimeo video by its ID. They go only in a builder
 * page's layout (never a simple page's blocks, a global block, a header or
 * a footer), and the public host draws each from its own markup (no
 * script: accordions and tabs as `details`, a video loaded only when opened).
 */
import type { RichRun } from "./rich-text.js";
import type { MenuItem, MenuLink } from "./site-menus.js";

export const BUILDER_BLOCK_TYPES = Object.freeze([
  "button",
  "spacer",
  "divider",
  "gallery",
  "video",
  "accordion",
  "tabs",
  "icons",
  "hero",
] as const);
export type BuilderBlockType = (typeof BUILDER_BLOCK_TYPES)[number];

export const MAX_BUTTON_LABEL = 60;
export const MAX_GALLERY_ITEMS = 24;
export const MAX_PANEL_ITEMS = 20;
export const MIN_TABS = 2;
export const MAX_TABS = 8;
export const MAX_PANEL_TITLE = 120;
export const MAX_PANEL_PARAGRAPHS = 20;
export const MAX_PANEL_PARAGRAPH = 2000;
export const MAX_ICON_ITEMS = 20;
export const MAX_ICON_TEXT = 200;
export const MAX_VIDEO_TITLE = 200;
export const MAX_HERO_HEADING = 200;
export const MAX_HERO_TEXT = 500;
export const SPACER_SIZES = Object.freeze(["1", "2", "3", "4", "5", "6", "7", "8"] as const);
export const BUTTON_LOOKS = Object.freeze(["primary", "secondary"] as const);
export const VIDEO_PROVIDERS = Object.freeze(["youtube", "vimeo"] as const);

/** A picture: a record's image or one of the site's own, always with its description. */
export type Picture =
  | {
      readonly recordId: string;
      readonly description: string;
      readonly caption?: string;
    }
  | {
      readonly mediaId: string;
      readonly description: string;
      readonly caption?: string;
    };

export interface Panel {
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export type BuilderBlock =
  | {
      readonly type: "button";
      readonly label: string;
      readonly link: MenuLink;
      readonly look?: (typeof BUTTON_LOOKS)[number];
    }
  | { readonly type: "spacer"; readonly size: (typeof SPACER_SIZES)[number] }
  | { readonly type: "divider" }
  | { readonly type: "gallery"; readonly heading?: string; readonly items: readonly Picture[] }
  | {
      readonly type: "video";
      readonly provider: (typeof VIDEO_PROVIDERS)[number];
      readonly videoId: string;
      readonly title: string;
      /** Where its captions or transcript are, when it has them. */
      readonly transcript?: MenuLink;
    }
  | { readonly type: "accordion"; readonly items: readonly Panel[] }
  | { readonly type: "tabs"; readonly items: readonly Panel[] }
  | {
      readonly type: "icons";
      readonly items: readonly { readonly icon: string; readonly text: string }[];
    }
  | {
      readonly type: "hero";
      readonly heading: string;
      readonly text?: string;
      readonly picture: Picture;
      readonly button?: MenuItem;
    };

export function isBuilderBlockType(type: unknown): type is BuilderBlockType {
  return typeof type === "string" && (BUILDER_BLOCK_TYPES as readonly string[]).includes(type);
}

/** The labelled links a builder block shows (for the pages' link rules and the accessibility check). */
export function builderBlockLinks(block: BuilderBlock): readonly MenuItem[] {
  switch (block.type) {
    case "button":
      return [{ label: block.label, link: block.link }];
    case "hero":
      return block.button === undefined ? [] : [block.button];
    case "video":
      return block.transcript === undefined ? [] : [{ label: block.title, link: block.transcript }];
    default:
      return [];
  }
}

/**
 * A paragraph's or item's runs, those next to each other with the same link
 * together: a link with a word in bold is still one link (S-1896).
 * Here, not with the text's check, so that drawing a page needs none (S-551).
 */
export function linkedPieces(
  runs: readonly RichRun[],
): readonly { readonly link?: MenuLink; readonly runs: readonly RichRun[] }[] {
  const out: { readonly link?: MenuLink; readonly runs: RichRun[] }[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (last !== undefined && JSON.stringify(last.link) === JSON.stringify(run.link))
      last.runs.push(run);
    else out.push({ ...(run.link === undefined ? {} : { link: run.link }), runs: [run] });
  }
  return out;
}

/** The pictures a builder block shows. */
export function builderBlockPictures(block: BuilderBlock): readonly Picture[] {
  if (block.type === "gallery") return block.items;
  if (block.type === "hero") return [block.picture];
  return [];
}

/** The record IDs a builder block names (its pictures' and its links'). */
export function builderBlockRecordIds(block: BuilderBlock): readonly string[] {
  return [
    ...builderBlockPictures(block).flatMap((p) => ("recordId" in p ? [p.recordId] : [])),
    ...builderBlockLinks(block).flatMap((l) => (l.link.type === "record" ? [l.link.recordId] : [])),
  ];
}

/** The site media IDs a builder block shows. */
export function builderBlockMediaIds(block: BuilderBlock): readonly string[] {
  return builderBlockPictures(block).flatMap((p) => ("mediaId" in p ? [p.mediaId] : []));
}

/** The address a video is played from, privacy-enhanced (no cookies before it plays). */
export function videoEmbedUrl(block: {
  readonly provider: "youtube" | "vimeo";
  readonly videoId: string;
}): string {
  return block.provider === "youtube"
    ? `https://www.youtube-nocookie.com/embed/${block.videoId}`
    : `https://player.vimeo.com/video/${block.videoId}?dnt=1`;
}

/** The origins a page with videos must let frames come from (its Content-Security-Policy). */
export const VIDEO_FRAME_ORIGINS = Object.freeze([
  "https://www.youtube-nocookie.com",
  "https://player.vimeo.com",
] as const);
