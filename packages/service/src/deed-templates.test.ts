// Deed of gift templates through the service (T-069c, D-145, on D-139),
// over a fresh database as the writer role: who may read, make, copy, save,
// approve and retire; versions kept and the approved one apart from later
// saves; the approval checks and the attorney marker; a retired template
// frozen; which templates a site offers; and what the writer and the public
// reader may do to the tables directly. Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  newSiteId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
  type Row,
  type Sql,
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

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t069c_writer_${suffix}`, `oculus_t069c_reader_${suffix}`];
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
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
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

/** A service over the writer's pool that counts the statements its transactions send. */
function countingService(): { service: RecordService; count: () => number } {
  let n = 0;
  const db: Database = {
    rows: (q) => s.writer.rows(q),
    execute: (q) => s.writer.execute(q),
    close: () => Promise.resolve(),
    transaction: (work) =>
      s.writer.transaction((tx) =>
        work({
          rows: <R extends Row = Row>(q: Sql): Promise<R[]> => {
            n += 1;
            return tx.rows<R>(q);
          },
          execute: (q) => {
            n += 1;
            return tx.execute(q);
          },
        }),
      ),
  };
  return { service: createService(db), count: () => n };
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  root: UserId;
  donors: UserId;
  manager: UserId;
  cataloger: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  return {
    org,
    site,
    otherSite,
    root,
    donors: await person("donors", "donor_relations"),
    manager: await person("manager", "site_manager"),
    cataloger: await person("cataloger", "cataloger"),
  };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const fresh = { recentlySignedIn: true };

describe("deed templates: who may do what", () => {
  it("lets Donor relations and site managers read and edit, and only Donor relations and system managers approve", async () => {
    await ready();
    const w = await world();
    expect(codes(await service.listDeedTemplates(as_(w, w.cataloger)))).toEqual(["not_permitted"]);
    expect(codes(await service.listStarterDeedTemplates(as_(w, w.cataloger)))).toEqual([
      "not_permitted",
    ]);
    const starters = ok(await service.listStarterDeedTemplates(as_(w, w.manager)));
    expect(starters.map((x) => x.key)).toContain("standard-deed");
    // One starter with its wording, for the wizard's preview (S-475): the same people.
    expect(
      codes(await service.readStarterDeedTemplate(as_(w, w.cataloger), "standard-deed")),
    ).toEqual(["not_permitted"]);
    const one = ok(await service.readStarterDeedTemplate(as_(w, w.manager), "standard-deed"));
    expect(one).toMatchObject({ key: "standard-deed", title: "Deed of gift (gift and copyright)" });
    expect(one.template.sections.length).toBeGreaterThan(0);
    expect(codes(await service.readStarterDeedTemplate(as_(w, w.manager), "no-such"))).toEqual([
      "unknown_starter",
    ]);
    expect(codes(await service.readStarterDeedTemplate(as_(w, w.manager), 3))).toEqual([
      "unknown_starter",
    ]);
    const copy = ok(
      await service.createDeedTemplate(as_(w, w.manager), { copyOf: { starter: "standard-deed" } }),
    );
    expect(copy).toMatchObject({
      title: "Copy of Deed of gift (gift and copyright)",
      status: "draft",
      version: 1,
      approvedVersion: null,
      copiedFrom: "starter:standard-deed",
      problems: [],
    });
    // A site manager edits but can't approve; a cataloger can't even see it.
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.manager), copy.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.readDeedTemplate(as_(w, w.cataloger), copy.id))).toEqual([
      "not_permitted",
    ]);
    // Approving needs a recent sign-in.
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.donors), copy.id, {
          expectedVersion: 1,
          recentlySignedIn: false,
        }),
      ),
    ).toEqual(["reauthentication_required"]);
    const approved = ok(
      await service.approveDeedTemplate(as_(w, w.donors), copy.id, {
        expectedVersion: 1,
        ...fresh,
      }),
    );
    expect(approved).toMatchObject({ status: "approved", version: 1, approvedVersion: 1 });
    // A system manager approves too; another organization sees nothing.
    const other = await world();
    expect(codes(await service.readDeedTemplate(as_(other, other.donors), copy.id))).toEqual([
      "unknown_deed_template",
    ]);
    expect(
      codes(
        await service.saveDeedTemplate(as_(other, other.donors), copy.id, copy.template, {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
  });
});

describe("deed template versions", () => {
  it("keeps every version, and the approved one apart from later saves", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    ok(
      await service.approveDeedTemplate(as_(w, w.root), made.id, { expectedVersion: 1, ...fresh }),
    );
    const edited = { ...made.template, title: "Invented deed, reviewed by our attorney" };
    const saved = ok(
      await service.saveDeedTemplate(as_(w, w.manager), made.id, edited, { expectedVersion: 1 }),
    );
    expect(saved).toMatchObject({
      status: "approved",
      version: 2,
      approvedVersion: 1,
      title: "Invented deed, reviewed by our attorney",
    });
    // Version 1 reads as it was.
    expect(
      ok(await service.readDeedTemplate(as_(w, w.donors), made.id, { version: 1 })).title,
    ).toBe("Copy of Deed of gift (gift and copyright)");
    expect(
      codes(await service.readDeedTemplate(as_(w, w.donors), made.id, { version: 3 })),
    ).toEqual(["unknown_version"]);
    // Stale versions conflict.
    expect(
      codes(
        await service.saveDeedTemplate(as_(w, w.manager), made.id, edited, { expectedVersion: 1 }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.donors), made.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      ok(
        await service.approveDeedTemplate(as_(w, w.donors), made.id, {
          expectedVersion: 2,
          ...fresh,
        }),
      ).approvedVersion,
    ).toBe(2);
    // The list shows the current state.
    const listed = ok(await service.listDeedTemplates(as_(w, w.donors)));
    expect(listed.find((t) => t.id === made.id)).toMatchObject({
      version: 2,
      approvedVersion: 2,
      status: "approved",
    });
  });

  it("refuses to approve a version with problems, or with wording left for an attorney", async () => {
    await ready();
    const w = await world();
    const receipt = ok(
      await service.createDeedTemplate(as_(w, w.donors), {
        copyOf: { starter: "temporary-receipt" },
      }),
    );
    expect(receipt.problems.map((p) => p.code)).toEqual(["attorney_wording"]);
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.donors), receipt.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["attorney_wording"]);
    // A template without the receiving organization's signature can be saved, not approved.
    const template = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    ).template;
    const sections = template.sections.map((section) =>
      section.id === "signatures"
        ? { ...section, blocks: section.blocks.filter((b) => b.signer !== "representative") }
        : section,
    );
    const draft = ok(
      await service.createDeedTemplate(as_(w, w.donors), { template: { ...template, sections } }),
    );
    expect(draft.problems.map((p) => p.code)).toEqual(["no_receiving_signature"]);
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.donors), draft.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["no_receiving_signature"]);
  });

  it("checks every save with core, and copies a template of the organization's own", async () => {
    await ready();
    const w = await world();
    const bad = await service.createDeedTemplate(as_(w, w.donors), {
      template: {
        format: "oculus-deed-template",
        formatVersion: 1,
        title: "x",
        language: "en",
        sections: [],
        script: "x",
      },
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) throw new Error("made");
    expect(bad.issues.every((i) => i.path[0] === "template")).toBe(true);
    expect(
      codes(await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "no-such" } })),
    ).toEqual(["unknown_starter"]);
    expect(codes(await service.createDeedTemplate(as_(w, w.donors), { other: 1 }))).toEqual([
      "invalid_request",
    ]);
    const first = ok(
      await service.createDeedTemplate(as_(w, w.donors), {
        copyOf: { starter: "oral-history-narrator" },
      }),
    );
    const second = ok(
      await service.createDeedTemplate(as_(w, w.manager), { copyOf: { templateId: first.id } }),
    );
    expect(second).toMatchObject({
      title: "Copy of Copy of Oral history release (narrator)",
      copiedFrom: `template:${first.id}`,
      version: 1,
      status: "draft",
    });
    expect(
      codes(
        await service.createDeedTemplate(as_(w, w.manager), {
          copyOf: { templateId: newRecordId() },
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
  });

  it("freezes a retired template, even against direct SQL", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    expect(
      codes(
        await service.retireDeedTemplate(as_(w, w.manager), made.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const retired = ok(
      await service.retireDeedTemplate(as_(w, w.donors), made.id, { expectedVersion: 1, ...fresh }),
    );
    expect(retired.status).toBe("retired");
    expect(
      codes(
        await service.saveDeedTemplate(as_(w, w.donors), made.id, made.template, {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["retired"]);
    expect(
      codes(
        await service.approveDeedTemplate(as_(w, w.donors), made.id, {
          expectedVersion: 1,
          ...fresh,
        }),
      ),
    ).toEqual(["retired"]);
    await expect(
      s.writer.execute(
        sql`UPDATE public.deed_templates SET status = 'draft' WHERE id = ${made.id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23000" });
  });
});

