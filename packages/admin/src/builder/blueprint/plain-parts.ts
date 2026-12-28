/**
 * A page as someone sees it (S-2970): the parts one under another that can
 * be moved, copied and deleted whole, and what "Add something here" puts
 * between them. Pure, on the editor's own elements.
 *
 * A section with several columns is one part, "Photo with words" say; so is
 * a Box. A section of one column holds its elements one under another, so
 * each of those is a part, unless there is only one.
 */
import { t } from "../../i18n";

export interface El {
  readonly id: string;
  readonly elType: string;
  readonly widgetType?: string;
  readonly isInner?: boolean;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly elements?: readonly El[];
}
/** One to be placed: it is given its ID then. */
export type Piece = Omit<El, "id" | "elements"> & { readonly elements?: readonly Piece[] };

const kids = (el: El): readonly El[] => el.elements ?? [];

/** The part's element, with the top element it is in or is. */
interface Place {
  readonly el: El;
  readonly top: number;
  /** Its place in the one column it is in; undefined when it is the top element itself. */
  readonly at: number | undefined;
}

function places(elements: readonly El[]): readonly Place[] {
  return elements.flatMap((el, top): readonly Place[] => {
    const [column, ...more] = kids(el);
    if (el.elType !== "section" || column === undefined || more.length > 0)
      return [{ el, top, at: undefined }];
    return kids(column).length < 2
      ? [{ el, top, at: undefined }]
      : kids(column).map((one, at) => ({ el: one, top, at }));
  });
}

export const partsOf = (elements: readonly El[]): readonly El[] =>
  places(elements).map((p) => p.el);

const holds = (el: El, id: string): boolean => el.id === id || kids(el).some((k) => holds(k, id));

/** The part an element is, or is in; undefined for a section around several. */
export const partOf = (elements: readonly El[], id: string | null): El | undefined =>
  id === null ? undefined : partsOf(elements).find((part) => holds(part, id));

/** Whether a part can still go up (-1) or down (1). */
export function canMove(elements: readonly El[], id: string, by: 1 | -1): boolean {
  const all = partsOf(elements);
  const at = all.findIndex((p) => p.id === id);
  return at >= 0 && all[at + by] !== undefined;
}

/** The section every part of its own stands in: as wide as the page's words, as a new page's is. */
const around = (
  elements: readonly El[],
  id: () => string,
  settings: El["settings"] = ROOM,
): El => ({
  id: id(),
  elType: "section",
  settings,
  elements: [
    {
      id: id(),
      elType: "column",
      settings: { _column_size: 100, _inline_size: 100 },
      elements,
    },
  ],
});
const ROOM = {
  gap: "no",
  padding: { top: "", right: 20, bottom: 32, left: 20, unit: "px", linked: false },
};

/** Out of a column or into one: only the mark that says which kind of section it is changes. */
const asTop = (el: El, id: () => string): El => {
  if (el.elType !== "section") return around([el], id);
  return { ...el, isInner: false };
};

const withColumn = (section: El, change: (inside: readonly El[]) => readonly El[]): El => {
  const [column] = kids(section);
  return column === undefined
    ? section
    : { ...section, elements: [{ ...column, elements: change(kids(column)) }] };
};

/** The page with that part one place up (-1) or down (1). */
export function movePart(
  elements: readonly El[],
  partId: string,
  by: 1 | -1,
  id: () => string,
): readonly El[] {
  const all = places(elements);
  const n = all.findIndex((p) => p.el.id === partId);
  const from = all[n];
  const to = all[n + by];
  if (from === undefined || to === undefined) return elements;
  if (from.at !== undefined && from.top === to.top) {
    const place = from.at;
    return elements.map((el, i) =>
      i !== from.top
        ? el
        : withColumn(el, (inside) => {
            const next = [...inside];
            next.splice(place + by, 0, ...next.splice(place, 1));
            return next;
          }),
    );
  }
  // Out of its section, or past a whole one: it is taken out and stands by itself after or before that part.
  const out =
    from.at === undefined
      ? elements.filter((_, i) => i !== from.top)
      : elements.map((el, i) =>
          i === from.top ? withColumn(el, (inside) => inside.filter((e) => e !== from.el)) : el,
        );
  const moved = from.at === undefined ? from.el : asTop(from.el, id);
  return placed(out, to.el.id, moved, by === 1 ? "after" : "before", id);
}

/** The page with an element beside that part: in the same column where it has one of several. */
function placed(
  elements: readonly El[],
  beside: string | undefined,
  one: El,
  where: "before" | "after",
  id: () => string,
): readonly El[] {
  const place = places(elements).find((p) => p.el.id === beside);
  if (place === undefined) return [...elements, one];
  const step = where === "after" ? 1 : 0;
  const top = elements[place.top];
  if (place.at === undefined || top === undefined)
    return elements.toSpliced(place.top + step, 0, one);
  const at = place.at + step;
  const inside = kids(kids(top)[0] ?? top);
  if (at === 0) return elements.toSpliced(place.top, 0, one);
  if (at === inside.length) return elements.toSpliced(place.top + 1, 0, one);
  // Between two of one section: it is parted there, each half as it looks now.
  const first = withColumn(top, (all) => all.slice(0, at));
  const second = withColumn(top, (all) => all.slice(at));
  const again: El = {
    ...second,
    id: id(),
    elements: kids(second).map((column) => ({ ...column, id: id() })),
  };
  return elements.toSpliced(place.top, 1, first, one, again);
}

