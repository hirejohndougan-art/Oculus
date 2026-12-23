// Community records before the public (T-174, D-661), through the whole
// server with the public reader's own connection: a published description
// stands beside the record's own, credited, never mixed into it; one a
// visitor may not see (a draft, in review, withdrawn, under a protocol that
// isn't open and in season, or beside a record that isn't public) shows in
// no page, search, export or link, and nothing says there is one; an
// invited community writes its own through a link that works once. Every
// name is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newSiteId, type RecordId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  publicTermCountsForStaff,
  sql,
  writePublicSearchDocuments,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { CommunityRecordsView } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import {
  actorOf,
  makeAs,
  makeWorld,
  objectDraft,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const INC = "http://rightsstatements.org/vocab/InC/1.0/";
/** A word only the community's description has. */
const WORD = "quillfeather";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let basket: RecordId;
let other: RecordId;
let draft: RecordId;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** Each request from an address of its own, so no limit ever answers in a page's place. */
let asked = 0;
const visitor = () => {
  asked += 1;
  return `10.1.${String(asked >> 8)}.${String(asked & 255)}`;
};
const get = async (url: string, accept = BROWSER) => {
  const reply = await app.inject({
    method: "GET",
    url,
    remoteAddress: visitor(),
    headers: { host: "127.0.0.1", accept },
  });
  // A refusal for another reason would say nothing about what is hidden.
  if ([400, 406, 429, 500, 503].includes(reply.statusCode)) {
    throw new Error(`${url}: ${String(reply.statusCode)} ${reply.body}`);
  }
  return reply;
};
const post = (url: string, fields: Record<string, string>) =>
  app.inject({
    method: "POST",
    url,
    remoteAddress: visitor(),
    headers: {
      host: "127.0.0.1",
      origin: PUBLIC,
      accept: BROWSER,
      "content-type": "application/x-www-form-urlencoded",
    },
    payload: new URLSearchParams(fields).toString(),
  });

const me = () => ({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 });
const words = (more: Record<string, unknown> = {}) => ({
  voice: "community",
  credit: "Invented River People",
  author: "Invented Ada",
  title: `The ${WORD} basket`,
  description: `It carried ${WORD} seeds.\nTwice a year.\n\nThen it rested.`,
  dates: `before the ${WORD} storm`,
  names: [`${WORD} creek`, "Invented Ada"],
  language: "haw",
  contactEmail: "contact@river.example",
  staffNote: "Ask the elders first.",
  ...more,
});

/** Adds one and takes it as far as published; returns its ID. */
async function published(record: RecordId, more: Record<string, unknown> = {}): Promise<string> {
  const made = ok(await w.service.saveCommunityRecord(me(), record, null, words(more)));
  const id = made.communityRecords.at(-1)?.id ?? "";
  await move(record, id, "submit");
  await move(record, id, "publish");
  return id;
}
const one = (v: CommunityRecordsView, id: string) => {
  const found = v.communityRecords.find((c) => c.id === id);
  if (found === undefined) throw new Error("not there");
  return found;
};
async function move(record: RecordId, id: string, action: string) {
  const now = one(ok(await w.service.communityRecords(me(), record)), id);
  return one(
    ok(await w.service.moveCommunityRecord(me(), record, id, { action, version: now.version })),
    id,
  );
}

/**
 * Every public address that could show something of `record` (an object:
 * finding aids and the harvest, which come from the record's public output,
 * are looked at in the service's community-records.test.ts).
 */
const addresses = (record: RecordId): [string, string][] => [
  [`/records/${record}`, BROWSER],
  [`/records/${record}?tab=details`, BROWSER],
  [`/records/${record}?format=json`, BROWSER],
  [`/records/${record}`, "application/json"],
  [`/records/${record}/mods`, "*/*"],
  [`/embed/records/${record}`, BROWSER],
  [`/site/messages/${record}`, BROWSER],
  ["/", BROWSER],
  ["/browse", BROWSER],
  ["/embed/browse", BROWSER],
  ["/sitemap.txt", "*/*"],
  ["/sitemap.xml", "*/*"],
  [`/search?q=invented`, BROWSER],
  [`/search?q=invented&view=research`, BROWSER],
  [`/search?q=invented&view=research&format=csv`, BROWSER],
  [`/embed/search?q=invented`, BROWSER],
];

/** Which of them say anything of `needles`. */
async function saying(record: RecordId, needles: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const [url, accept] of addresses(record)) {
    const body = (await get(url, accept)).body;
    if (needles.some((n) => body.includes(n))) out.push(`${url} ${accept.slice(0, 16)}`);
  }
  return out;
}
/** Whether the site's search finds `record` for `q`, in every view that searches. */
async function found(q: string, record: RecordId): Promise<boolean[]> {
  const out: boolean[] = [];
  for (const url of ["/search?", "/search?view=research&", "/embed/search?"]) {
    out.push((await get(`${url}q=${encodeURIComponent(q)}`)).body.includes(`/records/${record}`));
  }
  return out;
}
const NOWHERE = [false, false, false];
const EVERYWHERE = [true, true, true];

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t174_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 2 });
  dir = mkdtempSync(join(tmpdir(), "oculus-t174-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus admin</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t174-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  ok(
    await w.service.saveDublinCoreMapping(
      { organizationId: w.a, actor: actorOf(w.root) },
      "t-object",
      {
        entries: [
          { field: "rights", term: "rights" },
          { field: "note", term: "description" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  // The embed pages are on, so what they show is looked at too.
  ok(
    await w.service.saveSiteSearch(
      { organizationId: w.a, actor: actorOf(w.root) },
      w.a1,
      { indexing: "allow", description: "", embedOrigins: ["https://embed.example"] },
      { expectedVersion: 0 },
    ),
  );
  const make = (title: string, note: string) =>
    makeAs(w, w.a, w.a1, objectDraft(title, { rights: { uri: INC }, note })) as Promise<RecordId>;
  basket = await make("An invented woven basket", "A basket. Museum words.");
  other = await make("An invented clay jar", "A jar, not a basket.");
  draft = await make("An invented hidden drum", "Never published.");
  await publishAs(w, w.a, basket);
  await publishAs(w, w.a, other);
  const counted = await publicTermCountsForStaff(w.db, w.a, w.a1, {
    baseUrl: `${PUBLIC}/records/`,
    terms: ["subject"],
  });
  if (!counted.ok) throw new Error(JSON.stringify(counted.issues));
  await writePublicSearchDocuments(w.db, w.a, w.a1, counted.value.searchDocuments);
}, 180_000);

afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
  rmSync(filesDir, { recursive: true, force: true });
  await reader.close();
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", readerRole));
  } finally {
    await server.close();
  }
});

describe("community records before the public (T-174)", () => {
  it("stand beside the record's own description, credited, and never inside it", async () => {
    const before = await get(`/records/${basket}?format=json`);
    const id = await published(basket);
    const family = await published(basket, {
      voice: "family",
      credit: "The Invented Webb family",
      author: "",
      title: "Grandmother's <basket>",
      description: "She wove it for the fair.",
      dates: "",
      names: [],
      language: null,
    });
    const body = (await get(`/records/${basket}`)).body;
    const section = /<section class="item-voices"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
    expect(section).toContain("In their own words");
    expect(section).toContain("From the community: Invented River People");
    expect(section).toContain("Written by Invented Ada");
    expect(section).toContain("From the family: The Invented Webb family");
    expect(section).toContain("Grandmother&#39;s &lt;basket&gt;");
    expect(section).toContain('lang="haw"');
    expect(section.match(/<article/g)).toHaveLength(2);
    // Two descriptions, never one: neither the page's own story nor its head has theirs.
    expect(body.replace(section, "")).not.toContain(WORD);
    expect(body).toContain("Museum words.");
    // Staff's note and the contact address are never public.
    expect(await saying(basket, ["contact@river.example", "Ask the elders"])).toEqual([]);

    // The data: beside the record's own forms, which are as they were.
    const json = (await get(`/records/${basket}?format=json`)).json<Record<string, unknown>>();
    const { communityRecords, ...own } = json;
    expect(own).toEqual(before.json());
    expect(communityRecords).toEqual([
      {
        id,
        voice: "community",
        credit: "Invented River People",
        author: "Invented Ada",
        title: `The ${WORD} basket`,
        description: `It carried ${WORD} seeds.\nTwice a year.\n\nThen it rested.`,
        dates: `before the ${WORD} storm`,
        names: [`${WORD} creek`, "Invented Ada"],
        language: "haw",
      },
      expect.objectContaining({ id: family, voice: "family", credit: "The Invented Webb family" }),
    ]);
    // The addresses looked at do answer with this item, so silence there means something.
    expect((await saying(basket, [basket, "woven basket"])).length).toBeGreaterThanOrEqual(11);
    // Only the item page and its data have it: no export, list, card or harvest does.
    expect(await saying(basket, [WORD])).toEqual([
      `/records/${basket} text/html,applic`,
      `/records/${basket}?tab=details text/html,applic`,
      `/records/${basket}?format=json text/html,applic`,
      `/records/${basket} application/json`,
    ]);

    // The search finds the item by the community's words, and only that item.
    expect(await found(WORD, basket)).toEqual(EVERYWHERE);
    expect(await found(WORD, other)).toEqual(NOWHERE);
    // Leaving a word out goes by the main record, not a description without it.
    expect(await found("wove -museum", basket)).toEqual(NOWHERE);
    // A search for either: two items, and one the moment the words are withdrawn
    // (the counts are kept a while, but not past that).
    const either = `/search?q=${encodeURIComponent(`jar or ${WORD}`)}`;
    const total = async () => /(\d+) results? for/.exec((await get(either)).body)?.[1];
    expect(await total()).toBe("2");
    await move(basket, id, "withdraw");
    await move(basket, family, "withdraw");
    expect(await total()).toBe("1");
    expect(await saying(basket, [WORD, "item-voices", "communityRecords", "Webb"])).toEqual([]);
    expect(await found(WORD, basket)).toEqual(NOWHERE);
  }, 60_000);

  it("show nothing of one that isn't published, at every step of its review", async () => {
    const hidden = [WORD, "item-voices", "communityRecords", "Invented River People"];
    const quiet = async () => {
      expect(await saying(other, hidden)).toEqual([]);
      expect(await found(WORD, other)).toEqual(NOWHERE);
    };
    const made = ok(await w.service.saveCommunityRecord(me(), other, null, words()));
    const id = made.communityRecords[0]?.id ?? "";
    await quiet();
    await move(other, id, "submit");
    await quiet();
    const live = await move(other, id, "publish");
    expect(await found(WORD, other)).toEqual(EVERYWHERE);
    // New words go back to review: neither the old nor the new are public.
    const changed = one(
      ok(
        await w.service.saveCommunityRecord(
          me(),
          other,
          id,
          words({ title: "New words" }),
          live.version,
        ),
      ),
      id,
    );
    expect(changed.state).toBe("review");
    await quiet();
    expect(await saying(other, ["New words"])).toEqual([]);
  }, 60_000);

  it("follow their own protocol and time of year, whatever the record's", async () => {
    const id = await published(basket);
    const hidden = [WORD, "item-voices", "communityRecords", "Invented River People", id];
    const quiet = async () => {
      expect(await saying(basket, hidden)).toEqual([]);
      expect(await found(WORD, basket)).toEqual(NOWHERE);
      // The record itself is as public as ever.
      expect((await get(`/records/${basket}`)).statusCode).toBe(200);
      expect(await found("woven", basket)).toEqual(EVERYWHERE);
    };
    const group =
      ok(
        await w.service.saveVisitorGroup(me(), w.a1, null, {
          name: "Invented elders",
          kind: "community",
        }),
      )[0]?.id ?? "";
    const protocol = async (value: Record<string, unknown>, at: string | null = null) => {
      const list = ok(await w.service.saveCulturalProtocol(me(), w.a1, at, value));
      return list.find((p) => p.name === value.name)?.id ?? "";
    };
    const strict = await protocol({
      name: "Elders only",
      access: "strict",
      groupIds: [group],
    });
    const members = await protocol({ name: "Members", access: "group" });
    const open = await protocol({ name: "Everyone", access: "open" });
    const put = async (protocolId: string | null) =>
      ok(await w.service.setCommunityRecordProtocol(me(), basket, id, { protocolId }));
    await put(strict);
    await quiet();
    await put(members);
    await quiet();
    await put(open);
    expect(await found(WORD, basket)).toEqual(EVERYWHERE);
    // Out of its time of year today, then in it: no pass, no wait.
    const day = (offset: number) => {
      const d = new Date(Date.now() + offset * 86_400_000);
      return d.toISOString().slice(5, 10);
    };
    await protocol(
      { name: "Everyone", access: "open", season: { from: day(10), to: day(20) } },
      open,
    );
    await quiet();
    await protocol(
      { name: "Everyone", access: "open", season: { from: day(-10), to: day(10) } },
      open,
    );
    expect(await found(WORD, basket)).toEqual(EVERYWHERE);
    // The protocol itself closed: gone at once.
    await protocol({ name: "Everyone", access: "group" }, open);
    await quiet();
    await put(null);
    expect(await found(WORD, basket)).toEqual(EVERYWHERE);

    // The record's own protocol covers it too: the whole item is not there.
    ok(await w.service.setRecordProtocol(me(), basket, { protocolId: strict }));
    expect((await get(`/records/${basket}`)).statusCode).toBe(404);
    expect(await saying(basket, hidden)).toEqual([]);
    expect(await found(WORD, basket)).toEqual(NOWHERE);
    ok(await w.service.setRecordProtocol(me(), basket, { protocolId: null }));
  }, 60_000);

  it("show nothing beside a record that isn't public", async () => {
    const id = await published(draft);
    expect((await get(`/records/${draft}`)).statusCode).toBe(404);
    expect(await saying(draft, [WORD, id])).toEqual([]);
    expect(await found(WORD, draft)).toEqual(NOWHERE);
  }, 60_000);

  it("give the public reader no way to the table itself", async () => {
    await expect(reader.rows(sql`SELECT 1 FROM public.community_records`)).rejects.toThrow();
    await expect(reader.rows(sql`SELECT 1 FROM public.community_invitations`)).rejects.toThrow();
  });
});

describe("an invited community's own description (T-174)", () => {
  const invite = async (record: RecordId, more: Record<string, unknown> = {}) =>
    ok(
      await w.service.inviteCommunityRecord(me(), record, {
        voice: "family",
        invited: "The Invented Webb family",
        message: "Please tell us\nabout the jar.",
        ...more,
      }),
    );
  const FORM = {
    credit: "The Invented Webb family",
    title: "Aunt Invented's jar",
    description: "She kept buttons in it <b>always</b>.",
    names: "Aunt Invented\r\nThe old kitchen\r\n",
    wishes: "Not before spring, please.",
    email: "webb@family.example",
    agree: "yes",
  };

  it("is written through a link that works once, and waits for review", async () => {
    const { token } = await invite(other);
    const page = await get(`/site/community-record?t=${token}`);
    expect(page.statusCode, page.body).toBe(200);
    expect(page.body).toContain("invites The Invented Webb family to describe an item");
    expect(page.body).toContain("About: An invented clay jar");
    expect(page.body).toContain("about the jar.");
    // The answer isn't kept by a browser or proxy, and the address never leaves in a referrer.
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");

    // Without their agreement, or with a problem, nothing is sent and the link stays open.
    const unagreed = await post("/site/community-record", { ...FORM, t: token, agree: "" });
    expect(unagreed.statusCode).toBe(422);
    expect(unagreed.body).toContain("Tick this to send it");
    expect(unagreed.body).toContain("&lt;b&gt;always&lt;/b&gt;");
    const untitled = await post("/site/community-record", { ...FORM, t: token, title: "" });
    expect(untitled.statusCode).toBe(422);
    expect(untitled.body).toContain('id="c-title-problem"');

    const sent = await post("/site/community-record", { ...FORM, t: token });
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.body).toContain("Your description has reached");
    const view = ok(await w.service.communityRecords(me(), other));
    const kept = view.communityRecords.find((c) => c.title === FORM.title);
    expect(kept).toMatchObject({
      voice: "family",
      credit: "The Invented Webb family",
      state: "review",
      invited: true,
      shown: false,
      names: ["Aunt Invented", "The old kitchen"],
      staffNote: "Not before spring, please.",
      contactEmail: "webb@family.example",
    });
    expect(await saying(other, ["buttons", "Webb"])).toEqual([]);
    expect(
      ok(await w.service.waitingCommunityRecords(me(), w.a1)).map((c) => [c.title, c.recordTitle]),
    ).toContainEqual([FORM.title, "An invented clay jar"]);

    // Used: the same page as any link that isn't open, and nothing more is kept.
    const again = await post("/site/community-record", { ...FORM, t: token });
    const reopened = await get(`/site/community-record?t=${token}`);
    const unknown = await get(`/site/community-record?t=${"A".repeat(43)}`);
    expect([again.statusCode, reopened.statusCode, unknown.statusCode]).toEqual([404, 404, 404]);
    expect(reopened.body).toBe(unknown.body);
    expect(ok(await w.service.communityRecords(me(), other)).communityRecords).toHaveLength(
      view.communityRecords.length,
    );
  }, 60_000);

  it("never names an item the public may not see, and closes when withdrawn or run out", async () => {
    const { token, invitation } = await invite(draft);
    const page = await get(`/site/community-record?t=${token}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain("hidden drum");
    ok(await w.service.withdrawCommunityInvitation(me(), draft, invitation.id));
    expect((await get(`/site/community-record?t=${token}`)).statusCode).toBe(404);

    const late = await invite(draft, { days: 1 });
    // Nobody can lengthen or reopen one; the clock is moved past it by the owner here.
    await w.db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.community_invitations DISABLE TRIGGER USER`);
      await q.execute(sql`
        UPDATE public.community_invitations
        SET created_at = created_at - interval '2 days', expires_at = expires_at - interval '2 days'
        WHERE id = ${late.invitation.id}::uuid`);
      await q.execute(sql`
        ALTER TABLE public.community_invitations ENABLE ALWAYS TRIGGER community_invitations_check`);
    });
    expect((await get(`/site/community-record?t=${late.token}`)).statusCode).toBe(404);
    expect((await post("/site/community-record", { ...FORM, t: late.token })).statusCode).toBe(404);
  }, 60_000);
});
