// @vitest-environment jsdom
// Screens per role (T-155e, D-318) in the record editor: the form starts on
// the template's simpler form for the person's roles, "Show all fields"
// shows the rest, a field with a problem is never hidden, and a save keeps
// the hidden fields' values. Every record here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1, RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";
import { forgetLists } from "./listMemory";
import { fieldsShown, screenForRoles, type FieldTemplate } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const SCREEN = { key: "quick", label: "Quick entry", fields: ["note", "links"] };

describe("fieldsShown and screenForRoles", () => {
  const fields = [{ key: "a" }, { key: "b" }, { key: "c" }];

  it("shows the screen's fields in its order, then any with a problem", () => {
    const screen = { key: "s", label: "S", fields: ["c", "a"] };
    expect(fieldsShown(fields, screen, false).map((f) => f.key)).toEqual(["c", "a"]);
    expect(fieldsShown(fields, screen, false, new Set(["b"])).map((f) => f.key)).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(fieldsShown(fields, screen, true)).toBe(fields);
    expect(fieldsShown(fields, undefined, false)).toBe(fields);
  });

  it("chooses a new record's screen as the server does", () => {
    const template = {
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [],
      screens: [
        { key: "one", label: "One", roles: ["scanner", "volunteer"], fields: ["a"] },
        { key: "two", label: "Two", roles: ["intern"], fields: ["b"] },
      ],
    } as FieldTemplate;
    expect(screenForRoles(template, ["scanner", "volunteer"])?.key).toBe("one");
    expect(screenForRoles(template, ["scanner", "intern"])).toBeUndefined();
    expect(screenForRoles(template, ["scanner", "cataloger"])).toBeUndefined();
    expect(screenForRoles(template, [])).toBeUndefined();
    expect(screenForRoles(template, undefined)).toBeUndefined();
  });
});

describe("the record editor with a screen", () => {
  it("shows the screen's fields, then every field on asking, and saves hidden values", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
      [`GET ${API}`]: [200, { ...recordReply(), screen: SCREEN }],
      [`GET ${API}/shares`]: [200, { shares: [] }],
      "POST /api/records/check": [200, { issues: [] }],
      [`PUT ${API}`]: [200, { record: {}, version: 4, changed: true }],
    });
    renderAt(PATH);
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    expect(screen.getByText(/Showing the Quick entry form/)).toBeTruthy();
    expect(screen.getByLabelText(/^Note \(required\)/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Shelf/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Show all fields" }));
    expect(screen.getByLabelText(/^Shelf/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show the Quick entry form" }));
    expect(screen.queryByLabelText(/^Shelf/)).toBeNull();

    await userEvent.type(screen.getByLabelText(/^Note \(required\)/), " and brass");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    const fields = (put?.body as { record: { fields: Record<string, unknown> } }).record.fields;
    expect(fields.note).toBe("Tin. and brass");
    expect(fields.links).toEqual([{ url: "javascript:alert(1)", label: "Bad link" }]);
  });

  it("shows the full form when the read names no screen", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
      [`GET ${API}`]: [200, recordReply()],
      [`GET ${API}/shares`]: [200, { shares: [] }],
      "POST /api/records/check": [200, { issues: [] }],
    });
    renderAt(PATH);
    await screen.findByRole("heading", { level: 1, name: "An invented lantern" });
    expect(screen.getByLabelText(/^Shelf/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show all fields" })).toBeNull();
  });
});
