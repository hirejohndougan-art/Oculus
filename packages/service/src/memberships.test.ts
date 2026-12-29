// Membership levels and memberships through the service (T-142b, D-338),
// over a fresh database as the writer role: levels changed by system
// managers only, their dues shown only with finances.view; an agent's
// memberships read and saved only where the person's donor sites reach the
// agent, an agent out of reach answering like a missing one; a member never
// changed; a retired level kept but never newly chosen; no card number kept.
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
  insertIdentifierType,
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
    const role = `oculus_t142b_writer_${newRecordId().slice(0, 8)}`;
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

const LEVEL = { label: "Family", dues: { amount: "35.00", currency: "USD" }, months: 12 };

describe("membership levels", () => {
  it("are made by system managers only, and their dues shown only with finances.view", async () => {
    const w = await world();
    expect(
      codes(
        await service.saveMembershipLevel(at(w.org, w.donor1), "family", LEVEL, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.saveMembershipLevel(at(w.org, w.manager2), "family", LEVEL, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["not_permitted"]);
    const made = ok(
      await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, { expectedVersion: 0 }),
    );
    expect(made.version).toBe(1);
    expect(made.level.dues).toEqual({ amount: "35.00", currency: "USD" });
    // Making it again is a conflict, and a stale change too.
    expect(
      codes(
        await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["version_conflict"]);
    expect(
      codes(
        await service.saveMembershipLevel(
          at(w.org, w.root),
          "family",
          { ...LEVEL, label: "Families" },
          { expectedVersion: 5 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    // Donor relations reads the levels, without amounts; the treasurer with them.
    const seen = ok(await service.listMembershipLevels(at(w.org, w.donor1)));
    expect(seen.map((l) => l.level.key)).toEqual(["family"]);
    expect(JSON.stringify(seen)).not.toContain("35.00");
    const paid = ok(await service.listMembershipLevels(at(w.org, w.treasurer)));
    expect(paid[0]?.level.dues?.amount).toBe("35.00");
    // A site manager holds finances.view on their site (S-302, D-462).
    expect(JSON.stringify(ok(await service.listMembershipLevels(at(w.org, w.manager2))))).toContain(
      "35.00",
    );
    // A cataloger holds no donor permission at all.
    expect(codes(await service.listMembershipLevels(at(w.org, w.cataloger)))).toEqual([
      "not_permitted",
    ]);
    // Anything else in a level is refused, and so is a bad key.
    expect(
      codes(
        await service.saveMembershipLevel(
          at(w.org, w.root),
          "family",
          { ...LEVEL, organizationId: newOrganizationId() },
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["invalid_request"]);
    expect(
      codes(
        await service.saveMembershipLevel(at(w.org, w.root), "Family!", LEVEL, {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["invalid_key"]);
  });
});

describe("memberships", () => {
  async function withLevels(w: Awaited<ReturnType<typeof world>>) {
    ok(
      await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, { expectedVersion: 0 }),
    );
    ok(
      await service.saveMembershipLevel(
        at(w.org, w.root),
        "old",
        { label: "Old", retired: true },
        { expectedVersion: 0 },
      ),
    );
  }
  const input = (agentId: string, extra: Record<string, unknown> = {}) => ({
    agentId,
    levelKey: "family",
    joinedOn: "2026-03-01",
    expiresOn: "2027-02-28",
    status: "active",
    ...extra,
  });

  it("are saved and read only where the person's donor sites reach the agent", async () => {
    const w = await world();
    await withLevels(w);
    const made = ok(
      await service.saveMembership(at(w.org, w.donor1), null, input(w.ada), { expectedVersion: 0 }),
    );
    expect(made.version).toBe(1);
    expect(made.membership.organizationId).toBe(w.org);
    // Bob is on s2: out of donor1's reach, answered as a missing agent.
    expect(
      codes(
        await service.saveMembership(at(w.org, w.donor1), null, input(w.bob), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    expect(codes(await service.listMemberships(at(w.org, w.donor1), w.bob))).toEqual([
      "unknown_member",
    ]);
    // s2's site manager can't see Ada's, nor read or change her membership.
    expect(codes(await service.listMemberships(at(w.org, w.manager2), w.ada))).toEqual([
      "unknown_member",
    ]);
    expect(
      codes(await service.membershipHistory(at(w.org, w.manager2), made.membership.id)),
    ).toEqual(["unknown_membership"]);
    expect(
      codes(
        await service.saveMembership(
          at(w.org, w.manager2),
          made.membership.id,
          input(w.ada, { status: "cancelled" }),
          { expectedVersion: 1 },
        ),
      ),
    ).toEqual(["unknown_membership"]);
    // An object isn't a member; a malformed ID neither; nor another organization's.
    expect(
      codes(
        await service.saveMembership(at(w.org, w.root), null, input(w.vase), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    expect(codes(await service.listMemberships(at(w.org, w.root), "x"))).toEqual([
      "unknown_member",
    ]);
    const other = await world();
    expect(codes(await service.listMemberships(at(other.org, other.root), w.ada))).toEqual([
      "unknown_member",
    ]);
    expect(
      codes(await service.membershipHistory(at(other.org, other.root), made.membership.id)),
    ).toEqual(["unknown_membership"]);
    // A cataloger: no donor permission.
    expect(codes(await service.listMemberships(at(w.org, w.cataloger), w.ada))).toEqual([
      "not_permitted",
    ]);
    // Read back, and changed at its version, with its history.
    const list = ok(await service.listMemberships(at(w.org, w.donor1), w.ada));
    expect(list.map((m) => m.membership.id)).toEqual([made.membership.id]);
    const renewed = ok(
      await service.saveMembership(
        at(w.org, w.donor1),
        made.membership.id,
        input(w.ada, { renewedOn: "2027-03-01", expiresOn: "2028-02-29" }),
        { expectedVersion: 1 },
      ),
    );
    expect(renewed.version).toBe(2);
    expect(
      codes(
        await service.saveMembership(at(w.org, w.donor1), made.membership.id, input(w.ada), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["version_conflict"]);
    const history = ok(await service.membershipHistory(at(w.org, w.donor1), made.membership.id));
    expect(history.map((v) => v.version)).toEqual([1, 2]);
  });

  it("never changes its member, never newly takes a retired level, and keeps no card number", async () => {
    const w = await world();
    await withLevels(w);
    const made = ok(
      await service.saveMembership(at(w.org, w.root), null, input(w.ada), { expectedVersion: 0 }),
    );
    expect(
      codes(
        await service.saveMembership(at(w.org, w.root), made.membership.id, input(w.bob), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["member_changed"]);
    expect(
      codes(
        await service.saveMembership(at(w.org, w.root), null, input(w.bob, { levelKey: "old" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_level"]);
    expect(
      codes(
        await service.saveMembership(at(w.org, w.root), null, input(w.bob, { levelKey: "none" }), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_level"]);
    expect(
      codes(
        await service.saveMembership(
          at(w.org, w.root),
          null,
          input(w.bob, { note: "Card 4111 1111 1111 1111" }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["card_number"]);
    expect(
      codes(
        await service.saveMembership(
          at(w.org, w.root),
          null,
          { ...input(w.bob), id: made.membership.id },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["invalid_request"]);
    // A level retired after joining stays on the membership.
    ok(
      await service.saveMembershipLevel(
        at(w.org, w.root),
        "family",
        { ...LEVEL, retired: true },
        { expectedVersion: 1 },
      ),
    );
    ok(
      await service.saveMembership(
        at(w.org, w.root),
        made.membership.id,
        input(w.ada, { status: "lapsed" }),
        { expectedVersion: 1 },
      ),
    );
    // The agent can't be deleted while it has a membership.
    const deleted = await service.deleteRecord(
      { organizationId: w.org, actor: actorOf(w.root), siteId: w.s1 },
      w.ada,
      { expectedVersion: 1 },
    );
    expect(codes(deleted)).toContain("has_memberships");
  });
});

describe("renewal reminders (T-142g2)", () => {
  it("list members due within the days asked, and say who a reminder goes to", async () => {
    const w = await world();
    ok(
      await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, { expectedVersion: 0 }),
    );
    const due = ok(
      await service.saveMembership(
        at(w.org, w.root),
        null,
        {
          agentId: w.ada,
          levelKey: "family",
          joinedOn: "2020-01-01",
          expiresOn: "2020-12-31",
          status: "active",
        },
        { expectedVersion: 0 },
      ),
    );
    const later = ok(
      await service.saveMembership(
        at(w.org, w.root),
        null,
        {
          agentId: w.bob,
          levelKey: "family",
          joinedOn: "2020-01-01",
          expiresOn: "2999-12-31",
          status: "active",
        },
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveDonorContact(
        at(w.org, w.root),
        w.ada,
        { email: "ada@example.org" },
        { expectedVersion: 0 },
      ),
    );
    const listed = ok(await service.membershipsDue(at(w.org, w.donor1), 30)).due;
    expect(listed.map((d) => [d.membership.id, d.levelName, d.hasEmail])).toEqual([
      [due.membership.id, "Family", true],
    ]);
    // s2's site manager reaches neither Ada nor her membership.
    expect(ok(await service.membershipsDue(at(w.org, w.manager2), 30)).due).toEqual([]);
    expect(codes(await service.membershipsDue(at(w.org, w.donor1), 999))).toEqual(["invalid_days"]);
    const recipients = ok(
      await service.reminderRecipients(at(w.org, w.donor1), [
        due.membership.id,
        later.membership.id,
      ]),
    );
    expect(recipients.recipients).toEqual([
      {
        membershipId: due.membership.id,
        email: "ada@example.org",
        levelName: "Family",
        expiresOn: "2020-12-31",
      },
      // Bob is on s2: out of reach, said as not found.
      { membershipId: later.membership.id, skipped: "not_found" },
    ]);
    expect(recipients.organizationName).toContain("Invented Members Society");
    expect(codes(await service.reminderRecipients(at(w.org, w.donor1), []))).toEqual([
      "invalid_list",
    ]);
    expect(
      codes(await service.reminderRecipients(at(w.org, w.cataloger), [due.membership.id])),
    ).toEqual(["not_permitted"]);
  });
});

describe("mailing lists (T-142h)", () => {
  it("list each member or contact the person reaches, once", async () => {
    const w = await world();
    ok(
      await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, { expectedVersion: 0 }),
    );
    for (const agentId of [w.ada, w.ada, w.bob]) {
      ok(
        await service.saveMembership(
          at(w.org, w.root),
          null,
          { agentId, levelKey: "family", joinedOn: "2026-01-01", status: "active" },
          { expectedVersion: 0 },
        ),
      );
    }
    ok(
      await service.saveDonorContact(
        at(w.org, w.root),
        w.ada,
        { email: "ada@example.org" },
        { expectedVersion: 0 },
      ),
    );
    const members = ok(await service.mailingList(at(w.org, w.donor1), "members")).people;
    expect(members).toEqual([
      {
        name: "Invented Ada Member",
        level: "Family",
        email: "ada@example.org",
        phone: "",
        address: "",
      },
    ]);
    expect(
      ok(await service.mailingList(at(w.org, w.root), "members")).people.map((m) => m.name),
    ).toEqual(["Invented Ada Member", "Invented Bob Member"]);
    expect(ok(await service.mailingList(at(w.org, w.manager2), "contacts")).people).toEqual([]);
    expect(codes(await service.mailingList(at(w.org, w.donor1), "everyone"))).toEqual([
      "invalid_list",
    ]);
    expect(codes(await service.mailingList(at(w.org, w.cataloger), "members"))).toEqual([
      "not_permitted",
    ]);
  });
});

describe("the member roster and a report over members (T-143d2)", () => {
  it("lists every membership the person reaches, dues only with finances.view", async () => {
    const w = await world();
    ok(
      await service.saveMembershipLevel(at(w.org, w.root), "family", LEVEL, { expectedVersion: 0 }),
    );
    for (const [agentId, status] of [
      [w.ada, "active"],
      [w.ada, "lapsed"],
      [w.bob, "active"],
    ] as const) {
      ok(
        await service.saveMembership(
          at(w.org, w.root),
          null,
          { agentId, levelKey: "family", joinedOn: "2026-01-01", status },
          { expectedVersion: 0 },
        ),
      );
    }
    // Donor relations on site one: Ada's two memberships, no dues.
    const donor = ok(await service.memberRoster(at(w.org, w.donor1)));
    expect(donor.memberships.map((m) => [m.agentTitle, m.membership.status]).sort()).toEqual([
      ["Invented Ada Member", "active"],
      ["Invented Ada Member", "lapsed"],
    ]);
    expect(donor.memberships.every((m) => m.dues === undefined)).toBe(true);
    expect(donor.complete).toBe(true);
    // The treasurer holds finances.view on site one: the dues come too.
    const treasurer = ok(await service.memberRoster(at(w.org, w.treasurer)));
    expect(treasurer.memberships.map((m) => m.dues)).toEqual([
      { amount: "35.00", currency: "USD" },
      { amount: "35.00", currency: "USD" },
    ]);
    expect(ok(await service.memberRoster(at(w.org, w.root))).memberships).toHaveLength(3);
    expect(codes(await service.memberRoster(at(w.org, w.cataloger)))).toEqual(["not_permitted"]);

    // The report over members reads the roster as the person.
    const definition = {
      source: "members",
      columns: ["name", "level", "dues", "status"],
      sort: { column: "status", direction: "asc" },
    };
    const report = ok(await service.runReport(at(w.org, w.donor1), definition));
    expect(report.rows).toEqual([
      ["Invented Ada Member", "Family", "", "Active"],
      ["Invented Ada Member", "Family", "", "Lapsed"],
    ]);
    const paid = ok(await service.runReport(at(w.org, w.treasurer), definition));
    expect(paid.rows.map((r) => r[2])).toEqual(["35.00 USD", "35.00 USD"]);
    expect(codes(await service.runReport(at(w.org, w.cataloger), definition))).toEqual([
      "not_permitted",
    ]);
  });
});

describe("lists longer than one part (S-1952)", () => {
  it("hold everyone the person reaches, wherever in the list they come, and say when they are cut short", async () => {
    const w = await world();
    const root = at(w.org, w.root);
    ok(await service.saveMembershipLevel(root, "family", LEVEL, { expectedVersion: 0 }));
    // Many members of another site, all before Ada by name and by day.
    const others = Array.from({ length: 600 }, () => newRecordId());
    await s.owner.transaction(async (tx) => {
      await tx.execute(sql`
        INSERT INTO public.records
          (id, organization_id, site_id, kind, title, workflow_state, template_key,
           fields, agent_type, version, created_at, updated_at)
        SELECT n.id, r.organization_id, r.site_id, r.kind, 'Invented Aardvark ' || n.id,
               r.workflow_state, r.template_key, r.fields, r.agent_type, 1, r.created_at,
               r.updated_at
        FROM public.records r, unnest(${others}::uuid[]) AS n(id)
        WHERE r.id = ${w.bob}::uuid`);
      await tx.execute(sql`
        INSERT INTO public.record_versions (organization_id, record_id, version, record, actor)
        SELECT organization_id, id, version, public.record_snapshot(r), 'system:direct_sql'
        FROM public.records r WHERE id = ANY (${others}::uuid[])`);
      await tx.execute(sql`
        INSERT INTO public.memberships
          (organization_id, id, agent_id, level_key, definition, created_by, updated_by)
        SELECT ${w.org}::uuid, m.id, m.agent, 'family',
               jsonb_build_object('id', m.id, 'organizationId', ${w.org}::text, 'agentId', m.agent,
                 'levelKey', 'family', 'joinedOn', '2020-01-01', 'expiresOn', '2020-12-31',
                 'status', 'active'),
               ${w.root}::uuid, ${w.root}::uuid
        FROM (SELECT gen_random_uuid() AS id, agent FROM unnest(${others}::uuid[]) AS a(agent)) AS m`);
    });
    ok(
      await s.owner.transaction((q) =>
        insertIdentifierType(q, {
          organizationId: w.org,
          key: "accession_number",
          label: "Accession number",
          uniqueness: "all_time",
          public: false,
        }),
      ),
    );
    // Ada, and someone of the other site who gave a thing kept on Ada's.
    for (const agentId of [w.ada, w.bob]) {
      ok(
        await service.saveMembership(
          root,
          null,
          {
            agentId,
            levelKey: "family",
            joinedOn: "2020-01-01",
            expiresOn: "2021-06-30",
            status: "active",
          },
          { expectedVersion: 0 },
        ),
      );
    }
    ok(
      await service.createAccession(root, {
        number: { type: "accession_number", value: "2026.001" },
        sourceAgent: { recordId: w.bob, label: "Invented Bob Member" },
        receivedOn: "2026-01-02",
        method: "gift",
        materials: "One invented vase",
        deedStatus: "missing",
        records: [{ recordId: w.vase, label: "Vase" }],
      }),
    );
    const donor = at(w.org, w.donor1);
    const both = ["Invented Ada Member", "Invented Bob Member"];
    const due = ok(await service.membershipsDue(donor, 30));
    expect(due.due.map((d) => d.agentTitle).sort()).toEqual(both);
    expect(due.more).toBe(false);
    const list = ok(await service.mailingList(donor, "members"));
    expect(list.people.map((p) => p.name)).toEqual(both);
    expect(list.more).toBe(false);
    const roster = ok(await service.memberRoster(donor));
    expect(roster.memberships.map((m) => m.agentTitle)).toEqual(both);
    expect(roster.complete).toBe(true);
    // Everyone: the first 200 due, and that there are more.
    const all = ok(await service.membershipsDue(root, 30));
    expect([all.due.length, all.more]).toEqual([200, true]);
    expect(ok(await service.mailingList(root, "members")).people).toHaveLength(602);
  }, 60_000);
});
