// @vitest-environment jsdom
// The Storage screen (S-3200): one place shown at a time with its folders and
// records, batches that open and shut, a search that names the box, several
// places moved in one save, and the server's refusals in words. All invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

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
const id = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const F1 = id(901);
const F2 = id(902);
const LOOSE = id(903);
const place = (at: string, name: string, level: number, parentId?: string) => ({
  location: {
    id: at,
    organizationId: ORG_A,
    kind: "storage",
    name,
    level,
    container: true,
    note: `Note of ${name}`,
    ...(parentId === undefined ? {} : { parentId }),
  },
  version: 4,
});
const STORAGE = {
  levels: { organizationId: ORG_A, levels: ["Room", "Shelf", "Box", "Folder"] },
  levelsVersion: 0,
  locations: [
    ...Array.from({ length: 45 }, (_, i) => place(id(i + 1), `Box ${String(i + 1)}`, 2)),
    place(F1, "Folder D1-C05", 3, id(3)),
    place(F2, "Folder D2-C09", 3, id(3)),
    place(id(904), "Folder D1-C05", 3, id(7)),
    place(LOOSE, "Folder F2-C17", 3),
  ],
  profiles: [],
};
const contents = (at: string, records: unknown[] = []) => ({
  [`GET /api/storage/locations/${at}/contents`]: [
    200,
    { location: { id: at }, label: "", profile: null, inside: [], records },
  ] as Reply,
});
function server(routes: Record<string, Reply> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/storage": [200, STORAGE],
    ...contents(id(3)),
    ...contents(F1),
    ...contents(LOOSE),
    ...routes,
  });
}
const tree = () => screen.findByRole("list", { name: "Locations" });
const tiles = (name: string) => screen.findByRole("list", { name });

