// @vitest-environment jsdom
// "What do you have?" (S-931d): the first question of "Catalog an item".
// Each answer makes the right kind of record and goes to the right place;
// "I'm not sure" always ends in one; only what the person may make, and the
// site has a template for, is offered; Type and Format are filled in and can
// be changed. Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COLLECTION_PROFILES } from "@oculus/core/profiles";
import { applyAdminLanguage, loadAdminCatalog } from "../i18n";
import type { FieldDefinition, FieldTemplate } from "../records/model";
import { A1 } from "../records/records.fixtures";
import {
  SITE_1,
  answerWhatYouHave,
  fakeServer,
  me,
  renderAt,
  type Handler,
} from "../testing.fixtures";
import {
  HAVES,
  NOT_SURE,
  asksOf,
  fillsOf,
  formFor,
  haveOf,
  havesFor,
  kindOf,
  typeFor,
  type HaveAnswer,
} from "./have";
import { EMPTY_ITEM, answerHave, type Form } from "./AddItem";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  globalThis.localStorage.clear();
  applyAdminLanguage("en");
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
const template = (key: string, kind: string, fields: FieldDefinition[] = []): FieldTemplate => ({
  key,
  label: key,
  appliesTo: [kind],
  fields,
});

const DESCRIPTION = f("description", "Description", { kind: "long_text" });
const ITEM = template("t-item", "object", [
  f("resource_type", "Type"),
  f("format", "Format"),
  DESCRIPTION,
]);
const PLAIN_ITEM = template("t-item", "object");
const SCAN = template("t-scan", "digital_asset");
const UNIT = template("t-unit", "archival_unit");
const AGENT = template("t-agent", "agent");
const PLACE = template("t-place", "place", [DESCRIPTION]);
const EVENT = template("t-event", "event");
const EVERY = [PLAIN_ITEM, SCAN, UNIT, AGENT, PLACE, EVENT];
const ALL_KINDS = ["object", "archival_unit", "digital_asset", "agent", "place", "event"];
const NEW_ID = "55555555-5555-4555-8555-555555555555";
const FONDS = "66666666-6666-4666-8666-666666666666";
const WIZARD = `/sites/${SITE_1}/wizards/add-item`;

function server(
  templates: readonly FieldTemplate[] = EVERY,
  createKinds: readonly string[] = ALL_KINDS,
  extra: Record<string, Handler> = {},
) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/working-site": () => [200, { createKinds, review: false }],
    "GET /api/templates": () => [
      200,
      { templates: templates.map((x) => ({ key: x.key, version: 1, template: x })) },
    ],
    "GET /api/record-types": () => [200, { recordTypes: [] }],
    "GET /api/records?q=Invented+thing&*": () => [200, { records: [], next: null }],
    "POST /api/records": () => [201, { record: { id: NEW_ID }, version: 1 }],
    ...extra,
  });
}

const next = () => screen.getByRole("button", { name: "Next" });

/** Names it, passes over everything optional, and saves; what was sent. */
async function nameAndSave(sent: ReturnType<typeof server>) {
  const user = userEvent.setup();
  for (let i = 0; i < 10 && screen.queryByRole("button", { name: /^Save as/ }) === null; i += 1) {
    const title = screen.queryByRole("textbox", { name: /^Title/ });
    if (title !== null) await user.type(title, "Invented thing");
    await user.click(next());
  }
  await user.click(await screen.findByRole("button", { name: "Save as a draft record" }));
  const saved = await screen.findByRole("link", { name: "Open it" });
  const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
  return {
    href: saved.getAttribute("href"),
    record: (post?.body as { record: Record<string, unknown> }).record,
  };
}

const none: HaveAnswer = { have: "", like: "", which: "" };

