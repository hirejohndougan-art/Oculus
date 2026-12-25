// @vitest-environment jsdom
// A record's details as lines (T-204c): what is filled in on one line each,
// the empty fields as Add buttons, a field opened in place with the focus in
// it, Save only when something is open or unsaved, a problem opening its
// field, and "Open every field" remembered by this browser.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";
import { lineText, readEveryFieldOpen } from "./FieldLines";
import type { FieldDefinition } from "./model";

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const EDIT = { edit: true, history: true, publish: false, delete: false };
const READ = { edit: false, history: false, publish: false, delete: false };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function server(can: typeof EDIT, extra: Record<string, Reply> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    [`GET ${API}`]: [200, recordReply({ can })],
    "POST /api/records/check": [200, { issues: [] }],
    ...extra,
  });
}
const opened = () => screen.findByRole("heading", { level: 1, name: "An invented lantern" });
const line = (name: string | RegExp) => screen.getByRole("group", { name });

describe("a record's details as lines", () => {
  it("shows what is filled in, offers the empty fields, and no Save until something is open", async () => {
    server(EDIT);
    renderAt(PATH, { lines: true });
    await opened();
    expect(within(line("Title")).getByText("An invented lantern")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /^Title/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    const empty = line("Nothing recorded yet for");
    expect(within(empty).getAllByRole("button", { name: /^Add / }).length).toBeGreaterThan(0);
  });

  it("opens a field in place with the focus in it, and saves it", async () => {
    const sent = server(EDIT, { [`PUT ${API}`]: [200, { version: 4 }] });
    renderAt(PATH, { lines: true });
    await opened();
    await userEvent.click(within(line("Title")).getByRole("button", { name: "Change Title" }));
    const title = screen.getByRole<HTMLInputElement>("textbox", { name: /^Title/ });
    expect(document.activeElement).toBe(title);
    await userEvent.type(title, " of tin");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(sent.some((r) => r.method === "PUT")).toBe(true);
    });
    const body = sent.find((r) => r.method === "PUT")?.body as { record: { title: string } };
    expect(body.record.title).toBe("An invented lantern of tin");
  });

  it("goes back to lines when the changes are discarded", async () => {
    server(EDIT);
    renderAt(PATH, { lines: true });
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Change Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Title/ }), "x");
    await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(within(line("Title")).getByText("An invented lantern")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /^Title/ })).toBeNull();
  });

  it("opens the field a problem is about when a save is refused", async () => {
    server(EDIT, {
      "POST /api/records/check": [
        200,
        { issues: [{ path: ["fields", "note"], code: "bad", message: "Say what it is made of." }] },
      ],
    });
    renderAt(PATH, { lines: true });
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Change Title" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Title/ }), "x");
    expect(screen.queryByRole("textbox", { name: /^Note/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Say what it is made of.")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /^Note/ })).toBeTruthy();
  });

  it("gives a reader the lines with nothing to change or add", async () => {
    server(READ);
    renderAt(PATH, { lines: true });
    await opened();
    expect(within(line("Title")).getByText("An invented lantern")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Change|Add) / })).toBeNull();
    expect(screen.queryByRole("group", { name: "Nothing recorded yet for" })).toBeNull();
  });

  it("opens every field when asked, and this browser remembers", async () => {
    server(EDIT);
    renderAt(PATH, { lines: true });
    await opened();
    await userEvent.click(screen.getByRole("button", { name: "Open every field" }));
    expect(screen.getByRole("textbox", { name: /^Title/ })).toBeTruthy();
    expect(readEveryFieldOpen()).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Show the fields as lines" }));
    expect(screen.queryByRole("textbox", { name: /^Title/ })).toBeNull();
    expect(readEveryFieldOpen()).toBe(false);
  });

  it("puts a value in words, by its kind", () => {
    const field = (kind: string, more: object = {}) =>
      ({
        key: "f",
        label: "F",
        kind,
        required: false,
        repeatable: false,
        ...more,
      }) as FieldDefinition;
    expect(lineText(field("text"), "")).toBe("");
    expect(lineText(field("text"), "Tin")).toBe("Tin");
    expect(lineText(field("yes_no"), "no")).toBe("No");
    expect(lineText(field("list", { options: [{ value: "a", label: "Apple" }] }), "a")).toBe(
      "Apple",
    );
    expect(
      lineText(field("rights"), { uri: "http://rightsstatements.org/vocab/InC/1.0/", note: "" }),
    ).toBe("In Copyright (InC)");
  });
});
