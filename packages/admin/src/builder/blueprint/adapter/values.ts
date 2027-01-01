/**
 * Blueprint's values and Oculus's (T-199c, D-634). The editor works with
 * addresses and a little HTML; a page keeps links by page or record, pictures
 * by their ID and text as formatted runs. Everything is turned both ways here
 * and nowhere else, and the server checks what comes out.
 *
 * A link is typed as today's builder has it (richtext.ts): `/` for the home
 * page, a page's address, `https://…`, `record:<ID>` or `search:<words>`; and
 * `#contact` for an anchor on the same page.
 */
import { spotName, widgetNameOf, widgetSettings } from "@oculus/core/blueprint";
import type {
  LinkValue,
  PageElement,
  PictureValue,
  Setting,
  Settings,
} from "@oculus/core/blueprint";
import {
  readElementTarget,
  readTarget,
  writeTarget,
  type LinkedPage,
  type RichBlock,
  type RichLink,
  type RichRun,
} from "../../richtext";

export interface Values {
  /** The pages whose names are known (EditedSite.learn). */
  readonly pages: readonly LinkedPage[];
  /** A picture's address in the admin, or "" while it isn't known. */
  readonly pictureUrl: (picture: PictureValue) => string;
  /** What a site picture's own citation says, and whether it is on no live page yet (S-2760). */
  readonly pictureNote?: (picture: PictureValue) => PictureNote | undefined;
  /** While drawing: a link that goes nowhere yet is left out instead of refused. */
  readonly lenient?: boolean;
}

export interface PictureNote {
  readonly cited?: { readonly line: string; readonly entry: string };
  readonly held?: true;
}

/** A link typed as words that go nowhere: told to the person, never dropped. */
export class LinkProblem extends Error {
  readonly elementId: string;
  constructor(elementId: string, typed: string) {
    super(typed);
    this.elementId = elementId;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const words = (v: unknown): string => (typeof v === "string" ? v : "");

/* ---------------- formatted text ---------------- */

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );

function runsHtml(runs: readonly RichRun[], pages: readonly LinkedPage[]): string {
  return runs
    .map((run) => {
      let html = escapeHtml(run.text);
      if (run.italic) html = `<em>${html}</em>`;
      if (run.bold) html = `<strong>${html}</strong>`;
      return run.link ? `<a href="${escapeHtml(writeTarget(run.link, pages))}">${html}</a>` : html;
    })
    .join("");
}

export function richHtml(blocks: readonly RichBlock[], pages: readonly LinkedPage[]): string {
  return blocks
    .map((b) => {
      if (b.type === "paragraph") return `<p>${runsHtml(b.runs, pages)}</p>`;
      const tag = b.ordered ? "ol" : "ul";
      return `<${tag}>${b.items.map((i) => `<li>${runsHtml(i, pages)}</li>`).join("")}</${tag}>`;
    })
    .join("");
}

interface Marks {
  readonly bold?: true;
  readonly italic?: true;
  readonly link?: RichLink;
}

/**
 * HTML as the editor's text box writes it, as formatted text. The HTML is
 * parsed into a document of its own, where nothing in it can run or load;
 * a tag formatted text doesn't have gives only its words.
 */
export function htmlRich(
  html: string,
  pages: readonly LinkedPage[],
  elementId = "",
  lenient = false,
): readonly RichBlock[] {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const out: RichBlock[] = [];
  let runs: RichRun[] = [];

  const push = (text: string, marks: Marks) => {
    const last = runs.at(-1);
    // Marks nobody sees, pasted with words (a soft hyphen, a direction), can't be saved: only the
    // joiners emoji and several scripts are written with stay (S-1896).
    let shown = text
      .replace(/[\s\u200b\ufeff]+/g, " ")
      .replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/gu, "");
    if (shown.startsWith(" ") && (last === undefined || last.text.endsWith(" ")))
      shown = shown.slice(1);
    if (shown === "") return;
    const same =
      last !== undefined &&
      last.bold === marks.bold &&
      last.italic === marks.italic &&
      JSON.stringify(last.link) === JSON.stringify(marks.link);
    if (same) runs[runs.length - 1] = { ...last, text: last.text + shown };
    else runs.push({ text: shown, ...marks });
  };
  /** The runs so far, tidied, or undefined when they hold nothing to read. */
  const taken = (): readonly RichRun[] | undefined => {
    const own = runs;
    runs = [];
    const last = own.at(-1);
    if (last !== undefined) {
      const end = last.text.trimEnd();
      if (end === "") own.pop();
      else own[own.length - 1] = { ...last, text: end };
    }
    return own.some((r) => /[\p{L}\p{N}]/u.test(r.text)) ? own : undefined;
  };
  const paragraph = () => {
    const own = taken();
    if (own) out.push({ type: "paragraph", runs: own });
  };
  const walk = (node: Node, marks: Marks, inItem: boolean): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        push(child.textContent ?? "", marks);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      switch (el.tagName) {
        case "SCRIPT":
        case "STYLE":
        case "TEMPLATE":
          break;
        case "B":
        case "STRONG":
          walk(el, { ...marks, bold: true }, inItem);
          break;
        case "I":
        case "EM":
          walk(el, { ...marks, italic: true }, inItem);
          break;
        case "A": {
          const typed = el.getAttribute("href") ?? "";
          const link = typed.trim() === "" ? undefined : readTarget(typed, pages);
          if (typed.trim() !== "" && link === undefined && !lenient)
            throw new LinkProblem(elementId, typed);
          walk(el, link ? { ...marks, link } : marks, inItem);
          break;
        }
        case "BR":
          if (inItem) push(" ", marks);
          else paragraph();
          break;
        case "UL":
        case "OL": {
          if (inItem) {
            push(" ", marks);
            walk(el, marks, true);
            break;
          }
          paragraph();
          const items: (readonly RichRun[])[] = [];
          for (const li of Array.from(el.children)) {
            walk(li, {}, true);
            const own = taken();
            if (own) items.push(own);
          }
          if (items.length > 0) out.push({ type: "list", ordered: el.tagName === "OL", items });
          break;
        }
        case "P":
        case "DIV":
        case "H1":
        case "H2":
        case "H3":
        case "H4":
        case "H5":
        case "H6":
        case "BLOCKQUOTE":
        case "LI":
          if (inItem) {
            push(" ", marks);
            walk(el, marks, true);
          } else {
            paragraph();
            walk(el, marks, false);
            paragraph();
          }
          break;
        default:
          walk(el, marks, inItem);
      }
    }
  };
  walk(body, {}, false);
  paragraph();
  return out;
}

