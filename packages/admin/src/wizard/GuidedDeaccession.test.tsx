// @vitest-environment jsdom
// The guided deaccession (S-475) on the wizard framework (T-179): a new one
// is only proposed; one under way asks what it needs next (the decision, or
// how it leaves); the proposer isn't offered approval; the server's reasons
// are shown; and one changed since it was read is never decided. Every name
// here is invented.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Handler, type Reply } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { Deaccession, DeaccessionView } from "../deaccessions/queries";
import { todayText } from "./AddLoan";
import {
  DEACCESSION_EMPTY,
  carryOn,
  deaccessionSteps,
  decodeDeaccession,
  guidedBody,
} from "./GuidedDeaccession";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const D = "12121212-1212-4212-8212-121212121212";
const LANTERN = "11111111-1111-4111-8111-111111111111";
const PROPOSER = "22222222-2222-4222-8222-222222222222";
const ME = "00000000-0000-4000-8000-0000000000ff";

const CLEAR = {
  recordId: LANTERN,
  onAgreedLoan: false,
  inOpenExhibition: false,
  deedRestricted: false,
  published: false,
};

function view(
  extra: Partial<Deaccession> = {},
  checks: Partial<typeof CLEAR> = {},
  version = 1,
): DeaccessionView {
  return {
    deaccession: {
      id: D,
      organizationId: "33333333-3333-4333-8333-333333333333",
      number: "2026-D-1",
      status: "proposed",
      recordIds: [LANTERN],
      reason: "duplicate",
      reasonNote: "A second lantern.",
      proposedBy: PROPOSER,
      proposedOn: "2026-12-01",
      donorNotice: "not_needed",
      ...extra,
    },
    version,
    updatedAt: "2026-12-07T10:00:00.000Z",
    checks: [{ ...CLEAR, ...checks }],
    titles: { [LANTERN]: "Invented lantern" },
  };
}

function server(one: DeaccessionView | undefined, routes: Record<string, Reply | Handler> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/deaccessions": [200, { deaccessions: one === undefined ? [] : [one] }],
    ...(one === undefined ? {} : { [`GET /api/deaccessions/${D}`]: [200, one] satisfies Reply }),
    ...routes,
  });
}

