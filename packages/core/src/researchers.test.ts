// The researcher register (T-198a, D-344): a researcher and a visit checked
// whole; never an ID number. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  looksLikeIdNumber,
  newResearcherId,
  newResearcherVisitId,
  validateResearcher,
  validateResearcherVisit,
} from "./researchers.js";

const ORG = "00000000-0000-4000-8000-00000000000a";
const SITE = "00000000-0000-4000-8000-000000000001";
const base = () => ({
  id: newResearcherId(),
  organizationId: ORG,
  siteId: SITE,
  name: "Ada Invented",
});
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

describe("validateResearcher", () => {
  it("takes a full researcher", () => {
    const r = validateResearcher({
      ...base(),
      email: "ada@example.org",
      phone: "+1 281 555 0100",
      affiliation: "Invented University",
      topic: "Railroad depots of Galveston County",
      rulesAgreedOn: "2026-12-07",
      rulesAgreedBy: "signed",
      idChecked: true,
      idCheckNote: "Driver's licence, Texas",
      note: "Prefers mornings.",
    });
    expect(r.ok ? [] : r.issues).toEqual([]);
  });

  it("refuses what isn't a researcher", () => {
    const nameless: Record<string, unknown> = base();
    delete nameless.name;
    expect(codes(validateResearcher(nameless))).toContain("required");
    expect(codes(validateResearcher({ ...base(), name: " Ada" }))).toContain("untrimmed");
    expect(codes(validateResearcher({ ...base(), name: "A\nB" }))).toContain("line_break");
    expect(codes(validateResearcher({ ...base(), email: "nope" }))).toContain("invalid_email");
    expect(codes(validateResearcher({ ...base(), phone: "call me" }))).toContain("invalid_phone");
    expect(codes(validateResearcher({ ...base(), rulesAgreedBy: "signed" }))).toContain("required");
    expect(
      codes(
        validateResearcher({ ...base(), rulesAgreedBy: "nodded", rulesAgreedOn: "2026-12-01" }),
      ),
    ).toContain("invalid_choice");
    expect(codes(validateResearcher({ ...base(), siteId: "x" }))).toContain("invalid_site");
    expect(codes(validateResearcher({ ...base(), ssn: "x" }))).toContain("unknown_property");
    expect(codes(validateResearcher([]))).toContain("not_an_object");
  });

  it("never keeps an ID number", () => {
    for (const note of [
      "Licence 12345678",
      "Passport X99Y77Z",
      "DL D123-456",
      "ID 4321",
      "DL 123-456-78",
      "Passport 12 345 678",
      "SSN 123-45-678",
      "Licence １２３４５６７８",
      "ID ٤٤١٧٢٢٠٩",
    ]) {
      expect(
        codes(validateResearcher({ ...base(), idChecked: true, idCheckNote: note })),
        note,
      ).toContain("id_number");
    }
    expect(codes(validateResearcher({ ...base(), idCheckNote: "Passport" }))).toContain(
      "not_allowed",
    );
    expect(looksLikeIdNumber("Driver's licence, Texas, expires next year")).toBe(false);
    expect(looksLikeIdNumber("State ID card")).toBe(false);
    expect(looksLikeIdNumber("A1B2C")).toBe(true);
  });
});

describe("validateResearcherVisit", () => {
  const visit = () => ({
    id: newResearcherVisitId(),
    organizationId: ORG,
    researcherId: newResearcherId(),
    siteId: SITE,
    on: "2026-12-07",
  });
  it("takes a visit that has happened, and refuses one in the future", () => {
    expect(validateResearcherVisit({ ...visit(), note: "Box 4 and 5." }, "2026-12-07").ok).toBe(
      true,
    );
    expect(
      codes(validateResearcherVisit({ ...visit(), on: "2026-12-08" }, "2026-12-07")),
    ).toContain("future_date");
    expect(
      codes(validateResearcherVisit({ ...visit(), on: "07/12/2026" }, "2026-12-07")),
    ).toContain("invalid_date");
  });
});
