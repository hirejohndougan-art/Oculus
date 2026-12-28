// The Subjects page tells only of what is public now (S-1310), whatever the
// last background pass stored: through index.php, a real Oculus that counts
// nothing itself (as on shared hosting) and a real database, saved pages
// included. Every value is invented.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { insertIdentifierType, insertTemplateVersion, sql } from "@oculus/db";
import { countsNow, subjectsNow, type SubjectsNow } from "@oculus/db/browse-filters";
import { PublicSubjects } from "./public-subjects.js";
import { hasPhpCurl, makeSavedFront, type SavedFront } from "./saved-front.fixtures.js";
import { INC, field, makeAs, ok, publishAs } from "./staff-api.fixtures.js";
import { clearCardCopies } from "./static-cache.js";

const PAGE = "/archives/subjects";
let f: SavedFront;

/** The host's cron run: counts, and keeps the counts and the index in the database. */
async function pass(): Promise<void> {
  const subjects = new PublicSubjects({
    db: f.w.db,
    sites: [{ origin: "http://127.0.0.1", siteId: f.w.a1, organizationId: f.w.a }],
    mode: "store",
    minGapMs: 0,
    oaiStamps: true,
    searchIndex: true,
  });
  await subjects.settled();
  await subjects.stop();
  clearCardCopies(f.web);
}
async function make(title: string, labels: readonly string[]): Promise<RecordId> {
  const id = await makeAs(f.w, f.w.a, f.w.a1, {
    kind: "object",
    templateKey: "t-subj",
    title,
    fields: { rights: { uri: INC }, subject: labels.map((label) => ({ label })) },
  });
  await publishAs(f.w, f.w.a, id);
  return id as RecordId;
}
const secret = () => make("An invented secret chair", ["Secret chairs", "Boats"]);
async function versionOf(id: string): Promise<number> {
  const [row] = await f.w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
  );
  return row?.version ?? 0;
}
/** What the page says and what a program is told, which must be the same. */
async function told(): Promise<{ list: Record<string, number>; counted: number }> {
  const page = await f.ask(PAGE);
  expect(page.status, page.body).toBe(200);
  // Each letter has a page of its own (S-2920).
  const letters = [...page.body.matchAll(/\?letter=(.)"/g)].map((m) => m[1] ?? "");
  const list: Record<string, number> = {};
  for (const letter of letters) {
    const { body } = await f.ask(`${PAGE}?letter=${letter}`);
    for (const m of body.matchAll(
      /<a\s+href="[^"]*\/subjects\?subject=[^"]*"\s*>([^<]*)<\/a\s*><small\s*>(\d+)/g,
    )) {
      list[m[1] ?? ""] = Number(m[2]);
    }
  }
  const json = await f.ask(PAGE, { accept: "application/json" });
  expect(json.status, json.body).toBe(200);
  const said = JSON.parse(json.body) as {
    subjects: { label: string; records: number }[];
    recordsCounted: number;
  };
  expect(Object.fromEntries(said.subjects.map((s) => [s.label, s.records]))).toEqual(list);
  return { list, counted: said.recordsCounted };
}
const SHOWN = { list: { Boats: 2, Lanterns: 1, "Secret chairs": 1 }, counted: 2 };
const HIDDEN = { list: { Boats: 1, Lanterns: 1 }, counted: 1 };

describe.skipIf(!hasPhpCurl())("the Subjects page (S-1310)", () => {
  beforeAll(async () => {
    f = await makeSavedFront({ counts: true, server: { servingMode: "one-request" } });
    const { w, as } = f;
    const rights = { field: "rights", term: "rights" };
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-subj",
        organizationId: w.a,
        label: "Subject object",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("subject", "controlled_term", { repeatable: true }),
        ],
      }),
    );
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-agent",
        organizationId: w.a,
        label: "Agent",
        appliesTo: ["agent"],
        fields: [field("rights", "rights")],
      }),
    );
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-subj",
        { entries: [rights, { field: "subject", term: "subject" }] },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await w.db.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.a,
          key: "accession_number",
          label: "Accession number",
          uniqueness: "all_time",
        }),
      ),
    );
    await make("An invented lantern", ["Lanterns", "Boats"]);
  }, 180_000);
  afterAll(async () => {
    await f.close();
  });
  beforeEach(() => {
    clearCardCopies(f.web);
  });

  it("leaves out a withdrawn record at once, a saved copy too, and after the pass", async () => {
    const id = await secret();
    await pass();
    expect(await told()).toEqual(SHOWN);
    await f.ask(PAGE);
    const done = await f.staff(
      f.w.root,
      "POST",
      `/api/records/${id}/withdraw`,
      { reason: "Checked." },
      { "if-match": `"v${String(await versionOf(id))}"` },
    );
    expect(done.status, done.body).toBe(200);
    expect(await told()).toEqual(HIDDEN);
    expect((await f.ask(PAGE)).body).not.toContain("Secret");
    await pass();
    expect(await told()).toEqual(HIDDEN);
  });

  it("leaves out one an accession holds back or a protocol restricts, and counts it again when it may show", async () => {
    const { w, as } = f;
    const id = await secret();
    await pass();
    expect(await told()).toEqual(SHOWN);
    const agent = await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "family",
      title: "The invented Quarrington family",
      templateKey: "t-agent",
      fields: {},
    });
    ok(
      await w.service.createAccession(as, {
        number: { type: "accession_number", value: "2026.1" },
        sourceAgent: { recordId: agent, label: "The invented Quarrington family" },
        receivedOn: "2026-03-14",
        method: "gift",
        materials: "Invented letters.",
        deedStatus: "missing",
        records: [{ recordId: id, label: "Invented" }],
      }),
    );
    clearCardCopies(f.web);
    expect(await told()).toEqual(HIDDEN);
    await w.db.execute(sql`DELETE FROM public.accession_records WHERE record_id = ${id}::uuid`);
    clearCardCopies(f.web);
    expect(await told()).toEqual(SHOWN);
    const [protocol] = ok(
      await w.service.saveCulturalProtocol(as, w.a1, null, {
        name: "Invented and closed",
        access: "group",
      }),
    );
    ok(await w.service.setRecordProtocol(as, id, { protocolId: protocol?.id ?? "" }));
    clearCardCopies(f.web);
    expect(await told()).toEqual(HIDDEN);
  });

  it("leaves out a deleted one", async () => {
    const id = await secret();
    await pass();
    expect(await told()).toEqual(SHOWN);
    ok(await f.w.service.withdraw(f.as, id, { expectedVersion: await versionOf(id) }));
    ok(
      await f.w.service.deleteRecord(f.as, id, {
        expectedVersion: await versionOf(id),
        reason: "Checked.",
      }),
    );
    clearCardCopies(f.web);
    expect(await told()).toEqual(HIDDEN);
  });

  it("says it isn't ready, and keeps no copy, when what is public now can't be read", async () => {
    await pass();
    await f.w.db.execute(
      sql`ALTER TABLE public.public_search_documents RENAME COLUMN subjects TO away`,
    );
    try {
      const page = await f.ask(PAGE);
      expect(page.status).toBe(503);
      expect(page.body).not.toContain("Lanterns");
      expect((await f.ask(PAGE)).saved).toBe(false);
      expect((await f.ask(PAGE, { accept: "application/json" })).status).toBe(503);
    } finally {
      await f.w.db.execute(
        sql`ALTER TABLE public.public_search_documents RENAME COLUMN away TO subjects`,
      );
    }
    expect((await told()).list).toEqual(HIDDEN.list);
  });

  it("refuses malformed arguments, and knows nothing of another site's subjects", async () => {
    await expect(subjectsNow(f.w.db, "x", f.w.a1)).rejects.toThrow(TypeError);
    await expect(subjectsNow(f.w.db, f.w.a, f.w.a1, { timeLimitMs: 0 })).rejects.toThrow(TypeError);
    const other = await subjectsNow(f.w.db, f.w.a, f.w.a2);
    expect([other.records, other.gone, other.full, other.subjects.size]).toEqual([
      0,
      false,
      false,
      0,
    ]);
  });
});

