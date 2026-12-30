// @vitest-environment jsdom
// Transcriptions › Handwriting (T-217): pages are added and sent out in sets,
// a results file is given back page by page with what went wrong said, and a
// draft is corrected line by line before it is approved. Every word is invented.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsavedChanges } from "../idle/unsaved";
import { fakeServer, me, ORG_A, renderAt, SITE_1 } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ONE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const TWO = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const BASE = `/api/sites/${SITE_1}/handwriting`;
const page = (more: object = {}) => ({
  id: ONE,
  version: 2,
  state: "draft",
  recordId: TWO,
  recordTitle: "A scan",
  shownTitle: "An invented letter",
  fileName: "letter.jpg",
  addedAt: "2026-12-28T10:00:00.000Z",
  engine: "kraken 7.3 (old hand)",
  readAt: "2026-12-28T11:00:00.000Z",
  reviewedAt: null,
  note: null,
  errors: null,
  ...more,
});
const list = (more: object = {}) => ({
  pages: [],
  counts: { waiting: 0, draft: 0, approved: 0, rejected: 0 },
  engines: [],
  canPublish: true,
  ...more,
});
const DRAFT = page({
  width: 1000,
  height: 800,
  corrected: null,
  lines: [
    { text: "Deer Ada", box: [100, 100, 400, 60], sure: 60 },
    { text: "the bay", box: [100, 200, 400, 60], sure: 95 },
  ],
});

function open(path: string, replies: Record<string, [number, object]>) {
  const sent = fakeServer({
    "GET /api/me": [
      200,
      me([
        {
          siteId: SITE_1,
          organizationId: ORG_A,
          siteName: "Invented archive site",
          organizationName: "Invented Archive",
        },
      ]),
    ],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    ...replies,
  });
  renderAt(`/sites/${SITE_1}/transcriptions/handwriting${path}`);
  return sent;
}

