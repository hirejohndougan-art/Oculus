// @vitest-environment jsdom
// The first-time path (S-543, D-579): a beginner's walk through "Catalog an
// item" and "Add a person": plain questions with the archival name second,
// "What's this?", optional steps that say a staff member can add them,
// topics chosen from ordinary words (never an address), the details for
// experienced archivists behind one step, the steps named in the progress,
// and "Here is what you told us" at the end. Every name is invented.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, screen, within } from "@testing-library/react";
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

const TEMPLATE_HELP = "The template's own words about the description.";
const ITEM: FieldTemplate = {
  key: "dc-item",
  label: "Item",
  appliesTo: ["object"],
  fields: [
    f("description", "Description", { kind: "long_text", help: TEMPLATE_HELP }),
    f("subject", "Subject heading (LCSH)", {
      kind: "controlled_term",
      repeatable: true,
      vocabularies: ["lcsh"],
    }),
    f("date", "Date", { kind: "date" }),
    f("level_of_description", "Level of description"),
  ],
};

const NEW_ID = "55555555-5555-4555-8555-555555555555";
const INVENTED_URI = "http://id.loc.gov/authorities/subjects/sh00000001";

function server(
  roles: readonly string[],
  extra: Record<string, (s: Sent) => readonly [number, unknown]> = {},
) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/working-site": () => [
      200,
      { createKinds: ["object", "agent"], review: false, roles },
    ],
    "GET /api/templates": () => [
      200,
      {
        templates: [
          { key: ITEM.key, version: 1, template: ITEM },
          { key: AGENT.key, version: 1, template: AGENT },
        ],
      },
    ],
    "GET /api/record-types": () => [200, { recordTypes: [] }],
    "GET /api/authority-lookup/sources": () => [
      200,
      { enabled: true, sources: [{ key: "lcsh", label: "Library of Congress Subject Headings" }] },
    ],
    "GET /api/authority-lookup?source=lcsh&q=fishing+boats": () => [
      200,
      { results: [{ label: "Invented fishing boats", uri: INVENTED_URI }] },
    ],
    "GET /api/records?q=Shrimp+boats&*": () => [200, { records: [], next: null }],
    "POST /api/records": () => [201, { record: { id: NEW_ID }, version: 1 }],
    ...extra,
  });
}

const AGENT: FieldTemplate = {
  key: "isaar-cpf-agent",
  label: "Person, family or organization",
  appliesTo: ["agent"],
  fields: [
    f("dates_of_existence", "Dates of existence", { required: true }),
    f("history", "History or biography", { kind: "long_text" }),
  ],
};

