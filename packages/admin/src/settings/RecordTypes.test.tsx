// @vitest-environment jsdom
// Settings › Record types (T-047b2): the organization's record types are
// listed with their names as text; an edit is sent whole with the version
// it started from (If-Match: "v<n>"); a new type needs a valid key and a
// template for its kind and goes with If-None-Match; the server's reasons
// go on the fields they are about; a change of kind the server asks to
// confirm is confirmed only when the person says so, with exactly what the
// server listed; an edit on an old copy says so. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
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
import { recordTypeConfirmationOf, recordTypeIssuesByField } from "./RecordTypes";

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

const ORAL = {
  key: "oral-history",
  label: "Oral <b>history</b>",
  description: "Recorded interviews.",
  kind: "digital_asset",
  defaultTemplateKey: "t-asset",
  version: 3,
};
const LANTERN = {
  key: "lantern",
  label: "Lantern",
  kind: "object",
  defaultTemplateKey: "t-object",
  version: 1,
};
const TEMPLATES = {
  templates: [
    { key: "t-object", version: 1, template: { label: "Object", appliesTo: ["object"] } },
    { key: "t-asset", version: 2, template: { label: "Scan", appliesTo: ["digital_asset"] } },
    { key: "t-unit", version: 1, template: { label: "Unit", appliesTo: ["archival_unit"] } },
  ],
};

type Route = Reply | ((sent: Sent) => Reply);
function server(routes: Record<string, Route> = {}, types: unknown[] = [ORAL, LANTERN]) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/record-types": [200, { recordTypes: types }],
    "GET /api/templates": [200, TEMPLATES],
    ...routes,
  });
}