describe("the handwriting list", () => {
  it("offers waiting pages in sets, and says how each model has done", async () => {
    open("", {
      [`GET ${BASE}?state=waiting`]: [
        200,
        list({
          pages: [page({ state: "waiting", engine: null, readAt: null })],
          counts: { waiting: 12, draft: 1, approved: 2, rejected: 0 },
          engines: [
            {
              engine: "kraken 7.3 (old hand)",
              pages: 2,
              characters: 1000,
              wrongCharacters: 83,
              words: 200,
              wrongWords: 40,
            },
          ],
        }),
      ],
    });
    expect(await screen.findByRole("button", { name: "Download pages 1 to 10" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download pages 11 to 12" })).toBeTruthy();
    const row = screen.getByRole("row", { name: /old hand/ });
    expect(
      within(row)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["2", "8.3", "20"]);
    expect(screen.getByRole("button", { name: "To check (1)" })).toBeTruthy();
  });

  it("gives back a results file page by page, and names what wasn't taken", async () => {
    const sent = open("", {
      [`GET ${BASE}?state=waiting`]: [200, list()],
      [`PUT ${BASE}/${ONE}/reading`]: [200, { taken: true }],
      [`PUT ${BASE}/${TWO}/reading`]: [404, { error: "not_found" }],
    });
    const input = await screen.findByLabelText("Results file");
    const file = (body: unknown) =>
      new File([JSON.stringify(body)], "handwriting-results.json", { type: "application/json" });
    const reading = { engine: "kraken", width: 10, height: 10, lines: [] };
    fireEvent.change(input, {
      target: {
        files: [
          file({
            format: "oculus-handwriting-results",
            version: 1,
            pages: [
              { id: ONE, ...reading },
              { id: TWO, ...reading },
            ],
          }),
        ],
      },
    });
    expect(await screen.findByText(/1 page is ready to be checked/)).toBeTruthy();
    expect(screen.getByText("Page 2 of the file: it isn't on this site's list.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual(reading);
    fireEvent.change(input, { target: { files: [file({ something: "else" })] } });
    expect(await screen.findByText(/That isn't a results file/)).toBeTruthy();
  });

  it("says so to someone who may not check them", async () => {
    open("", { [`GET ${BASE}?state=waiting`]: [404, { error: "not_found" }] });
    expect(await screen.findByText(/Only people who can edit/)).toBeTruthy();
  });
});

describe("comparing a page", () => {
  it("shows each line, marks an unsure one, and approves what the person made of it", async () => {
    const user = userEvent.setup();
    const errors = { characters: 24, wrongCharacters: 6, words: 5, wrongWords: 2 };
    const sent = open(`/${ONE}`, {
      [`GET ${BASE}/${ONE}`]: [200, { page: DRAFT, current: null, canPublish: true }],
      [`POST ${BASE}/${ONE}/approve`]: [
        200,
        {
          page: { ...DRAFT, state: "approved", version: 3, errors },
          current: { text: "x", public: false },
          canPublish: true,
        },
      ],
    });
    const first = await screen.findByRole("textbox", { name: /^Line 1/ });
    expect(screen.getAllByText("The machine wasn't sure of this line.")).toHaveLength(1);
    expect(screen.getAllByRole("img", { name: "Picture of line 2" })).toHaveLength(1);
    await user.clear(first);
    await user.type(first, "Dear Ada");
    await user.click(screen.getByRole("button", { name: "Add a line below line 2" }));
    await user.type(screen.getByRole("textbox", { name: /^Line 3/ }), "at last");
    await user.click(screen.getByRole("button", { name: "I compared it: approve" }));
    expect(await screen.findByText(/25 of every 100 letters wrong/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      lines: [
        { from: 0, text: "Dear Ada" },
        { from: 1, text: "the bay" },
        { from: null, text: "at last" },
      ],
      public: false,
      expectedVersion: 2,
    });
    expect(screen.queryByRole("button", { name: "I compared it: approve" })).toBeNull();
  });

  it("asks before typed corrections are left behind", async () => {
    const user = userEvent.setup();
    const kept = { ...DRAFT, version: 3, corrected: [{ from: 0, text: "Dear Ada" }] };
    open(`/${ONE}`, {
      [`GET ${BASE}/${ONE}`]: [200, { page: DRAFT, current: null, canPublish: false }],
      [`PUT ${BASE}/${ONE}/lines`]: [200, { page: kept, current: null, canPublish: false }],
    });
    const first = await screen.findByRole("textbox", { name: /^Line 1/ });
    await waitFor(() => {
      expect(hasUnsavedChanges()).toBe(false);
    });
    await user.type(first, "!");
    expect(hasUnsavedChanges()).toBe(true);
    await user.click(screen.getByRole("link", { name: "Handwriting" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Stay here" }));
    await user.click(screen.getByRole("button", { name: "Keep for later" }));
    expect(await screen.findByText(/Your corrections are kept/)).toBeTruthy();
    expect(hasUnsavedChanges()).toBe(false);
    // Said of what was kept, not of what is typed after.
    await user.type(first, "?");
    expect(screen.queryByText(/Your corrections are kept/)).toBeNull();
    expect(hasUnsavedChanges()).toBe(true);
  });

  it("keeps corrections for later, and goes on from the version kept", async () => {
    const user = userEvent.setup();
    const kept = { ...DRAFT, version: 3, corrected: [{ from: 1, text: "the bay" }] };
    const sent = open(`/${ONE}`, {
      [`GET ${BASE}/${ONE}`]: [200, { page: DRAFT, current: null, canPublish: false }],
      [`PUT ${BASE}/${ONE}/lines`]: [200, { page: kept, current: null, canPublish: false }],
    });
    await user.click(await screen.findByRole("button", { name: "Keep for later" }));
    expect(await screen.findByText(/Your corrections are kept/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Keep for later" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    expect((sent.at(-1)?.body as { expectedVersion: number }).expectedVersion).toBe(3);
    // Without the permission to publish there is nothing to tick.
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/for staff only/)).toBeTruthy();
  });
});
