// @vitest-environment jsdom
// The page builder screen (T-131g, D-510): opening a page, switching a
// simple page, adding and changing elements, saving to the design draft
// and publishing through it.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const COLORS = { page: "#fbfaf7", text: "#222222", surface: "#ffffff", border: "#cccccc" };
const VIEW = {
  themeKey: "reading-room",
  adjustments: {},
  version: 1,
  effective: { colors: COLORS, fonts: { heading: "roboto", body: "open-sans", mono: "x" } },
  warnings: [],
};
const SIMPLE = {
  id: "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b",
  title: "About <i>us</i>",
  address: "/about",
  blocks: [{ type: "heading", level: 2, text: "Who we are" }],
};
const LAYOUT = {
  sections: [
    {
      id: "sectiona01",
      kind: "section",
      children: [
        {
          id: "columna001",
          kind: "column",
          span: { desktop: 12 },
          children: [
            {
              id: "widgeta001",
              kind: "widget",
              widget: "text",
              settings: { paragraphs: ["Open <b>daily</b>."] },
            },
          ],
        },
      ],
    },
  ],
};
const BUILT = {
  id: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  title: "Visit",
  address: "/visit",
  blocks: [],
  layout: LAYOUT,
};
const OTHER = {
  id: "2d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  title: "Hours",
  address: "/hours",
  blocks: [],
};
const at = (id: string) => `/sites/${SITE_1}/design/pages/${id}/builder`;

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: VIEW }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null } }],
    [`GET /api/sites/${SITE_1}/pages`]: [
      200,
      { pages: { pages: [SIMPLE, BUILT, OTHER] }, version: 2 },
    ],
    ...routes,
  });
}

const savedDraft = (sent: Sent): Reply => [
  200,
  { pages: { pages: sent.body, version: 5, basedOn: 2, changedAt: "2026-12-14T10:00:00Z" } },
];

