// @vitest-environment jsdom
// "Deaccession an item" (S-475) on T-146's routes: a proposal through
// POST /api/deaccessions with the checks its reply carries; with the board's
// decision, the approval step and, when the disposal is done, completion,
// each a PUT at the version the last reply gave. Every name here is invented.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { DeaccessionView } from "../deaccessions/queries";
import {
  DEACCESSION_STEPS,
  approvedBody,
  boardDecided,
  canComplete,
  checkLines,
  deaccessionAnswerText,
  decodeDeaccession,
  disposalOf,
  proposalBody,
} from "./GuidedDeaccession";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ITEM = "55555555-5555-4555-8555-555555555555";
const DEAC = "66666666-6666-4666-8666-666666666666";
const ME = "00000000-0000-4000-8000-0000000000ff";

function decoded(raw: Record<string, unknown>) {
  const a = decodeDeaccession(raw);
  if (a === undefined) throw new Error("expected answers");
  return a;
}

const BASE = {
  records: [{ recordId: ITEM, title: "Invented Chair" }],
  reason: "duplicate",
  reasonNote: " We have two ",
  donorNotice: "notified",
  notifiedOn: "2026-12-01",
  number: " 2026-D-1 ",
};

describe("the deaccession wizard's answers (S-475)", () => {
  it("proposes what was answered, and only a told donor carries a day", () => {
    expect(proposalBody(decoded(BASE), "2026-12-22")).toEqual({
      number: "2026-D-1",
      status: "proposed",
      recordIds: [ITEM],
      reason: "duplicate",
      reasonNote: "We have two",
      proposedOn: "2026-12-22",
      donorNotice: "notified",
      notifiedOn: "2026-12-01",
    });
    expect(
      proposalBody(decoded({ ...BASE, donorNotice: "to_notify" }), "2026-12-22"),
    ).not.toHaveProperty("notifiedOn");
  });

  it("records the board's decision only with its day and minute, by the person saving", () => {
    const board = decoded({ ...BASE, approval: "board", decidedOn: "2026-12-10", minute: " M4 " });
    expect(boardDecided(board, [])).toBe(true);
    expect(boardDecided(board, ["approval"])).toBe(false);
    expect(boardDecided({ ...board, minute: "" }, [])).toBe(false);
    expect(boardDecided({ ...board, approval: "later" }, [])).toBe(false);
    const approved = approvedBody(
      proposalBody(board, "2026-12-22"),
      { ...board, reviewed: "yes" },
      ME,
    );
    expect(approved).toMatchObject({
      status: "approved",
      approval: { kind: "board", by: ME, decidedOn: "2026-12-10", minute: "M4" },
      restrictionsReviewed: true,
    });
    expect(approvedBody(proposalBody(board, "2026-12-22"), board, ME)).not.toHaveProperty(
      "restrictionsReviewed",
    );
  });

  it("completes only with the board's decision, a dated disposal, a recipient and a told donor", () => {
    const ready = decoded({
      ...BASE,
      approval: "board",
      decidedOn: "2026-12-10",
      minute: "M4",
      method: "transfer",
      recipient: "Invented Museum",
      disposedOn: "2026-12-20",
      complete: "yes",
    });
    expect(disposalOf(ready, [])).toEqual({
      method: "transfer",
      recipient: "Invented Museum",
      disposedOn: "2026-12-20",
    });
    expect(canComplete(ready, [])).toBe(true);
    expect(canComplete({ ...ready, recipient: "" }, [])).toBe(false);
    expect(canComplete({ ...ready, method: "destruction", recipient: "" }, [])).toBe(true);
    expect(canComplete({ ...ready, disposedOn: "" }, [])).toBe(false);
    expect(canComplete({ ...ready, donorNotice: "to_notify" }, [])).toBe(false);
    expect(canComplete({ ...ready, complete: "no" }, [])).toBe(false);
    expect(canComplete(ready, ["disposal"])).toBe(false);
    expect(canComplete({ ...ready, approval: "later" }, [])).toBe(false);
    expect(decodeDeaccession({ records: [{ recordId: 3 }] })).toBeUndefined();
  });

  it("says in plain words what approval and completion will look at", () => {
    const view = {
      deaccession: {},
      version: 1,
      updatedAt: "",
      titles: { [ITEM]: "Invented Chair" },
      checks: [
        {
          recordId: ITEM,
          onAgreedLoan: true,
          inOpenExhibition: false,
          deedRestricted: true,
          published: false,
        },
      ],
      partsOpen: true,
    } as unknown as DeaccessionView;
    expect(checkLines(view)).toEqual([
      "Invented Chair is on an agreed loan: close the loan first.",
      "Invented Chair's deed of gift has restrictions: someone who may read deeds reads them before approving.",
      "Records filed under these, or scans of them, are published or waiting for review: name, withdraw or move them first.",
    ]);
  });
});

