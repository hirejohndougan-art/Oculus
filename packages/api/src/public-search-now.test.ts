// Search's and the home page's lists and counts tell only of what is public
// now (S-1270), whatever the last background pass wrote and whatever the
// server keeps in memory: through index.php, a real Oculus kept running and a
// real database, saved pages included. Every value is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import {
  countSearch,
  facetChoices,
  facetsOfSite,
  insertIdentifierType,
  insertTemplateVersion,
  listSitemapDays,
  listSitemapRecords,
  publicTermCountsForStaff,
  searchShownOnSite,
  sql,
  wordsOfSite,
  writeOaiStamps,
  writePublicSearchDocuments,
} from "@oculus/db";
import { notPublicNow } from "@oculus/db/browse-filters";
import { hasPhpCurl, makeSavedFront, type SavedFront } from "./saved-front.fixtures.js";
import { INC, field, makeAs, ok, publishAs } from "./staff-api.fixtures.js";
import { clearCardCopies } from "./static-cache.js";

const LISTS = "/archives/lists";
const OBJECT = "http://purl.org/dc/dcmitype/PhysicalObject";
/** Everything a visitor can be told of the site's values and counts, on every page that tells it. */
const PAGES = [
  LISTS,
  "/archives/search",
  "/archives/search?q=invented",
  "/archives/search?q=invented&view=research",
  "/archives/search?subject=Boats&view=research",
  `/archives/search?type=${encodeURIComponent(OBJECT)}`,
  "/archives/search?q=nothingatallmatches",
  "/archives/search?q=secre",
  "/archives/search/choices?facet=subjects",
  "/archives/search/choices?facet=subjects&q=sec",
  "/archives/search/choices?facet=types",
  "/archives/search/choices?facet=decades",
];

let f: SavedFront;

/** What the background pass writes, from what is public now. */
async function pass(): Promise<void> {
  const { w } = f;
  const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
    baseUrl: "http://127.0.0.1/archives/records/",
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writeOaiStamps(w.db, w.a, w.a1, counted.value.fingerprints);
  await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
}

async function make(draft: Record<string, unknown>): Promise<RecordId> {
  const id = await makeAs(f.w, f.w.a, f.w.a1, {
    kind: "object",
    templateKey: "t-photo",
    ...draft,
    fields: { rights: { uri: INC }, ...(draft.fields as object) },
  });
  await publishAs(f.w, f.w.a, id);
  return id as RecordId;
}
/** A record whose every value is its own, but one it shares with the lantern. */
const secret = () =>
  make({
    title: "Invented secret chair",
    fields: { subjects: ["Secret chairs", "Boats"], made: "1880", place: "Secretville" },
  });

