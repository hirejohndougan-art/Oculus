// @vitest-environment jsdom
// The top of a record (T-204e): its scans flipped through (round at the ends,
// only the near ones read), a picture turned and kept, zoomed; the key facts,
// each opening its tab, none the server won't answer; the More menu's items by
// permission; Done, Cancel and the count of unsaved changes.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";
import { flowOffset } from "./ScanFlow";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const ALL = { edit: true, history: true, publish: true, delete: true };
const scanId = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-00000000000${String(n)}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function server(scans: number, extra: Record<string, Reply> = {}, can = ALL) {
  const routes: Record<string, Reply> = {};
  for (let n = 1; n <= scans; n += 1) {
    routes[`GET /api/records/${scanId(n)}/files`] = [
      200,
      { files: [{ id: `file-${String(n)}`, name: "a.jpg", mediaType: "image/jpeg", size: 9 }] },
    ];
    routes[`GET /api/records/${scanId(n)}/image-adjustments`] = [
      200,
      { recordId: scanId(n), files: [], canAdjust: true },
    ];
  }
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [
      200,
      { createKinds: ["object"], review: true, design: true, view: true, donors: true },
    ],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    [`GET ${API}`]: [200, recordReply({ can })],
    "POST /api/records/check": [200, { issues: [] }],
    [`GET ${API}/scans`]: [
      200,
      {
        scans: Array.from({ length: scans }, (_, i) => ({
          id: scanId(i + 1),
          title: `Scan ${String(i + 1)}`,
          state: "published",
        })),
      },
    ],
    ...routes,
    ...extra,
  });
}
const flow = () => screen.findByRole("region", { name: "Its pictures" });