/* ---------------- one value ---------------- */

function shownPicture(picture: PictureValue, v: Values): object {
  const id =
    picture.recordId === undefined ? `media:${picture.mediaId}` : `record:${picture.recordId}`;
  return {
    id,
    url: v.pictureUrl(picture),
    alt: picture.alt ?? "",
    ...(picture.source === undefined ? {} : { source: picture.source }),
    ...(picture.entry === undefined ? {} : { entry: picture.entry }),
    ...v.pictureNote?.(picture),
  };
}

function keptPicture(value: Record<string, unknown>): PictureValue | undefined {
  const [kind, id = ""] = words(value.id).split(":");
  const own = {
    ...(words(value.alt).trim() === "" ? {} : { alt: words(value.alt).trim() }),
    // Emptied by the person: said as nothing, not left to the picture's own.
    ...(typeof value.source === "string" ? { source: value.source.trim() } : {}),
    ...(typeof value.entry === "string" ? { entry: value.entry.trim() } : {}),
  };
  if (kind === "record") return { recordId: id, ...own };
  if (kind === "media") return { mediaId: id, ...own };
  return undefined;
}

function toEditor(setting: Setting, value: unknown, v: Values): unknown {
  switch (setting.type) {
    case "url": {
      const { link, spot, external } = value as LinkValue;
      if (spot !== undefined) return { url: `#${spot}`, external: false };
      if (link === undefined) return { url: "", external: false };
      return { url: writeTarget(link, v.pages), external: external === true };
    }
    case "media":
      return shownPicture(value as PictureValue, v);
    case "wysiwyg":
      return richHtml(value as readonly RichBlock[], v.pages);
    case "background": {
      const b = value as Settings;
      return b.image ? { ...b, image: shownPicture(b.image as PictureValue, v) } : b;
    }
    case "repeater":
      return (value as readonly Settings[]).map((entry) =>
        each(entry, setting.fields ?? [], (s, x) => toEditor(s, x, v)),
      );
    default:
      return value;
  }
}

