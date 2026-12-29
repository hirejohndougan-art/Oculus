// @vitest-environment jsdom
// Working stages in the admin (T-193b, D-470): the form's helpers (keys made
// from names, lists from commas, moving stages); the record page's panel
// (its stage, the moves the server allows, a move with its note, failed
// checks by field, the last moves as text, nothing when no set applies);
// the settings editor saving a new set with expectedVersion 0; the queue
// screen's counts and "Waiting for me"; and "Move to stage" on a saved set,
// a page at a time, with refusals named.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, type Reply } from "../testing.fixtures";
import { definitionOf, draftOf, keyFromLabel, moveStage, type StageSetDefinition } from "./model";
import { StageBatchPanel } from "./StageBatch";
import { StagePanel } from "./StagePanel";
import { StageQueue } from "./StageQueue";
import { StageSets } from "./StageSets";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITE = "00000000-0000-4000-8000-000000000001";
const REC = "11111111-1111-4111-8111-111111111111";
const REC2 = "22222222-2222-4222-8222-222222222222";
const SET = "33333333-3333-4333-8333-333333333333";
const SAVED = "44444444-4444-4444-8444-444444444444";
const ME = "55555555-5555-4555-8555-555555555555";

const DEFINITION: StageSetDefinition = {
  label: "Photography",
  appliesTo: { kind: "object" },
  stages: [
    {
      key: "needs_photo",
      label: "Needs photography",
      movers: [],
      requiredFields: [],
      needsImage: true,
    },
    {
      key: "photographed",
      label: "Photographed",
      movers: ["cataloger"],
      requiredFields: ["title", "date"],
      needsImage: false,
      note: "Check the colour card.",
    },
    { key: "cataloged", label: "Cataloged", movers: [], requiredFields: [], needsImage: false },
  ],
};

const VIEW = { id: SET, version: 2, updatedAt: "2026-12-14T10:00:00.000Z", definition: DEFINITION };