describe("flipping through the scans", () => {
  it("counts the shorter way round", () => {
    expect([0, 1, 2, 3, 4].map((i) => flowOffset(i, 0, 5))).toEqual([0, 1, 2, -2, -1]);
    expect([0, 1].map((i) => flowOffset(i, 1, 2))).toEqual([1, 0]);
    expect(flowOffset(0, 0, 1)).toBe(0);
  });

  it("moves with the buttons, the arrow keys and a neighbour, round at the ends", async () => {
    server(3);
    renderAt(PATH, { lines: true });
    const region = await flow();
    expect(within(region).getByText("1 of 3")).toBeTruthy();
    await userEvent.click(within(region).getByRole("button", { name: "Previous picture" }));
    expect(within(region).getByText("3 of 3")).toBeTruthy();
    expect(within(region).getByRole("link", { name: "Scan 3" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${scanId(3)}`,
    );
    await userEvent.keyboard("{ArrowRight}");
    expect(within(region).getByText("1 of 3")).toBeTruthy();
    await userEvent.click(within(region).getByRole("button", { name: "Show Scan 2" }));
    expect(within(region).getByText("2 of 3")).toBeTruthy();
  });

  it("reads only the scans near the open one", async () => {
    const sent = server(9);
    renderAt(PATH, { lines: true });
    await flow();
    await waitFor(() => {
      const read = sent.filter((r) => /-0000-.*\/files$/.test(r.path)).map((r) => r.path);
      expect(new Set(read).size).toBe(5);
    });
  });

  it("asks for one preview at a time, the open picture first", async () => {
    server(3);
    renderAt(PATH, { lines: true });
    const region = await flow();
    const previews = () =>
      [...region.querySelectorAll("img")].map((i) => /records\/(\d)/.exec(i.src)?.[1]);
    await waitFor(() => {
      expect(previews()).toEqual(["1"]);
    });
    const first = region.querySelector("img");
    if (first === null) throw new Error("no picture");
    fireEvent.load(first);
    await waitFor(() => {
      expect(previews()).toEqual(["1", "2"]);
    });
  });

  it("shows no arrows for one scan, and nothing at all for none", async () => {
    server(1);
    const first = renderAt(PATH, { lines: true });
    expect(within(await flow()).queryByRole("button", { name: "Next picture" })).toBeNull();
    first.unmount();
    vi.unstubAllGlobals();
    server(0);
    renderAt(PATH, { lines: true });
    await screen.findByRole("list", { name: "Key facts" }).catch(() => undefined);
    expect(screen.queryByRole("region", { name: "Its pictures" })).toBeNull();
  });

  it("turns a picture on screen first, and keeps it only when asked", async () => {
    const PUT = `/api/records/${scanId(1)}/image-adjustments`;
    const sent = server(1, { [`PUT ${PUT}`]: [200, {}] });
    renderAt(PATH, { lines: true });
    const region = await flow();
    const turn = await within(region).findByRole("button", { name: "Turn" });
    await userEvent.click(turn);
    await userEvent.click(turn);
    expect(sent.some((r) => r.method === "PUT")).toBe(false);
    await userEvent.click(within(region).getByRole("button", { name: "Save it turned" }));
    expect(await within(region).findByText(/^Turned\./)).toBeTruthy();
    expect(sent.find((r) => r.method === "PUT")?.body).toEqual({
      fileId: "file-1",
      steps: ["rotate_right", "rotate_right"],
    });
    expect(within(region).queryByRole("button", { name: "Save it turned" })).toBeNull();
  });

  it("enlarges the open picture and goes back", async () => {
    server(2);
    renderAt(PATH, { lines: true });
    const region = await flow();
    await userEvent.click(await within(region).findByRole("button", { name: "Zoom in" }));
    const large = within(region).getByRole("group", { name: "Enlarged: Scan 1" });
    expect(large.querySelector("img")?.getAttribute("src")).toBe(
      `/api/records/${scanId(1)}/files/file-1/view`,
    );
    await userEvent.click(within(region).getByRole("button", { name: "Zoom out" }));
    expect(within(region).queryByRole("group", { name: "Enlarged: Scan 1" })).toBeNull();
  });
});

describe("the key facts", () => {
  it("say where it is, who can see it, its condition and its gift, each opening its tab", async () => {
    server(0, {
      [`GET ${API}/storage`]: [
        200,
        {
          whereabouts: {
            current: { id: "x" },
            currentLabel: "Box 1",
            position: "Folder 2",
            since: "2026-01-01",
            away: false,
          },
          history: [],
        },
      ],
      [`GET ${API}/public-page`]: [200, { reason: "draft" }],
      [`GET ${API}/condition-checks`]: [
        200,
        { checks: [], fitToday: { fit: false, because: "unchecked" } },
      ],
    });
    renderAt(PATH, { lines: true });
    const facts = await screen.findByRole("list", { name: "Key facts" });
    const where = await within(facts).findByRole("link", { name: /Box 1, Folder 2/ });
    expect(await within(facts).findByRole("link", { name: /Not the public/ })).toBeTruthy();
    expect(await within(facts).findByRole("link", { name: /Never checked/ })).toBeTruthy();
    // The server says nothing of a gift to this person, so neither does the page.
    expect(within(facts).queryByText("Gift")).toBeNull();
    await userEvent.click(where);
    expect(
      screen.getByRole("tab", { name: "Storage and care" }).getAttribute("aria-selected"),
    ).toBe("true");
  });
});

describe("the More menu", () => {
  it("offers what the person may do, and no more", async () => {
    server(0);
    const first = renderAt(PATH, { lines: true });
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    await waitFor(() => {
      expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
        "Print this record",
        "Move",
        "Lend",
        "Deaccession",
        "Duplicate this recordA new draft with the same fields, without identifiers or files.",
        "Delete this record",
      ]);
    });
    expect(screen.getByRole("menuitem", { name: "Duplicate this record" })).toBeTruthy();
    first.unmount();
    vi.unstubAllGlobals();
    server(0, {}, { edit: false, history: false, publish: false, delete: false });
    renderAt(PATH, { lines: true });
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Print this record",
    ]);
  });
});

describe("Delete on a published record", () => {
  it("says it must be unpublished first", async () => {
    server(0, { [`GET ${API}`]: [200, recordReply({ can: ALL, state: "published" })] });
    renderAt(PATH, { lines: true });
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    const item = await screen.findByRole("menuitem", { name: "Delete this record" });
    expect(within(item).getByText("A published record must be unpublished first.")).toBeTruthy();
  });
});

describe("Done, Cancel and the unsaved count", () => {
  it("keeps what was typed on Done, counts it, and puts back what was there on Cancel", async () => {
    server(0);
    renderAt(PATH, { lines: true });
    await userEvent.click(await screen.findByRole("button", { name: "Edit Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Title/ }), " of tin");
    await userEvent.click(screen.getByRole("button", { name: "Done with Title" }));
    const line = screen.getByRole("group", { name: "Title" });
    expect(within(line).getByText("An invented lantern of tin")).toBeTruthy();
    // The focus is back on the line it came from.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit Title" }));
    expect(screen.getByText("1 change not saved yet")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Edit Title" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel the changes to Title" }));
    expect(
      within(screen.getByRole("group", { name: "Title" })).getByText("An invented lantern"),
    ).toBeTruthy();
    expect(screen.queryByText(/not saved yet/)).toBeNull();
  });
});
