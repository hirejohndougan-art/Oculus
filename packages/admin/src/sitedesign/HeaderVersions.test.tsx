// @vitest-environment jsdom
// The earlier versions of a header and its menus (T-209b), on the site's
// Headers and Footers: shown, brought back as a draft after asking, and
// where the focus goes. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, me, ORG_A, renderAt, SITE_1, type Reply } from "../testing.fixtures";
import { pagesStore } from "./pages.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AT = `/api/sites/${SITE_1}/header-versions`;
const one = (version: number, publishedByName: string, live = false) => ({
  version,
  publishedByName,
  publishedAt: `2026-12-${String(version).padStart(2, "0")}T10:00:00.000Z`,
  live,
});
const words = (text: string) => ({
  header: { blocks: [{ type: "text", paragraphs: [text] }] },
  footer: { blocks: [] },
});

function serve(restore: Reply = [200, { leftOut: 0 }], tab = "headers-footers") {
  let draft: unknown = null;
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
          publicOrigin: null,
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    [`GET /api/sites/${SITE_1}/header-footer`]: [200, { headerFooter: words("Now"), version: 3 }],
    ...pagesStore(SITE_1, {}).routes,
    [`GET /api/sites/${SITE_1}/menus`]: [200, { menus: { main: [], footer: [] }, version: 1 }],
    [`GET /api/sites/${SITE_1}/design`]: () => [
      200,
      { draft: { theme: null, headerFooter: draft, tag: draft === null ? "d" : "d-hf.1" } },
    ],
    [`GET ${AT}*`]: (request): Reply => {
      const before = new URL(request.path, "http://x.test").searchParams.get("before");
      return before === null
        ? [200, { versions: [one(3, "Ada Example", true), one(2, "Ben Example")], total: 3 }]
        : [200, { versions: [one(1, "Ada Example")], total: 3 }];
    },
    [`POST ${AT}/2/restore`]: () => {
      if (restore[0] === 200)
        draft = {
          headerFooter: words("Before"),
          version: 1,
          basedOn: 3,
          changedAt: "2026-12-26T10:00:00.000Z",
        };
      return restore;
    },
  });
  renderAt(`/sites/${SITE_1}/design/${tab}`);
  const posts = () => sent.filter((s) => s.method === "POST");
  return { posts };
}

const section = () =>
  screen.findByRole("region", { name: "Earlier versions of this header and its menus" });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("earlier versions of a header (T-209b)", () => {
  it("lists them with who and when, and asks before putting one in the draft", async () => {
    const { posts } = serve([200, { leftOut: 2 }]);
    const box = await section();
    await within(box).findByText(/Ben Example/);
    const rows = () => within(box).getAllByRole("listitem");
    const row = (n: number) => within(rows()[n] ?? box);
    expect(rows()).toHaveLength(2);
    // What is on the site is not brought back.
    expect(row(0).getByText("On the site now")).toBeTruthy();
    expect(row(0).queryByRole("button")).toBeNull();
    await userEvent.click(button("Show more"));
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
    expect(within(box).queryByRole("button", { name: "Show more" })).toBeNull();

    const bring = () => row(1).getByRole("button", { name: "Bring back as a draft" });
    await userEvent.click(bring());
    // Asked where the button was, by keyboard too; keeping theirs sends nothing.
    expect(document.activeElement).toBe(button("Replace them"));
    await userEvent.keyboard("{Tab}{Enter}");
    expect(posts()).toEqual([]);
    expect(document.activeElement).toBe(bring());
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Enter}");
    expect(await within(box).findByText(/is in the draft now/)).toBeTruthy();
    expect(within(box).getByText(/2 links, elements or pictures were left out/)).toBeTruthy();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]).toMatchObject({ body: {}, headers: { "if-match": '"d"' } });
    // The screen shows the version, and the focus is on the section, not lost.
    expect(screen.getByDisplayValue("Before")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Earlier versions of this header and its menus" }),
    );
  });

  it("says why one didn't come back, and leaves the draft as it was", async () => {
    const { posts } = serve([
      422,
      {
        error: "invalid",
        issues: [
          { path: ["version"], code: "unreadable_version", message: "This version doesn't pass." },
        ],
      },
    ]);
    const box = await section();
    await userEvent.click(
      await within(box).findByRole("button", { name: "Bring back as a draft" }),
    );
    await userEvent.click(button("Replace them"));
    expect(await within(box).findByText(/This version doesn't pass/)).toBeTruthy();
    expect(posts()).toHaveLength(1);
    expect(screen.getByDisplayValue("Now")).toBeTruthy();
    expect(document.activeElement).toBe(button("Bring back as a draft"));
  });

  it("are found from Menus", async () => {
    serve(undefined, "menus");
    const link = await screen.findByRole("link", {
      name: "Earlier versions of these menus and their header",
    });
    expect(link.getAttribute("href")).toContain(`/sites/${SITE_1}/design/headers-footers`);
  });
});
