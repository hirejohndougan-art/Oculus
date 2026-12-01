// An approved deed of gift template as a paper form over the staff API
// (T-073c3b, D-214): `GET /api/deed-templates/:id/pdf`, filled from an
// accession the person may see. Only the approved version prints; the
// donor's name, gift day and materials go in, never the donor's contact
// details or the staff-only accession number; an accession out of the
// person's sites (S-059a), another organization's or a missing one answer
// 404 alike; people without donor access are refused. Every person, record
// and accession here is invented.
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId } from "@oculus/core";
import { insertIdentifierType, insertTemplateVersion, type Database } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { grant } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import { APPROVED_WORDINGS } from "./deed-form-words.js";
import {
  actorOf,
  field,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
const EMAIL = "quarrington.invented@example.org";
const NUMBER = "2026.417";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};

/** The text drawn on the pages: every content stream inflated, its hex strings decoded. */
function textOf(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const body = Buffer.from(m[1] ?? "", "latin1");
    let text: string;
    try {
      text = inflateSync(body).toString("latin1");
    } catch {
      text = body.toString("latin1");
    }
    for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
    }
  }
  return out.join("\n");
}

async function donorCatalog(db: Database, org: OrganizationId): Promise<void> {
  ok(
    await insertTemplateVersion(db, {
      key: "t-agent",
      organizationId: org,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
  );
  ok(
    await db.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
        public: false,
      }),
    ),
  );
}

