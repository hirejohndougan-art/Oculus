// @vitest-environment jsdom
// "Catalog an item" (T-180) on the wizard framework (T-179): the type, the
// title, then the item template's fields in the order what / who / from /
// lives / rights, and a draft item saved through the ordinary record route.
// Every name is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SITE_1,
  answerWhatYouHave,
  fakeServer,
  me,
  renderAt,
  type Sent,
} from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { FieldDefinition, FieldTemplate } from "../records/model";
import { decodeItem, itemGroupOf, itemSteps } from "./AddItem";
import { dateInWords } from "./DateInWords";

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
  fields: [
    f("storage_location", "Storage location", { visibility: "staff" }),
    f("description", "Description", { kind: "long_text" }),
    f("notes", "Notes"),
    f("date", "Date", { kind: "date" }),
  ],
};

const NEW_ID = "55555555-5555-4555-8555-555555555555";

function server(extra: Record<string, (s: Sent) => readonly [number, unknown]> = {}) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/working-site": () => [200, { createKinds: ["object"], review: false }],
    "GET /api/templates": () => [
      200,
      { templates: [{ key: ITEM.key, version: 1, template: ITEM }] },
    ],
    "GET /api/record-types": () => [
      200,
      {
        recordTypes: [
          { key: "photo", label: "Photograph", kind: "object", defaultTemplateKey: "dc-item" },
        ],
      },
    ],
    "GET /api/records?q=Invented+view&*": () => [200, { records: [], next: null }],
    "POST /api/records": () => [201, { record: { id: NEW_ID }, version: 1 }],
    ...extra,
  });
}