describe("counts put right (S-1310)", () => {
  const now = (
    subjects: Record<string, number>,
    records: number,
    more: { gone?: boolean; full?: boolean } = {},
  ): SubjectsNow => ({
    records,
    gone: false,
    full: false,
    ...more,
    subjects: new Map(Object.entries(subjects)),
  });
  const counted = {
    counts: [
      { label: "Boats", uri: "http://example.org/boats", records: 3 },
      { label: "Nets", records: 2 },
      { label: "Secret", records: 1 },
    ],
    recordsCounted: 4,
  };
  const of = (...counts: { label: string; records: number }[]) => ({ counts, recordsCounted: 3 });

  it("come back as they were with nothing gone, one subject under two labels too", () => {
    expect(countsNow(counted, now({ Boats: 2, boats: 1, Nets: 2, Secret: 1 }, 4))).toEqual(counted);
  });
  it("take out what is gone, still in the index or not, most records first again", () => {
    const right = {
      counts: [
        { label: "Nets", records: 2 },
        { label: "Boats", uri: "http://example.org/boats", records: 1 },
      ],
      recordsCounted: 2,
    };
    expect(countsNow(counted, now({ Boats: 1, Nets: 2 }, 2, { gone: true }))).toEqual(right);
    expect(countsNow(counted, now({ Boats: 1, Nets: 2 }, 2))).toEqual(right);
  });
  it("never name a label only a record that is gone has", () => {
    // Three records under one address, two of them (gone) with the label shown.
    expect(countsNow(of({ label: "Boats", records: 3 }), now({ boats: 1 }, 1))).toEqual({
      counts: [],
      recordsCounted: 1,
    });
  });
  it("leave out what the index no longer has, but not what it can't hold", () => {
    const long = { label: "x".repeat(201), records: 1 };
    const boats = { label: "Boats", records: 1 };
    const left = (n: SubjectsNow) => countsNow(of(boats, long), n).counts;
    expect(left(now({}, 3))).toEqual([long]);
    expect(left(now({}, 3, { full: true }))).toEqual([boats, long]);
    expect(left(now({}, 3, { full: true, gone: true }))).toEqual([]);
    expect(left(now({}, 2, { full: true }))).toEqual([]);
  });
});
