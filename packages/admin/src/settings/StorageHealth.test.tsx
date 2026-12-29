// @vitest-environment jsdom
// Settings › Storage health (S-595, D-782): files by how many good copies
// they have and by what needs attention, each count a link to its files.
// Everything is invented.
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
const none = { files: 0, bytes: 0 };
const REPORT = {
  counts: {
    all: { files: 120, bytes: 90_000_000 },
    no_good_copy: none,
    one_copy: { files: 100, bytes: 80_000_000 },
    failing: { files: 1, bytes: 2_000_000 },
    never_checked: { files: 12, bytes: 9_000_000 },
    overdue: none,
    at_risk: { files: 4, bytes: 3_000_000 },
    no_offsite: { files: 100, bytes: 80_000_000 },
    never_scanned: { files: 120, bytes: 90_000_000 },
  },
  copies: [0, 100, 20, 0],
  lastCheckedAt: "2026-12-22T10:00:00.000Z",
  cycleDays: 60,
  secondLocation: false,
  offsite: { enabled: true, problem: null },
};
const RECORD = "3f0e1d2c-4b5a-4697-8877-665544332211";
const FILE = {
  sha256: "ab".repeat(32),
  bytes: 2_000_000,
  name: "invented-changed.tif",
  recordId: RECORD,
  recordTitle: "An invented letter",
  siteId: SITE_1,
  copies: 1,
  outcome: "mismatch",
  checkedAt: "2026-12-22T10:00:00.000Z",
  okAt: "2026-09-22T10:00:00.000Z",
  secondOutcome: null,
  offsiteAt: "2026-12-20T10:00:00.000Z",
  format: "Windows Bitmap",
  risk: "at_risk",
  scannedAt: null,
  infected: false,
};

function server(report: Reply, extra: Record<string, Reply | (() => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/health": report,
    ...extra,
  });
}

describe("Settings › Storage health", () => {
  it("counts files by copies and by what needs attention", async () => {
    server([200, REPORT]);
    renderAt("/settings/storage-health");
    const copies = await screen.findByRole("table", {
      name: "Files by how many good copies they have",
    });
    expect(
      within(copies)
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.textContent),
    ).toEqual(["3 copies0", "2 copies20", "1 copy100", "None0"]);
    expect(screen.getByText(/1 file is failing its check/)).toBeTruthy();
    expect(
      screen.getByText(/no second storage location, and off-site copies are on\./),
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: "4: see the files. In a format at risk" });
    expect(link.getAttribute("href")).toBe("/settings/storage-health?list=at_risk");
    // A count of none is no link.
    expect(screen.queryByRole("link", { name: /No good copy known/ })).toBeNull();
  });

  it("shows the files behind a count, with their record", async () => {
    server([200, REPORT], {
      "GET /api/system/preservation/health/files?list=failing": [
        200,
        { files: [FILE], next: null },
      ],
    });
    renderAt("/settings/storage-health");
    fireEvent.click(await screen.findByRole("link", { name: /^1: see the files\. Failing/ }));
    const row = (await screen.findByText(/invented-changed.tif/)).closest("tr");
    if (row === null) throw new Error("no row");
    expect(within(row).getByRole("link", { name: "in An invented letter" })).toBeTruthy();
    expect(row.textContent).toMatch(/Changed, .*last good/);
    expect(row.textContent).toContain("Windows Bitmap (at risk)");
    expect(row.textContent).toContain("Never");
    fireEvent.click(screen.getByRole("link", { name: "Close the list" }));
    expect(screen.queryByText(/invented-changed.tif/)).toBeNull();
  });

  it("says so when all is well, when nothing is stored, and to people who may not look", async () => {
    server([200, { ...REPORT, counts: { ...REPORT.counts, failing: none } }]);
    renderAt("/settings/storage-health");
    expect(await screen.findByText(/none is failing its check or late/)).toBeTruthy();
    cleanup();
    server([200, { ...REPORT, counts: { ...REPORT.counts, all: none } }]);
    renderAt("/settings/storage-health");
    expect(await screen.findByText("No files are stored yet.")).toBeTruthy();
    cleanup();
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/storage-health");
    expect(await screen.findByText("Only system managers can see storage health.")).toBeTruthy();
  });

  it("keeps the files read when the next ones can't be, and asks again (S-1887)", async () => {
    const next = "ab".repeat(32);
    let asked = 0;
    server([200, REPORT], {
      "GET /api/system/preservation/health/files?list=failing": [200, { files: [FILE], next }],
      [`GET /api/system/preservation/health/files?list=failing&after=${next}`]: () =>
        asked++ === 0
          ? [500, { error: "internal" }]
          : [
              200,
              { files: [{ ...FILE, sha256: "cd".repeat(32), name: "second.tif" }], next: null },
            ],
    });
    renderAt("/settings/storage-health?list=failing");
    await screen.findByText(/invented-changed.tif/);
    const more = () => screen.getByRole("button", { name: /more/i });
    fireEvent.click(more());
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(/invented-changed.tif/)).toBeTruthy();
    fireEvent.click(more());
    expect(await screen.findByText(/second.tif/)).toBeTruthy();
  });
});
