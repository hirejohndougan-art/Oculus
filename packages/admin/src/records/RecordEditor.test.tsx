// @vitest-environment jsdom
// The record editor (T-046): the form from the template with inherited
// values, the server's dry-run check beside each field, saving with
// If-Match and the 412 conflict with a reload (never overwriting), the
// warning before saving a published record, workflow buttons and Delete only
// where the server says the person may, the history panel only for people
// who may read history (view, compare, restore with confirmMadePublic when
// the server asks), unsaved-changes protection, creating a record, and
// record text shown as text, never as HTML or a link.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseFromMore,
  SITE_1,
  SITE_2,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import {
  A1,
  ALL,
  CATALOGER,
  PARENT_ID,
  READER,
  RECORD_ID,
  TEMPLATES_REPLY,
  TYPES_REPLY,
  VERSIONS_REPLY,
  recordReply,
} from "./records.fixtures";
import { forgetLists } from "./listMemory";
import { recordTabs, tabOfHash, tabOfName } from "./RecordEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;

type Route = Reply | ((sent: Sent) => Reply);

function server(record: Route, routes: Record<string, Route> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/records?limit=25": [200, { records: [], next: null }],
    [`GET ${API}`]: record,
    [`GET ${API}/versions?limit=100`]: [200, VERSIONS_REPLY],
    // The sharing panel's list (T-041e; tested in shares/Shares.test.tsx).
    [`GET ${API}/shares`]: [200, { shares: [] }],
    "POST /api/records/check": [200, { issues: [] }],
    ...routes,
  });
}

/** What deleting the record would take (S-929). */
const QUESTION = {
  seen: "seen-1",
  canKeep: true,
  version: 3,
  scanCount: 2,
  fileCount: 3,
  hiddenScans: 0,
  scans: [
    {
      id: "a9290000-0000-4000-8000-000000000001",
      title: "Invented front",
      state: "draft",
      files: [
        { id: "f1", name: "front.jpg", size: 1536, mediaType: "image/jpeg" },
        { id: "f2", name: "detail.tif", size: 10, mediaType: "image/tiff" },
      ],
    },
    {
      id: "a9290000-0000-4000-8000-000000000002",
      title: "Invented back",
      state: "draft",
      files: [{ id: "f3", name: "back.tif", size: 10, mediaType: "image/tiff" }],
    },
  ],
  files: [],
};

async function opened() {
  return screen.findByRole("heading", { level: 1, name: "An invented lantern" });
}

