/**
 * The check of the page builder's own widgets (T-131n, D-513), apart from
 * what draws them (builder-blocks.ts), so that drawing a page needs no check
 * code (S-551).
 */
import { isArtifactIconId } from "./artifact-icons.js";
import {
  BUTTON_LOOKS,
  MAX_BUTTON_LABEL,
  MAX_GALLERY_ITEMS,
  MAX_HERO_HEADING,
  MAX_HERO_TEXT,
  MAX_ICON_ITEMS,
  MAX_ICON_TEXT,
  MAX_PANEL_ITEMS,
  MAX_PANEL_PARAGRAPH,
  MAX_PANEL_PARAGRAPHS,
  MAX_PANEL_TITLE,
  MAX_TABS,
  MAX_VIDEO_TITLE,
  MIN_TABS,
  SPACER_SIZES,
  VIDEO_PROVIDERS,
  type BuilderBlock,
  type Panel,
  type Picture,
} from "./builder-blocks.js";
import { isPlainObject, issue, type Issue } from "./issues.js";
import { isRecordId } from "./record-id-pattern.js";
import { checkMenuLink, checkPlainText, onlyKeys, type MenuItem } from "./site-menus.js";

const MAX_DESCRIPTION = 250;
const MAX_CAPTION = 500;
const MAX_HEADING = 200;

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
