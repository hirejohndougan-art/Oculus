// @vitest-environment jsdom
// Settings › Templates › Dublin Core (T-050e): a template with no mapping
// says its records aren't shown and offers a start from the fields'
// standards (public fields only); a mapping is saved with If-None-Match the
// first time and If-Match after; a change that shows on published records
// is sent with confirmPublished only once the person confirms; the
// server's problems name the row; a stored entry for a staff-only field is
// shown as such. The term list is core's. All text from the server is
// shown as text.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DUBLIN_CORE_TERMS } from "@oculus/core";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  holdAnswers,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { DUBLIN_CORE_TERM_LABELS, suggestedEntries, mappableFields } from "./DublinCoreEditor";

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

const field = (key: string, label: string, visibility: string, extra: object = {}) => ({
  key,
  label,
  kind: key === "rights" ? "rights" : "text",
  required: false,
  repeatable: false,
  visibility,
  inherited: false,
  ...extra,
});

const TEMPLATE = {
  key: "lantern",
  version: 3,
  template: {
    key: "lantern",
    organizationId: ORG_A,
    label: "Lanterns <b>bold</b>",
    appliesTo: ["object"],
    fields: [
      field("rights", "Rights", "public"),
      field("maker", "Maker", "public", {
        standards: [{ standard: "dcterms", element: "creator" }],
      }),
      field("shelf", "Shelf", "staff", {
        standards: [{ standard: "dcterms", element: "spatial" }],
      }),
    ],
  },
};

const NO_MAPPING = { key: "lantern", version: 0, mapping: null };
const MAPPING = {
  key: "lantern",
  version: 2,
  mapping: {
    template: "lantern",
    organizationId: ORG_A,
    entries: [
      { field: "rights", term: "rights" },
      { field: "maker", term: "creator" },
    ],
  },
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/templates": [200, { templates: [TEMPLATE] }],
    "GET /api/templates/lantern": [200, TEMPLATE],
    "GET /api/templates/lantern/dublin-core": [200, MAPPING],
    ...routes,
  });
}

const saved = (s: Sent): Reply => [
  200,
  {
    key: "lantern",
    version: 3,
    mapping: {
      template: "lantern",
      organizationId: ORG_A,
      ...(s.body as { mapping: object }).mapping,
    },
    publishedRecords: [],
  },
];

