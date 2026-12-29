// @vitest-environment jsdom
// The Deleted list (S-556b): a deleted record listed with who deleted it and
// why; Restore asks first, with what the check says it would drop, then
// restores it as a draft and links to it; a system manager sets the days,
// every other setting sent back as read. Every title and name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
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
const R1 = "b1111111-1111-4111-8111-111111111111";
const R2 = "b2222222-2222-4222-8222-222222222222";
const entry = {
  recordId: R1,
  title: "Invented pewter spoon",
  kind: "object",
  siteId: SITE_1,
  version: 3,
  deletedBy: "Ada Invented",
  reason: "Entered twice",
  deletedAt: "2026-12-10T10:00:00.000Z",
  restoreUntil: "2027-01-09T10:00:00.000Z",
};

describe("the Deleted list", () => {
  it("asks first, with what the restore would drop, then restores as a draft", async () => {
    let restored = false;
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/deleted-records": () => [
        200,
        { records: restored ? [] : [entry], days: 30, next: null },
      ],
      "GET /api/deleted-records?limit=1": [200, { records: [entry], days: 30, next: null }],
      "GET /api/system-settings": [403, { error: "forbidden" }],
      [`POST /api/deleted-records/${R1}/restore`]: (request) => {
        const body = request.body as { check?: boolean };
        if (body.check === true) {
          return [
            200,
            {
              recordId: R1,
              version: 4,
              title: entry.title,
              droppedLinks: [{ field: "related", count: 2 }],
              checked: true,
            },
          ];
        }
        restored = true;
        return [
          200,
          {
            recordId: R1,
            version: 4,
            title: entry.title,
            droppedLinks: [{ field: "related", count: 2 }],
          },
        ];
      },
    });
    const user = userEvent.setup();
    renderAt("/deleted-records");
    const row = (await screen.findByText("Invented pewter spoon")).closest("tr");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText(/by Ada Invented/)).toBeTruthy();
    expect(within(row as HTMLElement).getByText("Reason: Entered twice")).toBeTruthy();
    expect(screen.getByText(/can be undone for 30 days/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Restore Invented pewter spoon…" }));
    expect(await screen.findByText(/will be dropped: related \(2\)/)).toBeTruthy();
    // Nothing restored yet: only the check was sent.
    const posts = () => sent.filter((s) => s.method === "POST");
    expect(posts().map((s) => s.body)).toEqual([{ check: true }]);

    await user.click(screen.getByRole("button", { name: "Restore as a draft" }));
    expect(await screen.findByText(/Invented pewter spoon is back, as a draft/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open it" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${R1}`,
    );
    expect(posts().map((s) => s.body)).toEqual([{ check: true }, {}]);
    await waitFor(() => {
      expect(screen.getByText("No deleted records you can restore.")).toBeTruthy();
    });
    // Not a system manager: no days form.
    expect(screen.queryByRole("form", { name: "Days a deletion can be undone" })).toBeNull();
  });

  it("says so when the next ones can't be read (S-1689)", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/deleted-records": [200, { records: [entry], days: 30, next: "older" }],
      "GET /api/deleted-records?before=older": [400, { error: "bad_query" }],
      "GET /api/system-settings": [403, { error: "forbidden" }],
    });
    renderAt("/deleted-records");
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Invented pewter spoon")).toBeTruthy();
  });

  it("says which scans and files went with it, and that they come back (S-929)", async () => {
    const withFiles = { ...entry, scans: 2, files: 3 };
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/deleted-records": [
        200,
        {
          records: [
            withFiles,
            { ...entry, recordId: R2, title: "Invented fork", scans: 0, files: 0 },
          ],
          days: 30,
          next: null,
        },
      ],
      "GET /api/deleted-records?limit=1": [200, { records: [withFiles], days: 30, next: null }],
      "GET /api/system-settings": [403, { error: "forbidden" }],
      [`POST /api/deleted-records/${R1}/restore`]: [
        200,
        {
          recordId: R1,
          version: 4,
          title: entry.title,
          droppedLinks: [],
          scans: 2,
          files: 2,
          missingFiles: ["invented back.tif"],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/deleted-records");
    await screen.findByText("Invented pewter spoon");
    // Only on the one it is true of.
    expect(screen.getAllByText("With 2 scan(s) and 3 file(s)")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Restore Invented pewter spoon…" }));
    expect(await screen.findByText(/2 scan\(s\) and 2 file\(s\) come back with it/)).toBeTruthy();
    expect(screen.getByText(/can't come back.*invented back\.tif/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Restore as a draft" }));
    expect(await screen.findByText(/2 scan\(s\) and 2 file\(s\) came back with it/)).toBeTruthy();
  });

  it("lets a system manager set the days, keeping the other settings", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: true }],
      "GET /api/deleted-records": [200, { records: [], days: 30, next: null }],
      "GET /api/system-settings": [
        200,
        { settings: { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 600 }, version: 2 },
      ],
      "PUT /api/system-settings": [
        200,
        {
          settings: { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 600, deletedRecordDays: 60 },
          version: 3,
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/deleted-records");
    const days = await screen.findByRole("textbox", { name: "Days" });
    await user.clear(days);
    await user.type(days, "60");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      settings: { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 600, deletedRecordDays: 60 },
    });
    expect(put?.headers["if-match"]).toBe('"v2"');
  });

  it("offers a restored asset the files removed before its deletion (S-582)", async () => {
    const asset = { ...entry, title: "Invented glass plate", kind: "digital_asset" };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/deleted-records": [200, { records: [asset], days: 30, next: null }],
      "GET /api/deleted-records?limit=1": [200, { records: [asset], days: 30, next: null }],
      "GET /api/system-settings": [403, { error: "forbidden" }],
      [`POST /api/deleted-records/${R1}/restore`]: [
        200,
        { recordId: R1, version: 4, title: asset.title, droppedLinks: [] },
      ],
      [`GET /api/records/${R1}/returnable-files`]: [
        200,
        {
          files: [
            {
              fileId: "c1111111-1111-4111-8111-111111111111",
              name: "invented plate front.tif",
              size: 10,
              mediaType: "image/tiff",
              removedAt: "2026-12-09T10:00:00.000Z",
            },
            {
              fileId: "c2222222-2222-4222-8222-222222222222",
              name: "invented plate back.tif",
              size: 10,
              mediaType: "image/tiff",
              removedAt: "2026-12-09T09:00:00.000Z",
            },
          ],
        },
      ],
      [`POST /api/records/${R1}/returnable-files`]: [
        200,
        { returned: [{ held: false }], gone: [] },
      ],
    });
    const user = userEvent.setup();
    renderAt("/deleted-records");
    await user.click(await screen.findByRole("button", { name: "Restore Invented glass plate…" }));
    await user.click(await screen.findByRole("button", { name: "Restore as a draft" }));
    await user.click(await screen.findByRole("checkbox", { name: "invented plate back.tif" }));
    await user.click(screen.getByRole("button", { name: "Bring back the ticked files" }));
    expect(await screen.findByText("1 file(s) brought back.")).toBeTruthy();
    const post = sent.find((s) => s.path.endsWith("/returnable-files") && s.method === "POST");
    expect(post?.body).toEqual({ fileIds: ["c1111111-1111-4111-8111-111111111111"] });
    expect(post?.headers["if-match"]).toBe('"v4"');
  });
});
