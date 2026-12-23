// Community records through the service (T-174, D-661), over a fresh
// database as the writer role: who may write, publish, send back and
// withdraw; only one in review is published, by the service and by the
// database itself; a change of published words goes back to review; its own
// protocol, and what a protocol's change shows again; what someone who may
// only look sees; invitations; a deleted record's descriptions come back
// waiting for review; and no export of the record carries any of it. Every
// name here is invented.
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
  readPublicCommunityRecords,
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
    const roles = [`oculus_t174_writer_${suffix}`, `oculus_t174_svc_reader_${suffix}`];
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
  manager: UserId;
  cataloger: UserId;
  watcher: UserId;
  stranger: UserId;
  root: UserId;
  fonds: RecordId;
  draft: RecordId;
}

const BASE = "https://archive.example.org/records/";
const WORD = "quillfeather";
let count = 0;

async function world(): Promise<World> {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-unit",
      organizationId: org,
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
  const root = folks.root;
  ok(
    await service.saveDublinCoreMapping(
      { organizationId: org, actor: actorOf(root) },
      "t-unit",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const person = async (name: string, role: string, siteId: SiteId) => {
    const id = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId: id, role, siteId } as Parameters<typeof grant>[3]);
    return id;
  };
  const manager = await person("manager", "site_manager", site);
  const cataloger = await person("cataloger", "cataloger", site);
  const watcher = await person("watcher", "read_only", site);
  const stranger = await person("stranger", "cataloger", otherSite);
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const make = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "fonds",
        title,
        templateKey: "t-unit",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      }),
    ).record.id;
  const fonds = await make("Invented river fonds");
  ok(await service.publish(at, fonds, { expectedVersion: 1 }));
  const draft = await make("Invented hidden fonds");
  return { org, site, otherSite, manager, cataloger, watcher, stranger, root, fonds, draft };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const words = (more: Record<string, unknown> = {}) => ({
  voice: "community",
  credit: "Invented River People",
  title: `The ${WORD} papers`,
  description: `Kept by the ${WORD} keepers.`,
  staffNote: "Ask the elders first.",
  contactEmail: "contact@river.example",
  ...more,
});

async function add(w: World, record = w.fonds, more: Record<string, unknown> = {}) {
  const made = ok(
    await service.saveCommunityRecord(who(w, w.cataloger), record, null, words(more)),
  );
  const last = made.communityRecords.at(-1);
  if (last === undefined) throw new Error("not made");
  return last;
}
async function now(w: World, id: string, record = w.fonds) {
  const view = ok(await service.communityRecords(who(w, w.manager), record));
  const found = view.communityRecords.find((c) => c.id === id);
  if (found === undefined) throw new Error("not there");
  return found;
}
async function move(w: World, user: UserId, id: string, action: string, more = {}) {
  const { version } = await now(w, id);
  return service.moveCommunityRecord(who(w, user), w.fonds, id, { action, version, ...more });
}
async function publicly(w: World, record = w.fonds): Promise<string[]> {
  return (await readPublicCommunityRecords(s.reader, w.org, w.site, record)).map((c) => c.id);
}
async function live(w: World): Promise<string> {
  const { id } = await add(w);
  ok(await move(w, w.cataloger, id, "submit"));
  ok(await move(w, w.manager, id, "publish"));
  expect(await publicly(w)).toEqual([id]);
  return id;
}

