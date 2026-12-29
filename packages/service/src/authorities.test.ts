// The Authorities screen through the service (T-138a, D-293), over a fresh
// database as the writer role: an organization's agents, places and events
// with their link counts and what needs attention, the records that link to
// one, and above all that the lists and counts come only from records the
// person may see (the working site, sites they see whole), and that another
// site's, another organization's or a non-authority record answers like a
// missing one. Every person, site and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { MAX_AUTHORITIES, readAuthorities, recordsWithNames } from "@oculus/db/on-demand";
import {
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { namesToLink } from "./free-text-names.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const role = `oculus_t138a_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 6 }), roles: [role] };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

const field = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

async function catalogOrganization(name: string): Promise<OrganizationId> {
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-authority",
      organizationId: org,
      label: "Authorities",
      appliesTo: ["agent", "place", "event"],
      fields: [field("same_as", "link", { repeatable: true }), field("note", "text")],
    }),
  );
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "Objects",
      appliesTo: ["object"],
      fields: [
        field("creator", "record_link", { recordKinds: ["agent"] }),
        field("subjects", "record_link", { repeatable: true }),
        field("where", "place"),
        field("topics", "controlled_term", { repeatable: true }),
        field("creator_text", "text"),
        field("names_text", "text", { repeatable: true }),
      ],
    }),
  );
  return org;
}

interface World {
  org: OrganizationId;
  s1: SiteId;
  s2: SiteId;
  /** A cataloger on s1; a reader on s2 only. */
  cataloger: UserId;
  reader2: UserId;
  smith: RecordId;
  smithAgain: RecordId;
  unused: RecordId;
  onOtherSite: RecordId;
  depot: RecordId;
  o1: RecordId;
  o2: RecordId;
  o3: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = await catalogOrganization(`Invented Society ${tag}`);
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented site one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented site two ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  const reader2 = await folks.member(org, `reader2-${tag}`);
  await grant(service, root, org, { userId: reader2, role: "read_only", siteId: s2 });
  const make = async (siteId: SiteId, draft: Record<string, unknown>) =>
    ok(await service.createRecord({ organizationId: org, actor: actorOf(root), siteId }, draft))
      .record.id;
  const agent = (title: string, fields: Record<string, unknown> = {}) => ({
    kind: "agent",
    agentType: "person",
    title,
    templateKey: "t-authority",
    fields,
  });
  const smith = await make(
    s1,
    agent("Smith, John", {
      same_as: [
        { url: "https://example.org/a-page-about-him" },
        { url: "http://id.loc.gov/authorities/names/n00000001" },
      ],
    }),
  );
  const smithAgain = await make(s1, agent("Dr. John Smith"));
  const unused = await make(
    s1,
    agent("Doe, Jane", { same_as: [{ url: "https://example.org/x" }] }),
  );
  const onOtherSite = await make(s2, agent("Invented Other-Site Person"));
  const depot = await make(s1, {
    kind: "place",
    title: "Invented Depot",
    templateKey: "t-authority",
    fields: {},
  });
  const object = (title: string, fields: Record<string, unknown>) => ({
    kind: "object",
    title,
    templateKey: "t-object",
    fields,
  });
  const o1 = await make(
    s1,
    object("Invented lantern", {
      creator: { recordId: smith, label: "Smith, John" },
      where: { label: "The depot", recordId: depot },
      topics: [
        { label: "Railroads", vocabulary: "lcsh" },
        {
          label: "Lanterns",
          vocabulary: "lcsh",
          uri: "http://id.loc.gov/authorities/subjects/sh85074470",
        },
      ],
    }),
  );
  const o2 = await make(
    s1,
    object("Invented ledger", {
      creator: { recordId: smith, label: "J. Smith" },
      subjects: [
        { recordId: smithAgain, label: "Dr. John Smith" },
        { recordId: smith, label: "Smith,\u00a0 John" },
      ],
      topics: [
        { label: "Railroads", vocabulary: "lcsh" },
        { label: "Ledgers", vocabulary: "local" },
      ],
    }),
  );
  const o3 = await make(
    s2,
    object("Invented other-site photograph", {
      creator: { recordId: smith, label: "Invented private label on site two" },
      topics: [{ label: "Invented site-two heading", vocabulary: "lcnaf" }],
    }),
  );
  return {
    org,
    s1,
    s2,
    cataloger,
    reader2,
    smith,
    smithAgain,
    unused,
    onOtherSite,
    depot,
    o1,
    o2,
    o3,
  };
}

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
});

