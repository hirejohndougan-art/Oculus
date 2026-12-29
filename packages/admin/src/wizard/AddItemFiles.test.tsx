// @vitest-environment jsdom
// "Catalog an item": the rest of T-180 (S-471, D-578). The photo or scan
// step (each file added as the record screen's "Add files" adds it: a scan
// record representing the item, then the upload), batch mode (one draft item
// per photo, numbered), and the date helper's note kept in the item's date
// note field or general notes. Every name is invented.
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
import {
  EMPTY_ITEM,
  dateNoteField,
  decodeItem,
  itemDraft,
  itemSteps,
  type ItemAnswers,
} from "./AddItem";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  globalThis.localStorage.clear();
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
    f("description", "Description", { kind: "long_text" }),
    f("notes", "Notes"),
    f("date", "Date", { kind: "date" }),
  ],
};
const SCAN: FieldTemplate = {
  key: "t-scan",
  label: "Scan",
  appliesTo: ["digital_asset"],
  fields: [],
};

function fakeXhr() {
  const sent: string[] = [];
  class FakeXhr {
    upload: { onprogress: ((e: object) => void) | null } = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {
      return undefined;
    }
    send() {
      sent.push(this.url);
      setTimeout(() => {
        this.status = 201;
        this.responseText = JSON.stringify({ created: true });
        this.onload?.();
      }, 0);
    }
    abort() {
      return undefined;
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

/** A server whose new records are numbered: items 1…, scans 9…. */
function server(refuse: (title: string) => boolean = () => false) {
  let items = 0;
  let scans = 0;
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/working-site": () => [
      200,
      { createKinds: ["object", "digital_asset"], review: false },
    ],
    "GET /api/templates": () => [
      200,
      {
        templates: [
          { key: ITEM.key, version: 1, template: ITEM },
          { key: SCAN.key, version: 1, template: SCAN },
        ],
      },
    ],
    "GET /api/record-types": () => [200, { recordTypes: [] }],
    "POST /api/records": (s: Sent) => {
      const kind = (s.body as { record: { kind: string } }).record.kind;
      if (kind === "digital_asset") {
        scans += 1;
        return [
          201,
          { record: { id: `99999999-9999-4999-8999-99999999999${String(scans)}` }, version: 1 },
        ];
      }
      if (refuse((s.body as { record: { title: string } }).record.title)) {
        return [
          422,
          { error: "invalid", issues: [{ path: [], code: "x", message: "No room for it." }] },
        ];
      }
      items += 1;
      return [
        201,
        { record: { id: `11111111-1111-4111-8111-11111111111${String(items)}` }, version: 1 },
      ];
    },
  });
}

const photo = (name: string) => new File([new Uint8Array(10)], name, { type: "image/jpeg" });

async function chooseFiles(files: File[]) {
  await screen.findByRole("button", { name: "Choose photos or files" });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(input, files);
}

async function throughTheRest(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.type(await screen.findByRole("textbox", { name: /^Title/ }), title);
  await user.click(screen.getByRole("button", { name: "Next" }));
  for (const name of ["Description", "Date"]) {
    await screen.findByRole("heading", { name });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
  }
  await screen.findByRole("heading", { name: "Check your answers" });
}

