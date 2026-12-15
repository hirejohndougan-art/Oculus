/**
 * The page builder's own widgets (T-131n, D-513): buttons, spacers,
 * dividers, image galleries, video embeds, accordions, tabs, icon lists and
 * a hero banner. Checked data like every block (site-pages.ts calls
 * `checkBuilderBlock` for these types): plain text, the menus' links,
 * records and site images by ID, a theme spacing step, one of the artifact
 * icons, a YouTube or Vimeo video by its ID. They go only in a builder
 * page's layout (never a simple page's blocks, a global block, a header or
 * a footer), and the public host draws each from its own markup (no
 * script: accordions and tabs as `details`, a video loaded only when opened).
 */
import { isArtifactIconId } from "./artifact-icons.js";
import { isPlainObject, issue, type Issue } from "./issues.js";
import { isRecordId } from "./record-id-pattern.js";
import {
  checkMenuLink,
  checkPlainText,
  onlyKeys,
  type MenuItem,
  type MenuLink,
} from "./site-menus.js";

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
const MAX_DESCRIPTION = 250;
const MAX_CAPTION = 500;
const MAX_HEADING = 200;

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

/** A YouTube video ID is 11 letters, digits, `-` and `_`; a Vimeo one is digits. */
const VIDEO_ID: Readonly<Record<(typeof VIDEO_PROVIDERS)[number], RegExp>> = Object.freeze({
  youtube: /^[A-Za-z0-9_-]{11}$/,
  vimeo: /^\d{1,12}$/,
});

function checkList<T>(
  value: unknown,
  min: number,
  max: number,
  path: (string | number)[],
  issues: Issue[],
  what: string,
  each: (item: unknown, at: (string | number)[]) => T | undefined,
): readonly T[] | undefined {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    issues.push(issue(path, "invalid_items", `${what} holds ${String(min)} to ${String(max)}.`));
    return undefined;
  }
  const out: T[] = [];
  value.forEach((item: unknown, i) => {
    const checked = each(item, [...path, i]);
    if (checked !== undefined) out.push(checked);
  });
  return out.length === value.length ? Object.freeze(out) : undefined;
}

function checkPicture(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): Picture | undefined {
  if (!isPlainObject(value)) {
    issues.push(
      issue(path, "not_an_object", "A picture is { recordId or mediaId, description, caption? }."),
    );
    return undefined;
  }
  onlyKeys(value, ["recordId", "mediaId", "description", "caption"], path, issues);
  const record = value.recordId;
  const media = value.mediaId;
  if ((record === undefined) === (media === undefined)) {
    issues.push(
      issue(
        path,
        "invalid_picture",
        "A picture is a record's image (recordId) or one of the site's (mediaId).",
      ),
    );
    return undefined;
  }
  const id = record ?? media;
  if (!isRecordId(id)) {
    issues.push(
      record === undefined
        ? issue([...path, "mediaId"], "invalid_media", "Show one of the site's images by its ID.")
        : issue([...path, "recordId"], "invalid_record", "Show a record's image by its ID."),
    );
  }
  const description = checkPlainText(
    value.description,
    MAX_DESCRIPTION,
    [...path, "description"],
    issues,
    "An image's description",
  );
  const caption =
    value.caption === undefined
      ? undefined
      : checkPlainText(value.caption, MAX_CAPTION, [...path, "caption"], issues, "A caption");
  if (!isRecordId(id) || description === undefined) return undefined;
  if (value.caption !== undefined && caption === undefined) return undefined;
  const rest = { description, ...(caption === undefined ? {} : { caption }) };
  return Object.freeze(record === undefined ? { mediaId: id, ...rest } : { recordId: id, ...rest });
}

function checkPanel(value: unknown, path: (string | number)[], issues: Issue[]): Panel | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A panel is { title, paragraphs }."));
    return undefined;
  }
  onlyKeys(value, ["title", "paragraphs"], path, issues);
  const title = checkPlainText(value.title, MAX_PANEL_TITLE, [...path, "title"], issues, "A title");
  const paragraphs = checkList(
    value.paragraphs,
    1,
    MAX_PANEL_PARAGRAPHS,
    [...path, "paragraphs"],
    issues,
    "A panel",
    (p, at) => checkPlainText(p, MAX_PANEL_PARAGRAPH, at, issues, "A paragraph"),
  );
  if (title === undefined || paragraphs === undefined) return undefined;
  return Object.freeze({ title, paragraphs });
}

function checkButton(
  value: unknown,
  path: (string | number)[],
  issues: Issue[],
): MenuItem | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A button is { label, link }."));
    return undefined;
  }
  onlyKeys(value, ["label", "link"], path, issues);
  const label = checkPlainText(
    value.label,
    MAX_BUTTON_LABEL,
    [...path, "label"],
    issues,
    "A button's words",
  );
  const link = checkMenuLink(value.link, [...path, "link"], issues);
  return label === undefined || link === undefined ? undefined : Object.freeze({ label, link });
}