describe("listAuthorities", () => {
  it("lists the working site's agents with link counts and what needs attention", async () => {
    await ready();
    const w = await world();
    const list = ok(await service.listAuthorities(at(w.org, w.cataloger, w.s1)));
    expect(list.kind).toBe("agent");
    expect(list.counts).toEqual({ agent: 3, place: 1, event: 0 });
    expect(list.truncated).toBe(false);
    const byId = new Map(list.authorities.map((a) => [a.recordId, a]));
    // Never another site's authority.
    expect(byId.has(w.onOtherSite)).toBe(false);
    expect(list.authorities.map((a) => a.title)).toEqual([
      "Doe, Jane",
      "Dr. John Smith",
      "Smith, John",
    ]);
    const smith = byId.get(w.smith);
    // o1 and o2 (o2 twice, counted once); o3 on site two isn't counted.
    expect(smith?.linkedRecords).toBe(2);
    // "J. Smith" differs; "Smith,<no-break space> John" is the same name once spaces
    // collapse, as core compares them (D-055), whatever the database's locale.
    expect(smith?.staleLabels).toBe(1);
    expect(smith?.hasUri).toBe(true);
    expect(smith?.attention).toEqual(["stale_label", "duplicate"]);
    expect(byId.get(w.smithAgain)?.attention).toEqual(["no_uri", "duplicate"]);
    expect(byId.get(w.smithAgain)?.linkedRecords).toBe(1);
    // A link to a page that isn't an authority file isn't an identifier URI.
    expect(byId.get(w.unused)?.attention).toEqual(["no_uri", "unused"]);
    expect(list.attentionCounts).toEqual({ no_uri: 2, stale_label: 1, duplicate: 2, unused: 1 });
  });

  it("filters, searches, pages and lists places linked from place values", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const unused = ok(await service.listAuthorities(c, { attention: "unused" }));
    expect(unused.authorities.map((a) => a.recordId)).toEqual([w.unused]);
    const smiths = ok(await service.listAuthorities(c, { query: "jo SMI" }));
    expect(smiths.authorities.map((a) => a.recordId)).toEqual([w.smithAgain, w.smith]);
    expect(ok(await service.listAuthorities(c, { query: "zebra" })).authorities).toEqual([]);
    const first = ok(await service.listAuthorities(c, { limit: 2 }));
    expect(first.authorities).toHaveLength(2);
    expect(first.next).toBe("2");
    const second = ok(await service.listAuthorities(c, { limit: 2, after: first.next }));
    expect(second.authorities.map((a) => a.recordId)).toEqual([w.smith]);
    expect(second.next).toBeUndefined();
    const places = ok(await service.listAuthorities(c, { kind: "place" }));
    expect(places.authorities.map((a) => [a.recordId, a.linkedRecords, a.staleLabels])).toEqual([
      [w.depot, 1, 1],
    ]);
  });

  it("refuses bad options with nothing read", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    expect(codes(await service.listAuthorities(c, { kind: "object" }))).toEqual(["invalid_kind"]);
    expect(codes(await service.listAuthorities(c, { attention: "all" }))).toEqual([
      "invalid_attention",
    ]);
    expect(codes(await service.listAuthorities(c, { query: " " }))).toEqual(["invalid_query"]);
    expect(codes(await service.listAuthorities(c, { limit: 0 }))).toEqual(["invalid_limit"]);
    expect(codes(await service.listAuthorities(c, { after: "-1" }))).toEqual(["invalid_after"]);
    expect(codes(await service.listAuthorities(c, { sort: "title" }))).toEqual(["invalid_options"]);
  });

  it("shows a reader of another site nothing of this one", async () => {
    await ready();
    const w = await world();
    // Site one, which they don't work on, answers like a missing site.
    expect(codes(await service.listAuthorities(at(w.org, w.reader2, w.s1)))).toEqual([
      "unknown_site",
    ]);
    // On their own site: only its authority, and only its records' links.
    const two = ok(await service.listAuthorities(at(w.org, w.reader2, w.s2)));
    expect(two.authorities.map((a) => [a.recordId, a.linkedRecords])).toEqual([[w.onOtherSite, 0]]);
    expect(two.counts).toEqual({ agent: 1, place: 0, event: 0 });
    expect(JSON.stringify(two)).not.toContain("Smith");
  });

  it("never lists another organization's authorities or counts its links", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const list = ok(await service.listAuthorities(at(w.org, w.cataloger, w.s1)));
    const ids = list.authorities.map((a) => a.recordId);
    expect(ids).not.toContain(other.smith);
    expect(list.authorities.find((a) => a.recordId === w.smith)?.linkedRecords).toBe(2);
    // The other organization's cataloger can't name this one's site.
    expect(codes(await service.listAuthorities(at(other.org, other.cataloger, w.s1)))).toEqual([
      "unknown_site",
    ]);
  });
});

describe("authorityUses", () => {
  it("lists the records on the site that link to an authority, with their fields and labels", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const uses = ok(await service.authorityUses(c, w.smith));
    expect(uses.authority.recordId).toBe(w.smith);
    expect(uses.authority.linkedRecords).toBe(2);
    expect(uses.records.map((r) => [r.recordId, r.fields, r.labels])).toEqual([
      [w.o1, ["creator"], ["Smith, John"]],
      [w.o2, ["creator", "subjects"], ["J. Smith", "Smith,\u00a0 John"]],
    ]);
    expect(JSON.stringify(uses)).not.toContain("Invented private label on site two");
    const page = ok(await service.authorityUses(c, w.smith, { limit: 1 }));
    expect(page.records.map((r) => r.recordId)).toEqual([w.o1]);
    expect(page.next).toBe("1");
    const place = ok(await service.authorityUses(c, w.depot));
    expect(place.records.map((r) => [r.recordId, r.fields])).toEqual([[w.o1, ["where"]]]);
    expect(ok(await service.authorityUses(c, w.unused)).records).toEqual([]);
  });

  it("answers like a missing record for anything the person can't open here", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const missing = codes(await service.authorityUses(c, newRecordId()));
    expect(missing).toEqual(["unknown_record"]);
    // An item record isn't an authority; another site's authority; another
    // organization's authority; not an ID at all: all alike.
    expect(codes(await service.authorityUses(c, w.o1))).toEqual(missing);
    expect(codes(await service.authorityUses(c, w.onOtherSite))).toEqual(missing);
    expect(codes(await service.authorityUses(c, other.smith))).toEqual(missing);
    expect(codes(await service.authorityUses(c, "../x"))).toEqual(missing);
    // The site-two reader can't open site one's authority from their own site.
    expect(codes(await service.authorityUses(at(w.org, w.reader2, w.s2), w.smith))).toEqual(
      missing,
    );
  });
});

