/**
 * What the plain panel changes of a header or footer (S-2970): its color or
 * picture, which of the usual things it shows, how high it is, and a
 * footer's columns. Pure, on the editor's own elements: each is one step to
 * undo, and the main menu and an exhibit's link back are never touched.
 */
import { t } from "../../i18n";
import { inkOn } from "../../sitedesign/exhibitSetup";
import type { El, Piece } from "./plain-parts";

const kids = (el: El): readonly El[] => el.elements ?? [];
const all = (elements: readonly El[]): readonly El[] =>
  elements.flatMap((el) => [el, ...all(kids(el))]);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

interface Ground {
  readonly type?: string;
  readonly color?: string;
  readonly image?: { readonly url?: string };
}
const groundOf = (el: El | undefined): Ground => (el?.settings?.background ?? {}) as Ground;

export const colorOf = (elements: readonly El[]): string | undefined => {
  const color = text(groundOf(elements[0]).color);
  return color === "" ? undefined : color;
};
export const pictureUrlOf = (elements: readonly El[]): string => {
  const { image } = groundOf(elements[0]);
  return text(image?.url);
};

const without = (settings: El["settings"], ...keys: readonly string[]) =>
  Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => !keys.includes(key)));

const INK = ["text_color", "heading_color", "link_color"];

/** Every row of it in that color, with words that can be read on it; undefined: the site's own. */
export function withColor(elements: readonly El[], color: string | undefined): readonly El[] {
  return elements.map((el) => {
    const { image, ...ground } = groundOf(el);
    void image;
    const rest = without(el.settings, "background", ...INK);
    if (color === undefined) return { ...el, settings: rest };
    const ink = inkOn(color);
    return {
      ...el,
      settings: {
        ...rest,
        background: { ...ground, type: "classic", color },
        ...Object.fromEntries(INK.map((key) => [key, ink])),
      },
    };
  });
}

/** A picture behind its one row, over its color; undefined takes it off. */
export function withPicture(elements: readonly El[], image: object | undefined): readonly El[] {
  return elements.map((el, i) => {
    if (i > 0) return el;
    const { image: was, ...ground } = groundOf(el);
    void was;
    return {
      ...el,
      settings: {
        ...el.settings,
        background: {
          ...ground,
          type: "classic",
          ...(image === undefined ? {} : { image, size: "cover", position: "center center" }),
        },
      },
    };
  });
}

/* ---------------- what it shows ---------------- */

export const SHOWS = ["name", "line", "search"] as const;
export type Shows = (typeof SHOWS)[number];

/** The words right under the name, which is where a line about it goes. */
function lineIn(elements: readonly El[]): El | undefined {
  for (const el of all(elements)) {
    const at = kids(el).findIndex((k) => k.widgetType === "site-logo");
    const next = kids(el)[at + 1];
    if (at >= 0 && next?.widgetType === "text-editor") return next;
  }
  return undefined;
}
const shown = (elements: readonly El[], what: Shows): El | undefined =>
  what === "line"
    ? lineIn(elements)
    : all(elements).find(
        (el) => el.widgetType === (what === "name" ? "site-logo" : "search-form"),
      );
export const showsIn = (elements: readonly El[], what: Shows): boolean =>
  shown(elements, what) !== undefined;

const withoutEl = (elements: readonly El[], id: string): readonly El[] =>
  elements
    .filter((el) => el.id !== id)
    .map((el) => (el.elements === undefined ? el : { ...el, elements: withoutEl(el.elements, id) }));

