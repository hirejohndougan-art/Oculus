// @vitest-environment jsdom
// "Object entry" and "Object exit" (T-191) on the wizard framework (T-179):
// an open intake and a planned exit saved through the ordinary routes;
// "not sure" answers are never sent. Every name here is invented.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import {
  checkAnswerText,
  comesBack,
  movementChecks,
  decodeEntry,
  decodeExit,
  ENTRY_STEPS,
  entryAnswerText,
  entryBody,
  exitBody,
  thingsBody,
} from "./ObjectMovement";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OWNER = "e3333333-3333-4333-8333-333333333333";
const INTAKE = "a1111111-1111-4111-8111-111111111111";

describe("Object entry (T-191)", () => {
  it("asks whose, why, when and what, then saves an open intake", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        { records: [{ recordId: OWNER, title: "Invented Owner", kind: "agent" }], next: null },
      ],
      "GET /api/intakes": () => [200, { intakes: [] }],
      "POST /api/intakes": () => [201, { intake: { id: INTAKE, number: "2026-E-1" }, version: 1 }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-object-entry`);
    await screen.findByRole("heading", { name: "Whose is it? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find the owner/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: /Choose/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Why has it come in? (required)" });
    await user.click(screen.getByRole("button", { name: /Why has it come in\?/ }));
    await user.click(await screen.findByRole("option", { name: "A deposit for a while" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "When and how did it arrive? (required)" });
    fireEvent.change(screen.getByLabelText("Arrived on"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(/Due back on/), { target: { value: "2027-03-01" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What came in? (required)" });
    await user.type(screen.getByRole("textbox", { name: /What it is \(line 1\)/ }), "Tin lantern");
    await user.type(screen.getByRole("textbox", { name: /Its condition \(line 1\)/ }), "Dented");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Was its condition checked as it came in?" });
    expect(screen.getByText(/Nothing on the list is catalogued yet/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Has the owner accepted the receipt?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "Anything the owner said about it?" });
    await user.type(screen.getByRole("textbox", { name: /What the owner said/ }), "From the farm");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is the entry number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Entry number/ }), "2026-E-1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the entry" }));
    expect(await screen.findByText(/Saved entry 2026-E-1 as an intake/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Print the receipt" }).getAttribute("href")).toBe(
      `/intakes/${INTAKE}/receipt`,
    );
    // Nothing catalogued and the check "not sure": no condition check is sent.
    expect(sent.some((s) => s.path.endsWith("/condition-checks"))).toBe(false);
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/intakes");
    const intake = (post?.body as { intake: Record<string, unknown> }).intake;
    expect(intake).toMatchObject({
      siteId: SITE_1,
      number: "2026-E-1",
      status: "open",
      enteredOn: "2026-12-01",
      reason: "deposit",
      returnBy: "2027-03-01",
      owner: { recordId: OWNER, name: "Invented Owner" },
      objects: [{ description: "Tin lantern", condition: "Dented" }],
      notes: "From the farm",
    });
  });

  it("leaves out what was answered not sure, and reads back only its own shape", () => {
    const a = decodeEntry({
      ownerId: OWNER,
      reason: "loan_in",
      enteredOn: "2026-12-01",
      receiptOn: "2026-12-02",
      notes: "Said so",
      number: " N ",
      things: [{ description: "Box", count: "3", condition: "" }],
    });
    if (a === undefined) throw new Error("expected answers");
    expect(entryBody(a, [], SITE_1)).toMatchObject({
      number: "N",
      receiptAcceptedOn: "2026-12-02",
      notes: "Said so",
      objects: [{ description: "Box", count: 3 }],
    });
    const unsure = entryBody(a, ["receipt", "notes"], SITE_1);
    expect(unsure).not.toHaveProperty("receiptAcceptedOn");
    expect(unsure).not.toHaveProperty("notes");
    expect(decodeEntry({ things: "x" })).toBeUndefined();
    expect(decodeEntry({ things: [{ description: 3 }] })).toBeUndefined();
    const step = ENTRY_STEPS.find((s) => s.key === "things");
    if (step === undefined) throw new Error("no step");
    expect(entryAnswerText(step, a)).toBe("3 × Box");
  });
});

describe("Object exit (T-191)", () => {
  it("makes a planned exit with the recipient, items and authority as answered", () => {
    const a = decodeExit({
      reason: "conservation",
      recipientId: OWNER,
      recipientName: "Invented Lab",
      plannedOn: "2026-12-10",
      returnBy: "2027-01-10",
      authorisedName: " Invented Director ",
      authorisedOn: "2026-12-09",
      number: "2026-X-1",
      things: [{ description: "Print", count: "1", condition: "Fine", recordId: INTAKE }],
    });
    if (a === undefined) throw new Error("expected answers");
    expect(exitBody(a, [], SITE_1)).toMatchObject({
      siteId: SITE_1,
      status: "planned",
      reason: "conservation",
      plannedOn: "2026-12-10",
      returnBy: "2027-01-10",
      recipient: { recordId: OWNER, name: "Invented Lab" },
      authorisedBy: { name: "Invented Director" },
      authorisedOn: "2026-12-09",
      objects: [{ description: "Print", recordId: INTAKE, condition: "Fine" }],
    });
    const unsure = exitBody(a, ["recipient", "authority"], SITE_1);
    expect(unsure).not.toHaveProperty("recipient");
    expect(unsure).not.toHaveProperty("authorisedBy");
    // A return day only goes with an exit that comes back.
    expect(exitBody({ ...a, reason: "sale" }, [], SITE_1)).not.toHaveProperty("returnBy");
    expect(comesBack("research")).toBe(true);
    expect(comesBack("disposal")).toBe(false);
  });

  it("sends only the lines that say something", () => {
    expect(
      thingsBody([
        { description: "", count: "1", condition: "", recordId: "" },
        { description: " Lamp ", count: "2", condition: " ", recordId: "" },
      ]),
    ).toEqual([{ description: "Lamp", count: 2 }]);
  });
});

describe("the condition check on entry and exit (S-475)", () => {
  const RECORD_2 = "b2222222-2222-4222-8222-222222222222";
  const things = [
    { description: "Print", count: "1", condition: "", recordId: INTAKE },
    { description: "Loose letters", count: "4", condition: "Foxed", recordId: "" },
    { description: "Frame", count: "1", condition: "", recordId: RECORD_2 },
    { description: "Print again", count: "1", condition: "", recordId: INTAKE },
  ];
  const a = { condition: "fair", checkedBy: " Invented Checker ", conditionNote: " Chip ", things };

  it("makes one check per catalogued item, once each, with the context in the note", () => {
    const checks = movementChecks(a, [], "move", "Object exit 2026-X-1", "2026-12-22");
    expect(checks).toEqual([
      {
        recordId: INTAKE,
        check: {
          checkedOn: "2026-12-22",
          checkedBy: "Invented Checker",
          condition: "fair",
          reason: "move",
          note: "Object exit 2026-X-1: Chip",
        },
      },
      {
        recordId: RECORD_2,
        check: {
          checkedOn: "2026-12-22",
          checkedBy: "Invented Checker",
          condition: "fair",
          reason: "move",
          note: "Object exit 2026-X-1: Chip",
        },
      },
    ]);
    expect(checkAnswerText(a)).toBe("Fair, checked by Invented Checker (2 catalogued items)");
  });

  it("makes none when not sure, or without a condition or a checker", () => {
    expect(movementChecks(a, ["condition"], "entry", "", "2026-12-22")).toEqual([]);
    expect(movementChecks({ ...a, condition: "" }, [], "entry", "", "2026-12-22")).toEqual([]);
    expect(movementChecks({ ...a, checkedBy: " " }, [], "entry", "", "2026-12-22")).toEqual([]);
    expect(checkAnswerText({ ...a, condition: "" })).toBe("");
  });

  it("records the check on each catalogued item after the exit is saved", async () => {
    const user = userEvent.setup();
    const EXIT = "c3333333-3333-4333-8333-333333333333";
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        { records: [{ recordId: RECORD_2, title: "Invented Frame", kind: "object" }], next: null },
      ],
      "GET /api/exits": () => [200, { exits: [] }],
      "POST /api/exits": () => [201, { exit: { id: EXIT, number: "2026-X-9" }, version: 1 }],
      [`POST /api/records/${RECORD_2}/condition-checks`]: () => [201, { check: {} }],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-object-exit`);
    await screen.findByRole("heading", { name: "Why is it leaving? (required)" });
    await user.click(screen.getByRole("button", { name: /Why is it leaving\?/ }));
    await user.click(await screen.findByRole("option", { name: "Sold" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Who is taking it?" });
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "What is leaving? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find a catalogued item/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: "Add Invented Frame" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Was its condition checked before it leaves?" });
    expect(screen.getByText(/recorded on the 1 catalogued item/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Condition found/ }));
    await user.click(await screen.findByRole("option", { name: "Good" }));
    await user.type(screen.getByRole("textbox", { name: "Checked by" }), "Invented Checker");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: /When does it leave/ });
    fireEvent.change(screen.getByLabelText("Leaves on"), { target: { value: "2026-12-30" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await user.click(await screen.findByRole("button", { name: "Not sure" }));
    await screen.findByRole("heading", { name: "What is the exit number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Exit number/ }), "2026-X-9");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Save the exit" }));
    expect(await screen.findByText(/Saved exit 2026-X-9 as a planned exit/)).toBeTruthy();
    const check = sent.find((s) => s.path === `/api/records/${RECORD_2}/condition-checks`);
    expect((check?.body as { check: Record<string, unknown> }).check).toMatchObject({
      condition: "good",
      checkedBy: "Invented Checker",
      reason: "move",
      note: "Object exit 2026-X-9",
    });
  });
});