describe("relationships on an authority's page (T-138c2, D-297)", () => {
  it("lists both sides, named from this agent's side, only agents on sites the person sees", async () => {
    await ready();
    const w = await world();
    const rel = (key: string) =>
      field(key, "record_link", { repeatable: true, recordKinds: ["agent"] });
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-agent",
        organizationId: w.org,
        label: "People",
        appliesTo: ["agent"],
        fields: [rel("parents"), rel("children"), rel("spouses"), rel("member_of"), rel("members")],
      }),
    );
    const root = folks.root;
    const make = async (siteId: SiteId, title: string, fields: Record<string, unknown> = {}) =>
      ok(
        await service.createRecord(
          { organizationId: w.org, actor: actorOf(root), siteId },
          { kind: "agent", agentType: "person", title, templateKey: "t-agent", fields },
        ),
      ).record.id;
    const child = await make(w.s1, "Example, Ann");
    const secret = await make(w.s2, "Invented site-two spouse");
    const parent = await make(w.s1, "Example, Jane", {
      children: [{ recordId: child, label: "Ann" }],
      spouses: [{ recordId: secret, label: "Private spouse label" }],
    });
    // A site-two agent claims to be a member of the child: not seen from site one.
    await make(w.s2, "Invented site-two club", { members: [{ recordId: child, label: "x" }] });
    const c = at(w.org, w.cataloger, w.s1);
    const childPage = ok(await service.authorityUses(c, child));
    expect(childPage.relations?.list.map((r) => [r.label, r.otherTitle, r.recordedOn])).toEqual([
      ["Parent", "Example, Jane", "other"],
    ]);
    const parentPage = ok(await service.authorityUses(c, parent));
    expect(parentPage.relations?.list.map((r) => [r.label, r.otherTitle])).toEqual([
      ["Child", "Example, Ann"],
    ]);
    expect(JSON.stringify(parentPage)).not.toMatch(/site-two|Private spouse label/);
    // Places and events have none.
    expect(ok(await service.authorityUses(c, w.depot)).relations).toBeUndefined();
    // A record with no relationship fields lists none.
    expect(ok(await service.authorityUses(c, w.smith)).relations?.list).toEqual([]);
  });
});

describe("dataCleaning (T-138e1)", () => {
  it("lists the site's LC terms with no URI, grouped, and nothing of another site", async () => {
    await ready();
    const w = await world();
    const terms = ok(await service.dataCleaning(at(w.org, w.cataloger, w.s1)));
    expect(terms.report).toBe("terms");
    expect(terms.total).toBe(1);
    expect(terms.entries).toEqual([
      {
        vocabulary: "lcsh",
        label: "Railroads",
        uses: 2,
        records: 2,
        sampleRecordId: w.o1,
        sampleTitle: "Invented lantern",
      },
    ]);
    const two = ok(await service.dataCleaning(at(w.org, w.reader2, w.s2), { report: "terms" }));
    expect(two.entries.map((t) => t.label)).toEqual(["Invented site-two heading"]);
  });

  it("lists link labels that differ, only where both records are on the site", async () => {
    await ready();
    const w = await world();
    const labels = ok(
      await service.dataCleaning(at(w.org, w.cataloger, w.s1), { report: "labels" }),
    );
    if (labels.report !== "labels") throw new Error("not the labels report");
    expect(labels.entries.map((l) => [l.recordId, l.field, l.label, l.linkedRecordId])).toEqual([
      [w.o1, "where", "The depot", w.depot],
      [w.o2, "creator", "J. Smith", w.smith],
    ]);
    expect(JSON.stringify(labels)).not.toContain("Invented private label on site two");
    // Site two's link names a site-one record: never listed there, nor its name.
    const two = ok(await service.dataCleaning(at(w.org, w.reader2, w.s2), { report: "labels" }));
    expect(two.entries).toEqual([]);
    expect(JSON.stringify(two)).not.toContain("Smith");
    const page = ok(
      await service.dataCleaning(at(w.org, w.cataloger, w.s1), { report: "labels", limit: 1 }),
    );
    expect(page.entries).toHaveLength(1);
    expect(page.next).toBe(1);
  });

  it("refuses bad options, and a site the person doesn't work on", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    expect(codes(await service.dataCleaning(c, { report: "all" }))).toEqual(["invalid_report"]);
    expect(codes(await service.dataCleaning(c, { other: 1 }))).toEqual(["invalid_options"]);
    expect(codes(await service.dataCleaning(c, { after: "20000" }))).toEqual(["invalid_after"]);
    expect(codes(await service.dataCleaning(at(w.org, w.reader2, w.s1)))).toEqual(["unknown_site"]);
  });
});