/** The parts of a group Oculus has none of: Blueprint's editor may still write them. */
const NO_PARTS = new Set(["attachment", "image_size", "var"]);

function toPage(setting: Setting, value: unknown, v: Values, id: string): unknown {
  if (value === undefined || value === null) return undefined;
  switch (setting.type) {
    case "url": {
      const typed = isObj(value) ? words(value.url).trim() : words(value).trim();
      if (typed === "" || typed === "#") return undefined;
      // "#contact": an anchor on this page.
      const spot = typed.startsWith("#") ? spotName(typed.slice(1)) : "";
      if (spot !== "") return { spot };
      const link = readElementTarget(typed, v.pages);
      if (link === undefined) {
        if (v.lenient === true) return undefined;
        throw new LinkProblem(id, typed);
      }
      return { link, ...(isObj(value) && value.external === true ? { external: true } : {}) };
    }
    case "media":
      return isObj(value) ? keptPicture(value) : undefined;
    case "wysiwyg":
      return Array.isArray(value) ? value : htmlRich(words(value), v.pages, id, v.lenient);
    case "repeater":
      return Array.isArray(value)
        ? value.map((entry: Settings) => ({
            _id: entry._id,
            ...each(entry, setting.fields ?? [], (s, x) => toPage(s, x, v, id)),
          }))
        : undefined;
    case "slider":
    case "dimensions":
    case "typography":
    case "background":
    case "border":
    case "box_shadow":
    case "text_shadow":
    case "css_filters": {
      if (!isObj(value)) return undefined;
      const parts: Record<string, unknown> = {};
      for (const [key, part] of Object.entries(value)) {
        if (NO_PARTS.has(key) || part === undefined || part === null) continue;
        const own = key === "image" && isObj(part) ? keptPicture(part) : part;
        // A size with only its unit chosen says nothing yet.
        if (own !== undefined && !(isObj(own) && Object.keys(own).length === 0)) parts[key] = own;
      }
      return Object.keys(parts).length === 0 ? undefined : parts;
    }
    case "heading":
    case "notice":
      return undefined;
    default:
      return value;
  }
}

/** Each stored value of `settings` that is one of these settings', through `change`; others go. */
function each(
  settings: Settings,
  list: readonly Setting[],
  change: (setting: Setting, value: unknown) => unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = "_id" in settings ? { _id: settings._id } : {};
  for (const setting of list) {
    const names = setting.responsive
      ? [setting.name, `${setting.name}_tablet`, `${setting.name}_mobile`]
      : [setting.name];
    for (const name of names) {
      if (!(name in settings)) continue;
      const value = change(setting, settings[name]);
      if (value !== undefined) out[name] = value;
    }
  }
  return out;
}

/* ---------------- whole pages ---------------- */

type Loose = Record<string, unknown> & { elements?: readonly Loose[]; settings?: Settings };

function through(
  elements: readonly unknown[],
  change: (setting: Setting, value: unknown, id: string) => unknown,
  shape: (element: Loose, settings: Settings) => Loose,
): Loose[] {
  return (elements as readonly Loose[]).map((element) => {
    const known = widgetSettings(widgetNameOf(element as unknown as PageElement));
    const settings = isObj(element.settings) ? element.settings : {};
    const own = known
      ? each(settings, known.list, (s, x) => change(s, x, words(element.id)))
      : settings;
    const next = shape(element, own);
    if (element.elType !== "widget") next.elements = through(element.elements ?? [], change, shape);
    return next;
  });
}

export function editorElements(elements: readonly PageElement[], v: Values): readonly object[] {
  return through(
    elements,
    (s, x) => toEditor(s, x, v),
    (element, settings) => ({
      ...element,
      settings,
      ...(element.elType === "widget" ? { elements: [] } : {}),
    }),
  );
}

/** The editor's elements as a page keeps them. Throws `LinkProblem` for a link that goes nowhere. */
export function pageElementsOf(elements: readonly unknown[], v: Values): readonly PageElement[] {
  return through(
    elements,
    (s, x, id) => toPage(s, x, v, id),
    (element, settings) => ({
      id: element.id,
      elType: element.elType,
      settings,
      ...(element.elType === "widget" ? { widgetType: element.widgetType } : {}),
      ...(element.elType === "section" && element.isInner === true ? { isInner: true } : {}),
    }),
  ) as unknown as readonly PageElement[];
}
