// Messages from the public about an item through the service (T-196a),
// over a fresh database as the writer role: only the public host sends,
// only for an item public on that site, with a seal spent once and a daily
// limit per site; only the site's managers read, mark, note and delete,
// urgent messages first; the public reader has no privilege. Every name and
// address here is invented.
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
import { eraseOldItemMessageJunk } from "@oculus/db/on-demand";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { MAX_ITEM_MESSAGES_PER_SITE_PER_DAY, PUBLIC_ITEM_MESSAGE_ACTOR } from "./item-messages.js";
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
    const roles = [`oculus_t196a_writer_${suffix}`, `oculus_t196a_reader_${suffix}`];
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

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  manager: UserId;
  cataloger: UserId;
  root: UserId;
  letter: RecordId;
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
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "item",
        title,
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
  const letter = await make("Invented photograph of a picnic");
  const draft = await make("Invented unpublished ledger");
  ok(await service.publish(at, letter.id, { expectedVersion: 1 }));
  return { org, site, otherSite, manager, cataloger, root, letter: letter.id, draft: draft.id };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const host = (w: World) => ({ organizationId: w.org, actor: PUBLIC_ITEM_MESSAGE_ACTOR });
const message = (over: Record<string, unknown> = {}) => ({
  kind: "know_more",
  name: "Invented Visitor",
  email: "Visitor@Example.org",
  phone: "409 555 0100",
  message: "My great-aunt is the woman on the left.",
  howKnown: "Family album",
  ...over,
});
let nonces = 0;
const nonce = () => (++nonces).toString(16).padStart(32, "0");

