// @vitest-environment jsdom
// The guided spreadsheet import (T-186): new drafts from start to finish,
// changes with one left out, names matched before the check, the problems
// with what to fix, an unfinished import picked up, and the hand-over to
// the full screen. Every record is invented.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { FieldTemplate } from "../records/model";
import { postSheet } from "../sheets/sheetApi";
import {
  EMPTY_SHEET,
  closeLabels,
  decodeSheet,
  encodeSheet,
  fixFor,
  groupProblems,
  mapColumn,
  rowsText,
  settleColumns,
  sheetSteps,
  sourceOf,
  type SheetAnswers,
} from "./sheetAnswers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const JANE = "11111111-1111-4111-8111-111111111111";
const DRAFT = "77777777-7777-4777-8777-777777777777";

const field = (key: string, label: string, kind: string, extra = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});
const TEMPLATE = {
  key: "t-thing",
  label: "Thing",
  appliesTo: ["object"],
  fields: [
    field("maker", "Maker", "record_link", { recordKinds: ["agent"] }),
    field("subject", "Subject", "controlled_term"),
    field("material", "Material", "list", { options: [{ value: "tin", label: "Tin" }] }),
    field("made", "Date made", "date"),
  ],
} as unknown as FieldTemplate;

const COLUMNS = {
  columns: [
    { heading: "Name", samples: ["Invented churn"], guess: "title" },
    { heading: "Maker", samples: ["Doe, Jane"], target: "maker" },
    { heading: "Subject", samples: ["Churns"], target: "subject" },
    { heading: "Shelf mark", samples: [] },
  ],
  rowCount: 3,
};
const NAMES = {
  names: [
    { field: "maker", name: "Doe, Jane", rows: [2, 3], count: 2, state: "none" },
    { field: "subject", name: "Churns", rows: [2], count: 1, state: "new" },
    {
      field: "subject",
      name: "Farms",
      rows: [3],
      count: 1,
      state: "matched",
      value: { label: "Farms" },
    },
  ],
  cut: false,
};
const PLAN = {
  header: ["Name", "Maker", "Subject", "Shelf mark"],
  mapping: {},
  wouldCreate: 2,
  refused: 1,
  rowCount: 3,
  limit: 500,
  skippedColumns: [{ column: "Shelf mark", reason: "not mapped to a field" }],
  formulaLike: [],
  rows: [
    { row: 2, status: "create", title: "Invented churn", problems: [] },
    { row: 3, status: "create", title: "Invented crock", problems: [] },
    {
      row: 4,
      status: "refused",
      title: "",
      problems: ["The title is empty."],
      details: [{ message: "The title is empty.", about: "title", column: "Name" }],
    },
  ],
  preview: [
    {
      row: 2,
      title: "Invented churn",
      fields: [{ field: "maker", label: "Maker", text: "Jane Doe" }],
      numbers: ["2031.1"],
    },
  ],
  alreadySaved: null,
};

type Answer = Reply | ((path: string) => Reply);

/** The server, answered by path alone: the import's addresses hold the whole mapping. */
function server(routes: Record<string, Answer> = {}) {
  let version = 0;
  const all: Record<string, Answer> = {
    "GET /api/me": [200, me([A1])],
    "GET /api/templates": [
      200,
      { templates: [{ key: "t-thing", version: 1, template: TEMPLATE }] },
    ],
    "GET /api/storage": [200, { levels: { levels: [] }, profiles: [], locations: [] }],
    "GET /api/spreadsheet-imports/mappings": [200, { mappings: [] }],
    "GET /api/spreadsheet-imports/updates": [200, { updates: [] }],
    "GET /api/term-suggestions": [
      200,
      {
        used: [{ label: "Butter churns", uri: "", vocabulary: "local", uses: 4 }],
        starters: ["Houses"],
      },
    ],
    "GET /api/authority-lookup/sources": [200, { enabled: false, sources: [] }],
    "GET /api/records": [
      200,
      {
        records: [
          { recordId: JANE, title: "Jane Doe", kind: "agent" },
          { recordId: DRAFT, title: "Doe family Bible", kind: "object" },
        ],
      },
    ],
    "POST /api/spreadsheet-imports/columns": [200, COLUMNS],
    "POST /api/spreadsheet-imports/names": [200, NAMES],
    "POST /api/spreadsheet-imports/plan": [200, PLAN],
    ...routes,
  };
  return fakeServer(
    new Proxy(
      {},
      {
        get(_, key) {
          const [method, address = ""] = String(key).split(" ");
          const path = address.split("?")[0] ?? "";
          if (path.startsWith("/api/wizard-drafts/") && method === "PUT") {
            return () => [200, { draft: { version: ++version } }] as const;
          }
          if (path.startsWith("/api/wizard-drafts/") && method === "DELETE") return () => [200, {}];
          const found = all[`${method ?? ""} ${path}`];
          return found === undefined
            ? undefined
            : () => (typeof found === "function" ? found(address) : found);
        },
      },
    ),
  );
}