async function versionOf(id: string): Promise<number> {
  const [row] = await f.w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
  );
  return row?.version ?? 0;
}
const bodies = async () => {
  const all: Record<string, string> = {};
  for (const url of PAGES) {
    const r = await f.ask(url);
    expect([url, r.status], r.body).toEqual([url, 200]);
    all[url] = r.body;
  }
  return all;
};
/** No value of the hidden record, and one record counted where there were two. */
async function expectHidden(): Promise<void> {
  const all = await bodies();
  for (const [url, body] of Object.entries(all)) {
    // What was typed is said back, without its last letter; nothing else may be.
    expect([url, /.{0,80}(?:secret|1880).{0,80}/is.exec(body)?.[0]]).toEqual([url, undefined]);
  }
  expect(/>\s*Boats\s*<\/a\s*>\s*(?:<[^>]*>)?\(?\d+/.exec(all[LISTS] ?? "")?.[0]).toMatch(/\(?1$/);
  const now = await notPublicNow(f.w.db, f.w.a, f.w.a1);
  expect(await countSearch(f.w.db, f.w.a, f.w.a1, "invented", { gone: now })).toBe(1);
  // Nor in a sitemap, by the same rule (S-1420).
  expect(await sitemapTitles()).not.toContain("Invented secret chair");
}
/** The titles of what the site's sitemaps list, the same in both. */
async function sitemapTitles(): Promise<string[]> {
  const { records } = await listSitemapDays(f.w.db, f.w.a, f.w.a1);
  const ids = records.map((r) => r.id);
  expect(await listSitemapRecords(f.w.db, f.w.a, f.w.a1)).toEqual(ids);
  const rows = await f.w.db.rows<{ title: string }>(
    sql`SELECT title FROM public.records WHERE id = ANY(${ids}::uuid[])`,
  );
  return rows.map((r) => r.title);
}
async function expectShown(): Promise<void> {
  expect(await sitemapTitles()).toContain("Invented secret chair");
  const all = await bodies();
  for (const [url, value] of [
    [LISTS, "Secret chairs"],
    [LISTS, "1880"],
    ["/archives/search", "1880"],
    ["/archives/search?q=invented", "Secret chairs"],
    ["/archives/search?q=nothingatallmatches", "1880"],
    ["/archives/search/choices?facet=subjects&q=sec", "Secret chairs"],
  ] as const) {
    expect([url, all[url]?.includes(value)]).toEqual([url, true]);
  }
}

describe.skipIf(!hasPhpCurl())("search's and the home page's lists (S-1270)", () => {
  beforeAll(async () => {
    f = await makeSavedFront();
    const { w, as } = f;
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-photo",
        organizationId: w.a,
        label: "Photo",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("subjects", "text", { repeatable: true }),
          field("made", "text"),
          field("place", "text"),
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
    const entries = [
      { field: "rights", term: "rights" },
      { field: "subjects", term: "subject" },
      { field: "made", term: "date" },
      { field: "place", term: "spatial" },
    ];
    ok(await w.service.saveDublinCoreMapping(as, "t-photo", { entries }, { expectedVersion: 0 }));
    ok(
      await w.service.saveDublinCoreMapping(
        as,
        "t-unit",
        { entries: entries.slice(0, 1) },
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
    await make({
      title: "An invented lantern",
      fields: { subjects: ["Boats"], made: "1952", place: "Harbour" },
    });
    const page = {
      id: randomUUID(),
      title: "Lists",
      address: "/lists",
      blocks: [{ type: "facets" }, { type: "decades" }],
    };
    ok(
      await w.service.saveSitePageChanges(as, w.a1, { pages: [page], versions: { [page.id]: 0 } }),
    );
    ok(await w.service.publishSiteDesign(as, w.a1));
  }, 180_000);
  afterAll(async () => {
    await f.close();
  });
  beforeEach(() => {
    clearCardCopies(f.web);
  });

  it("leave out a withdrawn record at once, saved copies and kept answers too, and after the pass", async () => {
    const id = await secret();
    await pass();
    await expectShown();
    // The page is now answered from its copy, and the counts from memory.
    await f.ask(LISTS);
    expect((await f.ask(LISTS)).saved).toBe(true);
    const done = await f.staff(
      f.w.root,
      "POST",
      `/api/records/${id}/withdraw`,
      { reason: "Checked." },
      { "if-match": `"v${String(await versionOf(id))}"` },
    );
    expect(done.status, done.body).toBe(200);
    await expectHidden();
    // The copy made since says the same.
    const copy = await f.ask(LISTS);
    expect(copy.saved).toBe(true);
    expect(/secret|1880/i.test(copy.body)).toBe(false);
    await pass();
    clearCardCopies(f.web);
    await expectHidden();
  });

  it("never use an answer kept from before, when the pass ran before anyone looked again", async () => {
    const id = await secret();
    await pass();
    await expectShown();
    ok(await f.w.service.withdraw(f.as, id, { expectedVersion: await versionOf(id) }));
    await pass();
    clearCardCopies(f.web);
    await expectHidden();
  });

  it("leave out one an accession holds back or a protocol restricts, and count it again when it may show", async () => {
    const { w, as } = f;
    const id = await secret();
    await pass();
    await expectShown();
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
    await expectHidden();
    await w.db.execute(sql`DELETE FROM public.accession_records WHERE record_id = ${id}::uuid`);
    clearCardCopies(f.web);
    await expectShown();
    const [protocol] = ok(
      await w.service.saveCulturalProtocol(as, w.a1, null, {
        name: "Invented and closed",
        access: "group",
      }),
    );
    ok(await w.service.setRecordProtocol(as, id, { protocolId: protocol?.id ?? "" }));
    clearCardCopies(f.web);
    await expectHidden();
  });

  it("leave out a deleted one", async () => {
    const id = await secret();
    await pass();
    await expectShown();
    ok(await f.w.service.withdraw(f.as, id, { expectedVersion: await versionOf(id) }));
    ok(
      await f.w.service.deleteRecord(f.as, id, {
        expectedVersion: await versionOf(id),
        reason: "Checked.",
      }),
    );
    clearCardCopies(f.web);
    await expectHidden();
  });

  it("no longer name a withdrawn collection for what is still shown under it", async () => {
    const { w } = f;
    const unit = (title: string, level: string, parentId?: string) =>
      make({
        kind: "archival_unit",
        level,
        title,
        templateKey: "t-unit",
        ...(parentId === undefined ? {} : { parentId }),
      });
    const fonds = await unit("Secret  Family papers", "fonds");
    await unit("Letters", "file", fonds);
    await pass();
    const all = () => notPublicNow(w.db, w.a, w.a1);
    expect((await facetsOfSite(w.db, w.a, w.a1)).collections?.map((c) => c.value)).toEqual([
      "Secret  Family papers",
    ]);
    const done = await w.service.withdraw(f.as, fonds, { expectedVersion: 2 });
    expect(done.ok, JSON.stringify(done)).toBe(true);
    const gone = await all();
    expect(gone.ids).toContain(fonds);
    expect((await facetsOfSite(w.db, w.a, w.a1, { gone })).collections).toEqual([]);
    expect(
      await searchShownOnSite(w.db, w.a, w.a1, "", {
        filters: { collection: "Secret  Family papers" },
        gone,
        limit: 10,
        offset: 0,
      }),
    ).toEqual([]);
    expect((await wordsOfSite(w.db, w.a, w.a1, { gone })).map((x) => x.value)).not.toContain(
      "secret",
    );
    expect(await facetChoices(w.db, w.a, w.a1, "subjects", "sec", { gone })).toEqual([]);
    await expectHidden();
  });

  it("are left off, and no copy is kept, when what is public now can't be read", async () => {
    await pass();
    await f.w.db.execute(
      sql`ALTER TABLE public.public_search_documents RENAME COLUMN sort_title TO away`,
    );
    try {
      const search = await f.ask("/archives/search?subject=Boats");
      expect(search.status).toBe(200);
      expect(search.body).toContain("An invented lantern");
      expect(search.body).not.toContain("/archives/search?subject=Boats&amp;decade=1950");
      const home = await f.ask(LISTS);
      expect(home.body).not.toContain("Boats");
      expect((await f.ask(LISTS)).saved).toBe(false);
    } finally {
      await f.w.db.execute(
        sql`ALTER TABLE public.public_search_documents RENAME COLUMN away TO sort_title`,
      );
    }
  });
});