function wrap(node: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the form's helpers", () => {
  it("makes a key from a name", () => {
    expect(keyFromLabel("Needs photography")).toBe("needs_photography");
    expect(keyFromLabel("1. Ready to publish!")).toBe("ready_to_publish");
    expect(keyFromLabel("Catalogué")).toBe("catalogue");
    expect(keyFromLabel("!!!")).toBe("stage");
  });

  it("turns a draft into a definition and back", () => {
    const draft = draftOf(DEFINITION);
    expect(draft.stages[1]?.movers).toBe("cataloger");
    expect(draft.stages[1]?.requiredFields).toBe("title, date");
    expect(definitionOf(draft)).toEqual(DEFINITION);
  });

  it("fills blank keys from names without repeating one, and drops blank notes and types", () => {
    const def = definitionOf({
      label: " Processing ",
      kind: "archival_unit",
      recordType: " ",
      stages: [
        {
          key: "",
          label: "Boxed",
          movers: " , ",
          requiredFields: "",
          needsImage: false,
          note: " ",
        },
        {
          key: "",
          label: "Boxed",
          movers: "reviewer,x",
          requiredFields: "",
          needsImage: false,
          note: "",
        },
      ],
    });
    expect(def.label).toBe("Processing");
    expect(def.appliesTo).toEqual({ kind: "archival_unit" });
    expect(def.stages.map((s) => s.key)).toEqual(["boxed", "boxed_2"]);
    expect(def.stages[0]?.movers).toEqual([]);
    expect(def.stages[1]?.movers).toEqual(["reviewer", "x"]);
    expect(def.stages[0]).not.toHaveProperty("note");
  });

  it("moves a stage up or down, never past either end", () => {
    expect(moveStage(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveStage(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveStage(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveStage(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});

describe("StagePanel", () => {
  const stageView = (over: Record<string, unknown> = {}) => ({
    stage: {
      set: { id: SET, definition: DEFINITION },
      stage: { setId: SET, key: "photographed", enteredAt: "2026-12-13T10:00:00.000Z" },
      canMoveTo: ["needs_photo", "cataloged"],
      canLeave: true,
      history: [
        {
          occurredAt: "2026-12-13T10:00:00.000Z",
          setId: SET,
          from: "needs_photo",
          to: "photographed",
          actorId: ME,
          actorName: "Ada Invented",
          note: "<b>done</b>",
        },
      ],
      ...over,
    },
  });

  it("shows nothing when no stage set applies", async () => {
    const sent = fakeServer({
      [`GET /api/records/${REC}/stage`]: [
        200,
        { stage: { set: null, stage: null, canMoveTo: [], canLeave: false, history: [] } },
      ],
    });
    const { container } = wrap(<StagePanel siteId={SITE} recordId={REC} />);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(container.textContent).toBe("");
  });

  it("shows the stage, its note, the allowed moves and the last moves as text", async () => {
    fakeServer({ [`GET /api/records/${REC}/stage`]: [200, stageView()] });
    const { container } = wrap(<StagePanel siteId={SITE} recordId={REC} userId={ME} />);
    expect(await screen.findByText(/In “Photographed” since/)).toBeTruthy();
    expect(screen.getByText("Check the colour card.")).toBeTruthy();
    const moves = screen.getByRole("group", { name: "Moves you may make" });
    expect(
      within(moves)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Move to Needs photography", "Move to Cataloged", "Take out of the stages"]);
    const history = screen.getByRole("list", { name: "Last moves" });
    expect(history.textContent).toContain("Needs photography → Photographed, you,");
    expect(history.textContent).toContain("<b>done</b>");
    expect(container.querySelector("b")).toBeNull();
  });

  it("sends the stage it saw, the one wanted and the note", async () => {
    const sent = fakeServer({
      [`GET /api/records/${REC}/stage`]: [200, stageView()],
      [`POST /api/records/${REC}/stage`]: [200, stageView()],
    });
    wrap(<StagePanel siteId={SITE} recordId={REC} />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/Note with the move/), "  Ready  ");
    await user.click(screen.getByRole("button", { name: "Move to Cataloged" }));
    expect(await screen.findByText("Moved to “Cataloged”.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({ from: "photographed", to: "cataloged", note: "Ready" });
    expect(post?.headers["X-Oculus-Site"] ?? post?.headers["x-oculus-site"]).toBe(SITE);
  });

  it("lists the checks a refused move failed, by field name", async () => {
    fakeServer({
      [`GET /api/records/${REC}/stage`]: [200, stageView()],
      [`POST /api/records/${REC}/stage`]: [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["fields", "title"], code: "missing_field", message: "x" },
            { path: ["fields", "date"], code: "missing_field", message: "x" },
            { path: ["files"], code: "needs_image", message: "x" },
          ],
        },
      ],
    });
    const template = {
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [{ key: "date", label: "Date made", type: "text" }],
    } as never;
    wrap(<StagePanel siteId={SITE} recordId={REC} template={template} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Move to Cataloged" }));
    const list = await screen.findByRole("list", { name: "What the move needs" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Title: needs a value",
      "Date made: needs a value",
      "An image attached to the record",
    ]);
  });

  it("says so when the person may make no move", async () => {
    fakeServer({
      [`GET /api/records/${REC}/stage`]: [200, stageView({ canMoveTo: [], canLeave: false })],
    });
    wrap(<StagePanel siteId={SITE} recordId={REC} />);
    expect(await screen.findByText("You may not move this record from its stage.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("StageSets (settings)", () => {
  it("lists the sets and saves a new one with expectedVersion 0", async () => {
    // The new set's ID is made in the browser.
    vi.stubGlobal("crypto", { randomUUID: () => "66666666-6666-4666-8666-666666666666" });
    const put = fakeServerWithPut();
    wrap(<StageSets />);
    expect(await screen.findByText(/Needs photography → Photographed → Cataloged/)).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Add a stage set" }));
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Processing");
    await user.type(screen.getByRole("textbox", { name: /^Stage name/ }), "Boxed");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(put.find((s) => s.method === "PUT")).toBeDefined();
    });
    const sentPut = put.find((s) => s.method === "PUT");
    expect(sentPut?.path).toBe("/api/stage-sets/66666666-6666-4666-8666-666666666666");
    expect(sentPut?.body).toEqual({
      definition: {
        label: "Processing",
        appliesTo: { kind: "object" },
        stages: [
          { key: "boxed", label: "Boxed", movers: [], requiredFields: [], needsImage: false },
        ],
      },
      expectedVersion: 0,
    });
  });
});

function fakeServerWithPut() {
  return fakeServer({
    "GET /api/stage-sets": [200, { sets: [{ ...VIEW, counts: {} }] }],
    "PUT /api/stage-sets/66666666-6666-4666-8666-666666666666": [201, { set: VIEW }],
  });
}

describe("StageQueue", () => {
  it("shows each stage's count and the records waiting for me", async () => {
    const sent = fakeServer({
      "GET /api/stage-sets": [200, { sets: [{ ...VIEW, counts: { photographed: 4 } }] }],
      [`GET /api/stage-sets/${SET}/queue?mine=true`]: [
        200,
        {
          records: [
            {
              id: REC,
              kind: "object",
              title: "Invented teapot",
              workflowState: "draft",
              stageKey: "photographed",
              enteredAt: "2026-12-13T10:00:00.000Z",
            },
          ],
        },
      ] as Reply,
      [`GET /api/stage-sets/${SET}/queue?mine=false`]: [200, { records: [] }],
    });
    wrap(<StageQueue siteId={SITE} />);
    const table = await screen.findByRole("table", { name: "Photography (Objects)" });
    const rows = within(table).getAllByRole("row");
    expect(rows[2]?.textContent).toBe("Photographed4");
    expect(rows[1]?.textContent).toBe("Needs photography0");
    const link = await screen.findByRole("link", { name: "Invented teapot" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE}/records/${REC}`);
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox", { name: "Waiting for me" }));
    expect(await screen.findByText("Nothing waiting here.")).toBeTruthy();
    expect(sent.map((s) => s.path)).toContain(`/api/stage-sets/${SET}/queue?mine=false`);
  });
});

describe("StageBatchPanel", () => {
  const set = {
    id: SAVED,
    name: "Invented set",
    shared: true,
    mine: true,
    size: 2,
    version: 1,
    updatedAt: "2026-12-14T10:00:00.000Z",
    records: [
      { id: REC, kind: "object", title: "Invented teapot" },
      { id: REC2, kind: "object", title: "Invented cup" },
    ],
    hidden: 0,
  };

  it("shows nothing when there are no stage sets", async () => {
    const sent = fakeServer({ "GET /api/stage-sets": [200, { sets: [] }] });
    const { container } = wrap(<StageBatchPanel siteId={SITE} set={set} />);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(container.textContent).toBe("");
  });

  it("moves every page of the set and names the refusals", async () => {
    let calls = 0;
    const sent = fakeServer({
      "GET /api/stage-sets": [200, { sets: [{ ...VIEW, counts: {} }] }],
      [`POST /api/sets/${SAVED}/batch-stage`]: () => {
        calls += 1;
        return calls === 1
          ? [200, { moved: 1, refused: [], hidden: 1, next: "100" }]
          : [
              200,
              {
                moved: 0,
                refused: [
                  {
                    id: REC2,
                    issues: [{ path: [], code: "not_permitted", message: "Not yours." }],
                  },
                ],
                hidden: 0,
              },
            ];
      },
    });
    wrap(<StageBatchPanel siteId={SITE} set={set} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Move 2 records" }));
    expect(await screen.findByText("1 record moved.")).toBeTruthy();
    expect(screen.getByText("1 record you can't see was left alone.")).toBeTruthy();
    const refused = screen.getByRole("list", { name: "Not moved" });
    expect(refused.textContent).toBe("Invented cup: Not yours.");
    const posts = sent.filter((s) => s.method === "POST").map((s) => s.body);
    expect(posts).toEqual([{ to: "needs_photo" }, { to: "needs_photo", after: "100" }]);
  });
});

describe("stage sets and queues (S-1987)", () => {
  it("never makes a new stage's key one the set already has", () => {
    const draft = draftOf(DEFINITION);
    const blank = {
      key: "",
      label: "Cataloged",
      movers: "",
      requiredFields: "",
      needsImage: false,
      note: "",
    };
    const def = definitionOf({ ...draft, stages: [blank, ...draft.stages] });
    expect(def.stages.map((s) => s.key)).toEqual([
      "cataloged_2",
      "needs_photo",
      "photographed",
      "cataloged",
    ]);
  });

  it("keeps a new stage's key box while an existing key is typed in it", async () => {
    fakeServer({ "GET /api/stage-sets": [200, { sets: [{ ...VIEW, counts: {} }] }] });
    wrap(<StageSets />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Photography/ }));
    await user.click(screen.getByRole("button", { name: "Add a stage" }));
    const box = screen.getByRole<HTMLInputElement>("textbox", { name: /key/i });
    await user.type(box, "cataloged_by_two");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /key/i }).value).toBe(
      "cataloged_by_two",
    );
  });

  it("lists nothing twice when Show more is pressed twice", async () => {
    const entry = (id: string, title: string) => ({
      id,
      kind: "object",
      title,
      workflowState: "draft",
      stageKey: "photographed",
      enteredAt: "2026-12-13T10:00:00.000Z",
    });
    let answer: (() => void) | undefined;
    fakeServer({ "GET /api/stage-sets": [200, { sets: [{ ...VIEW, counts: {} }] }] });
    const others = globalThis.fetch;
    const page = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const asked: string[] = [];
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
      if (!path.includes("/queue")) return others(path, init);
      asked.push(path);
      return path.includes("after=")
        ? new Promise<Response>((done) => {
            const before = answer;
            answer = () => {
              before?.();
              done(page({ records: [entry(REC2, "Invented cup")] }));
            };
          })
        : Promise.resolve(page({ records: [entry(REC, "Invented teapot")], next: "x" }));
    });
    wrap(<StageQueue siteId={SITE} />);
    const more = await screen.findByRole("button", { name: /more/i });
    more.click();
    more.click();
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    answer?.();
    await screen.findByRole("link", { name: "Invented cup" });
    expect(screen.getAllByRole("link", { name: "Invented cup" })).toHaveLength(1);
    expect(asked.filter((p) => p.includes("after="))).toHaveLength(1);
  });
});
