// Emergency planning over HTTP (S-627, D-672): a site's plan saved as
// versions by people who may edit its whole catalog and read by those who
// may view it; salvage priorities on records and storage places; the
// salvage list by the place each thing is in, with its hazards; the PDF to
// keep; a site, record or place out of reach a 404. Everything is invented.
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId, type RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { readEmergencyPlans } from "@oculus/db/on-demand";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";

let c: CareWorld;
let vault = "";
let shelf = "";
let quilt = "";
let lamp = "";
let onTwo = "";

beforeAll(async () => {
  c = await makeCareWorld();
  vault = await c.place("Invented vault");
  shelf = await c.place("Shelf 2", { level: 1, parentId: vault });
  quilt = await c.record(c.w.a1, "Invented quilt");
  lamp = await c.record(c.w.a1, "Invented lamp");
  onTwo = await c.record(c.w.a2, "Invented other-site map");
  await c.put(quilt, shelf);
}, 120_000);
afterAll(() => c.close());

const url = () => `/api/sites/${c.w.a1}/emergency-plan`;
const plan = {
  steps: "Call 911, then Ada.",
  contacts: [{ name: "Ada Invented", role: "Registrar", phone: "555-0100", note: "" }],
  evacuation: [{ name: "Invented church hall", note: "Key at the parsonage." }],
  risks: [{ risk: "Hurricane", likelihood: "high", effect: "high", action: "Board the windows." }],
  assessedOn: "2026-06-01",
  copies: [{ name: "Bank box 12", note: "Scans to June." }],
};
const setPriority = (as: PersonName, body: Record<string, unknown>) =>
  c.call("PUT", "/api/salvage-priority", as, body);