describe("Catalog an item: photos, batch mode and the date's note (S-471)", () => {
  it("asks for a photo or scan only where the site keeps scans", () => {
    expect(itemSteps(ITEM, false, true).map((s) => s.key)).toEqual([
      "files",
      "title",
      "field-description",
      "field-date",
    ]);
    expect(itemSteps(ITEM, false).map((s) => s.key)).not.toContain("files");
  });

  it("adds each chosen file to the saved item as a scan representing it", async () => {
    const user = userEvent.setup();
    const sent = server();
    const uploads = fakeXhr();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Add a photo or scan" });
    await chooseFiles([photo("front.jpg"), photo("back.jpg")]);
    expect(screen.getByText("front.jpg")).toBeTruthy();
    // Batch mode is offered once there is more than one; left off, one item has both.
    expect(
      screen.getByRole("checkbox", { name: "Make a separate item for each photo" }),
    ).toBeTruthy();
    await throughTheRest(user, "An invented postcard");
    expect(screen.getByText("2 files: front.jpg, back.jpg")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved An invented postcard as a draft record/)).toBeTruthy();
    const posts = sent.filter((s) => s.method === "POST" && s.path === "/api/records");
    expect(posts.map((p) => (p.body as { record: { kind: string } }).record.kind)).toEqual([
      "object",
      "digital_asset",
      "digital_asset",
    ]);
    expect((posts[1]?.body as { record: Record<string, unknown> }).record).toMatchObject({
      title: "front.jpg",
      templateKey: "t-scan",
      mediaType: "image/jpeg",
      represents: "11111111-1111-4111-8111-111111111111",
    });
    expect(uploads).toEqual([
      "/api/records/99999999-9999-4999-8999-999999999991/files",
      "/api/records/99999999-9999-4999-8999-999999999992/files",
    ]);
  });

  it("in batch mode makes one numbered draft item per photo, each with its photo", async () => {
    const user = userEvent.setup();
    const sent = server();
    const uploads = fakeXhr();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await chooseFiles([photo("a.jpg"), photo("b.jpg"), photo("c.jpg")]);
    await user.click(screen.getByRole("checkbox", { name: "Make a separate item for each photo" }));
    await throughTheRest(user, "Harbor photos");
    expect(screen.getByText("3 files, one item each: a.jpg, b.jpg, c.jpg")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved 3 items as draft records/)).toBeTruthy();
    const items = sent
      .filter((s) => s.method === "POST" && s.path === "/api/records")
      .map((s) => (s.body as { record: { kind: string; title: string } }).record)
      .filter((r) => r.kind === "object")
      .map((r) => r.title);
    expect(items).toEqual([
      "Harbor photos (1 of 3)",
      "Harbor photos (2 of 3)",
      "Harbor photos (3 of 3)",
    ]);
    expect(uploads).toHaveLength(3);
  });

  it("says how many a stopped batch saved, and goes on with the last as one of them (S-2025)", async () => {
    const user = userEvent.setup();
    let full = true;
    const sent = server((title) => full && title.includes("(3 of 3)"));
    fakeXhr();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await chooseFiles([photo("a.jpg"), photo("b.jpg"), photo("c.jpg")]);
    await user.click(screen.getByRole("checkbox", { name: "Make a separate item for each photo" }));
    await throughTheRest(user, "Harbor photos");
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(
      await screen.findByText(/2 items were saved before this problem.*No room for it\./),
    ).toBeTruthy();
    full = false;
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved 1 item as draft records/)).toBeTruthy();
    const titles = sent
      .filter((s) => s.method === "POST" && s.path === "/api/records")
      .map((s) => (s.body as { record: { kind: string; title: string } }).record)
      .filter((r) => r.kind === "object")
      .map((r) => r.title);
    expect(titles).toEqual([
      "Harbor photos (1 of 3)",
      "Harbor photos (2 of 3)",
      "Harbor photos (3 of 3)",
      "Harbor photos (3 of 3)",
    ]);
  });

  it("leaves out the computer's own files, and says when there are too many (S-2025)", async () => {
    server();
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await chooseFiles([photo(".DS_Store"), photo("Thumbs.db"), photo("a.jpg")]);
    expect(screen.getByText("a.jpg")).toBeTruthy();
    expect(screen.queryByText(".DS_Store")).toBeNull();
    expect(screen.queryByText("Thumbs.db")).toBeNull();
    await chooseFiles(Array.from({ length: 502 }, (_, i) => photo(`p${String(i)}.jpg`)));
    expect(
      screen.getByText("At most 500 files can be added at once: 3 files were left out."),
    ).toBeTruthy();
  });

  it("keeps the date helper's note in the date note field, else the general notes", () => {
    const withNote: FieldTemplate = {
      ...ITEM,
      fields: [...ITEM.fields, f("date_note", "Date note")],
    };
    expect(dateNoteField(withNote)?.key).toBe("date_note");
    expect(dateNoteField(ITEM)?.key).toBe("notes");
    expect(
      dateNoteField({ ...ITEM, fields: [f("date", "Date", { kind: "date" })] }),
    ).toBeUndefined();

    const steps = itemSteps(ITEM, false);
    const answers: ItemAnswers = {
      ...EMPTY_ITEM,
      typeKey: "",
      title: "An invented view",
      fields: { description: "", notes: "Torn corner", date: "192X" },
      dateNotes: { date: { edtf: "192X", note: "Originally “late 1920s”." } },
    };
    expect(itemDraft(answers, [], ITEM, steps).fields.notes).toBe(
      "Torn corner\nDate: Originally “late 1920s”.",
    );
    // A date changed by hand after the helper made it no longer carries the note.
    const changed = { ...answers, fields: { ...answers.fields, date: "1931" } };
    expect(itemDraft(changed, [], ITEM, steps).fields.notes).toBe("Torn corner");
    // Nor does a date answered "not sure".
    expect(itemDraft(answers, ["field-date"], ITEM, steps).fields.notes).toBe("Torn corner");
  });

  it("reads back the notes, batch mode and the names of the files chosen", () => {
    const back = decodeItem(
      {
        typeKey: "",
        title: "T",
        fields: {},
        batch: true,
        fileNames: ["a.jpg", 3],
        dateNotes: { date: { edtf: "192X", note: "n" }, notes: { edtf: "x", note: "y" } },
      },
      ITEM,
    );
    expect(back?.batch).toBe(true);
    expect(back?.fileNames).toEqual(["a.jpg"]);
    // Only date fields keep a note.
    expect(back?.dateNotes).toEqual({ date: { edtf: "192X", note: "n" } });
  });
});
