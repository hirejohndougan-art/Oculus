// @vitest-environment jsdom
// Each kind of record's own page (T-204i): a person's dates, family and
// records that name them first, with their tabs, and the donor's contact only
// for people who work with donors; a place's; a collection's parts, moved
// only with nothing unsaved, and its finding aid; a scan's file; a recording
// played at the top, with its length and captions. Nothing the server won't
// answer is shown. Everything is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { A1, PARENT_ID, RECORD_ID, TYPES_REPLY, recordReply } from "./records.fixtures";
import type { FieldDefinition, StoredRecord } from "./model";

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const OTHER = "33333333-3333-4333-8333-333333333333";
const FILE = "44444444-4444-4444-8444-444444444444";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const field = (key: string, label: string, kind = "text"): FieldDefinition =>
  ({
    key,
    label,
    kind,
    required: false,
    repeatable: false,
    visibility: "public",
    inherited: false,
  }) as FieldDefinition;

/** The record's page for one kind, with what the server answers about it. */
function open(
  record: Partial<StoredRecord> & { kind: string },
  fields: readonly FieldDefinition[],
  routes: Record<string, Reply> = {},
  abilities: Record<string, unknown> = {},
) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [
      200,
      { createKinds: ["archival_unit"], edit: true, review: true, view: true, ...abilities },
    ],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [
      200,
      {
        templates: [
          {
            key: "t-kind",
            version: 1,
            template: { key: "t-kind", label: "Invented", appliesTo: [record.kind], fields },
          },
        ],
      },
    ],
    [`GET ${API}`]: [
      200,
      recordReply({ record: { templateKey: "t-kind", fields: {}, ...record } }),
    ],
    "POST /api/records/check": [200, { issues: [] }],
    ...routes,
  });
  renderAt(PATH, { lines: true });
  return sent;
}

const uses = (kind: string, extra: Record<string, unknown> = {}): Reply => [
  200,
  {
    authority: {
      recordId: RECORD_ID,
      kind,
      title: "Invented name",
      agentType: null,
      siteId: SITE_1,
      state: "draft",
      version: 1,
      updatedAt: "2026-11-24T11:00:00.000Z",
      linkedRecords: 4,
      staleLabels: 0,
      hasUri: true,
      attention: [],
    },
    records: [
      {
        recordId: OTHER,
        title: "An invented depot photograph",
        kind: "object",
        siteId: SITE_1,
        state: "draft",
        fields: ["Creators"],
        labels: [],
      },
    ],
    next: null,
    ...extra,
  },
];
const USES = `GET /api/authorities/${RECORD_ID}/uses?limit=50`;
const facts = () => screen.findByRole("list", { name: "Key facts" });
const tabNames = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

