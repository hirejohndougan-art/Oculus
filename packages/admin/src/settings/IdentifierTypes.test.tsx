// @vitest-environment jsdom
// Settings › ID numbers (T-047a): the organization's identifier types are
// listed with labels as text; an edit is sent with the tag it started from
// (If-Match: "t-<tag>"), keeping what the screen doesn't show; a new type
// needs a valid key and goes with If-None-Match; changes the server asks to
// confirm (changes records use, published records, published records a new
// format takes off public sites) are confirmed only when the person says
// so, with exactly what the server listed; an edit on an old copy says so.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import {
  mergedConfirmation,
  numberingText,
  typeConfirmationOf,
  typeDraft,
  typeFromDraft,
} from "./identifierTypeForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITES = [
  {
    siteId: SITE_1,
    organizationId: ORG_A,
    siteName: "Invented archive site",
    organizationName: "Invented Archive",
  },
];
const admin = { ...me(SITES), systemAdmin: true };

const TAG = "a".repeat(32);
const ACCESSION = {
  type: {
    organizationId: ORG_A,
    key: "accession_number",
    label: "Accession <b>number</b>",
    pattern: "####.###",
    uniqueness: "all_time",
    autoNumber: { style: "year", separator: ".", digits: 3 },
    public: true,
  },
  tag: TAG,
};
const BOX = {
  type: { organizationId: ORG_A, key: "box", label: "Box label", uniqueness: "none" },
  tag: "b".repeat(32),
};

type Handler = (request: Sent) => Reply;

function server(extra: Record<string, Reply | Handler> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/identifier-types": [200, { identifierTypes: [ACCESSION, BOX] }],
    ...extra,
  });
}

describe("the form model", () => {
  it("keeps what the screen doesn't edit, and drops numbering and public when switched off", () => {
    // A setting a later version may add travels back as it came.
    expect(typeFromDraft(typeDraft({ ...ACCESSION.type, later: 1 })).later).toBe(1);
    const draft = typeDraft(ACCESSION.type);
    expect(typeFromDraft(draft)).toEqual({
      organizationId: ORG_A,
      label: "Accession <b>number</b>",
      pattern: "####.###",
      uniqueness: "all_time",
      autoNumber: { style: "year", separator: ".", digits: 3 },
      public: true,
    });
    const off = typeFromDraft({ ...draft, numbering: "none", isPublic: false, pattern: " " });
    expect(off).toEqual({
      organizationId: ORG_A,
      label: "Accession <b>number</b>",
      uniqueness: "all_time",
    });
    expect(typeFromDraft({ ...draft, numbering: "prefix", prefix: "DHS-", digits: "4" })).toEqual(
      expect.objectContaining({ autoNumber: { style: "prefix", prefix: "DHS-", digits: 4 } }),
    );
    // Not a whole number: sent as typed, so the server's check names the problem.
    expect(typeFromDraft({ ...draft, digits: "four" }).autoNumber).toEqual({
      style: "year",
      separator: ".",
      digits: "four",
    });
  });

  it("reads confirmations, published records and dropped records, and merges them one at a time", () => {
    const first = typeConfirmationOf([
      { path: ["confirm", "format_changed", "box"], code: "needs_confirmation", message: "m" },
      { path: ["droppedFromPublic", "r1"], code: "published_record_dropped", message: "x" },
      { path: ["droppedFromPublic", "r2"], code: "published_record_dropped", message: "x" },
      { path: ["droppedFromPublic", "r2"], code: "published_record_dropped", message: "x" },
    ]);
    expect(first).toEqual({
      confirm: [{ code: "format_changed", key: "box" }],
      messages: ["m"],
      publishedRecords: 0,
      dropped: ["r1", "r2"],
    });
    const second = typeConfirmationOf([
      { path: ["confirmPublished"], code: "publishes_records", message: "x" },
      { path: ["publishedRecords", "r3"], code: "published_record_affected", message: "x" },
    ]);
    expect(mergedConfirmation(first, second)).toEqual({
      confirm: [{ code: "format_changed", key: "box" }],
      messages: ["m"],
      publishedRecords: 1,
      // The records the server listed, kept for their links (S-103c).
      publishedIds: ["r3"],
      dropped: ["r1", "r2"],
    });
    // A later answer that lists none keeps the ones confirmed before.
    expect(mergedConfirmation(mergedConfirmation(first, second), first).publishedIds).toEqual([
      "r3",
    ]);
    expect(numberingText(ACCESSION.type)).toBe("Year.000");
    expect(numberingText(BOX.type)).toBe("Typed in");
  });
});

