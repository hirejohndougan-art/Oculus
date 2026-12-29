// @vitest-environment jsdom
// "File records that need sorting" (T-181): the records are read one at a
// time, the ones without the problem are passed over, and a fix is the
// ordinary record save. Every name here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { FieldDefinition, FieldTemplate } from "../records/model";
import { missingField, neverReviewed, questionFor } from "./Reconcile";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const f = (key: string, label: string, extra: Partial<FieldDefinition> = {}): FieldDefinition => ({
  key,
  label,
  kind: "text",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});
const ITEM: FieldTemplate = {
  key: "dc-item",
  label: "Item",
  appliesTo: ["object"],
  fields: [f("description", "Description"), f("date", "Date", { kind: "date" })],
};

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
const listed = (recordId: string, title: string, state = "draft") => ({
  recordId,
  title,
  kind: "object",
  recordTypeKey: null,
  siteId: SITE_1,
  state,
  version: 1,
  updatedAt: "2026-12-01T00:00:00Z",
});
const read = (id: string, title: string, fields: Record<string, unknown>) => ({
  record: {
    id,
    organizationId: "o",
    kind: "object",
    title,
    templateKey: "dc-item",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    fields,
  },
  version: 3,
  state: "draft",
  can: { edit: true, history: true, publish: false, delete: false },
  inherited: [],
});