/** One of the builder's own widgets' settings as a block `{ type, … }`, checked. */
export function checkBuilderBlock(
  value: Record<string, unknown>,
  path: (string | number)[],
  issues: Issue[],
): BuilderBlock | undefined {
  switch (value.type) {
    case "button": {
      onlyKeys(value, ["type", "label", "link", "look"], path, issues);
      const button = checkButton({ label: value.label, link: value.link }, path, issues);
      const look = value.look;
      if (look !== undefined && !(BUTTON_LOOKS as readonly unknown[]).includes(look)) {
        issues.push(issue([...path, "look"], "invalid_look", "A button is primary or secondary."));
        return undefined;
      }
      if (button === undefined) return undefined;
      return Object.freeze({
        type: "button",
        ...button,
        ...(look === undefined ? {} : { look: look as (typeof BUTTON_LOOKS)[number] }),
      });
    }
    case "spacer": {
      onlyKeys(value, ["type", "size"], path, issues);
      if (!(SPACER_SIZES as readonly unknown[]).includes(value.size)) {
        issues.push(
          issue(
            [...path, "size"],
            "invalid_size",
            "A spacer is one of the theme's spacing steps, 1 to 8.",
          ),
        );
        return undefined;
      }
      return Object.freeze({ type: "spacer", size: value.size as (typeof SPACER_SIZES)[number] });
    }
    case "divider":
      onlyKeys(value, ["type"], path, issues);
      return Object.freeze({ type: "divider" });
    case "gallery": {
      onlyKeys(value, ["type", "heading", "items"], path, issues);
      const heading =
        value.heading === undefined
          ? undefined
          : checkPlainText(value.heading, MAX_HEADING, [...path, "heading"], issues, "A heading");
      const items = checkList(
        value.items,
        1,
        MAX_GALLERY_ITEMS,
        [...path, "items"],
        issues,
        "A gallery",
        (item, at) => checkPicture(item, at, issues),
      );
      if (items === undefined || (value.heading !== undefined && heading === undefined))
        return undefined;
      return Object.freeze({
        type: "gallery",
        items,
        ...(heading === undefined ? {} : { heading }),
      });
    }
    case "video": {
      onlyKeys(value, ["type", "provider", "videoId", "title", "transcript"], path, issues);
      const provider = value.provider;
      if (provider !== "youtube" && provider !== "vimeo") {
        issues.push(
          issue([...path, "provider"], "invalid_provider", "A video is on YouTube or Vimeo."),
        );
        return undefined;
      }
      const videoId = value.videoId;
      if (typeof videoId !== "string" || !VIDEO_ID[provider].test(videoId)) {
        issues.push(
          issue(
            [...path, "videoId"],
            "invalid_video",
            provider === "youtube"
              ? "A YouTube video's ID is the 11 letters, digits, - and _ after watch?v= in its address."
              : "A Vimeo video's ID is the number at the end of its address.",
          ),
        );
        return undefined;
      }
      const title = checkPlainText(
        value.title,
        MAX_VIDEO_TITLE,
        [...path, "title"],
        issues,
        "A video's title",
      );
      const transcript =
        value.transcript === undefined
          ? undefined
          : checkMenuLink(value.transcript, [...path, "transcript"], issues);
      if (title === undefined || (value.transcript !== undefined && transcript === undefined))
        return undefined;
      return Object.freeze({
        type: "video",
        provider,
        videoId,
        title,
        ...(transcript === undefined ? {} : { transcript }),
      });
    }
    case "accordion":
    case "tabs": {
      onlyKeys(value, ["type", "items"], path, issues);
      const tabs = value.type === "tabs";
      const items = checkList(
        value.items,
        tabs ? MIN_TABS : 1,
        tabs ? MAX_TABS : MAX_PANEL_ITEMS,
        [...path, "items"],
        issues,
        tabs ? "A set of tabs" : "An accordion",
        (item, at) => checkPanel(item, at, issues),
      );
      if (items === undefined) return undefined;
      return Object.freeze({ type: tabs ? "tabs" : "accordion", items });
    }
    case "icons": {
      onlyKeys(value, ["type", "items"], path, issues);
      const items = checkList(
        value.items,
        1,
        MAX_ICON_ITEMS,
        [...path, "items"],
        issues,
        "An icon list",
        (item, at) => {
          if (!isPlainObject(item)) {
            issues.push(issue(at, "not_an_object", "An icon list's line is { icon, text }."));
            return undefined;
          }
          onlyKeys(item, ["icon", "text"], at, issues);
          const icon = item.icon;
          if (typeof icon !== "string" || !isArtifactIconId(icon)) {
            issues.push(
              issue([...at, "icon"], "invalid_icon", "Choose one of the artifact icons."),
            );
            return undefined;
          }
          const text = checkPlainText(item.text, MAX_ICON_TEXT, [...at, "text"], issues, "A line");
          return text === undefined ? undefined : Object.freeze({ icon, text });
        },
      );
      return items === undefined ? undefined : Object.freeze({ type: "icons", items });
    }
    case "hero": {
      onlyKeys(value, ["type", "heading", "text", "picture", "button"], path, issues);
      const heading = checkPlainText(
        value.heading,
        MAX_HERO_HEADING,
        [...path, "heading"],
        issues,
        "A heading",
      );
      const text =
        value.text === undefined
          ? undefined
          : checkPlainText(value.text, MAX_HERO_TEXT, [...path, "text"], issues, "The words");
      const picture = checkPicture(value.picture, [...path, "picture"], issues);
      const button =
        value.button === undefined
          ? undefined
          : checkButton(value.button, [...path, "button"], issues);
      if (
        heading === undefined ||
        picture === undefined ||
        (value.text !== undefined && text === undefined) ||
        (value.button !== undefined && button === undefined)
      ) {
        return undefined;
      }
      return Object.freeze({
        type: "hero",
        heading,
        picture,
        ...(text === undefined ? {} : { text }),
        ...(button === undefined ? {} : { button }),
      });
    }
    default:
      return undefined;
  }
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
