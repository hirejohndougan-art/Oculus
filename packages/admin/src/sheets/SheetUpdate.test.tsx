// @vitest-environment jsdom
// Import a spreadsheet's later parts (T-116, D-646): updating records with
// every change shown before the save, one left out, and the undo that asks
// first; saved columns; a mapping that can't work still showing the
// columns; boxes' place; and the files rows name, added after the save.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { A1, RECORD_ID, TEMPLATE } from "../records/records.fixtures";
import { setPauseForTests } from "../records/addFile";
import { fakeServer, me, renderAt, SITE_1, type Reply, type Sent } from "../testing.fixtures";

const SHEETS = "/api/spreadsheet-imports";
const UPDATE_ID = "11111111-1111-4111-8111-111111111111";
const ROOM = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  setPauseForTests(() => Promise.resolve());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Answers each request with the first of `routes` whose "METHOD /start" it begins with. */
function server(routes: Record<string, Reply | ((sent: Sent) => Reply)>): Sent[] {
  const all: Record<string, Reply | ((sent: Sent) => Reply)> = {
    ...routes,
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/templates": [
      200,
      {
        templates: [
          {
            key: "t-object",
            version: 1,
            template: { ...TEMPLATE, appliesTo: ["object", "digital_asset"] },
          },
        ],
      },
    ],
    [`GET ${SHEETS}/mappings`]: routes[`GET ${SHEETS}/mappings`] ?? [200, { mappings: [] }],
    [`GET ${SHEETS}/updates`]: routes[`GET ${SHEETS}/updates`] ?? [200, { updates: [] }],
  };
  const starts = Object.keys(all).sort((a, b) => b.length - a.length);
  return fakeServer(
    new Proxy(all, {
      get: (target, key) => {
        const start = starts.find((s) => typeof key === "string" && key.startsWith(s));
        return start === undefined ? undefined : target[start];
      },
    }),
  );
}

async function open(mode?: "update") {
  renderAt(`/sites/${SITE_1}/import-spreadsheet`);
  await screen.findByRole("heading", { level: 1, name: "Import a spreadsheet" });
  if (mode === "update") await choose(/What the rows do/, "Update records already here");
  const input = await screen.findByLabelText<HTMLInputElement>(/CSV file or Excel workbook/);
  await userEvent.upload(input, new File(["No,note\n1,x\n"], "list.csv", { type: "text/csv" }));
}