describe("community records (T-174): their review", () => {
  it("are written by an editor and published only from review, by a publisher", async () => {
    const w = await world();
    const made = await add(w);
    expect(made).toMatchObject({ state: "draft", version: 1, invited: false, shown: false });
    // Not from a draft, whoever asks.
    expect(codes(await move(w, w.manager, made.id, "publish"))).toEqual(["review_required"]);
    ok(await move(w, w.cataloger, made.id, "submit"));
    expect(codes(await move(w, w.cataloger, made.id, "publish"))).toEqual(["not_permitted"]);
    expect(codes(await move(w, w.cataloger, made.id, "return"))).toEqual(["not_permitted"]);
    expect(await publicly(w)).toEqual([]);
    ok(await move(w, w.manager, made.id, "return", { note: "Whose words are these?" }));
    expect((await now(w, made.id)).state).toBe("draft");
    ok(await move(w, w.cataloger, made.id, "submit"));
    ok(await move(w, w.manager, made.id, "publish"));
    expect(await now(w, made.id)).toMatchObject({ state: "published", shown: true });
    expect(await publicly(w)).toEqual([made.id]);
    expect(codes(await move(w, w.cataloger, made.id, "withdraw"))).toEqual(["not_permitted"]);
    expect(codes(await move(w, w.manager, made.id, "publish"))).toEqual(["invalid_transition"]);
    ok(await move(w, w.manager, made.id, "withdraw"));
    expect(await publicly(w)).toEqual([]);

    const history = ok(await service.communityRecordHistory(who(w, w.cataloger), w.fonds));
    expect(history.map((e) => [e.action, e.note])).toEqual([
      ["withdrawn", ""],
      ["published", ""],
      ["submitted", ""],
      ["returned", "Whose words are these?"],
      ["submitted", ""],
      ["made", ""],
    ]);
  });

  it("go back to review when published words change, and only a publisher changes them", async () => {
    const w = await world();
    const id = await live(w);
    const { version } = await now(w, id);
    const save = (user: UserId, given: Record<string, unknown>, v = version) =>
      service.saveCommunityRecord(who(w, user), w.fonds, id, given, v);
    expect(codes(await save(w.cataloger, words({ title: "Other" })))).toEqual(["not_permitted"]);
    // Staff's note alone changes nothing the public reads.
    ok(await save(w.cataloger, words({ staffNote: "They called back." })));
    expect((await now(w, id)).state).toBe("published");
    expect(await publicly(w)).toEqual([id]);
    // From an older reading: refused, nothing lost.
    expect(codes(await save(w.manager, words({ title: "Other" })))).toEqual(["version_conflict"]);
    ok(await save(w.manager, words({ title: "Other" }), version + 1));
    expect(await now(w, id)).toMatchObject({ state: "review", title: "Other" });
    expect(await publicly(w)).toEqual([]);
  });

  it("hold in the database itself, whoever writes", async () => {
    const w = await world();
    const { id } = await add(w);
    const publishIt = sql`
      UPDATE public.community_records
      SET state = 'published', published_at = now(), published_by = ${w.root}::uuid
      WHERE id = ${id}::uuid`;
    await expect(s.writer.execute(publishIt)).rejects.toThrow(/in review/u);
    ok(await move(w, w.cataloger, id, "submit"));
    await expect(
      s.writer.execute(sql`
        UPDATE public.community_records
        SET state = 'published', published_at = now(), published_by = ${w.root}::uuid, title = 'X'
        WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/as it was reviewed/u);
    await s.writer.execute(publishIt);
    await expect(
      s.writer.execute(sql`
        UPDATE public.community_records SET description = 'X' WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/as it was reviewed/u);
    await expect(
      s.writer.execute(sql`UPDATE public.community_records SET record_id = ${w.draft}::uuid
                           WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/stays with its record/u);
    // The log is only added to.
    await expect(
      s.writer.execute(sql`DELETE FROM public.community_record_events`),
    ).rejects.toThrow();
    await expect(
      s.owner.execute(sql`UPDATE public.community_record_events SET note = 'X'`),
    ).rejects.toThrow(/never changed/u);
  });

  it("are removed only when not published", async () => {
    const w = await world();
    const id = await live(w);
    const remove = (user: UserId) => service.removeCommunityRecord(who(w, user), w.fonds, id);
    expect(codes(await remove(w.manager))).toEqual(["published"]);
    ok(await move(w, w.manager, id, "withdraw"));
    expect(codes(await remove(w.watcher))).toEqual(["not_permitted"]);
    expect(ok(await remove(w.cataloger)).communityRecords).toEqual([]);
    expect(codes(await remove(w.cataloger))).toEqual(["unknown_community_record"]);
  });
});

describe("community records (T-174): who sees them", () => {
  it("show someone who may only look the public ones, without staff's note or the contact", async () => {
    const w = await world();
    const id = await live(w);
    await add(w, w.fonds, { title: "Still a draft" });
    const seen = ok(await service.communityRecords(who(w, w.watcher), w.fonds));
    expect(seen).toMatchObject({ canEdit: false, canPublish: false, invitations: [] });
    expect(seen.communityRecords.map((c) => [c.id, c.staffNote, c.contactEmail])).toEqual([
      [id, "", null],
    ]);
    const whole = ok(await service.communityRecords(who(w, w.cataloger), w.fonds));
    expect(whole).toMatchObject({ canEdit: true, canPublish: false });
    expect(whole.communityRecords.map((c) => c.contactEmail)).toEqual([
      "contact@river.example",
      "contact@river.example",
    ]);
    // Someone of another site, or another organization's record: no such record.
    for (const user of [w.stranger]) {
      expect(codes(await service.communityRecords(who(w, user), w.fonds))).toEqual([
        "unknown_record",
      ]);
      expect(
        codes(await service.saveCommunityRecord(who(w, user), w.fonds, null, words())),
      ).toEqual(["unknown_record"]);
    }
    const elsewhere = await world();
    expect(codes(await service.communityRecords(who(elsewhere, w.root), w.fonds))).toEqual([
      "unknown_record",
    ]);
    // Another record's description isn't reached through this one.
    const other = await add(w, w.draft);
    expect(
      codes(
        await service.moveCommunityRecord(who(w, w.manager), w.fonds, other.id, {
          action: "submit",
          version: 1,
        }),
      ),
    ).toEqual(["unknown_community_record"]);
  });

  it("list a site's waiting ones for those who work on its whole catalog", async () => {
    const w = await world();
    const { id } = await add(w);
    ok(await move(w, w.cataloger, id, "submit"));
    const waiting = (user: UserId, site = w.site) =>
      service.waitingCommunityRecords(who(w, user), site);
    expect(ok(await waiting(w.manager)).map((c) => [c.id, c.recordTitle, c.credit])).toEqual([
      [id, "Invented river fonds", "Invented River People"],
    ]);
    expect(ok(await waiting(w.root, w.otherSite))).toEqual([]);
    expect(codes(await waiting(w.stranger))).toEqual(["unknown_site"]);
    expect(codes(await waiting(w.watcher))).toEqual(["unknown_site"]);
  });

  it("are in no form of the record's own output or finding aid", async () => {
    const w = await world();
    const read = async () =>
      JSON.stringify(
        ok(await readPublicRecord(s.reader, w.org, w.site, w.fonds, { baseUrl: BASE })),
      );
    const aid = async () =>
      ok(await service.exportFindingAid(who(w, w.root), w.fonds)).xml.replace(
        /<(date|change|revision|maintenance)[\s\S]*?<\/\1[a-z]*>/gu,
        "",
      );
    const before = [await read(), await aid()];
    await live(w);
    const after = [await read(), await aid()];
    // Its Dublin Core, JSON-LD and OAI-PMH record, whole.
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toContain(WORD);
    expect(after[1]).not.toContain("Invented River People");
  });

  it("are lines in the audit trail, naming who it is credited to, never its words", async () => {
    const w = await world();
    await live(w);
    const lines = async (user: UserId) =>
      ok(await service.auditTrail(who(w, user), { record: w.fonds })).entries.flatMap((e) =>
        e.type === "community_record" ? [[e.action, e.credit, e.title]] : [],
      );
    expect(await lines(w.root)).toEqual(
      ["published", "submitted", "made"].map((a) => [
        a,
        "Invented River People",
        "Invented river fonds",
      ]),
    );
    expect(await lines(w.stranger)).toEqual([]);
    expect(JSON.stringify(ok(await service.auditTrail(who(w, w.root), {})))).not.toContain(WORD);
  });
});

describe("community records (T-174): their own protocol", () => {
  const protocol = async (w: World, value: Record<string, unknown>, id: string | null = null) =>
    service.saveCulturalProtocol(who(w, w.manager), w.site, id, value);

  it("is put on by an editor, and changed or taken off by a publisher", async () => {
    const w = await world();
    const id = await live(w);
    const kept = ok(await protocol(w, { name: "Kin", access: "group" }))[0]?.id ?? "";
    const put = (user: UserId, protocolId: string | null) =>
      service.setCommunityRecordProtocol(who(w, user), w.fonds, id, { protocolId });
    expect(codes(await put(w.watcher, kept))).toEqual(["not_permitted"]);
    ok(await put(w.cataloger, kept));
    expect(await now(w, id)).toMatchObject({
      state: "published",
      shown: false,
      protocol: { id: kept, name: "Kin", access: "group" },
    });
    expect(await publicly(w)).toEqual([]);
    // Someone who may only look isn't told there is one.
    expect(ok(await service.communityRecords(who(w, w.watcher), w.fonds)).communityRecords).toEqual(
      [],
    );
    expect(codes(await put(w.cataloger, null))).toEqual(["not_permitted"]);
    ok(await put(w.manager, null));
    expect(await publicly(w)).toEqual([id]);
    // Another site's protocol, or none by that ID.
    const theirs =
      ok(
        await service.saveCulturalProtocol(who(w, w.root), w.otherSite, null, {
          name: "Theirs",
          access: "group",
        }),
      )[0]?.id ?? "";
    expect(codes(await put(w.manager, theirs))).toEqual(["other_site"]);
    expect(codes(await put(w.manager, newRecordId()))).toEqual(["unknown_protocol"]);
    await expect(
      s.writer.execute(sql`UPDATE public.community_records SET protocol_id = ${theirs}::uuid
                           WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/own site/u);
  });

  it("stays while a description is under it, and hiding less takes permission to publish", async () => {
    const w = await world();
    const id = await live(w);
    const kept = ok(await protocol(w, { name: "Kin", access: "group" }))[0]?.id ?? "";
    ok(
      await service.setCommunityRecordProtocol(who(w, w.manager), w.fonds, id, {
        protocolId: kept,
      }),
    );
    expect(codes(await service.removeCulturalProtocol(who(w, w.manager), w.site, kept))).toEqual([
      "protocol_in_use",
    ]);
    // A deployment's own rule on what goes public is asked before it is shown again.
    const asked: string[] = [];
    const strict = createService(s.writer, {
      mayChangePublicOutput: (_tx, request) => {
        asked.push(`${request.change} ${request.recordId}`);
        return Promise.resolve({
          ok: false as const,
          issues: [{ path: [], code: "not_permitted", message: "Not here." }],
        });
      },
    });
    expect(
      codes(
        await strict.saveCulturalProtocol(who(w, w.manager), w.site, kept, {
          name: "Kin",
          access: "open",
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(asked).toEqual([`publish ${w.fonds}`]);
    expect(await publicly(w)).toEqual([]);
    ok(await protocol(w, { name: "Kin", access: "open" }, kept));
    expect(await publicly(w)).toEqual([id]);
  });

  it("asks the deployment's rule before publishing and withdrawing", async () => {
    const w = await world();
    const { id } = await add(w);
    ok(await move(w, w.cataloger, id, "submit"));
    const strict = createService(s.writer, {
      mayChangePublicOutput: () =>
        Promise.resolve({
          ok: false as const,
          issues: [{ path: [], code: "not_permitted", message: "Not here." }],
        }),
    });
    const { version } = await now(w, id);
    expect(
      codes(
        await strict.moveCommunityRecord(who(w, w.manager), w.fonds, id, {
          action: "publish",
          version,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(await publicly(w)).toEqual([]);
  });
});

describe("community records (T-174): invitations", () => {
  const open = { voice: "person", invited: "Invented Ada" };
  const PUBLIC = (w: World) => ({
    organizationId: w.org,
    actor: "system:community-record",
  });

  it("are made and withdrawn by editors, their secret told once and never kept", async () => {
    const w = await world();
    expect(codes(await service.inviteCommunityRecord(who(w, w.watcher), w.fonds, open))).toEqual([
      "not_permitted",
    ]);
    const { token, invitation } = ok(
      await service.inviteCommunityRecord(who(w, w.cataloger), w.fonds, open),
    );
    const kept = JSON.stringify(
      await s.owner.rows(sql`SELECT * FROM public.community_invitations
                             WHERE id = ${invitation.id}::uuid`),
    );
    expect(kept).not.toContain(token);
    const view = ok(await service.communityRecords(who(w, w.cataloger), w.fonds));
    expect(view.invitations.map((i) => i.invited)).toEqual(["Invented Ada"]);
    // The public host's operations are for it alone.
    expect(codes(await service.communityInvitationForLink(who(w, w.root), w.site, token))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(await service.receiveCommunityRecord(who(w, w.root), w.site, token, words())),
    ).toEqual(["not_permitted"]);
    // Not on another site's host.
    expect(codes(await service.communityInvitationForLink(PUBLIC(w), w.otherSite, token))).toEqual([
      "unknown_link",
    ]);
    ok(await service.withdrawCommunityInvitation(who(w, w.cataloger), w.fonds, invitation.id));
    expect(codes(await service.receiveCommunityRecord(PUBLIC(w), w.site, token, words()))).toEqual([
      "unknown_link",
    ]);
  });

  it("take one description each, even sent twice at once, as whose it was made for", async () => {
    const w = await world();
    const { token } = ok(await service.inviteCommunityRecord(who(w, w.cataloger), w.fonds, open));
    const sent = await Promise.all(
      [1, 2, 3].map(() =>
        service.receiveCommunityRecord(PUBLIC(w), w.site, token, words({ voice: "community" })),
      ),
    );
    expect(sent.filter((r) => r.ok)).toHaveLength(1);
    const view = ok(await service.communityRecords(who(w, w.cataloger), w.fonds));
    expect(view.communityRecords.map((c) => [c.voice, c.state, c.invited])).toEqual([
      ["person", "review", true],
    ]);
    expect(view.invitations).toEqual([]);
    const [last] = ok(await service.communityRecordHistory(who(w, w.cataloger), w.fonds));
    expect(last).toMatchObject({ action: "received", actor: null });
  });
});

describe("community records (T-174): a deleted record put back", () => {
  it("has them again, each waiting for review, under its protocol", async () => {
    const w = await world();
    const root = { organizationId: w.org, actor: actorOf(w.root) };
    const shown = await add(w, w.draft, { title: "Reviewed" });
    for (const action of ["submit", "publish"]) {
      const { version } = await now(w, shown.id, w.draft);
      ok(await service.moveCommunityRecord(root, w.draft, shown.id, { action, version }));
    }
    const kin = ok(
      await service.saveCulturalProtocol(root, w.site, null, { name: "Kin", access: "group" }),
    )[0]?.id;
    ok(await service.setCommunityRecordProtocol(root, w.draft, shown.id, { protocolId: kin }));
    const gone = ok(
      await service.saveCulturalProtocol(root, w.site, null, { name: "Old", access: "group" }),
    ).find((p) => p.name === "Old")?.id;
    const early = await add(w, w.draft, { title: "Early words" });
    ok(await service.setCommunityRecordProtocol(root, w.draft, early.id, { protocolId: gone }));
    const removed = await add(w, w.draft, { title: "Taken away" });
    ok(await service.removeCommunityRecord(root, w.draft, removed.id));

    ok(await service.deleteRecord(root, w.draft, { expectedVersion: 1 }));
    ok(await service.removeCulturalProtocol(root, w.site, gone));
    ok(await service.restoreDeletedRecord(root, w.draft));
    const back = ok(await service.communityRecords(root, w.draft)).communityRecords;
    expect(back.map((c) => [c.id, c.title, c.state, c.protocol?.name ?? null])).toEqual([
      [shown.id, "Reviewed", "review", "Kin"],
      [early.id, "Early words", "draft", null],
    ]);
    expect(back[0]?.staffNote).toBe("Ask the elders first.");
    expect(back[1]?.staffNote).toMatch(/^It was under a cultural protocol that is gone/u);
    expect(back[0]?.contactEmail).toBeNull();
  });
});
