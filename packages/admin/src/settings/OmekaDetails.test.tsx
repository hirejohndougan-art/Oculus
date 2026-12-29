// @vitest-environment jsdom
// Settings › Templates › Omeka details (S-222): the admin's button for
// S-183's move. The plan is shown before anything moves (fields to add,
// each record's values, the lines that stay and why); records whose notes
// don't mention Omeka and records waiting for review aren't ticked; the
// move sends only the plan's template version and the ticked records'
// IDs and shown versions, never a value or a line of the notes, after a
// confirmation and a recent sign-in; a changed template or record is
// reported, and the plan is made again after a move. System managers only.
// Text from the server is shown as text.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OMEKA_DETAIL_FIELDS } from "@oculus/core";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import {
  KEPT_REASONS,
  OMEKA_FIELD_LABELS,
  OMEKA_MOVE_LIMIT,
  firstSelection,
  moveBody,
  valueText,
  type OmekaPlan,
  type OmekaRecordPlan,
} from "./OmekaDetails";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };

const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const R3 = "33333333-3333-4333-8333-333333333333";
const R4 = "44444444-4444-4444-8444-444444444444";

const record = (over: Partial<OmekaRecordPlan> & { recordId: string }): OmekaRecordPlan => ({
  title: "An invented photograph",
  version: 4,
  waitingForReview: false,
  mentionsOmeka: true,
  moves: [],
  kept: [],
  changes: true,
  ...over,
});

const PLAN: OmekaPlan = {
  templateKey: "item",
  templateVersion: 7,
  notesField: "staff_notes",
  fieldsToAdd: ["identifier", "spatial", "subject_uri"],
  fieldsInTheWay: [],
  fieldsHeld: ["publisher"],
  mappingToAdd: [
    { field: "identifier", term: "identifier" },
    { field: "spatial", term: "spatial" },
  ],
  unmappedFields: [],
  mappingStored: true,
  records: [
    record({
      recordId: R1,
      title: "Depot <b>at</b> dusk (invented)",
      moves: [
        { field: "identifier", values: ["DS00X00N0001"] },
        { field: "spatial", values: ["Dickinson, Texas", "League City"] },
        {
          field: "subject_uri",
          values: [{ url: "http://id.loc.gov/authorities/subjects/sh00000000" }],
        },
      ],
      kept: [{ line: 4, field: "publisher", reason: "unreadable" }],
    }),
    record({
      recordId: R2,
      title: "A ledger with a Type line",
      version: 2,
      mentionsOmeka: false,
      moves: [{ field: "resource_type", values: ["Text"] }],
    }),
    record({
      recordId: R3,
      title: "Waiting for a reviewer",
      waitingForReview: true,
      moves: [{ field: "format", values: ["image/jpeg"] }],
    }),
    record({
      recordId: R4,
      title: "Only kept lines",
      changes: false,
      kept: [{ line: 2, field: "temporal", reason: "has_value" }],
    }),
  ],
};

const TEMPLATE = {
  key: "item",
  version: 7,
  template: {
    key: "item",
    organizationId: ORG_A,
    label: "Item",
    appliesTo: ["object"],
    fields: [
      {
        key: "staff_notes",
        label: "Staff notes",
        kind: "text",
        required: false,
        repeatable: false,
        visibility: "staff",
        inherited: false,
      },
    ],
  },
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}, who: object = admin) {
  return fakeServer({
    "GET /api/me": [200, who],
    "GET /api/templates": [200, { templates: [TEMPLATE] }],
    "GET /api/templates/item": [200, TEMPLATE],
    "GET /api/templates/item/omeka-details": [200, PLAN],
    ...routes,
  });
}

const MOVED = {
  templateKey: "item",
  fieldsAdded: ["identifier", "spatial", "subject_uri"],
  templateVersion: 8,
  mappingAdded: PLAN.mappingToAdd,
  records: [{ recordId: R1, outcome: "saved", fields: ["identifier", "spatial", "subject_uri"] }],
};

