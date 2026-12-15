// @vitest-environment jsdom
// Settings › File formats (T-144b1): a System settings tab with the counts
// by format and risk, the files at risk by name (linked to their record),
// "Identify all again", and a plain refusal for people who aren't system
// managers. Everything is invented.
import { cleanup, screen, within } from "@testing-library/react";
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

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};

const RECORD = "0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b91";

const REPORT = {
  formats: [
    {
      puid: null,
      name: "Unidentified",
      version: null,
      risk: "unidentified",
      contents: 1,
      bytes: 2048,
    },
    {
      puid: "fmt/1101",
      name: "High Efficiency Image File Format",
      version: null,
      risk: "at_risk",
      contents: 2,
      bytes: 3 * 1024 * 1024,
    },
    {
      puid: "fmt/353",
      name: "Tagged Image File Format",
      version: null,
      risk: "preferred",
      contents: 5,
      bytes: 50 * 1024 * 1024,
    },
  ],
  waiting: 3,
  lastIdentifiedAt: "2026-12-14T10:00:00.000000Z",
  atRisk: [
    {
      sha256: "a".repeat(64),
      puid: "fmt/1101",
      name: "High Efficiency Image File Format",
      version: null,
      risk: "at_risk",
      recordId: RECORD,
      siteId: SITE_1,
      fileName: "invented-phone-photo.heic",
      files: 2,
    },
  ],
  copies: {
    copies: 4,
    bytes: 12 * 1024 * 1024,
    waiting: { unsupported: 2, too_large: 1, damaged: 0, unreadable: 0, no_room: 0 },
  },
};

function server(report: Reply, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/formats": report,
    ...extra,
  });
}

describe("Settings › File formats", () => {
  it("is a System settings tab with counts by format and the files at risk", async () => {
    server([200, REPORT]);
    renderAt("/settings/preservation");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(tabs).getByRole("link", { name: "File formats" }).getAttribute("href")).toBe(
      "/settings/preservation",
    );
    const table = await screen.findByRole("table", { name: "Stored files by format" });
    const rows = within(table).getAllByRole("row");
    const row = (i: number): HTMLElement => {
      const found = rows[i];
      if (found === undefined) throw new Error(`no row ${String(i)}`);
      return found;
    };
    expect(within(row(1)).getByText("Format not identified")).toBeTruthy();
    expect(within(row(2)).getByText("fmt/1101")).toBeTruthy();
    expect(within(row(2)).getByText("At risk")).toBeTruthy();
    expect(within(row(3)).getByText("50.0 MB")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "invented-phone-photo.heic" }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/${RECORD}`);
    expect(screen.getByText(/3 stored files are not identified yet/)).toBeTruthy();
    // Preservation copies (T-144b4): how many, and why the rest weren't made.
    expect(
      screen.getByText(
        /Preservation copies: 4 baseline TIFFs made \(12\.0 MB\).*2 in a kind of image Oculus can't read, 1 too large/,
      ),
    ).toBeTruthy();
    // No claim of safety anywhere.
    expect(document.body.textContent).not.toMatch(/\b(is|are) preserved|\bsafe\b|\bcertified\b/i);
  });

  it("asks for every file to be identified again", async () => {
    const user = userEvent.setup();
    const sent = server([200, REPORT], {
      "POST /api/system/preservation/formats/identify-again": [200, { asked: 8 }],
    });
    renderAt("/settings/preservation");
    await user.click(await screen.findByRole("button", { name: "Identify all again" }));
    expect(
      await screen.findByText("8 files will be identified again by the background job."),
    ).toBeTruthy();
    expect(
      sent.some(
        (s) => s.method === "POST" && s.path === "/api/system/preservation/formats/identify-again",
      ),
    ).toBe(true);
  });

  it("tells people who aren't system managers in plain words", async () => {
    server([403, { error: "not_permitted" }]);
    renderAt("/settings/preservation");
    expect(await screen.findByText("Only system managers can see file formats.")).toBeTruthy();
  });
});
