// TK and BC Labels and Notices on records through the service (T-173a),
// over a fresh database as the writer role: a record's list is set whole,
// read back in its order with the Labels' names, logged with each change;
// only those who may edit or publish the record change it; someone who
// can't see the record is told there is no such record; a Label without its
// community, an unknown code or a repeated Label is refused. Every name
// here is invented.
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
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  publicOutputMarker,
  readPublicRecord,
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
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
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
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t173a_writer_${suffix}`, `oculus_t173b_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    const as = (role: string): Database => {
      const u = new URL(testDb.url);
      u.username = role;
      return openDatabase(u.toString(), { max: 4 });
    };
    return { testDb, owner, writer: as(roles[0] ?? ""), reader: as(roles[1] ?? ""), roles };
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
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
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

interface World {
  org: OrganizationId;
  site: SiteId;
  cataloger: UserId;
  watcher: UserId;
  stranger: UserId;
  root: UserId;
  basket: RecordId;
  draft: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "t-object",
      appliesTo: ["object"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
        {
          key: "rights",
          label: "rights",
          kind: "rights",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  ok(
    await service.saveDublinCoreMapping(
      { organizationId: org, actor: actorOf(root) },
      "t-object",
      {
        entries: [
          { field: "description", term: "description" },
          { field: "rights", term: "rights" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const watcher = await folks.member(org, `watcher-${tag}`);
  await grant(service, root, org, { userId: watcher, role: "read_only", siteId: site });
  const stranger = await folks.member(org, `stranger-${tag}`);
  await grant(service, root, org, { userId: stranger, role: "cataloger", siteId: otherSite });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const make = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "object",
        title,
        templateKey: "t-object",
        fields: {
          description: "Invented.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;
  const basket = await make("Invented woven basket");
  ok(await service.publish(at, basket.id, { expectedVersion: 1 }));
  const draft = await make("Invented carved paddle");
  return { org, site, cataloger, watcher, stranger, root, basket: basket.id, draft: draft.id };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

describe("TK and BC Labels on records (T-173a)", () => {
  it("are set whole, read back in order with their names, and logged", async () => {
    await ready();
    const w = await world();
    const empty = ok(await service.recordLabels(who(w, w.cataloger), w.basket));
    expect(empty.labels).toEqual([]);
    expect(empty.setAt).toBeNull();
    // A published record's Labels are before the public: a publisher's to change.
    expect(empty.canChange).toBe(false);
    expect(
      codes(await service.setRecordLabels(who(w, w.cataloger), w.basket, { labels: [] })),
    ).toEqual(["not_permitted"]);
    expect(ok(await service.recordLabels(who(w, w.root), w.basket)).canChange).toBe(true);

    const set = ok(
      await service.setRecordLabels(who(w, w.root), w.basket, {
        labels: [
          {
            code: "tk_seasonal",
            community: "  Invented River People ",
            text: "Shown in winter only, by our wish.",
            language: "en",
          },
          { code: "notice_attribution_incomplete" },
          { code: "bc_provenance", community: "Invented River People", projectId: "abc-123" },
        ],
      }),
    );
    expect(set.labels.map((l) => [l.code, l.name, l.abbreviation, l.family])).toEqual([
      ["tk_seasonal", "TK Seasonal", "TK S", "tk"],
      ["notice_attribution_incomplete", "Attribution Incomplete Notice", "", "notice"],
      ["bc_provenance", "BC Provenance", "BC P", "bc"],
    ]);
    expect(set.labels[0]?.community).toBe("Invented River People");
    expect(set.labels[0]?.language).toBe("en");
    expect(set.labels[2]?.projectId).toBe("abc-123");
    expect(set.setAt).not.toBeNull();

    // The same list again changes nothing and logs nothing.
    ok(
      await service.setRecordLabels(who(w, w.root), w.basket, {
        labels: set.labels.map((l) => ({
          code: l.code,
          community: l.community,
          text: l.text,
          language: l.language,
          projectId: l.projectId,
        })),
      }),
    );
    // Reordered, then all taken off.
    ok(
      await service.setRecordLabels(who(w, w.root), w.basket, {
        labels: [{ code: "notice_attribution_incomplete" }],
      }),
    );
    const cleared = ok(await service.setRecordLabels(who(w, w.root), w.basket, { labels: [] }));
    expect(cleared.labels).toEqual([]);

    const history = ok(await service.recordLabelHistory(who(w, w.root), w.basket));
    expect(history.map((h) => h.labels.length)).toEqual([0, 1, 3]);
    expect(history[2]?.labels[0]).toMatchObject({
      code: "tk_seasonal",
      community: "Invented River People",
    });
    expect(history[0]?.actor).toBe(w.root);
  });

  it("tell the pass that keeps the public lists of every change (S-1762)", async () => {
    await ready();
    const w = await world();
    const seen = [await publicOutputMarker(s.writer, w.org)];
    for (const labels of [
      [{ code: "notice_attribution_incomplete" }],
      [{ code: "notice_tk" }],
      [],
    ]) {
      ok(await service.setRecordLabels(who(w, w.root), w.basket, { labels }));
      const now = await publicOutputMarker(s.writer, w.org);
      expect(now).not.toBe(seen.at(-1));
      expect(await publicOutputMarker(s.writer, w.org)).toBe(now);
      seen.push(now);
    }
  });

  it("are changed only by those who may edit or publish the record", async () => {
    await ready();
    const w = await world();
    const labels = [{ code: "tk_attribution", community: "Invented Hill Clan" }];
    // A read-only viewer sees them but changes nothing, and has no history.
    ok(await service.setRecordLabels(who(w, w.cataloger), w.draft, { labels }));
    const seen = ok(await service.recordLabels(who(w, w.watcher), w.draft));
    expect(seen.canChange).toBe(false);
    expect(seen.labels).toHaveLength(1);
    expect(
      codes(await service.setRecordLabels(who(w, w.watcher), w.draft, { labels: [] })),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.recordLabelHistory(who(w, w.watcher), w.draft))).toEqual([
      "not_permitted",
    ]);
    // Someone of another site is told there is no such record.
    const elsewhere = await service.recordLabels(who(w, w.stranger), w.draft);
    expect(elsewhere.ok).toBe(false);
    expect((await service.setRecordLabels(who(w, w.stranger), w.draft, { labels: [] })).ok).toBe(
      false,
    );
    expect(ok(await service.recordLabels(who(w, w.root), w.draft)).labels).toHaveLength(1);
  });

  it("refuse what isn't a Label, a Label without its community, and repeats", async () => {
    await ready();
    const w = await world();
    const set = (request: unknown) =>
      service.setRecordLabels(who(w, w.cataloger), w.draft, request);
    expect(codes(await set({ labels: [{ code: "tk_made_up", community: "X" }] }))).toEqual([
      "invalid_code",
    ]);
    expect(codes(await set({ labels: [{ code: "bc_clan" }] }))).toEqual(["community_required"]);
    expect(
      codes(
        await set({
          labels: [
            { code: "tk_family", community: "Invented Kin" },
            { code: "tk_family", community: "invented kin" },
          ],
        }),
      ),
    ).toEqual(["repeated_label"]);
    expect(codes(await set({ labels: [{ code: "tk_family", community: "K", extra: 1 }] }))).toEqual(
      ["unknown_field"],
    );
    expect(codes(await set({ labels: "tk_family" }))).toEqual(["invalid_labels"]);
    expect(codes(await set({ other: [] }))).toEqual(["invalid_request"]);
    expect(
      codes(await set({ labels: [{ code: "tk_family", community: "K", language: "x y" }] })),
    ).toEqual(["invalid_language"]);
    expect(
      codes(await set({ labels: [{ code: "tk_family", community: "K", language: "en" }] })),
    ).toEqual(["language_without_text"]);
    const tooMany = Array.from({ length: 21 }, (_, i) => ({
      code: "tk_family",
      community: `Invented family ${String(i)}`,
    }));
    expect(codes(await set({ labels: tooMany }))).toEqual(["too_many_labels"]);
    expect(codes(await service.recordLabels(who(w, w.cataloger), "not-an-id"))).toEqual([
      "invalid_id",
    ]);
    expect(ok(await service.recordLabels(who(w, w.cataloger), w.draft)).labels).toEqual([]);
  });

  it("go with their record, and the log can't be changed", async () => {
    await ready();
    const w = await world();
    ok(
      await service.setRecordLabels(who(w, w.cataloger), w.draft, {
        labels: [{ code: "notice_tk" }],
      }),
    );
    await expect(
      s.writer.execute(sql`UPDATE public.record_label_events SET labels = '[]'::jsonb`),
    ).rejects.toThrow();
    await expect(s.writer.execute(sql`DELETE FROM public.record_label_events`)).rejects.toThrow();
    // The database itself refuses a Label with no community.
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.record_cultural_labels
          (organization_id, record_id, position, code, set_by)
        VALUES (${w.org}::uuid, ${w.draft}::uuid, 5, 'tk_clan', ${w.root}::uuid)`),
    ).rejects.toThrow();
    ok(
      await service.deleteRecord({ organizationId: w.org, actor: actorOf(w.root) }, w.draft, {
        expectedVersion: 1,
      }),
    );
    const [left] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.record_cultural_labels
      WHERE organization_id = ${w.org}::uuid AND record_id = ${w.draft}::uuid`);
    expect(left?.n).toBe(0);
    const [logged] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.record_label_events
      WHERE organization_id = ${w.org}::uuid AND record_id = ${w.draft}::uuid`);
    expect(logged?.n).toBe(1);
  });
});

describe("TK and BC Labels in the audit trail (S-509)", () => {
  it("are record lines: how many after each change, scoped as the record is", async () => {
    await ready();
    const w = await world();
    ok(
      await service.setRecordLabels(who(w, w.root), w.basket, {
        labels: [
          { code: "tk_attribution", community: "Invented Hill Clan" },
          { code: "notice_open_to_collaboration" },
        ],
      }),
    );
    ok(
      await service.setRecordLabels(who(w, w.cataloger), w.draft, {
        labels: [{ code: "notice_tk" }],
      }),
    );
    ok(await service.setRecordLabels(who(w, w.cataloger), w.draft, { labels: [] }));
    const lines = async (user: UserId, filter: Record<string, unknown> = {}) => {
      const trail = ok(await service.auditTrail(who(w, user), filter));
      return trail.entries.flatMap((e) =>
        e.type === "record_labels" ? [[e.recordId, e.title, e.count, e.actor]] : [],
      );
    };
    const all = [
      [w.draft, "Invented carved paddle", 0, actorOf(w.cataloger)],
      [w.draft, "Invented carved paddle", 1, actorOf(w.cataloger)],
      [w.basket, "Invented woven basket", 2, actorOf(w.root)],
    ];
    expect(await lines(w.root)).toEqual(all);
    // Someone who sees the site's records sees its records' lines.
    expect(await lines(w.cataloger)).toEqual(all);
    expect(await lines(w.root, { record: w.basket })).toEqual([all[2]]);
    // Someone of another site sees none of them.
    expect(await lines(w.stranger)).toEqual([]);
    // The log outlives the record: its lines stay, with no title.
    ok(
      await service.deleteRecord({ organizationId: w.org, actor: actorOf(w.root) }, w.draft, {
        expectedVersion: 1,
      }),
    );
    expect((await lines(w.root)).map((l) => l[1])).toEqual([null, null, "Invented woven basket"]);
  });
});

describe("TK and BC Labels on public pages and in exports (T-173b)", () => {
  const BASE = "https://archive.example.org/records/";
  it("are in a public record's output, in order, after its own rights", async () => {
    await ready();
    const w = await world();
    ok(
      await service.setRecordLabels(who(w, w.root), w.basket, {
        labels: [
          {
            code: "tk_seasonal",
            community: "Invented River People",
            text: "Shown in winter\nonly.",
            language: "en",
          },
          { code: "notice_attribution_incomplete", projectId: "abc-123" },
        ],
      }),
    );
    const out = ok(await readPublicRecord(s.reader, w.org, w.site, w.basket, { baseUrl: BASE }));
    const rights = out.dublinCore.rights ?? [];
    expect(rights.slice(-2)).toEqual([
      "TK Seasonal (Invented River People): Shown in winter only.",
      "Attribution Incomplete Notice",
    ]);
    // The record's own rights statement comes first.
    expect(rights.length).toBe(3);
    expect(out.culturalLabels).toEqual([
      {
        code: "tk_seasonal",
        name: "TK Seasonal",
        abbreviation: "TK S",
        community: "Invented River People",
        text: "Shown in winter\nonly.",
        language: "en",
      },
      {
        code: "notice_attribution_incomplete",
        name: "Attribution Incomplete Notice",
        abbreviation: "",
        community: "",
        text: "",
        language: null,
      },
    ]);
    expect(out.jsonLdText).toContain("TK Seasonal (Invented River People): Shown in winter only.");
    expect(JSON.parse(out.jsonLdText)).toEqual(out.jsonLd);
    expect(out.oaiDcXml).toContain("<dc:rights>Attribution Incomplete Notice</dc:rights>");
    // The Hub project ID stays staff-only.
    expect(JSON.stringify(out)).not.toContain("abc-123");
  });

  it("are read only for a record public on the site", async () => {
    await ready();
    const w = await world();
    ok(
      await service.setRecordLabels(who(w, w.cataloger), w.draft, {
        labels: [{ code: "tk_attribution", community: "Invented Hill Clan" }],
      }),
    );
    const read = async (record: RecordId, site: SiteId = w.site) =>
      (
        await s.reader.rows<{ labels: unknown }>(sql`
          SELECT public.public_record_labels(${w.org}::uuid, ${site}::uuid, ${record}::uuid)
            AS labels`)
      )[0]?.labels;
    expect(await read(w.draft)).toEqual([]);
    expect((await readPublicRecord(s.reader, w.org, w.site, w.draft, { baseUrl: BASE })).ok).toBe(
      false,
    );
    // Without Labels, a public record's output is as it was.
    const plain = ok(await readPublicRecord(s.reader, w.org, w.site, w.basket, { baseUrl: BASE }));
    expect(plain.culturalLabels).toBeUndefined();
    expect(plain.dublinCore.rights).toHaveLength(1);
    // The reader has no privilege on the table itself.
    await expect(
      s.reader.rows(sql`SELECT count(*) FROM public.record_cultural_labels`),
    ).rejects.toThrow();
  });
});

describe("TK and BC Labels in the staff EAD export (S-611)", () => {
  it("writes each unit's Labels and Notices as the public finding aid does", async () => {
    await ready();
    const w = await world();
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-unit",
        organizationId: w.org,
        label: "t-unit",
        appliesTo: ["archival_unit"],
        fields: [
          {
            key: "rights",
            label: "rights",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public" as const,
            inherited: false,
          },
        ],
      }),
    );
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
    const fonds = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented river fonds",
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
    const file = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "file",
        parentId: fonds.id,
        title: "Invented songs file",
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
    // Before any Label: no Labels note in the file.
    const before = ok(await service.exportFindingAid(who(w, w.root), fonds.id));
    expect(before.xml).not.toContain("Traditional Knowledge and Biocultural Labels");
    ok(
      await service.setRecordLabels(who(w, w.root), file.id, {
        labels: [
          {
            code: "tk_seasonal",
            community: "Invented River People",
            text: "Sung only  in winter.",
          },
        ],
      }),
    );
    ok(
      await service.setRecordLabels(who(w, w.root), fonds.id, {
        labels: [{ code: "bc_provenance", community: "Invented Valley Nation" }],
      }),
    );
    for (const version of ["ead2002", "ead3"] as const) {
      const made = ok(await service.exportFindingAid(who(w, w.root), fonds.id, { version }));
      expect(made.xml).toContain("Traditional Knowledge and Biocultural Labels");
      expect(made.xml).toContain("TK Seasonal (Invented River People): Sung only in winter.");
      expect(made.xml).toContain("BC Provenance (Invented Valley Nation)");
      // Each on its own unit: the file's Label after the file's title.
      const fileAt = made.xml.indexOf("Invented songs file");
      expect(fileAt).toBeGreaterThan(-1);
      expect(made.xml.indexOf("TK Seasonal")).toBeGreaterThan(fileAt);
      expect(made.xml.indexOf("BC Provenance")).toBeLessThan(fileAt);
    }
  });
});

describe("Local Contexts' Collections Care Notices (S-610)", () => {
  it("are kept on a record, with no community, and named", async () => {
    await ready();
    const w = await world();
    const set = ok(
      await service.setRecordLabels(who(w, w.cataloger), w.draft, {
        labels: [{ code: "notice_cc_gender_aware" }, { code: "notice_cc_withholding" }],
      }),
    );
    expect(set.labels.map((l) => [l.code, l.family, l.name, l.community])).toEqual([
      ["notice_cc_gender_aware", "notice", "Gender Aware Notice", ""],
      ["notice_cc_withholding", "notice", "Withholding Notice", ""],
    ]);
    // The database's own check takes them too, and still refuses an unknown code.
    await expect(
      s.owner.execute(sql`UPDATE public.record_cultural_labels SET code = 'notice_cc_nonsense'
        WHERE record_id = ${w.draft}::uuid`),
    ).rejects.toThrow(/record_cultural_labels_code_check/u);
  });
});
