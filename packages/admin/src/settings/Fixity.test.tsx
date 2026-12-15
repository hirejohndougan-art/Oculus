// @vitest-environment jsdom
// Settings › Fixity checks (T-144b2): a System settings tab with the counts
// over the stored files, the files that failed their last check by name
// (linked to their record) with when each was last found unchanged, and a
// plain refusal for people who aren't system managers. Nothing on it claims
// a file is safe or preserved. Everything is invented.
import { cleanup, screen, within } from "@testing-library/react";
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
};

const RECORD = "0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91";

const REPORT = {
  contents: 120,
  current: 100,
  neverChecked: 18,
  overdue: 4,
  failing: 2,
  lastCheckedAt: "2026-12-14T10:00:00.000000Z",
  cycleDays: 90,
  failingFiles: [
    {
      sha256: "a".repeat(64),
      outcome: "mismatch",
      bytes: 4096,
      checkedAt: "2026-12-14T10:00:00.000000Z",
      lastOkAt: "2026-09-20T10:00:00.000000Z",
      failures: 1,
      foundSha256: "b".repeat(64),
      foundBytes: 4096,
      recordId: RECORD,
      siteId: SITE_1,
      fileId: "1f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91",
      fileName: "invented-letter.tif",
      files: 2,
    },
    {
      sha256: "c".repeat(64),
      outcome: "missing",
      bytes: 100,
      checkedAt: "2026-12-13T10:00:00.000000Z",
      lastOkAt: "2026-08-01T10:00:00.000000Z",
      failures: 3,
      foundSha256: null,
      foundBytes: null,
      recordId: null,
      siteId: null,
      fileId: null,
      fileName: null,
      files: 0,
    },
  ],
};

function server(report: Reply): void {
  fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/fixity": report,
  });
}

describe("Settings › Fixity checks", () => {
  it("is a System settings tab with the counts and the files that failed", async () => {
    server([200, REPORT]);
    renderAt("/settings/fixity");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(tabs).getByRole("link", { name: "Fixity checks" }).getAttribute("href")).toBe(
      "/settings/fixity",
    );
    expect(await screen.findByText("2 stored files failed their last check.")).toBeTruthy();
    expect(
      screen.getByText(/4 stored files haven't been found unchanged in the last 90 days/),
    ).toBeTruthy();
    expect(screen.getByText(/18 not checked since their upload yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "invented-letter.tif" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${RECORD}`,
    );
    expect(
      screen.getByText(/its stored copy has changed \(checked .*; last found unchanged/),
    ).toBeTruthy();
    // A content no record holds (a site logo, say): described, not linked.
    expect(
      screen.getByText(
        /A file kept outside the records .*starts cccccccccccc\): its stored copy is missing .*\(failed 3 checks\)/,
      ),
    ).toBeTruthy();
    // No claim of safety anywhere.
    expect(document.body.textContent).not.toMatch(/\b(is|are) preserved|\bsafe\b|\bcertified\b/i);
  });

  it("says plainly when no file failed", async () => {
    server([200, { ...REPORT, failing: 0, overdue: 0, failingFiles: [] }]);
    renderAt("/settings/fixity");
    expect(await screen.findByText("No file failed its last check.")).toBeTruthy();
    expect(screen.queryByText(/failed their last check\./)).toBeNull();
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/fixity");
    expect(await screen.findByText("Only system managers can see fixity checks.")).toBeTruthy();
  });
});
