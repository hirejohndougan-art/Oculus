/**
 * A pack's preset as the builder inserts it (S-520, D-283, D-518, D-731):
 * the preset's section or widget moved into Blueprint's format, with every
 * empty address slot left out, so the editor shows an empty picture to
 * choose rather than a broken one.
 *
 * A pack is written in T-131's widgets. One the editor has no panel for
 * would come in as an `oculus-block` nobody can change, so it is taken apart
 * into widgets that do have one: questions and answers as headings and text,
 * a gallery as pictures, a banner as a picture, a heading and a button. A
 * widget that can't be, because its record or video could never be chosen
 * here, leaves the whole preset out (`undefined`), never half of it.
 *
 * Pure. IDs are made new here, and again by the editor for each copy.
 */
import type { BoxNode, PageLayout, SectionNode, WidgetNode } from "../builder-layout.js";
import type { Picture } from "../builder-blocks.js";
import { convertLayout, type ConvertTheme } from "./convert.js";
import type { PageElement } from "./types.js";

/** What is left for the person to choose after inserting it. */
export interface PresetElements {
  readonly elements: readonly PageElement[];
  /** Pictures to choose. */
  readonly pictures: number;
  /** Records to choose (a collection's items, a map's places). */
  readonly records: number;
  /** Videos to choose. */
  readonly videos: number;
  /** Links that go to the home page until someone says where. */
  readonly links: number;
}

export interface PresetNode {
  readonly kind: "section" | "widget";
  readonly node: SectionNode | WidgetNode;
}

type Child = BoxNode | WidgetNode;
interface Panel {
  readonly title: string;
  readonly paragraphs: readonly string[];
}

/** A widget as the pieces the editor can change; undefined when it has none. */
function pieces(widget: WidgetNode, id: () => string): readonly WidgetNode[] | undefined {
  const s = widget.settings;
  const piece = (name: WidgetNode["widget"], settings: WidgetNode["settings"]): WidgetNode => ({
    id: id(),
    kind: "widget",
    widget: name,
    settings,
  });
  const heading = (text: unknown, level: 2 | 3 = 2) =>
    typeof text === "string" && text !== "" ? [piece("heading", { level, text })] : [];
  const picture = (p: Picture & { readonly caption?: string }) => {
    const { caption } = p;
    const description = {
      description: p.description,
      ...(caption === undefined ? {} : { caption }),
    };
    return "recordId" in p
      ? piece("image", { recordId: p.recordId, ...description })
      : piece("media", { mediaId: p.mediaId, ...description });
  };
  const words = (paragraphs: unknown) =>
    Array.isArray(paragraphs) && paragraphs.length > 0 ? [piece("text", { paragraphs })] : [];
  switch (widget.widget) {
    case "accordion":
    case "tabs":
      return (s.items as readonly Panel[]).flatMap((item) => [
        ...heading(item.title, 3),
        ...words(item.paragraphs),
      ]);
    case "gallery":
      return [...heading(s.heading), ...(s.items as readonly Picture[]).map(picture)];
    case "icons":
      return [
        piece("richtext", {
          content: [
            {
              type: "list",
              ordered: false,
              items: (s.items as readonly { readonly text: string }[]).map((i) => [
                { text: i.text },
              ]),
            },
          ],
        }),
      ];
    case "hero": {
      const button = s.button as { readonly label: string; readonly link: unknown } | undefined;
      return [
        picture(s.picture as Picture),
        ...heading(s.heading),
        ...words(typeof s.text === "string" && s.text !== "" ? [s.text] : []),
        ...(button === undefined ? [] : [piece("button", { ...button, look: "primary" })]),
      ];
    }
    case "featured":
    case "postcard":
      return [
        picture({ recordId: s.recordId as string, description: s.description as string }),
        ...words(
          [s.caption, s.message].filter((w): w is string => typeof w === "string" && w !== ""),
        ),
      ];
    default:
      return undefined;
  }
}

