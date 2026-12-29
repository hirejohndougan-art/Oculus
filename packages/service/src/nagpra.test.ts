// The NAGPRA switch and mark through the service (T-171b1, D-602), over a
// fresh database as the writer role and the public reader: only a system
// manager turns the tools on; only nagpra.edit marks a record, only
// nagpra.view reads the mark (not even a site manager holds them); a marked
// record and its scan leave the public at once, whatever the switch says
// later; every change is logged. Every name here is invented.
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
import { openFileStore } from "./file-store.js";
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
    const roles = [`oculus_t171b_writer_${suffix}`, `oculus_t171b_reader_${suffix}`];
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
  officer: UserId;
  reader: UserId;
  manager: UserId;
  scan: RecordId;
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
      appliesTo: ["object", "digital_asset"],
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
  // A published scan of the basket.
  const scan = ok(
    await service.createRecord(at, {
      kind: "digital_asset",
      title: "Invented scan of the basket",
      mediaType: "image/jpeg",
      templateKey: "t-object",
      represents: basket.id,
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    }),
  ).record;
  ok(await service.publish(at, scan.id, { expectedVersion: 1 }));
  return {
    org,
    site,
    cataloger,
    watcher,
    stranger,
    root,
    officer,
    reader,
    manager,
    basket: basket.id,
    draft: draft.id,
    scan: scan.id,
  };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const BASE = "https://archive.example.org/records/";
const isPublic = async (w: World, id: RecordId) =>
  (await readPublicRecord(s.reader, w.org, w.site, id, { baseUrl: BASE })).ok;

describe("the NAGPRA switch (T-171b1)", () => {
  it("is off until a system manager turns it on", async () => {
    await ready();
    const w = await world();
    expect(ok(await service.nagpraSettings(who(w, w.officer)))).toEqual({
      enabled: false,
      canChange: false,
    });
    expect(codes(await service.setNagpraSettings(who(w, w.manager), { enabled: true }))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.setNagpraSettings(who(w, w.root), { enabled: "yes" }))).toEqual([
      "invalid_request",
    ]);
    expect(ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }))).toEqual({
      enabled: true,
      canChange: true,
    });
    expect(ok(await service.nagpraSettings(who(w, w.officer))).enabled).toBe(true);
  });
});