describe("the Dublin Core screen", () => {
  it("is linked from the template", async () => {
    server();
    renderAt("/settings/templates/lantern");
    const link = await screen.findByRole("link", { name: "Dublin Core mapping" });
    expect(link.getAttribute("href")).toBe("/settings/templates/lantern/dublin-core");
  });

  it("says a template with no mapping isn't shown, and fills in public fields from their standards", async () => {
    const sent = server({
      "GET /api/templates/lantern/dublin-core": [200, NO_MAPPING],
      "PUT /api/templates/lantern/dublin-core": saved,
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText(/has no Dublin Core mapping yet/)).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Dublin Core for Lanterns <b>bold</b>" }),
    ).toBeTruthy();
    expect(container.querySelector("b")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Fill in from the fields' standards" }));
    const rows = within(screen.getByRole("list", { name: "Mapped fields" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.headers["if-match"]).toBeUndefined();
    // The staff-only Shelf is never suggested, though its standards name a term.
    expect(put?.body).toEqual({
      mapping: {
        entries: [
          { field: "rights", term: "rights" },
          { field: "maker", term: "creator" },
        ],
      },
    });
  });

  it("saves a change with If-Match and no confirmation unless asked", async () => {
    const sent = server({ "PUT /api/templates/lantern/dublin-core": saved });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText("Version 2")).toBeTruthy();
    expect(screen.queryByText(/has no Dublin Core mapping yet/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v2"');
    expect(put?.body).toEqual({ mapping: { entries: [{ field: "rights", term: "rights" }] } });
  });

  it("keeps the rows still while it saves, so nothing changed meanwhile is lost (S-1834)", async () => {
    server({ "PUT /api/templates/lantern/dublin-core": saved });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Remove row 2" }));
    const release = holdAnswers("/dublin-core");
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    const still = () =>
      ["Remove row 1", /Row 1 field|Row 1: field/i, /Map a field/].map(
        (name) => screen.getByRole<HTMLButtonElement>("button", { name }).disabled,
      );
    await waitFor(() => {
      expect(still()).toEqual([true, true, true]);
    });
    release();
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(still()).toEqual([false, false, false]);
  });

  it("sends confirmPublished only after the person confirms", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/templates/lantern/dublin-core": (s) => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                { path: ["confirmPublished"], code: "publishes_records", message: "x" },
                {
                  path: ["publishedRecords", "r1"],
                  code: "published_record_affected",
                  message: "x",
                },
                {
                  path: ["publishedRecords", "r2"],
                  code: "published_record_affected",
                  message: "x",
                },
              ],
            },
          ];
        }
        const [status, body] = saved(s);
        return [status, { ...(body as object), publishedRecords: ["r1", "r2"] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText(/shows at once on 2 published records/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save and update the public sites" }));
    expect(await screen.findByText(/show it now on 2 published records/)).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT").map((s) => s.body as object);
    expect(puts).toHaveLength(2);
    expect(puts[0]).not.toHaveProperty("confirmPublished");
    expect(puts[1]).toHaveProperty("confirmPublished", true);
  });

  it("past the list's limit, shows the count and sends it back (S-039)", async () => {
    let calls = 0;
    const sent = server({
      "PUT /api/templates/lantern/dublin-core": (s) => {
        calls += 1;
        if (calls === 1) {
          return [
            409,
            {
              error: "confirmation_required",
              issues: [
                { path: ["confirmPublishedCount"], code: "publishes_records", message: "x" },
                {
                  path: ["publishedRecordCount", 12345],
                  code: "published_records_counted",
                  message: "x",
                },
              ],
            },
          ];
        }
        const [status, body] = saved(s);
        return [status, { ...(body as object), publishedRecords: [], publishedRecordCount: 12345 }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText(/shows at once on 12,345 published records/)).toBeTruthy();
    expect(screen.getByText(/too many to list one by one/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save and update the public sites" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    const puts = sent.filter((s) => s.method === "PUT").map((s) => s.body as object);
    expect(puts[1]).toHaveProperty("confirmPublishedCount", 12345);
    expect(puts[1]).not.toHaveProperty("confirmPublished");
  });

  it("the template itself is confirmed by the count too, kept while more is asked (S-1662)", async () => {
    const answers: Reply[] = [
      [
        409,
        {
          error: "confirmation_required",
          issues: [
            { path: ["confirmPublishedCount"], code: "publishes_records", message: "x" },
            {
              path: ["publishedRecordCount", 12345],
              code: "published_records_counted",
              message: "x",
            },
          ],
        },
      ],
      [
        409,
        {
          error: "confirmation_required",
          issues: [
            {
              path: ["confirm", "key_removed", "maker"],
              code: "needs_confirmation",
              message: "The field maker is removed.",
            },
          ],
        },
      ],
      [200, { ...TEMPLATE, version: 4 }],
    ];
    const sent = server({
      "PUT /api/templates/lantern": () => answers.shift() ?? [500, {}],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern");
    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "s");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(
      await screen.findByText(/at once on 12,345 published records\. That is too many to list/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    expect(await screen.findByText("The field maker is removed.")).toBeTruthy();
    expect(screen.getByText(/at once on 12,345 published records/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save with these changes" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(3);
    });
    const puts = sent.filter((s) => s.method === "PUT").map((s) => s.body as object);
    expect(puts[0]).not.toHaveProperty("confirmPublishedCount");
    expect(puts[2]).toMatchObject({
      confirm: [{ code: "key_removed", key: "maker" }],
      confirmPublishedCount: 12345,
    });
    expect(puts[2]).not.toHaveProperty("confirmPublished");
  });

  it("saves an empty mapping when the template has no public fields left", async () => {
    const staffOnly = {
      ...TEMPLATE,
      template: {
        ...TEMPLATE.template,
        fields: TEMPLATE.template.fields.map((f) => ({ ...f, visibility: "staff" })),
      },
    };
    const sent = server({
      "GET /api/templates/lantern": [200, staffOnly],
      "GET /api/templates": [200, { templates: [staffOnly] }],
      "PUT /api/templates/lantern/dublin-core": saved,
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText(/no public fields left/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Remove row 1" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ mapping: { entries: [] } });
  });

  it("cancelling the confirmation sends nothing more", async () => {
    const sent = server({
      "PUT /api/templates/lantern/dublin-core": [
        409,
        {
          error: "confirmation_required",
          issues: [{ path: ["confirmPublished"], code: "publishes_records", message: "x" }],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Save mapping" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("names the row of each problem the server finds", async () => {
    server({
      "PUT /api/templates/lantern/dublin-core": [
        422,
        {
          error: "invalid",
          issues: [
            {
              path: ["entries", 1, "field"],
              code: "staff_field",
              message: "That field is staff only.",
            },
            {
              path: ["entries"],
              code: "rights_not_mapped",
              message: "Map the rights <i>first</i>.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText("Row 2 (Maker): That field is staff only.")).toBeTruthy();
    expect(screen.getByText("Map the rights <i>first</i>.")).toBeTruthy();
    expect(container.querySelector("i")).toBeNull();
  });

  it("offers to load the latest version when someone else saved meanwhile", async () => {
    server({
      "PUT /api/templates/lantern/dublin-core": [412, { error: "version_conflict", issues: [] }],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    await user.click(await screen.findByRole("button", { name: "Save mapping" }));
    expect(await screen.findByText(/Someone else saved this mapping/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load the latest version" })).toBeTruthy();
  });

  it("shows a stored entry for a staff-only field as such", async () => {
    server({
      "GET /api/templates/lantern/dublin-core": [
        200,
        {
          ...MAPPING,
          mapping: { ...MAPPING.mapping, entries: [{ field: "shelf", term: "spatial" }] },
        },
      ],
    });
    renderAt("/settings/templates/lantern/dublin-core");
    const rows = await screen.findByRole("list", { name: "Mapped fields" });
    await waitFor(() => {
      expect(within(rows).getAllByText(/Shelf \(shelf\): staff only/).length).toBeGreaterThan(0);
    });
  });

  it("asks nothing for a key that isn't a template key", async () => {
    const sent = server();
    renderAt("/settings/templates/..%2Fsessions/dublin-core");
    expect(await screen.findByText(/There is no template with that key/)).toBeTruthy();
    expect(sent.some((s) => s.path.includes("dublin-core"))).toBe(false);
  });
});

describe("the mapping helpers", () => {
  it("offer exactly core's DCMI terms, in the same order", () => {
    expect(DUBLIN_CORE_TERM_LABELS().map(([t]) => t)).toEqual([...DUBLIN_CORE_TERMS]);
  });

  it("never suggest staff-only fields, and suggest rights for a rights field", () => {
    const fields = mappableFields(TEMPLATE.template);
    expect(suggestedEntries(fields).map((e) => [e.field, e.term])).toEqual([
      ["rights", "rights"],
      ["maker", "creator"],
    ]);
    expect(mappableFields({ fields: [null, 1, { label: "no key" }] })).toEqual([]);
  });
});

describe("saving a mapping needs a recent sign-in (S-060a)", () => {
  it("a change while the password check is on its way drops the save it was for", async () => {
    let answer: (() => void) | undefined;
    const sent = server({
      "PUT /api/templates/lantern/dublin-core": [403, { error: "reauthentication_required" }],
      "POST /api/reauthenticate": [200, { reauthenticated: true }],
    });
    // The password check's reply is held until the test lets it go.
    const plain = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (input !== "/api/reauthenticate") return plain(input, init);
      return new Promise<Response>((resolve) => {
        answer = () => {
          resolve(plain(input, init));
        };
      });
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText("Version 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    await user.click(screen.getByRole("button", { name: "Remove row 1" }));
    answer?.();
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("a change to the mapping while the form is open drops the waiting save", async () => {
    const sent = server({
      "PUT /api/templates/lantern/dublin-core": [403, { error: "reauthentication_required" }],
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText("Version 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove row 1" }));
    expect(screen.queryByRole("heading", { name: "Confirm it's you" })).toBeNull();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("asks for the password and a code again, then saves the same change", async () => {
    let calls = 0;
    const sent = server({
      "POST /api/reauthenticate": [200, { reauthenticated: true }],
      "PUT /api/templates/lantern/dublin-core": (s) => {
        calls += 1;
        return calls === 1 ? [403, { error: "reauthentication_required" }] : saved(s);
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/templates/lantern/dublin-core");
    expect(await screen.findByText("Version 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove row 2" }));
    await user.click(screen.getByRole("button", { name: "Save mapping" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    expect(
      screen.getByText(/For changes to what the public sites show, enter your password/),
    ).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "an invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const puts = sent.filter((s) => s.method === "PUT");
    expect(puts.map((s) => s.body)).toEqual([
      { mapping: { entries: [{ field: "rights", term: "rights" }] } },
      { mapping: { entries: [{ field: "rights", term: "rights" }] } },
    ]);
  });
});
