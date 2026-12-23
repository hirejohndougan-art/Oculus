// @vitest-environment jsdom
// Settings › Fixity checks (T-144b2): a System settings tab with the counts
// over the stored files, the files that failed their last check by name
// (linked to their record) with when each was last found unchanged, and a
// plain refusal for people who aren't system managers. Nothing on it claims
// a file is safe or preserved. Everything is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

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

function server(
  report: Parameters<typeof fakeServer>[0][string],
  extra: Parameters<typeof fakeServer>[0] = {},
) {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/fixity": report,
    ...extra,
  });
}

const WITH_SECOND = (() => {
  const [first, second] = REPORT.failingFiles;
  return {
    ...REPORT,
    secondLocation: { state: "ready", sameDisk: false },
    second: { copied: 110, waiting: 0, failing: 1, lastCheckedAt: null },
    failingFiles: [
      {
        ...first,
        location: "primary",
        otherOutcome: "ok",
        otherOkAt: "2026-12-10T10:00:00.000000Z",
      },
      { ...second, location: "second", otherOutcome: "missing", otherOkAt: null },
    ],
  };
})();

describe("Settings › Fixity checks", () => {
  it("is a System settings tab with the counts and the files that failed", async () => {
    server([200, REPORT]);
    renderAt("/settings/fixity");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(tabs).getByRole("tab", { name: "Fixity checks" }).getAttribute("href")).toBe(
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

  it("warns until a second storage location is set (T-144b7)", async () => {
    server([200, { ...REPORT, secondLocation: { state: "not_set" } }]);
    renderAt("/settings/fixity");
    expect(await screen.findByText(/No second storage location is set/)).toBeTruthy();
    expect(screen.getByText(/OCULUS_SECOND_COPY_DIR/)).toBeTruthy();
  });

  it("says why a second location can't be used", async () => {
    server([200, { ...REPORT, secondLocation: { state: "problem", problem: "folder_lost" } }]);
    renderAt("/settings/fixity");
    expect(await screen.findByText(/its disk may not be mounted/)).toBeTruthy();
  });

  it("shows the second copies, and which copy is good when one failed", async () => {
    const [first, second] = REPORT.failingFiles;
    server([
      200,
      {
        ...REPORT,
        secondLocation: { state: "ready", sameDisk: true },
        second: { copied: 110, waiting: 8, failing: 1, lastCheckedAt: null },
        failingFiles: [
          {
            ...first,
            location: "primary",
            otherOutcome: "ok",
            otherOkAt: "2026-12-10T10:00:00.000000Z",
          },
          { ...second, location: "second", otherOutcome: "missing", otherOkAt: null },
        ],
      },
    ]);
    renderAt("/settings/fixity");
    expect(await screen.findByText("110 files copied there and found unchanged.")).toBeTruthy();
    expect(screen.getByText("8 files waiting to be copied.")).toBeTruthy();
    expect(screen.getByText("1 file whose second copy failed its last check.")).toBeTruthy();
    expect(screen.getByText(/on the same disk as the files folder/)).toBeTruthy();
    expect(screen.getByText(/Files folder:.*The other copy was last found unchanged/)).toBeTruthy();
    expect(screen.getByText(/Second location:.*The other copy is missing too\./)).toBeTruthy();
    expect(screen.getByText(/writes it over the damaged one only if/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b(is|are) preserved|\bsafe\b|\bcertified\b/i);
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/fixity");
    expect(await screen.findByText("Only system managers can see fixity checks.")).toBeTruthy();
  });

  it("puts a damaged copy back from the other copy, asked first (S-542)", async () => {
    const user = userEvent.setup();
    const sent = server([200, WITH_SECOND], {
      "POST /api/system/preservation/fixity/repair": [200, { repaired: "primary", bytes: 4096 }],
    });
    renderAt("/settings/fixity");
    // Only where the other copy was last found unchanged.
    const buttons = await screen.findAllByRole("button", { name: "Put back from the other copy" });
    expect(buttons).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Put back from the other copy" }));
    expect(
      screen.getByText(/The files folder's copy of invented-letter\.tif will be replaced/),
    ).toBeTruthy();
    expect(sent.some((r) => r.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Put it back" }));
    expect(
      await screen.findByText(
        /The files folder's copy of invented-letter\.tif was put back from the other copy/,
      ),
    ).toBeTruthy();
    const post = sent.find((r) => r.method === "POST");
    expect(post?.path).toBe("/api/system/preservation/fixity/repair");
    expect(post?.body).toEqual({ sha256: "a".repeat(64), damaged: "primary" });
  });

  it("says in the server's words why a copy wasn't put back", async () => {
    const user = userEvent.setup();
    server([200, WITH_SECOND], {
      "POST /api/system/preservation/fixity/repair": [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["damaged"],
              code: "other_copy_changed",
              message: "the second location's copy has changed too: nothing was written.",
            },
          ],
        },
      ],
    });
    renderAt("/settings/fixity");
    await user.click(await screen.findByRole("button", { name: "Put back from the other copy" }));
    await user.click(screen.getByRole("button", { name: "Put it back" }));
    expect(
      await screen.findByText(/It wasn't put back: the second location's copy has changed too/),
    ).toBeTruthy();
  });

  it("marks what nobody has looked at, says who was told, and takes it down once somebody has (S-596)", async () => {
    const newest = "2026-12-14T10:00:00.000Z";
    const unseen = { count: 1, newest, keys: [`${"a".repeat(64)}:primary`] };
    let looked = false;
    const sent = server(
      () => [
        200,
        {
          ...REPORT,
          mailAvailable: false,
          unseen: looked ? { count: 0, newest: null, keys: [] } : unseen,
        },
      ],
      {
        "GET /api/notifications/count": [200, { unread: 0, urgent: [] }],
        "POST /api/system/preservation/fixity/seen": () => {
          looked = true;
          return [200, { seen: 1 }];
        },
      },
    );
    renderAt("/settings/fixity");
    expect(await screen.findByText(/1 file failed its check and nobody has looked/)).toBeTruthy();
    expect(screen.getByText(/Email isn't set up on this server, so nobody was/)).toBeTruthy();
    const marked = screen.getAllByText("New:");
    expect(marked).toHaveLength(1);
    expect(marked[0]?.closest("li")?.textContent).toContain("invented-letter.tif");
    await userEvent.click(screen.getByRole("button", { name: "I've looked at these" }));
    expect(await screen.findByText(/The files stay listed here/)).toBeTruthy();
    expect(sent.find((r) => r.method === "POST")?.body).toEqual({ until: newest });
    expect(screen.queryByText("New:")).toBeNull();
    expect(screen.getByText(/invented-letter.tif/)).toBeTruthy();
  });
});
