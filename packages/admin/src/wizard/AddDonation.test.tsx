// @vitest-environment jsdom
// "Log a donation" (T-182) on the wizard framework (T-179): a gift is saved
// as an accession, a loan for study or an undecided offer starts an intake;
// "not sure" answers are never sent. Every name here is invented.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { A1 } from "../records/records.fixtures";
import {
  accessionBody,
  decodeDonation,
  donationAnswerText,
  DONATION_STEPS,
  intakeBody,
  materialsText,
} from "./AddDonation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DONOR = "e3333333-3333-4333-8333-333333333333";
const ACCESSION = "a1111111-1111-4111-8111-111111111111";

const answers = (extra: Record<string, unknown> = {}) => {
  const a = decodeDonation({
    donorId: DONOR,
    donorLabel: "Invented Donor",
    things: [
      { description: " Tin lantern ", count: "2" },
      { description: "", count: "1" },
      { description: "Box of letters", count: "x" },
    ],
    kind: "gift",
    receivedOn: "2026-12-01",
    number: " 2026.014 ",
    restrictions: "Family only",
    ...extra,
  });
  if (a === undefined) throw new Error("expected answers");
  return a;
};

describe("Log a donation (T-182)", () => {
  it("walks from the donor to a saved accession for a gift", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      "GET /api/me": () => [200, me([A1])],
      "GET /api/identifier-types": () => [
        200,
        { identifierTypes: [{ type: { key: "accession_number", label: "Accession number" } }] },
      ],
      "GET /api/records?q=Invented&limit=25": () => [
        200,
        { records: [{ recordId: DONOR, title: "Invented Donor", kind: "agent" }], next: null },
      ],
      "GET /api/accessions": () => [200, { accessions: [], next: null }],
      "POST /api/accessions": () => [
        201,
        {
          accession: {
            id: ACCESSION,
            number: { type: "accession_number", value: "2026.014" },
            deedStatus: "missing",
          },
          version: 1,
          nowHeld: [],
        },
      ],
    });
    renderAt(`/sites/${SITE_1}/wizards/add-donation`);
    await screen.findByRole("heading", { name: "Who brought it? (required)" });
    await user.type(screen.getByRole("searchbox", { name: /Find the donor/ }), "Invented");
    await user.click(screen.getByRole("button", { name: /Search/ }));
    await user.click(await screen.findByRole("button", { name: /Choose/ }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What did they bring? (required)" });
    await user.type(screen.getByRole("textbox", { name: /What it is \(line 1\)/ }), "Tin lantern");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", {
      name: "Is it a gift, a loan for study, or not decided? (required)",
    });
    await user.click(screen.getByRole("button", { name: /What is it\?/ }));
    await user.click(await screen.findByRole("option", { name: "A gift to the collection" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "When did it arrive? (required)" });
    fireEvent.change(screen.getByLabelText("Arrived on"), { target: { value: "2026-12-01" } });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Did the donor ask for any restrictions?" });
    await user.type(
      screen.getByRole("textbox", { name: /What the donor asked for/ }),
      "Family only",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "What is its number? (required)" });
    await user.type(screen.getByRole("textbox", { name: /Number/ }), "2026.014");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Does a deed of gift still need signing?" });
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(await screen.findByRole("button", { name: "Log the donation" }));
    expect(await screen.findByText(/Saved accession 2026.014 as an accession/)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/accessions");
    expect((post?.body as { accession: Record<string, unknown> }).accession).toMatchObject({
      number: { type: "accession_number", value: "2026.014" },
      sourceAgent: { recordId: DONOR, label: "Invented Donor" },
      receivedOn: "2026-12-01",
      method: "gift",
      materials: "Tin lantern",
      restrictions: "Family only",
      deedStatus: "missing",
    });
  });

  it("makes an accession for a gift, with the deed and restrictions as answered", () => {
    const a = answers();
    expect(materialsText(a)).toBe("2 × Tin lantern\nBox of letters");
    expect(accessionBody(a, [], "accession_number")).toMatchObject({
      number: { type: "accession_number", value: "2026.014" },
      materials: "2 × Tin lantern\nBox of letters",
      restrictions: "Family only",
      deedStatus: "missing",
    });
    expect(accessionBody(answers({ deed: "no" }), [], "t")).toMatchObject({
      deedStatus: "not_needed",
    });
    // Not sure about the deed: one is assumed; not sure about restrictions: none are sent.
    const unsure = accessionBody(answers({ deed: "no" }), ["deed", "restrictions"], "t");
    expect(unsure).toMatchObject({ deedStatus: "missing" });
    expect(unsure).not.toHaveProperty("restrictions");
  });

  it("starts an intake for a loan for study and for an undecided offer", () => {
    const study = intakeBody(answers({ kind: "study", byOn: "2027-03-01" }), [], SITE_1);
    expect(study).toMatchObject({
      siteId: SITE_1,
      number: "2026.014",
      status: "open",
      enteredOn: "2026-12-01",
      reason: "deposit",
      returnBy: "2027-03-01",
      owner: { recordId: DONOR },
      objects: [
        { description: "Tin lantern", count: 2 },
        { description: "Box of letters", count: 1 },
      ],
    });
    const open = intakeBody(
      answers({ kind: "undecided", byOn: "2027-01-15" }),
      ["restrictions"],
      SITE_1,
    );
    expect(open).toMatchObject({ reason: "offered_as_gift", returnBy: "2027-01-15" });
    expect(String(open.notes)).toContain("Decide by 2027-01-15");
    expect(String(open.notes)).not.toContain("Family only");
  });

  it("reads back only its own shape and describes each answer", () => {
    expect(decodeDonation({ things: "x" })).toBeUndefined();
    expect(decodeDonation({ number: 3 })).toBeUndefined();
    const step = (key: string) => {
      const s = DONATION_STEPS.find((x) => x.key === key);
      if (s === undefined) throw new Error(key);
      return s;
    };
    const a = answers({ kind: "study", byOn: "2027-03-01" });
    expect(donationAnswerText(step("when"), a)).toBe("2026-12-01; goes back by 2027-03-01");
    expect(donationAnswerText(step("kind"), a)).toContain("loan for study");
    expect(donationAnswerText(step("deed"), a)).toBe("");
  });
});