describe("nameGroups (T-138e2)", () => {
  it("groups names typed as text by likely match, with authorities of the same name", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    const make = async (siteId: SiteId, title: string, fields: Record<string, unknown>) =>
      ok(
        await service.createRecord(
          { ...root, siteId },
          { kind: "object", title, templateKey: "t-object", fields },
        ),
      ).record.id;
    const a = await make(w.s1, "Invented letter A", { creator_text: "Smith, John" });
    const b = await make(w.s1, "Invented letter B", {
      names_text: ["Dr. John Smith", "Doe, Jane", "John Smith"],
    });
    const c = await make(w.s1, "Invented letter C", { creator_text: "Jane Doe" });
    // Already linked: left out unless asked for all.
    await make(w.s1, "Invented letter D", {
      creator_text: "John Smith",
      creator: { recordId: w.smith, label: "Smith, John" },
    });
    // Another site's record is never read here.
    await make(w.s2, "Invented letter E", { creator_text: "Invented Site-Two Name" });
    const c1 = at(w.org, w.cataloger, w.s1);
    const opts = { templateKey: "t-object", textField: "creator_text", linkField: "creator" };
    const groups = ok(await service.nameGroups(c1, opts));
    expect(groups.linkKinds).toEqual(["agent"]);
    expect(groups.truncated).toBe(false);
    expect(
      groups.groups.map((g) => [g.key, g.recordCount, g.records.map((r) => r.recordId)]),
    ).toEqual([
      ["doe jane", 1, [c]],
      ["john smith", 1, [a]],
    ]);
    const smith = groups.groups.find((g) => g.key === "john smith");
    expect(smith?.suggestions.map((x) => x.recordId).sort()).toEqual(
      [w.smith, w.smithAgain].sort(),
    );
    expect(JSON.stringify(groups)).not.toContain("Invented Site-Two Name");
    const all = ok(await service.nameGroups(c1, { ...opts, onlyUnlinked: false }));
    expect(all.groups.find((g) => g.key === "john smith")?.recordCount).toBe(2);
    // A repeatable text field: each name counts once per record.
    const listed = ok(await service.nameGroups(c1, { ...opts, textField: "names_text" }));
    expect(listed.groups.map((g) => [g.key, g.names.map((n) => n.name), g.recordCount])).toEqual([
      ["doe jane", ["Doe, Jane"], 1],
      ["john smith", ["Dr. John Smith"], 1],
    ]);
    expect(listed.groups[0]?.records[0]?.recordId).toBe(b);
    // A list link field: a name is done once a link's label has its name key,
    // and the record's other names still show.
    const f = await make(w.s1, "Invented letter F", {
      names_text: ["Doe, Jane", "John Smith"],
      subjects: [{ recordId: w.smith, label: "Smith, John" }],
    });
    const inList = ok(
      await service.nameGroups(c1, { ...opts, textField: "names_text", linkField: "subjects" }),
    );
    const doe = inList.groups.find((g) => g.key === "doe jane");
    const smithInList = inList.groups.find((g) => g.key === "john smith");
    expect(doe?.records.map((r) => r.recordId)).toEqual([b, f]);
    expect(smithInList?.records.map((r) => r.recordId)).toEqual([b]);
    // Linked to an authority whose name has more words: done all the same.
    const g = await make(w.s1, "Invented letter G", {
      names_text: ["Ada Teller"],
      subjects: [{ recordId: w.unused, label: "Teller, Ada, 1850-1920" }],
    });
    const again = ok(
      await service.nameGroups(c1, { ...opts, textField: "names_text", linkField: "subjects" }),
    );
    expect(JSON.stringify(again)).not.toContain(g);
  });

  it("S-276: reads on past records already done, pairs a link spelled otherwise, leaves out waiting changes", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    const make = async (title: string, fields: Record<string, unknown>) =>
      ok(
        await service.createRecord(root, {
          kind: "object",
          title,
          templateKey: "t-object",
          fields,
        }),
      ).record.id;
    // A name linked to an authority spelled otherwise: one link no name matched
    // explains one name, so the record is done.
    const typo = await make("Invented letter T1", {
      names_text: ["Ada Teler"],
      subjects: [{ recordId: w.unused, label: "Teller, Ada" }],
    });
    // Two names and one such link: which is done can't be told, so both show.
    const two = await make("Invented letter T2", {
      names_text: ["Ada Teler", "Bob Invented-Brown"],
      subjects: [{ recordId: w.unused, label: "Teller, Ada" }],
    });
    // A name of punctuation and honorifics only never shows, nor holds a place.
    const marks = await make("Invented letter T3", { names_text: ["?!", "Dr."] });
    // A record whose change waits for review: left out and counted.
    const waiting = await make("Invented letter T4", { names_text: ["Cora Invented-Waits"] });
    await s.owner.execute(sql`
      INSERT INTO public.pending_record_changes
        (organization_id, id, record_id, base_version, request, proposed_by)
      VALUES (${w.org}::uuid, ${newRecordId()}::uuid, ${waiting}::uuid, 1,
              '{"draft": {}, "options": {}}'::jsonb, ${w.cataloger}::uuid)`);
    const c1 = at(w.org, w.cataloger, w.s1);
    const opts = { templateKey: "t-object", textField: "names_text", linkField: "subjects" };
    const groups = ok(await service.nameGroups(c1, opts));
    const shown = groups.groups.flatMap((g) => g.records.map((r) => r.recordId));
    expect(shown).not.toContain(typo);
    expect(shown).not.toContain(marks);
    expect(shown).not.toContain(waiting);
    expect(shown.filter((id) => id === two)).toHaveLength(2);
    expect(groups.waitingForReview).toBe(1);
    // Asked for all: every name, the waiting record's too, and nothing counted.
    const all = ok(await service.nameGroups(c1, { ...opts, onlyUnlinked: false }));
    const allShown = all.groups.flatMap((g) => g.records.map((r) => r.recordId));
    expect(allShown).toContain(typo);
    expect(allShown).toContain(waiting);
    expect(allShown).not.toContain(marks);
    expect(all.waitingForReview).toBe(0);
    // The database reads on in record ID order from where the last chunk ended.
    const sites = [w.s1];
    const first = await recordsWithNames(
      s.writer,
      w.org,
      sites,
      "t-object",
      "names_text",
      "subjects",
      {
        limit: 2,
      },
    );
    expect(first.records).toHaveLength(2);
    expect(first.more).toBe(true);
    const rest = await recordsWithNames(
      s.writer,
      w.org,
      sites,
      "t-object",
      "names_text",
      "subjects",
      {
        after: first.last,
        limit: 100,
      },
    );
    expect(rest.more).toBe(false);
    const ids = [...first.records, ...rest.records].map((r) => r.recordId);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids)).toEqual(new Set([typo, two, marks, waiting]));
    expect(
      rest.records.concat(first.records).find((r) => r.recordId === waiting)?.pendingChange,
    ).toBe(true);
  });

  it("S-276: namesToLink, without a database", () => {
    const rec = (names: string[], links: [string, string][]) => ({
      names,
      linked: links.map(([id]) => id),
      linkedLabels: links.map(([, label]) => label),
    });
    const keys = (r: ReturnType<typeof rec>, only = true, repeatable = true) =>
      namesToLink(r, only, repeatable).map((n) => n.key);
    expect(keys(rec(["John Smith", "Smith, John", "?!"], []))).toEqual(["john smith"]);
    expect(keys(rec(["Ada Teler"], [["x", "Teller, Ada"]]))).toEqual([]);
    expect(keys(rec(["Ada Teler", "Bob Brown"], [["x", "Teller, Ada"]]))).toEqual([
      "ada teler",
      "bob brown",
    ]);
    // A matched link explains only its own name; another link the rest.
    expect(
      keys(
        rec(
          ["Ada Teller", "Bob Brwn"],
          [
            ["x", "Teller, Ada"],
            ["y", "Brown, Bob"],
          ],
        ),
      ),
    ).toEqual([]);
    // A link without a label matches no name but still explains one.
    expect(keys(rec(["Ada Teler"], [["x", ""]]))).toEqual([]);
    expect(keys(rec(["Ada Teler"], [["x", "Teller, Ada"]]), false)).toEqual(["ada teler"]);
    expect(keys(rec(["Ada Teler"], [["x", "Teller, Ada"]]), true, false)).toEqual(["ada teler"]);
  });

  it("refuses a template, field or option it can't use", async () => {
    await ready();
    const w = await world();
    const c1 = at(w.org, w.cataloger, w.s1);
    const opts = { templateKey: "t-object", textField: "creator_text", linkField: "creator" };
    expect(codes(await service.nameGroups(c1, { ...opts, templateKey: "t-none" }))).toEqual([
      "unknown_template",
    ]);
    expect(codes(await service.nameGroups(c1, { ...opts, textField: "creator" }))).toEqual([
      "invalid_field",
    ]);
    expect(codes(await service.nameGroups(c1, { ...opts, linkField: "creator_text" }))).toEqual([
      "invalid_field",
    ]);
    expect(codes(await service.nameGroups(c1, { ...opts, linkField: "where" }))).toEqual([
      "invalid_field",
    ]);
    expect(codes(await service.nameGroups(c1, { ...opts, onlyUnlinked: "yes" }))).toEqual([
      "invalid_option",
    ]);
    expect(codes(await service.nameGroups(c1, { templateKey: "t-object" }))).toEqual([
      "invalid_field",
    ]);
    expect(codes(await service.nameGroups(at(w.org, w.reader2, w.s1), opts))).toEqual([
      "unknown_site",
    ]);
  });
});

