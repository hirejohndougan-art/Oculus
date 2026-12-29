// @vitest-environment jsdom
// "Make a deed of gift form" (T-188) on the wizard framework (T-179): a
// starter is copied as a draft, the choices the person turned off are taken
// out, and the copy is saved as a draft for approval; nothing is approved.
// Every name here is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { DeedTemplate } from "../deeds/model";
import {
  copyBody,
  copyrightRoute,
  decodeDeedForm,
  deedFormSteps,
  shapeDeedTemplate,
} from "./AddDeedForm";
import { donorSections, previewText } from "./DeedPreview";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TEMPLATE_ID = "d1111111-1111-4111-8111-111111111111";

function template(): DeedTemplate {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title: "Deed of gift",
    language: "en",
    sections: [
      { id: "about", title: "About you", blocks: [{ id: "donor-name", type: "name" }] },
      {
        id: "terms",
        title: "Terms",
        blocks: [
          {
            id: "restriction",
            type: "singleChoice",
            label: "Restrictions",
            options: [{ id: "none", label: "None" }],
          },
          { id: "closed-until-date", type: "date", label: "Until" },
          { id: "disposal-lead", type: "text", text: "Items we don't keep" },
          { id: "disposal", type: "singleChoice", label: "Then", options: [] },
        ],
      },
      {
        id: "extra",
        title: "Restrictions only",
        blocks: [{ id: "restriction-other", type: "longAnswer" }],
      },
    ],
  };
}

