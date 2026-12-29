// @vitest-environment jsdom
// Settings › Bags (T-144b5): a System settings tab where a system manager
// asks for a bag of what a public site shows (or, with full bags on, of
// everything), turns full bags on or off, and downloads a finished bag in
// parts. Everything is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
  publicOrigin: "https://invented.example.org",
};
const BAG = "2f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91";

const VIEW = {
  settings: { fullBags: false, version: 1, changedAt: null },
  available: true,
  partBytes: 16 * 1024 * 1024,
  bags: [
    {
      id: BAG,
      name: "oculus-bag-20261215T103000Z-0123abcd",
      scope: "site",
      recordId: null,
      siteId: SITE_1,
      contents: "public",
      state: "done",
      askedAt: "2026-12-15T10:30:00.000Z",
      finishedAt: "2026-12-15T10:35:00.000Z",
      records: 12,
      payloadFiles: 40,
      payloadBytes: 30_000_000,
      bytes: 33_000_000,
      failure: null,
      parts: 2,
    },
  ],
};

function server(view: Reply | (() => Reply), extra: Record<string, Reply> = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/bags": view,
    ...extra,
  });
}

describe("Settings › Bags", () => {
  it("is a System settings tab listing bags with their parts to download", async () => {
    server([200, VIEW]);
    renderAt("/settings/bags");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Bags" }).getAttribute("href")).toBe(
      "/settings/bags",
    );
    expect(await screen.findByText(/12 records, 40 files in all/)).toBeTruthy();
    const part2 = screen.getByRole("link", { name: "Part 2 of 2" });
    expect(part2.getAttribute("href")).toBe(`/api/system/preservation/bags/${BAG}/parts/2`);
    expect(screen.getByText(/Full bags are off/)).toBeTruthy();
    // Without full bags only the public site is offered.
    const select = screen.getByRole("combobox");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Everything the public sees on Invented archive site"]);
    expect(document.body.textContent).not.toMatch(/\bcertified\b/i);
  });

  it("asks for a public bag of the chosen site", async () => {
    const sent = server([200, { ...VIEW, bags: [] }], {
      "POST /api/system/preservation/bags": [202, { id: BAG }],
    });
    renderAt("/settings/bags");
    fireEvent.click(await screen.findByRole("button", { name: "Make the bag" }));
    expect(await screen.findByText(/Asked for\./)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({
      scope: "site",
      contents: "public",
      siteId: SITE_1,
    });
  });

  it("turns full bags on with the version it read", async () => {
    const sent = server([200, VIEW], {
      "PUT /api/system/preservation/bags/settings": [200, { fullBags: true, version: 2 }],
    });
    renderAt("/settings/bags");
    fireEvent.click(await screen.findByRole("button", { name: "Turn full bags on" }));
    expect(await screen.findByText("Full bags are on.")).toBeTruthy();
    expect(sent.find((r) => r.method === "PUT")?.body).toEqual({ fullBags: true, version: 1 });
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/bags");
    expect(await screen.findByText("Only system managers can make bags.")).toBeTruthy();
  });

  it("asks for a finished bag to be checked, and says what a check found (S-593)", async () => {
    const [bag] = VIEW.bags;
    const checked = {
      state: "problems",
      finishedAt: "2026-12-16T10:35:00.000Z",
      done: 9,
      total: 9,
      problems: [{ code: "wrong_checksum", path: "data/x/files/file-1.jpg", detail: "sha512" }],
      problemCount: 3,
      tooLarge: 1,
      failure: null,
    };
    const sent = server(
      [
        200,
        {
          ...VIEW,
          bags: [
            { ...bag, check: null },
            { ...bag, id: BAG.replace("2f", "3f"), check: checked },
            {
              ...bag,
              id: BAG.replace("2f", "4f"),
              check: { ...checked, state: "waiting", done: 3 },
            },
          ],
        },
      ],
      { [`POST /api/system/preservation/bags/${BAG}/check`]: [202, { id: BAG }] },
    );
    renderAt("/settings/bags");
    const buttons = await screen.findAllByRole("button", { name: /^Check this bag/ });
    // One being checked now isn't asked for again.
    expect(buttons).toHaveLength(2);
    expect(screen.getByText("Being checked: 33% done.")).toBeTruthy();
    expect(screen.getByText(/3 problems found/)).toBeTruthy();
    expect(
      screen.getByText(
        "This file changed since the bag was made · data/x/files/file-1.jpg · sha512",
      ),
    ).toBeTruthy();
    expect(screen.getByText("And 2 more.")).toBeTruthy();
    if (buttons[0] !== undefined) fireEvent.click(buttons[0]);
    expect(await screen.findByText(/checks the bag within a few minutes/)).toBeTruthy();
    expect(sent.filter((r) => r.method === "POST").map((r) => r.path)).toEqual([
      `/api/system/preservation/bags/${BAG}/check`,
    ]);
  });

  it("keeps the screen when looking again fails (S-1887)", async () => {
    let asked = 0;
    const flaky = (): Reply => (asked++ === 0 ? [200, VIEW] : [500, { error: "internal" }]);
    server(flaky, {
      "PUT /api/system/preservation/bags/settings": [200, { fullBags: true, version: 2 }],
    });
    renderAt("/settings/bags");
    fireEvent.click(await screen.findByRole("button", { name: "Turn full bags on" }));
    expect(await screen.findByText("Full bags are on.")).toBeTruthy();
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("button", { name: "Turn full bags on" })).toBeTruthy();
  });
});
