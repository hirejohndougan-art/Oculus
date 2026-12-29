// @vitest-environment jsdom
// Saved sets (T-147d, D-353): the list and a new set, a set's page (names
// as text, its owner's changes sent whole with the working site, the hidden
// records never dropped), a batch edit previewed, applied to the ticked
// records and undone, and a batch publish only after its confirmation.
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Handler, type Reply } from "../testing.fixtures";
import { A1, TEMPLATES_REPLY, TYPES_REPLY } from "../records/records.fixtures";
import { shownValue } from "./BatchPanels";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SET = "44444444-4444-4444-8444-444444444444";
const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const XSS = "<img src=x onerror=alert(1)>";

const VIEW = {
  id: SET,
  name: `Lanterns ${XSS}`,
  shared: false,
  mine: true,
  size: 2,
  version: 3,
  updatedAt: "2026-12-07T10:00:00.000Z",
  query: "lantern",
  records: [
    { id: R1, kind: "object", title: `Invented lantern ${XSS}` },
    { id: R2, kind: "object", title: "Invented ledger" },
  ],
  hidden: 0,
};

function server(routes: Record<string, Reply | Handler> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/sets": [200, { sets: [VIEW] }],
    [`GET /api/sets/${SET}`]: [200, { set: VIEW }],
    ...routes,
  });
}

