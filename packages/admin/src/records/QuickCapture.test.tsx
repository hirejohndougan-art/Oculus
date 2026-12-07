// @vitest-environment jsdom
// Quick capture (T-145b, D-329): find a record by its number and take photos
// onto it (the back camera, images only), or save a new draft from a few
// quick fields and go straight on to its photos. Every name is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { quickFields } from "./QuickCapture";
import type { FieldDefinition, FieldTemplate } from "./model";
import { A1, ALL, RECORD_ID, STORED, TEMPLATE, TYPES_REPLY } from "./records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
});
