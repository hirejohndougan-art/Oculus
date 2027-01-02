/**
 * What a Blueprint page shows, as the blocks every other rule already reads
 * (T-199d): which records and pictures it uses, which pages it links to, its
 * one form, its global blocks. One element can give several (an image with
 * a link and a background); each says which element it came from.
 */
import type { MenuItem } from "../site-menus.js";
import type { SitePageBlock } from "../site-pages.js";
import { ownBlock } from "./oculus-widgets.js";
import { filled, widgetNameOf, widgetSettings } from "./settings.js";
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

/** The settings whose words are on the page as they are written. */
const SAID = ["title", "before", "highlight", "after", "text", "description", "caption", "name"];
const MAX_SAID = 120;

/**
 * The words of everything in a box that is one big link: what a screen
 * reader says for it, since the link is drawn round all of it (S-1453).
 */
function wordsInside(elements: readonly PageElement[]): string {
  const said: string[] = [];
  const visit = (element: PageElement): void => {
    if (element.elType !== "widget") {
      element.elements.forEach(visit);
      return;
    }
    const s = filled(element);
    said.push(...SAID.map((key) => words(s[key])));
    for (const { block, decoration } of elementBlocks([element])) {
      if (block.type === "richtext") {
        said.push(
          ...block.content.flatMap((b) => {
            const runs = b.type === "paragraph" ? b.runs : b.items.flat();
            return runs.map((r) => r.text.trim());
          }),
        );
      } else if ((block.type === "image" || block.type === "media") && decoration !== true) {
        said.push(block.description);
      }
    }
  };
  elements.forEach(visit);
  return Array.from(said.filter(Boolean).join(" ")).slice(0, MAX_SAID).join("");
}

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
      if (to) add({ type: "links", items: [{ label, link: to as MenuItem["link"] }] }, key);
    };
    const entries = (value: unknown): readonly Settings[] =>
      Array.isArray(value) ? (value as readonly Settings[]) : [];
    /** A widget's title, when it is drawn as a heading. */
    const title = (
      value: unknown,
      tag: unknown,
      usual: string,
      key: readonly (string | number)[],
    ) => {
      const drawn = words(tag) || usual;
      if (words(value) && /^h[2-6]$/.test(drawn))
        add({ type: "heading", level: drawn === "h2" ? 2 : 3, text: words(value) }, key);
    };
    const known = widgetSettings(widgetNameOf(element))?.list ?? [];
    for (const key of known.filter((k) => k.type === "background").map((k) => k.name)) {
      const image = (s[key] as Settings | undefined)?.image as PictureValue | undefined;
      if (image) add(pictureBlock(image, ""), [key, "image"], true);
    }
    if (element.elType !== "widget") {
      if (element.elType === "container" && s.link)
        link(s.link, wordsInside(element.elements), ["link"]);
      element.elements.forEach((e, i) => {
        visit(e, [...at, "elements", i]);
      });
      return;
    }
    switch (element.widgetType) {
      case "heading": {
        const heading = words(s.title);
        const level = s.tag === "h3" ? 3 : 2;
        if (heading && /^h[2-6]$/.test(words(s.tag) || "h2"))
          add({ type: "heading", level, text: heading }, ["title"]);
        link(s.link, heading, ["link"]);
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
        const items: MenuItem[] = entries(s[name]).flatMap((e) => {
          const to = (e.link as LinkValue | undefined)?.link;
          return to
            ? [{ label: words(e.aria) || words(e.text), link: to as MenuItem["link"] }]
            : [];
        });
        if (items.length > 0) add({ type: "links", items }, [name]);
        return;
      }
      case "icon":
        link(s.link, words(s.label), ["link"]);
        return;
      case "icon-box":
      case "image-box": {
        const image = s.image as PictureValue | undefined;
        if (element.widgetType === "image-box" && image)
          add(pictureBlock(image, words(s.alt) || words(image.alt)), ["image"]);
        title(s.title, s.title_tag, "h3", ["title"]);
        link(s.link, words(s.title) || words(s.description), ["link"]);
        return;
      }
      case "blockquote":
        link(s.source_url, words(s.author), ["source_url"]);
        return;
      case "testimonial":
      case "team-member": {
        // The name beside the photo says who it is.
        const image = s.image as PictureValue | undefined;
        if (image) add(pictureBlock(image, ""), ["image"], true);
        if (element.widgetType === "team-member") title(s.name, s.name_tag, "h3", ["name"]);
        link(s.link, words(s.name), ["link"]);
        entries(s.social).forEach((e, i) => {
          link(e.url, words(e.label) || words(e.icon), ["social", i, "url"]);
        });
        return;
      }
      case "process-steps":
        entries(s.steps).forEach((e, i) => {
          title(e.title, s.title_tag, "h3", ["steps", i, "title"]);
          link(e.link, words(e.title), ["steps", i, "link"]);
        });
        return;
      case "price-list":
        entries(s.items).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, ""), ["items", i, "image"], true);
          title(e.title, s.title_tag, "span", ["items", i, "title"]);
          link(e.link, words(e.title), ["items", i, "link"]);
        });
        return;
      case "dual-heading": {
        const all = [s.before, s.highlight, s.after].map(words).filter(Boolean).join(" ");
        title(all, s.tag, "h2", ["highlight"]);
        link(s.link, all, ["link"]);
        return;
      }
      case "social-icons":
        entries(s.items).forEach((e, i) => {
          link(e.link, words(e.label) || words(e.network), ["items", i, "link"]);
        });
        return;
      case "price-table":
        title(s.title, s.title_tag, "h3", ["title"]);
        link(s.link, words(s.button_text), ["link"]);
        return;
      case "call-to-action": {
        const image = s.bg_image as PictureValue | undefined;
        const graphic = s.graphic === "image" ? (s.graphic_image as PictureValue) : undefined;
        if (image) add(pictureBlock(image, words(image.alt)), ["bg_image"], !words(image.alt));
        if (graphic) add(pictureBlock(graphic, words(graphic.alt)), ["graphic_image"]);
        title(s.title, s.title_tag, "h2", ["title"]);
        link(s.link, words(s.button_text) || words(s.title), ["link"]);
        return;
      }
      case "hover-card": {
        const image = s.image as PictureValue | undefined;
        if (image) add(pictureBlock(image, ""), ["image"], true);
        title(s.title, s.title_tag, "h3", ["title"]);
        link(s.link, words(s.title) || words(s.link_text), ["link"]);
        return;
      }
      case "review-box": {
        const image = s.image as PictureValue | undefined;
        if (image) add(pictureBlock(image, ""), ["image"], true);
        title(s.title, s.title_tag, "h3", ["title"]);
        link(s.link, words(s.button_text), ["link"]);
        return;
      }
      case "comparison-table":
        entries(s.plans).forEach((e, i) => {
          link(e.link, words(e.button_text), ["plans", i, "link"]);
        });
        return;
      case "how-to": {
        const image = s.image as PictureValue | undefined;
        if (image) add(pictureBlock(image, ""), ["image"], true);
        title(s.title, s.title_tag, "h2", ["title"]);
        entries(s.steps).forEach((e, i) => {
          const picture = e.image as PictureValue | undefined;
          const content = (Array.isArray(e.text) ? e.text : []) as TextValue;
          if (picture) add(pictureBlock(picture, ""), ["steps", i, "image"], true);
          if (content.length > 0) add({ type: "richtext", content }, ["steps", i, "text"]);
        });
        return;
      }
      case "image-swap": {
        const image = s.image as PictureValue | undefined;
        const other = s.hover_image as PictureValue | undefined;
        if (image) add(pictureBlock(image, words(image.alt)), ["image"]);
        if (other) add(pictureBlock(other, ""), ["hover_image"], true);
        link(s.link, words(image?.alt) || words(s.caption), ["link"]);
        return;
      }
      case "accordion":
      case "toggle":
        entries(s.items).forEach((e, i) => {
          const content = (Array.isArray(e.content) ? e.content : []) as TextValue;
          title(e.title, s.title_tag, "div", ["items", i, "title"]);
          if (content.length > 0) add({ type: "richtext", content }, ["items", i, "content"]);
        });
        return;
      case "tabs":
        entries(s.tabs).forEach((e, i) => {
          const content = (Array.isArray(e.content) ? e.content : []) as TextValue;
          if (content.length > 0) add({ type: "richtext", content }, ["tabs", i, "content"]);
        });
        return;
      case "flip-box": {
        const image = s.graphic_image as PictureValue | undefined;
        if (s.graphic === "image" && image)
          add(pictureBlock(image, words(image.alt)), ["graphic_image"]);
        title(s.front_title, s.title_tag, "h3", ["front_title"]);
        title(s.back_title, s.title_tag, "h3", ["back_title"]);
        link(s.link, words(s.button_text) || words(s.back_title), ["link"]);
        return;
      }
      case "timeline":
        entries(s.items).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          const content = (Array.isArray(e.content) ? e.content : []) as TextValue;
          if (image) add(pictureBlock(image, words(image.alt)), ["items", i, "image"]);
          title(e.title, s.title_tag, "h3", ["items", i, "title"]);
          if (content.length > 0) add({ type: "richtext", content }, ["items", i, "content"]);
          link(e.link, words(e.button_text) || words(e.title), ["items", i, "link"]);
        });
        return;
      case "content-toggle":
        for (const name of ["content_a", "content_b"]) {
          const content = (Array.isArray(s[name]) ? s[name] : []) as TextValue;
          if (s.mode === "content" && content.length > 0)
            add({ type: "richtext", content }, [name]);
        }
        return;
      case "image-accordion":
        // Its pictures are backgrounds: the words on them say what they are.
        entries(s.items).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, ""), ["items", i, "image"], true);
          title(e.title, s.title_tag, "h3", ["items", i, "title"]);
          link(e.link, words(e.button_text), ["items", i, "link"]);
        });
        return;
      case "before-after":
        for (const name of ["before_image", "after_image"]) {
          const image = s[name] as PictureValue | undefined;
          if (image) add(pictureBlock(image, words(image.alt)), [name]);
        }
        return;
      case "hotspot": {
        const image = s.image as PictureValue | undefined;
        if (image) add(pictureBlock(image, words(s.alt) || words(image.alt)), ["image"]);
        entries(s.pins).forEach((e, i) => {
          const content = (Array.isArray(e.content) ? e.content : []) as TextValue;
          if (content.length > 0) add({ type: "richtext", content }, ["pins", i, "content"]);
          link(e.link, words(e.link_text) || words(e.title), ["pins", i, "link"]);
        });
        return;
      }
      case "gallery":
      case "image-carousel":
        entries(s.gallery).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, words(image.alt)), ["gallery", i, "image"]);
          link(e.link, words(e.caption) || words(image?.alt), ["gallery", i, "link"]);
        });
        return;
      case "testimonial-carousel":
        entries(s.items).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, ""), ["items", i, "image"], true);
          link(e.link, words(e.name), ["items", i, "link"]);
        });
        return;
      case "logo-carousel":
        entries(s.logos).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, words(e.name)), ["logos", i, "image"]);
          link(e.link, words(e.name), ["logos", i, "link"]);
        });
        return;
      case "story-cards":
        entries(s.cards).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          const content = (Array.isArray(e.content) ? e.content : []) as TextValue;
          if (image)
            add(pictureBlock(image, words(e.alt) || words(image.alt)), ["cards", i, "image"]);
          title(e.title, "h2", "h2", ["cards", i, "title"]);
          if (content.length > 0) add({ type: "richtext", content }, ["cards", i, "content"]);
          link(e.link, words(e.link_text), ["cards", i, "link"]);
        });
        return;
      case "credits":
        if (words(s.heading))
          add({ type: "heading", level: 2, text: words(s.heading) }, ["heading"]);
        entries(s.credits).forEach((e, i) => {
          const logo = e.logo as PictureValue | undefined;
          const said = words(e.alt) || words(logo?.alt) || words(e.name);
          if (logo) add(pictureBlock(logo, said), ["credits", i, "logo"]);
          link(e.link, words(e.name) || said, ["credits", i, "link"]);
        });
        return;
      case "page-sources":
        if (words(s.heading))
          add({ type: "heading", level: 2, text: words(s.heading) }, ["heading"]);
        entries(s.entries).forEach((e, i) => {
          link(e.link, words(e.text), ["entries", i, "link"]);
        });
        return;
      case "slides":
        // A slide's picture is behind its words, which say what matters.
        entries(s.slides).forEach((e, i) => {
          const image = e.image as PictureValue | undefined;
          if (image) add(pictureBlock(image, ""), ["slides", i, "image"], true);
          title(e.title, s.title_tag, "h2", ["slides", i, "title"]);
          link(e.link, words(e.button_text) || words(e.title), ["slides", i, "link"]);
        });
        return;
      case "text-path":
        link(s.link, words(s.text), ["link"]);
        return;
      case "sitemap":
        entries(s.sections).forEach((e, i) => {
          title(e.title, s.title_tag, "h3", ["sections", i, "title"]);
          link(e.under, words(e.title), ["sections", i, "under"]);
        });
        return;
      case "table-of-contents":
        title(s.title, s.title_tag, "div", ["title"]);
        entries(s.entries).forEach((e, i) => {
          link(e.link, words(e.text), ["entries", i, "link"]);
        });
        return;
      case "device-mockup":
      case "scrolling-image": {
        const image = s.image as PictureValue | undefined;
        const said = words(s.alt) || words(image?.alt);
        if (image) add(pictureBlock(image, said), ["image"]);
        link(s.link, said || words(s.caption), ["link"]);
        return;
      }
      case "content-reveal":
      case "tooltip": {
        const content = (Array.isArray(s.content) ? s.content : []) as TextValue;
        if (content.length > 0) add({ type: "richtext", content }, ["content"]);
        return;
      }
      case "business-hours":
        title(s.title, s.title_tag, "h3", ["title"]);
        return;
      case "notification-bar":
        link(s.link, words(s.button_text), ["link"]);
        return;
      case "alert":
      case "counter":
        title(s.title, s.title_tag, "div", ["title"]);
        return;
      case "progress-bar":
        title(s.title, s.title_tag, "span", ["title"]);
        return;
      case "progress-ring":
        title(s.title, s.title_tag, "h3", ["title"]);
        return;
      case "stats-grid":
        entries(s.items).forEach((e, i) => {
          title(e.label, s.label_tag, "div", ["items", i, "label"]);
        });
        return;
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