const START = `/sites/${SITE_1}/wizards/import-spreadsheet`;
const next = () => userEvent.click(screen.getByRole("button", { name: "Next" }));
const heading = (name: RegExp | string) => screen.findByRole("heading", { name });
async function pick(label: RegExp, option: string) {
  await userEvent.click(await screen.findByRole("button", { name: label }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}
async function upload(name = "things.csv") {
  await userEvent.upload(
    await screen.findByLabelText(/CSV file or Excel workbook|corrected spreadsheet/),
    new File(["Name\nA\n"], name, { type: "text/csv" }),
  );
}
const query = (path: string) => new URLSearchParams(path.split("?")[1] ?? "");

describe("Import a spreadsheet, step by step (T-186)", () => {
  it("makes drafts: columns suggested, names matched, a preview, the problems, then the save", async () => {
    const sent = server({
      "POST /api/spreadsheet-imports": [
        201,
        {
          created: 2,
          skippedRefused: 1,
          rows: [
            { row: 2, recordId: JANE },
            { row: 3, recordId: DRAFT, problems: ["It was saved, but not put in Box 9: no."] },
          ],
        },
      ],
    });
    renderAt(START);
    await heading(/new records, or changes/);
    await pick(/What the rows do/, "Make new drafts");
    await next();
    // One template and one kind of record: neither is asked.
    await heading(/Which spreadsheet\?/);
    await upload();
    expect(await screen.findByText("3 rows to import.")).toBeTruthy();
    await next();

    await heading(/What does each column hold\?/);
    // A guess is only a suggestion: no column fills the title until it is used.
    expect(await screen.findByText(/Say which column holds the title/)).toBeTruthy();
    expect(screen.getByText("Holds: Doe, Jane")).toBeTruthy();
    expect(screen.getByText("This column is empty.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Use it: Title for Name" }));
    expect(screen.queryByText(/Say which column holds the title/)).toBeNull();
    await next();

    await heading(/Who and what do these names mean\?/);
    expect(await screen.findByText("3 names, 1 still to match")).toBeTruthy();
    expect(screen.getByText(/Rows 2, 3/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Find the record: Doe, Jane" }));
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    // Only the kinds the field links to.
    await userEvent.click(await screen.findByRole("button", { name: "Choose Jane Doe" }));
    expect(screen.queryByText(/Doe family Bible/)).toBeNull();
    expect(screen.getByText(/means Jane Doe\./)).toBeTruthy();
    await userEvent.click(
      await screen.findByRole("button", { name: "Use “Butter churns” for Churns" }),
    );
    expect(screen.getByText("3 names, all settled")).toBeTruthy();
    await next();

    await heading(/Do the first records look right\?/);
    const card = await screen.findByRole("article", { name: "Invented churn" });
    expect(within(card).getByText("Jane Doe")).toBeTruthy();
    expect(within(card).getByText("2031.1")).toBeTruthy();
    await next();

    await heading(/Is the spreadsheet ready\?/);
    const problems = await screen.findByRole("list", { name: "What to fix in the spreadsheet" });
    expect(problems.textContent).toBe(
      "Row 4, column “Name”: The title is empty. Type a title in this row, or delete the row.",
    );
    // Not agreed to yet: the review asks for it, and nothing can be saved.
    await next();
    await heading("Check your answers");
    const save = () => screen.getByRole("button", { name: "Import them" });
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Edit: Is the spreadsheet ready?" }));
    await userEvent.click(
      await screen.findByRole("checkbox", {
        name: "Leave out the row with a problem and import the other 2",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Back to the review" }));
    expect(await screen.findByText("2 new drafts, leaving out 1 row")).toBeTruthy();
    expect(sent.some((s) => s.path.startsWith("/api/spreadsheet-imports?"))).toBe(false);
    await userEvent.click(save());

    expect(await screen.findByText(/Saved 2 new drafts\./)).toBeTruthy();
    expect(screen.getByText(/not put in Box 9/)).toBeTruthy();
    const saved = sent.find((s) => s.path.startsWith("/api/spreadsheet-imports?"));
    const said = query(saved?.path ?? "");
    expect(said.get("skipRefused")).toBe("1");
    expect(JSON.parse(said.get("mapping") ?? "")).toEqual({
      Name: "title",
      Maker: "maker",
      Subject: "subject",
    });
    // The names' answers go before the file, on the check and the save alike.
    const plan = sent.find((s) => s.path.startsWith("/api/spreadsheet-imports/plan"));
    expect(Number(said.get("answers"))).toBeGreaterThan(50);
    expect(query(plan?.path ?? "").get("answers")).toBe(said.get("answers"));
    // Checked once for both the preview and the check.
    expect(sent.filter((s) => s.path.includes("/plan")).length).toBe(1);
  });

  it("checks again when the corrected file is chosen, keeping the columns", async () => {
    let fixed = false;
    const sent = server({
      "POST /api/spreadsheet-imports/names": [200, { names: [], cut: false }],
      "POST /api/spreadsheet-imports/plan": () => [
        200,
        fixed ? { ...PLAN, wouldCreate: 3, refused: 0, rows: PLAN.rows.slice(0, 2) } : PLAN,
      ],
    });
    renderAt(START);
    await pick(/What the rows do/, "Make new drafts");
    await next();
    await upload();
    await screen.findByText("3 rows to import.");
    await next();
    await userEvent.click(await screen.findByRole("button", { name: "Use it: Title for Name" }));
    await next();
    await next();
    await next();
    await screen.findByRole("list", { name: "What to fix in the spreadsheet" });
    fixed = true;
    await upload("things-fixed.csv");
    expect(await screen.findByText("No problems found.")).toBeTruthy();
    const last = sent.filter((s) => s.path.includes("/plan")).at(-1);
    expect(JSON.parse(query(last?.path ?? "").get("mapping") ?? "")).toMatchObject({
      Name: "title",
    });
    await next();
    const save = await screen.findByRole("button", { name: "Import them" });
    expect((save as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows every change first, saves only the ones ticked, and offers the undo", async () => {
    const change = (row: number, title: string) => ({
      row,
      status: "update",
      recordId: JANE,
      version: row + 3,
      title,
      changes: [{ field: "title", label: "Title", before: title, after: `${title} with lid` }],
      problems: [],
    });
    const sent = server({
      "POST /api/spreadsheet-imports/columns": [
        200,
        {
          columns: [
            { heading: "ID number", samples: ["1"], target: "record:number" },
            { heading: "Title", samples: ["x"], target: "title" },
          ],
          rowCount: 3,
        },
      ],
      "POST /api/spreadsheet-imports/updates/plan": [
        200,
        {
          ...PLAN,
          header: ["ID number", "Title"],
          rowCount: 3,
          limit: 25,
          skippedColumns: [],
          rows: [
            change(2, "Invented churn"),
            change(3, "Invented crock"),
            {
              row: 4,
              status: "refused",
              title: "",
              changes: [],
              problems: ['No record of this kind on this site has the ID number "9".'],
              details: [
                {
                  message: 'No record of this kind on this site has the ID number "9".',
                  about: "record:number",
                  column: "ID number",
                },
              ],
            },
          ],
        },
      ],
      "POST /api/spreadsheet-imports/updates": [
        200,
        { results: [{ row: 2, recordId: JANE, outcome: "saved" }] },
      ],
      "GET /api/spreadsheet-imports/updates": [
        200,
        {
          updates: [
            {
              id: DRAFT,
              fileName: "things.csv",
              madeAt: "2026-12-22T10:00:00.000Z",
              records: 1,
              undone: 0,
            },
          ],
        },
      ],
    });
    renderAt(START);
    await pick(/What the rows do/, "Update records already here");
    await next();
    await upload();
    await screen.findByText("3 rows to import.");
    await next();
    await heading(/What does each column hold\?/);
    await next();
    // No column holds names, and an update has no preview: its changes are next.
    await heading(/Are these the right changes\?/);
    expect(await screen.findByText("Invented churn with lid")).toBeTruthy();
    expect(screen.getByText(/Correct the ID number in this row\./)).toBeTruthy();
    await userEvent.click(screen.getByRole("checkbox", { name: "Row 3: Invented crock" }));
    await next();
    expect(await screen.findByText("Changes to 1 record")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Import them" }));
    expect(await screen.findByText(/Saved changes to 1 record\./)).toBeTruthy();
    const saved = sent.filter((s) => s.path.startsWith("/api/spreadsheet-imports/updates?"));
    expect(saved).toHaveLength(1);
    expect(query(saved[0]?.path ?? "").get("rows")).toBe("2.5");
    expect(query(saved[0]?.path ?? "").get("file")).toBe("things.csv");
    expect(
      await screen.findByRole("button", { name: "Undo the update from things.csv" }),
    ).toBeTruthy();
  });

  it("says so in plain words when the server refuses, and asks for the check again", async () => {
    server({
      "POST /api/spreadsheet-imports/names": [200, { names: [], cut: false }],
      "POST /api/spreadsheet-imports/plan": [
        200,
        { ...PLAN, refused: 0, rows: PLAN.rows.slice(0, 2) },
      ],
      "POST /api/spreadsheet-imports": [409, { error: "same_file" }],
    });
    renderAt(START);
    await pick(/What the rows do/, "Make new drafts");
    await next();
    await upload();
    await screen.findByText("3 rows to import.");
    await next();
    await userEvent.click(await screen.findByRole("button", { name: "Use it: Title for Name" }));
    for (let i = 0; i < 3; i++) await next();
    await screen.findByText("No problems found.");
    await next();
    await userEvent.click(await screen.findByRole("button", { name: "Import them" }));
    expect(await screen.findByText(/Something changed since the check/)).toBeTruthy();
    const save = screen.getByRole("button", { name: "Import them" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
  });

  it("picks up an unfinished import: the answers are kept, the file is asked for again", async () => {
    server({
      [`GET /api/wizard-drafts/${DRAFT}`]: [
        200,
        {
          draft: {
            id: DRAFT,
            wizard: "import-spreadsheet",
            label: "things.csv",
            version: 3,
            contents: {
              step: "check",
              notSure: [],
              answers: encodeSheet({
                ...EMPTY_SHEET,
                mode: "create",
                templateKey: "t-thing",
                kind: "object",
                fileName: "things.csv",
                columns: { Name: "title", "Shelf mark": "material" },
                source: "create|t-thing|1",
              }),
            },
          },
        },
      ],
    });
    renderAt(`${START}?draft=${DRAFT}`);
    await heading(/Is the spreadsheet ready\?/);
    expect(await screen.findByText(/Choose things\.csv again to go on/)).toBeTruthy();
    await upload();
    expect(await screen.findByText(/3 rows: 2 would be made, 1 refused/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Use the full form" }));
    // The full screen has the file and the columns, and asks for a check before the save.
    expect(await screen.findByText(/Carried over from the step-by-step import/)).toBeTruthy();
    const material = screen.getByRole("button", { name: /Shelf mark/ });
    expect(material.textContent).toContain("Material");
    expect(screen.getByText("Something changed: check again before saving.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Check again with these columns" }));
    expect(await screen.findByText(/3 rows: 2 would be made, 1 refused/)).toBeTruthy();
  });

  it("is offered by the full screen (S-931c)", async () => {
    server({ "GET /api/working-site": [200, { createKinds: ["object"], review: false }] });
    renderAt(`/sites/${SITE_1}/import-spreadsheet`);
    const link = await screen.findByRole("link", { name: "Go step by step instead" });
    expect(link.getAttribute("href")).toContain("/wizards/import-spreadsheet");
  });
});

describe("the guided import's answers (T-186)", () => {
  const file = new File(["x"], "a.csv");
  const some: SheetAnswers = {
    ...EMPTY_SHEET,
    mode: "create",
    templateKey: "t-thing",
    kind: "object",
    file,
    fileName: "a.csv",
  };
  const templates = [{ key: "t-thing", template: TEMPLATE }];
  const keys = (a: SheetAnswers) => sheetSteps(a, templates).map((s) => s.key);

  it("asks only what this import needs", () => {
    expect(keys(some)).toEqual(["mode", "file", "columns", "preview", "check"]);
    expect(keys({ ...some, columns: { B: "container:box", M: "maker" } })).toEqual([
      "mode",
      "file",
      "columns",
      "boxes",
      "names",
      "preview",
      "check",
    ]);
    const two = [
      ...templates,
      { key: "t-two", template: { ...TEMPLATE, appliesTo: ["event", "archival_unit"] } },
    ];
    const unit = { ...some, templateKey: "t-two", kind: "archival_unit" };
    expect(sheetSteps(unit, two).map((s) => s.key)).toContain("level");
    expect(sheetSteps({ ...unit, mode: "update" }, two).map((s) => s.key)).toEqual([
      "mode",
      "template",
      "kind",
      "file",
      "columns",
      "changes",
    ]);
  });

  it("keeps the person's columns for a file they fit, and starts afresh for another template", () => {
    const targets = new Set(["title", "maker", "made"]);
    const read = [
      { heading: "Name", samples: [] },
      { heading: "Maker", samples: [], target: "maker" },
    ];
    const first = settleColumns(some, read, targets);
    expect(first.columns).toEqual({ Maker: "maker" });
    expect(first.source).toBe(sourceOf(some));
    const own = { ...first, columns: { Name: "title" }, file: new File(["y"], "a.csv") };
    expect(sourceOf(own)).not.toBe(first.source);
    expect(settleColumns(own, read, targets).columns).toEqual({ Name: "title" });
    expect(settleColumns({ ...own, templateKey: "t-two" }, read, targets).columns).toEqual({
      Maker: "maker",
    });
  });

  it("lets one column at a time fill a field", () => {
    expect(mapColumn({ A: "title", B: "maker" }, "B", "title")).toEqual({ B: "title" });
    expect(mapColumn({ A: "title", B: "maker" }, "A", "")).toEqual({ B: "maker" });
  });

  it("never keeps the file, and refuses answers that aren't its own", () => {
    const kept = encodeSheet({ ...some, columns: { Name: "title" }, source: sourceOf(some) });
    expect(JSON.stringify(kept)).not.toContain('"file"');
    const back = decodeSheet(JSON.parse(JSON.stringify(kept)));
    expect(back).toMatchObject({ mode: "create", fileName: "a.csv", columns: { Name: "title" } });
    expect(back?.file).toBeUndefined();
    for (const bad of [null, {}, { ...kept, mode: "x" }, { ...kept, choices: { a: [1] } }]) {
      expect(decodeSheet(bad)).toBeUndefined();
    }
  });

  it("suggests labels that come close, and nothing far off", () => {
    const labels = ["Jane Doe", "Jon Doe", "Butter churns", "Houses", "Hauses"];
    expect(closeLabels("Doe, Jane", labels)[0]).toBe("Jane Doe");
    expect(closeLabels("Churns", labels)).toEqual(["Butter churns"]);
    expect(closeLabels("Housse", labels)[0]).toBe("Houses");
    expect(closeLabels("Boats", labels)).toEqual([]);
    expect(closeLabels(" - ", labels)).toEqual([]);
  });

  it("says a shared problem once, with its rows and what to do", () => {
    const wrong = (row: number) => ({
      row,
      status: "refused",
      problems: ['"brass" is not one of the choices for Material.'],
      details: [
        {
          message: '"brass" is not one of the choices for Material.',
          about: "material",
          column: "Stuff",
        },
      ],
    });
    const groups = groupProblems(
      [
        { row: 2, status: "refused", problems: ["You may not change this record."] },
        wrong(3),
        wrong(5),
        { row: 6, status: "create", problems: [] },
      ],
      TEMPLATE,
    );
    expect(groups).toEqual([
      {
        message: '"brass" is not one of the choices for Material.',
        column: "Stuff",
        rows: [3, 5],
        fix: "Use one of: Tin.",
      },
      { message: "You may not change this record.", rows: [2] },
    ]);
    expect(fixFor({ message: "", about: "made" }, TEMPLATE)).toMatch(/Add a column for Date made/);
    expect(fixFor({ message: "", about: "made", column: "When" }, TEMPLATE)).toMatch(/1923-05/);
    expect(rowsText([4])).toBe("Row 4");
    expect(rowsText([1, 2, 3, 4, 5, 6, 7])).toBe("Rows 1, 2, 3, 4, 5 and 2 more");
  });

  it("tells each column the same words are about (S-1848)", () => {
    const message = '"soon" is not a date.';
    const groups = groupProblems(
      [
        {
          row: 2,
          status: "refused",
          problems: [message, message],
          details: [
            { message, about: "made", column: "When" },
            { message, about: "seen", column: "Last seen" },
          ],
        },
      ],
      TEMPLATE,
    );
    expect(groups.map((g) => g.column)).toEqual(["When", "Last seen"]);
  });

  it("sends the answers for names before the file, only for fields a column fills", async () => {
    let body: Blob | undefined;
    let address = "";
    vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
      address = path;
      body = init.body as Blob;
      return Promise.resolve(new Response("{}", { status: 200 }));
    });
    await postSheet("/plan", {
      siteId: SITE_1,
      file: new File(["Title\nA\n"], "a.csv"),
      templateKey: "t-thing",
      kind: "object",
      mode: "create",
      level: "",
      mapping: { Maker: "maker" },
      placeId: "",
      movedOn: "",
      choices: { maker: [["Müller", null]], subject: [["x", null]] },
    });
    const answers = JSON.stringify({ maker: [["Müller", null]] });
    const length = new TextEncoder().encode(answers).length;
    expect(query(address).get("answers")).toBe(String(length));
    expect(body?.size).toBe(length + "Title\nA\n".length);
  });
});