/** The words a PDF draws, as in report-pdf.test.ts. */
function textOf(pdf: string): string {
  const out: string[] = [];
  for (const m of pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let text: string;
    try {
      text = inflateSync(Buffer.from(m[1] ?? "", "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
    }
  }
  return out.join("\n");
}

describe("a site's emergency plan", () => {
  it("is saved as versions by those who may edit, and read by those who may view", async () => {
    expect((await c.call("GET", url(), "reader")).json).toMatchObject({
      version: 0,
      mayEdit: false,
      plan: { steps: "", contacts: [], assessedOn: null },
      history: [],
    });
    const put = (as: PersonName, expectedVersion: number, extra = {}) =>
      c.call("PUT", url(), as, { plan: { ...plan, ...extra }, expectedVersion });
    expect((await put("reader", 0)).status).toBe(403);
    expect((await put("other", 0)).status).toBe(404);
    expect((await c.call("GET", url(), "other")).status).toBe(404);
    expect((await c.call("GET", url(), "stranger")).status).toBe(404);
    const saved = await put("cataloger", 0);
    expect(saved.json).toMatchObject({ version: 1, plan, mayEdit: true });
    expect((await put("cataloger", 0)).status).toBe(412);
    expect(codesOf(await put("cataloger", 1, { contacts: [{ phone: "555" }] }))).toEqual([
      "required",
    ]);
    expect(codesOf(await put("cataloger", 1, { cost: 5 }))).toEqual(["invalid_request"]);
    const next = await put("manager", 1, { steps: "Call Ada." });
    expect(next.json).toMatchObject({
      version: 2,
      history: [
        { version: 2, savedBy: "Invented Manager" },
        { version: 1, savedBy: "Invented Cataloger" },
      ],
    });
    // Only the newest version is read with what it says (S-1977).
    const versions = await readEmergencyPlans(c.w.db, c.w.a, c.w.a1);
    expect(versions.map((v) => v.definition !== null)).toEqual([true, false]);
    await expect(
      c.w.db.execute(sql`UPDATE public.emergency_plans SET version = 9 WHERE version = 1`),
    ).rejects.toThrow();
  });
});

describe("salvage priorities", () => {
  it("are set on records and places by those who may edit, and taken away", async () => {
    const set = await setPriority("cataloger", { recordId: lamp, priority: 2, note: "Heavy." });
    expect(set.json).toEqual({ priority: 2, note: "Heavy.", mayEdit: true });
    expect((await c.call("GET", `/api/salvage-priority?recordId=${lamp}`, "reader")).json).toEqual({
      priority: 2,
      note: "Heavy.",
      mayEdit: false,
    });
    expect((await setPriority("reader", { recordId: lamp, priority: 1 })).status).toBe(403);
    expect((await setPriority("other", { recordId: lamp, priority: 1 })).status).toBe(404);
    expect((await setPriority("cataloger", { recordId: onTwo, priority: 1 })).status).toBe(404);
    expect(
      (await setPriority("cataloger", { locationId: newRecordId(), priority: 1 })).status,
    ).toBe(404);
    expect((await setPriority("reader", { locationId: vault, priority: 1 })).status).toBe(403);
    expect(codesOf(await setPriority("cataloger", { recordId: lamp, priority: 9 }))).toEqual([
      "invalid_choice",
    ]);
    expect(
      codesOf(await setPriority("cataloger", { recordId: lamp, locationId: vault, priority: 1 })),
    ).toEqual(["one_target"]);
    expect((await setPriority("cataloger", { recordId: lamp, priority: null })).json).toMatchObject(
      { priority: null, note: "" },
    );
  });

  it("make the salvage list by place, with hazards, and the PDF to keep", async () => {
    await setPriority("cataloger", { recordId: quilt, priority: 1, note: "Two people." });
    await setPriority("cataloger", { recordId: lamp, priority: 3 });
    await setPriority("cataloger", { locationId: vault, priority: 2, note: "Key by the door." });
    await setPriority("other", { recordId: onTwo, priority: 1 });
    await c.call("PUT", `/api/records/${quilt}/care-needs`, "cataloger", {
      needs: { hazards: "Pins in the hem.", handling: "Roll it." },
      expectedVersion: 0,
    });
    const read = await c.call("GET", url(), "reader");
    expect(read.json.salvage).toMatchObject([
      {
        label: "Invented vault › Shelf 2",
        priority: null,
        items: [{ title: "Invented quilt", priority: 1, hazards: "Pins in the hem." }],
      },
      { label: "Invented vault", priority: 2, note: "Key by the door.", items: [] },
      { placeId: null, items: [{ title: "Invented lamp", priority: 3 }] },
    ]);
    // Another site's things are on its own list only.
    expect(read.body).not.toContain("other-site");
    const pdf = await c.call("GET", `${url()}.pdf`, "reader");
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-disposition"]).toContain("emergency-plan-and-salvage-list.pdf");
    expect((await c.call("GET", `${url()}.pdf`, "other")).status).toBe(404);
    const made = await c.w.service.emergencyListPdf(
      { organizationId: c.w.a, actor: `user:${c.w.reader}`, siteId: c.w.a1 },
      c.w.a1,
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const text = textOf(Buffer.from(made.value).toString("latin1"));
    for (const words of [
      "Emergency plan and salvage list",
      "Call Ada.",
      "Ada Invented: 555-0100",
      "Invented church hall",
      "Save first: Invented quilt",
      "Hazards: Pins in the hem.",
      "Save second: everything in it",
      "No place recorded",
      "Bank box 12",
      "Likelihood high, effect high",
    ]) {
      expect(text).toContain(words);
    }
  });

  it("go with a deleted record", async () => {
    const id = await c.record(c.w.a1, "Invented mistake");
    await setPriority("cataloger", { recordId: id, priority: 1 });
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      id as RecordId,
      { expectedVersion: 1 },
    );
    expect(gone.ok).toBe(true);
    expect(JSON.stringify((await c.call("GET", url(), "reader")).json.salvage)).not.toContain(
      "mistake",
    );
  });
});
