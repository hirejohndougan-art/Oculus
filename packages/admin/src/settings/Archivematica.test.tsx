// @vitest-environment jsdom
// Settings › Archivematica (T-144b6, D-548): a System settings tab where a
// system manager sets up the organization's Archivematica (a key shown
// only by its last four characters, left empty to keep it), sends a
// finished bag, and sees what became of the bags sent. Everything is
// invented.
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
const AIP = "8e7d6c5b-4a3f-4e2d-9c1b-0a9f8e7d6c5b";

const SETTINGS = {
  enabled: true,
  dashboardUrl: "https://am.invented.example.org",
  dashboardUser: "archivist",
  dashboardKeyHint: "dash",
  storageUrl: "https://ss.invented.example.org:8000",
  storageUser: "archivist",
  storageKeyHint: "stor",
  locationUuid: "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d",
  locationPath: "oculus",
  processingConfig: "automated",
  version: 3,
  changedAt: "2026-12-15T10:00:00.000Z",
  folderSet: true,
};

const VIEW = {
  settings: SETTINGS,
  hosts: ["am.invented.example.org", "ss.invented.example.org:8000"],
  privateAllowed: false,
  folderProblem: null,
  transfers: [
    {
      id: "0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a",
      bagId: BAG,
      bagName: "oculus-bag-20261215T103000Z-0123abcd",
      contents: "public",
      state: "done",
      waitingForPerson: false,
      askedAt: "2026-12-15T10:30:00.000Z",
      sentAt: "2026-12-15T10:35:00.000Z",
      transferUuid: null,
      aipUuid: AIP,
      dipUuid: null,
      lookingForDip: true,
      sentFiles: 40,
      linkedFiles: 40,
      finishedAt: "2026-12-15T12:00:00.000Z",
      failure: null,
    },
  ],
};

const BAGS = {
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
    "GET /api/system/preservation/archivematica": view,
    "GET /api/system/preservation/bags": [200, BAGS],
    ...extra,
  });
}