describe("Catalog an item (T-180)", () => {
  it("asks the type, the title, then what, where it lives; saves a draft item", async () => {
    const user = userEvent.setup();
    const sent = server();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await screen.findByRole("heading", { name: "What do you have? (required)" });
    expect(screen.getByText("Step 1 of 7")).toBeTruthy();
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    // T-124j: the wizard's icon group sits in the header of every step.
    expect(screen.getByTestId("empty-picture")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "What is it called? (required)" });
    await user.type(screen.getByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Description" });
    await user.type(screen.getByRole("textbox", { name: /^Description/ }), "A harbor");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Date" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Storage location" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved Invented view as a draft record/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
    expect((post?.body as { record: Record<string, unknown> }).record).toMatchObject({
      kind: "object",
      title: "Invented view",
      templateKey: "dc-item",
      fields: { description: "A harbor" },
    });
  });

  it("doesn't ask for a field its rule hides, nor one that fills itself (T-194c, D-612)", async () => {
    const smart: FieldTemplate = {
      ...ITEM,
      fields: [
        f("storage_location", "Storage location", { visibility: "staff" }),
        f("description", "Description", { kind: "long_text" }),
        f("date", "Date", { kind: "date", showWhen: { field: "description", test: "filled" } }),
        f("extent", "Extent", { kind: "number", calculate: { kind: "sum", fields: ["a", "b"] } }),
      ],
    };
    const user = userEvent.setup();
    const sent = server({
      "GET /api/templates": () => [
        200,
        { templates: [{ key: ITEM.key, version: 1, template: smart }] },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Description" });
    // No description: the date isn't asked; the extent is never asked.
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Storage location" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    expect(screen.queryByText("Date")).toBeNull();
    expect(screen.queryByText("Extent")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved Invented view as a draft record/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect((post?.body as { record: { fields: Record<string, unknown> } }).record.fields).toEqual(
      {},
    );
    cleanup();
    // With a description, the date is asked.
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented harbor");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.type(await screen.findByRole("textbox", { name: /^Description/ }), "A harbor");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { name: "Date" })).toBeTruthy();
  });

  it("is only for people who may make item records", async () => {
    server({ "GET /api/working-site": () => [200, { createKinds: [], review: false }] });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    expect(await screen.findByText(/doesn.t include making item records/)).toBeTruthy();
  });

  it("orders the template's fields by group and leaves the rest to the full form", () => {
    expect(itemSteps(ITEM, false).map((s) => s.key)).toEqual([
      "title",
      "field-description",
      "field-date",
      "field-storage_location",
    ]);
    expect(itemGroupOf(f("notes", "Notes"))).toBeUndefined();
    expect(itemGroupOf(f("r", "Rights", { kind: "rights" }))).toBe("rights");
  });

  it("reads back only answers of its own shape", () => {
    expect(decodeItem({ typeKey: 3, title: "x" }, ITEM)).toBeUndefined();
    const back = decodeItem({ typeKey: "", title: "T", fields: { notes: "k", nope: "x" } }, ITEM);
    expect(back?.fields.notes).toBe("k");
    expect(back?.fields).not.toHaveProperty("nope");
  });

  it("sends the new item for approval: saves it, then submits it for review", async () => {
    const user = userEvent.setup();
    const sent = server({
      [`POST /api/records/${NEW_ID}/submit-for-review`]: () => [200, { ok: true }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    for (const name of ["Description", "Date", "Storage location"]) {
      await screen.findByRole("heading", { name });
      await user.click(screen.getByRole("button", { name: "Not sure" }));
    }
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(screen.getByRole("button", { name: "Save and send for approval" }));
    expect(
      await screen.findByText(/Saved Invented view as a record sent for approval/),
    ).toBeTruthy();
    const submit = sent.find((s) => s.path === `/api/records/${NEW_ID}/submit-for-review`);
    expect(submit?.method).toBe("POST");
  });

  it("turns a date in words into a date, and says plainly when it can't", async () => {
    const user = userEvent.setup();
    server();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Description" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Date" });
    const words = screen.getByRole("textbox", { name: /Say it in words/ });
    await user.type(words, "about 1920");
    await user.click(screen.getByRole("button", { name: "Show the date" }));
    expect(await screen.findByText("1920~")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use this date" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Date/ }).value).toBe("1920~");
  });

  it("dateInWords reads common forms and reports the rest", () => {
    expect(dateInWords("about 1920")).toMatchObject({ ok: true, edtf: "1920~" });
    expect(dateInWords("   ")).toMatchObject({ ok: false });
    expect(dateInWords("whenever")).toMatchObject({ ok: false });
  });
});

describe("Catalog an item: what the full review found", () => {
  const MEASURED: FieldTemplate = {
    ...ITEM,
    fields: [
      f("dimensions", "Dimensions", { kind: "measurement" }),
      f("extent", "Extent", { kind: "number", repeatable: true }),
      f("dated", "Is it dated?", { kind: "yes_no" }),
    ],
  };

  it("reads back a measurement, numbers and a yes or no as they were kept (S-2024)", () => {
    const back = decodeItem(
      {
        typeKey: "",
        title: "T",
        fields: { dimensions: { dimensions: [8, 10], unit: "in" }, extent: [3, 4], dated: false },
      },
      MEASURED,
    );
    expect(back?.fields).toEqual({
      dimensions: { d1: "8", d2: "10", d3: "", unit: "in" },
      extent: ["3", "4"],
      dated: "no",
    });
  });

  it("keeps the item it saved when sending it for approval is refused, and never makes a second (S-2025)", async () => {
    const user = userEvent.setup();
    const sent = server({
      [`POST /api/records/${NEW_ID}/submit-for-review`]: () => [
        422,
        { error: "invalid", issues: [{ path: [], code: "x", message: "It needs a date." }] },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    for (const name of ["Description", "Date", "Storage location"]) {
      await screen.findByRole("heading", { name });
      await user.click(screen.getByRole("button", { name: "Not sure" }));
    }
    await user.click(await screen.findByRole("button", { name: "Save and send for approval" }));
    expect(
      await screen.findByText(
        /Saved Invented view as a draft record, but it wasn't sent for approval \(It needs a date\.\)/,
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save and send for approval" })).toBeNull();
    expect(sent.filter((s) => s.method === "POST" && s.path === "/api/records")).toHaveLength(1);
    // Looked for among items only: scans and places of that name don't crowd it out.
    expect(sent.some((s) => s.path.includes("q=Invented+view&kind=object&"))).toBe(true);
  });

  it("shows the date for the words when Enter is pressed, never going on without them (S-2026)", async () => {
    const user = userEvent.setup();
    server();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Which type is it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented view");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Description" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await user.type(
      await screen.findByRole("textbox", { name: /Say it in words/ }),
      "about 1920{Enter}",
    );
    expect(screen.getByRole("heading", { name: "Date" })).toBeTruthy();
    expect(await screen.findByText("1920~")).toBeTruthy();
  });
});