describe("the NAGPRA mark (T-171b1)", () => {
  it("is set only with nagpra.edit while the tools are on, and hides the record and its scans", async () => {
    await ready();
    const w = await world();
    const mark = { category: "sacred_object", note: "Invented note.", handling: "Keep covered." };
    expect(await isPublic(w, w.basket)).toBe(true);
    expect(await isPublic(w, w.scan)).toBe(true);
    // Off: refused even for a holder of nagpra.edit.
    expect(ok(await service.nagpraMark(who(w, w.officer), w.basket))).toMatchObject({
      mark: null,
      canChange: false,
    });
    expect(codes(await service.setNagpraMark(who(w, w.officer), w.basket, { mark }))).toEqual([
      "nagpra_off",
    ]);
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    // Neither a site manager nor a cataloger holds the NAGPRA permissions.
    for (const user of [w.manager, w.cataloger]) {
      expect(codes(await service.nagpraMark(who(w, user), w.basket))).toEqual(["not_permitted"]);
      expect(codes(await service.setNagpraMark(who(w, user), w.basket, { mark }))).toEqual([
        "not_permitted",
      ]);
    }
    // Someone of another site is told there is no such record.
    expect(codes(await service.nagpraMark(who(w, w.stranger), w.basket))).not.toEqual([]);
    const set = ok(await service.setNagpraMark(who(w, w.officer), w.basket, { mark }));
    expect(set.mark).toMatchObject({ category: "sacred_object", handling: "Keep covered." });
    expect(set.canChange).toBe(true);
    // Never public from now on: the record and its scan.
    expect(await isPublic(w, w.basket)).toBe(false);
    expect(await isPublic(w, w.scan)).toBe(false);
    // A reader sees it, changes nothing.
    const seen = ok(await service.nagpraMark(who(w, w.reader), w.basket));
    expect(seen.mark?.note).toBe("Invented note.");
    expect(seen.canChange).toBe(false);
    expect(codes(await service.setNagpraMark(who(w, w.reader), w.basket, { mark: null }))).toEqual([
      "not_permitted",
    ]);
    // Turning the tools off hides the tools, never the record.
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: false }));
    expect(await isPublic(w, w.basket)).toBe(false);
    expect(ok(await service.nagpraMark(who(w, w.officer), w.basket)).canChange).toBe(false);
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    // Taken off: public again, and every change logged.
    const marked = await publicOutputMarker(s.writer, w.org);
    ok(await service.setNagpraMark(who(w, w.root), w.basket, { mark: null }));
    // The pass that keeps the public search is told, so it puts it back (S-1762).
    expect(await publicOutputMarker(s.writer, w.org)).not.toBe(marked);
    expect(await isPublic(w, w.basket)).toBe(true);
    expect(await isPublic(w, w.scan)).toBe(true);
    const history = ok(await service.nagpraHistory(who(w, w.reader), w.basket));
    expect(history.map((h) => h.category)).toEqual([null, "sacred_object"]);
  });

  it("refuses what isn't a mark, and the log can't be changed", async () => {
    await ready();
    const w = await world();
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    const set = (request: unknown) => service.setNagpraMark(who(w, w.officer), w.draft, request);
    expect(codes(await set({ mark: { category: "pottery" } }))).toEqual(["invalid_category"]);
    expect(codes(await set({ mark: { category: "human_remains", extra: 1 } }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(await set({ other: 1 }))).toEqual(["invalid_request"]);
    expect(
      codes(await set({ mark: { category: "undetermined", note: "x".repeat(4001) } })),
    ).toEqual(["too_long"]);
    ok(await set({ mark: { category: "undetermined" } }));
    await expect(
      s.writer.execute(sql`UPDATE public.record_nagpra_events SET note = 'x'`),
    ).rejects.toThrow();
    await expect(s.writer.execute(sql`DELETE FROM public.record_nagpra_events`)).rejects.toThrow();
    // A custom role can't hold nagpra.edit without nagpra.view.
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${w.org}::uuid, 'bad_nagpra', 'Bad', ARRAY['records.view', 'nagpra.edit'],
                ${w.root}::uuid)`),
    ).rejects.toThrow();
  });
});

const consent = (extra: Record<string, unknown> = {}) => ({
  consent: {
    parties: ["Invented Nation", "Invented Lineal Descendant"],
    givenOn: "2026-01-10",
    uses: ["exhibition"],
    conditions: "Invented: shown covered, no photographs.",
    ...extra,
  },
});

describe("duplicating a marked record (S-1674)", () => {
  it("is refused, and says why only to someone who may see the mark", async () => {
    await ready();
    const w = await world();
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    ok(
      await service.setNagpraMark(who(w, w.officer), w.basket, {
        mark: { category: "sacred_object" },
      }),
    );
    const copy = (user: UserId, id: RecordId) =>
      service.duplicateRecord({ ...who(w, user), siteId: w.site }, id);
    const told = await copy(w.root, w.basket);
    expect(codes(told)).toEqual(["not_duplicable"]);
    expect(JSON.stringify(told)).toContain("NAGPRA");
    const untold = await copy(w.cataloger, w.basket);
    expect(codes(untold)).toEqual(["not_duplicable"]);
    expect(JSON.stringify(untold)).not.toMatch(/nagpra|mark/i);
    ok(await copy(w.cataloger, w.draft));
  });
});

describe("NAGPRA consents and the refusals (T-171b2)", () => {
  it("records consents only for a marked record, with nagpra.edit and the tools on; never changed, withdrawn once", async () => {
    await ready();
    const w = await world();
    const mark = { category: "sacred_object" };
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    // Not marked: no consent needed.
    expect(
      codes(await service.recordNagpraConsent(who(w, w.officer), w.basket, consent())),
    ).toEqual(["not_marked"]);
    ok(await service.setNagpraMark(who(w, w.officer), w.basket, { mark }));
    // Neither a site manager nor a NAGPRA reader records one.
    for (const user of [w.manager, w.reader]) {
      expect(codes(await service.recordNagpraConsent(who(w, user), w.basket, consent()))).toEqual([
        "not_permitted",
      ]);
    }
    expect(codes(await service.nagpraConsents(who(w, w.manager), w.basket))).toEqual([
      "not_permitted",
    ]);
    // Checked: parties, days, uses, unknown fields.
    expect(
      codes(
        await service.recordNagpraConsent(who(w, w.officer), w.basket, consent({ parties: [] })),
      ),
    ).toEqual(["invalid_parties"]);
    expect(
      codes(
        await service.recordNagpraConsent(
          who(w, w.officer),
          w.basket,
          consent({ givenOn: "2026-02-30", uses: ["selling"] }),
        ),
      ),
    ).toEqual(["invalid_day", "invalid_uses"]);
    expect(
      codes(
        await service.recordNagpraConsent(
          who(w, w.officer),
          w.basket,
          consent({ endsOn: "2025-12-31" }),
        ),
      ),
    ).toEqual(["ends_before_given"]);
    expect(
      codes(await service.recordNagpraConsent(who(w, w.officer), w.basket, { other: 1 })),
    ).toEqual(["invalid_request"]);
    const made = ok(
      await service.recordNagpraConsent(
        who(w, w.officer),
        w.basket,
        consent({ uses: ["photography", "exhibition", "exhibition"] }),
      ),
    );
    expect(made.marked).toBe(true);
    expect(made.canChange).toBe(true);
    expect(made.consents).toHaveLength(1);
    const c = made.consents[0];
    expect(c?.uses).toEqual(["exhibition", "photography"]);
    expect(c?.inForce).toEqual(["exhibition", "photography"]);
    expect(c?.parties).toEqual(["Invented Nation", "Invented Lineal Descendant"]);
    // A reader sees it, changes nothing.
    const seen = ok(await service.nagpraConsents(who(w, w.reader), w.basket));
    expect(seen.consents.map((x) => x.id)).toEqual([c?.id]);
    expect(seen.canChange).toBe(false);
    expect(
      codes(
        await service.withdrawNagpraConsent(who(w, w.reader), w.basket, c?.id, { reason: "x" }),
      ),
    ).toEqual(["not_permitted"]);
    // Never changed or deleted in storage, even by the writer.
    await expect(
      s.writer.execute(sql`UPDATE public.record_nagpra_consents SET conditions = 'x'`),
    ).rejects.toThrow();
    await expect(
      s.writer.execute(sql`DELETE FROM public.record_nagpra_consents`),
    ).rejects.toThrow();
    // Withdrawn once, with a reason.
    expect(
      codes(
        await service.withdrawNagpraConsent(who(w, w.officer), w.basket, c?.id, { reason: " " }),
      ),
    ).toEqual(["empty"]);
    const gone = ok(
      await service.withdrawNagpraConsent(who(w, w.officer), w.basket, c?.id, {
        reason: "Invented: recorded on the wrong record.",
      }),
    );
    expect(gone.consents[0]?.withdrawnReason).toBe("Invented: recorded on the wrong record.");
    expect(gone.consents[0]?.inForce).toEqual([]);
    expect(
      codes(
        await service.withdrawNagpraConsent(who(w, w.officer), w.basket, c?.id, { reason: "x" }),
      ),
    ).toEqual(["unknown_consent"]);
    // The tools off: nothing recorded.
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: false }));
    expect(
      codes(await service.recordNagpraConsent(who(w, w.officer), w.basket, consent())),
    ).toEqual(["nagpra_off"]);
    // Still never public: a consent doesn't open a marked record (D-602).
    expect(await isPublic(w, w.basket)).toBe(false);
  });

  it("refuses a marked object on an exhibition or a loan out until a consent in force allows it", async () => {
    await ready();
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
    const root = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const borrower = ok(
      await service.createRecord(root, {
        kind: "agent",
        agentType: "organization",
        title: "Invented borrowing museum",
        templateKey: "t-agent",
        fields: {},
      }),
    ).record.id;
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    ok(
      await service.setNagpraMark(who(w, w.officer), w.basket, {
        mark: { category: "undetermined" },
      }),
    );
    const exhibition = (objects: RecordId[]) => ({
      number: "EX-1",
      title: "Invented exhibition",
      type: "temporary",
      status: "planned",
      opensOn: "2026-03-01",
      closesOn: "2099-06-30",
      curatorIds: [],
      objects: objects.map((recordId) => ({ recordId })),
    });
    // The unmarked paddle goes on; the marked basket doesn't.
    const made = ok(
      await service.saveExhibition(root, null, exhibition([w.draft]), { expectedVersion: 0 }),
    );
    const added = await service.saveExhibition(
      root,
      made.exhibition.id,
      exhibition([w.draft, w.basket]),
      { expectedVersion: 1 },
    );
    expect(codes(added)).toEqual(["nagpra_consent_needed"]);
    expect(added.ok ? [] : added.issues[0]?.path).toEqual(["exhibition", "objects", 1, "recordId"]);
    // A consent for photography only, or one ended, or one given later, allows nothing here.
    for (const extra of [{ uses: ["photography", "loan"] }, { endsOn: "2026-01-11" }]) {
      ok(await service.recordNagpraConsent(who(w, w.officer), w.basket, consent(extra)));
    }
    // Never recorded before the day it was given.
    expect(
      codes(
        await service.recordNagpraConsent(
          who(w, w.officer),
          w.basket,
          consent({ givenOn: "2099-01-01" }),
        ),
      ),
    ).toEqual(["given_later"]);
    // A scan of the marked basket is refused as the basket is.
    expect(
      codes(
        await service.saveExhibition(root, made.exhibition.id, exhibition([w.draft, w.scan]), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["nagpra_consent_needed"]);
    // A move made by hand for a use with no consent is refused too.
    for (const reason of ["research", "exhibition"]) {
      expect(
        codes(
          await service.recordMove(root, {
            recordId: w.basket,
            locationId: "00000000-0000-4000-8000-000000000000",
            movedOn: "2026-06-01",
            reason,
          }),
        ),
      ).toEqual(["nagpra_consent_needed"]);
    }
    expect(
      codes(
        await service.saveExhibition(root, made.exhibition.id, exhibition([w.draft, w.basket]), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["nagpra_consent_needed"]);
    const forShow = ok(
      await service.recordNagpraConsent(who(w, w.officer), w.basket, consent()),
    ).consents.find((x) => x.inForce.includes("exhibition"));
    ok(
      await service.saveExhibition(root, made.exhibition.id, exhibition([w.draft, w.basket]), {
        expectedVersion: 1,
      }),
    );
    // Withdrawn before installing: installing refuses.
    ok(
      await service.withdrawNagpraConsent(who(w, w.officer), w.basket, forShow?.id, {
        reason: "Invented: the parties asked.",
      }),
    );
    expect(
      codes(await service.installExhibition(root, made.exhibition.id, { expectedVersion: 2 })),
    ).toEqual(["nagpra_consent_needed"]);
    // A loan out: refused until a consent allows a loan (the photography-and-loan one does).
    const loan = (items: RecordId[]) => ({
      direction: "out",
      number: "LO-1",
      agentId: borrower,
      beginOn: "2026-06-01",
      endOn: "2099-10-31",
      status: "agreed",
      statusOn: "2026-05-20",
      items: items.map((recordId) => ({ recordId })),
    });
    ok(
      await service.setNagpraMark(who(w, w.officer), w.draft, {
        mark: { category: "undetermined" },
      }),
    );
    const refused = await service.saveLoan(root, null, loan([w.basket, w.draft]), {
      expectedVersion: 0,
    });
    expect(codes(refused)).toEqual(["nagpra_consent_needed"]);
    expect(refused.ok ? [] : refused.issues[0]?.path).toEqual(["loan", "items", 1, "recordId"]);
    const lent = ok(await service.saveLoan(root, null, loan([w.basket]), { expectedVersion: 0 }));
    // Its consent withdrawn: the item doesn't go out.
    const forLoan = ok(await service.nagpraConsents(who(w, w.officer), w.basket)).consents.find(
      (x) => x.inForce.includes("loan"),
    );
    ok(
      await service.withdrawNagpraConsent(who(w, w.officer), w.basket, forLoan?.id, {
        reason: "Invented: the parties asked.",
      }),
    );
    expect(
      codes(
        await service.recordLoanMove(
          root,
          lent.loan.id,
          {
            recordId: w.basket,
            locationId: "00000000-0000-4000-8000-000000000000",
            movedOn: "2026-06-01",
          },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["nagpra_consent_needed"]);
  });
});

describe("NAGPRA handling instructions (T-171b3)", () => {
  it("are shown to anyone who may see the record, and nothing else of the mark", async () => {
    await ready();
    const w = await world();
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    expect(ok(await service.nagpraHandling(who(w, w.cataloger), w.basket))).toEqual({
      recordId: w.basket,
      handling: null,
      canView: false,
    });
    ok(
      await service.setNagpraMark(who(w, w.officer), w.basket, {
        mark: {
          category: "human_remains",
          note: "Invented note.",
          handling: "Gloves; keep covered.",
        },
      }),
    );
    expect(ok(await service.nagpraHandling(who(w, w.watcher), w.basket))).toEqual({
      recordId: w.basket,
      handling: "Gloves; keep covered.",
      canView: false,
    });
    expect(ok(await service.nagpraHandling(who(w, w.reader), w.basket)).canView).toBe(true);
    // A scan is handled as the record it shows.
    expect(ok(await service.nagpraHandling(who(w, w.watcher), w.scan)).handling).toBe(
      "Gloves; keep covered.",
    );
    // A mark of the scan's own that says nothing of handling hides nothing (S-1770).
    ok(
      await service.setNagpraMark(who(w, w.officer), w.scan, {
        mark: { category: "undetermined" },
      }),
    );
    expect(ok(await service.nagpraHandling(who(w, w.watcher), w.scan)).handling).toBe(
      "Gloves; keep covered.",
    );
    // Someone of another site is told there is no such record.
    expect(codes(await service.nagpraHandling(who(w, w.stranger), w.basket))).not.toEqual([]);
    // A mark with no handling instructions says nothing.
    ok(
      await service.setNagpraMark(who(w, w.officer), w.draft, {
        mark: { category: "undetermined" },
      }),
    );
    expect(ok(await service.nagpraHandling(who(w, w.cataloger), w.draft)).handling).toBeNull();
  });
});

describe("a marked record's files, kept from staff without nagpra.view (T-171b3b)", () => {
  it("lists them as kept and refuses every read of them, for the record and its scans", async () => {
    await ready();
    const w = await world();
    // A throwaway files folder (never a real OCULUS_FILES_DIR): every read
    // here is refused or allowed before any content is opened.
    const dir = mkdtempSync(join(tmpdir(), "oculus-t171b3b-"));
    try {
      const files = createService(s.writer, { files: await openFileStore({ dir }) });
      const fileId = newRecordId();
      await s.owner.execute(sql`
        INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
          media_type, original_name, created_by, created_at)
        VALUES (${w.org}::uuid, ${fileId}::uuid, ${w.scan}::uuid, ${"ab".repeat(32)}, 5,
          'image/jpeg', 'basket.jpg', ${actorOf(w.root)}, date_trunc('milliseconds', now()))`);
      const reads = async (user: UserId) => {
        const at = who(w, user);
        return [
          codes(await files.fileContent(at, w.scan, fileId, "download")),
          codes(await files.fileThumbnail(at, w.scan, fileId, "small")),
          codes(await files.preservationCopyContent(at, w.scan, fileId)),
          codes(await files.fileTexts(at, w.scan, fileId)),
        ];
      };
      const listed = async (user: UserId) =>
        ok(await files.listFiles(who(w, user), w.scan)).map((f) => f.nagpraKept);
      // A page's text, found by staff search by a word no field has.
      ok(
        await files.saveFileText(
          who(w, w.root),
          w.scan,
          fileId,
          1,
          { text: "Invented quillwork zigzag.", languages: "eng" },
          { expectedVersion: 0 },
        ),
      );
      const found = async (user: UserId) =>
        ok(await files.searchRecords(who(w, user), "quillwork")).hits.map((h) => h.recordId);
      expect(await found(w.cataloger)).toContain(w.scan);
      // Unmarked: read by anyone who sees the scan.
      expect(await listed(w.cataloger)).toEqual([undefined]);
      for (const codesOf of await reads(w.cataloger)) {
        expect(codesOf).not.toContain("nagpra_restricted");
      }
      ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
      ok(
        await service.setNagpraMark(who(w, w.officer), w.basket, {
          mark: { category: "human_remains" },
        }),
      );
      // Marked (the basket the scan shows): kept from a cataloger, a
      // read-only member and even the site manager.
      for (const user of [w.cataloger, w.watcher, w.manager]) {
        expect(await listed(user)).toEqual([true]);
        for (const codesOf of await reads(user)) expect(codesOf).toEqual(["nagpra_restricted"]);
      }
      // Its page text no longer finds it for them, but still for a holder.
      expect(await found(w.cataloger)).not.toContain(w.scan);
      expect(await found(w.reader)).toContain(w.scan);
      expect(await found(w.root)).toContain(w.scan);
      // Someone of another site still hears of no such record.
      expect(
        codes(await files.fileContent(who(w, w.stranger), w.scan, fileId, "download")),
      ).not.toContain("nagpra_restricted");
      // nagpra.view holders and system managers read them as before.
      for (const user of [w.reader, w.officer, w.root]) {
        expect(await listed(user)).toEqual([undefined]);
        for (const codesOf of await reads(user)) {
          expect(codesOf).not.toContain("nagpra_restricted");
        }
      }
      // The mark taken off: read by everyone again.
      ok(await service.setNagpraMark(who(w, w.officer), w.basket, { mark: null }));
      expect(await listed(w.cataloger)).toEqual([undefined]);
      expect(
        codes(await files.fileContent(who(w, w.cataloger), w.scan, fileId, "download")),
      ).not.toContain("nagpra_restricted");
      // A record marked itself (a scan marked directly) is kept too.
      ok(
        await service.setNagpraMark(who(w, w.officer), w.scan, {
          mark: { category: "undetermined" },
        }),
      );
      expect(await listed(w.watcher)).toEqual([true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