/** The header with one of the usual things in it, or without it. */
export function withShown(
  elements: readonly El[],
  what: Shows,
  on: boolean,
  id: () => string,
): readonly El[] {
  const now = shown(elements, what);
  if ((now !== undefined) === on) return elements;
  if (now !== undefined) return withoutEl(elements, now.id);
  const made: El =
    what === "name"
      ? { id: id(), elType: "widget", widgetType: "site-logo", settings: {} }
      : what === "search"
        ? { id: id(), elType: "widget", widgetType: "search-form", settings: { button: "text" } }
        : {
            id: id(),
            elType: "widget",
            widgetType: "text-editor",
            settings: { editor: `<p>${t("builder.plain.line_start")}</p>` },
          };
  // The name first in the first place there is, a search box last in the last, the line under the name.
  const holders = all(elements).filter(
    (el) => el.elType !== "widget" && kids(el).some((k) => k.elType === "widget"),
  );
  const named = all(elements).find((el) => kids(el).some((k) => k.widgetType === "site-logo"));
  const into =
    what === "name" ? holders[0] : what === "search" ? holders.at(-1) : (named ?? holders[0]);
  if (into === undefined) return elements;
  const place = (list: readonly El[]): readonly El[] =>
    list.map((el) => {
      if (el.id !== into.id)
        return el.elements === undefined ? el : { ...el, elements: place(el.elements) };
      const inside = [...kids(el)];
      const link = inside.findIndex((k) => k.widgetType === "site-link");
      const at =
        what === "search"
          ? inside.length
          : what === "line"
            ? inside.findIndex((k) => k.widgetType === "site-logo") + 1
            : link + 1;
      return { ...el, elements: inside.toSpliced(at, 0, made) };
    });
  return place(elements);
}

/* ---------------- height ---------------- */

export const HEIGHTS = { short: 0, medium: 160, tall: 280 } as const;
export type HeightName = keyof typeof HEIGHTS;

export function heightOf(elements: readonly El[]): HeightName {
  const [first] = elements;
  const size = (first?.settings?.min_height as { readonly size?: unknown } | undefined)?.size;
  const px = first?.elType === "section" && first.settings?.height !== "min" ? 0 : Number(size ?? 0);
  return px >= HEIGHTS.tall ? "tall" : px >= HEIGHTS.medium ? "medium" : "short";
}

/** Its first row that high, its things in the middle of it. */
export function withHeight(elements: readonly El[], name: HeightName): readonly El[] {
  return elements.map((el, i) => {
    if (i > 0) return el;
    const rest = without(el.settings, "height", "min_height", "column_position");
    if (name === "short") return { ...el, settings: rest };
    return {
      ...el,
      settings: {
        ...rest,
        min_height: { size: HEIGHTS[name], unit: "px" },
        ...(el.elType === "section" ? { height: "min", column_position: "middle" } : {}),
      },
    };
  });
}

/* ---------------- a footer's columns ---------------- */

/** The row whose columns a footer is made of: the first with more than one, else the first. */
export const rowOf = (elements: readonly El[]): El | undefined =>
  elements.find((el) => kids(el).length > 1) ?? elements[0];

const plainWords = (html: string): string => {
  const words = new DOMParser().parseFromString(html, "text/html").body.textContent;
  return words.replace(/\s+/g, " ").trim();
};
/** What a column is called: its first heading or words. */
export function columnName(column: El, n: number): string {
  for (const el of all([column])) {
    const said = plainWords(
      el.widgetType === "text-editor" ? text(el.settings?.editor) : text(el.settings?.title),
    );
    if (said !== "") return said.length > 40 ? `${said.slice(0, 40).trim()}…` : said;
  }
  return t("builder.plain.column", { n });
}

/** The footer with that column one place earlier. */
export function columnEarlier(elements: readonly El[], columnId: string): readonly El[] {
  return elements.map((el) => {
    const at = kids(el).findIndex((k) => k.id === columnId);
    if (at < 1) return el;
    const next = [...kids(el)];
    next.splice(at - 1, 0, ...next.splice(at, 1));
    return { ...el, elements: next };
  });
}

/** What a new column starts with. */
export const NEW_COLUMN = (): readonly Piece[] => [
  {
    elType: "widget",
    widgetType: "heading",
    settings: { title: t("builder.plain.column_start"), tag: "h2" },
  },
  {
    elType: "widget",
    widgetType: "text-editor",
    settings: { editor: `<p>${t("builder.plain.start.words")}</p>` },
  },
];