describe("the page builder (T-131g)", () => {
  it("tells someone who can't change the site's design", async () => {
    server({ [`GET /api/sites/${SITE_1}/theme`]: [404, { error: "not_found" }] });
    renderAt(at(BUILT.id));
    expect(
      await screen.findByText("Only this site's managers and system managers can build its pages."),
    ).toBeTruthy();
  });

  it("says when the page isn't there", async () => {
    server();
    renderAt(at("9d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d"));
    expect(
      await screen.findByText("This page isn't there any more: it may have been removed."),
    ).toBeTruthy();
  });

  it("switches a simple page to the builder, adds a widget and saves the layout in the draft", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(SIMPLE.id));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Page builder: About <i>us</i>" }),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Switch this page to the builder" }));
    const canvas = screen.getByRole("region", { name: /^The page/ });
    expect(within(canvas).getByText("Who we are")).toBeTruthy();
    // The heading is chosen in the structure; a text widget goes after it.
    const structure = screen.getByRole("treegrid", { name: "Structure" });
    await userEvent.click(within(structure).getByRole("row", { name: "Heading: Who we are" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Text" }));
    const area = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /Text/ });
    await userEvent.type(area, "An invented <archive>.");
    expect(within(canvas).getByText("An invented <archive>.")).toBeTruthy();
    expect(document.querySelector("section archive, section i")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(
      await screen.findByText("Saved in the draft. Publish to show it on the site."),
    ).toBeTruthy();
    expect(put?.headers["if-none-match"]).toBe("*");
    const body = put?.body as { pages: Record<string, unknown>[] };
    const page = body.pages[0] as { blocks: unknown[]; layout: typeof LAYOUT };
    expect(page.blocks).toEqual([]);
    const column = page.layout.sections[0]?.children[0];
    expect(column?.span).toEqual({ desktop: 12 });
    expect(column?.children.map((w) => [w.widget, w.settings] as const)).toEqual([
      ["heading", { level: 2, text: "Who we are" }],
      ["text", { paragraphs: ["An invented <archive>."] }],
    ]);
    // The other pages go back as they were read.
    expect(body.pages[1]).toEqual(BUILT);
    expect(body.pages[2]).toEqual(OTHER);
  });

  it("changes a builder page's sections and styles from the theme's values only", async () => {
    let put: Sent | undefined;
    server({
      [`GET /api/sites/${SITE_1}/design`]: [
        200,
        {
          draft: {
            theme: null,
            pages: {
              pages: { pages: [SIMPLE, BUILT, OTHER] },
              version: 7,
              basedOn: 2,
              changedAt: "2026-12-14T09:00:00Z",
            },
          },
        },
      ],
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const canvas = await screen.findByRole("region", { name: /^The page/ });
    expect(within(canvas).getByText("Open <b>daily</b>.")).toBeTruthy();
    expect(canvas.querySelector("b")).toBeNull();
    const structure = screen.getByRole("treegrid", { name: "Structure" });
    await userEvent.click(within(structure).getByRole("row", { name: "Section (1 column)" }));
    // Two columns: the text stays in the first.
    await userEvent.click(screen.getByRole("button", { name: /Columns/ }));
    await userEvent.click(await screen.findByRole("option", { name: "2 columns" }));
    expect(within(structure).getByRole("row", { name: "Section (2 columns)" })).toBeTruthy();
    // The section's background, from the theme's colours.
    await userEvent.click(screen.getByRole("tab", { name: "Style" }));
    await userEvent.click(screen.getByRole("button", { name: /Background/ }));
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).not.toContain("Custom…");
    await userEvent.click(screen.getByRole("option", { name: "Card and panel background" }));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    expect(put?.headers["if-match"]).toBe('"v7"');
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    const section = page?.layout.sections[0] as unknown as {
      style: unknown;
      children: { span: unknown; children: unknown[] }[];
    };
    expect(section.style).toEqual({ desktop: { background: "surface" } });
    expect(section.children.map((c) => [c.span, c.children.length])).toEqual([
      [{ desktop: 6 }, 1],
      [{ desktop: 6 }, 0],
    ]);
  });

  it("moves and removes elements, and shows the server's problems on the element", async () => {
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: [
        400,
        {
          error: "invalid",
          issues: [
            {
              path: ["pages", "pages", 1, "layout", "sections", 0, "children", 0, "children", 1],
              code: "invalid_value",
              message: "A heading needs words.",
            },
          ],
        },
      ],
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    await userEvent.click(within(structure).getByRole("row", { name: /^Text:/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add Heading" }));
    // The new heading is chosen; up it goes, then back down.
    await userEvent.click(screen.getByRole("button", { name: "Move up" }));
    const rows = () =>
      within(structure)
        .getAllByRole("row")
        .map((r) => r.getAttribute("aria-label") ?? r.textContent);
    let names = rows();
    expect(names.slice(2)).toEqual(["Heading", "Text: Open <b>daily</b>."]);
    await userEvent.click(screen.getByRole("button", { name: "Move down" }));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText("A heading needs words.", { selector: "li" })).toBeTruthy();
    // The heading is marked, and the column and section it is in.
    expect(within(structure).getAllByText("(needs fixing)")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    names = rows();
    expect(names).toEqual(["Section (1 column)", "Column (12 of 12)", "Text: Open <b>daily</b>."]);
  });

  it("resizes columns by keyboard, and every element in the structure has a handle to move it (T-131h)", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    for (const name of ["Section (1 column)", "Column (12 of 12)", "Text: Open <b>daily</b>."]) {
      expect(within(structure).getByRole("button", { name: `Move ${name}` })).toBeTruthy();
    }
    await userEvent.click(within(structure).getByRole("row", { name: "Section (1 column)" }));
    await userEvent.click(screen.getByRole("button", { name: /Columns/ }));
    await userEvent.click(await screen.findByRole("option", { name: "3 columns" }));
    const [first] = within(structure).getAllByRole("row", { name: "Column (4 of 12)" });
    if (first === undefined) throw new Error("No column.");
    await userEvent.click(first);
    await userEvent.click(screen.getByRole("button", { name: "Wider" }));
    await userEvent.click(screen.getByRole("button", { name: "Wider" }));
    expect(screen.getByText("This column is 6 twelfths of the row wide.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    expect(page?.layout.sections[0]?.children.map((c) => c.span.desktop)).toEqual([6, 2, 4]);
  });

  it("undoes typing as one step, redoes it, and copies, pastes and duplicates by shortcut and menu (T-131i)", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    const canvas = screen.getByRole("region", { name: /^The page/ });
    await userEvent.click(within(structure).getByRole("row", { name: /^Text:/ }));
    const area = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /Text/ });
    await userEvent.type(area, " Closed Mondays.");
    expect(within(canvas).getByText("Open <b>daily</b>. Closed Mondays.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(canvas).getByText("Open <b>daily</b>.")).toBeTruthy();
    // The panel's field reads the layout again.
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ }).value).toBe(
      "Open <b>daily</b>.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(within(canvas).getByText("Open <b>daily</b>. Closed Mondays.")).toBeTruthy();
    // Copy and paste by keyboard, with the row focused: a second text after the first.
    within(structure)
      .getByRole("row", { name: /^Text:/ })
      .focus();
    await userEvent.keyboard("{Control>}c{/Control}");
    expect(await screen.findByText(/^Copied Text: Open/)).toBeTruthy();
    await userEvent.keyboard("{Control>}v{/Control}");
    expect(within(canvas).getAllByText("Open <b>daily</b>. Closed Mondays.")).toHaveLength(2);
    // Typing in a field leaves the browser's own shortcuts alone.
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ });
    field.focus();
    await userEvent.keyboard("{Control>}d{/Control}");
    expect(within(canvas).getAllByText("Open <b>daily</b>. Closed Mondays.")).toHaveLength(2);
    // The element's menu: Duplicate.
    await userEvent.click(screen.getByRole("button", { name: "More…" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Duplicate/ }));
    expect(within(canvas).getAllByText("Open <b>daily</b>. Closed Mondays.")).toHaveLength(3);
    // Undo three times: the duplicate, the paste, the typing.
    for (let i = 0; i < 3; i += 1) {
      await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    }
    expect(within(canvas).getAllByText("Open <b>daily</b>.")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    expect((put?.body as { pages: unknown[] }).pages[1]).toEqual(BUILT);
  });

  it("opens the element's menu by right-click and lists the shortcuts (T-131i)", async () => {
    server();
    renderAt(at(BUILT.id));
    const canvas = await screen.findByRole("region", { name: /^The page/ });
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: within(canvas).getByText("Open <b>daily</b>."),
    });
    const menu = await screen.findByRole("menu", { name: "What to do with this element" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: /^Copy style/ }));
    expect(await screen.findByText(/^Copied the style of Text/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    const help = screen.getByRole("region", { name: "Keyboard shortcuts" });
    expect(within(help).getByText("Ctrl+Shift+Z")).toBeTruthy();
    expect(within(help).getByText("Paste style")).toBeTruthy();
  });

  it("previews tablet and phone, with values of their own and hiding per device (T-131j)", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    await userEvent.click(screen.getByRole("radio", { name: "Phone" }));
    expect(screen.getByRole("region", { name: "The page, as a Phone shows it" })).toBeTruthy();
    // The text's own size on a phone, and hidden on tablets.
    await userEvent.click(within(structure).getByRole("row", { name: /^Text:/ }));
    await userEvent.click(screen.getByRole("tab", { name: "Style" }));
    expect(screen.getByText(/Changes here are for the Phone only/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Text size/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Small" }));
    expect(screen.getByText("Different on the Phone.")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Advanced" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Hide on the Tablet" }));
    // The column is half the row on a phone.
    await userEvent.click(within(structure).getByRole("row", { name: "Column (12 of 12)" }));
    await userEvent.click(screen.getByRole("tab", { name: "Content" }));
    for (let i = 0; i < 6; i += 1) {
      await userEvent.click(screen.getByRole("button", { name: "Narrower" }));
    }
    expect(
      screen.getByText("On the Phone, this column is 6 twelfths of the row wide."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    const column = page?.layout.sections[0]?.children[0] as unknown as {
      span: unknown;
      children: { style: unknown }[];
    };
    expect(column.span).toEqual({ desktop: 12, phone: 6 });
    expect(column.children[0]?.style).toEqual({ phone: { size: "sm" }, hide: ["tablet"] });
  });

  it("finds commands, widgets, elements and pages with Ctrl+K, and builds a shorthand (T-131k)", async () => {
    server();
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    await userEvent.click(within(structure).getByRole("row", { name: /^Text:/ }));
    await userEvent.keyboard("{Control>}k{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Find a command" });
    const search = within(dialog).getByRole("searchbox", {
      name: "Command, widget, element or page",
    });
    await userEvent.type(search, "add map");
    expect(
      within(dialog)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Add MapWidget"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(within(structure).getByRole("row", { name: "Map" })).toBeTruthy();
    // Other pages are offered, and a shorthand builds at once.
    await userEvent.click(screen.getByRole("button", { name: "Find a command" }));
    const again = await screen.findByRole("dialog", { name: "Find a command" });
    const box = within(again).getByRole("searchbox");
    await userEvent.type(box, "hours");
    expect(within(again).getByRole("menuitem", { name: /Open Hours \(\/hours\)/ })).toBeTruthy();
    await userEvent.clear(box);
    await userEvent.type(box, "section > heading + text*2");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(within(structure).getAllByRole("row", { name: /^Section/ })).toHaveLength(2);
    // A shorthand that can't be built says why.
    await userEvent.keyboard("{Control>}k{/Control}");
    const third = await screen.findByRole("dialog", { name: "Find a command" });
    await userEvent.type(within(third).getByRole("searchbox"), "section > carousel*2");
    expect(within(third).getByText("“carousel” isn't something the builder has.")).toBeTruthy();
  });

  it("inserts starter sections, saves to and inserts from the site's library, and imports a file (T-131l)", async () => {
    const posts: Sent[] = [];
    const saved = {
      id: "5d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      name: "Hours <b>block</b>",
      kind: "section",
      layout: { sections: [LAYOUT.sections[0]] },
      savedAt: "2026-12-14T09:00:00.000Z",
    };
    let deleted = false;
    server({
      [`GET /api/sites/${SITE_1}/builder-templates`]: () => [
        200,
        { templates: deleted ? [] : [saved] },
      ],
      [`POST /api/sites/${SITE_1}/builder-templates`]: (sent) => {
        posts.push(sent);
        return [201, { id: "6d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }];
      },
      [`DELETE /api/sites/${SITE_1}/builder-templates/${saved.id}`]: () => {
        deleted = true;
        return [200, { deleted: true }];
      },
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    let dialog = await screen.findByRole("dialog", { name: "Library" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Insert Contact" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(structure).getByRole("row", { name: "Heading: Contact us" })).toBeTruthy();
    // Save the chosen section under a name.
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    dialog = await screen.findByRole("dialog", { name: "Library" });
    await userEvent.type(
      within(dialog).getByRole("textbox", { name: "Name in the library" }),
      "Contact",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save the chosen section" }));
    expect(await within(dialog).findByText(/^Saved in the library/)).toBeTruthy();
    const body = posts[0]?.body as { name: string; kind: string; layout: { sections: unknown[] } };
    expect([body.name, body.kind, body.layout.sections.length]).toEqual(["Contact", "section", 1]);
    // The saved one, its name as text, inserted with new IDs.
    expect(within(dialog).getByText("Hours <b>block</b>")).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Insert Hours <b>block</b>" }),
    );
    expect(
      within(structure).getAllByRole("row", { name: "Text: Open <b>daily</b>." }),
    ).toHaveLength(2);
    // Delete it, after asking.
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    dialog = await screen.findByRole("dialog", { name: "Library" });
    await userEvent.click(
      await within(dialog).findByRole("button", { name: "Delete Hours <b>block</b>" }),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete it" }));
    expect(await within(dialog).findByText("Nothing saved yet.")).toBeTruthy();
    // A file that isn't a layout is refused; an exported one is inserted.
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("No file input.");
    await userEvent.upload(input, new File(["<html>"], "x.json", { type: "application/json" }));
    expect(
      await within(dialog).findByText(
        "That file isn't a layout exported from the Oculus page builder.",
      ),
    ).toBeTruthy();
    const file = JSON.stringify({
      oculus: "builder-layout",
      version: 1,
      kind: "section",
      name: "Imported",
      layout: { sections: [LAYOUT.sections[0]] },
    });
    await userEvent.upload(input, new File([file], "y.json", { type: "application/json" }));
    await waitFor(() => {
      expect(
        within(structure).getAllByRole("row", { name: "Text: Open <b>daily</b>." }),
      ).toHaveLength(3);
    });
  });

  it("writes formatted text with marks, never markup, and draws every widget (T-131m)", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const canvas = await screen.findByRole("region", { name: /^The page/ });
    await userEvent.click(screen.getByRole("button", { name: "Add Formatted text" }));
    const words = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /^Words/ });
    await userEvent.clear(words);
    // Pasted: typing treats [ as a key name.
    await userEvent.paste("Open **daily** <b>[[see](/hours)");
    expect(screen.getByText("A link can't hold another link.")).toBeTruthy();
    await userEvent.clear(words);
    await userEvent.paste("Open **daily** <b> [hours](/hours)");
    expect(within(canvas).getByText("daily").tagName).toBe("STRONG");
    expect(within(canvas).getByText("hours").closest("span")?.className).toMatch(/fakeLink/);
    expect(canvas.querySelector("b")).toBeNull();
    for (const name of [
      "Add Item grid",
      "Add Map",
      "Add A record's image",
      "Add Form",
      "Add Search box",
    ]) {
      await userEvent.click(screen.getByRole("button", { name }));
    }
    expect(within(canvas).getByText("Contact form")).toBeTruthy();
    expect(within(canvas).getByText("A picture, once one is chosen")).toBeTruthy();
    expect(within(canvas).getByText("Search the collection")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    const widgets = page?.layout.sections[0]?.children[0]?.children ?? [];
    expect(widgets[1]).toMatchObject({
      widget: "richtext",
      settings: {
        content: [
          {
            type: "paragraph",
            runs: [
              { text: "Open " },
              { text: "daily", bold: true },
              { text: " <b> " },
              { text: "hours", link: { type: "page", pageId: OTHER.id } },
            ],
          },
        ],
      },
    });
  });

  it("adds the builder's own widgets and edits their content (T-131n)", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const canvas = await screen.findByRole("region", { name: /^The page/ });
    await userEvent.click(screen.getByRole("button", { name: "Add Video" }));
    await userEvent.click(screen.getByRole("textbox", { name: /The video's address/ }));
    await userEvent.paste("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await userEvent.type(screen.getByRole("textbox", { name: /Its title/ }), "A walk <round>");
    expect(within(canvas).getByText("Video: A walk <round>")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add Tabs" }));
    const second = screen.getByRole("group", { name: "Tab 2" });
    await userEvent.type(within(second).getByRole("textbox", { name: "Title" }), "Prices");
    await userEvent.click(screen.getByRole("button", { name: "Add Button" }));
    const label = screen.getByRole<HTMLInputElement>("textbox", { name: /The button's words/ });
    await userEvent.clear(label);
    await userEvent.type(label, "Plan a visit");
    expect(within(canvas).getByText("Plan a visit")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    const widgets = (page?.layout.sections[0]?.children[0]?.children ?? []) as unknown as {
      widget: string;
      settings: Record<string, unknown>;
    }[];
    expect(widgets.map((w) => w.widget)).toEqual(["text", "video", "tabs", "button"]);
    expect(widgets[1]?.settings).toEqual({
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
      title: "A walk <round>",
    });
    expect((widgets[2]?.settings.items as { title: string }[]).map((i) => i.title)).toEqual([
      "",
      "Prices",
    ]);
    expect(widgets[3]?.settings).toEqual({ label: "Plan a visit", link: { type: "home" } });
  });

  it("offers custom values with Advanced design on, each with its live warning (T-131r)", async () => {
    let put: Sent | undefined;
    server({
      [`GET /api/sites/${SITE_1}/advanced-design`]: [
        200,
        { enabled: true, version: 2, mayChange: false },
      ],
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(at(BUILT.id));
    const structure = await screen.findByRole("treegrid", { name: "Structure" });
    await userEvent.click(within(structure).getByRole("row", { name: /^Text:/ }));
    await userEvent.click(screen.getByRole("tab", { name: "Style" }));
    expect(await screen.findByText(/This site has Advanced design on/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Background/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Custom…" }));
    const colour = screen.getByRole("textbox", { name: /Background: your own colour/ });
    await userEvent.type(colour, "red");
    expect(screen.getByText(/A colour is # and six letters or digits/)).toBeTruthy();
    await userEvent.clear(colour);
    await userEvent.type(colour, "#2a2a2a");
    // Dark words on a dark background: the warning says so at once.
    expect(await screen.findByText("Accessibility warnings for this element here:")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    const page = (put?.body as { pages: { layout: typeof LAYOUT }[] }).pages[1];
    const widget = page?.layout.sections[0]?.children[0]?.children[0] as unknown as {
      style: unknown;
    };
    expect(widget.style).toEqual({ desktop: { background: "#2a2a2a" } });
  });

  it("publishes the design draft, asking about the accessibility check's warnings first", async () => {
    const posts: Sent[] = [];
    server({
      [`POST /api/sites/${SITE_1}/design/publish`]: (sent) => {
        posts.push(sent);
        if (posts.length === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "builder_small_text", "widgeta001"],
                  code: "needs_confirmation",
                  message: "Some text on Visit is smaller than 12 pixels.",
                },
              ],
            },
          ];
        }
        return [200, { published: ["pages"] }];
      },
    });
    renderAt(at(BUILT.id));
    await userEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Some text on Visit is smaller than 12 pixels.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Publish anyway" }));
    expect(
      await screen.findByText("Published. The public site shows your changes now."),
    ).toBeTruthy();
    expect(posts.map((p) => p.body)).toEqual([
      {},
      { confirm: [{ code: "builder_small_text", key: "widgeta001" }] },
    ]);
  });
});

describe("the Pages tab and edit mode with a builder page (T-131g)", () => {
  it("keeps a builder page's layout when the pages are saved, and links to the builder", async () => {
    let put: Sent | undefined;
    server({
      [`PUT /api/sites/${SITE_1}/design/pages`]: (sent) => {
        put = sent;
        return savedDraft(sent);
      },
    });
    renderAt(`/sites/${SITE_1}/design/pages`);
    const row = await screen.findByRole("group", { name: "Page: Visit" });
    await userEvent.click(within(row).getByRole("button", { name: "Edit" }));
    expect(await screen.findByText("This page is built in the page builder.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open it in the builder" }).getAttribute("href")).toBe(
      at(BUILT.id),
    );
    // Every saved page opens in the builder from its row (T-131q); a builder page only there.
    const about = screen.getByRole("group", { name: "Page: About <i>us</i>" });
    expect(
      within(about).getByRole("link", { name: "Open in the page builder" }).getAttribute("href"),
    ).toBe(at(SIMPLE.id));
    // The simple editor's edit mode is retired (T-131u2): no page links to it.
    expect(within(about).queryByRole("link", { name: "Edit as on the site" })).toBeNull();
    expect(within(row).queryByRole("link", { name: "Edit as on the site" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save pages" }));
    await waitFor(() => {
      expect(put).toBeDefined();
    });
    const pages = (put?.body as { pages: Record<string, unknown>[] }).pages;
    expect(pages[1]).toEqual(BUILT);
  });

  it("sends edit mode for a builder page to the builder", async () => {
    server();
    renderAt(`/sites/${SITE_1}/design/pages/${BUILT.id}`);
    // Edit mode is the page builder itself since T-131u2.
    expect(await screen.findByRole("heading", { level: 1, name: "Visit" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save the page" })).toBeNull();
  });
});

describe("the header and footer in the builder (T-131p)", () => {
  const HF = {
    header: { blocks: [{ type: "text", paragraphs: ["Open <daily>"] }] },
    footer: { blocks: [] },
    notice: {
      text: "Closed for a day",
      startsAt: "2026-12-24T00:00:00.000Z",
      endsAt: "2026-12-25T00:00:00.000Z",
    },
  };
  const hfServer = (extra: Record<string, Reply | ((s: Sent) => Reply)> = {}) =>
    server({
      [`GET /api/sites/${SITE_1}/header-footer`]: [200, { headerFooter: HF, version: 3 }],
      ...extra,
    });

  it("switches the header to the builder with the logo and menu first, and saves it in the draft", async () => {
    let put: Sent | undefined;
    hfServer({
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (sent) => {
        put = sent;
        return [
          200,
          {
            headerFooter: {
              headerFooter: sent.body,
              version: 4,
              basedOn: 3,
              changedAt: "2026-12-14T10:00:00Z",
            },
          },
        ];
      },
    });
    renderAt(`/sites/${SITE_1}/design/headers-footers/header/builder`);
    await userEvent.click(await screen.findByRole("button", { name: "Switch it to the builder" }));
    const structure = screen.getByRole("treegrid", { name: "Structure" });
    expect(
      within(structure)
        .getAllByRole("row")
        .map((r) => r.getAttribute("aria-label") ?? r.textContent)
        .slice(2),
    ).toEqual(["Logo and site name", "Menu", "Text: Open <daily>"]);
    // Only what a header may hold is offered: no forms, pictures or library.
    expect(screen.queryByRole("button", { name: "Add Form" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add Search the site" }));
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Saved in the draft. Publish to show it on the site.");
    expect(put?.headers["if-none-match"]).toBe("*");
    const body = put?.body as {
      header: { blocks: unknown[]; layout: typeof LAYOUT };
      footer: unknown;
      notice: unknown;
    };
    expect(body.header.blocks).toEqual([]);
    expect(body.header.layout.sections[0]?.children[0]?.children.map((w) => w.widget)).toEqual([
      "logo",
      "menu",
      "text",
      "sitesearch",
    ]);
    expect(body.footer).toEqual(HF.footer);
    expect(body.notice).toEqual(HF.notice);
  });

  it("keeps a built header when Headers and Footers saves, and links to the builder", async () => {
    let put: Sent | undefined;
    const built = { ...HF, header: { blocks: [], layout: LAYOUT } };
    server({
      [`GET /api/sites/${SITE_1}/header-footer`]: [200, { headerFooter: built, version: 3 }],
      [`PUT /api/sites/${SITE_1}/design/header-footer`]: (sent) => {
        put = sent;
        return [
          200,
          {
            headerFooter: {
              headerFooter: sent.body,
              version: 4,
              basedOn: 3,
              changedAt: "2026-12-14T10:00:00Z",
            },
          },
        ];
      },
    });
    renderAt(`/sites/${SITE_1}/design/headers-footers`);
    expect(await screen.findByText("This is built in the page builder.")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open the header in the builder" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/design/headers-footers/header/builder`);
    expect(screen.getByRole("link", { name: "Build the footer in the page builder" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save header and footer" }));
    await waitFor(() => {
      expect(put).toBeDefined();
    });
    expect((put?.body as { header: unknown }).header).toEqual({ blocks: [], layout: LAYOUT });
  });
});
