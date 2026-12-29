// @vitest-environment jsdom
// Quick capture (T-145b, D-329): find a record by its number and take photos
// onto it (the back camera, images only), or save a new draft from a few
// quick fields and go straight on to its photos. Every name is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { quickFields } from "./QuickCapture";
import { memoryStore } from "./captureQueue.fixtures";
import { setCaptureStore } from "./useCaptureQueue";
import type { FieldDefinition, FieldTemplate } from "./model";
import { A1, ALL, RECORD_ID, STORED, TEMPLATE, TYPES_REPLY } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setCaptureStore(undefined);
});

/** XMLHttpRequest that takes every upload. */
function fakeXhr() {
  const sent: string[] = [];
  class FakeXhr {
    upload = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_m: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {
      // Headers aren't checked here (captureQueue.test.ts does).
    }
    send() {
      sent.push(this.url);
      setTimeout(() => {
        this.status = 201;
        this.responseText = JSON.stringify({ file: { id: "f" }, created: true });
        this.onload?.();
      }, 0);
    }
    abort() {
      // Never aborted here.
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

const field = (key: string, label: string, kind: string, repeatable = false): FieldDefinition =>
  ({
    key,
    label,
    kind,
    required: false,
    repeatable,
    visibility: "public",
    inherited: false,
  }) as FieldDefinition;

const QUICK: FieldTemplate = {
  ...TEMPLATE,
  appliesTo: ["object", "digital_asset"],
  fields: [
    field("maker", "Maker", "text"),
    field("dates", "Dates", "date", true),
    field("date_made", "Date made", "date"),
    field("storage_location", "Where it is kept", "text"),
    field("description", "Description", "long_text"),
    field("notes", "Notes", "long_text"),
  ],
};

const READ = { record: STORED, version: 3, state: "draft", can: ALL, inherited: [] };

function server(extra: Record<string, unknown> = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object", "digital_asset"], review: false }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, { templates: [{ key: "t-object", version: 1, template: QUICK }] }],
    [`GET /api/records/${RECORD_ID}`]: [200, READ],
    [`GET /api/records/${RECORD_ID}/scans`]: [200, { scans: [] }],
    ...(extra as Record<string, [number, unknown]>),
  });
}

describe("quickFields", () => {
  it("takes the first single date, location and notes field, each once", () => {
    expect(quickFields(QUICK).map((q) => [q.role, q.field.key])).toEqual([
      ["date", "date_made"],
      ["location", "storage_location"],
      ["notes", "description"],
    ]);
    expect(quickFields(undefined)).toEqual([]);
  });
});

describe("Quick capture", () => {
  it("finds a record by its number and offers the camera for photos", async () => {
    const sent = server({
      "GET /api/records?q=2026.4.1&limit=10": [
        200,
        {
          records: [
            {
              recordId: RECORD_ID,
              title: STORED.title,
              kind: "object",
              recordTypeKey: "lantern",
              siteId: SITE_1,
              state: "draft",
              version: 3,
              updatedAt: STORED.updatedAt,
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/capture`);
    expect(await screen.findByRole("heading", { level: 1, name: "Quick capture" })).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "ID number or title" }), "2026.4.1");
    await user.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByRole("button", { name: "Take photos" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the full record" }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${RECORD_ID}`,
    );
    const camera = container.querySelector('input[type="file"][capture="environment"]');
    expect(camera?.getAttribute("accept")).toBe("image/*");
    expect(sent.find((s) => s.path.startsWith("/api/records?"))?.headers["x-oculus-site"]).toBe(
      SITE_1,
    );
  });

  it("saves a new draft from the quick fields, then goes on to its photos", async () => {
    const sent = server({
      "POST /api/records": [201, { record: { id: RECORD_ID }, version: 1 }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/capture`);
    await user.click(await screen.findByRole("button", { name: /What is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "Lantern" }));
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Invented tin lantern");
    await user.type(screen.getByRole("textbox", { name: "Date made" }), "about 1900");
    await user.type(screen.getByRole("textbox", { name: "Where it is kept" }), "Shelf 4");
    expect(screen.queryByRole("textbox", { name: "Maker" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save the draft" }));
    expect(await screen.findByText("Saved as a draft. Take its photos below.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Take photos" })).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(post?.body).toEqual({
      record: {
        kind: "object",
        title: "Invented tin lantern",
        templateKey: "t-object",
        recordTypeKey: "lantern",
        fields: { date_made: "about 1900", storage_location: "Shelf 4" },
      },
    });
  });

  it("says when nothing is found, and when photos can't go on a record", async () => {
    server({
      "GET /api/records?q=nothing&limit=10": [200, { records: [] }],
      [`GET /api/records/${RECORD_ID}`]: [200, { ...READ, record: { ...STORED, kind: "agent" } }],
      "GET /api/records?q=Ada&limit=10": [
        200,
        {
          records: [
            {
              recordId: RECORD_ID,
              title: "Invented Ada Teller",
              kind: "agent",
              recordTypeKey: null,
              siteId: SITE_1,
              state: "draft",
              version: 3,
              updatedAt: STORED.updatedAt,
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/capture`);
    const box = await screen.findByRole("textbox", { name: "ID number or title" });
    await user.type(box, "nothing");
    await user.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText(/Nothing found/)).toBeTruthy();
    await user.clear(box);
    await user.type(box, "Ada");
    await user.click(screen.getByRole("button", { name: "Find" }));
    expect(
      await screen.findByText(/Photos are added here to items and archival units only/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Take photos" })).toBeNull();
  });

  it("keeps a draft and its photos on the phone without signal, and sends them when it is back (T-145c)", async () => {
    const store = memoryStore();
    setCaptureStore(store);
    let up = false;
    const scan = "55555555-5555-4555-8555-555555555555";
    const sent = server({
      "POST /api/records": (req: { body: unknown }) => {
        if (!up) return [503, { error: "unavailable" }];
        const kind = (req.body as { record: { kind: string } }).record.kind;
        return [201, { record: { id: kind === "object" ? RECORD_ID : scan }, version: 1 }];
      },
    });
    const uploads = fakeXhr();
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/capture`);
    await user.click(await screen.findByRole("button", { name: /What is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "Lantern" }));
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Invented tin lantern");
    await user.click(screen.getByRole("button", { name: "Save the draft" }));
    expect(await screen.findByText(/this draft is kept on this phone/)).toBeTruthy();
    const camera = container.querySelector('input[type="file"][capture="environment"]');
    if (!(camera instanceof HTMLInputElement)) throw new Error("no camera input");
    await user.upload(camera, new File(["jpeg"], "front.jpg", { type: "image/jpeg" }));
    const list = await screen.findByRole("list", { name: "Waiting to be sent" });
    await waitFor(() => {
      expect(list.textContent).toContain("New draft: Invented tin lantern");
      expect(list.textContent).toContain("Photo front.jpg, for Invented tin lantern");
    });
    expect(store.rows.size).toBe(2);
    expect(uploads).toEqual([]);

    up = true;
    window.dispatchEvent(new Event("online"));
    await waitFor(() => {
      expect([...store.rows.values()].filter((e) => e.state !== "sent")).toEqual([]);
    });
    expect(uploads).toEqual([`/api/records/${scan}/files`]);
    const scanPost = sent.filter((s) => s.method === "POST").at(-1);
    expect(scanPost?.body).toMatchObject({
      record: { kind: "digital_asset", represents: RECORD_ID, title: "front.jpg" },
    });
    await waitFor(() => {
      expect(screen.queryByRole("list", { name: "Waiting to be sent" })).toBeNull();
    });
  });

  it("sends photos of a found record through the queue, and shows a refusal to try again", async () => {
    const store = memoryStore();
    setCaptureStore(store);
    server({
      "GET /api/records?q=2026.4.1&limit=10": [
        200,
        {
          records: [
            {
              recordId: RECORD_ID,
              title: STORED.title,
              kind: "object",
              recordTypeKey: "lantern",
              siteId: SITE_1,
              state: "draft",
              version: 3,
              updatedAt: STORED.updatedAt,
            },
          ],
        },
      ],
      "POST /api/records": [413, { error: "too_large" }],
    });
    fakeXhr();
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/capture`);
    await user.type(await screen.findByRole("textbox", { name: "ID number or title" }), "2026.4.1");
    await user.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByRole("button", { name: "Take photos" });
    const camera = container.querySelector('input[type="file"][capture="environment"]');
    if (!(camera instanceof HTMLInputElement)) throw new Error("no camera input");
    await user.upload(camera, new File(["jpeg"], "side.jpg", { type: "image/jpeg" }));
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.getByText(/Its record couldn't be made/)).toBeTruthy();
    // Asked first: it is nowhere else (S-1730).
    await user.click(screen.getByRole("button", { name: "Delete this photo" }));
    expect(await screen.findByText(/kept only on this phone, so it can't be/)).toBeTruthy();
    expect(store.rows.size).toBe(1);
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => {
      expect(store.rows.size).toBe(0);
    });
  });

  const found = (recordId: string, title: string) => ({
    recordId,
    title,
    kind: "object",
    recordTypeKey: "lantern",
    siteId: SITE_1,
    state: "draft",
    version: 3,
    updatedAt: STORED.updatedAt,
  });

  it("lets go of the last record when another is looked for (S-1730)", async () => {
    server({
      "GET /api/records?q=2026.4.1&limit=10": [200, { records: [found(RECORD_ID, STORED.title)] }],
      "GET /api/records?q=2026.4.9&limit=10": [200, { records: [] }],
    });
    const user = userEvent.setup();
    renderAt(`/sites/${SITE_1}/capture`);
    const box = await screen.findByRole("textbox", { name: "ID number or title" });
    await user.type(box, "2026.4.1");
    await user.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByRole("button", { name: "Take photos" })).toBeTruthy();
    await user.clear(box);
    await user.type(box, "2026.4.9");
    await user.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText(/Nothing found/)).toBeTruthy();
    // A photo taken now would have gone on the record before.
    expect(screen.queryByRole("button", { name: "Take photos" })).toBeNull();
  });

  it("says a draft's photos go with it, and takes no more for one that was deleted (S-1730)", async () => {
    const store = memoryStore();
    setCaptureStore(store);
    server({ "POST /api/records": [503, { error: "unavailable" }] });
    const user = userEvent.setup();
    const { container } = renderAt(`/sites/${SITE_1}/capture`);
    await user.click(await screen.findByRole("button", { name: /What is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "Lantern" }));
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Invented tin lantern");
    await user.click(screen.getByRole("button", { name: "Save the draft" }));
    await screen.findByText(/this draft is kept on this phone/);
    const camera = container.querySelector('input[type="file"][capture="environment"]');
    if (!(camera instanceof HTMLInputElement)) throw new Error("no camera input");
    await user.upload(camera, new File(["jpeg"], "front.jpg", { type: "image/jpeg" }));
    await screen.findByText(/Photo front\.jpg/);
    await user.click(screen.getByRole("button", { name: "Delete this draft" }));
    expect(await screen.findByText(/It and its 1 photo haven't been sent/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete it" }));
    await waitFor(() => {
      expect(store.rows.size).toBe(0);
    });
    expect(screen.queryByRole("button", { name: "Take photos" })).toBeNull();
  });
});