describe("File records that need sorting (T-181)", () => {
  it("passes over a record with a date and asks for the date of one without", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/templates": () => [
        200,
        { templates: [{ key: ITEM.key, version: 1, template: ITEM }] },
      ],
      "GET /api/records?limit=25": () => [
        200,
        { records: [listed(ONE, "Invented dated"), listed(TWO, "Invented undated")], next: null },
      ],
      [`GET /api/records/${ONE}`]: () => [200, read(ONE, "Invented dated", { date: "1920" })],
      [`GET /api/records/${TWO}`]: () => [
        200,
        read(TWO, "Invented undated", { description: "A tin" }),
      ],
      [`PUT /api/records/${TWO}`]: () => [200, { record: { id: TWO }, version: 4 }],
    });
    renderAt(`/sites/${SITE_1}/wizards/reconcile`);
    await user.click(await screen.findByRole("button", { name: /What should I look for/ }));
    await user.click(await screen.findByRole("option", { name: "Records with no date" }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    await screen.findByRole("heading", { name: "What is the date?" });
    expect(screen.getByRole("link", { name: "Invented undated" })).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: /Date/ }), "1931");
    await user.click(screen.getByRole("button", { name: "Save and go to the next" }));
    expect(await screen.findByText(/That is all of them/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT" && s.path === `/api/records/${TWO}`);
    const record = (put?.body as { record: { fields: Record<string, unknown> } }).record;
    expect(record.fields).toMatchObject({ date: "1931", description: "A tin" });
  });

  it("finds the empty field of the right kind, unless something above fills it", () => {
    const empty = read(ONE, "A", {});
    expect(missingField("date", empty, ITEM)?.key).toBe("date");
    expect(missingField("date", read(ONE, "A", { date: "1920" }), ITEM)).toBeUndefined();
    expect(
      missingField(
        "date",
        { ...empty, inherited: [{ key: "date", value: "1920", from: TWO }] },
        ITEM,
      ),
    ).toBeUndefined();
    expect(missingField("place", empty, ITEM)).toBeUndefined();
    expect(missingField("review", empty, ITEM)).toBeUndefined();
    expect(missingField("date", empty, undefined)).toBeUndefined();
    expect(neverReviewed({ state: "draft" })).toBe(true);
    expect(neverReviewed({ state: "published" })).toBe(false);
    expect(questionFor(f("d", "Date made", { kind: "date" }))).toBe("What is the date made?");
  });

  it("works through a saved set, opening each record to learn its state (S-476)", async () => {
    const user = userEvent.setup();
    const SET = "33333333-3333-4333-8333-333333333333";
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/templates": () => [
        200,
        { templates: [{ key: ITEM.key, version: 1, template: ITEM }] },
      ],
      "GET /api/sets": () => [
        200,
        { sets: [{ id: SET, name: "Invented tins", size: 2, shared: false, mine: true }] },
      ],
      [`GET /api/sets/${SET}`]: () => [
        200,
        {
          set: {
            id: SET,
            name: "Invented tins",
            records: [
              { id: ONE, kind: "object", title: "Invented published tin" },
              { id: TWO, kind: "object", title: "Invented draft tin" },
            ],
            hidden: 0,
          },
        },
      ],
      [`GET /api/records/${ONE}`]: () => [
        200,
        { ...read(ONE, "Invented published tin", {}), state: "published" },
      ],
      [`GET /api/records/${TWO}`]: () => [200, read(TWO, "Invented draft tin", {})],
      [`POST /api/records/${TWO}/submit-for-review`]: () => [200, {}],
    });
    renderAt(`/sites/${SITE_1}/wizards/reconcile`);
    await user.click(await screen.findByRole("button", { name: /What should I look for/ }));
    await user.click(
      await screen.findByRole("option", { name: "Drafts nobody has sent for review" }),
    );
    await user.click(screen.getByRole("button", { name: /Where to look/ }));
    await user.click(await screen.findByRole("option", { name: "One of my saved sets" }));
    await user.click(await screen.findByRole("button", { name: /Which saved set/ }));
    await user.click(await screen.findByRole("option", { name: "Invented tins (2)" }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByRole("link", { name: "Invented draft tin" })).toBeTruthy();
    expect(sent.some((x) => x.path.startsWith("/api/records?"))).toBe(false);
  });

  it("works through a collection and the units filed in it (S-476)", async () => {
    const user = userEvent.setup();
    const FONDS = "44444444-4444-4444-8444-444444444444";
    const SERIES = "55555555-5555-4555-8555-555555555555";
    const unit = (recordId: string, title: string, parts: number) => ({
      recordId,
      title,
      level: "series",
      identifier: null,
      siteId: SITE_1,
      parentId: null,
      state: "published",
      version: 1,
      parts,
    });
    const UNIT: FieldTemplate = { ...ITEM, key: "t-unit", appliesTo: ["archival_unit"] };
    const readUnit = (id: string, title: string, fields: Record<string, unknown>) => {
      const r = read(id, title, fields);
      return { ...r, record: { ...r.record, kind: "archival_unit", templateKey: "t-unit" } };
    };
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/templates": () => [
        200,
        { templates: [{ key: UNIT.key, version: 1, template: UNIT }] },
      ],
      "GET /api/collections?limit=100": () => [
        200,
        { collections: [unit(FONDS, "Invented family fonds", 1)], next: null },
      ],
      [`GET /api/collections/${FONDS}/parts?limit=25`]: () => [
        200,
        { parts: [unit(SERIES, "Invented letters series", 0)] },
      ],
      [`GET /api/records/${FONDS}`]: () => [
        200,
        readUnit(FONDS, "Invented family fonds", { date: "1900/1950" }),
      ],
      [`GET /api/records/${SERIES}`]: () => [200, readUnit(SERIES, "Invented letters series", {})],
    });
    renderAt(`/sites/${SITE_1}/wizards/reconcile`);
    await user.click(await screen.findByRole("button", { name: /What should I look for/ }));
    await user.click(await screen.findByRole("option", { name: "Records with no date" }));
    await user.click(screen.getByRole("button", { name: /Where to look/ }));
    await user.click(
      await screen.findByRole("option", { name: "One collection and everything filed in it" }),
    );
    await user.click(await screen.findByRole("button", { name: /Which collection/ }));
    await user.click(await screen.findByRole("option", { name: "Invented family fonds" }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByRole("link", { name: "Invented letters series" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What is the date?" })).toBeTruthy();
  });

  it("sends names typed as text to Link typed names", async () => {
    const user = userEvent.setup();
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/templates": () => [200, { templates: [] }],
    });
    renderAt(`/sites/${SITE_1}/wizards/reconcile`);
    await user.click(await screen.findByRole("button", { name: /What should I look for/ }));
    await user.click(
      await screen.findByRole("option", { name: "Names typed as plain text (a creator, say)" }),
    );
    expect(screen.getByRole("link", { name: "Open Link typed names" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/link-names`,
    );
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });
});

describe("a session that meets trouble (S-1840)", () => {
  const start = async (routes: Parameters<typeof fakeServer>[0], what = "Records with no date") => {
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/templates": () => [
        200,
        { templates: [{ key: ITEM.key, version: 1, template: ITEM }] },
      ],
      ...routes,
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/wizards/reconcile`);
    await user.click(await screen.findByRole("button", { name: /What should I look for/ }));
    await user.click(await screen.findByRole("option", { name: what }));
    await user.click(screen.getByRole("button", { name: "Start" }));
    return { sent, user };
  };
  const list = (state = "draft") => ({
    records: [listed(ONE, "Invented first", state), listed(TWO, "Invented second", state)],
    next: null,
  });

  it("tries again from the same record when the first answer is missed", async () => {
    let down = true;
    const { user } = await start({
      "GET /api/records?limit=25": () => (down ? [429, { error: "rate_limited" }] : [200, list()]),
      [`GET /api/records/${ONE}`]: () => [200, read(ONE, "Invented first", {})],
    });
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByText("Loading…")).toBeNull();
    down = false;
    await user.click(again);
    expect(await screen.findByRole("link", { name: "Invented first" })).toBeTruthy();
  });

  it("neither skips a record it couldn't open nor offers the saved one again", async () => {
    let down = true;
    const { sent, user } = await start({
      "GET /api/records?limit=25": () => [200, list()],
      [`GET /api/records/${ONE}`]: () => [200, read(ONE, "Invented first", {})],
      [`PUT /api/records/${ONE}`]: () => [200, { record: { id: ONE }, version: 4 }],
      [`GET /api/records/${TWO}`]: () =>
        down ? [429, { error: "rate_limited" }] : [200, read(TWO, "Invented second", {})],
    });
    await user.type(await screen.findByRole("textbox", { name: /Date/ }), "1931");
    await user.click(screen.getByRole("button", { name: "Save and go to the next" }));
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("button", { name: "Save and go to the next" })).toBeNull();
    expect(screen.getByText("Looked at 1; sorted 1.")).toBeTruthy();
    down = false;
    await user.click(again);
    expect(await screen.findByRole("link", { name: "Invented second" })).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("passes over a record deleted since it was listed", async () => {
    await start({
      "GET /api/records?limit=25": () => [200, list()],
      [`GET /api/records/${ONE}`]: () => [404, { error: "not_found" }],
      [`GET /api/records/${TWO}`]: () => [200, read(TWO, "Invented second", {})],
    });
    expect(await screen.findByRole("link", { name: "Invented second" })).toBeTruthy();
  });

  it("doesn't carry the words typed for one record to the next", async () => {
    const { user } = await start({
      "GET /api/records?limit=25": () => [200, list()],
      [`GET /api/records/${ONE}`]: () => [200, read(ONE, "Invented first", {})],
      [`GET /api/records/${TWO}`]: () => [200, read(TWO, "Invented second", {})],
    });
    await screen.findByRole("link", { name: "Invented first" });
    const words = () => screen.getByRole<HTMLInputElement>("textbox", { name: /in words/i });
    await user.type(words(), "about 1920");
    await user.click(screen.getByRole("button", { name: "Not sure, skip" }));
    expect(await screen.findByRole("link", { name: "Invented second" })).toBeTruthy();
    expect(words().value).toBe("");
  });

  it("says in the server's words why a draft can't be sent for review", async () => {
    const { user } = await start(
      {
        "GET /api/records?limit=25&state=draft": () => [200, list()],
        [`GET /api/records/${ONE}`]: () => [200, read(ONE, "Invented first", {})],
        [`POST /api/records/${ONE}/submit-for-review`]: () => [
          422,
          {
            error: "invalid",
            issues: [{ path: ["fields"], code: "x", message: "Date is needed." }],
          },
        ],
      },
      "Drafts nobody has sent for review",
    );
    await user.click(
      await screen.findByRole("button", { name: "Send for review and go to the next" }),
    );
    expect(await screen.findByText("Date is needed.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invented first" })).toBeTruthy();
  });
});
