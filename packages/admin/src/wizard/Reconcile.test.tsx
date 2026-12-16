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
});
