/**
 * What the wizard changes of a new exhibit (S-2950): its opening page's
 * introduction and picture, how its first story page starts, and its plain
 * header's color. Pure, so it is tested without a browser. What someone has
 * already written in the builder is never replaced: each change is made only
 * to what is still as Oculus started it.
 */
import {
  EXHIBIT_LAYOUTS,
  firstPageTitle,
  slugOf,
  startingFirstPage,
  type ExhibitLayout,
  type StartingWords,
} from "@oculus/core/blueprint";
import { without, type CardPhoto, type Exhibit } from "./exhibits";
import type { HeaderPicture, SitePage } from "./types";

/** The opening page's elements the wizard knows (core's starting-exhibit.ts). */
const INTRO = "exintro";
const PICTURE = "expicture";

interface Node {
  readonly id?: string;
  readonly widgetType?: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly elements?: readonly Node[];
}
const nodesOf = (page: SitePage): readonly Node[] =>
  (page.blueprint as { readonly elements?: readonly Node[] } | undefined)?.elements ?? [];

function found(nodes: readonly Node[], id: string): Node | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const inside = found(node.elements ?? [], id);
    if (inside !== undefined) return inside;
  }
  return undefined;
}

/** The page with each element that `change` answers for in its place: none, one or more. */
function changed(page: SitePage, change: (node: Node) => readonly Node[] | undefined): SitePage {
  const walk = (nodes: readonly Node[]): readonly Node[] =>
    nodes.flatMap(
      (node) =>
        change(node) ?? [
          node.elements === undefined ? node : { ...node, elements: walk(node.elements) },
        ],
    );
  return { ...page, blueprint: { v: 1, elements: walk(nodesOf(page)) } } as unknown as SitePage;
}

interface Paragraph {
  readonly type?: string;
  readonly runs?: readonly { readonly text?: string }[];
}

/**
 * The introduction as plain words, "" while it is only the place for one;
 * undefined when it isn't plain words any more, or was taken off.
 */
export function introductionOf(page: SitePage, said: StartingWords): string | undefined {
  const editor = found(nodesOf(page), INTRO)?.settings?.editor;
  if (!Array.isArray(editor)) return undefined;
  const paragraphs = editor as readonly Paragraph[];
  const plain = paragraphs.every(
    (p) =>
      p.type === "paragraph" &&
      p.runs?.length === 1 &&
      Object.keys(p.runs[0] ?? {}).join() === "text",
  );
  if (!plain) return undefined;
  const text = paragraphs.map((p) => p.runs?.[0]?.text ?? "").join("\n\n");
  return text === said.introduction ? "" : text;
}

/** The opening page with this introduction; emptied, the place for one is back. */
export function withIntroduction(page: SitePage, text: string, said: StartingWords): SitePage {
  if ((introductionOf(page, said) ?? text) === text) return page;
  const paragraphs = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const editor = (paragraphs.length === 0 ? [said.introduction] : paragraphs).map((line) => ({
    type: "paragraph",
    runs: [{ text: line }],
  }));
  return changed(page, (node) =>
    node.id === INTRO ? [{ ...node, settings: { ...node.settings, editor } }] : undefined,
  );
}

/** The opening page with the card's picture large above its introduction, or without one. */
export function withOpeningPicture(page: SitePage, photo: CardPhoto | undefined): SitePage {
  const here = found(nodesOf(page), PICTURE);
  if (photo === undefined && here === undefined) return page;
  const { recordId, mediaId, description = "" } = photo ?? {};
  const alt = description === "" ? {} : { alt: description };
  const picture: Node = {
    id: PICTURE,
    ...{ elType: "widget" },
    widgetType: "image",
    settings: { image: { ...(recordId === undefined ? { mediaId } : { recordId }), ...alt } },
  };
  if (here !== undefined)
    return changed(page, (node) =>
      node.id === PICTURE ? (photo === undefined ? [] : [picture]) : undefined,
    );
  return changed(page, (node) => (node.id === INTRO ? [picture, node] : undefined));
}

