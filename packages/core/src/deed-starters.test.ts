// The shared clause library and the nine starter deed templates (T-069b,
// D-139; docs/DEED_TEMPLATES.md §2 and §3): every starter is a valid
// template that passes the approval checks, so an organization's reviewed
// copy can be approved; the shared clauses are the same wherever they're
// used; and the brief's wording is there as written.
import { describe, expect, it } from "vitest";
import { DEED_CLAUSE_LIBRARY, STARTER_DEED_TEMPLATES } from "./deed-starters.js";
import { deedApprovalProblems, validateDeedTemplate, type DeedBlock } from "./deed-templates.js";

const checked = STARTER_DEED_TEMPLATES.map((starter) => {
  const result = validateDeedTemplate(starter.template);
  if (!result.ok) throw new Error(`${starter.key}: ${JSON.stringify(result.issues)}`);
  return { key: starter.key, template: result.value };
});

const blocksOf = (key: string): DeedBlock[] =>
  checked.find((c) => c.key === key)?.template.sections.flatMap((s) => [...s.blocks]) ?? [];

describe("the starter deed templates (T-069b)", () => {
  it("are the brief's nine, each valid and passing every approval check", () => {
    expect(checked.map((c) => c.key)).toEqual([
      "standard-deed",
      "donor-keeps-copyright",
      "photographs-and-recordings",
      "oral-history-narrator",
      "oral-history-interviewer",
      "organization-records",
      "digital-files",
      "gift-from-estate",
      "temporary-receipt",
    ]);
    for (const { key, template } of checked) {
      expect([key, deedApprovalProblems(template)]).toEqual([key, []]);
      expect([key, template.language, template.paperOnly]).toEqual([key, "en", undefined]);
      // Every starter ends with the staff-only section.
      expect([key, template.sections.at(-1)?.staffOnly]).toEqual([key, true]);
    }
  });

  it("use the shared clauses exactly as the library has them", () => {
    for (const { key } of checked) {
      for (const block of blocksOf(key)) {
        if (block.clause === undefined) continue;
        const library = DEED_CLAUSE_LIBRARY[block.clause]?.blocks.find((b) => b.id === block.id);
        // Later additions is reworded for organization records (§3.6); restrictions
        // gain an option for oral histories (§3.4). Everything else is the library's.
        if (key === "organization-records" && block.clause === "later-additions") continue;
        if (key === "oral-history-narrator" && block.clause === "restrictions") continue;
        expect([key, block.id, block]).toEqual([key, block.id, library]);
      }
    }
  });

  it("carry the brief's wording for the gift, the consent and the tax note", () => {
    const standard = blocksOf("standard-deed");
    expect(standard.find((b) => b.id === "gift")?.text).toBe(
      "I, {{donor.name}}, give to {{organization.name}}, permanently and without conditions except those in this form, all my rights, title and interest in the materials described above.",
    );
    expect(standard.find((b) => b.id === "electronic-signature-consent")?.text).toContain(
      "My electronic signature has the same effect as signing on paper.",
    );
    expect(standard.find((b) => b.id === "appraisal-and-taxes")?.text).toContain("Form 8283");
    // Oral histories add the brief's extra restriction.
    const narrator = blocksOf("oral-history-narrator").find((b) => b.id === "restriction");
    expect(narrator?.options?.map((o) => o.id)).toContain("recording-after-death");
  });

  it("fill the accession from the answers the brief names", () => {
    const links: Record<string, string> = Object.fromEntries(
      blocksOf("standard-deed")
        .filter((b) => b.linkTo !== undefined)
        .map((b): [string, string] => [b.linkTo ?? "", b.id]),
    );
    expect(links).toEqual({
      "donor.name": "donor-name",
      "donor.address": "donor-address",
      "donor.email": "donor-email",
      "donor.phone": "donor-phone",
      "accession.materials": "items",
      "accession.restriction": "restriction",
      "accession.closedUntil": "closed-until-date",
      "accession.disposal": "disposal",
    });
  });

  // Review (W11): the officer's own name was linked as the donor, and the
  // organization's name reached nothing.
  it("record the organization, not the person signing, as the donor of its records", () => {
    const blocks = blocksOf("organization-records");
    const donor = blocks.find((b) => b.linkTo === "donor.name");
    expect([donor?.id, donor?.type, donor?.label]).toEqual([
      "organization-name",
      "name",
      "The organization's name",
    ]);
    const signer = blocks.find((b) => b.id === "signer-name");
    expect([signer?.type, signer?.required, signer?.linkTo]).toEqual(["name", true, undefined]);
  });

  it("name a donor and what is given in every starter", () => {
    for (const { key } of checked) {
      const links = blocksOf(key).map((b) => b.linkTo);
      expect([key, links.includes("donor.name")]).toEqual([key, true]);
      // The narrator's release describes one interview in short answers staff fill in.
      expect([key, links.includes("accession.materials")]).toEqual([
        key,
        key !== "oral-history-narrator",
      ]);
    }
  });

  // Review (W11): a donor sending a link was made to choose "wipe it and return it".
  it("ask about the original device only when a device changes hands", () => {
    const device = blocksOf("digital-files").find((b) => b.id === "original-device");
    expect(device?.showIf).toEqual({ block: "delivery", is: ["bring", "mail"] });
  });

  // Review (W11): only the outer lists were frozen, so one caller's edit
  // would have changed a starter or a clause for everyone.
  it("can't be changed by a caller, at any depth", () => {
    const frozen = (value: unknown): boolean =>
      typeof value !== "object" ||
      value === null ||
      (Object.isFrozen(value) && Object.values(value).every(frozen));
    expect(frozen(STARTER_DEED_TEMPLATES)).toBe(true);
    expect(frozen(DEED_CLAUSE_LIBRARY)).toBe(true);
    const first = STARTER_DEED_TEMPLATES[0]?.template as { title: string };
    expect(() => {
      first.title = "Changed";
    }).toThrow(TypeError);
  });

  it("mark the wording an attorney must supply", () => {
    const marked = checked
      .filter(({ template }) => JSON.stringify(template).includes("[Attorney:"))
      .map((c) => c.key);
    expect(marked).toEqual(["temporary-receipt"]);
  });

  it("the clause library's blocks are valid in a template of their own", () => {
    for (const [clause, entry] of Object.entries(DEED_CLAUSE_LIBRARY)) {
      const result = validateDeedTemplate({
        format: "oculus-deed-template",
        formatVersion: 1,
        title: `Clause ${clause}`,
        language: "en",
        sections: [{ id: "only", title: "Only", blocks: entry.blocks }],
      });
      expect([clause, result.ok ? [] : result.issues]).toEqual([clause, []]);
    }
  });
});
