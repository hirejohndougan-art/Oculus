// @vitest-environment jsdom
// "Add a person" (T-138g, D-386) on the wizard framework (T-179): who, the
// name in its parts, the template's dates and history, the duplicate check
// against the site's authorities, and a draft agent saved through the
// ordinary record route; "not sure" answers are left empty, never guessed.
// Every name is invented.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt, type Sent } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import type { FieldDefinition, FieldTemplate } from "../records/model";
import { askedAtStart, decodePerson, personSteps } from "./AddPerson";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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

const AGENT: FieldTemplate = {
  key: "isaar-cpf-agent",
  label: "Person, family or organization",
  appliesTo: ["agent"],
  fields: [
    f("dates_of_existence", "Dates of existence", {
      kind: "text",
      required: true,
      visibility: "staff",
    }),
    f("history", "History or biography", { kind: "long_text" }),
    f("address", "Address", { visibility: "staff" }),
  ],
};

const NEW_ID = "55555555-5555-4555-8555-555555555555";

function server(extra: Record<string, (s: Sent) => readonly [number, unknown]> = {}) {
  return fakeServer({
    "GET /api/me": () => [200, me([A1])],
    "GET /api/working-site": () => [200, { createKinds: ["object", "agent"], review: false }],
    "GET /api/templates": () => [
      200,
      { templates: [{ key: AGENT.key, version: 1, template: AGENT }] },
    ],
    "GET /api/record-types": () => [200, { recordTypes: [] }],
    "GET /api/authorities?kind=agent&q=Invented-Teller&limit=10": () => [
      200,
      {
        authorities: [
          { recordId: "66666666-6666-4666-8666-666666666666", title: "Invented-Teller, A." },
        ],
      },
    ],
    "POST /api/records": () => [201, { record: { id: NEW_ID }, version: 1 }],
    ...extra,
  });
}

describe("Add a person (T-138g)", () => {
  it("asks who, the name, the dates and the history, checks duplicates, and saves a draft agent", async () => {
    const user = userEvent.setup();
    const sent = server();
    renderAt(`/sites/${SITE_1}/wizards/add-person`);
    expect(
      await screen.findByRole("heading", {
        name: "Is this a person, a family or an organization? (required)",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is the name? (required)" });
    await user.type(screen.getByLabelText(/^Surname/), "Invented-Teller");
    await user.type(screen.getByLabelText(/^Forenames/), "Ada");
    expect(screen.getByText("Invented-Teller, Ada")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Dates of existence (required)" });
    // A required question offers no "not sure".
    expect(screen.queryByRole("button", { name: "Not sure" })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: /^Dates of existence/ }), "1880/1950");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "History or biography" });
    await user.type(screen.getByRole("textbox", { name: /^History/ }), "A guess");
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    expect(await screen.findByRole("link", { name: "Invented-Teller, A." })).toBeTruthy();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(await screen.findByText(/Saved Invented-Teller, Ada as a draft record/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/records");
    expect(post?.headers["x-oculus-site"]).toBe(SITE_1);
    const record = (post?.body as { record: Record<string, unknown> }).record;
    expect(record).toMatchObject({
      kind: "agent",
      agentType: "person",
      title: "Invented-Teller, Ada",
      templateKey: "isaar-cpf-agent",
      fields: { dates_of_existence: "1880/1950" },
    });
    // "Not sure": the guess typed first isn't saved.
    expect(JSON.stringify(record)).not.toContain("A guess");
    // The address isn't asked here (the full form has it).
    expect(screen.queryByRole("textbox", { name: /^Address/ })).toBeNull();
  });

  it("is only for people who may make records", async () => {
    server({ "GET /api/working-site": () => [200, { createKinds: [], review: false }] });
    renderAt(`/sites/${SITE_1}/wizards/add-person`);
    expect(await screen.findByText(/doesn.t include making records/)).toBeTruthy();
  });

  it("asks the template's required fields, dates, history and occupations at the start", () => {
    expect(personSteps(AGENT).map((s) => s.key)).toEqual([
      "kind",
      "name",
      "field-dates_of_existence",
      "field-history",
    ]);
    expect(askedAtStart(f("occupations", "Occupations"))).toBe(true);
    expect(askedAtStart(f("legal_status", "Legal status"))).toBe(false);
  });

  it("reads back only answers of its own shape", () => {
    expect(decodePerson({ agentType: "robot", parts: {} }, AGENT)).toBeUndefined();
    expect(decodePerson({ agentType: "person", parts: { name: 3 } }, AGENT)).toBeUndefined();
    const back = decodePerson(
      { agentType: "family", parts: { name: "Invented" }, fields: { history: "Kept", nope: "x" } },
      AGENT,
    );
    expect(back?.agentType).toBe("family");
    expect(back?.fields.history).toBe("Kept");
    expect(back?.fields).not.toHaveProperty("nope");
  });
});
