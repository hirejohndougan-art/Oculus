// @vitest-environment jsdom
// Arranging a page Oculus draws (T-205f): moving parts with the arrows, what
// a lock says, leaving a part off and putting it back, wording, adding text,
// and what is sent: every part of the page, the rest of the header and
// footer's draft as it was. Every name is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PAGE_PARTS } from "@oculus/core/page-part-list";
import {
  fakeServer,
  me,
  ORG_A,
  renderAt,
  SITE_1,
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
const HEADER = {
  header: { blocks: [{ type: "text", paragraphs: ["Since 1909"] }] },
  footer: { blocks: [] },
};
const SAVE = `PUT /api/sites/${SITE_1}/design/header-footer`;

function server(
  draft: object | null,
  save?: (s: Sent) => Reply,
  media: readonly object[] = [],
): Sent[] {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/design`]: [200, { draft: { theme: null, headerFooter: draft } }],
    [`GET /api/sites/${SITE_1}/header-footer`]: [200, { headerFooter: HEADER, version: 1 }],
    [`GET /api/sites/${SITE_1}/media`]: [200, { media }],
    [SAVE]:
      save ??
      ((s) => [
        200,
        { headerFooter: { headerFooter: s.body, version: 1, basedOn: 1, changedAt: "x" } },
      ]),
  });
}
const open = (page: string) => {
  renderAt(`/sites/${SITE_1}/design/pages/${page}/parts`);
};
const names = () =>
  screen
    .getAllByRole("button", { name: /^Move .* up$/ })
    .map((b) => /^Move (.*) up$/.exec(b.getAttribute("aria-label") ?? "")?.[1]);
const sentParts = (sent: readonly Sent[]) =>
  (sent.filter((s) => s.method === "PUT").at(-1)?.body as { pageParts: Record<string, unknown> })
    .pageParts;

describe("arranging the item page", () => {
  it("moves a locked part and saves the whole list, the header as it was", async () => {
    const sent = server(null);
    const user = userEvent.setup();
    open("item");
    expect(await screen.findByRole("heading", { level: 1, name: "Item" })).toBeTruthy();
    const up = screen.getByRole("button", { name: "Move Rights up" });
    const was = names().indexOf("Rights");
    await user.click(up);
    expect(names().indexOf("Rights")).toBe(was - 1);
    expect(
      screen.getByText(`Rights is now ${String(was)} of ${String(names().length)}.`),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save this page" }));
    expect(await screen.findByText(/Saved in the draft/)).toBeTruthy();
    const body = sent.find((s) => s.method === "PUT");
    expect(body?.headers["if-none-match"]).toBe("*");
    expect(body?.body).toMatchObject(HEADER);
    const keys = (sentParts(sent).item as { part: string }[]).map((e) => e.part);
    expect(keys.indexOf("rights")).toBe(was - 1);
    expect([...keys].sort()).toEqual(PAGE_PARTS.item.map((p) => p.key).sort());
    // Saved again, over the draft just made.
    await user.click(screen.getByRole("button", { name: "Save this page" }));
    expect(sent.filter((s) => s.method === "PUT").at(-1)?.headers["if-match"]).toBe('"v1"');
  });

  it("keeps a locked part, and leaves another off and puts it back", async () => {
    const sent = server(null);
    const user = userEvent.setup();
    open("item");
    await user.click(await screen.findByRole("button", { name: "Rights Locked" }));
    expect(screen.getByText(/This page always keeps it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove this element" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Subjects" }));
    await user.click(screen.getByRole("button", { name: "Remove this element" }));
    expect(names()).not.toContain("Subjects");
    await user.click(screen.getByRole("button", { name: "Save this page" }));
    await screen.findByText(/Saved in the draft/);
    expect(sentParts(sent).item).toContainEqual({ part: "subjects", off: true });
    await user.click(screen.getByRole("button", { name: "Subjects" }));
    expect(names().at(-1)).toBe("Subjects");
  });

  it("changes wording and adds text, shown in the outline as they are typed", async () => {
    const sent = server(null);
    const user = userEvent.setup();
    open("item");
    await user.click(await screen.findByRole("button", { name: "Rights Locked" }));
    await user.type(screen.getByRole("textbox", { name: "Wording" }), "Using this");
    const outline = within(screen.getByRole("region", { name: "The page in outline" }));
    expect(outline.getByText("Using this")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Text" }));
    await user.type(screen.getByRole("textbox", { name: /^Text/ }), "Ask us.");
    expect(outline.getByText("Ask us.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save this page" }));
    await screen.findByText(/Saved in the draft/);
    const item = sentParts(sent).item as unknown[];
    expect(item).toContainEqual({ part: "rights", words: "Using this" });
    expect(item.at(-1)).toEqual({ block: { type: "text", paragraphs: ["Ask us."] } });
  });

  it("adds a picture of the site's media, with its words, beside the next element (S-1120)", async () => {
    const quay = "0b0e0c4a-1111-4222-8333-444455556666";
    const flagged = "0b0e0c4a-1111-4222-8333-444455557777";
    const gone = "0b0e0c4a-1111-4222-8333-444455558888";
    const lost = { block: { type: "media", mediaId: gone, description: "The old depot" } };
    const sent = server(
      {
        headerFooter: { ...HEADER, pageParts: { item: [lost] } },
        version: 2,
        basedOn: 1,
        changedAt: "x",
      },
      undefined,
      [
        { id: quay, description: "The invented quay", scan: "clean" },
        { id: flagged, description: "The flagged one", scan: "infected" },
      ],
    );
    const user = userEvent.setup();
    open("item");
    // One that was removed from Pictures says so, and nothing is guessed in its place.
    await user.click(await screen.findByRole("button", { name: "Picture", expanded: false }));
    expect(await screen.findByText(/was removed from Pictures/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove this element" }));
    await user.click(screen.getByRole("button", { name: "Picture" }));
    expect(screen.queryByRole("radio", { name: "The flagged one" })).toBeNull();
    await user.click(await screen.findByRole("radio", { name: "The invented quay" }));
    const words = screen.getByRole("textbox", { name: /What the picture shows/ });
    expect((words as HTMLInputElement).value).toBe("The invented quay");
    await user.type(words, " at dusk");
    await user.click(screen.getByRole("button", { name: /Where it goes/ }));
    await user.click(screen.getByRole("option", { name: "Left of the next element" }));
    await user.click(screen.getByRole("button", { name: "Save this page" }));
    await screen.findByText(/Saved in the draft/);
    expect((sentParts(sent).item as unknown[]).at(-1)).toEqual({
      block: { type: "media", mediaId: quay, description: "The invented quay at dusk" },
      beside: "left",
    });
  });

  it("offers no picture on a page the site is closed to", async () => {
    server(null);
    open("password");
    expect(await screen.findByRole("button", { name: "Heading" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Picture" })).toBeNull();
  });

  it("starts from the draft, keeps other pages' lists, and can put this one back", async () => {
    const entity = [{ part: "related" }];
    const sent = server({
      headerFooter: {
        ...HEADER,
        pageParts: { entity, item: [...PAGE_PARTS.item].reverse().map((p) => ({ part: p.key })) },
      },
      version: 4,
      basedOn: 1,
      changedAt: "x",
    });
    const user = userEvent.setup();
    open("item");
    await screen.findByRole("heading", { level: 1, name: "Item" });
    expect(names().at(-1)).toBe("Picture or file viewer");
    await user.click(screen.getByRole("button", { name: "Put it back as it was" }));
    await screen.findByText(/Saved in the draft/);
    expect(names()[0]).toBe("Picture or file viewer");
    expect(sentParts(sent)).toEqual({ entity });
    expect(sent.find((s) => s.method === "PUT")?.headers["if-match"]).toBe('"v4"');
  });

  it("shows the server's reason by the part it is about, and nothing for a page with no parts", async () => {
    const at = PAGE_PARTS.item.findIndex((p) => p.key === "rights");
    server(null, () => [
      422,
      {
        error: "invalid",
        issues: [
          {
            path: ["headerFooter", "pageParts", "item", at, "words"],
            code: "too_long",
            message: "The wording is at most 80 characters.",
          },
        ],
      },
    ]);
    const user = userEvent.setup();
    open("item");
    await user.click(await screen.findByRole("button", { name: "Save this page" }));
    const row = screen.getByRole("button", { name: "Rights Locked" }).closest("li");
    expect(await within(row ?? document.body).findByText(/at most 80 characters/)).toBeTruthy();
    cleanup();
    server(null);
    open("about");
    expect(await screen.findByText("This page has no parts to arrange.")).toBeTruthy();
  });
});