describe("Sets", () => {
  it("lists the sets with names as text, and makes a new one with the working site", async () => {
    const sent = server();
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/sets`);
    const link = await screen.findByRole("link", { name: VIEW.name });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/sets/${SET}`);
    expect(container.querySelector("img")).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Ledgers");
    await user.click(screen.getByRole("button", { name: "Make the set" }));
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.path).toMatch(/^\/api\/sets\/[0-9a-f-]{36}$/);
    expect(put?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(put?.body).toEqual({
      name: "Ledgers",
      shared: false,
      contents: { recordIds: [] },
      expectedVersion: 0,
    });
  });

  it("saves its owner's changes whole: a record taken out, the search kept", async () => {
    const sent = server({
      [`PUT /api/sets/${SET}`]: [200, { set: { ...VIEW, version: 4 } }],
    });
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/sets/${SET}`);
    await user.click(await screen.findByRole("button", { name: "Take Invented ledger out" }));
    await user.click(screen.getByRole("button", { name: "Save the set" }));
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      name: VIEW.name,
      shared: false,
      contents: { query: "lantern", recordIds: [R1] },
      expectedVersion: 3,
    });
    expect(container.querySelector("img")).toBeNull();
  });

  it("doesn't let a save drop records the reader can't see here", async () => {
    server({ [`GET /api/sets/${SET}`]: [200, { set: { ...VIEW, hidden: 2 } }] });
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    expect(await screen.findByText(/also holds 2 records you can't see here/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save the set" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Take .* out/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Save a copy for yourself" })).toBeTruthy();
  });

  it("lets its owner save a set without the records deleted since (S-1436)", async () => {
    const sent = server({
      [`GET /api/sets/${SET}`]: [200, { set: { ...VIEW, deleted: 1 } }],
      [`PUT /api/sets/${SET}`]: [200, { set: { ...VIEW, version: 4 } }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    expect(await screen.findByText(/1 record of this set was deleted since/)).toBeTruthy();
    expect(screen.queryByText(/you can't see here/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save the set" }));
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      name: VIEW.name,
      shared: false,
      contents: { query: "lantern", recordIds: VIEW.records.map((r) => r.id) },
      expectedVersion: 3,
    });
    expect(await screen.findByRole("button", { name: "Save the set" })).toBeTruthy();
    expect(screen.queryByText(/deleted since/)).toBeNull();
  });

  it("previews a batch edit, saves the ticked records at their versions, and undoes them", async () => {
    const sent = server({
      [`POST /api/sets/${SET}/batch-edit/preview`]: [
        200,
        {
          rows: [
            {
              id: R1,
              title: `Invented lantern ${XSS}`,
              version: 5,
              editable: true,
              changes: [{ field: "note", before: "old", after: "new" }],
              issues: [],
            },
            {
              id: R2,
              title: "Invented ledger",
              version: 2,
              editable: false,
              changes: [{ field: "note", before: null, after: "new" }],
              issues: [],
            },
          ],
          total: 2,
        },
      ],
      [`POST /api/sets/${SET}/batch-edit/apply`]: [
        200,
        { results: [{ id: R1, outcome: "saved", from: 5, to: 6 }] },
      ],
      [`POST /api/sets/${SET}/batch-edit/undo`]: [
        200,
        { results: [{ id: R1, outcome: "restored" }] },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Change a field across the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: /Field$/ }));
    await user.click(await screen.findByRole("option", { name: "Note (note)" }));
    await user.type(within(panel).getByRole("textbox", { name: "Value" }), "new");
    await user.click(within(panel).getByRole("button", { name: "Preview the change" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Save the 1 ticked record" }),
    );
    const preview = sent.find((s) => s.path.endsWith("/batch-edit/preview"));
    expect(preview?.body).toEqual({ edits: [{ field: "note", op: "set", value: "new" }] });
    const apply = sent.find((s) => s.path.endsWith("/batch-edit/apply"));
    expect(apply?.headers["x-oculus-site"]).toBe(SITE_1);
    expect(apply?.body).toEqual({
      edits: [{ field: "note", op: "set", value: "new" }],
      records: [{ id: R1, version: 5 }],
    });
    expect(await within(panel).findByText(/: Saved/)).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: "Undo this batch (1 record)" }));
    const undo = sent.find((s) => s.path.endsWith("/batch-edit/undo"));
    expect(undo?.body).toEqual({ steps: [{ id: R1, from: 5, to: 6 }] });
    expect(await within(panel).findByText(/: Put back/)).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
  });

  it("saves only the change that was previewed, never what was typed since (S-2000)", async () => {
    const sent = server({
      [`POST /api/sets/${SET}/batch-edit/preview`]: [
        200,
        {
          rows: [
            {
              id: R1,
              title: "Invented lantern",
              version: 5,
              editable: true,
              changes: [{ field: "note", before: null, after: "new" }],
              issues: [],
            },
          ],
          total: 1,
        },
      ],
      [`POST /api/sets/${SET}/batch-edit/apply`]: [
        200,
        { results: [{ id: R1, outcome: "saved", from: 5, to: 6 }] },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Change a field across the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: /Field$/ }));
    await user.click(await screen.findByRole("option", { name: "Note (note)" }));
    const value = within(panel).getByRole("textbox", { name: "Value" });
    await user.type(value, "new");
    await user.click(within(panel).getByRole("button", { name: "Preview the change" }));
    const save = { name: "Save the 1 ticked record" };
    expect(await within(panel).findByRole("button", save)).toBeTruthy();
    await user.type(value, "er");
    expect(within(panel).queryByRole("button", save)).toBeNull();
    await user.type(value, "{Backspace}{Backspace}");
    await user.click(within(panel).getByRole("button", save));
    expect(sent.find((s) => s.path.endsWith("/batch-edit/apply"))?.body).toMatchObject({
      edits: [{ field: "note", op: "set", value: "new" }],
    });
  });

  it("says a set is shared with another site's staff, and what saving it here does (S-2003)", async () => {
    const elsewhere = { ...VIEW, shared: true, sharedElsewhere: true };
    server({
      "GET /api/sets": [200, { sets: [elsewhere] }],
      [`GET /api/sets/${SET}`]: [200, { set: elsewhere }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets`);
    expect(await screen.findByText("Yours, shared with another site's staff")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: VIEW.name }));
    expect(
      await screen.findByText(/Saved from here, it is shared with .* staff instead/),
    ).toBeTruthy();
    expect(screen.getByText(/yours, shared with another site's staff/)).toBeTruthy();
  });

  it("takes no typing while a save is on its way, which its answer would undo (S-2003)", async () => {
    server({ [`PUT /api/sets/${SET}`]: [200, { set: { ...VIEW, name: "Lamps", version: 4 } }] });
    const answer = globalThis.fetch;
    let go: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      go = resolve;
    });
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (init.method === "PUT") await held;
      return answer(input, init);
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const name = await screen.findByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Lamps");
    await user.click(screen.getByRole("button", { name: "Save the set" }));
    expect(name).toHaveProperty("readOnly", true);
    go();
    await vi.waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Name" })).toHaveProperty("readOnly", false);
    });
  });

  it("doesn't call a set missing when it couldn't be read (S-2003)", async () => {
    server({ [`GET /api/sets/${SET}`]: [503, { error: "unavailable" }] });
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    expect(await screen.findByRole("link", { name: "Back to sets" })).toBeTruthy();
    expect(screen.queryByText("Set not found")).toBeNull();
  });

  it("takes two changes of the same record back one after the other, the last first (S-1435)", async () => {
    let version = 5;
    const sent = server({
      [`POST /api/sets/${SET}/batch-edit/preview`]: () => [
        200,
        {
          rows: [
            {
              id: R1,
              title: "Invented lantern",
              version,
              editable: true,
              changes: [{ field: "note", before: "old", after: "new" }],
              issues: [],
            },
          ],
          total: 1,
        },
      ],
      [`POST /api/sets/${SET}/batch-edit/apply`]: () => {
        version += 1;
        return [200, { results: [{ id: R1, outcome: "saved", from: version - 1, to: version }] }];
      },
      // As the server has it: a record is named once, at the version it is at.
      [`POST /api/sets/${SET}/batch-edit/undo`]: (request) => {
        const { steps } = request.body as { steps: { id: string; to: number }[] };
        if (steps.length !== 1 || steps[0]?.to !== version) {
          return [422, { error: "invalid", issues: [] }];
        }
        version += 1;
        return [200, { results: [{ id: R1, outcome: "restored" }] }];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Change a field across the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: /Field$/ }));
    await user.click(await screen.findByRole("option", { name: "Note (note)" }));
    for (const typed of ["new", "er"]) {
      await user.type(within(panel).getByRole("textbox", { name: "Value" }), typed);
      await user.click(within(panel).getByRole("button", { name: "Preview the change" }));
      await user.click(
        await within(panel).findByRole("button", { name: "Save the 1 ticked record" }),
      );
      expect(await within(panel).findByText(/: Saved/)).toBeTruthy();
    }
    const name = "Undo this batch (1 record)";
    await user.click(within(panel).getByRole("button", { name }));
    expect(await within(panel).findByText(/: Put back/)).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name }));
    await vi.waitFor(() => {
      expect(within(panel).queryByRole("button", { name })).toBeNull();
    });
    expect(sent.filter((s) => s.path.endsWith("/batch-edit/undo")).map((s) => s.body)).toEqual([
      { steps: [{ id: R1, from: 6, to: 7 }] },
      { steps: [{ id: R1, from: 5, to: 8 }] },
    ]);
  });

  it("sends the ticked records in calls as big as the server's limit, and again those it didn't reach (S-425)", async () => {
    const R3 = "33333333-3333-4333-8333-333333333333";
    const row = (id: string, title: string) => ({
      id,
      title,
      version: 1,
      editable: true,
      changes: [{ field: "note", before: "old", after: "new" }],
      issues: [],
    });
    const sent = server({
      [`POST /api/sets/${SET}/batch-edit/preview`]: [
        200,
        {
          rows: [row(R1, "Invented one"), row(R2, "Invented two"), row(R3, "Invented three")],
          total: 3,
          limit: 2,
        },
      ],
      // The first call has time for only its first record.
      [`POST /api/sets/${SET}/batch-edit/apply`]: (request) => {
        const records = (request.body as { records: { id: string }[] }).records;
        return [
          200,
          {
            results: records.map((r, i) =>
              i === 0
                ? { id: r.id, outcome: "saved", from: 1, to: 2 }
                : { id: r.id, outcome: "not_reached" },
            ),
          },
        ];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Change a field across the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: /Field$/ }));
    await user.click(await screen.findByRole("option", { name: "Note (note)" }));
    await user.type(within(panel).getByRole("textbox", { name: "Value" }), "new");
    await user.click(within(panel).getByRole("button", { name: "Preview the change" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Save the 3 ticked records" }),
    );
    expect(await within(panel).findByText(/Invented three: Saved/)).toBeTruthy();
    const calls = sent
      .filter((s) => s.path.endsWith("/batch-edit/apply"))
      .map((s) => (s.body as { records: { id: string }[] }).records.map((r) => r.id));
    expect(calls).toEqual([[R1, R2], [R2, R3], [R3]]);
    expect(within(panel).queryByText(/Not reached/)).toBeNull();
    expect(within(panel).getByRole("button", { name: "Undo this batch (3 records)" })).toBeTruthy();
  });

  it("keeps what the first calls did, and offers to undo it, when a later call fails (S-425)", async () => {
    const R3 = "33333333-3333-4333-8333-333333333333";
    const row = (id: string, title: string) => ({
      id,
      title,
      version: 1,
      editable: true,
      changes: [{ field: "note", before: "old", after: "new" }],
      issues: [],
    });
    let calls = 0;
    const sent = server({
      [`POST /api/sets/${SET}/batch-edit/preview`]: [
        200,
        {
          rows: [row(R1, "Invented one"), row(R2, "Invented two"), row(R3, "Invented three")],
          total: 3,
          limit: 2,
        },
      ],
      // The first call saves both its records; the second one fails outright.
      [`POST /api/sets/${SET}/batch-edit/apply`]: (request) => {
        calls += 1;
        if (calls > 1) return [503, { error: "unavailable" }];
        const records = (request.body as { records: { id: string }[] }).records;
        return [
          200,
          { results: records.map((r) => ({ id: r.id, outcome: "saved", from: 1, to: 2 })) },
        ];
      },
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Change a field across the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: /Field$/ }));
    await user.click(await screen.findByRole("option", { name: "Note (note)" }));
    await user.type(within(panel).getByRole("textbox", { name: "Value" }), "new");
    await user.click(within(panel).getByRole("button", { name: "Preview the change" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Save the 3 ticked records" }),
    );
    // The failure is said, and the two records the first call saved are shown and can be undone.
    expect(await within(panel).findByText(/busy just now/)).toBeTruthy();
    expect(within(panel).getByText(/Invented one: Saved/)).toBeTruthy();
    expect(within(panel).getByText(/Invented two: Saved/)).toBeTruthy();
    expect(within(panel).queryByText(/Invented three: /)).toBeNull();
    expect(within(panel).getByRole("button", { name: "Undo this batch (2 records)" })).toBeTruthy();
    expect(sent.filter((s) => s.path.endsWith("/batch-edit/apply"))).toHaveLength(2);
  });

  it("publishes the ticked records only after the confirmation", async () => {
    const sent = server({
      [`POST /api/sets/${SET}/batch-state/preview`]: [
        200,
        {
          rows: [
            {
              id: R1,
              title: "Invented lantern",
              version: 5,
              state: "draft",
              applies: true,
              permitted: true,
            },
            {
              id: R2,
              title: "Invented ledger",
              version: 2,
              state: "published",
              applies: false,
              permitted: true,
            },
          ],
          total: 2,
        },
      ],
      [`POST /api/sets/${SET}/batch-state/apply`]: [
        200,
        { results: [{ id: R1, outcome: "published", from: 5, to: 6 }] },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/sets/${SET}`);
    const panel = (
      await screen.findByRole("heading", { name: "Publish or withdraw the set" })
    ).closest("section");
    if (panel === null) throw new Error("no panel");
    await user.click(within(panel).getByRole("button", { name: "Preview" }));
    await user.click(
      await within(panel).findByRole("button", { name: "Publish the 1 ticked record" }),
    );
    expect(sent.some((s) => s.path.endsWith("/batch-state/apply"))).toBe(false);
    await user.click(within(panel).getByRole("button", { name: "Yes, publish them" }));
    const apply = sent.find((s) => s.path.endsWith("/batch-state/apply"));
    expect(apply?.body).toEqual({
      action: "publish",
      records: [{ id: R1, version: 5 }],
      confirm: true,
    });
    expect(await within(panel).findByText(/: Published/)).toBeTruthy();
  });
});

describe("shownValue", () => {
  it("shows text as written and anything else as JSON", () => {
    expect(shownValue("a <b>")).toBe("a <b>");
    expect(shownValue(null)).toBe("(empty)");
    expect(shownValue({ uri: "x" })).toBe('{"uri":"x"}');
  });
});