async function choose(label: RegExp, option: string) {
  await userEvent.click(await screen.findByRole("button", { name: label }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

const press = async (name: string | RegExp) => {
  await userEvent.click(await screen.findByRole("button", { name }));
};
const query = (sent: Sent | undefined) =>
  new URL(sent?.path ?? "", "http://localhost").searchParams;

const change = (row: number, before: string, after: string) => ({
  row,
  status: "update",
  recordId: RECORD_ID,
  version: row + 1,
  title: `Record ${String(row)}`,
  changes: [{ field: "note", label: "Note", before, after }],
  problems: [],
});
const PAGE = {
  header: ["No", "note"],
  mapping: { No: "record:number", note: "note" },
  suggested: true,
  skippedColumns: [],
  formulaLike: [],
  rowCount: 4,
  limit: 25,
};

describe("updating records from a spreadsheet", () => {
  it("reads every page of changes, saves the ones left ticked at the versions shown", async () => {
    const sent = server({
      [`POST ${SHEETS}/updates/plan`]: (s) =>
        query(s).get("after") === null
          ? [
              200,
              {
                ...PAGE,
                rows: [change(2, "Tin.", "Brass. <img src=x>"), change(3, "", "New")],
                next: 3,
              },
            ]
          : [
              200,
              {
                ...PAGE,
                rows: [
                  { ...change(4, "", ""), status: "unchanged", changes: [] },
                  {
                    row: 5,
                    status: "refused",
                    title: "",
                    changes: [],
                    problems: ["No record of this kind."],
                  },
                ],
              },
            ],
      [`POST ${SHEETS}/updates?`]: [
        200,
        { results: [{ row: 2, recordId: RECORD_ID, outcome: "saved", problems: ["Look here."] }] },
      ],
    });
    await open("update");
    await press("Check the file");
    expect(
      await screen.findByText(
        "4 rows: 2 would change a record, 1 would change nothing, 1 can't be used.",
      ),
    ).toBeTruthy();
    const changes = screen.getByRole("list", { name: "Changes" });
    expect(within(changes).getByText("Tin.")).toBeTruthy();
    expect(within(changes).getByText("Brass. <img src=x>")).toBeTruthy();
    expect(within(changes).getByText("(empty)")).toBeTruthy();
    expect(screen.getByText(/Row 5: No record of this kind\./)).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith(`${SHEETS}/updates?`))).toBe(false);
    // Row 3 is left out.
    await userEvent.click(within(changes).getByRole("checkbox", { name: /Row 3/ }));
    await press("Save the changes to 1 record");
    expect(await screen.findByText("1 record was updated.")).toBeTruthy();
    const saves = sent.filter(
      (s) => s.method === "POST" && s.path.startsWith(`${SHEETS}/updates?`),
    );
    expect(saves).toHaveLength(1);
    expect(query(saves[0]).get("rows")).toBe("2.3");
    expect(query(saves[0]).get("file")).toBe("list.csv");
    expect(query(saves[0]).get("run")).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText(/Look here\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the record" })).toBeTruthy();
    // Saved once: the button is gone.
    expect(screen.queryByRole("button", { name: /Save the changes/ })).toBeNull();
  });

  it("undoes an earlier update after asking, and asks again before public fields change", async () => {
    let undone = 0;
    const sent = server({
      [`GET ${SHEETS}/updates`]: () => [
        200,
        {
          updates: [
            {
              id: UPDATE_ID,
              fileName: "list.csv",
              madeAt: "2026-12-20T10:00:00.000Z",
              records: 2,
              undone,
            },
          ],
        },
      ],
      [`POST ${SHEETS}/updates/${UPDATE_ID}/undo`]: (s) => {
        const body = s.body as { confirmPublic?: boolean };
        if (body.confirmPublic !== true) {
          return [
            200,
            { results: [{ row: 2, recordId: RECORD_ID, outcome: "confirm", problems: ["x"] }] },
          ];
        }
        undone = 2;
        return [
          200,
          {
            results: [
              { row: 2, recordId: RECORD_ID, outcome: "undone" },
              { row: 3, recordId: RECORD_ID, outcome: "undone", problems: ["It stays in Box 9."] },
            ],
          },
        ];
      },
    });
    renderAt(`/sites/${SITE_1}/import-spreadsheet`);
    await press("Undo the update from list.csv");
    expect(sent.some((s) => s.path.endsWith("/undo"))).toBe(false);
    await press("Yes, undo it");
    await press("Put them back");
    expect(await screen.findByText(/Row 3: It stays in Box 9\./)).toBeTruthy();
    expect(await screen.findByText(/2 records, 2 undone/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Undo the update/ })).toBeNull();
  });
});

describe("the columns", () => {
  it("still shows them when the first guess can't work, with the server's words", async () => {
    server({
      [`POST ${SHEETS}/updates/plan`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["mapping"], code: "number_required", message: "Map one column." }],
          header: ["Ref", "note"],
          mapping: { note: "note" },
        },
      ],
    });
    await open("update");
    await press("Check the file");
    expect(await screen.findByText("Map one column.")).toBeTruthy();
    const columns = screen.getByRole("list", { name: "Columns" });
    expect(within(columns).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Check again with these columns" })).toBeTruthy();
  });

  it("uses saved columns, says which don't fit, and saves them under a name", async () => {
    const saved = {
      id: UPDATE_ID,
      name: "Ledger",
      templateKey: "t-object",
      version: 3,
      mapping: {
        mode: "create",
        kind: "object",
        columns: { NAME: "title", Gone: "note", Box: "container:box" },
      },
    };
    const sent = server({
      [`GET ${SHEETS}/mappings`]: [200, { mappings: [saved] }],
      [`PUT ${SHEETS}/mappings/${UPDATE_ID}`]: [200, { mapping: { ...saved, version: 4 } }],
      [`POST ${SHEETS}/plan`]: (s) => [
        200,
        {
          header: ["Name", "Box"],
          mapping: JSON.parse(query(s).get("mapping") ?? "{}") as unknown,
          wouldCreate: 1,
          refused: 0,
          rowCount: 1,
          skippedColumns: [],
          formulaLike: [],
          rows: [{ row: 2, status: "create", title: "A", problems: [] }],
          alreadySaved: null,
        },
      ],
      "GET /api/storage": [
        200,
        {
          levels: { levels: ["Room", "Shelf", "Box"] },
          levelsVersion: 1,
          locations: [
            { location: { id: ROOM, kind: "storage", name: "Room 1", level: 0 }, version: 1 },
          ],
          profiles: [],
        },
      ],
    });
    await open();
    await press("Check the file");
    await choose(/Use saved columns/, "Ledger");
    expect(await screen.findByText(/doesn't have them: Gone\./)).toBeTruthy();
    // Changed columns are checked again before anything can be saved.
    const save = screen.getByRole("button", { name: "Save as drafts" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    // A box column asks where the boxes are, and the check is told.
    await choose(/Room, shelf or other place/, "Room 1");
    await press("Check again with these columns");
    await waitFor(() => {
      const last = sent.filter((s) => s.path.startsWith(`${SHEETS}/plan`)).at(-1);
      expect(query(last).get("place")).toBe(ROOM);
      expect(query(last).get("movedOn")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(JSON.parse(query(last).get("mapping") ?? "")).toEqual({
        Name: "title",
        Box: "container:box",
      });
    });
    // The same name saves over the same one, at its version.
    await press("Save the columns");
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
        name: "Ledger",
        expectedVersion: 3,
      });
    });
  });
});

