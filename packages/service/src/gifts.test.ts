// Gifts, funds and campaigns through the service (T-142c, D-338), over a
// fresh database as the writer role: funds and campaigns changed with
// finances.edit only, a goal and totals shown only to those who may see
// amounts; an agent's gifts read where the donor sites reach the agent, their
// amounts only where finances.view reaches it, saved only with donors.edit
// and finances.edit; a giver never changed; a voided gift in no total.
// Every person, site and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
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
    const role = `oculus_t142c_writer_${newRecordId().slice(0, 8)}`;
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

const at = (organizationId: OrganizationId, userId: UserId) => ({
  organizationId,
  actor: actorOf(userId),
});

let count = 0;

async function world() {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Members Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-agent",
      organizationId: org,
      label: "People",
      appliesTo: ["agent", "object"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented members one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented members two ${tag}`);
  const donor1 = await folks.member(org, `donor1-${tag}`);
  await grant(service, root, org, { userId: donor1, role: "donor_relations", siteId: s1 });
  const manager2 = await folks.member(org, `manager2-${tag}`);
  await grant(service, root, org, { userId: manager2, role: "site_manager", siteId: s2 });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  await s.owner.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${org}::uuid, 'treasurer', 'Invented treasurer',
            ARRAY['donors.view', 'donors.edit', 'finances.view', 'finances.edit'],
            ${root}::uuid)`);
  const treasurer = await folks.member(org, `treasurer-${tag}`);
  await grant(service, root, org, { userId: treasurer, role: "treasurer", siteId: s1 });
  const make = async (siteId: SiteId, kind: string, title: string) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        kind === "agent"
          ? { kind, agentType: "person", title, templateKey: "t-agent", fields: {} }
          : { kind, title, templateKey: "t-agent", fields: {} },
      ),
    ).record.id;
  const ada = await make(s1, "agent", "Invented Ada Member");
  const bob = await make(s2, "agent", "Invented Bob Member");
  const vase = await make(s1, "object", "Invented vase");
  return { org, root, s1, s2, donor1, manager2, cataloger, treasurer, ada, bob, vase };
}

const gift = (agentId: string, extra: Record<string, unknown> = {}) => ({
  agentId,
  receivedOn: "2026-03-01",
  amount: { amount: "100.00", currency: "USD" },
  method: "cheque",
  chequeNumber: "10423",
  fundKey: "general",
  campaignKey: "roof",
  ...extra,
});

async function withDesignations(w: Awaited<ReturnType<typeof world>>) {
  ok(
    await service.saveGiftDesignation(
      at(w.org, w.treasurer),
      "fund",
      "general",
      { label: "General" },
      { expectedVersion: 0 },
    ),
  );
  ok(
    await service.saveGiftDesignation(
      at(w.org, w.root),
      "campaign",
      "roof",
      { label: "Roof appeal", goal: { amount: "5000", currency: "USD" } },
      { expectedVersion: 0 },
    ),
  );
  ok(
    await service.saveGiftDesignation(
      at(w.org, w.root),
      "fund",
      "old",
      { label: "Old", retired: true },
      { expectedVersion: 0 },
    ),
  );
}