describe("Settings › ID numbers", () => {
  it("is in the list of settings, and lists the types with labels as text, each linking to its editor", async () => {
    server();
    const { container } = renderAt("/settings/identifier-types");
    expect(await screen.findByRole("link", { name: "ID numbers" })).toBeTruthy();
    const link = await screen.findByRole("link", { name: "Accession <b>number</b>" });
    expect(link.getAttribute("href")).toBe("/settings/identifier-types/accession_number");
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText("Staff only")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "ID number types of Invented Archive" }),
    ).toBeTruthy();
  });

  it("saves an edit with the tag it started from, keeping what the screen doesn't show", async () => {
    const sent = server({
      "PUT /api/identifier-types/accession_number": (s) => [
        200,
        {
          type: {
            key: "accession_number",
            ...(s.body as { identifierType: object }).identifierType,
          },
          tag: "c".repeat(32),
          publishedRecords: [],
          droppedFromPublic: [],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/accession_number");
    const name = await screen.findByRole("textbox", { name: /^Name/ });
    await user.clear(name);
    await user.type(name, "Accession number");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe(`"t-${TAG}"`);
    expect(put?.headers["if-none-match"]).toBeUndefined();
    const body = put?.body as { identifierType: Record<string, unknown> };
    expect(body.identifierType).toEqual({
      ...ACCESSION.type,
      key: undefined,
      label: "Accession number",
    });
    expect(body.identifierType.key).toBeUndefined();
    expect(Object.keys(body)).toEqual(["identifierType"]);
  });

  it("asks before changes the server wants confirmed, then sends exactly those back", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/identifier-types/box": () => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                {
                  path: ["confirm", "format_changed", "box"],
                  code: "needs_confirmation",
                  message: "2 records hold numbers of Box label that don't fit the new format.",
                },
                {
                  path: ["droppedFromPublic", "r1"],
                  code: "published_record_dropped",
                  message: "x",
                },
              ],
            },
          ];
        }
        return [200, { ...BOX, tag: "d".repeat(32), droppedFromPublic: ["r1"] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.type(await screen.findByRole("textbox", { name: /^Format/ }), "B-###");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect(
      await screen.findByText("2 records hold numbers of Box label that don't fit the new format."),
    ).toBeTruthy();
    expect(screen.getByText(/Now: 1 published record would show as not available/)).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT").length).toBe(2);
    });
    const puts = sent
      .filter((s) => s.method === "PUT")
      .map((s) => s.body as Record<string, unknown>);
    expect(puts[0]?.confirm).toBeUndefined();
    expect(puts[1]?.confirm).toEqual([{ code: "format_changed", key: "box" }]);
    expect(puts[1]?.confirmDropped).toEqual(["r1"]);
    expect(puts[1]?.confirmPublished).toBeUndefined();
  });

  it("says a change to a public type shows on the published records that carry its numbers (S-103a)", async () => {
    server({
      "PUT /api/identifier-types/box": [
        409,
        {
          error: "confirmation_required",
          issues: [
            { path: ["confirmPublished"], code: "publishes_records", message: "x" },
            { path: ["publishedRecords", "r1"], code: "published_record_affected", message: "x" },
            { path: ["publishedRecords", "r2"], code: "published_record_affected", message: "x" },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.type(await screen.findByRole("textbox", { name: /^Format/ }), "B-###");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect(
      await screen.findByText(
        "This change shows at once on 2 published records that carry numbers of this type.",
      ),
    ).toBeTruthy();
  });

  it("each time the server asks again, focus goes to what it now asks (Stage 2 review)", async () => {
    let calls = 0;
    const ask = (issue: Record<string, unknown>): Reply => [
      409,
      { error: "confirmation_required", issues: [issue] },
    ];
    server({
      "PUT /api/identifier-types/box": () => {
        calls += 1;
        return calls === 1
          ? ask({ path: [], code: "publishes_records", message: "x" })
          : ask({
              path: ["confirm", "made_public", "box"],
              code: "needs_confirmation",
              message: "Numbers of Box label become public.",
            });
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.click(await screen.findByRole("checkbox", { name: /may be shown on public sites/ }));
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    const first = await screen.findByRole("region", { name: "Confirm these changes" });
    expect(document.activeElement).toBe(first);
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText("Numbers of Box label become public.")).toBeTruthy();
    const second = screen.getByRole("region", { name: "Confirm these changes" });
    expect(second).not.toBe(first);
    expect(document.activeElement).toBe(second);
  });

  it("keeps the form as it was sent while a save is on its way (Stage 2 review)", async () => {
    const sent = server({
      "PUT /api/identifier-types/box": [200, { ...BOX, tag: "d".repeat(32) }],
    });
    // The PUT's answer waits until the test lets it go.
    const answer = globalThis.fetch;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) =>
      init.method === "PUT" ? held.then(() => answer(input, init)) : answer(input, init),
    );
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    const format = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Format/ });
    await user.type(format, "B-###");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Save ID number type" }).disabled,
      ).toBe(true);
    });
    // Typed and clicked while it is on its way: nothing changes.
    await user.type(format, "9");
    await user.click(screen.getByRole("checkbox", { name: /may be shown on public sites/ }));
    expect(format.value).toBe("B-###");
    expect(
      screen.getByRole<HTMLInputElement>("checkbox", { name: /may be shown on public sites/ })
        .checked,
    ).toBe(false);
    release();
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
    });
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.length).toBe(1);
    expect((puts[0]?.body as { identifierType: { pattern: string } }).identifierType.pattern).toBe(
      "B-###",
    );
  });

  it("says why when more records use the type than a change may check (Stage 2 review)", async () => {
    server({
      "PUT /api/identifier-types/box": [
        422,
        {
          error: "too_many_records",
          issues: [
            { path: [], code: "too_many_records", message: "Too many records use Box label." },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.type(await screen.findByRole("textbox", { name: /^Format/ }), "B-###");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect(await screen.findByText("Too many records use Box label.")).toBeTruthy();
  });

  it("cancelling a confirmation sends nothing more", async () => {
    const sent = server({
      "PUT /api/identifier-types/box": [
        409,
        {
          error: "confirmation_required",
          issues: [
            {
              path: ["confirm", "made_public", "box"],
              code: "needs_confirmation",
              message: "Numbers of Box label would be shown on public sites.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.click(
      await screen.findByRole("checkbox", {
        name: "Numbers of this type may be shown on public sites",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Numbers of Box label would be shown on public sites.")).toBeNull();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(1);
    expect(
      (sent.find((s) => s.method === "PUT")?.body as { identifierType: { public?: boolean } })
        .identifierType.public,
    ).toBe(true);
  });

  it("a confirmed save that then fails closes the confirmation and says why", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/identifier-types/box": () => {
        calls += 1;
        return calls === 1
          ? [
              409,
              {
                error: "confirmation_required",
                issues: [
                  {
                    path: ["confirm", "made_public", "box"],
                    code: "needs_confirmation",
                    message: "Numbers of Box label would be shown on public sites.",
                  },
                ],
              },
            ]
          : [412, { error: "version_conflict" }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.click(
      await screen.findByRole("checkbox", {
        name: "Numbers of this type may be shown on public sites",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    await user.click(await screen.findByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText(/Someone else changed this ID number type/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save with these changes" })).toBeNull();
    expect(sent.filter((s) => s.method === "PUT").length).toBe(2);
  });

  it("an edit made on an old copy says so", async () => {
    server({
      "PUT /api/identifier-types/box": [412, { error: "version_conflict" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/box");
    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "s");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect(await screen.findByText(/Someone else changed this ID number type/)).toBeTruthy();
  });

  it("confirms by the count when the server says there are too many records to list (S-118)", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/identifier-types/accession_number": () => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                { path: ["confirmPublishedCount"], code: "publishes_records", message: "x" },
                {
                  path: ["publishedRecordCount", 5200],
                  code: "published_records_counted",
                  message: "x",
                },
              ],
            },
          ];
        }
        return [200, { ...ACCESSION, tag: "f".repeat(32), publishedRecords: [] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types/accession_number");
    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "s");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect(
      await screen.findByText(
        /This change shows at once on 5,200 published records that carry numbers of this type\. That is too many to list one by one: saving confirms that number/,
      ),
    ).toBeTruthy();
    // No list to show: nothing offers one, and nothing is read.
    expect(screen.queryByRole("button", { name: "Show these records" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT").length).toBe(2);
    });
    const puts = sent
      .filter((s) => s.method === "PUT")
      .map((s) => s.body as Record<string, unknown>);
    expect(puts[0]?.confirmPublishedCount).toBeUndefined();
    expect(puts[1]?.confirmPublishedCount).toBe(5200);
    // The count is what is confirmed, not a plain yes.
    expect(puts[1]?.confirmPublished).toBeUndefined();
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
  });

  it("lists the records a change touches as links, read only when asked for (S-103c)", async () => {
    const R1 = "11111111-1111-4111-8111-111111111111";
    const R2 = "22222222-2222-4222-8222-222222222222";
    const R3 = "33333333-3333-4333-8333-333333333333";
    const sent = server({
      "PUT /api/identifier-types/accession_number": [
        409,
        {
          error: "confirmation_required",
          issues: [
            { path: ["confirmPublished"], code: "publishes_records", message: "x" },
            { path: ["publishedRecords", R1], code: "published_record_affected", message: "x" },
            { path: ["publishedRecords", R2], code: "published_record_affected", message: "x" },
            { path: ["droppedFromPublic", R3], code: "published_record_dropped", message: "x" },
          ],
        },
      ],
      [`GET /api/records/${R1}`]: [
        200,
        { record: { id: R1, title: "An invented <b>lantern</b>", siteId: SITE_1 }, version: 2 },
      ],
      [`GET /api/records/${R2}`]: [404, { error: "not_found" }],
      [`GET /api/records/${R3}`]: [200, { record: { id: R3, title: "An invented ledger" } }],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/identifier-types/accession_number");
    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "s");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    const shows = await screen.findByRole("button", { name: "Show these records" });
    // Nothing is read until asked for.
    expect(sent.some((s) => s.path.startsWith("/api/records/"))).toBe(false);
    await user.click(shows);
    const link = await screen.findByRole("link", { name: "An invented <b>lantern</b>" });
    expect(link.getAttribute("href")).toBe(`/sites/${SITE_1}/records/${R1}`);
    expect(container.querySelector("b")).toBeNull();
    expect(
      await screen.findByText(
        /A record that can't be opened now \(it may have been deleted or moved\)/,
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide these records" })).toBeTruthy();
    // The records a new format takes off, on their own button; one with no site is named, not linked.
    await user.click(screen.getByRole("button", { name: "Show the records this takes off" }));
    expect(await screen.findByText(/An invented ledger \(it belongs to no site\)/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "An invented ledger" })).toBeNull();
    // Each record is asked for without a site, once.
    const reads = sent.filter((s) => s.path.startsWith("/api/records/"));
    expect(reads.map((s) => s.path).sort()).toEqual(
      [R1, R2, R3].map((id) => `/api/records/${id}`).sort(),
    );
    expect(reads.every((s) => s.headers["x-oculus-site"] === undefined)).toBe(true);
  });

  it("keeps what was typed when a newer version arrives from an old cached list, and says so (S-103c)", async () => {
    let lists = 0;
    const NEWER = {
      type: { ...BOX.type, label: "Box label, renamed elsewhere" },
      tag: "e".repeat(32),
    };
    server({
      "GET /api/identifier-types": () => [
        200,
        { identifierTypes: [ACCESSION, ++lists === 1 ? BOX : NEWER] },
      ],
    });
    // The list's second read (the editor's, behind the cached list) waits until released.
    const inner = globalThis.fetch as (input: string, init?: RequestInit) => Promise<Response>;
    let asked = 0;
    let release: (() => void) | undefined;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (input === "/api/identifier-types" && (init?.method ?? "GET") === "GET" && ++asked === 2) {
        return new Promise<Response>((resolve) => {
          release = () => {
            resolve(inner(input, init));
          };
        });
      }
      return inner(input, init);
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types");
    await user.click(await screen.findByRole("link", { name: "Box label" }));
    const name = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Name/ });
    expect(name.value).toBe("Box label");
    await user.type(name, " for maps");
    await waitFor(() => {
      expect(release).toBeDefined();
    });
    release?.();
    // The newer version is there, but the form and what was typed stay.
    expect(
      await screen.findByText(
        /This ID number type was changed somewhere else since this page read it/,
      ),
    ).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Name/ }).value).toBe(
      "Box label for maps",
    );
    await user.click(
      screen.getByRole("button", { name: "Load the latest version and discard my changes" }),
    );
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Name/ }).value).toBe(
        "Box label, renamed elsewhere",
      );
    });
    expect(screen.queryByText(/was changed somewhere else/)).toBeNull();
  });

  it("takes a newer version at once when nothing has been typed", async () => {
    let lists = 0;
    const NEWER = {
      type: { ...BOX.type, label: "Box label, renamed elsewhere" },
      tag: "e".repeat(32),
    };
    server({
      "GET /api/identifier-types": () => [
        200,
        { identifierTypes: [ACCESSION, ++lists === 1 ? BOX : NEWER] },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/identifier-types");
    await user.click(await screen.findByRole("link", { name: "Box label" }));
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Name/ }).value).toBe(
        "Box label, renamed elsewhere",
      );
    });
    expect(screen.queryByText(/was changed somewhere else/)).toBeNull();
  });

  it("shows the server's problems as text", async () => {
    server({
      "PUT /api/identifier-types/box": [
        422,
        {
          error: "invalid",
          issues: [{ path: ["pattern"], code: "invalid_repeat", message: "A repeat <i>x</i>." }],
        },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/identifier-types/box");
    await user.type(await screen.findByRole("textbox", { name: /^Format/ }), "#{999}");
    await user.click(screen.getByRole("button", { name: "Save ID number type" }));
    expect((await screen.findAllByText("A repeat <i>x</i>.")).length).toBeGreaterThan(0);
    expect(container.querySelector("i")).toBeNull();
    // The field it names says so itself (S-103b).
    const format = screen.getByRole("textbox", { name: /^Format/ });
    expect(format.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("textbox", { name: /^Name/ }).getAttribute("aria-invalid")).not.toBe(
      "true",
    );
  });

  it("a new type needs a valid key and is created with If-None-Match", async () => {
    const sent = server({
      "PUT /api/identifier-types/object_number": (s) => [
        201,
        {
          type: { key: "object_number", ...(s.body as { identifierType: object }).identifierType },
          tag: "e".repeat(32),
          publishedRecords: [],
        },
      ],
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/new-identifier-type");
    const key = await screen.findByRole("textbox", { name: /^Key/ });
    await user.type(key, "Object number");
    expect(screen.getByText(/Use 1 to 64 lower case letters/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Create ID number type" }).hasAttribute("disabled"),
    ).toBe(true);
    await user.clear(key);
    await user.type(key, "object_number");
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Object number");
    await user.click(screen.getByRole("button", { name: "Create ID number type" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/identifier-types/object_number");
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["if-match"]).toBeUndefined();
    // Staff only and never reused unless someone chooses otherwise.
    expect((put?.body as { identifierType: unknown }).identifierType).toEqual({
      organizationId: ORG_A,
      label: "Object number",
      uniqueness: "all_time",
    });
  });

  it("names a new type's key that is already in use, with no newer version to load (S-2016)", async () => {
    server({
      "PUT /api/identifier-types/box": [412, { error: "version_conflict", issues: [] }],
    });
    const user = userEvent.setup();
    renderAt("/settings/new-identifier-type");
    await user.type(await screen.findByRole("textbox", { name: /^Key/ }), "box");
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Box");
    await user.click(screen.getByRole("button", { name: "Create ID number type" }));
    expect(await screen.findByText(/Another ID number type already has that key/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load the latest version" })).toBeNull();
  });

  it("an address that isn't a type key, or a key that isn't there, asks nothing more", async () => {
    const sent = server();
    renderAt("/settings/identifier-types/Not%20a%20key");
    expect(await screen.findByText(/There is no ID number type with that key/)).toBeTruthy();
    expect(sent.some((s) => s.path === "/api/identifier-types")).toBe(false);
    cleanup();
    server();
    renderAt("/settings/identifier-types/missing");
    expect(await screen.findByText(/There is no ID number type with that key/)).toBeTruthy();
  });
});