describe("what each answer means (S-931d)", () => {
  it("ends in an answer the person may give, whichever way “I'm not sure” is answered", () => {
    const kinds = ["object", "archival_unit", "agent", "place", "event"];
    let walked = 0;
    for (let mask = 1; mask < 2 ** kinds.length; mask += 1) {
      const may = kinds.filter((_, i) => (mask & (1 << i)) !== 0);
      const haves = havesFor((k) => may.includes(k));
      const walk = (a: HaveAnswer) => {
        const asks = asksOf(a, haves);
        const open = asks.find((ask) =>
          "like" in ask ? a.like === "" : !ask.which.some((h) => h === a.which),
        );
        if (open === undefined) {
          const have = haveOf(a, haves);
          expect(have, JSON.stringify([may, a])).toBeDefined();
          expect(may).toContain(kindOf(have ?? "object"));
          walked += 1;
          return;
        }
        // Never a question with nothing, or only one thing, to choose.
        if ("like" in open) {
          expect(open.like.length).toBeGreaterThan(1);
          for (const like of open.like) walk({ ...a, like });
        } else {
          expect(open.which.length).toBeGreaterThan(1);
          for (const which of open.which) walk({ ...a, which });
        }
      };
      walk({ ...none, have: NOT_SURE });
    }
    expect(walked).toBeGreaterThan(31);
  });

  it("fills in a pick list from its own choices, and leaves a recording's Type to ask", () => {
    const listed = template("t", "object", [
      f("type_of_resource", "Type of resource", {
        kind: "list",
        options: [
          { value: "Text", label: "Text" },
          { value: "StillImage", label: "Still image" },
          { value: "PhysicalObject", label: "Three-dimensional object" },
        ],
      }),
      f("formats", "Format", { repeatable: true }),
    ]);
    expect(fillsOf(listed, "photo")).toEqual({
      type_of_resource: "StillImage",
      formats: ["Photograph"],
    });
    expect(fillsOf(listed, "object")).toEqual({ type_of_resource: "PhysicalObject" });
    expect(fillsOf(listed, "recording")).toEqual({ formats: ["Recording"] });
  });

  it("picks the site's own type that reads like the answer, else none", () => {
    const type = (key: string, label: string) => ({
      key,
      label,
      kind: "object",
      defaultTemplateKey: "t-item",
    });
    const types = [type("letter", "Letter"), type("photo", "Photograph"), type("tool", "Tool")];
    expect(typeFor(types, "photo")).toBe("photo");
    expect(typeFor(types, "document")).toBe("letter");
    expect(typeFor(types, "recording")).toBe("");
    expect(typeFor([], "photo")).toBe("");
  });

  // S-3160: with the local history profile, every answer once got the first item form there was.
  it("asks each answer with its own form, whatever order the site's types are in", () => {
    const profile = COLLECTION_PROFILES.filter((p) =>
      ["local-history", "historic-house"].includes(p.key),
    );
    const types = [
      ...new Map(
        profile
          .flatMap((p) => p.recordTypes)
          .map((x) => [
            x.key,
            { key: x.key, label: x.label, kind: x.kind, defaultTemplateKey: x.templateKey },
          ]),
      ).values(),
    ];
    const templates = [...new Set(profile.flatMap((p) => p.templates))].map((key) => {
      const kind = types.find((x) => x.defaultTemplateKey === key)?.kind ?? "";
      return { key, version: 1, template: template(key, kind) };
    });
    const forms = (all: typeof types) =>
      Object.fromEntries(HAVES.map((h) => [h, formFor(templates, all, h)?.key]));
    const right = {
      photo: "photograph",
      document: "document",
      object: "spectrum-object",
      recording: "recording",
      container: "dacs-archival-unit",
      person: "isaar-cpf-agent",
      place: "place-authority",
      event: "historic-event",
    };
    const byKey = [...types].sort((a, b) => a.key.localeCompare(b.key));
    expect(forms(byKey)).toEqual(right);
    expect(forms([...byKey].reverse())).toEqual(right);
    // The type offered is that form's own.
    expect(typeFor(byKey, "document")).toBe("document");
    expect(typeFor(byKey, "recording")).toBe("recording");
  });

  it("finds a form by its name on a site with no types, and falls back to the first there is", () => {
    const summary = (x: FieldTemplate) => ({ key: x.key, version: 1, template: x });
    const templates = [ITEM, template("photograph", "object"), PLACE].map(summary);
    expect(formFor(templates, [], "photo")?.key).toBe("photograph");
    expect(formFor(templates, [], "document")?.key).toBe("t-item");
    expect(formFor(templates, [], "place")?.key).toBe("t-place");
    expect(formFor(templates, [], "event")).toBeUndefined();
  });

  it("keeps what was typed when the answer changes, and replaces only what it filled in", () => {
    const form: Form = { kind: "object", template: ITEM, types: [] };
    const formOf = () => form;
    const photo = answerHave(EMPTY_ITEM, { ...none, have: "photo" }, HAVES, formOf);
    expect(photo.fields).toMatchObject({ resource_type: "Still Image", format: "Photograph" });
    const typed = {
      ...photo,
      fields: { ...photo.fields, format: "Tintype", description: "A dock" },
    };
    const letter = answerHave(typed, { ...none, have: "document" }, HAVES, formOf);
    expect(letter.fields).toMatchObject({
      resource_type: "Text",
      format: "Tintype",
      description: "A dock",
    });
  });
});

