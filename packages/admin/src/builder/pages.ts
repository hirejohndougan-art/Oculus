/**
 * Pages, headers and footers as the page builder holds them, made from what
 * came before it (T-199g, D-634): the simple editor's blocks, T-131's
 * layouts, and the starter wording of new pages. The whole-site move
 * (`…/design/to-blueprint`) does the same on the server, by the theme's own
 * spacing; here a page is turned as it is opened, and kept only when saved.
 */
import {
  convertLayout,
  isSiteLink,
  withMainMenu,
  withSiteLink,
  type BlueprintPage,
  type ConvertTheme,
  type PageElement,
} from "@oculus/core/blueprint";
import { layoutFromBlocks, newNodeId, type PageLayout } from "@oculus/core/builder";

const PLAIN_LOOK: ConvertTheme = { spacing: 1, corner: 4, borderWidth: 1 };

const newId = (taken: ReadonlySet<string>): string => newNodeId(Math.random, taken);

type Blocks = readonly unknown[];
const layoutOf = (blocks: Blocks): PageLayout =>
  layoutFromBlocks(blocks as Parameters<typeof layoutFromBlocks>[0], newId);

export const EMPTY_BUILT: BlueprintPage = { v: 1, elements: [] };

/** A page from the simple editor's blocks, or a new page from the starter wording. */
export function builtFromBlocks(blocks: Blocks): BlueprintPage {
  return blocks.length === 0 ? EMPTY_BUILT : convertLayout(layoutOf(blocks), PLAIN_LOOK);
}

export interface StoredPart {
  readonly blueprint?: BlueprintPage;
  readonly layout?: PageLayout;
  readonly blocks: Blocks;
}

/**
 * A header or footer that was never built shows the site's logo and menu by
 * itself: they start as widgets in the same places, with its blocks.
 */
function partFromBlocks(part: "header" | "footer", blocks: Blocks): BlueprintPage {
  const own = blocks.length === 0 ? [] : layoutOf(blocks).sections;
  const taken = new Set(JSON.stringify(own).match(/[a-z0-9]{6,8}/g) ?? []);
  const id = () => {
    const next = newId(taken);
    taken.add(next);
    return next;
  };
  const column = (span: number, widget: "logo" | "menu", settings: object) =>
    ({
      id: id(),
      kind: "column",
      span: { desktop: span },
      children: [{ id: id(), kind: "widget", widget, settings }],
    }) as unknown as PageLayout["sections"][number]["children"][number];
  const bar: PageLayout["sections"][number] = {
    id: id(),
    kind: "section",
    children:
      part === "header"
        ? [column(4, "logo", {}), column(8, "menu", { menu: "main" })]
        : [column(12, "menu", { menu: "footer" })],
  };
  const sections = part === "header" ? [bar, ...own] : [...own, bar];
  return convertLayout({ sections }, PLAIN_LOOK, part);
}

/** What the builder opens: the page as saved in it, or as it was before, turned. */
export function asBuilt(stored: StoredPart, part?: "header" | "footer"): BlueprintPage {
  const page = builtOf(stored, part);
  // The main menu is always in the header (T-206a): one from before that opens with it back.
  return part === "header" ? withMainMenu(page) : page;
}

/** The same of an exhibit's own header (T-207d): with its link back to the main site, saying what it said. */
export function asBuiltExhibit(stored: StoredPart & { readonly back?: string }): BlueprintPage {
  const page = withSiteLink(asBuilt(stored, "header"));
  const { back } = stored;
  if (stored.blueprint !== undefined || back === undefined) return page;
  const said = (element: PageElement): PageElement =>
    element.elType !== "widget"
      ? ({ ...element, elements: element.elements.map(said) } as PageElement)
      : isSiteLink(element)
        ? { ...element, settings: { ...element.settings, label: back } }
        : element;
  return { ...page, elements: page.elements.map(said) as unknown as BlueprintPage["elements"] };
}

function builtOf(stored: StoredPart, part?: "header" | "footer"): BlueprintPage {
  if (stored.blueprint !== undefined) return stored.blueprint;
  if (stored.layout !== undefined) return convertLayout(stored.layout, PLAIN_LOOK, part);
  return part === undefined ? builtFromBlocks(stored.blocks) : partFromBlocks(part, stored.blocks);
}