describe("a person's page", () => {
  const PERSON = [
    field("dates_of_existence", "Dates of existence"),
    field("description_status", "Status"),
  ];
  const related = {
    relations: {
      list: [
        {
          field: "spouses",
          label: "Spouse",
          otherId: OTHER,
          otherTitle: "Mary Invented",
          recordedOn: "own",
        },
      ],
      truncated: false,
    },
  };

  it("says their dates, family and uses first, each opening its place", async () => {
    open(
      { kind: "agent", title: "Ada Invented", fields: { dates_of_existence: "1866 to 1934" } },
      PERSON,
      { [USES]: uses("agent", related) },
    );
    const list = await facts();
    expect(await within(list).findByRole("link", { name: /^Dates1866 to 1934/ })).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Description statusNot recorded" })).toBeTruthy();
    expect(
      (await within(list).findByRole("link", { name: /Mary Invented \(Spouse\)/ })).getAttribute(
        "href",
      ),
    ).toContain("tab=related");
    await userEvent.click(within(list).getByRole("link", { name: "Named on4 records" }));
    expect(await screen.findByRole("link", { name: "An invented depot photograph" })).toBeTruthy();
    // Merging it with another stays where its uses are.
    expect(screen.getByRole("button", { name: /^Merge a duplicate/ })).toBeTruthy();
    expect(tabNames()).toEqual([
      "Details",
      "Related people",
      "Records that use it",
      "Rights and access",
      "History",
    ]);
    await userEvent.click(screen.getByRole("tab", { name: "Related people" }));
    expect((await screen.findByRole("link", { name: "Mary Invented" })).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${OTHER}`,
    );
    expect(
      screen.getByRole("link", { name: /^Back to Names and places/ }).getAttribute("href"),
    ).toBe(`/sites/${SITE_1}/authorities`);
  });

  it("offers the contact details only to people who work with donors", async () => {
    const contact = `/api/donors/${RECORD_ID}/contact`;
    const sent = open({ kind: "agent" }, PERSON, { [USES]: uses("agent") });
    await facts();
    await screen.findByRole("tab", { name: "Records that use it" });
    expect(screen.queryByRole("tab", { name: "Donor and contact" })).toBeNull();
    expect(sent.some((r) => r.path === contact)).toBe(false);
    cleanup();
    vi.unstubAllGlobals();
    open(
      { kind: "agent" },
      PERSON,
      { [USES]: uses("agent"), [`GET ${contact}`]: [404, { error: "not_found" }] },
      { donors: true },
    );
    await userEvent.click(await screen.findByRole("tab", { name: "Donor and contact" }));
    expect(await screen.findByRole("form", { name: "Contact details" })).toBeTruthy();
  });

  it("leaves out what the server won't say", async () => {
    open({ kind: "agent" }, PERSON);
    const list = await facts();
    expect(within(list).queryByText("Named on")).toBeNull();
    expect(tabNames()).toEqual(["Details", "Rights and access", "History"]);
  });
});

describe("a place's page", () => {
  it("says where it is first, and asks for no shelf or condition", async () => {
    const sent = open(
      {
        kind: "place",
        title: "Invented depot",
        coordinates: { lat: 29.46, lng: -95.05 },
        fields: { address: "1 Invented Way" },
      },
      [field("address", "Street address")],
      { [USES]: uses("place") },
    );
    const list = await facts();
    expect(within(list).getByRole("link", { name: "Address1 Invented Way" })).toBeTruthy();
    expect(within(list).getByRole("link", { name: "On the map29.46, -95.05" })).toBeTruthy();
    // Its template has no "Part of" field, so nothing is said about it.
    expect(within(list).queryByText("Inside")).toBeNull();
    await screen.findByRole("tab", { name: "Records that use it" });
    expect(screen.queryByRole("tab", { name: "Related people" })).toBeNull();
    expect(sent.some((r) => [`${API}/storage`, `${API}/condition-checks`].includes(r.path))).toBe(
      false,
    );
  });
});

describe("a collection's page", () => {
  const row = (recordId: string, title: string) => ({
    recordId,
    title,
    level: "series",
    identifier: null,
    siteId: SITE_1,
    parentId: null,
    state: "draft",
    version: 1,
    parts: 0,
    below: { units: 1, items: 105, capped: false },
  });
  const PARTS: Record<string, Reply> = {
    [`GET /api/collections/${RECORD_ID}/parts?limit=25`]: [
      200,
      {
        unit: { ...row(RECORD_ID, "Railroad"), parts: 1 },
        path: [],
        parts: [row(OTHER, "Invented photographs")],
        next: null,
      },
    ],
    [`GET /api/records/${PARENT_ID}`]: [
      200,
      recordReply({ record: { id: PARENT_ID, title: "The whole collection" } }),
    ],
  };
  const UNIT = { kind: "archival_unit", level: "series", title: "Railroad", parentId: PARENT_ID };

  it("says what it is part of, its dates and what it holds, and lists its parts", async () => {
    open({ ...UNIT, fields: { date: "1859 to 2016" } }, [field("date", "Date")], PARTS);
    const list = await facts();
    expect(
      (await within(list).findByRole("link", { name: "Part ofThe whole collection" })).getAttribute(
        "href",
      ),
    ).toBe(`/sites/${SITE_1}/records/${PARENT_ID}`);
    expect(within(list).getByRole("link", { name: "Dates1859 to 2016" })).toBeTruthy();
    await userEvent.click(await within(list).findByRole("link", { name: /^Holds.*105 items/ }));
    expect(await screen.findByRole("row", { name: /Invented photographs/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a part" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Add many records below this/ }).getAttribute("href"),
    ).toBe(`${PATH}/rapid-entry`);
    await userEvent.click(screen.getByRole("tab", { name: "Finding aid" }));
    expect((await screen.findByRole("link", { name: /printable PDF/i })).getAttribute("href")).toBe(
      `${API}/finding-aid.pdf`,
    );
  });

  it("moves it only with nothing unsaved, since its form starts again", async () => {
    open(UNIT, [field("date", "Date")], PARTS);
    await userEvent.click(await screen.findByRole("tab", { name: "What is in it" }));
    const move = await screen.findByRole("button", { name: "Move" });
    expect(move.hasAttribute("disabled")).toBe(false);
    await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    await userEvent.click(screen.getByRole("button", { name: "Add Date" }));
    await userEvent.type(screen.getByRole("textbox", { name: /Date/ }), "1902");
    await userEvent.click(screen.getByRole("tab", { name: "What is in it" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Move" }).hasAttribute("disabled")).toBe(true);
    });
  });
});

describe("a scan's and a recording's page", () => {
  const files = (name: string, mediaType: string): Reply => [
    200,
    {
      files: [{ id: FILE, name, mediaType, size: 2048, createdAt: "2026-11-24T10:00:00.000Z" }],
      maxFileBytes: null,
    },
  ];

  it("says a scan's item and file, and its shelf only when it has one", async () => {
    open({ kind: "digital_asset", mediaType: "image/jpeg", represents: PARENT_ID }, [], {
      [`GET ${API}/files`]: files("depot.jpg", "image/jpeg"),
      [`GET ${API}/storage`]: [200, { whereabouts: null }],
      [`GET ${API}/condition-checks`]: [200, { checks: [] }],
    });
    const list = await facts();
    expect(await within(list).findByRole("link", { name: /^Filedepot\.jpg, 2/ })).toBeTruthy();
    expect(within(list).getByText("Scan of")).toBeTruthy();
    expect(within(list).queryByText("Where it is")).toBeNull();
    expect(within(list).queryByText("Condition")).toBeNull();
    expect(screen.queryByRole("region", { name: "The recording" })).toBeNull();
  });

  it("plays a recording at the top, and opens its captions with it on Files", async () => {
    open({ kind: "digital_asset", mediaType: "audio/mpeg" }, [], {
      [`GET ${API}/files`]: files("interview.mp3", "audio/mpeg"),
      [`GET ${API}/files/${FILE}/technical`]: [
        200,
        { technical: { metadata: { recording: { durationSeconds: 2520 }, unread: [] } } },
      ],
      [`GET ${API}/files/${FILE}/tracks`]: [
        200,
        {
          tracks: [
            { id: OTHER, kind: "captions", language: "en", label: "English", cueCount: 3 },
            { id: PARENT_ID, kind: "chapters", language: "", label: "Chapters", cueCount: 2 },
          ],
        },
      ],
    });
    const top = await screen.findByRole("region", { name: "The recording" });
    expect(top.querySelector("audio")?.getAttribute("src")).toBe(`${API}/files/${FILE}/play`);
    await waitFor(() => {
      expect(top.querySelectorAll("track")).toHaveLength(1);
    });
    const list = await facts();
    expect(await within(list).findByRole("link", { name: "Length42 min" })).toBeTruthy();
    expect(await within(list).findByRole("link", { name: "CaptionsEnglish" })).toBeTruthy();
    // Also when the Files tab was already opened before.
    await userEvent.click(screen.getByRole("tab", { name: "Files" }));
    await screen.findByRole("button", { name: /Play/ });
    await userEvent.click(within(top).getByRole("link", { name: "Captions and transcript" }));
    expect(await screen.findByRole("heading", { name: "Playing interview.mp3" })).toBeTruthy();
  });
});
