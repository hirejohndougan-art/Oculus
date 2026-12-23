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
import { riskFilesCsv } from "./FormatRisk";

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
  copies: {
    copies: 4,
    bytes: 12 * 1024 * 1024,
    waiting: { unsupported: 2, too_large: 1, damaged: 0, unreadable: 0, no_room: 0 },
  },
};

const HEIC = {
  key: "fmt/1101",
  puid: "fmt/1101",
  name: "High Efficiency Image File Format",
  version: null,
  risk: "at_risk",
  recordId: RECORD,
  recordTitle: "Picnic at the depot",
  siteId: SITE_1,
  fileId: "5b0f8c1e-7d2a-4c3b-8e4f-1a2b3c4d5e6f",
  fileName: "invented-phone-photo.heic",
  bytes: 3 * 1024 * 1024,
};
const NEXT = "fmt/1101~5b0f8c1e-7d2a-4c3b-8e4f-1a2b3c4d5e6f";

const REGISTRY = {
  formats: [
    {
      key: "fmt/1101",
      puid: "fmt/1101",
      name: "High Efficiency Image File Format",
      version: null,
      risk: "at_risk",
      ownRisk: "at_risk",
      ownReason: "few_readers",
      mark: null,
      files: 2,
    },
    {
      key: "fmt/4",
      puid: "fmt/4",
      name: "Graphics Interchange Format",
      version: "89a",
      risk: "at_risk",
      ownRisk: "acceptable",
      ownReason: "documented",
      mark: { reason: "Our 1994 scans", byName: "Invented Manager", at: "2026-12-20T10:00:00Z" },
      files: 0,
    },
    {
      key: "fmt/996",
      puid: "fmt/996",
      name: "Adobe Photoshop Large Document Format",
      version: null,
      risk: "at_risk",
      ownRisk: "at_risk",
      ownReason: "one_company",
      mark: null,
      files: 0,
    },
  ],
};

function server(report: Reply, extra: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/system/preservation/formats": report,
    "GET /api/system/preservation/formats/files?risk=at_risk": [200, { files: [HEIC], next: null }],
    "GET /api/system/preservation/formats/registry": [200, REGISTRY],
    ...extra,
  });
}

describe("Settings › File formats", () => {
  it("is a System settings tab with counts by format and the files at risk", async () => {
    server([200, REPORT]);
    renderAt("/settings/preservation");
    const tabs = await screen.findByRole("navigation", { name: "System settings" });
    expect(within(tabs).getByRole("tab", { name: "File formats" }).getAttribute("href")).toBe(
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
    // Every file at risk, with its record (S-590).
    expect(
      (await screen.findByRole("link", { name: "Picnic at the depot" })).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/records/${RECORD}`);
    expect(screen.getByText("invented-phone-photo.heic")).toBeTruthy();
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

  it("shows the next files at risk, and saves the whole list as a CSV", async () => {
    const user = userEvent.setup();
    const second = {
      ...HEIC,
      fileId: "6b0f8c1e-7d2a-4c3b-8e4f-1a2b3c4d5e6f",
      fileName: "=second, photo.heic",
    };
    server([200, REPORT], {
      "GET /api/system/preservation/formats/files?risk=at_risk": [
        200,
        { files: [HEIC], next: NEXT },
      ],
      [`GET /api/system/preservation/formats/files?risk=at_risk&after=${encodeURIComponent(NEXT)}`]:
        [200, { files: [second], next: null }],
      "GET /api/system/preservation/formats/files?risk=unidentified": [
        200,
        { files: [], next: null },
      ],
    });
    const saved: Blob[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          saved.push(blob);
          return "blob:invented";
        },
        revokeObjectURL: () => undefined,
      }),
    );
    renderAt("/settings/preservation");
    await user.click(await screen.findByRole("button", { name: "Show more files" }));
    expect(await screen.findByText("=second, photo.heic")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more files" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save the whole list (CSV)" }));
    await vi.waitFor(() => {
      expect(saved).toHaveLength(1);
    });
    const lines = riskFilesCsv([HEIC, second]).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain(`Picnic at the depot,${RECORD},3145728`);
    // A name a spreadsheet would run as a formula is kept as words.
    expect(lines[2]).toContain('"\'=second, photo.heic"');
  });

  it("changes what a format counts as, with why, and goes back to Oculus's own", async () => {
    const user = userEvent.setup();
    const sent = server([200, REPORT], {
      "POST /api/system/preservation/formats/registry": [200, { key: "fmt/1101" }],
    });
    renderAt("/settings/preservation");
    const table = await screen.findByRole("table", { name: "Formats and what they count as" });
    // Only the formats held or marked, until every one is asked for.
    expect(within(table).queryByText("Adobe Photoshop Large Document Format")).toBeNull();
    expect(within(table).getByText("Few programs read it.")).toBeTruthy();
    expect(within(table).getByText(/Our 1994 scans/)).toBeTruthy();
    await user.click(
      within(table).getByRole("button", { name: "Change High Efficiency Image File Format" }),
    );
    const form = await screen.findByRole("form", {
      name: "What High Efficiency Image File Format counts as",
    });
    const save = within(form).getByRole("button", { name: "Save" });
    expect(save).toHaveProperty("disabled", true);
    await user.type(within(form).getByRole("textbox", { name: /Why/ }), "We hold a reader");
    await user.click(save);
    expect(await screen.findByText("High Efficiency Image File Format is changed.")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Change Graphics Interchange Format 89a" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Go back to Oculus's: Acceptable" }),
    );
    await screen.findByText("Graphics Interchange Format 89a counts as Oculus's list says again.");
    expect(
      sent
        .filter(
          (s) => s.path === "/api/system/preservation/formats/registry" && s.method === "POST",
        )
        .map((s) => s.body),
    ).toEqual([
      { key: "fmt/1101", risk: "at_risk", reason: "We hold a reader" },
      { key: "fmt/4", risk: null },
    ]);
  });
});