describe("Deaccession an item (S-475)", () => {
  it("proposes, records the board's approval and completes, one step at a time", async () => {
    const user = userEvent.setup();
    const views: Record<string, unknown>[] = [];
    const reply = (status: number, version: number) => (request: { body?: unknown }) => {
      const d = (request.body as { deaccession: Record<string, unknown> }).deaccession;
      views.push(d);
      return [
        status,
        {
          deaccession: { ...d, id: DEAC, organizationId: "o", proposedBy: ME },
          version,
          updatedAt: "2026-12-22T00:00:00Z",
          titles: { [ITEM]: "Invented Chair" },
          checks: [
            {
              recordId: ITEM,
              onAgreedLoan: false,
              inOpenExhibition: false,
              deedRestricted: false,
              published: false,
            },
          ],
          partsOpen: false,
        },
      ] as const;
    };
    let puts = 0;
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        { records: [{ recordId: ITEM, title: "Invented Chair", kind: "object" }], next: null },
      ],
      "GET /api/deaccessions": () => [200, { deaccessions: [] }],
      "POST /api/deaccessions": reply(201, 1),
      [`PUT /api/deaccessions/${DEAC}`]: (request) => {
        puts += 1;
        return reply(200, 1 + puts)(request);
      },
    });
    renderAt(`/sites/${SITE_1}/wizards/deaccession`);
    await screen.findByRole("heading", { name: "What is leaving the collection? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find an item/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: "Add Invented Chair" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Why is it leaving? (required)" });
    await user.click(screen.getByRole("button", { name: /Why is it leaving\?/ }));
    await user.click(await screen.findByRole("option", { name: "A duplicate" }));
    await user.type(screen.getByRole("textbox", { name: /The case for it/ }), "Two of them");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Should the donor be told? (required)" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Has it been approved?" });
    await user.click(screen.getByRole("button", { name: /Has it been approved\?/ }));
    await user.click(
      await screen.findByRole("option", { name: "The board (or governing body) has decided" }),
    );
    fireEvent.change(screen.getByLabelText("The day the board decided"), {
      target: { value: "2026-12-10" },
    });
    await user.type(screen.getByRole("textbox", { name: /Minute or resolution/ }), "Item 4");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "How will it leave?" });
    await user.click(screen.getByRole("button", { name: /How will it leave\?/ }));
    await user.click(await screen.findByRole("option", { name: "Destruction" }));
    fireEvent.change(screen.getByLabelText("The day it left"), { target: { value: "2026-12-20" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Is it finished?" });
    await user.click(screen.getByRole("button", { name: /Is it finished\?/ }));
    await user.click(await screen.findByRole("option", { name: /Yes, the items have gone/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is the deaccession number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Deaccession number/ }), "2026-D-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the deaccession" }));
    expect(
      await screen.findByText(/Saved deaccession 2026-D-1 as a completed deaccession/),
    ).toBeTruthy();
    expect(screen.getByText(/The board's approval is recorded/)).toBeTruthy();
    expect(screen.getByText(/Nothing stands in the way/)).toBeTruthy();
    expect(views.map((v) => v.status)).toEqual(["proposed", "approved", "completed"]);
    expect(views[2]).toMatchObject({
      approval: { kind: "board", by: ME, decidedOn: "2026-12-10", minute: "Item 4" },
      disposal: { method: "destruction", disposedOn: "2026-12-20" },
    });
    const ifMatch = sent
      .filter((s) => s.method === "PUT" && s.path.startsWith("/api/deaccessions/"))
      .map((s) => s.headers["if-match"]);
    expect(ifMatch).toEqual(['"v1"', '"v2"']);
  });

  it("stops where the server refuses a step, saying so, and never saves twice", async () => {
    const user = userEvent.setup();
    const DRAFT = "77777777-7777-4777-8777-777777777777";
    const answers = {
      records: [{ recordId: ITEM, title: "Invented Chair" }],
      reason: "duplicate",
      approval: "board",
      decidedOn: "2026-12-10",
      minute: "M4",
      number: "2026-D-2",
    };
    const sent = fakeServer({
      [`GET /api/wizard-drafts/${DRAFT}`]: () => [
        200,
        {
          draft: {
            id: DRAFT,
            wizard: "deaccession",
            label: "2026-D-2",
            version: 1,
            createdAt: "",
            updatedAt: "",
            contents: { answers, step: "number", notSure: [] },
          },
        },
      ],
      "GET /api/me": () => [200, me([A1])],
      "GET /api/deaccessions": () => [200, { deaccessions: [] }],
      "POST /api/deaccessions": () => [
        201,
        {
          deaccession: { id: DEAC, number: "2026-D-2", status: "proposed", recordIds: [ITEM] },
          version: 1,
          updatedAt: "",
          titles: { [ITEM]: "Invented Chair" },
          checks: [
            {
              recordId: ITEM,
              onAgreedLoan: true,
              inOpenExhibition: false,
              deedRestricted: false,
              published: false,
            },
          ],
        },
      ],
      [`PUT /api/deaccessions/${DEAC}`]: () => [
        422,
        {
          error: "invalid",
          issues: [{ path: ["deaccession"], code: "on_agreed_loan", message: "On a loan." }],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/deaccession?draft=${DRAFT}`);
    await screen.findByRole("heading", { name: "What is the deaccession number? (required)" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: "Save the deaccession" }));
    expect(
      await screen.findByText(/Saved deaccession 2026-D-2 as a proposed deaccession/),
    ).toBeTruthy();
    // Why, in the server's own words (S-1804).
    expect(screen.getByText(/the next step wasn't taken: On a loan\./)).toBeTruthy();
    expect(screen.getByText(/Invented Chair is on an agreed loan/)).toBeTruthy();
    expect(sent.filter((s) => s.method === "POST" && s.path === "/api/deaccessions")).toHaveLength(
      1,
    );
  });
});

describe("what the deaccession wizard keeps of the disposal (S-1804)", () => {
  const PLAN = {
    ...BASE,
    method: "transfer",
    recipient: "Invented Museum",
    disposedOn: "2026-12-20",
    disposalNote: "By van",
  };

  it("keeps a planned disposal in the proposal's notes until someone approves it", () => {
    expect(proposalBody(decoded(PLAN), "2026-12-22").notes).toBe(
      "Planned, once it is approved: Transfer to another institution to Invented Museum on 2026-12-20\nBy van",
    );
    // Not sure, or recorded in its own place with the board's decision: no note.
    expect(proposalBody(decoded(PLAN), "2026-12-22", ["disposal"])).not.toHaveProperty("notes");
    const board = decoded({ ...PLAN, approval: "board", decidedOn: "2026-12-10", minute: "M4" });
    expect(proposalBody(board, "2026-12-22")).not.toHaveProperty("notes");
  });

  it("names no recipient for a method that has none", () => {
    const changed = decoded({ ...PLAN, method: "destruction" });
    expect(disposalOf(changed, [])).toEqual({
      method: "destruction",
      disposedOn: "2026-12-20",
      note: "By van",
    });
    const step = DEACCESSION_STEPS.find((s) => s.key === "disposal");
    if (step === undefined) throw new Error("no step");
    expect(deaccessionAnswerText(step, changed)).not.toContain("Invented Museum");
  });

  it("says why it wasn't completed when the person said it is finished", async () => {
    const user = userEvent.setup();
    const DRAFT = "77777777-7777-4777-8777-777777777777";
    fakeServer({
      [`GET /api/wizard-drafts/${DRAFT}`]: () => [
        200,
        {
          draft: {
            id: DRAFT,
            wizard: "deaccession",
            label: "2026-D-3",
            version: 1,
            createdAt: "",
            updatedAt: "",
            contents: { answers: { ...PLAN, complete: "yes" }, step: "number", notSure: [] },
          },
        },
      ],
      "GET /api/me": () => [200, me([A1])],
      "GET /api/deaccessions": () => [200, { deaccessions: [] }],
      "POST /api/deaccessions": () => [
        201,
        {
          deaccession: { id: DEAC, number: "2026-D-3", status: "proposed", recordIds: [ITEM] },
          version: 1,
          updatedAt: "",
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/deaccession?draft=${DRAFT}`);
    await screen.findByRole("heading", { name: "What is the deaccession number? (required)" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: "Save the deaccession" }));
    expect(await screen.findByText(/it isn't marked completed/)).toBeTruthy();
  });
});
