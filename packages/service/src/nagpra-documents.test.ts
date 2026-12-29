// NAGPRA summaries and inventories through the service (T-171c1, D-607), over
// a fresh database as the writer role: only nagpra.view with records.view for
// the site's whole catalog reads them, only nagpra.edit with the tools on
// changes them; entries are marked records of the kind's categories in the
// document's site; deadlines are worked out, set by hand, or moved by a
// granted extension (asked for before the deadline, decided once); every
// change is logged. Every name here is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  storeDirectVersion,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { openFileStore, type FileStore, type ReceivedFile } from "./file-store.js";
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
    const roles = [`oculus_t171c_writer_${suffix}`, `oculus_t171c_reader_${suffix}`];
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
  otherSite: SiteId;
  root: UserId;
  officer: UserId;
  reader: UserId;
  manager: UserId;
  partial: UserId;
  remains: RecordId;
  basket: RecordId;
  unmarked: RecordId;
  elsewhere: RecordId;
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
      ],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  await s.owner.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${org}::uuid, 'nagpra_officer', 'Invented NAGPRA officer',
            ARRAY['records.view', 'nagpra.view', 'nagpra.edit'], ${root}::uuid),
           (${org}::uuid, 'nagpra_reader', 'Invented NAGPRA reader',
            ARRAY['records.view', 'nagpra.view'], ${root}::uuid)`);
  const officer = await folks.member(org, `officer-${tag}`);
  await grant(service, root, org, { userId: officer, role: "nagpra_officer", siteId: site });
  const reader = await folks.member(org, `reader-${tag}`);
  await grant(service, root, org, { userId: reader, role: "nagpra_reader", siteId: site });
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  // nagpra.edit on the other site only.
  const partial = await folks.member(org, `partial-${tag}`);
  await grant(service, root, org, { userId: partial, role: "nagpra_officer", siteId: otherSite });
  const make = async (title: string, at: SiteId) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId: at },
        { kind: "object", title, templateKey: "t-object", fields: { description: "Invented." } },
      ),
    ).record.id;
  const remains = await make("Invented burial lot 4", site);
  const basket = await make("Invented woven basket", site);
  const unmarked = await make("Invented lantern", site);
  const elsewhere = await make("Invented bowl", otherSite);
  ok(await service.setNagpraSettings(who(org, root), { enabled: true }));
  for (const [id, category] of [
    [remains, "human_remains"],
    [basket, "sacred_object"],
    [elsewhere, "associated_funerary_object"],
  ] as const) {
    ok(await service.setNagpraMark(who(org, root), id, { mark: { category } }));
  }
  return {
    org,
    site,
    otherSite,
    root,
    officer,
    reader,
    manager,
    partial,
    remains,
    basket,
    unmarked,
    elsewhere,
  };
}

function who(org: OrganizationId, user: UserId) {
  return { organizationId: org, actor: actorOf(user) };
}

const INVENTORY = {
  title: "Invented Valley inventory",
  situation: "acquired",
  situationOn: "2026-11-11",
  location: "Invented Valley, site 12",
  acquisition: "Invented collector's gift, 1931",
};

describe("NAGPRA summaries and inventories (T-171c1)", () => {
  it("are seen and changed only by NAGPRA holders of the site's whole catalog", async () => {
    await ready();
    const w = await world();
    // A site manager holds no NAGPRA permission; someone of the other site doesn't see this one's.
    for (const user of [w.manager, w.partial]) {
      expect(
        codes(
          await service.createNagpraDocument(who(w.org, user), {
            siteId: w.site,
            kind: "inventory",
            document: INVENTORY,
          }),
        ),
      ).toEqual(["unknown_site"]);
    }
    expect(
      codes(
        await service.createNagpraDocument(who(w.org, w.reader), {
          siteId: w.site,
          kind: "inventory",
          document: INVENTORY,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const made = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
    // Two years on is a Saturday: the next business day.
    expect(made).toMatchObject({
      kind: "inventory",
      dueOn: "2028-11-13",
      dueSource: "worked_out",
      workedOutDue: "2028-11-13",
      version: 1,
      canChange: true,
      entries: [],
    });
    const readerView = ok(await service.readNagpraDocument(who(w.org, w.reader), made.id));
    expect(readerView.canChange).toBe(false);
    for (const user of [w.manager, w.partial]) {
      expect(codes(await service.readNagpraDocument(who(w.org, user), made.id))).toEqual([
        "unknown_document",
      ]);
    }
    expect(ok(await service.listNagpraDocuments(who(w.org, w.partial)))).toMatchObject({
      documents: [],
      canCreateOn: [w.otherSite],
    });
    const listed = ok(await service.listNagpraDocuments(who(w.org, w.reader)));
    expect(listed.documents.map((d) => d.id)).toEqual([made.id]);
    expect(listed.canCreateOn).toEqual([]);
    // Turned off: nothing changes, even for a holder of nagpra.edit.
    ok(await service.setNagpraSettings(who(w.org, w.root), { enabled: false }));
    expect(
      codes(
        await service.updateNagpraDocument(who(w.org, w.officer), made.id, {
          expectedVersion: 1,
          document: INVENTORY,
        }),
      ),
    ).toEqual(["nagpra_off"]);
    expect(ok(await service.readNagpraDocument(who(w.org, w.officer), made.id)).canChange).toBe(
      false,
    );
  });

  it("lists marked records of its kind and site, with counts and determinations", async () => {
    await ready();
    const w = await world();
    const inv = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
    const add = (recordId: RecordId, item: unknown) =>
      service.saveNagpraDocumentItem(who(w.org, w.officer), inv.id, recordId, { item });
    expect(codes(await add(w.unmarked, {}))).toEqual(["not_marked"]);
    expect(codes(await add(w.basket, {}))).toEqual(["wrong_category"]);
    // Another site's record answers as a missing one.
    expect(codes(await add(w.elsewhere, {}))).toEqual(["unknown_record"]);
    expect(codes(await add(newRecordId(), {}))).toEqual(["unknown_record"]);
    expect(codes(await add(w.remains, { individuals: -2 }))).toEqual(["invalid_count"]);
    const one = ok(
      await add(w.remains, { individuals: 2, objects: 7, determination: "reasonably_identified" }),
    );
    expect(one.entries).toMatchObject([
      {
        recordId: w.remains,
        title: "Invented burial lot 4",
        category: "human_remains",
        individuals: 2,
        objects: 7,
        determination: "reasonably_identified",
      },
    ]);
    expect(one.totals).toEqual({ individuals: 2, objects: 7 });
    expect(one.version).toBe(2);
    // A stale version is refused.
    expect(
      codes(
        await service.saveNagpraDocumentItem(who(w.org, w.officer), inv.id, w.remains, {
          item: { individuals: 3 },
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["version_conflict"]);
    const removed = ok(
      await service.removeNagpraDocumentItem(who(w.org, w.officer), inv.id, w.remains),
    );
    expect(removed.entries).toEqual([]);
    expect(
      codes(await service.removeNagpraDocumentItem(who(w.org, w.officer), inv.id, w.remains)),
    ).toEqual(["not_listed"]);
    // A summary lists the basket, with only objects counted.
    const sum = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "summary",
        document: {
          title: "Invented summary",
          situation: "federal_funds",
          situationOn: "2026-12-16",
        },
      }),
    );
    expect(sum.dueOn).toBe("2029-12-17");
    expect(
      codes(
        await service.saveNagpraDocumentItem(who(w.org, w.officer), sum.id, w.basket, {
          item: { individuals: 1 },
        }),
      ),
    ).toEqual(["unknown_field"]);
    const withBasket = ok(
      await service.saveNagpraDocumentItem(who(w.org, w.officer), sum.id, w.basket, {
        item: { objects: 40 },
      }),
    );
    expect(withBasket.entries[0]).toMatchObject({ individuals: null, objects: 40 });
    const history = ok(await service.nagpraDocumentHistory(who(w.org, w.reader), inv.id));
    expect(history.map((h) => h.action)).toEqual(["item_removed", "item_added", "created"]);
    // Who did it, by name (S-1774).
    const [person] = await s.owner.rows<{ name: string }>(
      sql`SELECT display_name AS name FROM public.users WHERE id = ${w.officer}::uuid`,
    );
    expect(history.map((h) => h.actorName)).toContain(person?.name);
  });

  it("works its deadline out, takes one set by hand, and moves it for a granted extension", async () => {
    await ready();
    const w = await world();
    const inv = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
        dueOn: "2028-06-30",
      }),
    );
    expect(inv).toMatchObject({ dueOn: "2028-06-30", dueSource: "staff" });
    // Kept when the situation changes, since staff set it.
    const changed = ok(
      await service.updateNagpraDocument(who(w.org, w.officer), inv.id, {
        expectedVersion: 1,
        document: { ...INVENTORY, situation: "federal_funds" },
      }),
    );
    expect(changed).toMatchObject({ dueOn: "2028-06-30", workedOutDue: "2031-11-12" }); // Veterans Day
    // null works it out again.
    const again = ok(
      await service.updateNagpraDocument(who(w.org, w.officer), inv.id, {
        expectedVersion: 2,
        document: { ...INVENTORY, situation: "submitted_before_2024", situationOn: null },
        dueOn: null,
      }),
    );
    expect(again).toMatchObject({ dueOn: "2029-01-10", dueSource: "worked_out" });
    // An extension after the deadline, or on a day to come, is refused.
    const ext = {
      requestedOn: "2026-12-01",
      agreedBy: ["Invented Tribe A", "Invented Tribe B"],
      plan: "Finish by spring.",
    };
    expect(
      codes(
        await service.requestNagpraExtension(who(w.org, w.officer), inv.id, {
          extension: { ...ext, requestedOn: "2099-01-01" },
        }),
      ),
    ).toEqual(["requested_later"]);
    const asked = ok(
      await service.requestNagpraExtension(who(w.org, w.officer), inv.id, { extension: ext }),
    );
    expect(asked.extensions).toMatchObject([
      { outcome: "requested", dueBefore: "2029-01-10", agreedBy: ext.agreedBy },
    ]);
    expect(asked.extensionsWaiting).toBe(1);
    expect(
      codes(
        await service.requestNagpraExtension(who(w.org, w.officer), inv.id, { extension: ext }),
      ),
    ).toEqual(["extension_waiting"]);
    const extensionId = asked.extensions[0]?.id ?? "";
    expect(
      codes(
        await service.decideNagpraExtension(who(w.org, w.officer), inv.id, extensionId, {
          outcome: "granted",
          decidedOn: "2026-12-02",
          newDueOn: "2029-01-10",
        }),
      ),
    ).toEqual(["not_later"]);
    const granted = ok(
      await service.decideNagpraExtension(who(w.org, w.officer), inv.id, extensionId, {
        outcome: "granted",
        decidedOn: "2026-12-02",
        newDueOn: "2030-06-28",
      }),
    );
    expect(granted).toMatchObject({ dueOn: "2030-06-28", dueSource: "extension" });
    expect(granted.extensions[0]).toMatchObject({ outcome: "granted", newDueOn: "2030-06-28" });
    // Decided once.
    expect(
      codes(
        await service.decideNagpraExtension(who(w.org, w.officer), inv.id, extensionId, {
          outcome: "denied",
          decidedOn: "2026-12-03",
        }),
      ),
    ).toEqual(["unknown_extension"]);
    // The database keeps it so, for the writer too.
    await expect(
      s.writer.execute(sql`
        UPDATE public.nagpra_document_extensions SET plan = 'changed'
        WHERE id = ${extensionId}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.nagpra_documents WHERE id = ${inv.id}::uuid`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.nagpra_document_events`),
    ).rejects.toThrow();
    // Completed: the notice of inventory completion is due 6 months later; no later than today.
    expect(
      codes(
        await service.updateNagpraDocument(who(w.org, w.officer), inv.id, {
          expectedVersion: granted.version,
          document: { ...INVENTORY, situation: "submitted_before_2024", situationOn: null },
          completedOn: "2099-01-01",
        }),
      ),
    ).toEqual(["completed_later"]);
    const done = ok(
      await service.updateNagpraDocument(who(w.org, w.officer), inv.id, {
        expectedVersion: granted.version,
        document: { ...INVENTORY, situation: "submitted_before_2024", situationOn: null },
        completedOn: "2026-06-25",
      }),
    );
    expect(done).toMatchObject({
      completedOn: "2026-06-25",
      noticeDue: "2026-12-28",
      dueOn: "2030-06-28",
      overdue: false,
      // Completed: no reminder ahead of its own deadline any more (T-171c2).
      reminder: null,
    });
    expect(
      codes(
        await service.requestNagpraExtension(who(w.org, w.officer), inv.id, { extension: ext }),
      ),
    ).toEqual(["completed"]);
    const history = ok(await service.nagpraDocumentHistory(who(w.org, w.officer), inv.id));
    expect(history.map((h) => h.action)).toEqual([
      "changed",
      "extension_decided",
      "extension_requested",
      "changed",
      "changed",
      "created",
    ]);
    // Long texts are logged as changed, never copied.
    expect(JSON.stringify(history)).not.toContain("Invented collector");
  });

  it("keeps what is out of sight out, and refuses impossible days", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const inv = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
    ok(
      await service.saveNagpraDocumentItem(who(w.org, w.officer), inv.id, w.remains, {
        item: { individuals: 1 },
      }),
    );
    // Another organization's system manager and officer get "no such document".
    for (const user of [other.root, other.officer]) {
      expect(codes(await service.readNagpraDocument(who(other.org, user), inv.id))).toEqual([
        "unknown_document",
      ]);
    }
    // nagpra.view without records.view sees nothing.
    await s.owner.execute(sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${w.org}::uuid, 'nagpra_only', 'Invented NAGPRA only', ARRAY['nagpra.view'],
              ${w.root}::uuid)`);
    const narrow = await folks.member(w.org, `narrow-${String(count)}`);
    await grant(service, w.root, w.org, { userId: narrow, role: "nagpra_only", siteId: w.site });
    expect(codes(await service.readNagpraDocument(who(w.org, narrow), inv.id))).toEqual([
      "unknown_document",
    ]);
    // A listed record moved to another site keeps its entry, without its title or mark.
    await s.owner.transaction(async (q) => {
      await q.execute(sql`
        UPDATE public.records SET site_id = ${w.otherSite}::uuid, version = version + 1
        WHERE organization_id = ${w.org}::uuid AND id = ${w.remains}::uuid`);
      await storeDirectVersion(q, w.org, w.remains);
    });
    const after = ok(await service.readNagpraDocument(who(w.org, w.reader), inv.id));
    expect(after.entries).toMatchObject([{ recordId: w.remains, title: null, category: null }]);
    // The clock can't start on a day still to come (and far years never break the arithmetic).
    for (const situationOn of ["2099-01-01", "9999-01-01"]) {
      expect(
        codes(
          await service.createNagpraDocument(who(w.org, w.officer), {
            siteId: w.site,
            kind: "inventory",
            document: { ...INVENTORY, situation: "federal_funds", situationOn },
          }),
        ),
      ).toEqual(["clock_later"]);
    }
  });

  it("never grants an extension earlier than a deadline set since it was asked for", async () => {
    await ready();
    const w = await world();
    const inv = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
    const asked = ok(
      await service.requestNagpraExtension(who(w.org, w.officer), inv.id, {
        extension: { requestedOn: "2026-12-01", agreedBy: ["Invented Tribe A"], plan: "p" },
      }),
    );
    const moved = ok(
      await service.updateNagpraDocument(who(w.org, w.officer), inv.id, {
        expectedVersion: asked.version,
        document: INVENTORY,
        dueOn: "2030-01-02",
      }),
    );
    expect(moved.dueOn).toBe("2030-01-02");
    expect(
      codes(
        await service.decideNagpraExtension(
          who(w.org, w.officer),
          inv.id,
          asked.extensions[0]?.id ?? "",
          { outcome: "granted", decidedOn: "2026-12-02", newDueOn: "2029-06-01" },
        ),
      ),
    ).toEqual(["not_later"]);
    // The database keeps one waiting extension at a time.
    await expect(
      s.writer.execute(sql`
        INSERT INTO public.nagpra_document_extensions
          (organization_id, id, document_id, requested_on, agreed_by, plan, due_before, recorded_by)
        VALUES (${w.org}::uuid, gen_random_uuid(), ${inv.id}::uuid, '2026-12-01', ARRAY['X'], 'p',
                '2030-01-02', ${w.root}::uuid)`),
    ).rejects.toThrow();
  });

  it("flags one past its deadline", async () => {
    await ready();
    const w = await world();
    const old = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "summary",
        document: {
          title: "Invented old summary",
          situation: "acquired",
          situationOn: "2020-01-06",
        },
      }),
    );
    expect(old).toMatchObject({ dueOn: "2020-07-06", overdue: true, reminder: "overdue" });
    expect(
      codes(
        await service.requestNagpraExtension(who(w.org, w.officer), old.id, {
          extension: { requestedOn: "2020-08-01", agreedBy: ["Invented Tribe A"], plan: "p" },
        }),
      ),
    ).toEqual(["after_deadline"]);
  });
});

describe("NAGPRA consulting parties and consultation (T-171d1)", () => {
  async function agents(w: World) {
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-agent",
        organizationId: w.org,
        label: "t-agent",
        appliesTo: ["agent"],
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
        ],
      }),
    );
    const make = async (title: string, at: SiteId, agentType = "organization") =>
      ok(
        await service.createRecord(
          { organizationId: w.org, actor: actorOf(w.root), siteId: at },
          {
            kind: "agent",
            agentType,
            title,
            templateKey: "t-agent",
            fields: {},
          },
        ),
      ).record.id;
    return {
      tribe: await make("Invented Tribe of the Valley", w.site),
      kin: await make("Invented Descendant", w.site, "person"),
      away: await make("Invented Tribe Elsewhere", w.otherSite),
    };
  }

  async function inventory(w: World) {
    return ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
  }

  it("names agent authorities of the site as consulting parties, with their kind", async () => {
    await ready();
    const w = await world();
    const a = await agents(w);
    const inv = await inventory(w);
    const added = ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.tribe, {
        kind: "indian_tribe",
      }),
    );
    expect(added.parties).toMatchObject([
      { recordId: a.tribe, title: "Invented Tribe of the Valley", kind: "indian_tribe" },
    ]);
    // Its kind changes in place.
    const changed = ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.tribe, {
        kind: "native_hawaiian_organization",
      }),
    );
    expect(changed.parties.map((p) => p.kind)).toEqual(["native_hawaiian_organization"]);
    // Not an agent, another site's record, a bad kind, a reader.
    expect(
      codes(
        await service.saveNagpraParty(who(w.org, w.officer), inv.id, w.basket, {
          kind: "indian_tribe",
        }),
      ),
    ).toEqual(["not_an_agent"]);
    expect(
      codes(
        await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.away, {
          kind: "indian_tribe",
        }),
      ),
    ).toEqual(["unknown_record"]);
    expect(
      codes(
        await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.kin, { kind: "museum" }),
      ),
    ).toEqual(["invalid_kind"]);
    expect(
      codes(
        await service.saveNagpraParty(who(w.org, w.reader), inv.id, a.kin, {
          kind: "lineal_descendant",
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveNagpraParty(who(w.org, w.manager), inv.id, a.kin, {
          kind: "lineal_descendant",
        }),
      ),
    ).toEqual(["unknown_document"]);
    // The reader sees them.
    const seen = ok(await service.readNagpraDocument(who(w.org, w.reader), inv.id));
    expect(seen.parties).toHaveLength(1);
    expect(seen.canChange).toBe(false);
  });

  it("records consultation with the parties, counts the answer's due day past holidays, and keeps it", async () => {
    await ready();
    const w = await world();
    const a = await agents(w);
    const inv = await inventory(w);
    ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.tribe, {
        kind: "indian_tribe",
      }),
    );
    ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.kin, {
        kind: "lineal_descendant",
      }),
    );
    // Sent Tuesday 1 December 2026 with 24 days: Friday the 25th is Christmas, so Monday the 28th.
    const sent = ok(
      await service.recordNagpraConsultation(who(w.org, w.officer), inv.id, {
        consultation: {
          heldOn: "2026-12-01",
          method: "certified_mail",
          subject: "Invitation to consult",
          parties: [a.tribe, a.kin],
          proof: "Invented return receipt 0001",
          receivedOn: "2026-12-04",
          responseDays: 24,
        },
      }),
    );
    expect(sent.consultations).toHaveLength(1);
    const c = sent.consultations[0];
    expect(c).toMatchObject({
      heldOn: "2026-12-01",
      method: "certified_mail",
      parties: [a.tribe, a.kin],
      responseDueOn: "2026-12-28",
      outcome: "pending",
      version: 1,
    });
    // A party named by a consultation stays.
    expect(codes(await service.removeNagpraParty(who(w.org, w.officer), inv.id, a.kin))).toEqual([
      "party_consulted",
    ]);
    // Someone not a party is refused.
    expect(
      codes(
        await service.recordNagpraConsultation(who(w.org, w.officer), inv.id, {
          consultation: {
            heldOn: "2026-12-02",
            method: "meeting",
            subject: "Meeting",
            parties: [a.away],
          },
        }),
      ),
    ).toEqual(["not_a_party"]);
    // A day to come is refused.
    expect(
      codes(
        await service.recordNagpraConsultation(who(w.org, w.officer), inv.id, {
          consultation: {
            heldOn: "2999-01-04",
            method: "meeting",
            subject: "Meeting",
            parties: [a.tribe],
          },
        }),
      ),
    ).toEqual(["held_later"]);
    // Changed with the version opened; a stale one refused.
    const done = ok(
      await service.updateNagpraConsultation(who(w.org, w.officer), inv.id, c?.id, {
        expectedVersion: 1,
        consultation: {
          heldOn: "2026-12-01",
          method: "certified_mail",
          subject: "Invitation to consult",
          parties: [a.tribe, a.kin],
          proof: "Invented return receipt 0001",
          receivedOn: "2026-12-04",
          responseDays: 24,
          outcome: "concurrence",
          notes: "Invented agreement on the timeline.",
        },
      }),
    );
    expect(done.consultations[0]).toMatchObject({ outcome: "concurrence", version: 2 });
    expect(
      codes(
        await service.updateNagpraConsultation(who(w.org, w.officer), inv.id, c?.id, {
          expectedVersion: 1,
          consultation: {
            heldOn: "2026-12-01",
            method: "email",
            subject: "x",
            parties: [a.tribe],
          },
        }),
      ),
    ).toEqual(["version_conflict"]);
    // Logged, without the texts.
    const history = ok(await service.nagpraDocumentHistory(who(w.org, w.reader), inv.id));
    const actions = history.map((h) => h.action);
    expect(actions).toContain("consultation_recorded");
    expect(actions).toContain("consultation_changed");
    expect(actions.filter((x) => x === "party_added")).toHaveLength(2);
    const change = history.find((h) => h.action === "consultation_changed");
    expect(change?.detail).toMatchObject({ outcome: "concurrence", notes: true });
    expect(JSON.stringify(history)).not.toContain("Invented agreement");
    // Never deleted, even by the owner.
    await expect(
      s.owner.execute(
        sql`DELETE FROM public.nagpra_consultations WHERE organization_id = ${w.org}::uuid`,
      ),
    ).rejects.toThrow();
  });

  it("flags a pending answer past its due day", async () => {
    await ready();
    const w = await world();
    const a = await agents(w);
    const inv = await inventory(w);
    ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.tribe, {
        kind: "indian_tribe",
      }),
    );
    const v = ok(
      await service.recordNagpraConsultation(who(w.org, w.officer), inv.id, {
        consultation: {
          heldOn: "2020-01-02",
          method: "email",
          subject: "Invented summary sent",
          parties: [a.tribe],
          responseDays: 30,
        },
      }),
    );
    expect(v.consultations[0]).toMatchObject({
      responseDueOn: "2020-02-03",
      responseOverdue: true,
    });
    ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, a.kin, {
        kind: "lineal_descendant",
      }),
    );
    const off = ok(await service.removeNagpraParty(who(w.org, w.officer), inv.id, a.kin));
    expect(off.parties.map((p) => p.recordId)).toEqual([a.tribe]);
    expect(codes(await service.removeNagpraParty(who(w.org, w.officer), inv.id, a.kin))).toEqual([
      "not_a_party",
    ]);
  });
});

describe("NAGPRA consultation letters and files (T-171d2)", () => {
  let filesDir: string | undefined;
  let store: FileStore | undefined;
  let filed: RecordService;

  afterAll(() => {
    if (filesDir !== undefined) rmSync(filesDir, { recursive: true, force: true });
  });

  async function* chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
    await Promise.resolve();
    yield bytes;
  }

  async function received(org: OrganizationId, bytes: Uint8Array): Promise<ReceivedFile> {
    if (store === undefined) throw new Error("no store");
    const got = await store.receive(org, chunksOf(bytes));
    if (!got.ok) throw new Error(got.code);
    return got.file;
  }

  async function events(org: OrganizationId): Promise<string[]> {
    const rows = await s.owner.rows<{ kind: string }>(sql`
      SELECT kind FROM public.nagpra_consultation_file_events
      WHERE organization_id = ${org}::uuid ORDER BY occurred_at, kind`);
    return rows.map((r) => r.kind);
  }

  async function consulted(w: World) {
    const tribe = ok(
      await service.createRecord(
        { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
        {
          kind: "agent",
          agentType: "organization",
          title: "Invented Tribe of the Hills",
          templateKey: "t-agent",
          fields: {},
        },
      ),
    ).record.id;
    const inv = ok(
      await service.createNagpraDocument(who(w.org, w.officer), {
        siteId: w.site,
        kind: "inventory",
        document: INVENTORY,
      }),
    );
    ok(
      await service.saveNagpraParty(who(w.org, w.officer), inv.id, tribe, { kind: "indian_tribe" }),
    );
    const v = ok(
      await service.recordNagpraConsultation(who(w.org, w.officer), inv.id, {
        consultation: {
          heldOn: "2026-12-01",
          method: "certified_mail",
          subject: "Invented letter of invitation",
          parties: [tribe],
        },
      }),
    );
    const c = v.consultations[0];
    if (c === undefined) throw new Error("no consultation");
    return { inv, c };
  }

  it("keeps letters with a consultation for NAGPRA holders only, logged for the purge", async () => {
    await ready();
    filesDir ??= mkdtempSync(join(tmpdir(), "oculus-nagpra-files-"));
    store ??= await openFileStore({ dir: filesDir, maxFileBytes: 30 * 1024 * 1024 });
    filed = createService(s.writer, { files: store });
    const w = await world();
    ok(
      await insertTemplateVersion(s.owner, {
        key: "t-agent",
        organizationId: w.org,
        label: "t-agent",
        appliesTo: ["agent"],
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
        ],
      }),
    );
    const { inv, c } = await consulted(w);
    const letter = Buffer.from("%PDF-1.7\ninvented letter of invitation\n%%EOF\n");

    // Asked first: the officer may; a reader, a site manager and an unknown consultation may not.
    expect(
      ok(
        await filed.mayAttachNagpraConsultationFile(who(w.org, w.officer), inv.id, c.id, {
          declaredBytes: letter.length,
        }),
      ).maxFileBytes,
    ).toBeGreaterThan(0);
    expect(
      codes(await filed.mayAttachNagpraConsultationFile(who(w.org, w.reader), inv.id, c.id, {})),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await filed.mayAttachNagpraConsultationFile(who(w.org, w.manager), inv.id, c.id, {})),
    ).toEqual(["unknown_document"]);
    expect(
      codes(
        await filed.mayAttachNagpraConsultationFile(
          who(w.org, w.officer),
          inv.id,
          newRecordId(),
          {},
        ),
      ),
    ).toEqual(["unknown_consultation"]);

    const added = ok(
      await filed.attachNagpraConsultationFile(
        who(w.org, w.officer),
        inv.id,
        c.id,
        await received(w.org, letter),
        { name: "Invented invitation.pdf", claimedType: "application/pdf" },
      ),
    );
    expect(added.created).toBe(true);
    expect(added.file).toMatchObject({
      consultationId: c.id,
      size: letter.length,
      mediaType: "application/pdf",
      name: "Invented invitation.pdf",
      addedBy: w.officer,
    });
    // The same content again is the same file.
    const again = ok(
      await filed.attachNagpraConsultationFile(
        who(w.org, w.officer),
        inv.id,
        c.id,
        await received(w.org, letter),
        { name: "copy.pdf" },
      ),
    );
    expect(again).toMatchObject({ created: false, file: { id: added.file.id } });
    expect(await events(w.org)).toEqual(["placing", "attached", "placing"]);
    // Counted with the organization's other contents (the quota and the purge read this).
    const [held] = await s.owner.rows<{ kept: boolean }>(sql`
      SELECT public.stored_content_kept(${w.org}::uuid, ${added.file.sha256}) AS kept`);
    expect(held?.kept).toBe(true);

    // Shown on the document, read by a reader, out of sight to anyone else.
    const view = ok(await filed.readNagpraDocument(who(w.org, w.reader), inv.id));
    expect(view.consultations[0]?.files.map((f) => f.id)).toEqual([added.file.id]);
    const content = ok(
      await filed.nagpraConsultationFileContent(
        who(w.org, w.reader),
        inv.id,
        c.id,
        added.file.id,
        "download",
      ),
    );
    const chunks: Buffer[] = [];
    for await (const chunk of content.open()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).equals(letter)).toBe(true);
    expect(
      codes(
        await filed.nagpraConsultationFileContent(
          who(w.org, w.manager),
          inv.id,
          c.id,
          added.file.id,
          "download",
        ),
      ),
    ).toEqual(["unknown_document"]);
    expect(
      codes(
        await filed.nagpraConsultationFileContent(
          who(w.org, w.reader),
          inv.id,
          c.id,
          added.file.id,
          "view",
        ),
      ),
    ).toEqual(["not_viewable"]);

    // A file row never changes.
    await expect(
      s.owner.execute(sql`UPDATE public.nagpra_consultation_files SET original_name = 'x'
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow();
    // Taken off by the officer only; the removal logged; the history names no file.
    expect(
      codes(
        await filed.removeNagpraConsultationFile(who(w.org, w.reader), inv.id, c.id, added.file.id),
      ),
    ).toEqual(["not_permitted"]);
    ok(
      await filed.removeNagpraConsultationFile(who(w.org, w.officer), inv.id, c.id, added.file.id),
    );
    expect(
      codes(
        await filed.removeNagpraConsultationFile(
          who(w.org, w.officer),
          inv.id,
          c.id,
          added.file.id,
        ),
      ),
    ).toEqual(["unknown_file"]);
    expect(await events(w.org)).toEqual(["placing", "attached", "placing", "removed"]);
    const after = ok(await filed.readNagpraDocument(who(w.org, w.officer), inv.id));
    expect(after.consultations[0]?.files).toEqual([]);
    const history = ok(await filed.nagpraDocumentHistory(who(w.org, w.officer), inv.id));
    const actions = history.map((h) => h.action);
    expect(actions).toContain("consultation_file_added");
    expect(actions).toContain("consultation_file_removed");
    expect(JSON.stringify(history)).not.toContain("invitation.pdf");

    // With the tools off, nothing is added.
    ok(await service.setNagpraSettings(who(w.org, w.root), { enabled: false }));
    expect(
      codes(
        await filed.attachNagpraConsultationFile(
          who(w.org, w.officer),
          inv.id,
          c.id,
          await received(w.org, letter),
          { name: "late.pdf" },
        ),
      ),
    ).toEqual(["nagpra_off"]);
  });
});