describe("merging authorities (T-138d1, D-315)", () => {
  it("moves every link to the kept record, keeps the names, and can be undone", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    const kept = await read(w.smith);
    const gone = await read(w.smithAgain);
    const before = await read(w.o2);
    const c = at(w.org, w.cataloger, w.s1);
    const merge = ok(
      await service.mergeAuthorities(c, {
        keptId: w.smith,
        mergedId: w.smithAgain,
        keptVersion: kept.version,
        mergedVersion: gone.version,
      }),
    );
    expect(merge).toMatchObject({ keptId: w.smith, mergedId: w.smithAgain, moved: 1 });
    const after = await read(w.o2);
    expect(after.version).toBe(before.version + 1);
    expect(JSON.stringify(after.record.fields)).not.toContain(w.smithAgain);
    // The label stays as it was typed.
    expect(after.record.fields.subjects).toEqual(
      (before.record.fields.subjects as { recordId: string; label: string }[]).map((v) => ({
        ...v,
        recordId: w.smith,
      })),
    );
    // Nothing links to the merged record now, so it can be deleted.
    const none = await service.authorityUses(c, w.smithAgain);
    expect(ok(none).records).toEqual([]);
    // Undo: every record back as it was, as a new version.
    const undone = ok(await service.undoAuthorityMerge(c, merge.mergeId));
    expect(undone.undone).toBe(true);
    const back = await read(w.o2);
    expect(back.version).toBe(after.version + 1);
    expect(back.record.fields).toEqual(before.record.fields);
    expect(codes(await service.undoAuthorityMerge(c, merge.mergeId))).toEqual(["already_undone"]);
  });

  it("merges two names one record holds both of, or that link to each other (S-1670)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    // The same person twice on one item, by one name.
    const { record: photo } = ok(
      await service.createRecord(root, {
        kind: "object",
        title: "Invented photograph of the two",
        templateKey: "t-object",
        fields: {
          subjects: [
            { recordId: w.smithAgain, label: "Smith, John" },
            { recordId: w.depot, label: "Invented Depot" },
            { recordId: w.smith, label: "Smith, John" },
          ],
        },
      }),
    );
    // The kept person's only related record is the one merged into it.
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-related",
        organizationId: w.org,
        label: "Related people",
        appliesTo: ["agent"],
        fields: [
          field("related", "record_link", { repeatable: true, recordKinds: ["agent"] }),
          field("variant_names", "text"),
        ],
      }),
    );
    const { record: kept } = ok(
      await service.createRecord(root, {
        kind: "agent",
        agentType: "person",
        title: "Invented Kept Person",
        templateKey: "t-related",
        fields: { related: [{ recordId: w.smith, label: "Smith, John" }] },
      }),
    );
    const c = at(w.org, w.cataloger, w.s1);
    const merge = ok(
      await service.mergeAuthorities(c, {
        keptId: w.smith,
        mergedId: w.smithAgain,
        keptVersion: 1,
        mergedVersion: 1,
      }),
    );
    expect((await read(photo.id)).record.fields.subjects).toEqual([
      { recordId: w.depot, label: "Invented Depot" },
      { recordId: w.smith, label: "Smith, John" },
    ]);
    ok(await service.undoAuthorityMerge(c, merge.mergeId));
    expect((await read(photo.id)).record.fields).toEqual(photo.fields);

    // Into the kept person, whose list of related people is then empty: left out.
    ok(
      await service.mergeAuthorities(root, {
        keptId: kept.id,
        mergedId: w.smith,
        keptVersion: 1,
        mergedVersion: (await read(w.smith)).version,
      }),
    );
    // A single "variant name" field isn't a list of names, so none is added.
    expect((await read(kept.id)).record.fields).toEqual({});
  });

  it("notes the merge on the organization's own day, not the server's (S-1437)", async () => {
    await ready();
    const w = await world();
    // Whatever the time now, one of these zones is on another day than UTC.
    const zone = new Date().getUTCHours() >= 10 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago";
    await s.owner.execute(
      sql`UPDATE public.organizations SET time_zone = ${zone} WHERE id = ${w.org}::uuid`,
    );
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-kept",
        organizationId: w.org,
        label: "Kept notes",
        appliesTo: ["agent"],
        fields: [field("maintenance_notes", "long_text", { visibility: "staff" })],
      }),
    );
    const c = at(w.org, w.cataloger, w.s1);
    const make = async (title: string) =>
      ok(
        await service.createRecord(c, {
          kind: "agent",
          agentType: "person",
          title,
          templateKey: "t-kept",
          fields: {},
        }),
      ).record.id;
    const keptId = await make("Invented Ada");
    const mergedId = await make("Invented Ada again");
    ok(await service.mergeAuthorities(c, { keptId, mergedId, keptVersion: 1, mergedVersion: 1 }));
    const [day] = await s.owner.rows<{ day: string }>(
      sql`SELECT public.organization_local_day(${w.org}::uuid) AS day`,
    );
    expect(ok(await service.readRecord(c, mergedId)).record.fields.maintenance_notes).toBe(
      `Merged into Invented Ada (${keptId}) on ${String(day?.day)}.`,
    );
  });

  it("refuses while an exhibition names the merged record as a curator (S-275)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    const c = at(w.org, w.cataloger, w.s1);
    const exhibition = {
      number: "EX-S275",
      title: "Invented harbor days",
      type: "temporary",
      status: "planned",
      opensOn: "2026-03-01",
      closesOn: "2026-06-30",
      curatorIds: [w.smithAgain],
      objects: [{ recordId: w.o1 }],
    };
    const made = ok(await service.saveExhibition(c, null, exhibition, { expectedVersion: 0 }));
    const o2 = await read(w.o2);
    const ask = async () =>
      service.mergeAuthorities(c, {
        keptId: w.smith,
        mergedId: w.smithAgain,
        keptVersion: (await read(w.smith)).version,
        mergedVersion: (await read(w.smithAgain)).version,
      });
    const refused = await ask();
    expect(codes(refused)).toEqual(["exhibition_curator"]);
    for (const told of ["Invented harbor days", "EX-S275", made.exhibition.id]) {
      expect(JSON.stringify(refused)).not.toContain(told);
    }
    // All or nothing: the record linking to it is as it was.
    expect((await read(w.o2)).version).toBe(o2.version);
    // Once the exhibition names the kept record instead, the merge goes ahead.
    ok(
      await service.saveExhibition(
        c,
        made.exhibition.id,
        { ...exhibition, curatorIds: [w.smith] },
        { expectedVersion: made.version },
      ),
    );
    expect(ok(await ask())).toMatchObject({ keptId: w.smith, mergedId: w.smithAgain });
  });

  it("refuses, naming nothing, while another table names the merged record by ID (S-341)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    const c = at(w.org, w.cataloger, w.s1);
    const o2 = await read(w.o2);
    const ask = async () =>
      service.mergeAuthorities(c, {
        keptId: w.smith,
        mergedId: w.smithAgain,
        keptVersion: (await read(w.smith)).version,
        mergedVersion: (await read(w.smithAgain)).version,
      });
    // A collection event names who did the work, for good.
    const event = ok(
      await service.addCollectionEvent(root, {
        recordId: w.o1,
        type: "processed",
        on: "2026-12-01",
        agentId: w.smithAgain,
        note: "Invented S-341 note",
      }),
    );
    const refused = await ask();
    expect(codes(refused)).toEqual(["named_by_id"]);
    for (const told of ["Invented S-341 note", event.event.id, "collection event names"]) {
      expect(JSON.stringify(refused)).not.toContain(told);
    }
    // All or nothing: the record linking to it is as it was.
    expect((await read(w.o2)).version).toBe(o2.version);
  });

  it("merges once rights, copy requests and copies name the kept record instead (S-1951)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root, w.s1);
    const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-scan",
        organizationId: w.org,
        label: "Scans",
        appliesTo: ["digital_asset"],
        fields: [field("note", "text")],
      }),
    );
    const scan = ok(
      await service.createRecord(root, {
        kind: "digital_asset",
        title: "Invented scan",
        templateKey: "t-scan",
        mediaType: "image/tiff",
        represents: w.o1,
        fields: {},
      }),
    ).record.id;
    const ask = async () => {
      const read = async (id: RecordId) => ok(await service.readRecord(root, id)).version;
      return service.mergeAuthorities(root, {
        keptId: w.smith,
        mergedId: w.smithAgain,
        keptVersion: await read(w.smith),
        mergedVersion: await read(w.smithAgain),
      });
    };
    const request = (requesterId: RecordId) => ({
      requester: "Invented Smith",
      requesterId,
      purpose: "publication",
      askedOn: today,
      items: [{ recordId: w.o1, what: "" }],
    });
    const right = (partyId: RecordId) => ({
      kind: "right",
      type: "copyright",
      party: "Invented Smith",
      partyId,
      objects: [w.o1],
    });
    // Each names it, so each refuses; once each is changed as the refusal says, none does.
    const asked = ok(await service.addReproductionRequest(root, w.s1, request(w.smithAgain)));
    expect(codes(await ask())).toEqual(["named_by_id"]);
    ok(await service.changeReproductionRequest(root, asked.id, request(w.smith), 1));
    const held = ok(await service.addRightsRecord(root, w.s1, right(w.smithAgain)));
    expect(codes(await ask())).toEqual(["named_by_id"]);
    ok(await service.changeRightsRecord(root, held.id, right(w.smith), 1));
    ok(await service.saveReproduction(root, scan, { makerId: w.smithAgain }, 0));
    const refused = await ask();
    expect(codes(refused)).toEqual(["named_by_id"]);
    expect(JSON.stringify(refused)).toContain("request for copies");
    ok(await service.saveReproduction(root, scan, { makerId: w.smith }, 1));
    expect(ok(await ask())).toMatchObject({ keptId: w.smith, moved: 1 });
  });

  it("refuses, naming nothing, when a record the person can't change links to it (S-241)", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    const c = at(w.org, w.cataloger, w.s1);
    const kept = await read(w.smithAgain);
    const gone = await read(w.smith);
    const o3 = await read(w.o3);
    const r = await service.mergeAuthorities(c, {
      keptId: w.smithAgain,
      mergedId: w.smith,
      keptVersion: kept.version,
      mergedVersion: gone.version,
    });
    expect(codes(r)).toEqual(["links_you_cannot_change"]);
    expect(JSON.stringify(r)).not.toMatch(/site two|photograph|o3/i);
    // All or nothing: no record changed.
    expect((await read(w.o1)).version).toBe(1);
    expect((await read(w.o3)).version).toBe(o3.version);
  });

  it("refuses stale versions, two kinds, itself, and undo after a later change", async () => {
    await ready();
    const w = await world();
    const root = at(w.org, folks.root);
    const read = async (id: RecordId) => ok(await service.readRecord(root, id));
    const c = at(w.org, w.cataloger, w.s1);
    const kept = await read(w.smith);
    const gone = await read(w.smithAgain);
    const base = { keptId: w.smith, mergedId: w.smithAgain };
    expect(
      codes(
        await service.mergeAuthorities(c, {
          ...base,
          keptVersion: kept.version + 1,
          mergedVersion: gone.version,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.mergeAuthorities(c, {
          keptId: w.smith,
          mergedId: w.depot,
          keptVersion: kept.version,
          mergedVersion: 1,
        }),
      ),
    ).toEqual(["not_same_kind"]);
    expect(
      codes(
        await service.mergeAuthorities(c, {
          keptId: w.smith,
          mergedId: w.smith,
          keptVersion: 1,
          mergedVersion: 1,
        }),
      ),
    ).toEqual(["same_record"]);
    expect(
      codes(
        await service.mergeAuthorities(c, { ...base, keptVersion: 1, mergedVersion: 1, other: 1 }),
      ),
    ).toEqual(["unknown_property"]);
    const merge = ok(
      await service.mergeAuthorities(c, {
        ...base,
        keptVersion: kept.version,
        mergedVersion: gone.version,
      }),
    );
    // A later edit of a changed record: the merge can't be undone any more.
    const o2 = await read(w.o2);
    ok(
      await service.updateRecord(
        c,
        w.o2,
        { ...o2.record, title: "Invented ledger, renamed" },
        {
          expectedVersion: o2.version,
        },
      ),
    );
    expect(codes(await service.undoAuthorityMerge(c, merge.mergeId))).toEqual(["changed_since"]);
    // A reader can't merge or undo.
    const reader = at(w.org, w.reader2, w.s2);
    expect(codes(await service.undoAuthorityMerge(reader, merge.mergeId))).toEqual([
      "unknown_merge",
    ]);
    expect(codes(await service.undoAuthorityMerge(c, "not-a-merge"))).toEqual(["unknown_merge"]);
  });
});