describe("Catalog an item starts with “What do you have?” (S-931d)", () => {
  it.each([
    ["A photo", "object", {}, `/sites/${SITE_1}/records/${NEW_ID}`],
    ["A document", "object", {}, `/sites/${SITE_1}/records/${NEW_ID}`],
    ["An object you can hold", "object", {}, `/sites/${SITE_1}/records/${NEW_ID}`],
    ["A recording", "object", {}, `/sites/${SITE_1}/records/${NEW_ID}`],
    [
      "A box, folder or album",
      "archival_unit",
      { level: "file" },
      `/sites/${SITE_1}/collections/${NEW_ID}`,
    ],
    ["A place or building", "place", {}, `/sites/${SITE_1}/authorities/${NEW_ID}`],
    ["An event", "event", {}, `/sites/${SITE_1}/authorities/${NEW_ID}`],
  ])("%s makes the right record and opens in the right place", async (answer, kind, more, href) => {
    const sent = server();
    renderAt(WIZARD);
    await answerWhatYouHave(answer);
    const saved = await nameAndSave(sent);
    expect(saved.record).toMatchObject({ kind, title: "Invented thing", ...more });
    expect(saved.href).toBe(href);
  });

  it("sends a person on to the Add a person wizard, leaving nothing unfinished behind", async () => {
    const sent = server();
    const { router } = renderAt(WIZARD);
    await answerWhatYouHave("A person, family or group");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/wizards/add-person`);
    });
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });

  it("asks what it is before going on, and gives each choice a hint", async () => {
    const user = userEvent.setup();
    server();
    renderAt(WIZARD);
    const photo = await screen.findByRole("radio", { name: "A photo" });
    expect(document.getElementById(photo.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "A print, a slide, a negative",
    );
    expect(screen.getAllByRole("radio")).toHaveLength(9);
    await user.click(next());
    expect(await screen.findByText(/^Choose one of these first/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What do you have? (required)" })).toBeTruthy();
  });

  it("works from the keyboard alone", async () => {
    const user = userEvent.setup();
    server();
    renderAt(WIZARD);
    const photo = await screen.findByRole("radio", { name: "A photo" });
    photo.focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "A document" }).checked).toBe(true);
    await user.keyboard("{Enter}");
    const heading = await screen.findByRole("heading", { name: "Add a photo or scan" });
    expect(document.activeElement).toBe(heading);
  });

  it("works out “I'm not sure” with two easy questions", async () => {
    const user = userEvent.setup();
    const sent = server();
    renderAt(WIZARD);
    await answerWhatYouHave("I'm not sure");
    await screen.findByRole("heading", { name: "What is it like? (required)" });
    // Not past it without an answer.
    await user.click(next());
    expect(await screen.findByText(/^Choose one of these first/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /^Not a thing/ }));
    await user.click(next());
    await screen.findByRole("heading", { name: "Which is closest? (required)" });
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    await user.click(next());
    expect(await screen.findByText(/^Choose one of these first/)).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: "Somewhere" }));
    await user.click(next());
    const saved = await nameAndSave(sent);
    expect(saved.record).toMatchObject({ kind: "place" });
  });

  it("goes straight on when “many things” can only be a box, folder or album", async () => {
    const user = userEvent.setup();
    const sent = server();
    renderAt(WIZARD);
    await answerWhatYouHave("I'm not sure");
    await user.click(await screen.findByRole("radio", { name: "Many things kept together" }));
    await user.click(next());
    await screen.findByRole("heading", { name: "What is it called? (required)" });
    expect((await nameAndSave(sent)).record).toMatchObject({ kind: "archival_unit" });
  });

  it("files a folder in the collection it is part of, when one is chosen", async () => {
    const user = userEvent.setup();
    const sent = server(EVERY, ALL_KINDS, {
      "GET /api/records?q=Papers&*": () => [
        200,
        {
          records: [
            { recordId: FONDS, title: "Invented family papers", kind: "archival_unit" },
            { recordId: NEW_ID, title: "Papers in an item", kind: "object" },
          ],
          next: null,
        },
      ],
    });
    renderAt(WIZARD);
    await answerWhatYouHave("A box, folder or album");
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented thing");
    await user.click(next());
    await screen.findByRole("heading", { name: "Is it part of a collection?" });
    await user.type(screen.getByRole("searchbox", { name: "Find the collection" }), "Papers");
    await user.click(screen.getByRole("button", { name: "Search" }));
    // Only what can hold it.
    await user.click(await screen.findByRole("button", { name: /Invented family papers/ }));
    expect(screen.queryByRole("button", { name: /Papers in an item/ })).toBeNull();
    const saved = await nameAndSave(sent);
    expect(saved.record).toMatchObject({ level: "file", parentId: FONDS });
  });

  it("shows only what the person may make", async () => {
    server(EVERY, ["object", "digital_asset"]);
    renderAt(WIZARD);
    await screen.findByRole("radio", { name: "A photo" });
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual([
      "photo",
      "document",
      "object",
      "recording",
      "not_sure",
    ]);
  });

  it("works where the site has no unit template, no scan template and no record types", async () => {
    const sent = server([PLAIN_ITEM]);
    renderAt(WIZARD);
    await screen.findByRole("radio", { name: "A photo" });
    expect(screen.queryByRole("radio", { name: "A box, folder or album" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "A person, family or group" })).toBeNull();
    await answerWhatYouHave("A recording");
    // No files and no type to ask about.
    await screen.findByRole("heading", { name: "What is it called? (required)" });
    expect((await nameAndSave(sent)).record).toMatchObject({ kind: "object" });
  });

  it("says so when the site has no template at all", async () => {
    server([]);
    renderAt(WIZARD);
    expect(await screen.findByRole("link", { name: "Back to Item records" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("fills in Type and Format from the answer, to be changed on the way", async () => {
    const user = userEvent.setup();
    const sent = server([ITEM]);
    renderAt(WIZARD);
    await answerWhatYouHave("A photo");
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented thing");
    await user.click(next());
    const type = await screen.findByRole<HTMLInputElement>("textbox", { name: "Type" });
    expect(type.value).toBe("Still Image");
    await user.click(next());
    const format = await screen.findByRole<HTMLInputElement>("textbox", { name: "Format" });
    expect(format.value).toBe("Photograph");
    await user.clear(format);
    await user.type(format, "Glass negative");
    const saved = await nameAndSave(sent);
    expect(saved.record.fields).toEqual({
      resource_type: "Still Image",
      format: "Glass negative",
    });
  });

  it("gives the full form the kind it worked out, and nothing before the first answer", async () => {
    const user = userEvent.setup();
    server();
    const { router } = renderAt(WIZARD);
    await screen.findByRole("radio", { name: "A photo" });
    await user.click(screen.getByRole("button", { name: "Use the full form" }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/sites/${SITE_1}/records/new`);
    });
    expect(await screen.findByRole("button", { name: "Start cataloging" })).toBeTruthy();
    cleanup();
    renderAt(WIZARD);
    await answerWhatYouHave("A place or building");
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Invented Pier");
    await user.click(screen.getByRole("button", { name: "Use the full form" }));
    expect((await screen.findByRole("textbox", { name: /^Title/ })).getAttribute("value")).toBe(
      "Invented Pier",
    );
    expect(screen.getByText(/^Place · t-place/)).toBeTruthy();
  });

  it("picks up a place where it was left, and one from before the question as an item", async () => {
    const draft = (id: string, contents: unknown) =>
      ({
        [`GET /api/wizard-drafts/${id}`]: () => [
          200,
          {
            draft: {
              id,
              wizard: "add-item",
              label: "x",
              version: 2,
              createdAt: "",
              updatedAt: "",
              contents,
            },
          },
        ],
      }) as Record<string, Handler>;
    server(EVERY, ALL_KINDS, {
      ...draft(NEW_ID, {
        step: "field-description",
        notSure: [],
        answers: { have: "place", like: "", which: "", typeKey: "", title: "Pier", fields: {} },
      }),
      ...draft(FONDS, {
        step: "title",
        notSure: [],
        answers: { typeKey: "", title: "Old lamp", fields: {} },
      }),
    });
    renderAt(`${WIZARD}?draft=${NEW_ID}`);
    expect(await screen.findByRole("heading", { name: "Description" })).toBeTruthy();
    cleanup();
    renderAt(`${WIZARD}?draft=${FONDS}`);
    const title = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Title/ });
    expect(title.value).toBe("Old lamp");
    // An item, so its files are asked.
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
  });

  it("gives the full form's kinds the same plain hints", async () => {
    const user = userEvent.setup();
    server();
    renderAt(`/sites/${SITE_1}/records/new`);
    await user.click(await screen.findByRole("button", { name: /Kind of record/ }));
    const list = await screen.findByRole("listbox");
    const unit = within(list).getByRole("option", { name: /^Archival unit/ });
    expect(unit.textContent).toContain("A box, folder or album holding many things");
    await user.click(unit);
    // Chosen, the button says its name alone.
    const chosen = await screen.findByRole("button", { name: /Kind of record/ });
    expect(chosen.textContent).not.toContain("holding many things");
  });

  it("is in Spanish too", async () => {
    await loadAdminCatalog("es");
    server(EVERY, ALL_KINDS, {
      "GET /api/me": () => [200, { ...me([A1]), language: "es", draftLanguages: true }],
    });
    renderAt(WIZARD);
    expect(await screen.findByRole("radio", { name: "Una foto" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "No estoy seguro" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^¿Qué tiene\?/ })).toBeTruthy();
  });
});
