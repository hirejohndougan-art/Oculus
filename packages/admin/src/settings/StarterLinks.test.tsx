// @vitest-environment jsdom
// Settings › Templates › Starter link fields (S-376, D-371): the plan is
// shown before anything is added (fields to add, held, in the way); the add
// sends only the plan's template version, after a confirmation and a recent
// sign-in; a template changed since the plan is explained with a way to plan
// again; a refused Dublin Core step after the fields were added says so.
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
import { addBody, addsAnything, type StarterLinksPlan } from "./StarterLinks";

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

const PLAN: StarterLinksPlan = {
  templateKey: "item",
  templateVersion: 7,
  fieldsToAdd: ["creator_agent", "place_link"],
  fieldsInTheWay: ["related_items"],
  fieldsHeld: [],
  mappingToAdd: [
    { field: "creator_agent", term: "creator" },
    { field: "place_link", term: "spatial" },
  ],
  unmappedFields: [],
  mappingStored: true,
};

const TEMPLATE = {
  key: "item",
  version: 7,
  template: {
    key: "item",
    organizationId: ORG_A,
    label: "Item",
    appliesTo: ["object"],
    fields: [],
  },
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)> = {}) {
  return fakeServer({
    "GET /api/me": [200, admin],
    "GET /api/templates": [200, { templates: [TEMPLATE] }],
    "GET /api/templates/item": [200, TEMPLATE],
    "GET /api/templates/item/starter-links": [200, PLAN],
    ...routes,
  });
}

const ADDED = {
  templateKey: "item",
  templateVersion: 8,
  fieldsAdded: ["creator_agent", "place_link"],
  mappingAdded: PLAN.mappingToAdd,
};

describe("the starter link fields screen", () => {
  it("is linked from the template", async () => {
    server();
    renderAt("/settings/templates/item");
    const link = await screen.findByRole("link", { name: "Starter link fields" });
    expect(link.getAttribute("href")).toBe("/settings/templates/item/starter-links");
  });

  it("shows the plan before adding: fields to add, in the way, and the Dublin Core entries", async () => {
    server({
      "GET /api/templates/item/starter-links": [
        200,
        { ...PLAN, fieldsHeld: ["related_items"], fieldsInTheWay: ["place_link"] },
      ],
    });
    renderAt("/settings/templates/item/starter-links");
    expect(
      await screen.findByRole("heading", { name: "Starter link fields for item" }),
    ).toBeTruthy();
    expect(screen.getAllByText("Creator (linked record), Place (linked record)")).toHaveLength(2);
    expect(screen.getByText(/Held: records still hold values/)).toBeTruthy();
    expect(screen.getByText("Related items")).toBeTruthy();
    expect(screen.getByText(/Left alone: a field of that name is staff-only/)).toBeTruthy();
    expect(screen.getByText(/Template version 7/)).toBeTruthy();
  });

  it("says when there is nothing to add, and leaves the button off", async () => {
    server({
      "GET /api/templates/item/starter-links": [
        200,
        { ...PLAN, fieldsToAdd: [], fieldsInTheWay: [], mappingToAdd: [] },
      ],
    });
    renderAt("/settings/templates/item/starter-links");
    expect(
      await screen.findByText(/Nothing to add: this template has the starter link/),
    ).toBeTruthy();
    const button = screen.getByRole("button", { name: "Add the starter link fields" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds only after a confirmation and a recent sign-in, sending the plan's version alone, then plans again", async () => {
    const user = userEvent.setup();
    let posts = 0;
    let plans = 0;
    const sent = server({
      "GET /api/templates/item/starter-links": () => {
        plans++;
        return [200, PLAN];
      },
      "POST /api/templates/item/starter-links": () => {
        posts++;
        return posts === 1 ? [403, { error: "reauthentication_required" }] : [200, ADDED];
      },
      "POST /api/reauthenticate": [200, { ok: true }],
    });
    renderAt("/settings/templates/item/starter-links");
    await user.click(await screen.findByRole("button", { name: "Add the starter link fields" }));
    // Nothing is sent before the confirmation.
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(0);
    expect(screen.getByText(/gains 2 public fields: Creator \(linked record\)/)).toBeTruthy();
    expect(screen.getByText(/Dublin Core gains Creator \(linked record\) as creator/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add them" }));
    expect(await screen.findByRole("heading", { name: "Confirm it's you" })).toBeTruthy();
    await user.type(screen.getByLabelText("Your password"), "invented password");
    await user.type(screen.getByLabelText("Code from your app, or a recovery code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm and continue" }));
    await waitFor(() => {
      expect(posts).toBe(2);
    });
    const post = sent
      .filter((s) => s.method === "POST" && s.path === "/api/templates/item/starter-links")
      .at(-1);
    expect(post?.body).toEqual({ expectedTemplateVersion: 7 });
    expect(await screen.findByText(/Done\. Fields added: Creator \(linked record\)/)).toBeTruthy();
    await waitFor(() => {
      expect(plans).toBe(2);
    });
  });

  it("explains a template changed after the plan, and plans again on request", async () => {
    const user = userEvent.setup();
    let plans = 0;
    server({
      "GET /api/templates/item/starter-links": () => {
        plans++;
        return [200, PLAN];
      },
      "POST /api/templates/item/starter-links": [409, { error: "version_conflict", issues: [] }],
    });
    renderAt("/settings/templates/item/starter-links");
    await user.click(await screen.findByRole("button", { name: "Add the starter link fields" }));
    await user.click(screen.getByRole("button", { name: "Add them" }));
    expect(
      await screen.findByText(/The template was changed after this plan was made/),
    ).toBeTruthy();
    await waitFor(() => {
      expect(plans).toBeGreaterThanOrEqual(2);
    });
    const before = plans;
    await user.click(screen.getByRole("button", { name: "Plan again" }));
    await waitFor(() => {
      expect(plans).toBeGreaterThan(before);
    });
  });

  it("says the fields were added when only the Dublin Core step was refused", async () => {
    const user = userEvent.setup();
    server({
      "POST /api/templates/item/starter-links": [
        409,
        {
          error: "invalid",
          issues: [{ path: [], code: "fields_added", message: "The fields were added." }],
        },
      ],
    });
    renderAt("/settings/templates/item/starter-links");
    await user.click(await screen.findByRole("button", { name: "Add the starter link fields" }));
    await user.click(screen.getByRole("button", { name: "Add them" }));
    expect(
      await screen.findByText(/The fields were added, but their Dublin Core entries were not/),
    ).toBeTruthy();
  });

  it("is for system managers, and explains a template that isn't for items", async () => {
    server({
      "GET /api/templates/item/starter-links": [403, { error: "not_permitted" }],
    });
    renderAt("/settings/templates/item/starter-links");
    expect(
      await screen.findByText(/Only system managers can add the starter link fields/),
    ).toBeTruthy();
    cleanup();
    server({
      "GET /api/templates/item/starter-links": [
        422,
        {
          error: "invalid",
          issues: [{ path: ["options", "templateKey"], code: "not_item_template", message: "x" }],
        },
      ],
    });
    renderAt("/settings/templates/item/starter-links");
    expect(
      await screen.findByText(/for templates of objects, archival units or digital assets/),
    ).toBeTruthy();
  });

  it("builds the body from the plan's version alone", () => {
    expect(addBody(PLAN)).toEqual({ expectedTemplateVersion: 7 });
    expect(addsAnything({ ...PLAN, fieldsToAdd: [], mappingToAdd: [] })).toBe(false);
    expect(addsAnything({ ...PLAN, fieldsToAdd: [], mappingToAdd: PLAN.mappingToAdd })).toBe(true);
  });
});