describe("the files rows name", () => {
  it("are matched to the chosen ones, and added to their records once saved", async () => {
    const uploads: string[] = [];
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = { onprogress: null };
        status = 0;
        responseText = "";
        onload: (() => void) | null = null;
        private url = "";
        open(_method: string, url: string) {
          this.url = url;
        }
        setRequestHeader() {
          return undefined;
        }
        send() {
          uploads.push(this.url);
          setTimeout(() => {
            this.status = 201;
            this.responseText = "{}";
            this.onload?.();
          }, 0);
        }
      },
    );
    const plan = {
      header: ["Name", "Files"],
      mapping: { Name: "title", Files: "file:names" },
      wouldCreate: 1,
      refused: 0,
      rowCount: 1,
      skippedColumns: [],
      formulaLike: [],
      rows: [{ row: 2, status: "create", title: "A", problems: [], files: ["a.jpg", "b.jpg"] }],
      alreadySaved: null,
    };
    const sent = server({
      [`POST ${SHEETS}/plan`]: [200, plan],
      [`POST ${SHEETS}?`]: [
        201,
        {
          created: 1,
          skippedRefused: 0,
          rows: [{ row: 2, recordId: RECORD_ID, files: ["a.jpg", "b.jpg"] }],
        },
      ],
      "POST /api/records": [201, { record: { id: ROOM }, version: 1 }],
    });
    await open();
    await press("Check the file");
    await screen.findByRole("heading", { name: "Files named in the spreadsheet" });
    const input = document.querySelectorAll<HTMLInputElement>('input[type="file"]')[1];
    if (input === undefined) throw new Error("no files input");
    await userEvent.upload(input, [new File(["x"], "A.jpg"), new File(["x"], "z.jpg")]);
    expect(await screen.findByText("1 of the 2 files named were found.")).toBeTruthy();
    expect(screen.getByText("Row 2: b.jpg")).toBeTruthy();
    // Nothing goes before the rows are saved.
    expect(screen.queryByRole("button", { name: /Add 1 file/ })).toBeNull();
    await press("Save as drafts");
    await press("Add 1 file to its record");
    expect(await screen.findByText("1 file was added.")).toBeTruthy();
    expect(sent.find((s) => s.path === "/api/records")?.body).toMatchObject({
      record: { kind: "digital_asset", title: "A.jpg", represents: RECORD_ID },
    });
    expect(uploads).toEqual([`/api/records/${ROOM}/files`]);
  });
});