type User = ReturnType<typeof userEvent.setup>;
const next = (user: User) => user.click(screen.getByRole("button", { name: "Next" }));
async function pick(user: User, label: RegExp, option: string) {
  await user.click(screen.getByRole("button", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

const WIZARD = `/sites/${SITE_1}/wizards/deaccession`;

describe("proposing (S-475)", () => {
  it("asks what, why and the donor, and saves a proposal only, with what the checks found", async () => {
    const user = userEvent.setup();
    const sent = server(undefined, {
      "GET /api/records?q=lantern&limit=25": [
        200,
        { records: [{ recordId: LANTERN, title: "Invented lantern", kind: "object" }], next: null },
      ],
      "POST /api/deaccessions": [201, view({}, { onAgreedLoan: true })],
    });
    renderAt(WIZARD);
    await screen.findByText("None are under way, so this starts a new one.");
    await next(user);
    await screen.findByRole("heading", { name: "What should leave the collection? (required)" });
    await user.type(
      screen.getByRole("searchbox", { name: "Find a record to add" }),
      "lantern{Enter}",
    );
    await user.click(await screen.findByRole("button", { name: "Add Invented lantern" }));
    await next(user);
    await pick(user, /Reason/, "A duplicate");
    await user.type(screen.getByRole("textbox", { name: /The case for it/ }), "A second lantern.");
    await next(user);
    await pick(user, /The donor/, "The donor is to be told");
    await next(user);
    await user.type(screen.getByRole("textbox", { name: /Deaccession number/ }), "2026-D-1");
    await next(user);
    await user.click(await screen.findByRole("button", { name: "Save this step" }));
    expect(await screen.findByText(/Saved deaccession 2026-D-1 as a proposal/)).toBeTruthy();
    expect(
      screen.getByText("On an agreed loan, which has to be closed first: Invented lantern."),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Carry on with this deaccession" }).getAttribute("href"),
    ).toBe(`${WIZARD}?deaccession=${D}`);
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({
      deaccession: {
        number: "2026-D-1",
        status: "proposed",
        recordIds: [LANTERN],
        reason: "duplicate",
        reasonNote: "A second lantern.",
        proposedOn: todayText(),
        donorNotice: "to_notify",
      },
    });
  });
});

describe("deciding", () => {
  it("records the board's decision once the deed's restrictions are read", async () => {
    const user = userEvent.setup();
    const one = view({}, { deedRestricted: true }, 3);
    const sent = server(one, {
      [`PUT /api/deaccessions/${D}`]: [200, view({ status: "approved" }, {}, 4)],
    });
    renderAt(WIZARD);
    await user.click(await screen.findByRole("button", { name: "Carry on with 2026-D-1" }));
    await screen.findByText("2026-D-1 (Proposed)");
    await next(user);
    await screen.findByRole("heading", { name: "What did the checks find?" });
    await screen.findByText(/The deed of gift has restrictions to read/);
    await next(user);
    await pick(user, /The decision/, "The board approved it (I record its decision)");
    fireEvent.change(screen.getByLabelText("The board decided on"), {
      target: { value: "2026-12-10" },
    });
    await user.type(screen.getByRole("textbox", { name: /Minute or resolution/ }), "Item 4");
    await next(user);
    await screen.findByRole("heading", {
      name: "Have you read the deed's restrictions? (required)",
    });
    // "Not yet" is no answer: it can't be approved until they are read.
    await pick(user, /I have read/, "Not yet");
    await next(user);
    await screen.findByText(/Still needed before saving/);
    await user.click(
      screen.getByRole("button", { name: "Edit: Have you read the deed's restrictions?" }),
    );
    await pick(user, /I have read/, "Yes, they allow this");
    await user.click(screen.getByRole("button", { name: "Back to the review" }));
    await user.click(await screen.findByRole("button", { name: "Save this step" }));
    await screen.findByText(/Saved deaccession 2026-D-1 as approved/);
    const put = sent.find((s) => s.method === "PUT" && s.path.startsWith("/api/deaccessions/"));
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toMatchObject({
      deaccession: {
        status: "approved",
        recordIds: [LANTERN],
        reason: "duplicate",
        restrictionsReviewed: true,
        approval: { kind: "board", by: ME, decidedOn: "2026-12-10", minute: "Item 4" },
      },
    });
  });

  it("doesn't offer approval to the one who proposed it, and shows the server's reasons", async () => {
    const user = userEvent.setup();
    server(view({ proposedBy: ME }), {
      [`PUT /api/deaccessions/${D}`]: [
        400,
        {
          error: "invalid",
          issues: [{ path: [], code: "on_agreed_loan", message: "Close the loan first." }],
        },
      ],
    });
    renderAt(`${WIZARD}?deaccession=${D}`);
    await screen.findByText("2026-D-1 (Proposed)");
    await next(user);
    await screen.findByText(/Nothing stops it/);
    await next(user);
    await screen.findByText(/You proposed this one/);
    await user.click(screen.getByRole("button", { name: /The decision/ }));
    expect(screen.queryByRole("option", { name: /I approve it/ })).toBeNull();
    await user.click(
      await screen.findByRole("option", { name: "It was turned down: it stays in the collection" }),
    );
    await next(user);
    await user.click(await screen.findByRole("button", { name: "Save this step" }));
    expect(await screen.findByText("Close the loan first.")).toBeTruthy();
  });

  it("saves nothing when it changed since it was read", async () => {
    const user = userEvent.setup();
    let now = view();
    const sent = server(view(), { [`GET /api/deaccessions/${D}`]: () => [200, now] });
    renderAt(`${WIZARD}?deaccession=${D}`);
    await screen.findByText("2026-D-1 (Proposed)");
    await next(user);
    await next(user);
    await pick(user, /The decision/, "I approve it, as the second person");
    await next(user);
    now = view({ reasonNote: "Something else." }, {}, 2);
    await user.click(await screen.findByRole("button", { name: "Save this step" }));
    expect(await screen.findByText(/nothing was saved/)).toBeTruthy();
    expect(sent.some((s) => s.method === "PUT" && s.path.startsWith("/api/deaccessions/"))).toBe(
      false,
    );
  });
});

describe("how it leaves", () => {
  const approved = view(
    {
      status: "approved",
      donorNotice: "to_notify",
      approval: { kind: "board", by: PROPOSER, decidedOn: "2026-12-05", minute: "Item 4" },
    },
    {},
    2,
  );

  it("asks who receives it and what it brought in only when the method needs them", () => {
    const keys = (method: string) =>
      deaccessionSteps({ ...carryOn(approved), method }).map((s) => s.key);
    expect(keys("destruction")).toEqual(["start", "method", "told", "left"]);
    expect(keys("sale")).toEqual(["start", "method", "recipient", "proceeds", "told", "left"]);
  });

  it("completes it with the recipient, the money, the day and the donor told", () => {
    const a = {
      ...carryOn(approved),
      method: "sale",
      recipient: "Invented Museum",
      proceeds: "50.00",
      currency: "usd",
      fund: "Collection care",
      notifiedOn: "2026-12-08",
      finished: "yes",
      disposedOn: "2026-12-09",
    };
    expect(guidedBody(a, [], approved, ME)).toMatchObject({
      status: "completed",
      completedOn: todayText(),
      donorNotice: "notified",
      notifiedOn: "2026-12-08",
      approval: approved.deaccession.approval,
      disposal: {
        method: "sale",
        recipient: "Invented Museum",
        proceeds: "50.00",
        currency: "USD",
        proceedsFund: "Collection care",
        disposedOn: "2026-12-09",
      },
    });
    // Not yet: what is known is kept, and it stays approved.
    const later = guidedBody({ ...a, finished: "no" }, ["proceeds", "told"], approved, ME);
    expect(later).toMatchObject({ status: "approved", donorNotice: "to_notify" });
    expect(later.disposal).toEqual({ method: "sale", recipient: "Invented Museum" });
  });

  it("picks an unfinished wizard up at the step it reached, not at a new one's", async () => {
    const id = "44444444-4444-4444-8444-444444444444";
    server(approved, {
      [`GET /api/wizard-drafts/${id}`]: [
        200,
        {
          draft: {
            id,
            wizard: "deaccession",
            label: "2026-D-1",
            version: 2,
            createdAt: "2026-12-08T10:00:00.000Z",
            updatedAt: "2026-12-08T10:00:00.000Z",
            contents: {
              step: "recipient",
              notSure: [],
              answers: { ...carryOn(approved), method: "transfer" },
            },
          },
        },
      ],
    });
    renderAt(`${WIZARD}?draft=${id}`);
    await screen.findByRole("heading", { name: "Who receives it? (required)" });
  });

  it("reads back only its own shape", () => {
    expect(decodeDeaccession({ ...DEACCESSION_EMPTY, stage: "completed" })).toBeUndefined();
    expect(decodeDeaccession({ records: [{ id: 1 }] })).toBeUndefined();
    expect(decodeDeaccession({ ...carryOn(approved) })).toMatchObject({ stage: "approved" });
  });
});