describe("the first-time path (S-543)", () => {
  it("walks a beginner through cataloguing an item in plain words", async () => {
    const user = userEvent.setup();
    const sent = server(["cataloger"]);
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    // On by default for someone without an experienced role.
    await screen.findByRole("heading", { name: "Give it a short name (required)" });
    expect(
      screen.getByRole<HTMLInputElement>("switch", { name: /First time cataloging/ }).checked,
    ).toBe(true);
    // (6) The steps are named in plain words, the current one marked.
    const list = screen.getByRole("list", { name: "The steps" });
    expect(within(list).getByText("Give it a short name (this step)")).toBeTruthy();
    expect(within(list).getByText("Topics: what is this item about?")).toBeTruthy();
    expect(within(list).getByText("Here is what you told us")).toBeTruthy();
    // (4) Long words wrap: nothing wider than a phone.
    // break-word, not anywhere: S-544 (D-570) breaks only a word too long for the line.
    const look = readFileSync(join(import.meta.dirname, "Wizard.module.css"), "utf8");
    expect(/^\.wizard \{[^}]*\}/m.exec(look)?.[0]).toMatch(/overflow-wrap: break-word/);
    expect(list.closest("section")?.parentElement?.className).toContain("wizard");
    await user.type(screen.getByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    await user.click(screen.getByRole("button", { name: "Next" }));

    // (1, 2) One title and one explanation; the archival name second and small.
    await screen.findByRole("heading", { name: "Describe it in a few sentences" });
    expect(screen.getByText("Archivists call this: Description")).toBeTruthy();
    expect(screen.queryByText(TEMPLATE_HELP)).toBeNull();
    expect(screen.getByText("What's this?")).toBeTruthy();
    // (5) An optional step says a staff member can add it later.
    expect(screen.getByText(/a staff member can add this later/)).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Description" }), "Three boats at a dock.");
    await user.click(screen.getByRole("button", { name: "Next" }));

    // (3) Topics from ordinary words: no address or code to type.
    await screen.findByRole("heading", { name: "Topics: what is this item about?" });
    expect(screen.queryByRole("textbox", { name: /uri/i })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: /ordinary words/ }), "fishing boats");
    await user.click(screen.getByRole("button", { name: "Find matching words" }));
    await user.click(await screen.findByRole("button", { name: "Invented fishing boats" }));
    await user.type(screen.getByRole("textbox", { name: /ordinary words/ }), "church picnic");
    await user.click(screen.getByRole("button", { name: "Use my own words" }));
    expect(screen.getByText("church picnic")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));

    await screen.findByRole("heading", { name: "When was it made?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    // (5) The level of description waits behind one step for experienced archivists, off.
    await screen.findByRole("heading", { name: "More details for experienced archivists" });
    expect(screen.getByRole<HTMLInputElement>("switch", { name: /Show the details/ }).checked).toBe(
      false,
    );
    await user.click(screen.getByRole("button", { name: "Next" }));

    // (6) The plain-language summary, each line with Edit.
    await screen.findByRole("heading", { name: "Here is what you told us" });
    expect(
      screen.getByRole("button", { name: "Edit: Topics: what is this item about?" }),
    ).toBeTruthy();
    expect(screen.getByText("Left for a staff member")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved Shrimp boats as a draft record/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    const record = (post?.body as { record: { fields: Record<string, unknown> } }).record;
    expect(record.fields.description).toBe("Three boats at a dock.");
    expect(record.fields.subject).toEqual([
      { label: "Invented fishing boats", uri: INVENTED_URI, vocabulary: "lcsh" },
      // Own words: no address, in the field's vocabulary, for a staff member to match.
      { label: "church picnic", vocabulary: "lcsh" },
    ]);
    expect(record.fields).not.toHaveProperty("level_of_description");
  });

  it("tells two fields asked in the same words apart (S-3710)", async () => {
    const two: FieldTemplate = {
      ...ITEM,
      fields: [
        f("creator", "Creator"),
        f("photographer", "Photographer"),
        f("date", "Date", { kind: "date" }),
      ],
    };
    server(["cataloger"], {
      "GET /api/templates": () => [
        200,
        { templates: [{ key: ITEM.key, version: 1, template: two }] },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    const list = await screen.findByRole("list", { name: "The steps" });
    expect(within(list).getByText("Who made it? (Creator)")).toBeTruthy();
    expect(within(list).getByText("Who made it? (Photographer)")).toBeTruthy();
    expect(within(list).queryByText("Who made it?")).toBeNull();
  });

  it("offers the site's own terms and the starter list first, before any look-up (S-576)", async () => {
    const user = userEvent.setup();
    const sent = server(["cataloger"], {
      "GET /api/term-suggestions?field=subject&vocabulary=lcsh": () => [
        200,
        {
          used: [
            { label: "Invented shrimping", uri: INVENTED_URI, vocabulary: "lcsh", uses: 4 },
            { label: "Invented docks", uri: "", vocabulary: "lcsh", uses: 1 },
          ],
          starters: ["Churches", "Ships"],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Describe it in a few sentences" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Topics: what is this item about?" });
    await screen.findByRole("group", { name: "Already used on this site" });
    const asked = sent.find((s) => s.path.startsWith("/api/term-suggestions"));
    expect(asked?.headers["x-oculus-site"]).toBe(SITE_1);
    // Typing narrows both lists.
    await user.type(screen.getByRole("textbox", { name: /ordinary words/ }), "sh");
    const used = screen.getByRole("group", { name: "Already used on this site" });
    expect(within(used).getByRole("button", { name: "Invented shrimping" })).toBeTruthy();
    expect(within(used).queryByRole("button", { name: "Invented docks" })).toBeNull();
    expect(
      within(screen.getByRole("group", { name: "Common choices" })).queryByRole("button", {
        name: "Churches",
      }),
    ).toBeNull();
    await user.click(within(used).getByRole("button", { name: "Invented shrimping" }));
    expect(screen.getByRole("button", { name: "Remove Invented shrimping" })).toBeTruthy();
    // A chosen term isn't offered again; the starters are all back once the words are cleared.
    expect(screen.queryByRole("group", { name: "Already used on this site" })).not.toBeNull();
    await user.click(
      within(screen.getByRole("group", { name: "Common choices" })).getByRole("button", {
        name: "Ships",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "When was it made?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "More details for experienced archivists" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: "Save as a draft record" }));
    await screen.findByText(/Saved Shrimp boats as a draft record/);
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    const record = (post?.body as { record: { fields: Record<string, unknown> } }).record;
    expect(record.fields.subject).toEqual([
      { label: "Invented shrimping", uri: INVENTED_URI, vocabulary: "lcsh" },
      // A starter term is kept as own words are.
      { label: "Ships", vocabulary: "lcsh" },
    ]);
  });

  it("looks the words up when Enter is pressed, never going on without them (S-2026)", async () => {
    const user = userEvent.setup();
    server(["cataloger"]);
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Describe it in a few sentences" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.type(
      await screen.findByRole("textbox", { name: /ordinary words/ }),
      "fishing boats{Enter}",
    );
    expect(await screen.findByRole("button", { name: "Invented fishing boats" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Topics: what is this item about?" })).toBeTruthy();
  });

  it("goes on to the expert details when the path is turned off at the step that offers them", async () => {
    const user = userEvent.setup();
    server(["cataloger"]);
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await user.type(await screen.findByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    for (const name of [
      "Describe it in a few sentences",
      "Topics: what is this item about?",
      "When was it made?",
      "More details for experienced archivists",
    ]) {
      await user.click(screen.getByRole("button", { name: "Next" }));
      await screen.findByRole("heading", { name });
    }
    await user.click(screen.getByRole("switch", { name: /First time cataloging/ }));
    expect(await screen.findByRole("heading", { name: "Level of description" })).toBeTruthy();
  });

  it("asks the expert details only when they are turned on, and can be turned off", async () => {
    const user = userEvent.setup();
    server(["cataloger"]);
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "Give it a short name (required)" });
    await user.type(screen.getByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    await user.click(screen.getByRole("button", { name: "Next" }));
    for (const name of [
      "Describe it in a few sentences",
      "Topics: what is this item about?",
      "When was it made?",
    ]) {
      await screen.findByRole("heading", { name });
      await user.click(screen.getByRole("button", { name: "Not sure" }));
    }
    await screen.findByRole("heading", { name: "More details for experienced archivists" });
    await user.click(screen.getByRole("switch", { name: /Show the details/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "A detail for experienced archivists" });
    expect(screen.getByText("Archivists call this: Level of description")).toBeTruthy();
    // Turned off, the usual wording comes back and the choice is kept in this browser.
    await user.click(screen.getByRole("switch", { name: /First time cataloging/ }));
    await screen.findByRole("heading", { name: "Level of description" });
    expect(globalThis.localStorage.getItem("oculus.wizard.first-time")).toBe("off");
  });

  it("is off by default for experienced roles, and the template's help is said once", async () => {
    const user = userEvent.setup();
    server(["site_manager"]);
    renderAt(`/sites/${SITE_1}/wizards/add-item`);
    await answerWhatYouHave();
    await screen.findByRole("heading", { name: "What is it called? (required)" });
    expect(screen.queryByRole("list", { name: "The steps" })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: /^Title/ }), "Shrimp boats");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Description" });
    // (1) The step's help replaces the field's own: one heading, one help.
    expect(screen.getAllByText(TEMPLATE_HELP)).toHaveLength(1);
    expect(screen.getAllByText("Description")).toHaveLength(2); // the heading, and the box's label for screen readers
    expect(screen.getByText("Description", { selector: ".visually-hidden" })).toBeTruthy();
  });

  it("walks a beginner through adding a person", async () => {
    const user = userEvent.setup();
    const sent = server(["cataloger"], {
      "GET /api/authorities?kind=agent&q=Invented-Teller&limit=10": () => [
        200,
        { authorities: [] },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-person`);
    await screen.findByRole("heading", {
      name: "Is it one person, a family or a group? (required)",
    });
    expect(screen.getByText("What's this?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is their name? (required)" });
    await user.type(screen.getByLabelText(/^Surname/), "Invented-Teller");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", {
      name: "When did they live, or when did it exist? (required)",
    });
    expect(screen.getByText("Archivists call this: Dates of existence")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Dates of existence" }), "1880/1950");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What do you know about their life or history?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Here is what you told us" });
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved Invented-Teller/)).toBeTruthy();
    expect(sent.some((s) => s.method === "POST" && s.path === "/api/records")).toBe(true);
  });
});