describe("funds and campaigns", () => {
  it("are changed with finances.edit only; goals and totals only for those who may see amounts", async () => {
    const w = await world();
    expect(
      codes(
        await service.saveGiftDesignation(
          at(w.org, w.donor1),
          "fund",
          "general",
          { label: "General" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        // A cataloger holds no Finances; a site manager does since S-302 (D-462).
        await service.saveGiftDesignation(
          at(w.org, w.cataloger),
          "fund",
          "general",
          { label: "General" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["not_permitted"]);
    await withDesignations(w);
    expect(
      codes(
        await service.saveGiftDesignation(
          at(w.org, w.root),
          "pledge",
          "x",
          { label: "X" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["invalid_kind"]);
    ok(await service.saveGift(at(w.org, w.treasurer), null, gift(w.ada), { expectedVersion: 0 }));
    ok(
      await service.saveGift(
        at(w.org, w.root),
        null,
        gift(w.bob, { amount: { amount: "50", currency: "USD" } }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveGift(
        at(w.org, w.root),
        null,
        gift(w.bob, {
          amount: { amount: "7", currency: "USD" },
          voided: true,
          note: "Recorded twice.",
        }),
        { expectedVersion: 0 },
      ),
    );
    // Bob's site's manager sees his gifts' amounts (S-302, D-462).
    expect(JSON.stringify(ok(await service.listGifts(at(w.org, w.manager2), w.bob)))).toContain(
      '"50',
    );
    // Donor relations sees the campaign, not its goal or totals.
    const seen = ok(await service.listGiftDesignations(at(w.org, w.donor1), "campaign"));
    expect(JSON.stringify(seen)).not.toContain("5000");
    expect(seen[0]?.totals).toBeUndefined();
    // The treasurer holds finances.view on one site only: the goal, but no totals.
    const one = ok(await service.listGiftDesignations(at(w.org, w.treasurer), "campaign"));
    expect(one[0]?.designation).toMatchObject({ goal: { amount: "5000" } });
    expect(one[0]?.totals).toBeUndefined();
    // A system manager sees every amount: the totals, the voided gift left out.
    const all = ok(await service.listGiftDesignations(at(w.org, w.root), "campaign"));
    expect(all[0]?.totals).toEqual([{ amount: "150.00", currency: "USD" }]);
    expect(all[0]?.gifts).toBe(2);
    const funds = ok(await service.listGiftDesignations(at(w.org, w.root), "fund"));
    expect(funds.find((f) => f.designation.key === "old")?.totals).toEqual([]);
    // A voided gift stays voided, with its amount.
    const bobs = ok(await service.listGifts(at(w.org, w.root), w.bob));
    const voided = bobs.find((g) => g.gift.voided === true);
    if (voided === undefined) throw new Error("no voided gift");
    const again = {
      ...gift(w.bob, { amount: { amount: "7", currency: "USD" } }),
      note: "Recorded twice.",
    };
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), voided.gift.id, again, { expectedVersion: 1 }),
      ),
    ).toEqual(["voided_gift"]);
    expect(
      codes(
        await service.saveGift(
          at(w.org, w.root),
          voided.gift.id,
          { ...again, voided: true, amount: { amount: "8", currency: "USD" } },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["voided_gift"]);
    ok(
      await service.saveGift(
        at(w.org, w.root),
        voided.gift.id,
        { ...again, voided: true, note: "Recorded twice by mistake." },
        { expectedVersion: 1 },
      ),
    );
    expect(codes(await service.listGiftDesignations(at(w.org, w.cataloger), "fund"))).toEqual([
      "not_permitted",
    ]);
  });
});

describe("gifts", () => {
  it("are read where the donor sites reach the giver, amounts only with finances.view there", async () => {
    const w = await world();
    await withDesignations(w);
    const made = ok(
      await service.saveGift(at(w.org, w.treasurer), null, gift(w.ada), { expectedVersion: 0 }),
    );
    expect(made.gift).toMatchObject({ amount: { amount: "100.00" } });
    // Donor relations on s1: Ada's gift, without its amount.
    const listed = ok(await service.listGifts(at(w.org, w.donor1), w.ada));
    expect(listed.map((g) => g.gift.id)).toEqual([made.gift.id]);
    expect(JSON.stringify(listed)).not.toContain("100.00");
    expect(
      JSON.stringify(ok(await service.giftHistory(at(w.org, w.donor1), made.gift.id))),
    ).not.toContain("100.00");
    // Donor relations can't record a gift: no finances.edit.
    expect(
      codes(await service.saveGift(at(w.org, w.donor1), null, gift(w.ada), { expectedVersion: 0 })),
    ).toEqual(["not_permitted"]);
    // The treasurer (s1) can't reach Bob (s2): as missing.
    expect(
      codes(
        await service.saveGift(at(w.org, w.treasurer), null, gift(w.bob), { expectedVersion: 0 }),
      ),
    ).toEqual(["unknown_agent"]);
    expect(codes(await service.listGifts(at(w.org, w.treasurer), w.bob))).toEqual([
      "unknown_member",
    ]);
    // s2's site manager can't read Ada's gift, nor its history.
    expect(codes(await service.listGifts(at(w.org, w.manager2), w.ada))).toEqual([
      "unknown_member",
    ]);
    expect(codes(await service.giftHistory(at(w.org, w.manager2), made.gift.id))).toEqual([
      "unknown_gift",
    ]);
    const other = await world();
    expect(codes(await service.giftHistory(at(other.org, other.root), made.gift.id))).toEqual([
      "unknown_gift",
    ]);
    expect(
      codes(
        await service.saveGift(at(other.org, other.root), made.gift.id, gift(w.ada), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_gift"]);
    // Changed at its version; the giver never changes.
    ok(
      await service.saveGift(
        at(w.org, w.treasurer),
        made.gift.id,
        gift(w.ada, { acknowledgedOn: "2026-03-04" }),
        { expectedVersion: 1 },
      ),
    );
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), made.gift.id, gift(w.bob), {
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["giver_changed"]);
    expect(
      codes(
        await service.saveGift(at(w.org, w.treasurer), made.gift.id, gift(w.ada), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["version_conflict"]);
    // A retired fund isn't newly chosen; an unknown campaign neither; no account numbers.
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), null, gift(w.ada, { fundKey: "old" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_fund"]);
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), null, gift(w.ada, { campaignKey: "none" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_campaign"]);
    expect(
      codes(
        await service.saveGift(
          at(w.org, w.root),
          null,
          gift(w.ada, { chequeNumber: "123456789012345" }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["invalid_cheque_number"]);
    expect(
      codes(await service.saveGift(at(w.org, w.root), null, gift(w.vase), { expectedVersion: 0 })),
    ).toEqual(["unknown_agent"]);
  });
});

describe("pledges (T-142d)", () => {
  const pledge = (agentId: string, extra: Record<string, unknown> = {}) => ({
    agentId,
    pledgedOn: "2026-01-15",
    total: { amount: "300.00", currency: "USD" },
    schedule: "monthly",
    installments: 3,
    firstDueOn: "2026-02-01",
    fundKey: "general",
    status: "open",
    ...extra,
  });

  it("are paid by gifts of the same giver and currency, standing shown only with finances.view", async () => {
    const w = await world();
    await withDesignations(w);
    expect(
      codes(
        await service.savePledge(at(w.org, w.donor1), null, pledge(w.ada), { expectedVersion: 0 }),
      ),
    ).toEqual(["not_permitted"]);
    const made = ok(
      await service.savePledge(at(w.org, w.treasurer), null, pledge(w.ada), { expectedVersion: 0 }),
    );
    const id = made.pledge.id;
    ok(
      await service.saveGift(at(w.org, w.treasurer), null, gift(w.ada, { pledgeId: id }), {
        expectedVersion: 0,
      }),
    );
    // Another giver's, or another currency: refused.
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), null, gift(w.bob, { pledgeId: id }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_pledge"]);
    expect(
      codes(
        await service.saveGift(
          at(w.org, w.root),
          null,
          gift(w.ada, { pledgeId: id, amount: { amount: "5", currency: "CAD" } }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["unknown_pledge"]);
    const seen = ok(await service.listPledges(at(w.org, w.treasurer), w.ada));
    expect(seen[0]?.standing?.paid).toEqual({ amount: "100.00", currency: "USD" });
    expect(seen[0]?.standing?.remaining).toEqual({ amount: "200.00", currency: "USD" });
    // Donor relations: the pledge, no total, no standing.
    const plain = ok(await service.listPledges(at(w.org, w.donor1), w.ada));
    expect(plain[0]?.standing).toBeUndefined();
    expect(JSON.stringify(plain)).not.toContain("300.00");
    expect(JSON.stringify(ok(await service.pledgeHistory(at(w.org, w.donor1), id)))).not.toContain(
      "300.00",
    );
    // Out of reach: as missing.
    expect(codes(await service.listPledges(at(w.org, w.manager2), w.ada))).toEqual([
      "unknown_member",
    ]);
    expect(codes(await service.pledgeHistory(at(w.org, w.manager2), id))).toEqual([
      "unknown_pledge",
    ]);
    expect(
      codes(
        await service.savePledge(at(w.org, w.treasurer), null, pledge(w.bob), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    // The giver and the currency never change; a cancelled pledge takes no new gift.
    expect(
      codes(await service.savePledge(at(w.org, w.root), id, pledge(w.bob), { expectedVersion: 1 })),
    ).toEqual(["giver_changed"]);
    expect(
      codes(
        await service.savePledge(
          at(w.org, w.root),
          id,
          pledge(w.ada, { total: { amount: "300", currency: "CAD" } }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["currency_changed"]);
    ok(
      await service.savePledge(at(w.org, w.root), id, pledge(w.ada, { status: "cancelled" }), {
        expectedVersion: 1,
      }),
    );
    expect(
      codes(
        await service.saveGift(at(w.org, w.root), null, gift(w.ada, { pledgeId: id }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_pledge"]);
  });
});

describe("gifts by year (T-142h)", () => {
  it("only for those who see every amount, voided gifts left out", async () => {
    const w = await world();
    await withDesignations(w);
    ok(await service.saveGift(at(w.org, w.root), null, gift(w.ada), { expectedVersion: 0 }));
    ok(
      await service.saveGift(
        at(w.org, w.root),
        null,
        gift(w.bob, { receivedOn: "2025-06-01", amount: { amount: "5", currency: "USD" } }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveGift(
        at(w.org, w.root),
        null,
        gift(w.bob, { voided: true, note: "Twice." }),
        { expectedVersion: 0 },
      ),
    );
    expect(ok(await service.giftsByYear(at(w.org, w.root)))).toEqual([
      { year: "2026", total: { amount: "100.00", currency: "USD" }, gifts: 1 },
      { year: "2025", total: { amount: "5.00", currency: "USD" }, gifts: 1 },
    ]);
    expect(codes(await service.giftsByYear(at(w.org, w.treasurer)))).toEqual(["not_permitted"]);
    expect(codes(await service.giftsByYear(at(w.org, w.donor1)))).toEqual(["not_permitted"]);
  });
});

describe("a custom report over donors (T-143d, D-465)", () => {
  it("runs with the donor list's own read: donors.view needed", async () => {
    const w = await world();
    const definition = { source: "donors", columns: ["name", "accessions"] };
    expect(codes(await service.runReport(at(w.org, w.cataloger), definition))).toEqual([
      "not_permitted",
    ]);
    const seen = ok(await service.runReport(at(w.org, w.donor1), definition));
    expect(seen.columns.map((c) => c.key)).toEqual(["name", "accessions"]);
    // A loan report reads the loans screen's list, which a cataloger may.
    const loans = ok(
      await service.runReport(at(w.org, w.cataloger), { source: "loans", columns: ["number"] }),
    );
    expect(loans.total).toBe(0);
  });
});