describe("the name search in SQL (S-241)", () => {
  it("finds titles whose words begin with every word, accents and case aside, on the sites given", async () => {
    await ready();
    const w = await world();
    const root = folks.root;
    const make = async (siteId: SiteId, title: string) =>
      ok(
        await service.createRecord(
          { organizationId: w.org, actor: actorOf(root), siteId },
          { kind: "agent", agentType: "person", title, templateKey: "t-authority", fields: {} },
        ),
      ).record.id;
    const jose = await make(w.s1, "PÉREZ, José María");
    await make(w.s1, "Pereira, Ana");
    await make(w.s2, "Pérez, José (site two)");
    const read = (words: string[]) =>
      readAuthorities(s.writer, w.org, "agent", [w.s1], words).then((r) =>
        r.authorities.map((a) => a.recordId),
      );
    expect(await read(["jose", "perez"])).toEqual([jose]);
    expect(await read(["per", "mar"])).toEqual([jose]);
    expect(await read(["ose"])).toEqual([]);
    await expect(read(["a b"])).rejects.toThrow(TypeError);
    await expect(read(["josé"])).rejects.toThrow(TypeError);
    await expect(read(["x%"])).rejects.toThrow(TypeError);
  });
});

describe("past the most authorities read at once (S-1954)", () => {
  it("opens the page of one that search finds there", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    await s.owner.transaction(async (tx) => {
      const made = await tx.rows<{ id: string }>(sql`
        INSERT INTO public.records (id, organization_id, site_id, kind, title, workflow_state,
          template_key, fields, agent_type, version, created_at, updated_at)
        SELECT gen_random_uuid(), r.organization_id, r.site_id, r.kind, 'Aardvark ' || n,
          r.workflow_state, r.template_key, '{}'::jsonb, r.agent_type, 1, r.created_at, r.updated_at
        FROM public.records r, generate_series(1, ${MAX_AUTHORITIES}::integer) AS n
        WHERE r.id = ${w.smith}::uuid
        RETURNING id::text AS id`);
      await tx.execute(sql`
        INSERT INTO public.record_versions (organization_id, record_id, version, record, actor)
        SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql'
        FROM public.records r WHERE id = ANY (${made.map((m) => m.id)}::uuid[])`);
    });
    const slow = createService(s.writer, { searchTimeoutMs: 30_000 });
    const found = ok(await slow.listAuthorities(c, { query: "smith john" }));
    expect(found.authorities.map((a) => a.recordId).sort()).toEqual([w.smith, w.smithAgain].sort());
    const smith = ok(await slow.authorityUses(c, w.smith));
    expect(smith.authority).toEqual(found.authorities.find((a) => a.recordId === w.smith));
    expect(smith.records.map((r) => r.recordId).sort()).toEqual([w.o1, w.o2].sort());
    // One whose name has no word the search in SQL takes opens too.
    const other = ok(
      await service.createRecord(at(w.org, folks.root, w.s1), {
        kind: "agent",
        agentType: "person",
        title: "Чехов",
        templateKey: "t-authority",
        fields: {},
      }),
    ).record.id;
    expect(ok(await slow.authorityUses(c, other)).authority.title).toBe("Чехов");
    expect(codes(await slow.authorityUses(c, w.onOtherSite))).toEqual(["unknown_record"]);
  }, 120_000);
});