describe("the missing flag (S-501)", () => {
  it("says when the latest inventory found the record missing, linking to it", async () => {
    const inventory = "c1111111-1111-4111-8111-111111111111";
    server([200, recordReply()], {
      [`GET /api/missing-records?record=${RECORD_ID}`]: [
        200,
        {
          missing: [
            {
              recordId: RECORD_ID,
              title: "An invented lantern",
              siteId: SITE_1,
              inventoryId: inventory,
              inventoryName: "Invented Room A",
              since: "2026-12-15T11:00:00.000Z",
              expectedLabel: "Invented shelf 2",
            },
          ],
        },
      ],
    });
    renderAt(PATH);
    await opened();
    expect(
      await screen.findByText(/Missing since 2026-12-15, found missing by the inventory check/),
    ).toBeTruthy();
    expect(screen.getByText(/It should be in Invented shelf 2\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invented Room A" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/inventories/${inventory}`,
    );
  });

  const flagUrl = `GET /api/missing-records?record=${RECORD_ID}`;
  const marked = {
    recordId: RECORD_ID,
    title: "An invented lantern",
    siteId: SITE_1,
    inventoryId: null,
    inventoryName: null,
    incidentId: null,
    markedBy: "Ada Invented",
    note: "Not on its hook",
    since: "2026-12-15T18:00:00.000Z",
    expectedLabel: null,
  };

  it("is set from More, once asked, with a note (S-3210)", async () => {
    const sent = server([200, recordReply()], {
      [flagUrl]: [200, { missing: [], mayMark: true }],
      "POST /api/missing-records": [200, { missing: [marked], mayMark: true }],
    });
    renderAt(PATH);
    await opened();
    await chooseFromMore("Mark as missing");
    await screen.findByRole("heading", { name: "Mark this item as missing?" });
    expect(sent.some((s) => s.method === "POST" && s.path === "/api/missing-records")).toBe(false);
    await userEvent.type(screen.getByRole("textbox", { name: /What happened/ }), "Not on its hook");
    await userEvent.click(screen.getByRole("button", { name: "Mark as missing" }));
    await screen.findByText(/marked missing by Ada Invented/);
    expect(screen.getByText(/Note: Not on its hook/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/missing-records");
    expect(post?.body).toEqual({ recordId: RECORD_ID, missing: true, note: "Not on its hook" });
  });

  it("is cleared with Found it, and names the incident that set it (S-3210)", async () => {
    const incidentId = "d1111111-1111-4111-8111-111111111111";
    const sent = server([200, recordReply()], {
      [flagUrl]: [200, { missing: [{ ...marked, incidentId }], mayMark: true }],
      "POST /api/missing-records": [200, { missing: [], mayMark: true }],
    });
    renderAt(PATH);
    await opened();
    const link = await screen.findByRole("link", { name: "a damage and loss incident" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/incidents/${incidentId}`);
    await userEvent.click(screen.getByRole("button", { name: "Found it" }));
    await waitFor(() => {
      expect(screen.queryByText(/Missing since/)).toBeNull();
    });
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/missing-records");
    expect(post?.body).toEqual({ recordId: RECORD_ID, missing: false });
  });

  it("says why when the server refuses, and shows what is so now (S-3210)", async () => {
    server([200, recordReply()], {
      [flagUrl]: [200, { missing: [marked], mayMark: true }],
      "POST /api/missing-records": [
        422,
        {
          error: "invalid",
          issues: [{ path: ["missing"], code: "not_missing", message: "It isn't marked missing." }],
        },
      ],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(await screen.findByRole("button", { name: "Found it" }));
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
  });

  it("offers neither button to someone who may not (S-3210)", async () => {
    server([200, recordReply()], { [flagUrl]: [200, { missing: [marked], mayMark: false }] });
    renderAt(PATH);
    await opened();
    await screen.findByText(/marked missing by Ada Invented/);
    expect(screen.queryByRole("button", { name: "Found it" })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "More" }));
    await screen.findByRole("menuitem", { name: "Print this record" });
    expect(screen.queryByRole("menuitem", { name: "Mark as missing" })).toBeNull();
  });

  it("shows nothing when the record isn't missing or the read fails", async () => {
    server([200, recordReply()]);
    renderAt(PATH);
    await opened();
    expect(screen.queryByText(/Missing since/)).toBeNull();
  });
});

describe("the record editor's form", () => {
  it("is built from the template, with help, staff marks and inherited values", async () => {
    server([
      200,
      recordReply({
        inherited: [{ key: "provenance", value: "Given by an invented family.", from: PARENT_ID }],
      }),
    ]);
    const { container } = renderAt(PATH);
    await opened();
    const note = screen.getByLabelText(/^Note \(required\)/);
    expect((note as HTMLInputElement).value).toBe("Tin.");
    expect(screen.getByText("What it is.")).toBeTruthy();
    expect(screen.getByText("Staff only")).toBeTruthy();
    expect(screen.getByText(/Given by an invented family\./).textContent).toMatch(
      /^Inherited from the unit above/,
    );
    expect(screen.getByRole("link", { name: "the unit above" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${PARENT_ID}`,
    );
    // A stored javascript: address stays text in its field: no link is made from it.
    expect(
      [...container.querySelectorAll("a")].some((a) =>
        (a.getAttribute("href") ?? "").toLowerCase().includes("javascript"),
      ),
    ).toBe(false);
    expect(screen.getByDisplayValue("javascript:alert(1)")).toBeTruthy();
    // No status move but the editor's own: a cataloger sends for review.
    expect(screen.getByRole("button", { name: "Send for review" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete this record" })).toBeNull();
  });

  it("shows a title with markup as text", async () => {
    server([200, recordReply({ record: { title: "<img src=x onerror=alert(1)>" } })]);
    const { container } = renderAt(PATH);
    expect(
      await screen.findByRole("heading", { level: 1, name: "<img src=x onerror=alert(1)>" }),
    ).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  it("checks a field with the server when it loses focus and shows the problem beside it", async () => {
    const sent = server([200, recordReply()], {
      "POST /api/records/check": [
        200,
        {
          issues: [
            { path: ["fields", "note"], code: "required", message: "Note is required." },
            { path: ["fields", "shelf"], code: "too_long", message: "Shelf is too long." },
          ],
        },
      ],
    });
    renderAt(PATH);
    await opened();
    const note = screen.getByLabelText(/^Note \(required\)/);
    await userEvent.clear(note);
    await userEvent.tab();
    expect(await screen.findByText("Note is required.")).toBeTruthy();
    expect(note.getAttribute("aria-invalid")).toBe("true");
    // Only touched fields show their problems until a save is tried.
    expect(screen.queryByText("Shelf is too long.")).toBeNull();
    const check = sent.find((s) => s.path === "/api/records/check");
    expect(check?.body).toMatchObject({ recordId: RECORD_ID, record: { kind: "object" } });
    expect(check?.headers["x-oculus-csrf"]).toBe("f".repeat(43));
    // Not saved while the check finds problems.
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Not saved yet/)).toBeTruthy();
    expect(screen.getByText("Shelf is too long.")).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });

  it("saves with If-Match and the whole draft", async () => {
    let version = 3;
    const sent = server(() => [200, recordReply({ version })], {
      [`PUT ${API}`]: () => {
        version = 4;
        return [200, { record: {}, version: 4, changed: true }];
      },
    });
    renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "Invented shelf 4");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(put?.body).toEqual({
      record: {
        kind: "object",
        title: "An invented lantern",
        templateKey: "t-object",
        fields: {
          note: "Tin.",
          shelf: "Invented shelf 4",
          links: [{ url: "javascript:alert(1)", label: "Bad link" }],
        },
      },
    });
    await screen.findByText(/Version 4/);
  });

  it("on a 412 says someone else changed it, overwrites nothing, and reloads on request", async () => {
    let version = 3;
    const sent = server(
      () => [
        200,
        recordReply({
          version,
          record: { title: version === 3 ? "An invented lantern" : "Changed elsewhere" },
        }),
      ],
      {
        [`PUT ${API}`]: [
          412,
          {
            error: "version_conflict",
            issues: [{ path: [], code: "version_conflict", message: "Changed." }],
            conflict: {
              expectedVersion: 3,
              currentVersion: 4,
              differences: [
                { name: "fields.note", change: "changed" },
                { name: "identifiers.object_number", change: "changed" },
              ],
            },
          },
        ],
      },
    );
    renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "Mine");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const alert = await screen.findByText(/Someone else changed this record since you opened it/);
    expect(alert.textContent).toContain("Note");
    expect(alert.textContent).toContain("ID numbers (object_number)");
    expect(alert.textContent).toContain("Nothing was overwritten");
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
    // My text is still on screen.
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("Mine");
    version = 4;
    await userEvent.click(screen.getByRole("button", { name: "Reload the latest version" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Changed elsewhere" }),
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("");
  });

  it("keeps typed edits when the connection comes back (no refetch under the form)", async () => {
    let version = 3;
    const sent = server(() => [200, recordReply({ version })]);
    renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "Typed offline");
    version = 4;
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sent.filter((s) => s.path === API)).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("Typed offline");
  });

  it("says before saving that a published record's changes go live at once", async () => {
    server([200, recordReply({ state: "published", can: CATALOGER })]);
    renderAt(PATH);
    await opened();
    expect(
      screen.getByText(
        /This record is published\. When you save, your changes appear on the public site straight away\./,
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save and update the public site" })).toBeTruthy();
    // A cataloger can't unpublish.
    expect(screen.queryByRole("button", { name: "Unpublish" })).toBeNull();
  });

  it("is read-only for people who may not edit, with no history panel", async () => {
    server([200, recordReply({ can: READER })]);
    renderAt(PATH);
    await opened();
    expect(screen.getByText(/Your role doesn't include editing it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "History" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send for review" })).toBeNull();
    expect(screen.getByLabelText(/^Note/).hasAttribute("readonly")).toBe(true);
  });
});

/** The question before an imported staff-only unit is published (S-096b). */
const ASK_STAFF_ONLY = "Publish a unit that was marked staff-only?";

describe("printing from the record screen (S-930)", () => {
  it("is in More at the top, above the tabs and the form, on every tab", async () => {
    server([200, recordReply()]);
    renderAt(`${PATH}?tab=history`);
    const title = await opened();
    const more = await screen.findByRole("button", { name: "More" });
    const tabs = screen.getByRole("tablist");
    const follows = (a: Element, b: Element) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(title, more)).toBe(true);
    expect(follows(more, tabs)).toBe(true);
    expect(more.closest("[hidden]")).toBeNull();
    await chooseFromMore("Print this record");
    // Its choices as they were.
    expect(await screen.findByRole("button", { name: /Layout/ })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: /Include staff details/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download the PDF" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Close printing" }));
    expect(screen.queryByRole("button", { name: "Download the PDF" })).toBeNull();
  });

  it("isn't there for a record not saved yet", async () => {
    server([200, recordReply()]);
    renderAt(`/sites/${SITE_1}/records/new`);
    await userEvent.click(await screen.findByRole("button", { name: /Kind of record/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Object" }));
    await userEvent.click(screen.getByRole("button", { name: "Start cataloging" }));
    await screen.findByRole("heading", { level: 1, name: "New record" });
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });
});

describe("workflow and delete", () => {
  it("publishes with If-Match and shows why it can't when the server refuses", async () => {
    const sent = server([200, recordReply({ can: ALL })], {
      [`POST ${API}/publish`]: [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["rights"], code: "rights_missing", message: "Choose a rights statement." },
          ],
        },
      ],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Can't publish yet:")).toBeTruthy();
    expect(screen.getByText("Choose a rights statement.")).toBeTruthy();
    const post = sent.find((s) => s.path === `${API}/publish`);
    expect(post?.headers["if-match"]).toBe('"v3"');
  });

  // S-096b (D-188): an imported unit its finding aid marked staff-only.
  it("says a unit was marked staff-only and asks before publishing it, sending the confirmation only then", async () => {
    const sent = server(
      [200, { ...recordReply({ can: ALL }), staffOnlyImport: { unit: true, above: false } }],
      { [`POST ${API}/publish`]: [200, {}] },
    );
    renderAt(PATH);
    await opened();
    expect(
      screen.getByText(
        /The finding aid this unit was imported from marked it staff-only\..*You will be asked to confirm that you have read it when you publish it\./,
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    // Nothing is sent until the person confirms; saying no sends nothing.
    const asked = await screen.findByRole("region", { name: ASK_STAFF_ONLY });
    expect(sent.some((s) => s.path === `${API}/publish`)).toBe(false);
    await userEvent.click(within(asked).getByRole("button", { name: "Don't publish" }));
    expect(screen.queryByRole("region", { name: ASK_STAFF_ONLY })).toBeNull();
    expect(sent.some((s) => s.path === `${API}/publish`)).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await userEvent.click(
      within(await screen.findByRole("region", { name: ASK_STAFF_ONLY })).getByRole("button", {
        name: "I have read it. Publish",
      }),
    );
    expect(await screen.findByText("Published. It is on the public site now.")).toBeTruthy();
    const posts = sent.filter((s) => s.path === `${API}/publish`);
    expect(posts.map((s) => s.body)).toEqual([{ confirmStaffOnlyRead: true }]);
    expect(posts[0]?.headers["if-match"]).toBe('"v3"');
  });

  it("says a record is published once its new version is on the screen, so a field opened then stays open", async () => {
    const done = "Published. It is on the public site now.";
    let version = 3;
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server([200, recordReply({ can: ALL })], {
      [`POST ${API}/publish`]: () => {
        version = 4;
        return [200, { version: 4 }];
      },
      [`GET ${API}`]: () => [200, recordReply({ can: ALL, version })],
    });
    // The read after publishing takes a while.
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (input === API && version === 4) await waiting;
      return real(input, init);
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(version).toBe(4);
    expect(screen.queryByText(done)).toBeNull();
    release();
    expect(await screen.findByText(done)).toBeTruthy();
  });

  it("asks too when only the server knows the unit is marked, and sends no confirmation for other records", async () => {
    let confirmed = false;
    const sent = server([200, recordReply({ can: ALL })], {
      [`POST ${API}/publish`]: (s) => {
        confirmed = (s.body as { confirmStaffOnlyRead?: boolean }).confirmStaffOnlyRead === true;
        return confirmed ? [200, {}] : [409, { error: "staff_only_unconfirmed", issues: [] }];
      },
    });
    renderAt(PATH);
    await opened();
    expect(screen.queryByText(/marked it staff-only/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await userEvent.click(
      within(await screen.findByRole("region", { name: ASK_STAFF_ONLY })).getByRole("button", {
        name: "I have read it. Publish",
      }),
    );
    expect(await screen.findByText("Published. It is on the public site now.")).toBeTruthy();
    expect(sent.filter((s) => s.path === `${API}/publish`).map((s) => s.body)).toEqual([
      {},
      { confirmStaffOnlyRead: true },
    ]);
  });

  // T-141e2 (D-522): a recording without captions is a warning to confirm, never a block.
  it("asks before publishing a record whose recording has no captions, and publishes when confirmed", async () => {
    const sent = server([200, recordReply({ can: ALL })], {
      [`POST ${API}/publish`]: (s) =>
        (s.body as { confirm?: boolean }).confirm === true
          ? [200, {}]
          : [
              409,
              {
                error: "confirmation_required",
                issues: [
                  {
                    path: ["files", "f1"],
                    code: "confirmation_required",
                    message: 'The recording "interview.mp3" has no captions.',
                  },
                ],
              },
            ],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    const asked = await screen.findByRole("region", { name: "Publish without captions?" });
    expect(within(asked).getByText('The recording "interview.mp3" has no captions.')).toBeTruthy();
    await userEvent.click(within(asked).getByRole("button", { name: "Don't publish yet" }));
    expect(screen.queryByRole("region", { name: "Publish without captions?" })).toBeNull();
    expect(sent.filter((s) => s.path === `${API}/publish`)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await userEvent.click(
      within(await screen.findByRole("region", { name: "Publish without captions?" })).getByRole(
        "button",
        { name: "Publish anyway" },
      ),
    );
    expect(await screen.findByText("Published. It is on the public site now.")).toBeTruthy();
    expect(sent.filter((s) => s.path === `${API}/publish`).map((s) => s.body)).toEqual([
      {},
      {},
      { confirm: true },
    ]);
  });

  it("tells someone who can't publish, and a unit under a marked one, why it can't be published yet", async () => {
    server([
      200,
      { ...recordReply({ can: CATALOGER }), staffOnlyImport: { unit: true, above: false } },
    ]);
    renderAt(PATH);
    await opened();
    expect(
      screen.getByText(/Someone who may publish has to confirm that they have read it first\./),
    ).toBeTruthy();
    cleanup();
    server([200, { ...recordReply({ can: ALL }), staffOnlyImport: { unit: true, above: true } }]);
    renderAt(PATH);
    await opened();
    expect(
      screen.getByText(
        /A unit above this one was marked staff-only .* nobody has confirmed reading it yet\./,
      ),
    ).toBeTruthy();
  });

  it("says when the template has no Dublin Core mapping, so no public site shows the record (T-050e)", async () => {
    const sent = server([200, recordReply({ can: ALL })], {
      "GET /api/templates/t-object/dublin-core": [
        200,
        { key: "t-object", version: 0, mapping: null },
      ],
      [`POST ${API}/publish`]: [200, {}],
    });
    renderAt(PATH);
    await opened();
    expect(
      await screen.findByText(/If you publish this record, no public site will show it yet/),
    ).toBeTruthy();
    const read = sent.find((s) => s.path === "/api/templates/t-object/dublin-core");
    expect(read?.headers["x-oculus-site"]).toBe(SITE_1);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(
      await screen.findByText(
        "Published, but no public site shows it yet: its template has no Dublin Core mapping that fits it.",
      ),
    ).toBeTruthy();
  });

  it("says nothing about the mapping when the template has one, or for people who can't publish", async () => {
    server([200, recordReply({ can: ALL })], {
      "GET /api/templates/t-object/dublin-core": [
        200,
        {
          key: "t-object",
          version: 1,
          mapping: { entries: [{ field: "note", term: "description" }] },
        },
      ],
    });
    renderAt(PATH);
    await opened();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
    });
    expect(screen.queryByText(/no Dublin Core mapping/)).toBeNull();
    cleanup();
    server([200, recordReply({ can: CATALOGER })], {
      "GET /api/templates/t-object/dublin-core": [
        200,
        { key: "t-object", version: 0, mapping: null },
      ],
    });
    renderAt(PATH);
    await opened();
    expect(screen.queryByText(/no Dublin Core mapping/)).toBeNull();
  });

  it("warns too when the mapping names a field that is now staff only", async () => {
    server([200, recordReply({ state: "published", can: ALL })], {
      "GET /api/templates/t-object/dublin-core": [
        200,
        {
          key: "t-object",
          version: 4,
          mapping: { entries: [{ field: "shelf", term: "spatial" }] },
        },
      ],
    });
    renderAt(PATH);
    await opened();
    expect(
      await screen.findByText(/This record is published, but no public site shows it yet/),
    ).toBeTruthy();
  });

  it("tells the people who can see it that a published record isn't shown without a mapping", async () => {
    server([200, recordReply({ state: "published", can: CATALOGER })], {
      "GET /api/templates/t-object/dublin-core": [
        200,
        { key: "t-object", version: 0, mapping: null },
      ],
    });
    renderAt(PATH);
    await opened();
    expect(
      await screen.findByText(/This record is published, but no public site shows it yet/),
    ).toBeTruthy();
  });

  it("waits for unsaved changes before a status change", async () => {
    server([200, recordReply({ can: ALL })]);
    renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "x");
    expect(screen.getByRole("button", { name: "Publish" }).hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByText(/Save or discard your changes before changing the status/),
    ).toBeTruthy();
  });

  it("deletes only for people who may, after asking, with If-Match", async () => {
    const sent = server([200, recordReply({ can: ALL })], {
      [`GET ${API}/deletion`]: [200, { ...QUESTION, scanCount: 0, fileCount: 0, scans: [] }],
      [`DELETE ${API}`]: [200, { version: 4 }],
    });
    const { router } = renderAt(PATH);
    await opened();
    await chooseFromMore("Delete this record");
    const dialog = await screen.findByRole("region", { name: "Delete this record?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete the record" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
    });
    expect(await screen.findByText("The record was deleted.")).toBeTruthy();
    const sentDelete = sent.find((s) => s.method === "DELETE");
    expect(sentDelete?.headers["if-match"]).toBe('"v3"');
    expect(sentDelete?.body).toBeUndefined();
  });

  const USED = {
    uses: [
      {
        recordId: "x",
        siteId: SITE_1,
        siteName: "Invented archive site",
        kind: "page",
        id: "p1",
        name: "The depot",
        live: true,
        exhibit: { id: "e1", name: "Railroads" },
      },
      {
        recordId: "x",
        siteId: "another",
        siteName: "Invented library",
        kind: "page",
        id: "p2",
        name: "New things",
        live: false,
      },
    ],
    unnamed: [{ recordId: "x", count: 2 }],
  };

  it("says which pages and exhibits use it before unpublishing it (T-207i)", async () => {
    const sent = server([200, recordReply({ state: "published", can: ALL })], {
      [`GET ${API}/page-uses`]: [200, USED],
      [`POST ${API}/withdraw`]: [200, { state: "withdrawn", version: 4 }],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Unpublish" }));
    const name = "Unpublish it? It is used on your sites";
    const asked = await screen.findByRole("region", { name });
    expect(
      within(asked)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      'The page "The depot" of the exhibit "Railroads"',
      'The page "New things" (not published yet), on Invented library',
    ]);
    expect(asked.textContent).toContain("2 pages not published yet, on a site you don't manage");
    await userEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
    expect(sent.some((s) => s.path.endsWith("/withdraw"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Unpublish" }));
    const again = await screen.findByRole("region", { name });
    await userEvent.click(within(again).getByRole("button", { name: "Unpublish it" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.path.endsWith("/withdraw"))).toHaveLength(1);
    });
  });

  it("unpublishes one used nowhere at once, and says the uses before a deletion (T-207i)", async () => {
    const sent = server([200, recordReply({ state: "published", can: ALL })], {
      [`GET ${API}/page-uses`]: [200, { uses: [], unnamed: [] }],
      [`POST ${API}/withdraw`]: [200, { state: "withdrawn", version: 4 }],
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Unpublish" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.path.endsWith("/withdraw"))).toHaveLength(1);
    });
    cleanup();
    server([200, recordReply({ can: ALL })], {
      [`GET ${API}/page-uses`]: [200, USED],
      [`GET ${API}/deletion`]: [200, { ...QUESTION, scanCount: 0, fileCount: 0, scans: [] }],
    });
    renderAt(PATH);
    await opened();
    await chooseFromMore("Delete this record");
    const dialog = await screen.findByRole("region", { name: "Delete this record?" });
    expect(dialog.textContent).toContain('The page "The depot" of the exhibit "Railroads"');
  });

  /** Opens the question about the record's files (S-929). */
  async function askedAboutFiles() {
    await opened();
    await chooseFromMore("Delete this record");
    return screen.findByRole("region", { name: "Delete its files too?" });
  }

  it("says how many scans and files it has and which, and picks no answer (S-929)", async () => {
    const sent = server([200, recordReply({ can: ALL })], {
      [`GET ${API}/deletion`]: [200, { ...QUESTION, hiddenScans: 1, scanCount: 4 }],
    });
    renderAt(PATH);
    const asked = await askedAboutFiles();
    expect(asked.textContent).toMatch(/4 scan\(s\) or recording\(s\), with 3 file\(s\)/);
    expect(within(asked).getByText("Invented front")).toBeTruthy();
    expect(asked.textContent).toMatch(/front\.jpg \(1\.5 KB\), detail\.tif/);
    expect(asked.textContent).toMatch(/And 1 more\./);
    expect(asked.textContent).toMatch(/1 of them are ones you can't see/);
    expect(
      within(asked)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Delete the files too", "Keep the files", "Cancel"]);
    expect(within(asked).queryByRole("radio")).toBeNull();
    expect(document.activeElement).toBe(asked);
    await userEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: "Delete its files too?" })).toBeNull();
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
  });

  it("sends each answer with what was shown, and says what happened", async () => {
    for (const [button, files, reply, notice] of [
      [
        "Delete the files too",
        "delete",
        { version: 4, deletedScans: [{}, {}], deletedFiles: 3 },
        /deleted with its 2 scan\(s\) and 3 file\(s\)/,
      ],
      ["Keep the files", "keep", { version: 4, keptScans: [{}, {}] }, /2 scan\(s\) stayed/],
    ] as const) {
      const sent = server([200, recordReply({ can: ALL })], {
        [`GET ${API}/deletion`]: [200, QUESTION],
        [`DELETE ${API}`]: [200, reply],
      });
      renderAt(PATH);
      const asked = await askedAboutFiles();
      await userEvent.click(within(asked).getByRole("button", { name: button }));
      expect(await screen.findByText(notice)).toBeTruthy();
      expect(sent.find((s) => s.method === "DELETE")?.body).toEqual({ files, seen: "seen-1" });
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("asks again when its scans changed meanwhile, and says which scan can't go", async () => {
    let asks = 0;
    let tries = 0;
    const sent = server([200, recordReply({ can: ALL })], {
      [`GET ${API}/deletion`]: () => {
        asks += 1;
        return [200, { ...QUESTION, seen: `seen-${String(asks)}` }];
      },
      [`DELETE ${API}`]: () => {
        tries += 1;
        return tries === 1
          ? [409, { error: "files_changed", issues: [] }]
          : [
              422,
              {
                error: "invalid",
                issues: [
                  {
                    path: ["scans", PARENT_ID],
                    code: "published",
                    message: "Scan “Invented front”: This record is published.",
                  },
                ],
              },
            ];
      },
    });
    renderAt(PATH);
    const asked = await askedAboutFiles();
    await userEvent.click(within(asked).getByRole("button", { name: "Delete the files too" }));
    expect(await screen.findByText(/changed while you were deciding/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Delete the files too" }));
    expect(await screen.findByText(/Scan “Invented front”: This record is published/)).toBeTruthy();
    expect(sent.filter((s) => s.method === "DELETE").map((s) => s.body)).toEqual([
      { files: "delete", seen: "seen-1" },
      { files: "delete", seen: "seen-2" },
    ]);
  });

  it("keeps the answer while it asks about ID numbers", async () => {
    let tries = 0;
    const sent = server([200, recordReply({ can: ALL })], {
      [`GET ${API}/deletion`]: [200, QUESTION],
      [`DELETE ${API}`]: () => {
        tries += 1;
        return tries === 1
          ? [
              422,
              {
                error: "invalid",
                issues: [{ path: ["scans", PARENT_ID], code: "holds_identifiers", message: "x" }],
              },
            ]
          : [200, { version: 4, deletedScans: [{}, {}], deletedFiles: 3 }];
      },
    });
    renderAt(PATH);
    const asked = await askedAboutFiles();
    await userEvent.click(within(asked).getByRole("button", { name: "Delete the files too" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete it and its numbers" }));
    expect(await screen.findByText(/deleted with its 2 scan/)).toBeTruthy();
    expect(sent.filter((s) => s.method === "DELETE").at(-1)?.body).toEqual({
      dropNumbers: true,
      files: "delete",
      seen: "seen-1",
    });
  });

  it("offers no keeping for a scan's own files", async () => {
    server([200, recordReply({ can: ALL })], {
      [`GET ${API}/deletion`]: [
        200,
        {
          ...QUESTION,
          canKeep: false,
          scanCount: 0,
          fileCount: 1,
          scans: [],
          files: QUESTION.scans[1]?.files,
        },
      ],
    });
    renderAt(PATH);
    const asked = await askedAboutFiles();
    expect(asked.textContent).toMatch(/holds 1 file\(s\)/);
    expect(within(asked).queryByRole("button", { name: "Keep the files" })).toBeNull();
  });
});

describe("the history panel", () => {
  it("lists versions newest first, shows one and compares two", async () => {
    server([200, recordReply({ can: CATALOGER })], {
      [`GET ${API}/versions/1`]: [
        200,
        {
          version: {
            version: 1,
            record: { title: "First title", fields: { note: "<b>Old</b>" } },
          },
        },
      ],
      [`GET ${API}/compare?from=1&to=3`]: [
        200,
        {
          from: 1,
          to: 3,
          differences: [{ name: "fields.note", change: "changed", before: "Old", after: "Tin." }],
        },
      ],
    });
    const { container } = renderAt(`${PATH}?tab=history`);
    await opened();
    const list = await screen.findByRole("list", { name: "Versions, newest first" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("Version 3 (current): Sent for review");
    expect(items[2]?.textContent).toContain("You");
    expect(items[0]?.textContent).toContain("Someone else");
    // A change of numbers is named by its identifier type (S-061).
    expect(items[1]?.textContent).toContain("Changed: Note, ID numbers (object_number)");
    await userEvent.click(screen.getByRole("button", { name: "View version 1" }));
    expect(await screen.findByText("<b>Old</b>")).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /From version/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Version 1" }));
    await userEvent.click(screen.getByRole("button", { name: /To version/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Version 3" }));
    await userEvent.click(screen.getByRole("button", { name: "Compare" }));
    const table = await screen.findByRole("table", { name: "From version 1 to version 3" });
    expect(within(table).getByText("Note")).toBeTruthy();
    expect(within(table).getByText("Old")).toBeTruthy();
  });

  it("restores after asking, and again with confirmMadePublic when the server asks", async () => {
    let restored = false;
    const sent = server(() => [200, recordReply({ can: CATALOGER, version: restored ? 4 : 3 })], {
      [`POST ${API}/versions/1/restore`]: (s) => {
        const body = s.body as { confirmMadePublic?: string[] };
        if (body.confirmMadePublic === undefined) {
          return [
            422,
            {
              error: "invalid",
              issues: [
                {
                  path: ["fields", "note"],
                  code: "public_field_restored",
                  message: "Note is public now.",
                },
              ],
            },
          ];
        }
        restored = true;
        return [200, { record: {}, version: 4 }];
      },
    });
    renderAt(`${PATH}?tab=history`);
    await opened();
    await userEvent.click(await screen.findByRole("button", { name: "Restore version 1" }));
    const ask = await screen.findByRole("region", { name: "Restore version 1?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Restore this version" }));
    const again = await screen.findByRole("region", { name: "Public values would change" });
    expect(within(again).getByRole("listitem").textContent).toBe("Note");
    await userEvent.click(
      within(again).getByRole("button", { name: "Restore and confirm these values" }),
    );
    expect(await screen.findByText("Restored. The record is now at version 4.")).toBeTruthy();
    const restores = sent.filter((s) => s.path === `${API}/versions/1/restore`);
    expect(restores.map((s) => s.body)).toEqual([{}, { confirmMadePublic: ["note"] }]);
    expect(restores.every((s) => s.headers["if-match"] === '"v3"')).toBe(true);
  });

  it("sends a restore for approval when changes of the record are reviewed first (S-1685)", async () => {
    const sent = server(() => [200, recordReply({ can: CATALOGER, version: 3 })], {
      [`POST ${API}/versions/1/restore`]: [
        409,
        {
          error: "review_required",
          issues: [{ path: ["recordId"], code: "review_required", message: "Propose it." }],
        },
      ],
      [`POST ${API}/versions/1/restore-proposals`]: [201, { change: { id: "c1" } }],
    });
    renderAt(`${PATH}?tab=history`);
    await opened();
    await userEvent.click(await screen.findByRole("button", { name: "Restore version 1" }));
    const ask = await screen.findByRole("region", { name: "Restore version 1?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Restore this version" }));
    expect(await screen.findByText(/^Restoring version 1 was sent for approval\./)).toBeTruthy();
    const proposed = sent.find((s) => s.path === `${API}/versions/1/restore-proposals`);
    expect(proposed?.headers["if-match"]).toBe('"v3"');
    expect(screen.queryByText(/The record is now at version/)).toBeNull();
  });

  it("shows the newest of a long history first, and the earlier ones when asked (S-1684)", async () => {
    // As the server lists them: oldest first, a hundred at a time.
    const page = (after: number) => ({
      versions: Array.from({ length: Math.min(100, 205 - after) }, (_, i) => ({
        version: after + 1 + i,
        action: "updated",
        actor: "user:someone",
        recordedAt: "2026-12-02T09:00:00.000Z",
        changedFields: [],
      })),
      next: after + 100 < 205 ? after + 100 : null,
    });
    server(() => [200, recordReply({ can: CATALOGER, version: 205 })], {
      [`GET ${API}/versions?limit=100`]: [200, page(0)],
      [`GET ${API}/versions?limit=100&after=5`]: [200, page(5)],
      [`GET ${API}/versions?limit=100&after=105`]: [200, page(105)],
    });
    renderAt(`${PATH}?tab=history`);
    await opened();
    const list = await screen.findByRole("list", { name: "Versions, newest first" });
    const shown = () =>
      within(list)
        .getAllByRole("listitem")
        .map((li) => Number(/Version (\d+)/.exec(li.textContent)?.[1]));
    expect(shown().slice(0, 2)).toEqual([205, 204]);
    expect(shown()).toHaveLength(100);
    await userEvent.click(screen.getByRole("button", { name: "Show earlier versions" }));
    await waitFor(() => {
      expect(shown()).toHaveLength(200);
    });
    await userEvent.click(screen.getByRole("button", { name: "Show earlier versions" }));
    await waitFor(() => {
      expect(shown()).toEqual(Array.from({ length: 205 }, (_, i) => 205 - i));
    });
    expect(screen.queryByRole("button", { name: "Show earlier versions" })).toBeNull();
  });
});

/** The editor's own link back to the list. */
function backLink(): HTMLElement {
  const [link] = screen.getAllByRole("link", { name: "Back to Item records" });
  if (link === undefined) throw new Error("no link back to the list");
  return link;
}

describe("leaving and creating", () => {
  it("asks before leaving with unsaved changes", async () => {
    server([200, recordReply()]);
    const { router } = renderAt(PATH);
    await opened();
    await userEvent.type(screen.getByLabelText(/^Shelf/), "Unsaved");
    await userEvent.click(backLink());
    const dialog = await screen.findByRole("region", { name: "Leave without saving?" });
    // Focus moves to the question, so it is announced.
    expect(document.activeElement).toBe(dialog);
    await userEvent.click(within(dialog).getByRole("button", { name: "Stay on this record" }));
    expect(router.state.location.pathname).toBe(PATH);
    expect(screen.getByLabelText<HTMLInputElement>(/^Shelf/).value).toBe("Unsaved");
    await userEvent.click(backLink());
    await userEvent.click(
      within(await screen.findByRole("region", { name: "Leave without saving?" })).getByRole(
        "button",
        {
          name: "Leave and discard my changes",
        },
      ),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}`);
    });
  });

  it("says when a record is missing or out of sight", async () => {
    server([404, { error: "not_found" }]);
    renderAt(PATH);
    expect(await screen.findByRole("heading", { level: 1, name: "Record not found" })).toBeTruthy();
  });

  it("answers an address that isn't a record ID without asking the server", async () => {
    const sent = server([200, recordReply()]);
    renderAt(`/sites/${SITE_1}/records/not-an-id`);
    expect(await screen.findByRole("heading", { level: 1, name: "Record not found" })).toBeTruthy();
    expect(sent.some((s) => s.path.includes("not-an-id"))).toBe(false);
  });

  it("starts a record of a kind with no record type on the kind's template", async () => {
    server([200, recordReply()], { "GET /api/record-types": [200, { recordTypes: [] }] });
    renderAt(`/sites/${SITE_1}/records/new`);
    await userEvent.click(await screen.findByRole("button", { name: /Kind of record/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Object" }));
    await userEvent.click(screen.getByRole("button", { name: "Start cataloging" }));
    expect(await screen.findByRole("heading", { level: 1, name: "New record" })).toBeTruthy();
    expect(screen.getByLabelText(/^Note \(required\)/)).toBeTruthy();
  });

  it("makes a new record in the working site and opens it", async () => {
    const NEW_ID = "33333333-3333-4333-8333-333333333333";
    const sent = server([200, recordReply()], {
      "POST /api/records": [201, { record: { id: NEW_ID }, version: 1 }],
      [`GET /api/records/${NEW_ID}`]: [
        200,
        recordReply({ record: { id: NEW_ID, title: "A new lantern" }, version: 1 }),
      ],
      [`GET /api/records/${NEW_ID}/versions?limit=100`]: [200, VERSIONS_REPLY],
    });
    const { router } = renderAt(`/sites/${SITE_1}/records/new`);
    expect(await screen.findByRole("heading", { level: 1, name: "Catalog an item" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Kind of record/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Object" }));
    await userEvent.click(screen.getByRole("button", { name: /Record type/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Lantern" }));
    await userEvent.click(screen.getByRole("button", { name: "Start cataloging" }));
    await userEvent.type(await screen.findByLabelText(/^Title/), "A new lantern");
    await userEvent.type(screen.getByLabelText(/^Note/), "Brass.");
    await userEvent.click(screen.getByRole("button", { name: "Save as a draft" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/${NEW_ID}`);
    });
    expect(await screen.findByText("Saved as a draft.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(post?.body).toEqual({
      record: {
        kind: "object",
        title: "A new lantern",
        templateKey: "t-object",
        recordTypeKey: "lantern",
        fields: { note: "Brass." },
      },
    });
  });
});

describe("a record that lives on another site (S-242)", () => {
  it("says so, and opens it there when the person works on that site", async () => {
    const A2 = { ...A1, siteId: SITE_2, siteName: "Invented second site" };
    server([200, recordReply({ record: { siteId: SITE_2 } })], {
      "GET /api/me": [200, me([A1, A2])],
    });
    renderAt(PATH);
    await opened();
    expect(await screen.findByText(/This record lives on Invented second site/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open it there" }).getAttribute("href")).toBe(
      `/sites/${SITE_2}/records/${RECORD_ID}`,
    );
  });

  it("says nothing for a record of the working site", async () => {
    server([200, recordReply()]);
    renderAt(PATH);
    await opened();
    expect(screen.queryByText(/This record lives on/)).toBeNull();
  });
});

describe("the form a new record starts with (S-3160)", () => {
  it("is the plain type's of that kind, not whichever form comes first", async () => {
    const form = (key: string, label: string) => ({
      key,
      version: 1,
      template: { key, label, appliesTo: ["object"], fields: [] },
    });
    server([200, recordReply()], {
      "GET /api/templates": [
        200,
        { templates: [form("document", "Letter"), form("spectrum-object", "Museum object")] },
      ],
      "GET /api/record-types": [
        200,
        {
          recordTypes: [
            { key: "document", label: "Letter", kind: "object", defaultTemplateKey: "document" },
            {
              key: "object",
              label: "Museum object",
              kind: "object",
              defaultTemplateKey: "spectrum-object",
            },
          ],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/records/new?kind=object`);
    const template = await screen.findByRole("button", { name: /Template/ });
    expect(template.textContent).toContain("Museum object");
  });
});

describe("authorities (T-138b2)", () => {
  const AGENT_TEMPLATE = {
    key: "t-agent",
    label: "Invented people",
    appliesTo: ["agent"],
    fields: [],
  };
  it("?kind=agent starts on a person, and the name built from its parts becomes the title", async () => {
    server([200, recordReply()], {
      "GET /api/working-site": [200, { createKinds: ["object", "agent"], review: true }],
      "GET /api/record-types": [200, { recordTypes: [] }],
      "GET /api/templates": [
        200,
        {
          templates: [
            ...TEMPLATES_REPLY.templates,
            { key: "t-agent", version: 1, template: AGENT_TEMPLATE },
          ],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/records/new?kind=agent`);
    await userEvent.click(await screen.findByRole("button", { name: "Start cataloging" }));
    expect(await screen.findByRole("heading", { level: 1, name: "New record" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Build the name from its parts" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Surname/ }), "Cadell");
    await userEvent.type(screen.getByRole("textbox", { name: /^Forenames/ }), "T.");
    await userEvent.type(screen.getByRole("textbox", { name: /^Fuller form/ }), "Thomas");
    await userEvent.type(screen.getByRole("textbox", { name: /^Dates/ }), "1742-1802");
    expect(screen.getByText("Cadell, T. (Thomas), 1742-1802")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Use as the title" }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Title/).value).toBe(
      "Cadell, T. (Thomas), 1742-1802",
    );
  });

  it("ignores ?kind= for a kind the person may not make", async () => {
    server([200, recordReply()]);
    renderAt(`/sites/${SITE_1}/records/new?kind=agent`);
    expect(await screen.findByRole("heading", { level: 1, name: "Catalog an item" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start cataloging" }).hasAttribute("disabled")).toBe(
      true,
    );
  });
});

describe("the approval step (S-085b)", () => {
  const STEP = "GET /api/organization/approval-step";
  const ON = { required: true, changedBy: null, changedAt: null };

  it("offers Publish only for a record ready for review while the step is on, and says why", async () => {
    server([200, recordReply({ can: ALL })], { [STEP]: [200, ON] });
    const first = renderAt(PATH);
    await opened();
    expect(
      await screen.findByText(
        "This organization reviews records before they are published: send it for review first.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send for review" })).toBeTruthy();
    first.unmount();
    cleanup();

    server([200, recordReply({ state: "ready_for_review", can: ALL })], { [STEP]: [200, ON] });
    renderAt(PATH);
    await opened();
    expect(await screen.findByRole("button", { name: "Publish" })).toBeTruthy();
    expect(screen.queryByText(/send it for review first/)).toBeNull();
  });

  it("says nothing to someone who couldn't publish anyway, and offers Publish with the step off", async () => {
    server([200, recordReply({ can: CATALOGER })], { [STEP]: [200, ON] });
    const first = renderAt(PATH);
    await opened();
    expect(await screen.findByRole("button", { name: "Send for review" })).toBeTruthy();
    expect(screen.queryByText(/send it for review first/)).toBeNull();
    first.unmount();
    cleanup();

    server([200, recordReply({ can: ALL })], { [STEP]: [200, { ...ON, required: false }] });
    renderAt(PATH);
    await opened();
    expect(await screen.findByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("offers to propose a save the approval step held, with a reason, and keeps the draft (S-098b)", async () => {
    const held: Reply = [
      409,
      {
        error: "review_required",
        issues: [
          {
            path: ["recordId"],
            code: "review_required",
            message:
              "This organization reviews changes that reach the public: propose this change for review instead.",
          },
        ],
      },
    ];
    let tries = 0;
    const sent = server([200, recordReply({ can: CATALOGER, state: "published" })], {
      [STEP]: [200, ON],
      [`PUT ${API}`]: held,
      [`POST ${API}/proposals`]: () =>
        tries++ === 0
          ? [409, { error: "already_pending", issues: [] }]
          : [201, { change: { id: "5f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e" } }],
    });
    const user = userEvent.setup();
    renderAt(PATH);
    await opened();
    const title = screen.getByRole<HTMLInputElement>("textbox", { name: /^Title/ });
    await user.clear(title);
    await user.type(title, "A corrected invented title");
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    // Not saved: the offer, saying what happens, with nothing proposed yet.
    const panel = await screen.findByRole("region", { name: "Propose this change for review?" });
    expect(within(panel).getByText(/Your change was not saved\./)).toBeTruthy();
    expect(sent.some((r) => r.path === `${API}/proposals`)).toBe(false);
    await user.type(
      within(panel).getByRole("textbox", { name: "Why this change is needed (optional)" }),
      "The donor corrected the title.",
    );
    // Another change already waits: said in words, the offer and the reason kept.
    await user.click(within(panel).getByRole("button", { name: "Propose this change" }));
    expect(
      await within(panel).findByText(/A change of this record is already waiting for review/),
    ).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Propose this change" }));
    expect(
      await screen.findByText(/Proposed for review\. The published record stays as it is/),
    ).toBeTruthy();
    const posts = sent.filter((r) => r.method === "POST" && r.path === `${API}/proposals`);
    expect(posts).toHaveLength(2);
    const body = posts[1]?.body as { record: { title: string }; reason: string };
    expect(body.record.title).toBe("A corrected invented title");
    expect(body.reason).toBe("The donor corrected the title.");
    expect(posts[1]?.headers["if-match"]).toBe(
      sent.find((r) => r.method === "PUT")?.headers["if-match"],
    );
    // The panel is gone, what was typed is still on screen, and it is no longer unsaved work.
    expect(screen.queryByRole("region", { name: "Propose this change for review?" })).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Title/ }).value).toBe(
      "A corrected invented title",
    );
    expect(screen.getByRole("button", { name: /^Save/ }).hasAttribute("disabled")).toBe(true);
  });

  it("closes the offer with nothing sent when the person says not now", async () => {
    const sent = server([200, recordReply({ can: CATALOGER, state: "published" })], {
      [STEP]: [200, ON],
      [`PUT ${API}`]: [409, { error: "review_required", issues: [] }],
    });
    const user = userEvent.setup();
    renderAt(PATH);
    await opened();
    const title = screen.getByRole<HTMLInputElement>("textbox", { name: /^Title/ });
    await user.type(title, " changed");
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    const panel = await screen.findByRole("region", { name: "Propose this change for review?" });
    await user.click(within(panel).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("region", { name: "Propose this change for review?" })).toBeNull();
    expect(sent.some((r) => r.path === `${API}/proposals`)).toBe(false);
    // Still unsaved work.
    expect(screen.getByRole("button", { name: /^Save/ }).hasAttribute("disabled")).toBe(false);
  });

  it("shows the server's words and drops Publish when the step went on meanwhile", async () => {
    let on = false;
    server([200, recordReply({ can: ALL })], {
      [STEP]: () => [200, { ...ON, required: on }],
      [`POST ${API}/publish`]: () => {
        on = true;
        return [
          409,
          {
            error: "review_required",
            issues: [
              {
                path: ["action"],
                code: "review_required",
                message:
                  "This organization reviews records before they are published: submit it for review first.",
              },
            ],
          },
        ];
      },
    });
    renderAt(PATH);
    await opened();
    await userEvent.click(await screen.findByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/submit it for review first/)).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    });
  });
});

describe("the record editor's tabs (S-620)", () => {
  it("shows a tab only when it has something for that kind of record", () => {
    const none = { deed: false, stage: false };
    expect(recordTabs(undefined, none)).toEqual(["details"]);
    expect(recordTabs("object", none)).toEqual([
      "details",
      "files",
      "care",
      "access",
      "workflow",
      "history",
    ]);
    expect(recordTabs("digital_asset", { deed: true, stage: true })).toEqual([
      "details",
      "files",
      "care",
      "access",
      "donation",
      "workflow",
      "history",
    ]);
    // A person or a place is kept on no shelf.
    expect(recordTabs("agent", none)).toEqual(["details", "access", "history"]);
  });

  it("opens Details first, and the tab in the address or an old panel link", async () => {
    expect(tabOfHash("#history-title")).toBe("history");
    expect(tabOfHash(`#play=${RECORD_ID}&t=12`)).toBe("files");
    expect(tabOfHash("#nagpra-title")).toBe("access");
    expect(tabOfHash("#storage-title")).toBe("care");
    // The tabs that joined others (T-204b), in saved links.
    expect(tabOfName("images")).toBe("files");
    expect(tabOfName("community")).toBe("access");
    expect(tabOfName("constructor")).toBeUndefined();
    expect(tabOfHash("#somewhere")).toBeUndefined();

    server([200, recordReply({ can: CATALOGER })]);
    const first = renderAt(PATH);
    await opened();
    const tablist = screen.getByRole("tablist", { name: "Parts of this record" });
    expect(
      within(tablist).getByRole("tab", { name: "Details" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.queryByRole("list", { name: "Versions, newest first" })).toBeNull();
    await userEvent.click(within(tablist).getByRole("tab", { name: "History" }));
    expect(await screen.findByRole("list", { name: "Versions, newest first" })).toBeTruthy();
    expect(first.router.state.location.search).toBe("?tab=history");
    first.unmount();

    // A reload or a link lands on its tab; so does an old link to the history panel.
    server([200, recordReply({ can: CATALOGER })]);
    renderAt(`${PATH}#history-title`);
    await opened();
    expect(screen.getByRole("tab", { name: "History" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByRole("list", { name: "Versions, newest first" })).toBeTruthy();
  });

  it("keeps edits across tabs and marks the tab that has unsaved changes", async () => {
    server([200, recordReply({ can: CATALOGER })]);
    renderAt(PATH);
    await opened();
    const note = screen.getByLabelText(/^Note \(required\)/);
    await userEvent.clear(note);
    await userEvent.type(note, "Tin and glass.");
    expect(screen.getByRole("tab", { name: "Details, unsaved changes" })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(await screen.findByRole("list", { name: "Versions, newest first" })).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: "Details, unsaved changes" }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Note \(required\)/).value).toBe(
      "Tin and glass.",
    );
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
  });

  it("moves along the row with the arrow keys and opens a tab with Space", async () => {
    server([200, recordReply({ can: CATALOGER })]);
    renderAt(PATH);
    await opened();
    screen.getByRole("tab", { name: "Details" }).focus();
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "History" }));
    await userEvent.keyboard(" ");
    expect(await screen.findByRole("list", { name: "Versions, newest first" })).toBeTruthy();
  });
});
