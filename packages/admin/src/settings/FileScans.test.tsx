// @vitest-environment jsdom
// Settings › Virus scanning (S-040): scanning on, with the counts and the
// rescan (sent with the CSRF token, a fresh sign-in asked for when the
// server wants one); scanning off, said plainly; nobody but a system
// manager sees the screen.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };
const COUNTS = {
  pending: 2,
  clean: 1204,
  infected: 1,
  failed: 3,
  failedTooLarge: 2,
  tooLargeToScan: 5,
  unscanned: 40,
  rescanning: 0,
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>, person: unknown = admin) {
  return fakeServer({ "GET /api/me": [200, person], ...routes });
}

describe("virus scanning settings", () => {
  it("shows scanning on with the counts, and scans every file again once confirmed", async () => {
    const sent = server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "POST /api/system/file-scans/rescan": [200, { queued: 1207 }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    expect(await screen.findByText(/Scanning is on/)).toBeTruthy();
    const nav = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(nav).getByRole("link", { name: "Virus scanning" })).toBeTruthy();
    expect(screen.getByText("1,204 files are clean")).toBeTruthy();
    expect(screen.getByText("2 new files are waiting for their scan")).toBeTruthy();
    expect(screen.getByText(/40 files from before scanning was turned on/)).toBeTruthy();
    expect(screen.getByText("3 files couldn't be scanned yet (tried again later)")).toBeTruthy();
    // Too large: not tried again, and said so.
    expect(
      screen.getByText(
        /2 new files were too large for the scanner and can't be opened \(not tried again/,
      ),
    ).toBeTruthy();
    // Old files too large to scan: still available, said so.
    expect(
      screen.getByText(/5 files are too large to scan: they can still be opened/),
    ).toBeTruthy();
    expect(screen.getByText("1 file holds a virus and is quarantined")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Scan every file again" }));
    // Asked first, saying what will happen; nothing sent yet.
    expect(await screen.findByText(/Clean files can still be downloaded and opened/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Scan them again" }));
    expect(await screen.findByText("1,207 files will be scanned again.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.path).toBe("/api/system/file-scans/rescan");
    expect(post?.body).toEqual({});
  });

  it("asks for a fresh sign-in when the server wants one", async () => {
    server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "POST /api/system/file-scans/rescan": [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    await user.click(await screen.findByRole("button", { name: "Scan every file again" }));
    await user.click(await screen.findByRole("button", { name: "Scan them again" }));
    expect(await screen.findByText(/To scan every file again, enter your password/)).toBeTruthy();
  });

  it("says plainly when scanning is off, with no rescan", async () => {
    server({
      "GET /api/system/file-scans": [200, { scanning: false, counts: { ...COUNTS, infected: 0 } }],
    });
    renderAt("/settings/files");
    expect(
      await screen.findByText(/Scanning is off: uploaded files are not scanned for viruses/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Scan every file again" })).toBeNull();
  });

  it("cancels the rescan when asked to", async () => {
    const sent = server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    await user.click(await screen.findByRole("button", { name: "Scan every file again" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Clean files can still be downloaded/)).toBeNull();
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("isn't shown to anyone but a system manager", async () => {
    const sent = server({}, me(SITES));
    renderAt("/settings/files");
    expect(await screen.findByText(/Only system managers can see or change/)).toBeTruthy();
    await waitFor(() => {
      expect(sent.some((s) => s.path.startsWith("/api/system/file-scans"))).toBe(false);
    });
  });
});

// Quarantined files (S-040a, D-124): listed with what the scanner found;
// releasing one asks why first (nothing sent without a reason), sends the
// signature seen and the reason, and says what happens next; a stale screen
// is said plainly; nothing is listed or offered while scanning is off.
describe("quarantined files", () => {
  const SHA = "ab".repeat(32);
  const ITEM = {
    sha256: SHA,
    signature: "Oculus.Invented.Marker",
    quarantinedAt: "2026-11-29T15:04:05.000Z",
    size: 1234,
    fileCount: 3,
    files: [
      { fileId: "f1", recordId: "r1", name: "ledger-1890.tif" },
      { fileId: "f2", recordId: "r2", name: "ledger-copy.tif" },
    ],
  };

  it("lists deed scans by their accession, and counts what isn't named (S-111)", async () => {
    server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "GET /api/system/file-scans/quarantined": [
        200,
        {
          quarantined: [
            {
              ...ITEM,
              fileCount: 0,
              files: [],
              deedScanCount: 2,
              deedScans: [
                {
                  fileId: "d1",
                  accessionId: "a1",
                  accessionNumber: "2026.111",
                  name: "Invented deed.pdf",
                },
              ],
              otherCount: 1,
            },
          ],
        },
      ],
    });
    renderAt("/settings/files");
    const list = await screen.findByRole("list", { name: "Quarantined files" });
    expect(
      within(list).getByText("Invented deed.pdf (deed scan, accession 2026.111)"),
    ).toBeTruthy();
    expect(within(list).getByText(/and 2 other files/)).toBeTruthy();
    expect(
      within(list).getByRole("button", {
        name: "Release Invented deed.pdf (deed scan, accession 2026.111)…",
      }),
    ).toBeTruthy();
  });

  it("lists them and releases one with a reason", async () => {
    const sent = server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "GET /api/system/file-scans/quarantined": [200, { quarantined: [ITEM] }],
      "POST /api/system/file-scans/release": [200, { released: true }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    const list = await screen.findByRole("list", { name: "Quarantined files" });
    expect(within(list).getByText(/ledger-1890\.tif, ledger-copy\.tif/)).toBeTruthy();
    expect(within(list).getByText(/and 1 other file/)).toBeTruthy();
    expect(within(list).getByText(/the scanner found Oculus\.Invented\.Marker/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Release ledger-1890.tif…" }));
    expect(
      await screen.findByText(/Your name and reason are recorded with the file’s scan results/),
    ).toBeTruthy();
    // No reason: refused here, nothing sent.
    await user.click(screen.getByRole("button", { name: "Release and scan again" }));
    expect(await screen.findByText("Say why this is a false positive.")).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/system/file-scans/release")).toBe(false);
    await user.type(
      screen.getByRole("textbox", { name: /Why is this a false positive/ }),
      " The vendor confirmed it. ",
    );
    await user.click(screen.getByRole("button", { name: "Release and scan again" }));
    expect(
      await screen.findByText(/ledger-1890\.tif was released and will be scanned again/),
    ).toBeTruthy();
    const post = sent.find((s) => s.path === "/api/system/file-scans/release");
    expect(post?.method).toBe("POST");
    expect(post?.body).toEqual({
      sha256: SHA,
      signature: "Oculus.Invented.Marker",
      reason: "The vendor confirmed it.",
    });
  });

  it("keeps the note when the last quarantined file is released", async () => {
    let released = false;
    server({
      "GET /api/system/file-scans": () => [
        200,
        { scanning: true, counts: { ...COUNTS, infected: released ? 0 : 1 } },
      ],
      "GET /api/system/file-scans/quarantined": () => [
        200,
        { quarantined: released ? [] : [ITEM] },
      ],
      "POST /api/system/file-scans/release": () => {
        released = true;
        return [200, { released: true }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    await user.click(await screen.findByRole("button", { name: "Release ledger-1890.tif…" }));
    await user.type(
      screen.getByRole("textbox", { name: /Why is this a false positive/ }),
      "The vendor confirmed it.",
    );
    await user.click(screen.getByRole("button", { name: "Release and scan again" }));
    // The counts are read again and say none is quarantined now.
    expect(await screen.findByText(/0 files hold a virus and are quarantined/)).toBeTruthy();
    expect(
      screen.getByText(/ledger-1890\.tif was released and will be scanned again/),
    ).toBeTruthy();
  });

  it("says so when the file is too large to scan again", async () => {
    server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "GET /api/system/file-scans/quarantined": [200, { quarantined: [ITEM] }],
      "POST /api/system/file-scans/release": [413, { error: "too_large_to_scan" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    await user.click(await screen.findByRole("button", { name: "Release ledger-1890.tif…" }));
    await user.type(
      screen.getByRole("textbox", { name: /Why is this a false positive/ }),
      "Checked by hand.",
    );
    await user.click(screen.getByRole("button", { name: "Release and scan again" }));
    expect(await screen.findByText(/larger than the virus scanner takes/)).toBeTruthy();
  });

  it("says so when the file changed since the page was loaded", async () => {
    server({
      "GET /api/system/file-scans": [200, { scanning: true, counts: COUNTS }],
      "GET /api/system/file-scans/quarantined": [200, { quarantined: [ITEM] }],
      "POST /api/system/file-scans/release": [409, { error: "scan_changed" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/files");
    await user.click(await screen.findByRole("button", { name: "Release ledger-1890.tif…" }));
    await user.type(
      screen.getByRole("textbox", { name: /Why is this a false positive/ }),
      "Checked by hand.",
    );
    await user.click(screen.getByRole("button", { name: "Release and scan again" }));
    expect(
      await screen.findByText(/The scanner found something else in this file since this page/),
    ).toBeTruthy();
  });

  it("lists nothing and offers no release while scanning is off", async () => {
    const sent = server({
      "GET /api/system/file-scans": [200, { scanning: false, counts: COUNTS }],
    });
    renderAt("/settings/files");
    expect(await screen.findByText(/Scanning is off/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Quarantined files" })).toBeNull();
    expect(sent.some((s) => s.path === "/api/system/file-scans/quarantined")).toBe(false);
  });
});