describe("the Omeka details screen", () => {
  it("is linked from the template", async () => {
    server();
    renderAt("/settings/templates/item");
    const link = await screen.findByRole("link", { name: "Omeka details in staff notes" });
    expect(link.getAttribute("href")).toBe("/settings/templates/item/omeka-details");
  });

  it("shows the plan before moving: fields, values, the lines that stay and why", async () => {
    server();
    const { container } = renderAt("/settings/templates/item/omeka-details");
    expect(await screen.findByRole("heading", { name: "Omeka details for item" })).toBeTruthy();
    expect(screen.getByText("Identifier, Place covered, Subject heading (LCSH)")).toBeTruthy();
    // A field records still hold values under is said, not offered (S-1824).
    expect(screen.getByText(/Held: records still hold values/)).toBeTruthy();
    expect(screen.getByText("Publisher")).toBeTruthy();
    const first = screen.getByRole("listitem", { name: "Depot <b>at</b> dusk (invented)" });
    // Text, never markup.
    expect(container.querySelector("b")).toBeNull();
    expect(within(first).getByText("DS00X00N0001")).toBeTruthy();
    expect(within(first).getByText("Dickinson, Texas; League City")).toBeTruthy();
    // An address is shown, never made a link.
    expect(
      within(first).getByText("http://id.loc.gov/authorities/subjects/sh00000000"),
    ).toBeTruthy();
    expect(within(first).queryByRole("link")).toBeNull();
    expect(
      within(first).getByText(
        `Line 4 (Publisher) stays in the staff notes: ${KEPT_REASONS.unreadable ?? ""}.`,
      ),
    ).toBeTruthy();
    const kept = screen.getByRole("listitem", { name: "Only kept lines" });
    expect(within(kept).getByText(/Line 2 \(Time period\) stays/)).toBeTruthy();
    expect(within(kept).getByText("Nothing of it would move.")).toBeTruthy();
  });

  it("ticks only records whose notes mention Omeka and that wait for no review", async () => {
    server();
    renderAt("/settings/templates/item/omeka-details");
    const r1 = await screen.findByRole("checkbox", { name: /Depot/ });
    const r2 = screen.getByRole("checkbox", { name: /A ledger/ });
    const r3 = screen.getByRole("checkbox", { name: /Waiting for a reviewer/ });
    const r4 = screen.getByRole("checkbox", { name: /Only kept lines/ });
    expect((r1 as HTMLInputElement).checked).toBe(true);
    expect((r2 as HTMLInputElement).checked).toBe(false);
    expect((r3 as HTMLInputElement).checked).toBe(false);
    expect((r3 as HTMLInputElement).disabled).toBe(true);
    expect((r4 as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/don't mention Omeka: check these/)).toBeTruthy();
    expect(screen.getByText(/already waits for review/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Move the details of 1 record" })).toBeTruthy();
  });

  it("moves only after a confirmation and a recent sign-in, sending IDs and versions only, then plans again", async () => {
    const user = userEvent.setup();
    let posts = 0;
    let plans = 0;
    const sent = server({
      "GET /api/templates/item/omeka-details": () => {
        plans++;
        return [200, PLAN];
      },
      "POST /api/templates/item/omeka-details": () => {
        posts++;
        return posts === 1 ? [403, { error: "reauthentication_required" }] : [200, MOVED];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/templates/item/omeka-details");
    // The person ticks the record whose notes don't mention Omeka too.
    await user.click(await screen.findByRole("checkbox", { name: /A ledger/ }));
    await user.click(screen.getByRole("button", { name: "Move the details of 2 records" }));
    // Nothing is sent before the confirmation.
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(0);
    expect(screen.getByText(/gains 3 public fields: Identifier, Place covered/)).toBeTruthy();
    expect(screen.getByText(/Dublin Core gains Identifier as identifier/)).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Records to move" })).getAllByRole("listitem"),
    ).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Move them" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(posts).toBe(2);
    });
    const post = sent
      .filter((s) => s.method === "POST" && s.path === "/api/templates/item/omeka-details")
      .at(-1);
    expect(post?.body).toEqual({
      expectedTemplateVersion: 7,
      records: [
        { recordId: R1, version: 4 },
        { recordId: R2, version: 2 },
      ],
    });
    expect(await screen.findByText(/Done\. Fields added: Identifier/)).toBeTruthy();
    expect(screen.getByText(/Moved: 1\. Waiting for a reviewer: 0\./)).toBeTruthy();
    await waitFor(() => {
      expect(plans).toBe(2);
    });
  });

  it("locks the ticks while the password form is open, and sends the ticks shown", async () => {
    const user = userEvent.setup();
    let posts = 0;
    const sent = server({
      "POST /api/templates/item/omeka-details": () => {
        posts++;
        return posts === 1 ? [403, { error: "reauthentication_required" }] : [200, MOVED];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/templates/item/omeka-details");
    await user.click(await screen.findByRole("button", { name: "Move the details of 1 record" }));
    await user.click(screen.getByRole("button", { name: "Move them" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    const r1 = screen.getByRole("checkbox", { name: /Depot/ });
    const r2 = screen.getByRole("checkbox", { name: /A ledger/ });
    expect((r1 as HTMLInputElement).disabled).toBe(true);
    expect((r2 as HTMLInputElement).disabled).toBe(true);
    // Cancelling drops the waiting move and frees the ticks.
    // (The confirmation's Cancel comes first; the password form's second.)
    const [cancelMove] = screen.getAllByRole("button", { name: "Cancel" });
    if (cancelMove === undefined) throw new Error("no Cancel");
    await user.click(cancelMove);
    await waitFor(() => {
      expect((r1 as HTMLInputElement).disabled).toBe(false);
    });
    await user.click(r1);
    await user.click(r2);
    await user.click(screen.getByRole("button", { name: "Move the details of 1 record" }));
    await user.click(screen.getByRole("button", { name: "Move them" }));
    await waitFor(() => {
      expect(posts).toBe(2);
    });
    const posted = sent.filter(
      (s) => s.method === "POST" && s.path === "/api/templates/item/omeka-details",
    );
    expect(posted.at(-1)?.body).toEqual({
      expectedTemplateVersion: 7,
      records: [{ recordId: R2, version: 2 }],
    });
  });

  it("explains a template with no staff notes field, and an unknown one", async () => {
    server({
      "GET /api/templates/item/omeka-details": [
        422,
        {
          error: "invalid",
          issues: [{ path: ["options", "notesField"], code: "not_staff_notes", message: "x" }],
        },
      ],
      "GET /api/templates/gone/omeka-details": [
        422,
        {
          error: "invalid",
          issues: [{ path: ["options", "templateKey"], code: "unknown_template", message: "x" }],
        },
      ],
    });
    renderAt("/settings/templates/item/omeka-details");
    expect(await screen.findByText(/no staff-only notes field called staff_notes/)).toBeTruthy();
    cleanup();
    renderAt("/settings/templates/gone/omeka-details");
    expect(await screen.findByText(/There is no template with that key/)).toBeTruthy();
  });

  it("says when the template or a record changed after the plan, and plans again on request", async () => {
    const user = userEvent.setup();
    let plans = 0;
    server({
      "GET /api/templates/item/omeka-details": () => {
        plans++;
        return [200, PLAN];
      },
      "POST /api/templates/item/omeka-details": [409, { error: "version_conflict", issues: [] }],
    });
    renderAt("/settings/templates/item/omeka-details");
    await user.click(await screen.findByRole("button", { name: "Move the details of 1 record" }));
    await user.click(screen.getByRole("button", { name: "Move them" }));
    expect(await screen.findByText(/changed after this plan was made/)).toBeTruthy();
    // Made again at once (part of a move may have been saved), and on request.
    await waitFor(() => {
      expect(plans).toBe(2);
    });
    await user.click(screen.getByRole("button", { name: "Plan again" }));
    await waitFor(() => {
      expect(plans).toBe(3);
    });
  });

  it("lists records the move left alone with why", async () => {
    const user = userEvent.setup();
    server({
      "POST /api/templates/item/omeka-details": [
        200,
        {
          ...MOVED,
          records: [{ recordId: R1, outcome: "version_conflict", fields: [] }],
        },
      ],
    });
    renderAt("/settings/templates/item/omeka-details");
    await user.click(await screen.findByRole("button", { name: "Move the details of 1 record" }));
    await user.click(screen.getByRole("button", { name: "Move them" }));
    expect(await screen.findByText(/changed after the plan was made\. Plan again\./)).toBeTruthy();
  });

  it("says there is nothing to move", async () => {
    server({
      "GET /api/templates/item/omeka-details": [
        200,
        { ...PLAN, fieldsToAdd: [], mappingToAdd: [], records: [] },
      ],
    });
    renderAt("/settings/templates/item/omeka-details");
    expect(await screen.findByText(/Nothing to move/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Move the details/ })).toBeNull();
  });

  it("is for system managers only", async () => {
    const sent = server({}, { ...admin, systemAdmin: false });
    renderAt("/settings/templates/item/omeka-details");
    expect(await screen.findByText(/Only system managers can see or change/)).toBeTruthy();
    expect(sent.some((s) => s.path.includes("omeka-details"))).toBe(false);
  });

  it("refuses a key that isn't a template key without asking the server", async () => {
    const sent = server();
    renderAt("/settings/templates/..%2Fsystem/omeka-details");
    expect(await screen.findByText(/There is no template with that key/)).toBeTruthy();
    expect(sent.some((s) => s.path.includes("omeka-details"))).toBe(false);
  });
});

describe("the move's parts", () => {
  it("doesn't tick again a record the person unticked", () => {
    expect([...firstSelection(PLAN, new Set([R1]))]).toEqual([]);
    expect([...firstSelection(PLAN)]).toEqual([R1]);
  });

  it("names the nine fields as core does", () => {
    expect(Object.fromEntries(OMEKA_DETAIL_FIELDS.map((f) => [f.key, f.label]))).toEqual(
      OMEKA_FIELD_LABELS,
    );
  });

  it("never names more than the limit, nor a record waiting for review or with nothing to move", () => {
    const many: OmekaPlan = {
      ...PLAN,
      records: Array.from({ length: OMEKA_MOVE_LIMIT + 5 }, (_, i) =>
        record({ recordId: `r${String(i)}`, version: i + 1 }),
      ),
    };
    const ticked = firstSelection(many);
    expect(ticked.size).toBe(OMEKA_MOVE_LIMIT);
    const all = new Set(many.records.map((r) => r.recordId));
    expect(moveBody(many, all).records).toHaveLength(OMEKA_MOVE_LIMIT);
    // Ticked by hand or not, a record waiting for review or with nothing to move isn't sent.
    expect(moveBody(PLAN, new Set([R1, R2, R3, R4])).records.map((r) => r.recordId)).toEqual([
      R1,
      R2,
    ]);
    expect(Object.keys(moveBody(PLAN, new Set([R1])))).toEqual([
      "expectedTemplateVersion",
      "records",
    ]);
  });

  it("shows a link value as its label and address", () => {
    expect(valueText("Text")).toBe("Text");
    expect(valueText({ url: "http://id.loc.gov/x", label: "Railroads" })).toBe(
      "Railroads (http://id.loc.gov/x)",
    );
    expect(valueText({ url: "http://id.loc.gov/x" })).toBe("http://id.loc.gov/x");
  });
});