describe("Settings › Archivematica", () => {
  it("is a System settings tab with the settings, never a key, and the bags sent", async () => {
    server([200, VIEW]);
    renderAt("/settings/archivematica");
    const tabs = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(tabs).getByRole("link", { name: "Archivematica" }).getAttribute("href")).toBe(
      "/settings/archivematica",
    );
    expect(await screen.findByText(/40 files linked of 40 sent/)).toBeTruthy();
    expect(screen.getByText(AIP)).toBeTruthy();
    expect(screen.getByText(/looks for one for 30 days/)).toBeTruthy();
    const key = screen.getByLabelText<HTMLInputElement>("Dashboard API key");
    expect(key.type).toBe("password");
    expect(key.value).toBe("");
    expect(key.placeholder).toContain("dash");
    expect(document.body.textContent).not.toMatch(/\bcertified\b/i);
  });

  it("saves with the version it read, keeping a key left empty", async () => {
    const sent = server([200, VIEW], {
      "PUT /api/system/preservation/archivematica/settings": [200, SETTINGS],
    });
    renderAt("/settings/archivematica");
    const user = await screen.findByLabelText("Dashboard user name");
    fireEvent.change(user, { target: { value: "new-archivist" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const body = sent.find((r) => r.method === "PUT")?.body as Record<string, unknown>;
    expect(body).toMatchObject({ dashboardUser: "new-archivist", version: 3, enabled: true });
    expect("dashboardKey" in body).toBe(false);
    expect("storageKey" in body).toBe(false);
  });

  it("sends a finished bag", async () => {
    const sent = server([200, VIEW], {
      "POST /api/system/preservation/archivematica/transfers": [202, { id: "x" }],
    });
    renderAt("/settings/archivematica");
    fireEvent.click(await screen.findByRole("button", { name: "Send to Archivematica" }));
    expect(await screen.findByText(/Asked for\./)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({ bagId: BAG });
  });

  it("says what the operator must set first", async () => {
    server([200, { ...VIEW, hosts: [], folderProblem: "folder_not_set", transfers: [] }]);
    renderAt("/settings/archivematica");
    expect(await screen.findByText(/OCULUS_ARCHIVEMATICA_HOSTS/)).toBeTruthy();
    expect(screen.getByText(/folder_not_set/)).toBeTruthy();
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/archivematica");
    expect(await screen.findByText("Only system managers can set up Archivematica.")).toBeTruthy();
  });

  it("asks before a bag sent before is sent again, saying what Archivematica holds (S-540)", async () => {
    const sentBefore = [
      { bagId: BAG, sentAt: "2026-12-15T10:35:00Z", state: "done", aipUuid: AIP },
    ];
    const sent = server([200, { ...VIEW, sentBefore, organizationId: ORG_A, ownFolder: true }], {
      "POST /api/system/preservation/archivematica/transfers": [202, { id: "x" }],
    });
    renderAt("/settings/archivematica");
    expect(await screen.findByText("Sent before, 2026-12-15")).toBeTruthy();
    expect(screen.getByText(/this organization's own transfer folder/)).toBeTruthy();
    const posts = () => sent.filter((s) => s.method === "POST");
    fireEvent.click(screen.getByRole("button", { name: "Send to Archivematica" }));
    const ask = await screen.findByRole("region", { name: "Send this bag again?" });
    expect(ask.textContent).toContain(AIP);
    expect(ask.textContent).toContain("second package");
    expect(posts()).toEqual([]);
    // Cancelled: nothing sent.
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: "Send this bag again?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send to Archivematica" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send it again" }));
    await screen.findByText(/asked for/i).catch(() => undefined);
    expect(posts().map((s) => s.body)).toEqual([{ bagId: BAG, again: true }]);
  });

  it("says a send that may have arrived is to be looked for first", async () => {
    server([
      200,
      {
        ...VIEW,
        sentBefore: [
          { bagId: BAG, sentAt: "2026-12-15T10:35:00Z", state: "failed", aipUuid: null },
        ],
      },
    ]);
    renderAt("/settings/archivematica");
    fireEvent.click(await screen.findByRole("button", { name: "Send to Archivematica" }));
    expect(
      await screen.findByText(/may have reached Archivematica: look at its dashboard/),
    ).toBeTruthy();
  });

  it("says another organization reads the same folder, and what the operator sets", async () => {
    server([200, { ...VIEW, folderProblem: "folder_shared", organizationId: ORG_A }]);
    renderAt("/settings/archivematica");
    expect(
      await screen.findByText(/another organization's Archivematica reads the same/),
    ).toBeTruthy();
    expect(screen.getByText(`OCULUS_ARCHIVEMATICA_TRANSFER_DIRS=${ORG_A}=/…`)).toBeTruthy();
  });

  it("keeps the settings being typed when looking again fails (S-1887)", async () => {
    let asked = 0;
    const flaky = (): Reply => (asked++ === 0 ? [200, VIEW] : [500, { error: "internal" }]);
    server(flaky, {
      "PUT /api/system/preservation/archivematica/settings": [409, { error: "conflict" }],
    });
    renderAt("/settings/archivematica");
    const [box] = await screen.findAllByDisplayValue("https://am.invented.example.org");
    if (box === undefined) throw new Error("no address");
    fireEvent.change(box, { target: { value: "https://new.invented.example.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByDisplayValue("https://new.invented.example.org")).toBeTruthy();
  });

  it("says when the bags can't be listed, not that there are none (S-1887)", async () => {
    server([200, VIEW], { "GET /api/system/preservation/bags": [500, { error: "internal" }] });
    renderAt("/settings/archivematica");
    await screen.findByRole("heading", { level: 1, name: "Archivematica" });
    expect(await screen.findByText(/bags.*(couldn't|can't) be/i)).toBeTruthy();
  });

  it("never saves the settings as they were before a correction (S-1888)", async () => {
    const sent = server([200, VIEW], {
      "PUT /api/system/preservation/archivematica/settings": [
        403,
        { error: "reauthentication_required" },
      ],
    });
    renderAt("/settings/archivematica");
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    const [box] = screen.getAllByDisplayValue("https://am.invented.example.org");
    if (box === undefined) throw new Error("no address");
    fireEvent.change(box, { target: { value: "https://new.invented.example.org" } });
    // Saved again, with the correction in it.
    expect(screen.queryByRole("heading", { name: "Confirm it's you" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.filter((r) => r.method === "PUT").at(-1)?.body).toMatchObject({
        dashboardUrl: "https://new.invented.example.org",
      });
    });
  });
});