describe("deed template translations (T-069f, D-146)", () => {
  it("asked for twice at once, one is made and the other is told so (S-1786)", async () => {
    await ready();
    const w = await world();
    const english = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    const both = await Promise.all(
      [1, 2].map(() =>
        service.createDeedTranslation(as_(w, w.donors), english.id, { language: "es" }),
      ),
    );
    expect(both.map((r) => codes(r)).sort()).toEqual([[], ["translation_exists"]]);
  });

  it("are listed with their titles, asking the database once however many there are (S-1785)", async () => {
    await ready();
    const w = await world();
    const counting = countingService();
    const asked = async () => {
      const before = counting.count();
      const list = ok(await counting.service.listDeedTemplates(as_(w, w.donors)));
      return { asked: counting.count() - before, titles: list.map((t) => t.title) };
    };
    const make = async (starter: string) =>
      ok(await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter } }));
    const first = await make("standard-deed");
    const one = await asked();
    expect(one.titles).toEqual([first.title]);
    // The title of the version it is at now.
    ok(
      await service.saveDeedTemplate(
        as_(w, w.donors),
        first.id,
        { ...first.template, title: "Invented deed, second wording" },
        { expectedVersion: 1 },
      ),
    );
    const second = await make("temporary-receipt");
    const third = await make("digital-files");
    const more = await asked();
    expect(more.asked).toBe(one.asked);
    expect([...more.titles].sort()).toEqual(
      ["Invented deed, second wording", second.title, third.title].sort(),
    );
  });

  it("are templates of their own in the family, each approved on its own, one per language", async () => {
    await ready();
    const w = await world();
    const english = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    expect(english).toMatchObject({ language: "en", familyId: english.id });
    expect(english.translations).toEqual([
      { id: english.id, language: "en", status: "draft", approvedVersion: null },
    ]);
    const spanish = ok(
      await service.createDeedTranslation(as_(w, w.manager), english.id, { language: "es" }),
    );
    expect(spanish).toMatchObject({
      language: "es",
      familyId: english.id,
      status: "draft",
      version: 1,
      copiedFrom: `template:${english.id}`,
    });
    expect(spanish.template.language).toBe("es");
    expect(spanish.translations.map((t) => t.language)).toEqual(["en", "es"]);
    // From either member, the same family; one per language.
    expect(
      codes(await service.createDeedTranslation(as_(w, w.manager), spanish.id, { language: "en" })),
    ).toEqual(["translation_exists"]);
    expect(
      codes(
        await service.createDeedTranslation(as_(w, w.manager), english.id, { language: "Spanish" }),
      ),
    ).toEqual(["invalid_language"]);
    expect(
      codes(
        await service.createDeedTranslation(as_(w, w.cataloger), english.id, { language: "fr" }),
      ),
    ).toEqual(["not_permitted"]);
    // Approved one at a time.
    ok(
      await service.approveDeedTemplate(as_(w, w.donors), english.id, {
        expectedVersion: 1,
        ...fresh,
      }),
    );
    const after = ok(await service.readDeedTemplate(as_(w, w.donors), spanish.id));
    expect(after.translations).toEqual([
      { id: english.id, language: "en", status: "approved", approvedVersion: 1 },
      { id: spanish.id, language: "es", status: "draft", approvedVersion: null },
    ]);
    // A template keeps its language.
    expect(
      codes(
        await service.saveDeedTemplate(
          as_(w, w.donors),
          spanish.id,
          { ...spanish.template, language: "fr" },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["language_fixed"]);
    // A copy starts a family of its own.
    const copy = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { templateId: spanish.id } }),
    );
    expect([copy.familyId, copy.language, copy.translations.length]).toEqual([copy.id, "es", 1]);
    // The language and family never change, even by direct SQL.
    await expect(
      s.writer.execute(
        sql`UPDATE public.deed_templates SET language = 'fr' WHERE id = ${spanish.id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23000" });
  });
});

describe("the templates a site offers", () => {
  it("are set by the site's managers, from the organization's templates that aren't retired", async () => {
    await ready();
    const w = await world();
    const a = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    const b = ok(
      await service.createDeedTemplate(as_(w, w.donors), {
        copyOf: { starter: "oral-history-narrator" },
      }),
    );
    expect(ok(await service.readSiteDeedTemplates(as_(w, w.manager), w.site))).toEqual([]);
    const set = ok(
      await service.setSiteDeedTemplates(as_(w, w.manager), w.site, { templateIds: [a.id, b.id] }),
    );
    expect([...set].sort()).toEqual([a.id, b.id].sort());
    expect(
      ok(await service.setSiteDeedTemplates(as_(w, w.manager), w.site, { templateIds: [b.id] })),
    ).toEqual([b.id]);
    ok(await service.retireDeedTemplate(as_(w, w.donors), a.id, { expectedVersion: 1, ...fresh }));
    expect(
      codes(await service.setSiteDeedTemplates(as_(w, w.manager), w.site, { templateIds: [a.id] })),
    ).toEqual(["retired"]);
    expect(
      codes(
        await service.setSiteDeedTemplates(as_(w, w.manager), w.site, {
          templateIds: [b.id, b.id],
        }),
      ),
    ).toEqual(["invalid_request"]);
    const other = await world();
    const theirs = ok(
      await service.createDeedTemplate(as_(other, other.donors), {
        copyOf: { starter: "standard-deed" },
      }),
    );
    expect(
      codes(
        await service.setSiteDeedTemplates(as_(w, w.manager), w.site, { templateIds: [theirs.id] }),
      ),
    ).toEqual(["unknown_deed_template"]);
    // Out of reach: another site, another organization's, or no site.settings.
    for (const [user, site] of [
      [w.manager, w.otherSite],
      [w.manager, other.site],
      [w.manager, newSiteId()],
      [w.donors, w.site],
    ] as const) {
      expect(codes(await service.readSiteDeedTemplates(as_(w, user), site))).toEqual([
        "unknown_site",
      ]);
    }
  });
});

describe("the tables", () => {
  it("keep versions and events append-only, and out of the public reader's reach", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    for (const statement of [
      sql`UPDATE public.deed_template_versions SET definition = '{}' WHERE template_id = ${made.id}::uuid`,
      sql`DELETE FROM public.deed_template_versions WHERE template_id = ${made.id}::uuid`,
      sql`DELETE FROM public.deed_template_events WHERE template_id = ${made.id}::uuid`,
      sql`DELETE FROM public.deed_templates WHERE id = ${made.id}::uuid`,
    ]) {
      await expect(s.writer.execute(statement)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(
      s.writer.execute(
        sql`UPDATE public.deed_templates SET current_version = 5 WHERE id = ${made.id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23000" });
    for (const statement of [
      sql`SELECT 1 FROM public.deed_templates`,
      sql`SELECT 1 FROM public.deed_template_versions`,
      sql`SELECT 1 FROM public.deed_template_events`,
      sql`SELECT 1 FROM public.deed_template_sites`,
    ]) {
      await expect(s.reader.rows(statement)).rejects.toMatchObject({ code: "42501" });
    }
    const [events] = await s.owner.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.deed_template_events WHERE template_id = ${made.id}::uuid AND action = 'created'`,
    );
    expect(events?.n).toBe(1);
  });
});
