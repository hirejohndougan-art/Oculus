/**
 * What a Blueprint page shows, as the blocks every other rule already reads
 * (T-199d): which records and pictures it uses, which pages it links to, its
 * one form, its global blocks. One element can give several (an image with
 * a link and a background); each says which element it came from.
 */
import type { MenuItem } from "../site-menus.js";
import type { SitePageBlock } from "../site-pages.js";
import { ownBlock } from "./oculus-widgets.js";
import { filled } from "./settings.js";
import type { LinkValue, PageElement, PictureValue, Settings, TextValue } from "./types.js";

export interface ElementBlock {
  readonly block: SitePageBlock;
  readonly elementId: string;
  /** Where it is, from the page's `elements`. */
  readonly path: readonly (string | number)[];
  /** A picture that is only decoration (a background, or marked so), so it needs no description. */
  readonly decoration?: true;
}

const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function pictureBlock(picture: PictureValue, description: string): SitePageBlock {
  return picture.recordId === undefined
    ? { type: "media", mediaId: picture.mediaId, description }
    : { type: "image", recordId: picture.recordId, description };
}

const BACKGROUNDS = [
  "background",
  "background_hover",
  "overlay",
  "overlay_hover",
  "_background",
  "_background_hover",
  "gradient_text",
  "btn_bg",
  "btn_hover_bg",
];

export function elementBlocks(elements: readonly PageElement[]): readonly ElementBlock[] {
  const out: ElementBlock[] = [];
  const visit = (element: PageElement, at: readonly (string | number)[]): void => {
    const s = filled(element);
    const add = (block: SitePageBlock, key: readonly (string | number)[], decoration = false) => {
      out.push({
        block,
        elementId: element.id,
        path: [...at, "settings", ...key],
        ...(decoration ? { decoration: true as const } : {}),
      });
    };
    const link = (value: unknown, label: string, key: readonly (string | number)[]) => {
      const to = (value as LinkValue | undefined)?.link;
      if (to) add({ type: "links", items: [{ label, link: to }] }, key);
    };
    for (const key of BACKGROUNDS) {
      const image = (s[key] as Settings | undefined)?.image as PictureValue | undefined;
      if (image) add(pictureBlock(image, ""), [key, "image"], true);
    }
    if (element.elType !== "widget") {
      if (element.elType === "container") link(s.link, "", ["link"]);
      element.elements.forEach((e, i) => {
        visit(e, [...at, "elements", i]);
      });
      return;
    }
    switch (element.widgetType) {
      case "heading": {
        const title = words(s.title);
        const level = s.tag === "h3" ? 3 : 2;
        if (title && /^h[2-6]$/.test(words(s.tag) || "h2"))
          add({ type: "heading", level, text: title }, ["title"]);
        link(s.link, title, ["link"]);
        return;
      }
      case "text-editor": {
        const editor = (s.editor ?? []) as TextValue;
        if (editor.length > 0) add({ type: "richtext", content: editor }, ["editor"]);
        return;
      }
      case "image": {
        const image = s.image as PictureValue | undefined;
        if (!image) return;
        const decoration = s.decorative === "yes";
        const alt = decoration ? "" : words(s.alt) || words(image.alt);
        add(pictureBlock(image, alt), ["image"], decoration);
        if (s.link_to === "custom") link(s.link, alt, ["link"]);
        return;
      }
      case "button-group":
      case "icon-list": {
        const name = element.widgetType === "button-group" ? "buttons" : "items";
        const entries = (Array.isArray(s[name]) ? s[name] : []) as readonly Settings[];
        const items: MenuItem[] = entries.flatMap((e) => {
          const to = (e.link as LinkValue | undefined)?.link;
          return to ? [{ label: words(e.aria) || words(e.text), link: to }] : [];
        });
        if (items.length > 0) add({ type: "links", items }, [name]);
        return;
      }
      case "search-form":
        add({ type: "search" }, ["label"]);
        return;
      default: {
        const block = ownBlock(element.widgetType, s);
        if (block) add(block, element.widgetType === "oculus-block" ? ["block"] : []);
      }
    }
  };
  elements.forEach((e, i) => {
    visit(e, [i]);
  });
  return out;
}
