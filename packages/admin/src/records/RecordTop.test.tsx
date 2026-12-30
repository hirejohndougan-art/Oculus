// @vitest-environment jsdom
// A record's photos beside its fields (S-2780): moved along round at the ends,
// opened in the one viewer, turned there and kept only on Save (S-2790), with
// what is typed left alone; the key facts,
// each opening its tab, none the server won't answer; the More menu's items by
// permission; Done, Cancel and the count of unsaved changes.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";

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
    routes[`GET /api/records/${scanId(n)}/image-adjustments`] = [
      200,
      {
        recordId: scanId(n),
        files: [{ fileId: `file-${String(n)}`, mediaType: "image/jpeg", adjust: null }],
        canAdjust: true,
      },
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
          picture: { fileId: `file-${String(i + 1)}` },
        })),
      },
    ],
    ...routes,
    ...extra,
  });
}
const flow = () => screen.findByRole("region", { name: "Its pictures" });

describe("the photos beside the fields (S-2780)", () => {
  it("move with the buttons, the arrow keys and a small picture, round at the ends", async () => {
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

  it("ask for the list once, never for each scan's files", async () => {
    const sent = server(9);
    renderAt(PATH, { lines: true });
    const region = await flow();
    expect(within(region).getAllByRole("listitem")).toHaveLength(9);
    expect(sent.filter((r) => /-0000-.*\/files$/.test(r.path))).toEqual([]);
  });

  it("ask for one preview at a time, the open picture first", async () => {
    server(3);
    renderAt(PATH, { lines: true });
    const region = await flow();
    const previews = () =>
      [...region.querySelectorAll("img")].map((i) => /records\/(\d)/.exec(i.src)?.[1]);
    expect(previews()).toEqual(["1", "1"]);
    const first = region.querySelector("img");
    if (first === null) throw new Error("no picture");
    fireEvent.load(first);
    await waitFor(() => {
      expect(previews()).toEqual(["1", "1", "2"]);
    });
  });

  it("show no arrows for one scan, and nothing at all for none", async () => {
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

  it("say so for a scan with no picture", async () => {
    server(0, {
      [`GET ${API}/scans`]: [
        200,
        { scans: [{ id: scanId(1), title: "Invented tape", state: "draft" }] },
      ],
    });
    renderAt(PATH, { lines: true });
    const region = await flow();
    expect(within(region).getByText("Invented tape has no picture to show.")).toBeTruthy();
    expect(within(region).queryByRole("button", { name: "Turn" })).toBeNull();
  });

  it("hide from the public with one press, one or all, and say which are hidden (S-3530)", async () => {
    const hidden = new Set<number>([2]);
    const extra: Record<string, unknown> = {
      [`GET ${API}/scans`]: () => [
        200,
        {
          scans: [1, 2, 3].map((n) => ({
            id: scanId(n),
            title: `Scan ${String(n)}`,
            state: "published",
            picture: { fileId: `file-${String(n)}` },
            ...(hidden.has(n) ? { hidden: true } : {}),
          })),
        },
      ],
      "POST /api/picked-records": () => {
        for (const n of [1, 2, 3]) hidden.add(n);
        return [200, { results: [{ id: RECORD_ID, outcome: "hidden", media: 2 }], limit: 25 }];
      },
    };
    for (const n of [1, 2, 3]) {
      const view = () => [
        200,
        {
          recordId: scanId(n),
          hidden: hidden.has(n),
          hiddenAt: null,
          canHide: true,
          canShow: true,
        },
      ];
      extra[`GET /api/records/${scanId(n)}/hidden`] = view;
      extra[`PUT /api/records/${scanId(n)}/hidden`] = ({ body }: { body: { hidden: boolean } }) => {
        if (body.hidden) hidden.add(n);
        else hidden.delete(n);
        return view();
      };
    }
    const sent = server(3, extra as Record<string, Reply>);
    renderAt(PATH, { lines: true });
    const region = within(await flow());
    // The second is marked among the small ones; the open one isn't hidden.
    expect(
      region.getByRole("button", { name: "Show Scan 2, hidden from the public" }),
    ).toBeTruthy();
    expect(region.getByRole("button", { name: "Open Scan 1 large" })).toBeTruthy();
    await userEvent.click(await region.findByRole("button", { name: "Hide from the public" }));
    expect(
      await region.findByRole("button", { name: "Open Scan 1, hidden from the public large" }),
    ).toBeTruthy();
    expect(await region.findByText(/^Hidden\. Visitors see/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ hidden: true });
    await userEvent.click(await region.findByRole("button", { name: "Show to the public" }));
    expect(await region.findByRole("button", { name: "Open Scan 1 large" })).toBeTruthy();
    await userEvent.click(await region.findByRole("button", { name: "Hide all 3 photos" }));
    expect(await region.findByText("All its photos are hidden from the public.")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/picked-records")?.body).toEqual({
      action: "hide",
      recordIds: [RECORD_ID],
      confirm: true,
    });
    await waitFor(() => {
      expect(region.queryByRole("button", { name: /^Hide all/ })).toBeNull();
    });
    expect(region.getByRole("button", { name: "Show all 3 photos" })).toBeTruthy();
  });

  it("offer no hiding to a person who may neither hide nor show them (S-3530)", async () => {
    server(1, {
      [`GET /api/records/${scanId(1)}/hidden`]: [
        200,
        { recordId: scanId(1), hidden: false, hiddenAt: null, canHide: false, canShow: false },
      ],
    });
    renderAt(PATH, { lines: true });
    const region = within(await flow());
    expect(await region.findByRole("button", { name: "Turn" })).toBeTruthy();
    expect(region.queryByRole("button", { name: /public/ })).toBeNull();
  });

  it("open in the viewer and close, with what was being typed still there", async () => {
    server(2);
    renderAt(PATH, { lines: true });
    const region = await flow();
    await userEvent.click(await screen.findByRole("button", { name: "Edit Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Title/ }), " of tin");
    await userEvent.click(within(region).getByRole("button", { name: "Open Scan 1 large" }));
    const viewer = await screen.findByRole("dialog", { name: "Scan 1" });
    expect(viewer.querySelector("img")?.getAttribute("src")).toBe(
      `/api/records/${scanId(1)}/files/file-1/view`,
    );
    await userEvent.click(within(viewer).getByRole("button", { name: "Next" }));
    await screen.findByRole("dialog", { name: "Scan 2" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    // The page is on the one last seen.
    expect(within(region).getByText("2 of 2")).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Title/ }).value).toBe(
      "An invented lantern of tin",
    );
  });
});

describe("turning a photo (S-2790)", () => {
  const PUT = `/api/records/${scanId(1)}/image-adjustments`;
  const openIt = async () => {
    await userEvent.click(within(await flow()).getByRole("button", { name: "Turn" }));
    return screen.findByRole("dialog", { name: "Scan 1" });
  };

  it("turns, flips and tilts it to look, and keeps it only on Save", async () => {
    const sent = server(1, { [`PUT ${PUT}`]: [200, {}] });
    renderAt(PATH, { lines: true });
    const viewer = await openIt();
    const save = await within(viewer).findByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled")).toBe(true);
    await userEvent.click(within(viewer).getByRole("button", { name: "Turn right" }));
    await userEvent.click(within(viewer).getByRole("button", { name: "Turn right" }));
    await userEvent.click(within(viewer).getByRole("button", { name: "Flip" }));
    fireEvent.change(within(viewer).getByRole("slider", { name: "Turn by hand" }), {
      target: { value: "-32.5" },
    });
    expect(within(viewer).getByText("-32.5 degrees")).toBeTruthy();
    expect(sent.some((r) => r.method === "PUT")).toBe(false);
    await userEvent.click(save);
    expect(
      await within(viewer).findByText("Saved. It shows this way everywhere now."),
    ).toBeTruthy();
    expect(sent.find((r) => r.method === "PUT")?.body).toEqual({
      fileId: "file-1",
      adjust: { turns: 2, flip: true, angle: -32.5 },
    });
  });

  it("goes back to the photo as uploaded with Restore, kept by Save", async () => {
    const sent = server(1, {
      [`GET ${PUT}`]: [
        200,
        {
          recordId: scanId(1),
          files: [
            {
              fileId: "file-1",
              mediaType: "image/jpeg",
              adjust: {
                turns: 1,
                flip: false,
                brightness: 0,
                contrast: 0,
                invert: false,
                greyscale: false,
              },
            },
          ],
          canAdjust: true,
        },
      ],
      [`PUT ${PUT}`]: [200, {}],
    });
    renderAt(PATH, { lines: true });
    const viewer = await openIt();
    await within(viewer).findByRole("button", { name: "Save" });
    await userEvent.click(within(viewer).getByRole("button", { name: "Restore" }));
    await userEvent.click(within(viewer).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.find((r) => r.method === "PUT")?.body).toEqual({
        fileId: "file-1",
        reset: true,
      });
    });
  });

  it("lets someone who may not change it turn it, with nothing to save", async () => {
    const sent = server(1, {
      [`GET ${PUT}`]: [
        200,
        {
          recordId: scanId(1),
          files: [{ fileId: "file-1", mediaType: "image/jpeg", adjust: null }],
          canAdjust: false,
        },
      ],
    });
    renderAt(PATH, { lines: true });
    const viewer = await openIt();
    await userEvent.click(within(viewer).getByRole("button", { name: "Turn left" }));
    expect(
      within(viewer).getByText("This only changes what you see. Nothing is saved."),
    ).toBeTruthy();
    expect(within(viewer).queryByRole("button", { name: "Save" })).toBeNull();
    expect(sent.some((r) => r.method === "PUT")).toBe(false);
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