describe("while a file is being checked or saved (S-1841)", () => {
  /** Holds every POST to addresses starting with `path` until it is let go. */
  function hold(path: string) {
    let go: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      if (init?.method === "POST" && input.startsWith(path)) await gate;
      return answer(input, init);
    });
    return () => {
      go?.();
    };
  }
  const file = () => screen.getByLabelText<HTMLInputElement>(/CSV file or Excel workbook/);
  const disabled = (name: RegExp) =>
    screen.getByRole<HTMLButtonElement>("button", { name }).disabled;

  it("the file and the choices can't be changed for others", async () => {
    server({
      [`POST ${SHEETS}/updates/plan`]: [200, { ...PAGE, rows: [change(2, "Tin.", "Brass.")] }],
      [`POST ${SHEETS}/updates?`]: [
        200,
        { results: [{ row: 2, recordId: RECORD_ID, outcome: "saved" }] },
      ],
    });
    await open("update");
    const checked = hold(`${SHEETS}/updates/plan`);
    await press("Check the file");
    expect(file().disabled).toBe(true);
    expect(disabled(/What the rows do/)).toBe(true);
    checked();
    await screen.findByText(/1 would change a record/);
    expect(file().disabled).toBe(false);

    const saved = hold(`${SHEETS}/updates?`);
    await press("Save the changes to 1 record");
    expect(file().disabled).toBe(true);
    expect(disabled(/Check again with these columns/)).toBe(true);
    saved();
    expect(await screen.findByText("1 record was updated.")).toBeTruthy();
    expect(file().disabled).toBe(false);
  });
});

describe("saved columns (S-1842)", () => {
  const PLAN = {
    header: ["No", "note"],
    mapping: { note: "note" },
    wouldCreate: 1,
    refused: 0,
    rowCount: 1,
    skippedColumns: [],
    formulaLike: [],
    rows: [{ row: 2, status: "create", title: "A", problems: [] }],
    alreadySaved: null,
  };
  const saved = (templateKey: string, version: number) => ({
    id: UPDATE_ID,
    name: "Ledger",
    templateKey,
    version,
    mapping: { mode: "create", kind: "object", columns: { No: "title" } },
  });
  const name = async () => {
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Save these columns as/ }),
      "Ledger",
    );
  };

  it("for another template aren't replaced by ones of the same name", async () => {
    const taken = "Other saved columns here have that name.";
    const sent = server({
      [`GET ${SHEETS}/mappings`]: [200, { mappings: [saved("t-other", 3)] }],
      [`PUT ${SHEETS}/mappings`]: [
        422,
        { error: "invalid", issues: [{ path: ["name"], code: "name_taken", message: taken }] },
      ],
      [`POST ${SHEETS}/plan`]: [200, PLAN],
    });
    await open();
    await press("Check the file");
    await name();
    await press("Save the columns");
    expect(await screen.findByText(taken)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).not.toContain(UPDATE_ID);
    expect(put?.body).toMatchObject({ expectedVersion: 0 });
  });

  it("are read again after a refusal, so the next save can go through", async () => {
    let version = 3;
    const sent = server({
      [`GET ${SHEETS}/mappings`]: () => [200, { mappings: [saved("t-object", version)] }],
      [`PUT ${SHEETS}/mappings`]: (s) => {
        if ((s.body as { expectedVersion: number }).expectedVersion === 4) return [200, {}];
        version = 4;
        return [409, { error: "version_conflict" }];
      },
      [`POST ${SHEETS}/plan`]: [200, PLAN],
    });
    await open();
    await press("Check the file");
    await name();
    await press("Save the columns");
    await waitFor(() => {
      expect(sent.filter((s) => s.path === `${SHEETS}/mappings`)).toHaveLength(2);
    });
    await press("Save the columns");
    expect(await screen.findByText("The columns are saved as “Ledger”.")).toBeTruthy();
  });
});