describe("messages from the public about an item (T-196a)", () => {
  it("takes a message only from the public host, for an item public on that site", async () => {
    await ready();
    const w = await world();
    // The form's target: the item's title, only when it is public there.
    expect(ok(await service.itemMessageTarget(host(w), w.site, w.letter))).toEqual({
      title: "Invented photograph of a picnic",
    });
    expect(codes(await service.itemMessageTarget(host(w), w.site, w.draft))).toEqual([
      "unknown_item",
    ]);
    expect(codes(await service.itemMessageTarget(host(w), w.otherSite, w.letter))).toEqual([
      "unknown_item",
    ]);
    expect(codes(await service.itemMessageTarget(host(w), newRecordId(), w.letter))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.itemMessageTarget(as_(w, w.manager), w.site, w.letter))).toEqual([
      "not_permitted",
    ]);
    // Only the public host sends.
    expect(
      codes(
        await service.receiveItemMessage(as_(w, w.manager), w.site, w.letter, message(), nonce()),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(await service.receiveItemMessage(host(w), w.site, w.draft, message(), nonce())),
    ).toEqual(["unknown_item"]);
    expect(
      codes(
        await service.receiveItemMessage(
          host(w),
          w.site,
          w.letter,
          message({ name: "", email: "nope", kind: "gossip" }),
          nonce(),
        ),
      ),
    ).toEqual(["invalid_kind", "invalid_name", "invalid_email"]);
    // The seal is required, and spent once.
    expect(
      codes(await service.receiveItemMessage(host(w), w.site, w.letter, message(), undefined)),
    ).toEqual(["invalid_seal"]);
    const seal = nonce();
    const taken = ok(await service.receiveItemMessage(host(w), w.site, w.letter, message(), seal));
    expect(Object.keys(taken).sort()).toEqual(["id", "receivedAt"]);
    expect(
      codes(await service.receiveItemMessage(host(w), w.site, w.letter, message(), seal)),
    ).toEqual(["seal_spent"]);
  });

  it("stops at the site's daily limit", async () => {
    await ready();
    const w = await world();
    await s.owner.execute(sql`
      INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
        sender_name, sender_email, message)
      SELECT ${w.org}::uuid, gen_random_uuid(), ${w.site}::uuid, ${w.letter}::uuid, 'wrong',
        false, 'Invented Sender', 'sender@example.org', 'A typo in the date.'
      FROM generate_series(1, ${MAX_ITEM_MESSAGES_PER_SITE_PER_DAY})`);
    expect(
      codes(await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce())),
    ).toEqual(["too_many_messages"]);
    // Another site has its own limit.
    ok(await service.listItemMessages(as_(w, w.root), w.otherSite, { limit: 1 }));
  });

  it("lists urgent messages first for the site's managers, with the sender's details", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const sent = [];
    for (const kind of ["know_more", "privacy", "wrong", "harmful", "broken"]) {
      sent.push(
        ok(await service.receiveItemMessage(host(w), w.site, w.letter, message({ kind }), nonce())),
      );
    }
    // A cataloger, or a site out of reach, answers as no site.
    expect(codes(await service.listItemMessages(as_(w, w.cataloger), w.site))).toEqual([
      "unknown_site",
    ]);
    expect(codes(await service.listItemMessages(manager, w.otherSite))).toEqual(["unknown_site"]);
    const first = ok(await service.listItemMessages(manager, w.site, { limit: 3 }));
    expect(first.messages.map((m) => [m.kind, m.urgent])).toEqual([
      ["harmful", true],
      ["privacy", true],
      ["broken", false],
    ]);
    expect(first.messages[0]).toMatchObject({
      recordId: w.letter,
      recordTitle: "Invented photograph of a picnic",
      senderName: "Invented Visitor",
      senderEmail: "visitor@example.org",
      senderPhone: "409 555 0100",
      howKnown: "Family album",
      state: "new",
      note: null,
    });
    expect(first.next).not.toBeNull();
    const rest = ok(
      await service.listItemMessages(manager, w.site, { limit: 3, before: first.next }),
    );
    expect(rest.messages.map((m) => m.kind)).toEqual(["wrong", "know_more"]);
    expect(rest.next).toBeNull();
    expect(codes(await service.listItemMessages(manager, w.site, { before: { id: "x" } }))).toEqual(
      ["invalid_cursor"],
    );
    expect(codes(await service.listItemMessages(manager, w.site, { state: "gone" }))).toEqual([
      "invalid_state",
    ]);
    expect(codes(await service.listItemMessages(manager, w.site, { limit: 101 }))).toEqual([
      "invalid_limit",
    ]);
    // By kind.
    expect(
      ok(await service.listItemMessages(manager, w.site, { kind: "privacy" })).messages.map(
        (m) => m.kind,
      ),
    ).toEqual(["privacy"]);
    expect(codes(await service.listItemMessages(manager, w.site, { kind: "gossip" }))).toEqual([
      "invalid_kind",
    ]);
    // By record.
    expect(
      ok(await service.listItemMessages(manager, w.site, { recordId: w.draft })).messages,
    ).toEqual([]);
    expect(sent).toHaveLength(5);
  });

  it("marks, notes, counts and deletes, naming who", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const { id } = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce()),
    );
    expect(ok(await service.itemMessageCount(manager, w.letter))).toEqual({ all: 1, unread: 1 });
    expect(ok(await service.itemMessageCount(as_(w, w.cataloger), w.letter))).toEqual({
      all: 0,
      unread: 0,
    });
    const marked = ok(
      await service.updateItemMessage(manager, w.site, id, {
        state: "answered",
        note: " Phoned her back. ",
      }),
    );
    expect(marked).toMatchObject({
      state: "answered",
      stateChangedBy: w.manager,
      note: "Phoned her back.",
      noteBy: w.manager,
    });
    expect(ok(await service.itemMessageCount(manager, w.letter))).toEqual({ all: 1, unread: 0 });
    const cleared = ok(await service.updateItemMessage(manager, w.site, id, { note: "" }));
    expect(cleared).toMatchObject({ state: "answered", note: null, noteBy: null });
    expect(codes(await service.updateItemMessage(manager, w.site, id, { state: "done" }))).toEqual([
      "invalid_state",
    ]);
    expect(
      codes(await service.updateItemMessage(manager, w.site, id, { message: "changed" })),
    ).toEqual(["invalid_change"]);
    expect(
      codes(await service.updateItemMessage(as_(w, w.cataloger), w.site, id, { state: "read" })),
    ).toEqual(["unknown_site"]);
    expect(
      codes(await service.updateItemMessage(manager, w.site, newRecordId(), { state: "read" })),
    ).toEqual(["unknown_message"]);
    expect(ok(await service.readItemMessage(manager, w.site, id)).state).toBe("answered");
    // What the visitor sent never changes, even by direct SQL as the writer.
    await expect(
      s.writer.execute(sql`UPDATE public.item_messages SET message = 'changed'
        WHERE organization_id = ${w.org}::uuid AND id = ${id}::uuid`),
    ).rejects.toThrow(/never changes/);
    ok(await service.deleteItemMessage(manager, w.site, id));
    expect(codes(await service.readItemMessage(manager, w.site, id))).toEqual(["unknown_message"]);
    expect(codes(await service.deleteItemMessage(manager, w.site, id))).toEqual([
      "unknown_message",
    ]);
  });

  it("lets the people the managers choose read, mark and note, but not delete or choose (T-196c5)", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const cataloger = as_(w, w.cataloger);
    const outsider = await folks.member(w.org, `outsider-${String(count)}`);
    await grant(service, w.root, w.org, {
      userId: outsider,
      role: "cataloger",
      siteId: w.otherSite,
    });
    const { id } = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce()),
    );
    expect(ok(await service.itemMessageAccess(manager, w.site))).toEqual({
      read: true,
      manage: true,
    });
    expect(ok(await service.itemMessageAccess(cataloger, w.site))).toEqual({
      read: false,
      manage: false,
    });
    const before = ok(await service.listItemMessageReaders(manager, w.site));
    expect(before.readers).toEqual([]);
    expect(before.candidates.map((c) => c.userId).sort()).toEqual([w.manager, w.cataloger].sort());
    expect(codes(await service.listItemMessages(cataloger, w.site))).toEqual(["unknown_site"]);
    // Only someone with a role on this site; only a manager chooses.
    expect(codes(await service.addItemMessageReader(manager, w.site, outsider))).toEqual([
      "not_on_site",
    ]);
    expect(codes(await service.addItemMessageReader(cataloger, w.site, w.cataloger))).toEqual([
      "unknown_site",
    ]);
    const after = ok(await service.addItemMessageReader(manager, w.site, w.cataloger));
    expect(after.readers.map((r) => r.userId)).toEqual([w.cataloger]);
    // Choosing again changes nothing.
    expect(
      ok(await service.addItemMessageReader(manager, w.site, w.cataloger)).readers,
    ).toHaveLength(1);
    expect(ok(await service.itemMessageAccess(cataloger, w.site))).toEqual({
      read: true,
      manage: false,
    });
    expect(ok(await service.listItemMessages(cataloger, w.site)).messages.map((m) => m.id)).toEqual(
      [id],
    );
    expect(ok(await service.readItemMessage(cataloger, w.site, id)).senderEmail).toBe(
      "visitor@example.org",
    );
    expect(
      ok(await service.updateItemMessage(cataloger, w.site, id, { state: "read", note: "Seen." })),
    ).toMatchObject({ state: "read", stateChangedBy: w.cataloger, note: "Seen." });
    expect(ok(await service.itemMessageCount(cataloger, w.letter))).toEqual({ all: 1, unread: 0 });
    expect(codes(await service.deleteItemMessage(cataloger, w.site, id))).toEqual(["unknown_site"]);
    expect(codes(await service.listItemMessageReaders(cataloger, w.site))).toEqual([
      "unknown_site",
    ]);
    // A chosen reader on one site reads nothing on another.
    expect(codes(await service.listItemMessages(cataloger, w.otherSite))).toEqual(["unknown_site"]);
    // A choice is removed and added, never changed, even by direct SQL as the writer.
    await expect(
      s.writer.execute(sql`UPDATE public.item_message_readers SET added_at = now()
        WHERE organization_id = ${w.org}::uuid`),
    ).rejects.toThrow(/permission denied/);
    const removed = ok(await service.removeItemMessageReader(manager, w.site, w.cataloger));
    expect(removed.readers).toEqual([]);
    expect(codes(await service.removeItemMessageReader(manager, w.site, w.cataloger))).toEqual([
      "unknown_reader",
    ]);
    expect(codes(await service.readItemMessage(cataloger, w.site, id))).toEqual(["unknown_site"]);
    expect(ok(await service.itemMessageCount(cataloger, w.letter))).toEqual({ all: 0, unread: 0 });
  });

  it("gives the public reader nothing", async () => {
    await ready();
    await expect(s.reader.rows(sql`SELECT * FROM public.item_messages LIMIT 1`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      s.reader.rows(sql`SELECT * FROM public.item_message_readers LIMIT 1`),
    ).rejects.toThrow(/permission denied/);
  });

  it("holds a message with a web link until its sender proves their address (S-3360)", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const linked = message({ message: "Better prices at www.example.net" });
    const how = { language: "es", codes: true };
    const taken = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, linked, nonce(), how),
    );
    expect(taken.code?.email).toBe("visitor@example.org");
    expect(taken.code?.code).toMatch(/^[0-9]{6}$/);
    // In Junk, and counted, listed and told to nobody.
    expect(ok(await service.listItemMessages(manager, w.site)).messages).toEqual([]);
    expect(ok(await service.itemMessageCount(manager, w.letter))).toEqual({ all: 0, unread: 0 });
    const junk = ok(await service.visitorMessages(manager, { junk: true }));
    expect(junk.messages.map((m) => [m.id, m.junk])).toEqual([[taken.id, "link"]]);
    expect([junk.unread, junk.junk]).toEqual([0, 1]);
    expect(
      codes(
        await service.replyToItemMessage(manager, w.site, taken.id, { body: "Hello" }, () =>
          Promise.reject(new Error("never sent")),
        ),
      ),
    ).toEqual(["in_junk"]);
    // Only the public host tries a code, and another site's address is no way in.
    const right = taken.code?.code ?? "";
    const wrong = right === "000000" ? "000001" : "000000";
    expect(codes(await service.confirmItemMessage(manager, w.site, taken.id, right))).toEqual([
      "not_permitted",
    ]);
    expect(
      ok(await service.confirmItemMessage(host(w), w.otherSite, taken.id, right)).confirmed,
    ).toBe(false);
    // Five wrong tries end the code, the right one after them too.
    for (let i = 0; i < 5; i += 1) {
      expect(ok(await service.confirmItemMessage(host(w), w.site, taken.id, wrong)).confirmed).toBe(
        false,
      );
    }
    expect(ok(await service.confirmItemMessage(host(w), w.site, taken.id, right)).confirmed).toBe(
      false,
    );
    const second = ok(await service.anotherItemMessageCode(host(w), w.site, taken.id));
    const third = ok(await service.anotherItemMessageCode(host(w), w.site, taken.id));
    expect(codes(await service.anotherItemMessageCode(host(w), w.site, taken.id))).toEqual([
      "no_more_codes",
    ]);
    if (second.code !== third.code) {
      expect(
        ok(await service.confirmItemMessage(host(w), w.site, taken.id, second.code)).confirmed,
      ).toBe(false);
    }
    const spaced = `${third.code.slice(0, 3)} ${third.code.slice(3)}`;
    expect(ok(await service.confirmItemMessage(host(w), w.site, taken.id, spaced)).confirmed).toBe(
      true,
    );
    const [shown] = ok(await service.listItemMessages(manager, w.site)).messages;
    expect(shown).toMatchObject({ id: taken.id, junk: null, junkAt: null, language: "es" });
    expect(shown?.confirmedAt).not.toBeNull();
    // Used once, and no more are sent.
    expect(
      ok(await service.confirmItemMessage(host(w), w.site, taken.id, third.code)).confirmed,
    ).toBe(false);
    expect(codes(await service.anotherItemMessageCode(host(w), w.site, taken.id))).toEqual([
      "unknown_message",
    ]);
  });

  it("doesn't hide an urgent message with a link where no code can be emailed (S-3360)", async () => {
    await ready();
    const w = await world();
    const words = { message: "Take down https://example.net/me please" };
    const urgent = ok(
      await service.receiveItemMessage(
        host(w),
        w.site,
        w.letter,
        message({ ...words, kind: "privacy" }),
        nonce(),
      ),
    );
    const plain = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(words), nonce()),
    );
    expect([urgent.code, plain.code]).toEqual([undefined, undefined]);
    const manager = as_(w, w.manager);
    expect(ok(await service.visitorMessages(manager)).messages.map((m) => m.id)).toEqual([
      urgent.id,
    ]);
    expect(
      ok(await service.visitorMessages(manager, { junk: true })).messages.map((m) => m.id),
    ).toEqual([plain.id]);
  });

  it("puts the same words about several items in Junk, unless staff said they aren't (S-3360)", async () => {
    await ready();
    const w = await world();
    const at = { ...as_(w, w.root), siteId: w.site };
    const items = [w.letter];
    for (const title of ["Second", "Third", "Fourth"]) {
      const made = ok(
        await service.createRecord(at, {
          kind: "archival_unit",
          level: "item",
          title: `Invented ${title}`,
          templateKey: "t-unit",
          fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
        }),
      ).record;
      ok(await service.publish(at, made.id, { expectedVersion: 1 }));
      items.push(made.id);
    }
    const manager = as_(w, w.manager);
    const send = async (item: number, text: string, email: string) =>
      ok(
        await service.receiveItemMessage(
          host(w),
          w.site,
          items[item] ?? "",
          message({ message: text, email }),
          nonce(),
        ),
      ).id;
    const spam = "Hello dear friend, please answer me about a business proposal";
    const first = await send(0, spam, "a@example.net");
    const again = await send(0, spam, "a@example.net");
    await send(1, `  ${spam.toUpperCase()}`, "b@example.net");
    expect(ok(await service.visitorMessages(manager)).messages).toHaveLength(3);
    await send(2, spam, "c@example.net");
    expect(ok(await service.visitorMessages(manager)).messages).toEqual([]);
    const junk = ok(await service.visitorMessages(manager, { junk: true }));
    expect(new Set(junk.messages.map((m) => m.junk))).toEqual(new Set(["repeated"]));
    expect(junk.messages.map((m) => m.id)).toEqual(expect.arrayContaining([first, again]));
    // Staff say one isn't: the next goes through.
    ok(await service.updateItemMessage(manager, w.site, first, { junk: false }));
    await send(3, spam, "d@example.net");
    expect(ok(await service.visitorMessages(manager)).messages).toHaveLength(2);
    // A few words alike from different people are different messages.
    for (const [i, who] of ["e", "f", "g"].entries())
      await send(i, "Who is this?", `${who}@example.net`);
    expect(ok(await service.visitorMessages(manager)).messages).toHaveLength(5);
  });

  it("puts what comes from an address staff put in Junk there, until they take it out (S-3360)", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const send = async () =>
      ok(await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce())).id;
    const first = await send();
    expect(
      ok(await service.updateItemMessage(manager, w.site, first, { junk: true })),
    ).toMatchObject({ junk: "staff", state: "new" });
    const next = await send();
    expect(ok(await service.readItemMessage(manager, w.site, next)).junk).toBe("sender");
    ok(await service.updateItemMessage(manager, w.site, next, { junk: false }));
    expect(ok(await service.readItemMessage(manager, w.site, await send())).junk).toBeNull();
    expect(codes(await service.updateItemMessage(manager, w.site, first, { junk: "yes" }))).toEqual(
      ["invalid_change"],
    );
    expect(
      codes(await service.updateItemMessage(as_(w, w.cataloger), w.site, first, { junk: true })),
    ).toEqual(["unknown_site"]);
  });

  it("lists every site a person reads together, and nobody else's (S-3360)", async () => {
    await ready();
    const w = await world();
    const other = await world();
    const sent = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce()),
    );
    ok(await service.receiveItemMessage(host(other), other.site, other.letter, message(), nonce()));
    const mine = ok(await service.visitorMessages(as_(w, w.manager)));
    expect(mine.messages.map((m) => m.id)).toEqual([sent.id]);
    expect(mine.sites).toEqual([{ siteId: w.site, manage: true }]);
    expect(ok(await service.visitorMessages(as_(w, w.cataloger)))).toMatchObject({
      sites: [],
      messages: [],
      unread: 0,
      junk: 0,
    });
    // A chosen reader reads and answers it; deleting stays the managers'.
    ok(await service.addItemMessageReader(as_(w, w.manager), w.site, w.cataloger));
    const chosen = ok(await service.visitorMessages(as_(w, w.cataloger), { find: "picnic" }));
    expect(chosen.sites).toEqual([{ siteId: w.site, manage: false }]);
    expect(chosen.messages).toHaveLength(1);
    expect(
      ok(await service.visitorMessages(as_(w, w.cataloger), { find: "100%_no" })).messages,
    ).toEqual([]);
    expect(ok(await service.visitorMessages(as_(w, w.root))).messages.map((m) => m.id)).toEqual([
      sent.id,
    ]);
  });

  it("answers a visitor by email, and keeps what was sent (S-3360)", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const { id } = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce()),
    );
    const mails: unknown[] = [];
    const send = (mail: unknown) => {
      mails.push(mail);
      return Promise.resolve();
    };
    expect(
      codes(await service.replyToItemMessage(manager, w.site, id, { body: " " }, send)),
    ).toEqual(["invalid_reply"]);
    expect(
      codes(
        await service.replyToItemMessage(as_(w, w.cataloger), w.site, id, { body: "Hi" }, send),
      ),
    ).toEqual(["unknown_site"]);
    expect(
      codes(await service.replyToItemMessage(manager, w.otherSite, id, { body: "Hi" }, send)),
    ).toEqual(["unknown_site"]);
    expect(mails).toEqual([]);
    // One that wasn't sent isn't kept.
    await expect(
      service.replyToItemMessage(manager, w.site, id, { body: "Lost" }, () =>
        Promise.reject(new Error("refused")),
      ),
    ).rejects.toThrow("refused");
    expect(ok(await service.readItemMessage(manager, w.site, id)).replies).toEqual([]);
    const done = ok(
      await service.replyToItemMessage(
        manager,
        w.site,
        id,
        { body: "Thank you.\nTell us more." },
        send,
      ),
    );
    expect(done.state).toBe("answered");
    expect(done.replies.map((r) => r.body)).toEqual(["Thank you.\nTell us more."]);
    expect(mails).toMatchObject([
      {
        email: "visitor@example.org",
        itemTitle: "Invented photograph of a picnic",
        wrote: "My great-aunt is the woman on the left.",
      },
    ]);
    // Kept as sent.
    await expect(
      s.owner.execute(sql`UPDATE public.item_message_replies SET body = 'x'`),
    ).rejects.toThrow();
  });

  it("erases Junk after 30 days, and nothing else (S-3360)", async () => {
    await ready();
    const w = await world();
    const manager = as_(w, w.manager);
    const send = async (over: Record<string, unknown>) =>
      ok(await service.receiveItemMessage(host(w), w.site, w.letter, message(over), nonce())).id;
    const kept = await send({});
    const recent = await send({ message: "See www.example.net now" });
    const old = await send({ message: "See www.example.net again" });
    await s.owner.execute(sql`UPDATE public.item_messages
      SET junk_at = now() - interval '31 days' WHERE id = ${old}::uuid`);
    await s.owner.execute(sql`INSERT INTO public.item_message_files
      (organization_id, message_id, sha256, byte_size, media_type, original_name)
      VALUES (${w.org}::uuid, ${old}::uuid, ${"ab".repeat(32)}, 5, 'text/plain', 'note.txt')`);
    expect(await eraseOldItemMessageJunk(s.writer, 30)).toBe(1);
    expect(await eraseOldItemMessageJunk(s.writer, 30)).toBe(0);
    expect(codes(await service.readItemMessage(manager, w.site, old))).toEqual(["unknown_message"]);
    ok(await service.readItemMessage(manager, w.site, kept));
    ok(await service.readItemMessage(manager, w.site, recent));
    // The file's removal is logged, for the purge.
    const events = await s.owner.rows<{ kind: string; actor: string }>(sql`
      SELECT kind, actor FROM public.item_message_file_events WHERE message_id = ${old}::uuid`);
    expect(events).toEqual([{ kind: "removed", actor: "system:item-message-junk" }]);
  });
});