/** Whether something in a setting still waits for a record, picture or video. */
function waits(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(waits);
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(
    ([key, v]) => (["recordId", "mediaId", "videoId"].includes(key) && v === "") || waits(v),
  );
}

/** What `convertLayout` writes for a video still to choose. */
const NO_VIDEO: ReadonlySet<string> = new Set([
  "https://www.youtube.com/watch?v=",
  "https://vimeo.com/",
]);

const PLAIN: ConvertTheme = { spacing: 1, corner: 4, borderWidth: 1 };

export function presetElements(
  preset: PresetNode,
  theme: ConvertTheme = PLAIN,
): PresetElements | undefined {
  let made = 0;
  const id = () => `preset${String((made += 1))}`;
  const alone = (children: readonly Child[]): PageLayout => ({
    sections: [
      {
        id: id(),
        kind: "section",
        children: [{ id: id(), kind: "column", span: { desktop: 12 }, children }],
      },
    ],
  });
  /** Whether the editor has this widget itself. */
  const native = (widget: WidgetNode): boolean => {
    const [section] = convertLayout(alone([widget]), theme).elements;
    const column = section?.elType === "section" ? section.elements[0] : undefined;
    const [element] = column?.elements ?? [];
    return element?.elType === "widget" && element.widgetType !== "oculus-block";
  };
  const missing: WidgetNode[] = [];
  const taken = (child: Child, stacked: boolean): readonly Child[] => {
    if (child.kind === "box") {
      const column = child.flow.desktop === "column";
      return [{ ...child, id: id(), children: child.children.flatMap((c) => taken(c, column)) }];
    }
    const own = { ...child, id: id() };
    if (native(own)) return [own];
    const parts = pieces(own, id);
    if (parts === undefined) {
      // One with nothing to choose works as it is; one that waits for an address never would.
      if (waits(own.settings)) missing.push(own);
      return [own];
    }
    // Side by side with others, or with a style of its own: kept together.
    if (parts.length <= 1 || (stacked && own.style === undefined)) return parts;
    return [
      {
        id: id(),
        kind: "box",
        flow: { desktop: "column" },
        children: parts,
        ...(own.style === undefined ? {} : { style: own.style }),
      },
    ];
  };
  const layout: PageLayout =
    preset.kind === "widget"
      ? alone(taken(preset.node as WidgetNode, true))
      : {
          sections: [
            {
              ...(preset.node as SectionNode),
              id: id(),
              children: (preset.node as SectionNode).children.map((column) => ({
                ...column,
                id: id(),
                children: column.children.flatMap((c) => taken(c, true)),
              })),
            },
          ],
        };
  if (missing.length > 0) return undefined;

  let pictures = 0;
  let records = 0;
  let videos = 0;
  let links = 0;
  /** A setting without its empty addresses: a picture or link to choose is left out whole. */
  const filled = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(filled).filter((v) => v !== undefined);
    if (typeof value !== "object" || value === null) return value;
    const { type, link } = value as { readonly type?: unknown; readonly link?: unknown };
    if (type === "home") links += 1;
    if (typeof link === "object" && link !== null && waits(link)) {
      records += 1;
      return undefined;
    }
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      if ((key === "recordId" || key === "mediaId") && v === "") {
        pictures += 1;
        return undefined;
      }
      // A video's address with no video in it (convert.ts writes the two players' own).
      if (key === "address" && typeof v === "string" && NO_VIDEO.has(v)) {
        videos += 1;
        continue;
      }
      const next = filled(v);
      if (next !== undefined) out[key] = next;
    }
    return out;
  };
  const clean = (element: PageElement): PageElement =>
    ({
      ...element,
      settings: filled(element.settings),
      ...(element.elType === "widget" ? {} : { elements: element.elements.map(clean) }),
    }) as PageElement;
  const elements = convertLayout(layout, theme).elements.map(clean);
  return { elements, pictures, records, videos, links };
}
