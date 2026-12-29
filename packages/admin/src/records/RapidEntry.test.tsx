// @vitest-environment jsdom
// The rapid entry grid (T-153b): rows become drafts under the unit, Box and
// Folder written as storage-location text, fill down, the server's
// problems shown on their row, blank rows skipped, saved rows never sent
// twice. Every record here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";
import { A1, RECORD_ID, recordReply } from "./records.fixtures";
import { forgetLists } from "./listMemory";
import { rowDraft, rowIsBlank } from "./RapidEntry";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const UNIT_TEMPLATE = {
  key: "t-unit",
  version: 1,
  template: {
    key: "t-unit",
    label: "Archival unit",
    appliesTo: ["archival_unit"],
    fields: [
      {
        key: "date",
        label: "Date",
        kind: "date",
        required: false,
        repeatable: false,
        visibility: "public",
        inherited: false,
      },
      {
        key: "storage_location",
        label: "Storage location",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "staff",
        inherited: false,
      },
      {
        key: "subjects",
        label: "Subjects",
        kind: "controlled_term",
        required: false,
        repeatable: true,
        visibility: "public",
        inherited: false,
      },
    ],
  },
};

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}/rapid-entry`;

function server(post: (sent: Sent) => readonly [number, unknown], level?: string) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["archival_unit"], review: false }],
    "GET /api/templates": [200, { templates: [UNIT_TEMPLATE] }],
    [`GET /api/records/${RECORD_ID}`]: [
      200,
      recordReply({
        record: {
          kind: "archival_unit",
          title: "Invented papers",
          templateKey: "t-unit",
          ...(level === undefined ? {} : { level }),
        },
      }),
    ],
    "POST /api/records": post,
  });
}

describe("the rapid entry grid", () => {
  it("saves each filled row as a draft below the unit, with Box and Folder as text", async () => {
    let n = 0;
    const sent = server((s) => {
      const title = (s.body as { record: { title: string } }).record.title;
      if (title === "Bad") {
        return [
          422,
          {
            error: "invalid",
            issues: [{ path: ["title"], code: "x", message: "Invented problem." }],
          },
        ];
      }
      n += 1;
      return [
        201,
        { record: { id: `e000000${String(n)}-1111-4111-8111-111111111111` }, version: 1 },
      ];
    });
    renderAt(PATH);
    expect(
      await screen.findByRole("heading", { name: "Add records below Invented papers" }),
    ).toBeTruthy();
    const table = screen.getByRole("table", { name: "New records" });
    await userEvent.type(within(table).getByRole("textbox", { name: "Title, row 1" }), "Letters");
    await userEvent.type(within(table).getByRole("textbox", { name: "Box, row 1" }), "3");
    await userEvent.type(within(table).getByRole("textbox", { name: "Folder, row 1" }), "12");
    await userEvent.type(within(table).getByRole("textbox", { name: "Title, row 2" }), "Bad");
    await userEvent.click(within(table).getByRole("button", { name: /^Fill down\s*Box$/ }));
    expect(within(table).getByRole("textbox", { name: "Box, row 3" })).toHaveProperty("value", "3");
    // Subjects aren't a one-line field: no column.
    expect(within(table).queryByRole("textbox", { name: "Subjects, row 1" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save the rows as drafts" }));
    await waitFor(() => {
      expect(screen.getByText(/Saved 2 drafts\. 1 row still needs work\./)).toBeTruthy();
    });
    const posts = sent.filter((s) => s.method === "POST").map((s) => s.body);
    expect(posts[0]).toEqual({
      record: {
        kind: "archival_unit",
        level: "file",
        parentId: RECORD_ID,
        title: "Letters",
        templateKey: "t-unit",
        fields: { storage_location: "Box 3; Folder 12" },
      },
    });
    expect(within(table).getByRole("alert").textContent).toBe("Invented problem.");
    // Saving again sends only the row that failed.
    const before = sent.length;
    await userEvent.click(screen.getByRole("button", { name: "Save the rows as drafts" }));
    await waitFor(() => {
      expect(sent.length).toBe(before + 1);
    });
  });
});

describe("the levels a row may have (S-1686)", () => {
  const offered = () =>
    within(screen.getByRole("combobox", { name: "Level, row 1" }))
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);

  it("are those the server files under this unit, and no others", async () => {
    const sent = server(() => [201, { record: { id: RECORD_ID }, version: 1 }], "collection");
    renderAt(PATH);
    await screen.findByRole("heading", { name: "Add records below Invented papers" });
    // "Subseries" was offered, and the server refused every row that chose it.
    expect(offered()).toEqual(["file", "item"]);
    await userEvent.type(screen.getByRole("textbox", { name: "Title, row 1" }), "Letters");
    await userEvent.click(screen.getByRole("button", { name: "Save the rows as drafts" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST")).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({
      record: { level: "file" },
    });
  });

  it("are none under an item, which holds nothing", async () => {
    server(() => [500, {}], "item");
    renderAt(PATH);
    expect(await screen.findByText(/An item holds nothing/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save the rows as drafts" })).toBeNull();
  });
});

describe("rowDraft and rowIsBlank", () => {
  it("leaves out empty cells and treats a level alone as blank", () => {
    const row = { cells: { __level: "item", __title: " A ", note: " " } };
    expect(rowIsBlank({ cells: { __level: "item" } })).toBe(true);
    expect(
      rowDraft(row, { parentId: RECORD_ID, templateKey: "t", columns: [], storageField: false }),
    ).toEqual({
      kind: "archival_unit",
      level: "item",
      parentId: RECORD_ID,
      title: "A",
      templateKey: "t",
      fields: {},
    });
  });
});