/** The page with new pieces after that part, or at the end; and the ID of what to open for writing. */
export function addAfter(
  elements: readonly El[],
  after: string | undefined,
  piece: Piece,
  id: () => string,
): { readonly elements: readonly El[]; readonly open: string } {
  const named = ({ elements: inside, ...one }: Piece): El => ({
    ...one,
    id: id(),
    ...(inside === undefined ? {} : { elements: inside.map(named) }),
  });
  const made = named(piece);
  const top = made.elType === "section" || made.elType === "container" ? made : around([made], id);
  const first = (el: El): El | undefined =>
    el.elType === "widget"
      ? el
      : kids(el)
          .map(first)
          .find((e) => e !== undefined);
  return {
    elements: placed(elements, after, top, "after", id),
    open: (first(top) ?? top).id,
  };
}

/** The two columns of a part with a picture in one of them, and on which side the picture is. */
export function photoSide(part: El | undefined): "left" | "right" | undefined {
  if (part?.elType !== "section") return undefined;
  const [left, right, ...more] = kids(part);
  if (left === undefined || right === undefined || more.length > 0) return undefined;
  const has = (el: El): boolean => el.widgetType === "image" || kids(el).some(has);
  if (has(left) === has(right)) return undefined;
  return has(left) ? "left" : "right";
}

/** The part with its picture on the other side. */
export const turned = (part: El): El => ({ ...part, elements: [...kids(part)].reverse() });

/**
 * What choosing a photo changes on its element: the picture, and with one that
 * brings its caption, that under it (S-2750), as the full panel does.
 */
export function photoChosen(item: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const { caption, ...image } = item;
  if (caption === undefined) return { image };
  return { image, caption, caption_source: caption === "" ? "" : "custom" };
}

/** The first picture of a part. */
export function pictureOf(part: El | undefined): El | undefined {
  if (part === undefined || part.widgetType === "image") return part;
  for (const one of kids(part)) {
    const found = pictureOf(one);
    if (found !== undefined) return found;
  }
  return undefined;
}

/* ---------------- what "Add something here" offers ---------------- */

export const ADDS = [
  "words",
  "photo",
  "photo_words",
  "photos",
  "timeline",
  "map",
  "record",
  "video",
  "sources",
] as const;
export type Add = (typeof ADDS)[number];

const widget = (widgetType: string, settings: Record<string, unknown> = {}): Piece => ({
  elType: "widget",
  widgetType,
  settings,
});
const escaped = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const words = (text: string): Piece => widget("text-editor", { editor: `<p>${escaped(text)}</p>` });
const columns = (...each: readonly (readonly Piece[])[]): Piece => ({
  elType: "section",
  settings: { ...ROOM, gap: each.length === 1 ? "no" : "wide" },
  elements: each.map((elements) => ({
    elType: "column",
    settings: { _column_size: 100 / each.length, _inline_size: 100 / each.length },
    elements,
  })),
});

/** The elements of each, with places to fill in marked by [square brackets]. */
export function pieceOf(add: Add): Piece {
  switch (add) {
    case "words":
      return words(t("builder.plain.start.words"));
    case "photo":
      return widget("image");
    case "photo_words":
      return columns([widget("image")], [words(t("builder.plain.start.photo"))]);
    case "photos":
      return widget("gallery");
    case "timeline":
      return widget("timeline", {
        items: [1, 2, 3].map((n) => ({
          _id: `event${String(n)}`,
          date: t("builder.plain.start.year"),
          title: t("builder.plain.start.event"),
          content: `<p>${escaped(t("builder.plain.start.event_text"))}</p>`,
        })),
        title_tag: "h2",
        aria_label: t("builder.plain.add.timeline"),
      });
    case "map":
      return widget("places-map", { heading: t("builder.plain.start.map") });
    case "record":
      return widget("featured-record");
    case "video":
      return widget("video");
    case "sources":
      return columns([
        widget("heading", { title: t("builder.plain.start.sources"), tag: "h2" }),
        widget("text-editor", {
          editor: `<ol><li>${escaped(t("builder.plain.start.source"))}</li><li>${escaped(t("builder.plain.start.source"))}</li></ol>`,
        }),
      ]);
  }
}

/** What a part is called where it is chosen; undefined: what its element is called. */
export function partName(part: El | undefined): string | undefined {
  if (part === undefined) return undefined;
  if (photoSide(part) !== undefined) return t("builder.plain.add.photo_words");
  switch (part.widgetType) {
    case "text-editor":
      return t("builder.plain.add.words");
    case "image":
      return t("builder.plain.add.photo");
    case "gallery":
      return t("builder.plain.add.photos");
    default:
      return undefined;
  }
}