describe("sheetMatches (T-116 part: names in a spreadsheet's columns)", () => {
  it("matches terms, places and record links on the working site, and never another site's", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    const got = ok(
      await service.sheetMatches(c, [
        {
          field: "topics",
          kind: "controlled_term",
          vocabularies: ["lcsh"],
          texts: ["LANTERNS", "railroads", "Ledgers", "Invented site-two heading", "Nothing"],
        },
        { field: "where", kind: "place", texts: ["the  depot", "Invented Depot", "Nowhere"] },
        {
          field: "creator",
          kind: "record_link",
          recordKinds: ["agent"],
          texts: ["smith, john", w.smithAgain, "Invented Other-Site Person", "Invented lantern"],
        },
      ]),
    );
    expect(got.topics).toEqual([
      {
        key: "lanterns",
        value: {
          label: "Lanterns",
          uri: "http://id.loc.gov/authorities/subjects/sh85074470",
          vocabulary: "lcsh",
        },
      },
      { key: "railroads", value: { label: "Railroads", vocabulary: "lcsh" } },
    ]);
    expect(got.where).toEqual([
      { key: "the depot", value: { label: "The depot", recordId: w.depot } },
      { key: "invented depot", value: { label: "Invented Depot", recordId: w.depot } },
    ]);
    expect(got.creator).toEqual([
      { key: "smith, john", value: { recordId: w.smith, label: "Smith, John" } },
      {
        key: sheetKey(w.smithAgain),
        value: { recordId: w.smithAgain, label: "Dr. John Smith" },
      },
    ]);
  });

  it("calls a name more than one record has ambiguous, and takes local terms where allowed", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    await service.createRecord(c, {
      kind: "agent",
      agentType: "person",
      title: "Smith, John",
      templateKey: "t-authority",
      fields: {},
    });
    const got = ok(
      await service.sheetMatches(c, [
        { field: "creator", kind: "record_link", texts: ["Smith, John"] },
        { field: "topics", kind: "controlled_term", vocabularies: ["local"], texts: ["ledgers"] },
      ]),
    );
    expect(got.creator).toEqual([{ key: "smith, john", ambiguous: true }]);
    expect(got.topics).toEqual([
      { key: "ledgers", value: { label: "Ledgers", vocabulary: "local" } },
    ]);
  });

  it("refuses bad needs, and needs a working site", async () => {
    await ready();
    const w = await world();
    const c = at(w.org, w.cataloger, w.s1);
    expect(
      codes(await service.sheetMatches(c, [{ field: "Bad key", kind: "place", texts: ["a"] }])),
    ).toEqual(["invalid_needs"]);
    expect(
      codes(await service.sheetMatches(c, [{ field: "where", kind: "rights", texts: ["a"] }])),
    ).toEqual(["invalid_needs"]);
    expect(
      codes(
        await service.sheetMatches(c, [
          { field: "creator", kind: "record_link", recordKinds: ["nonsense"], texts: ["a"] },
        ]),
      ),
    ).toEqual(["invalid_needs"]);
    const many = Array.from({ length: 1001 }, (_, i) => `n${String(i)}`);
    expect(
      codes(await service.sheetMatches(c, [{ field: "where", kind: "place", texts: many }])),
    ).toEqual(["invalid_needs"]);
    expect(codes(await service.sheetMatches(at(w.org, w.cataloger), []))).toEqual([
      "site_required",
    ]);
    // A reader of site two sees nothing of site one.
    const two = ok(
      await service.sheetMatches(at(w.org, w.reader2, w.s2), [
        {
          field: "creator",
          kind: "record_link",
          texts: ["Smith, John", "Invented Other-Site Person"],
        },
      ]),
    );
    expect(two.creator).toEqual([
      {
        key: "invented other-site person",
        value: { recordId: w.onOtherSite, label: "Invented Other-Site Person" },
      },
    ]);
  });
});

function sheetKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}