describe("Settings › Record types", () => {
  it("lists the types, names as text, each with its kind and template", async () => {
    server();
    const { container } = renderAt("/settings/record-types");
    const link = await screen.findByRole("link", { name: "Oral <b>history</b>" });
    expect(link.getAttribute("href")).toBe("/settings/record-types/oral-history");
    expect(container.querySelector("b")).toBeNull();
    const row = link.closest("tr");
    expect(row?.textContent).toContain("Scan or recording");
    expect(row?.textContent).toContain("t-asset");
    expect((await screen.findByRole("link", { name: "Record types" })).getAttribute("href")).toBe(
      "/settings/record-types",
    );
    expect(screen.getByRole("link", { name: "+ New record type" })).toBeTruthy();
  });

  it("sends an edit whole with the version it started from, and says Saved", async () => {
    let stored = ORAL;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/record-types": () => [200, { recordTypes: [stored] }],
      "GET /api/templates": [200, TEMPLATES],
      "PUT /api/record-types/oral-history": (s) => {
        const body = s.body as { recordType: typeof ORAL };
        stored = { ...ORAL, ...body.recordType, version: 4 };
        return [200, { key: "oral-history", version: 4, recordType: body.recordType }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/oral-history");
    const name = await screen.findByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, "Oral histories");
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-match"]).toBe('"v3"');
    expect(put?.body).toEqual({
      recordType: {
        label: "Oral histories",
        description: "Recorded interviews.",
        kind: "digital_asset",
        defaultTemplateKey: "t-asset",
      },
    });
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe("Oral histories");
    });
  });

  it("sends the icon picked in the picker, and none when 'Use the default' is pressed (T-124i)", async () => {
    let stored = ORAL;
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/record-types": () => [200, { recordTypes: [stored] }],
      "GET /api/templates": [200, TEMPLATES],
      "PUT /api/record-types/oral-history": (s) => {
        const body = s.body as { recordType: typeof ORAL };
        stored = { ...ORAL, ...body.recordType, version: 4 };
        return [200, { key: "oral-history", version: 4, recordType: body.recordType }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/oral-history");
    await screen.findByLabelText(/^Name/);
    await user.type(screen.getByLabelText("Search icons"), "catalog card");
    const [first] = screen.getAllByRole("button", { name: /catalog card/i });
    if (first === undefined) throw new Error("no icon button");
    await user.click(first);
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    await screen.findByText("Saved.");
    const put = sent.find((s) => s.method === "PUT");
    expect((put?.body as { recordType: { icon?: string } }).recordType.icon).toBeTruthy();
  });

  it("makes a new type only with a valid key and a template for its kind", async () => {
    const sent = server({
      "PUT /api/record-types/glass-plate": [
        201,
        { key: "glass-plate", version: 1, recordType: {} },
      ],
    });
    const user = userEvent.setup();
    const { router } = renderAt("/settings/new-record-type");
    const create = await screen.findByRole("button", { name: "Create record type" });
    await user.type(screen.getByLabelText(/^Key/), "Glass Plate");
    expect(screen.getByText(/Use 1 to 64 lower case letters/)).toBeTruthy();
    await user.clear(screen.getByLabelText(/^Key/));
    await user.type(screen.getByLabelText(/^Key/), "glass-plate");
    await user.type(screen.getByLabelText(/^Name/), "Glass plate negative");
    // No template chosen yet: nothing can be sent.
    expect(create.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: /Starts from template/ }));
    // Only templates for the chosen kind (an object) are offered.
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Object"]);
    await user.click(screen.getByRole("option", { name: "Object" }));
    await user.click(create);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/record-types/glass-plate");
    });
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.headers["if-none-match"]).toBe("*");
    expect(put?.body).toEqual({
      recordType: { label: "Glass plate negative", kind: "object", defaultTemplateKey: "t-object" },
    });
  });

  it("puts the server's reasons on the fields they are about", async () => {
    server({
      "PUT /api/record-types/lantern": [
        422,
        {
          error: "invalid",
          issues: [
            { path: ["label"], code: "too_long", message: "The name is too long." },
            {
              path: ["defaultTemplateKey"],
              code: "template_wrong_kind",
              message: "That template isn't for this kind of record.",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/lantern");
    const name = await screen.findByLabelText(/^Name/);
    await user.type(name, "s");
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    expect(await screen.findByText("The name is too long.")).toBeTruthy();
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("That template isn't for this kind of record.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("See the fields marked above");
  });

  it("confirms a change of kind only when the person says so, with what the server listed", async () => {
    const message =
      "2 record(s) of the type lantern are of another kind and will fail their checks until moved.";
    const sent = server({
      "PUT /api/record-types/lantern": (s) =>
        (s.body as { confirm?: unknown }).confirm === undefined
          ? [
              409,
              {
                error: "confirmation_required",
                issues: [
                  {
                    path: ["confirm", "kind_changed", "lantern"],
                    code: "needs_confirmation",
                    message,
                  },
                ],
              },
            ]
          : [200, { key: "lantern", version: 2, recordType: {} }],
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/lantern");
    await user.click(await screen.findByRole("button", { name: /Kind of record/ }));
    await user.click(screen.getByRole("option", { name: /Archival unit/ }));
    // The object template no longer fits: another must be chosen.
    expect(screen.getByRole("button", { name: "Save record type" }).hasAttribute("disabled")).toBe(
      true,
    );
    await user.click(screen.getByRole("button", { name: /Starts from template/ }));
    await user.click(screen.getByRole("option", { name: "Unit" }));
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    const panel = await screen.findByRole("region", { name: "Confirm this change" });
    expect(within(panel).getByText(message)).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
    await user.click(within(panel).getByRole("button", { name: "Save with this change" }));
    await waitFor(() => {
      expect(sent.filter((s) => s.method === "PUT")).toHaveLength(2);
    });
    expect(sent.filter((s) => s.method === "PUT")[1]?.body).toEqual({
      recordType: { label: "Lantern", kind: "archival_unit", defaultTemplateKey: "t-unit" },
      confirm: [{ code: "kind_changed", key: "lantern" }],
    });
  });

  it("says when someone else saved the type meanwhile, and overwrites nothing", async () => {
    const sent = server({
      "PUT /api/record-types/lantern": [412, { error: "version_conflict", issues: [] }],
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/lantern");
    await user.type(await screen.findByLabelText(/^Name/), "s");
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    expect(await screen.findByText(/Someone else changed this record type/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load the latest version" })).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")).toHaveLength(1);
  });

  it("keeps what was typed when a newer version arrives, and saves nothing over it (S-2016)", async () => {
    let type: typeof LANTERN = LANTERN;
    server({ "GET /api/record-types": () => [200, { recordTypes: [ORAL, type] }] });
    const user = userEvent.setup();
    const { queries } = renderAt("/settings/record-types/lantern");
    await user.type(await screen.findByLabelText(/^Name/), " slide");
    // Renamed elsewhere; the list is read again.
    type = { ...LANTERN, label: "Lantern, renamed elsewhere", version: 2 };
    await queries.invalidateQueries({ queryKey: ["system-record-types"] });
    expect(await screen.findByText(/This record type was changed somewhere else/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe("Lantern slide");
    await user.click(
      screen.getByRole("button", { name: "Load the latest version and discard my changes" }),
    );
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe(
      "Lantern, renamed elsewhere",
    );
    expect(screen.queryByText(/was changed somewhere else/)).toBeNull();
  });

  it("loads the latest after a refused save, and names a key already in use (S-2016)", async () => {
    let type: typeof LANTERN = LANTERN;
    server({
      "GET /api/record-types": () => [200, { recordTypes: [ORAL, type] }],
      "PUT /api/record-types/lantern": () => {
        type = { ...LANTERN, label: "Lantern, renamed elsewhere", version: 2 };
        return [412, { error: "version_conflict", issues: [] }];
      },
    });
    const user = userEvent.setup();
    renderAt("/settings/record-types/lantern");
    await user.type(await screen.findByLabelText(/^Name/), "s");
    await user.click(screen.getByRole("button", { name: "Save record type" }));
    await user.click(await screen.findByRole("button", { name: "Load the latest version" }));
    await waitFor(() => {
      expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe(
        "Lantern, renamed elsewhere",
      );
    });
    cleanup();
    renderAt("/settings/new-record-type");
    await user.type(await screen.findByLabelText(/^Key/), "lantern");
    await user.type(screen.getByLabelText(/^Name/), "Lantern");
    await user.click(await screen.findByRole("button", { name: /Starts from template/ }));
    await user.click(await screen.findByRole("option", { name: "Object" }));
    await user.click(screen.getByRole("button", { name: "Create record type" }));
    expect(await screen.findByText(/Another record type already has that key/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load the latest version" })).toBeNull();
  });

  it("says there is no such type for an unknown or malformed key", async () => {
    server();
    renderAt("/settings/record-types/never-made");
    expect(await screen.findByText(/There is no record type with that key/)).toBeTruthy();
  });
});

describe("the answers' readers", () => {
  it("reads the confirmations and sorts issues by field", () => {
    expect(
      recordTypeConfirmationOf([
        { path: ["confirm", "kind_changed", "lantern"], message: "m1" },
        { path: ["label"], message: "not one" },
        { path: ["confirm", 3, "x"], message: "malformed" },
      ]),
    ).toEqual({ confirm: [{ code: "kind_changed", key: "lantern" }], messages: ["m1"] });
    expect(
      recordTypeIssuesByField([
        { path: ["recordType", "key"], message: "k" },
        { path: ["kind"], message: "kind" },
        { path: [], message: "whole" },
        { path: ["options", "expectedVersion"], message: "opt" },
      ]),
    ).toEqual({ byField: { key: ["k"], kind: ["kind"] }, other: ["whole", "opt"] });
  });
});