describe("the Storage screen's places (S-3200)", () => {
  it("puts many boxes in batches of twenty that open and shut", async () => {
    server();
    renderAt("/storage");
    const list = await tree();
    expect(screen.getByText("45 boxes, 4 folders")).toBeTruthy();
    // The first box is shown, so its batch is open; the others wait shut.
    expect(within(list).getByRole("link", { name: /^Box 20/ })).toBeTruthy();
    expect(within(list).queryByRole("link", { name: /^Box 21/ })).toBeNull();
    const second = within(list).getByRole("button", { name: /Boxes 21–40/ });
    expect(second.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(second);
    expect(second.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(within(list).getByRole("link", { name: /^Box 21/ }));
    expect(await screen.findByRole("heading", { name: "Box 21", level: 2 })).toBeTruthy();
    // What was open stays open: the list doesn't jump under the hand.
    expect(within(list).getByRole("link", { name: /^Box 20/ })).toBeTruthy();
    await userEvent.click(within(list).getByRole("button", { name: /Boxes 1–20/ }));
    expect(within(list).queryByRole("link", { name: /^Box 20/ })).toBeNull();
  });

  it("shows a box's folders, then a folder's records with the folder next to it", async () => {
    const LETTERS = "e1111111-1111-4111-8111-111111111111";
    server(
      contents(F1, [
        {
          recordId: LETTERS,
          locationId: F1,
          position: "Second",
          title: "Invented letters",
          siteId: SITE_1,
        },
      ]),
    );
    renderAt(`/storage?place=${id(3)}`);
    const inside = await tiles("Box 3");
    expect(screen.getByText("2 folders")).toBeTruthy();
    await userEvent.click(within(inside).getByRole("link", { name: "Folder D1-C05" }));
    const heading = await screen.findByRole("heading", { name: "Folder D1-C05", level: 2 });
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
    const link = await screen.findByRole("link", { name: "Invented letters" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${LETTERS}`);
    expect(screen.getByRole("link", { name: "Next: Folder D2-C09" })).toBeTruthy();
    // Its box stays marked in the list, and its own page is a link away.
    expect(within(await tree()).getByRole("link", { name: /^Box 3/, current: true })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Care, emergency/ }).getAttribute("href")).toBe(
      `/storage/locations/${F1}`,
    );
  });

  it("finds a folder in each box that has one, and opens the one chosen", async () => {
    server(contents(id(904)));
    const { router } = renderAt("/storage");
    await userEvent.type(await screen.findByRole("textbox", { name: /Find a place/ }), "d1c05");
    expect(await screen.findByRole("heading", { name: "2 matches" })).toBeTruthy();
    const found = screen.getByRole("list", { name: "2 matches" });
    expect(within(found).getByText("Box 3")).toBeTruthy();
    expect(within(found).getByText("Box 7")).toBeTruthy();
    const [, second] = within(found).getAllByRole("link");
    if (second === undefined) throw new Error("the second match is missing");
    await userEvent.click(second);
    await waitFor(() => {
      expect(router.state.location.search).toBe(`?place=${id(904)}`);
    });
  });

  it("moves the picked folders in one save, keeping all else about them", async () => {
    const sent = server({
      "POST /api/storage/location-changes": [200, { locations: [] }],
    });
    renderAt(`/storage?place=${id(3)}`);
    await tiles("Box 3");
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick all" }));
    expect(screen.getByText("2 picked")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Move them" }));
    const form = screen.getByRole("group", { name: "Move 2 places" });
    // Nothing is sent until a place is chosen.
    await userEvent.click(within(form).getByRole("button", { name: "Move" }));
    expect((await within(form).findByRole("alert")).textContent).toContain("Choose where they go");
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await userEvent.click(within(form).getByRole("button", { name: /Move to/ }));
    expect(screen.queryByRole("option", { name: "Box 3" })).toBeNull();
    await userEvent.click(await screen.findByRole("option", { name: "Box 7" }));
    await userEvent.click(within(form).getByRole("button", { name: "Move" }));
    expect(await screen.findByText("Moved 2 places to Box 7.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      changes: [
        [F1, "Folder D1-C05"],
        [F2, "Folder D2-C09"],
      ].map(([at, name]) => ({
        locationId: at,
        expectedVersion: 4,
        location: {
          kind: "storage",
          name,
          level: 3,
          container: true,
          note: `Note of ${name ?? ""}`,
          parentId: id(7),
        },
      })),
    });
  });

  it("lists folders in no box, and says when the person may not move one", async () => {
    server({ "POST /api/storage/location-changes": [403, { error: "not_permitted" }] });
    renderAt("/storage");
    await userEvent.click(within(await tree()).getByRole("link", { name: /Not in a box yet/ }));
    await userEvent.click(
      within(await tiles("Not in a box yet")).getByRole("link", { name: "Folder F2-C17" }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Move Folder F2-C17" }));
    const form = screen.getByRole("group", { name: "Move Folder F2-C17" });
    await userEvent.click(within(form).getByRole("button", { name: /Move to/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Box 1" }));
    await userEvent.click(within(form).getByRole("button", { name: "Move" }));
    expect((await within(form).findByRole("alert")).textContent).toContain(
      "You may not change storage.",
    );
  });

  it("says there is nowhere to put a box before there is a room or shelf", async () => {
    server();
    renderAt(`/storage?place=${id(3)}`);
    await userEvent.click(await screen.findByRole("button", { name: "Move Box 3" }));
    expect(screen.getByText(/nowhere to put it yet/)).toBeTruthy();
  });

  it("says when a kept link's place is gone, and still shows the others", async () => {
    server();
    renderAt("/storage?place=gone");
    expect(await screen.findByText("There is no such place.")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Box 1", level: 2 })).toBeTruthy();
  });
});

describe("each site's own storage (S-3540)", () => {
  const A2 = { ...A1, siteId: SITE_2, siteName: "Invented library" };

  it("asks for the storage of the site worked in, says whose it is, and adds places to it", async () => {
    const box = place(id(1), "Library Box 1", 2);
    const sent = fakeServer({
      "GET /api/me": [200, me([A1, A2])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/storage": (asked) => [
        200,
        { ...STORAGE, locations: asked.headers["x-oculus-site"] === SITE_2 ? [box] : [] },
      ],
      "POST /api/storage/locations": [201, { location: box.location, version: 1 }],
      ...contents(id(1)),
    });
    window.sessionStorage.setItem(`oculus.site.${me([A1, A2]).userId}`, SITE_2);
    try {
      renderAt("/storage");
      const list = await tree();
      expect(within(list).getByRole("link", { name: /Library Box 1/ })).toBeTruthy();
      expect(screen.getByText(/Where Invented library keeps everything/)).toBeTruthy();
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "Add a place" }));
      await user.type(screen.getByRole("textbox", { name: "Name" }), "Library room");
      await user.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => {
        expect(sent.some((s) => s.method === "POST")).toBe(true);
      });
      const storage = sent.filter(
        (s) => s.path.startsWith("/api/storage") && !s.path.includes("contents"),
      );
      expect(new Set(storage.map((s) => s.headers["x-oculus-site"]))).toEqual(new Set([SITE_2]));
    } finally {
      window.sessionStorage.clear();
      window.localStorage.clear();
    }
  });
});