async function get(path: string, as?: string) {
  const token = as === undefined ? undefined : tokens[as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost" };
  if (token !== undefined) {
    headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const r = await app.inject({ method: "GET", url: path, headers });
  let json: Record<string, unknown> = {};
  try {
    json = r.json<Record<string, unknown>>();
  } catch {
    // A file, not JSON.
  }
  return { status: r.statusCode, headers: r.headers, body: r.rawPayload, json };
}

const pdfPath = (templateId: string, accessionId?: string) =>
  `/api/deed-templates/${templateId}/pdf${accessionId === undefined ? "" : `?accessionId=${accessionId}`}`;

beforeAll(async () => {
  w = await makeWorld();
  await donorCatalog(w.db, w.a);
  await donorCatalog(w.db, w.b);
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  // Donor relations on the second site only: the first site's accessions are out of sight.
  const elsewhere = await w.member(w.a, "Elsewhere");
  await grant(w.service, w.root, w.a, { userId: elsewhere, role: "donor_relations", siteId: w.a2 });
  for (const [name, user, org] of [
    ["donor", w.donor, w.a],
    ["cataloger", w.cataloger, w.a],
    ["elsewhere", elsewhere, w.a],
    ["bRoot", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  const donors = { organizationId: w.a, actor: actorOf(w.donor) };
  const agent = await makeAs(w, w.a, w.a1, {
    kind: "agent",
    agentType: "family",
    title: "The invented Quarrington family",
    templateKey: "t-agent",
    fields: {},
  });
  ok(await w.service.saveDonorContact(donors, agent, { email: EMAIL }, { expectedVersion: 0 }));
  const made = ok(
    await w.service.createAccession(donors, {
      number: { type: "accession_number", value: NUMBER },
      sourceAgent: { recordId: agent, label: "The invented Quarrington family" },
      receivedOn: "2026-03-14",
      method: "gift",
      materials: "Invented letters and a quilt, one box.",
      note: "Invented staff note: call before visiting.",
      deedStatus: "missing",
      records: [],
    }),
  );
  ids.accession = made.accession.id;

  // An approved template, then a later draft of it that isn't approved.
  const approved = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  // The starters name no gift fields: a line that does, in the first section the donor sees.
  const sections = approved.template.sections.map((section, i) =>
    i === approved.template.sections.findIndex((x) => x.staffOnly !== true)
      ? {
          ...section,
          blocks: [
            {
              id: "gift-line",
              type: "text" as const,
              text: "Received on {{gift.date}}: {{gift.description}}",
            },
            ...section.blocks,
          ],
        }
      : section,
  );
  const withGift = ok(
    await w.service.saveDeedTemplate(
      donors,
      approved.id,
      { ...approved.template, sections },
      { expectedVersion: 1 },
    ),
  );
  ok(
    await w.service.approveDeedTemplate(donors, approved.id, {
      expectedVersion: 2,
      recentlySignedIn: true,
    }),
  );
  ok(
    await w.service.saveDeedTemplate(
      donors,
      approved.id,
      { ...withGift.template, title: "An invented later draft title" },
      { expectedVersion: 2 },
    ),
  );
  ids.approved = approved.id;
  ids.approvedTitle = approved.template.title;
  const draft = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  ids.draft = draft.id;

  // S-123: a template and a donor's name with characters Helvetica can't print.
  const foreign = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  const first = foreign.template.sections.findIndex((x) => x.staffOnly !== true);
  const foreignSections = foreign.template.sections.map((section, i) =>
    i === first
      ? {
          ...section,
          blocks: [
            { id: "thanks", type: "text" as const, text: "Thank you, {{donor.name}}. 谢谢 Ω" },
            ...section.blocks,
          ],
        }
      : section,
  );
  ok(
    await w.service.saveDeedTemplate(
      donors,
      foreign.id,
      { ...foreign.template, sections: foreignSections },
      { expectedVersion: 1 },
    ),
  );
  ok(
    await w.service.approveDeedTemplate(donors, foreign.id, {
      expectedVersion: 2,
      recentlySignedIn: true,
    }),
  );
  ids.foreign = foreign.id;
  const dang = await makeAs(w, w.a, w.a1, {
    kind: "agent",
    agentType: "family",
    title: "The invented Đặng family",
    templateKey: "t-agent",
    fields: {},
  });
  ids.dangAccession = ok(
    await w.service.createAccession(donors, {
      number: { type: "accession_number", value: "2026.418" },
      sourceAgent: { recordId: dang, label: "The invented Đặng family" },
      receivedOn: "2026-04-02",
      method: "gift",
      materials: "Invented photographs.",
      deedStatus: "missing",
      records: [],
    }),
  ).accession.id;

  // S-152: the organization's signature kept in the staff-only section, so
  // the paper form prints its own countersignature heading; and a Spanish
  // translation of it.
  const counter = ok(
    await w.service.createDeedTemplate(donors, { copyOf: { starter: "standard-deed" } }),
  );
  const isOrgSignature = (b: { type: string; signer?: string }) =>
    b.type === "signature" && b.signer === "representative";
  const orgBlocks = counter.template.sections.flatMap((x) => x.blocks.filter(isOrgSignature));
  expect(orgBlocks.length).toBeGreaterThan(0);
  const counterSections = counter.template.sections.map((section) =>
    section.staffOnly === true
      ? { ...section, blocks: [...section.blocks, ...orgBlocks] }
      : { ...section, blocks: section.blocks.filter((b) => !isOrgSignature(b)) },
  );
  ok(
    await w.service.saveDeedTemplate(
      donors,
      counter.id,
      { ...counter.template, sections: counterSections },
      { expectedVersion: 1 },
    ),
  );
  ok(
    await w.service.approveDeedTemplate(donors, counter.id, {
      expectedVersion: 2,
      recentlySignedIn: true,
    }),
  );
  ids.counter = counter.id;
  const counterEs = ok(
    await w.service.createDeedTranslation(donors, counter.id, { language: "es" }),
  );
  ok(
    await w.service.approveDeedTemplate(donors, counterEs.id, {
      expectedVersion: 1,
      recentlySignedIn: true,
    }),
  );
  ids.counterEs = counterEs.id;

  // B's own template and accession.
  const bDonors = { organizationId: w.b, actor: actorOf(w.root) };
  const bTemplate = ok(
    await w.service.createDeedTemplate(bDonors, { copyOf: { starter: "standard-deed" } }),
  );
  ok(
    await w.service.approveDeedTemplate(bDonors, bTemplate.id, {
      expectedVersion: 1,
      recentlySignedIn: true,
    }),
  );
  ids.bTemplate = bTemplate.id;
  const bAgent = await makeAs(w, w.b, w.b1, {
    kind: "agent",
    agentType: "person",
    title: "An invented library donor",
    templateKey: "t-agent",
    fields: {},
  });
  ids.bAccession = ok(
    await w.service.createAccession(bDonors, {
      number: { type: "accession_number", value: "2026.900" },
      sourceAgent: { recordId: bAgent, label: "An invented library donor" },
      receivedOn: "2026-02-01",
      materials: "Invented papers.",
      method: "gift",
      deedStatus: "missing",
      records: [],
    }),
  ).accession.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("a paper deed form from an accession (T-073c3b)", () => {
  it("is the approved version, filled with the donor's name, the gift's day and materials, as a download", async () => {
    const r = await get(pdfPath(ids.approved ?? "", ids.accession), "donor");
    expect(r.status, r.body.toString("utf8").slice(0, 300)).toBe(200);
    expect(r.headers["content-type"]).toBe("application/octet-stream");
    expect(r.headers["content-disposition"]).toContain("attachment");
    expect(r.headers["content-disposition"]).toContain(`deed-of-gift-${NUMBER}.pdf`);
    expect(r.headers["cache-control"]).toBe("private, no-store");
    expect(r.body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = textOf(r.body);
    expect(text).toContain(ids.approvedTitle);
    expect(text).not.toContain("An invented later draft title");
    expect(text).toContain("Invented Archive");
    expect(text).toContain("The invented Quarrington family");
    expect(text).toContain("Received on 2026-03-14: Invented letters and a quilt, one box.");
  });

  it("never carries the donor's contact details, the staff note or the staff-only accession number", async () => {
    const r = await get(pdfPath(ids.approved ?? "", ids.accession), "donor");
    expect(r.status).toBe(200);
    const text = textOf(r.body);
    const raw = r.body.toString("latin1");
    for (const secret of [EMAIL, "call before visiting", NUMBER]) {
      expect(text).not.toContain(secret);
    }
    // Nor anywhere else in the file (its title, metadata).
    expect(raw).not.toContain(EMAIL);
  });

  it("without an accession is the blank form, merge fields left to write on", async () => {
    const r = await get(pdfPath(ids.approved ?? ""), "donor");
    expect(r.status).toBe(200);
    expect(r.headers["content-disposition"]).toContain("deed-of-gift.pdf");
    const text = textOf(r.body);
    expect(text).toContain("Invented Archive");
    expect(text).not.toContain("Quarrington");
    expect(text).toContain("Received on __________");
  });

  it("is refused for a template that isn't approved", async () => {
    const r = await get(pdfPath(ids.draft ?? "", ids.accession), "donor");
    expect([r.status, r.json.error]).toEqual([409, "not_approved"]);
  });

  it("answers 404 alike for a missing template, another organization's, and an accession out of sight", async () => {
    const missing = await get(pdfPath("00000000-0000-4000-8000-000000000000"), "donor");
    const otherOrg = await get(pdfPath(ids.bTemplate ?? ""), "donor");
    const otherAccession = await get(pdfPath(ids.approved ?? "", ids.bAccession), "donor");
    const notAnId = await get(pdfPath(ids.approved ?? "", "not-an-id"), "donor");
    // Donor relations on the other site only: the template prints, the accession is out of sight.
    const outOfSight = await get(pdfPath(ids.approved ?? "", ids.accession), "elsewhere");
    const blankThere = await get(pdfPath(ids.approved ?? ""), "elsewhere");
    for (const r of [missing, otherOrg, otherAccession, notAnId, outOfSight]) {
      expect([r.status, r.json]).toEqual([404, { error: "not_found" }]);
    }
    expect(blankThere.status).toBe(200);
    expect(textOf(blankThere.body)).not.toContain("Quarrington");
  });

  it("is refused to people without donor access and to nobody signed in", async () => {
    const cataloger = await get(pdfPath(ids.approved ?? "", ids.accession), "cataloger");
    expect(cataloger.status).toBe(403);
    const nobody = await get(pdfPath(ids.approved ?? "", ids.accession));
    expect(nobody.status).toBe(401);
    // B's system manager can't reach A's template either.
    const b = await get(pdfPath(ids.approved ?? ""), "bRoot");
    expect([b.status, b.json]).toEqual([404, { error: "not_found" }]);
  });

  it("refuses a repeated accessionId", async () => {
    const r = await get(
      `/api/deed-templates/${ids.approved ?? ""}/pdf?accessionId=${ids.accession ?? ""}&accessionId=${ids.accession ?? ""}`,
      "donor",
    );
    expect([r.status, r.json.error]).toEqual([400, "bad_query"]);
  });
});

describe("whether the paper form is faithful (S-123)", () => {
  const checkPath = (templateId: string, accessionId?: string) =>
    pdfPath(templateId, accessionId).replace("/pdf", "/pdf/check");

  it("says nothing was left out when every character prints", async () => {
    const r = await get(checkPath(ids.approved ?? "", ids.accession), "donor");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^application\/json/);
    expect(r.json).toEqual({
      pages: expect.any(Number) as number,
      replaced: 0,
      unprintable: [],
      font: "standard",
    });
  });

  it('names each character printed as "?", from the template and from the accession, once each', async () => {
    const blank = await get(checkPath(ids.foreign ?? ""), "donor");
    expect(blank.status).toBe(200);
    // Since S-090 the bundled Noto Sans prints "Ω" (and the donor's "Đ" and
    // "ặ"); only the Chinese, which no bundled font has, is "?".
    expect(blank.json).toMatchObject({ replaced: 2, unprintable: ["谢"], font: "noto-sans" });
    const filled = await get(checkPath(ids.foreign ?? "", ids.dangAccession), "donor");
    expect(filled.status).toBe(200);
    expect(filled.json).toMatchObject({ replaced: 2, unprintable: ["谢"], font: "noto-sans" });
    // The file itself agrees: drawn with the bundled font, the donor's name in it.
    const pdf = await get(pdfPath(ids.foreign ?? "", ids.dangAccession), "donor");
    expect(pdf.status).toBe(200);
    expect(pdf.body.toString("latin1")).toContain("NotoSans-vietnamese");
  });

  it("carries only the counts, never the file or anything staff-only", async () => {
    const r = await get(checkPath(ids.approved ?? "", ids.accession), "donor");
    expect(Object.keys(r.json).sort()).toEqual(["font", "pages", "replaced", "unprintable"]);
    const raw = JSON.stringify(r.json);
    for (const secret of [EMAIL, NUMBER, "call before visiting", "%PDF"]) {
      expect(raw).not.toContain(secret);
    }
  });

  it("is refused exactly as the file is", async () => {
    const draft = await get(checkPath(ids.draft ?? ""), "donor");
    expect([draft.status, draft.json.error]).toEqual([409, "not_approved"]);
    const outOfSight = await get(checkPath(ids.approved ?? "", ids.accession), "elsewhere");
    expect([outOfSight.status, outOfSight.json]).toEqual([404, { error: "not_found" }]);
    const cataloger = await get(checkPath(ids.approved ?? ""), "cataloger");
    expect(cataloger.status).toBe(403);
    expect((await get(checkPath(ids.approved ?? ""))).status).toBe(401);
  });
});

describe("a gift description too long to print whole (review of T-073c3b)", () => {
  it("is left as a blank to write on, never cut short", async () => {
    const donors = { organizationId: w.a, actor: actorOf(w.donor) };
    const read = ok(await w.service.readAccession(donors, ids.accession));
    const long = `Invented letters, ${"one more invented folder, ".repeat(30)}and a quilt.`;
    ok(
      await w.service.updateAccession(
        donors,
        ids.accession,
        { ...withoutIds(read.accession), materials: long },
        { expectedVersion: read.version },
      ),
    );
    const r = await get(pdfPath(ids.approved ?? "", ids.accession), "donor");
    expect(r.status).toBe(200);
    const text = textOf(r.body);
    expect(text).toContain("Received on 2026-03-14: __________");
    expect(text).not.toContain("one more invented folder");
  });
});

function withoutIds(accession: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(accession).filter(([key]) => key !== "id" && key !== "organizationId"),
  );
}

describe("the countersignature heading in the template's language (S-152)", () => {
  const SPANISH = "Aceptado en nombre de la organización";

  it("is English on an English template", async () => {
    const r = await get(pdfPath(ids.counter ?? ""), "donor");
    expect(r.status).toBe(200);
    const text = textOf(r.body);
    expect(text).toContain("Accepted for the organization");
    expect(text).not.toContain(SPANISH);
  });

  it("stays English on a Spanish template while Spanish wording isn't approved (never a draft on paper)", async () => {
    expect(APPROVED_WORDINGS.has("es")).toBe(false);
    const r = await get(pdfPath(ids.counterEs ?? ""), "donor");
    expect(r.status).toBe(200);
    const text = textOf(r.body);
    expect(text).toContain("Accepted for the organization");
    expect(text).not.toContain(SPANISH);
  });

  it("is in Spanish once Spanish wording is approved", async () => {
    const approved = APPROVED_WORDINGS as Set<string>;
    approved.add("es");
    try {
      const r = await get(pdfPath(ids.counterEs ?? ""), "donor");
      expect(r.status).toBe(200);
      const text = textOf(r.body);
      expect(text).toContain(SPANISH);
      expect(text).not.toContain("Accepted for the organization");
      // The English template is unchanged.
      expect(textOf((await get(pdfPath(ids.counter ?? ""), "donor")).body)).toContain(
        "Accepted for the organization",
      );
    } finally {
      approved.delete("es");
    }
  });
});