describe("Make a deed of gift form (T-188)", () => {
  it("copies a starter, leaves out what was turned off, and saves a draft", async () => {
    const user = userEvent.setup();
    const view = (version: number, title: string) => ({
      template: {
        id: TEMPLATE_ID,
        title,
        language: "en",
        status: "draft",
        version,
        approvedVersion: null,
        copiedFrom: null,
        changedAt: "2026-12-15T00:00:00Z",
        shownVersion: version,
        template: template(),
        problems: [],
      },
    });
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/deed-templates/starters": () => [
        200,
        {
          starters: [
            { key: "standard-deed", title: "Standard deed", purpose: "Family papers." },
            { key: "donor-keeps-copyright", title: "Donor keeps copyright", purpose: "Writers." },
          ],
        },
      ],
      "GET /api/deed-templates/starters/donor-keeps-copyright": () => [
        200,
        {
          starter: { key: "donor-keeps-copyright", title: "T", purpose: "P", template: template() },
        },
      ],
      "GET /api/deed-templates": () => [200, { templates: [] }],
      "POST /api/deed-templates": () => [201, view(1, "Standard deed")],
      [`PUT /api/deed-templates/${TEMPLATE_ID}`]: () => [200, view(2, "Our deed")],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-deed-form`);
    await screen.findByRole("heading", {
      name: "Which form do you want to start from? (required)",
    });
    await user.click(await screen.findByRole("button", { name: /Start from/ }));
    await user.click(await screen.findByRole("option", { name: "Standard deed" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    // S-475: the copyright route as a question, choosing between the two starters.
    await screen.findByRole("heading", { name: "Who keeps the copyright? (required)" });
    await user.click(screen.getByRole("button", { name: /Who keeps the copyright\?/ }));
    await user.click(
      await screen.findByRole("option", { name: "The donor keeps it and gives us a license" }),
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What should the form be called? (required)" });
    const name = screen.getByRole("textbox", { name: /Name of the form/ });
    expect((name as HTMLInputElement).value).toBe("Donor keeps copyright");
    await user.clear(name);
    await user.type(name, "Our deed");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Whose name goes on it?" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Can the donor ask for restrictions?" });
    await user.click(screen.getByRole("button", { name: /Include the restrictions question/ }));
    await user.click(await screen.findByRole("option", { name: "No, leave it out" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", {
      name: "Does the donor say what happens to items you don't keep?",
    });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Does it look right?" });
    // The preview is the form as it will be saved: the restrictions question is gone.
    const phone = await screen.findByRole("region", { name: "The form on a donor's phone" });
    expect(phone.textContent).toContain("Our deed");
    expect(phone.textContent).not.toContain("Restrictions only");
    await user.click(screen.getByRole("button", { name: "Printed" }));
    expect(screen.getByRole("region", { name: "The form as the printed page" })).toBeTruthy();
    expect(screen.getByText(/made from approved wording only/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the form for approval" }));
    expect(await screen.findByText(/Saved Our deed as a draft deed of gift form/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/deed-templates");
    expect(post?.body).toEqual({ copyOf: { starter: "donor-keeps-copyright" } });
    const put = sent.find(
      (s) => s.method === "PUT" && s.path === `/api/deed-templates/${TEMPLATE_ID}`,
    );
    const saved = (put?.body as { template: DeedTemplate }).template;
    expect(saved.title).toBe("Our deed");
    const ids = saved.sections.flatMap((s) => s.blocks.map((b) => b.id));
    expect(ids).toEqual(["donor-name", "disposal-lead", "disposal"]);
    // Nothing is approved by the wizard.
    expect(sent.some((s) => s.path.endsWith("/approve"))).toBe(false);
  });

  it("takes out only what was turned off, and a section left empty goes with it", () => {
    const base = { title: " T ", source: "starter:x" };
    const kept = shapeDeedTemplate(template(), { ...base, restrictions: "keep", disposal: "keep" });
    expect(kept.title).toBe("T");
    expect(kept.sections).toHaveLength(3);
    const noRestrictions = shapeDeedTemplate(template(), {
      ...base,
      restrictions: "leave out",
      disposal: "keep",
    });
    expect(noRestrictions.sections.map((s) => s.id)).toEqual(["about", "terms"]);
    // "Not sure" keeps the question in.
    const unsure = shapeDeedTemplate(
      template(),
      { ...base, restrictions: "leave out", disposal: "leave out" },
      ["restrictions", "disposal"],
    );
    expect(unsure.sections).toHaveLength(3);
    expect(unsure.sections[1]?.blocks).toHaveLength(4);
  });

  it("reads a source choice and only its own saved shape", () => {
    expect(copyBody("starter:standard-deed")).toEqual({ copyOf: { starter: "standard-deed" } });
    expect(copyBody(`template:${TEMPLATE_ID}`)).toEqual({ copyOf: { templateId: TEMPLATE_ID } });
    expect(copyBody("")).toBeUndefined();
    expect(copyBody("starter:")).toBeUndefined();
    expect(decodeDeedForm({ title: 3 })).toBeUndefined();
    expect(decodeDeedForm({ title: "A" })?.restrictions).toBe("keep");
  });
});

describe("what S-475 added to Make a deed of gift form", () => {
  it("asks about copyright only when starting from one of its two starters", () => {
    expect(copyrightRoute("starter:standard-deed")).toBe("transfer");
    expect(copyrightRoute("starter:donor-keeps-copyright")).toBe("keep");
    expect(copyrightRoute("starter:oral-history-narrator")).toBeUndefined();
    const keys = (source: string) => deedFormSteps({ source }).map((s) => s.key);
    expect(keys("starter:standard-deed")).toContain("copyright");
    expect(keys(`template:${TEMPLATE_ID}`)).not.toContain("copyright");
  });

  it("previews the donor's words: the organization filled in, staff-only sections left out", () => {
    expect(previewText("Given to {{organization.name}} on {{ today }}", "Invented Society")).toBe(
      "Given to Invented Society on ________",
    );
    expect(previewText("{{organization.name}}", "")).toBe("________");
    const sections = donorSections({
      ...template(),
      sections: [
        { id: "a", title: "A", blocks: [] },
        { id: "s", title: "Staff", staffOnly: true, blocks: [] },
      ],
    });
    expect(sections.map((s) => s.id)).toEqual(["a"]);
  });
});

describe("a deed form that says and saves the same thing (S-1809)", () => {
  it("leaves out the questions that depended on one left out", () => {
    const own = template();
    const [about, terms] = own.sections;
    if (about === undefined || terms === undefined) throw new Error("no sections");
    const asked = {
      id: "why-closed",
      type: "longAnswer" as const,
      label: "Why?",
      showIf: { block: "restriction", isNot: ["none"] },
    };
    const shaped = shapeDeedTemplate(
      { ...own, sections: [about, { ...terms, blocks: [...terms.blocks, asked] }] },
      { title: "T", source: "template:x", restrictions: "leave out", disposal: "keep" },
    );
    expect(shaped.sections[1]?.blocks.map((b) => b.id)).toEqual(["disposal-lead", "disposal"]);
  });

  it("follows the form chosen with its name, and previews what 'not sure' keeps", async () => {
    const user = userEvent.setup();
    fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/deed-templates/starters": () => [
        200,
        {
          starters: [
            { key: "one", title: "First form", purpose: "P" },
            { key: "two", title: "Second form", purpose: "P" },
          ],
        },
      ],
      "GET /api/deed-templates/starters/two": () => [
        200,
        { starter: { key: "two", title: "T", purpose: "P", template: template() } },
      ],
      "GET /api/deed-templates": () => [200, { templates: [] }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-deed-form`);
    const next = () => user.click(screen.getByRole("button", { name: "Next" }));
    for (const form of ["First form", "Second form"]) {
      await user.click(await screen.findByRole("button", { name: /Start from/ }));
      await user.click(await screen.findByRole("option", { name: form }));
    }
    await next();
    const name = await screen.findByRole("textbox", { name: /Name of the form/ });
    expect((name as HTMLInputElement).value).toBe("Second form");
    await next();
    await next();
    await user.click(await screen.findByRole("button", { name: /Include the restrictions/ }));
    await user.click(await screen.findByRole("option", { name: "No, leave it out" }));
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await next();
    const phone = await screen.findByRole("region", { name: "The form on a donor's phone" });
    expect(phone.textContent).toContain("Restrictions only");
  });
});