/** How the first story page starts, while it is still as Oculus made it; undefined once it was changed. */
export function layoutOf(page: SitePage, said: StartingWords): ExhibitLayout | undefined {
  const place = { id: page.id, address: page.address };
  const as = (value: unknown) => JSON.stringify(sorted(value));
  const now = as({ title: page.title, blueprint: page.blueprint });
  return EXHIBIT_LAYOUTS.find((layout) => {
    const { title, blueprint } = startingFirstPage(place, said, layout);
    return as({ title, blueprint }) === now;
  });
}

/** With its keys in order: the database keeps them in its own. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, one]) => [key, sorted(one)]),
  );
}

/** The exhibit and its first story page with another way to start; undefined when the page was changed since. */
export function withLayout(
  exhibit: Exhibit,
  main: SitePage,
  first: SitePage,
  layout: ExhibitLayout,
  said: StartingWords,
): { readonly exhibit: Exhibit; readonly first: SitePage } | undefined {
  const was = layoutOf(first, said);
  if (was === undefined) return undefined;
  if (was === layout) return { exhibit, first };
  const title = firstPageTitle(said, layout);
  const next = startingFirstPage(
    { id: first.id, address: `${main.address}/${slugOf(title)}` },
    said,
    layout,
  ) as SitePage;
  return {
    first: next,
    exhibit: {
      ...exhibit,
      ...(exhibit.menu === undefined
        ? {}
        : {
            menu: exhibit.menu.map((item) =>
              item.link?.type === "page" &&
              item.link.pageId === first.id &&
              item.label === first.title
                ? { ...item, label: title }
                : item,
            ),
          }),
    },
  };
}

const channel = (hex: string, at: number): number => {
  const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);

/** The words' color on a ground: white or near black, whichever is easier to read. */
export function inkOn(ground: string): string {
  const l = luminance(ground);
  const [white, black] = [1.05 / (l + 0.05), (l + 0.05) / 0.05];
  return white >= black ? "#ffffff" : black * 0.86 >= 4.5 ? "#1a1a1a" : "#000000";
}

/** The header the wizard makes: a color, or the site's (undefined), and a picture if one was chosen. */
export interface HeaderChoice {
  readonly color: string | undefined;
  readonly photo: CardPhoto | undefined;
}

/** A band of the header's color for a theme whose headers have no ground of their own. */
const BAND: HeaderPicture = {
  kind: "color",
  color: "headerBackground",
  height: 40,
  phoneHeight: 40,
};

export function headerChoiceOf(exhibit: Exhibit): HeaderChoice {
  const picture = exhibit.header?.picture;
  const { recordId, mediaId, description } = picture ?? {};
  return {
    color: exhibit.look?.colors?.headerBackground,
    photo:
      picture?.kind !== "image"
        ? undefined
        : {
            ...(recordId === undefined ? {} : { recordId }),
            ...(mediaId === undefined ? {} : { mediaId }),
            ...(description === undefined ? {} : { description }),
          },
  };
}

/** The exhibit with that header. `plain`: its theme draws headers on the page's own color. */
export function withHeader(exhibit: Exhibit, choice: HeaderChoice, plain: boolean): Exhibit {
  const { color, photo } = choice;
  const colors = Object.fromEntries(
    Object.entries(exhibit.look?.colors ?? {}).filter(
      ([role]) => !["headerBackground", "headerText", "headerTitle"].includes(role),
    ),
  );
  const own =
    color === undefined
      ? {}
      : {
          headerBackground: color,
          ...(plain ? {} : { headerText: inkOn(color), headerTitle: inkOn(color) }),
        };
  const look = { ...exhibit.look, colors: { ...colors, ...own } };
  const picture: HeaderPicture =
    photo !== undefined
      ? {
          kind: "image",
          ...(photo.recordId === undefined
            ? { mediaId: photo.mediaId ?? "" }
            : { recordId: photo.recordId }),
          ...((photo.description ?? "") === ""
            ? { decorative: true as const }
            : { description: photo.description ?? "" }),
        }
      : plain
        ? BAND
        : { kind: "none" };
  const rest = without(exhibit, "look");
  return {
    ...rest,
    header: { blocks: [], ...exhibit.header, picture },
    ...(Object.keys(look.colors).length === 0 && look.fonts === undefined
      ? {}
      : { look: Object.keys(look.colors).length === 0 ? { fonts: look.fonts ?? {} } : look }),
  };
}
