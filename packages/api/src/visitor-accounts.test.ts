// Visitor accounts and group membership (T-172c, D-658) through the whole
// admin server, against a fresh migrated database with a real public
// reader. The rules this sign-in must never break, each with its attack:
// - a visitor is never staff: their cookie, and their token in the staff's
//   cookie, are answered on every staff route exactly as no cookie at all;
// - codes and sessions are limited and end: tries, browsers, minutes, days,
//   how many, and at once when sign-in is turned off;
// - no answer says whether an address has an account;
// - a signed-in visitor sees what their groups' protocols allow, on its own
//   page and files, and everyone else goes on seeing nothing of it.
// Every name and address is invented.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { csrfTokenFor, newSiteId, type SiteId } from "@oculus/core";
import {
  grantPublicReaderRole,
  openDatabase,
  runCleanup,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { OCULUS_COOKIES } from "./cookies.js";
import type { RenderedMail } from "./mail-messages.js";
import { createMailer, type Mailer } from "./mail.js";
import { CSRF_HEADER, FILE_NAME_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  actorOf,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { VISITOR_LIMITS } from "./visitor-pages.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const SECOND = "http://[::1]";
const HTML = "text/html,application/xhtml+xml";
const SESSION = OCULUS_COOKIES.visitorSession;
const CODE = OCULUS_COOKIES.visitorCode;

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let mailer: Mailer;
let dir: string;
let filesDir: string;
const sent: RenderedMail[] = [];
const staff: Record<string, string> = {};
const ids: Record<string, string> = {};

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

// ---------------------------------------------------------------------------
// Asking

let addresses = 0;
/** A client address nobody has used yet, so one test's counts never reach another's. */
function freshAddress(): string {
  addresses += 1;
  return `10.72.${String(Math.floor(addresses / 250))}.${String((addresses % 250) + 1)}`;
}

interface Ask {
  readonly cookies?: Readonly<Record<string, string | undefined>>;
  readonly host?: string;
  readonly from?: string;
  readonly accept?: string;
}

const cookieHeader = (cookies: Ask["cookies"]): Record<string, string> => {
  const pairs = Object.entries(cookies ?? {}).filter(([, v]) => v !== undefined);
  return pairs.length === 0 ? {} : { cookie: pairs.map(([k, v]) => `${k}=${v ?? ""}`).join("; ") };
};

const hostOf = (origin: string) => new URL(origin).host;

function get(url: string, ask: Ask = {}): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url,
    headers: {
      host: hostOf(ask.host ?? PUBLIC),
      accept: ask.accept ?? HTML,
      ...cookieHeader(ask.cookies),
    },
    remoteAddress: ask.from ?? freshAddress(),
  });
}

function post(
  url: string,
  fields: Record<string, string> = {},
  ask: Ask & { readonly origin?: string } = {},
): Promise<LightMyRequestResponse> {
  const host = ask.host ?? PUBLIC;
  return app.inject({
    method: "POST",
    url,
    headers: {
      host: hostOf(host),
      origin: ask.origin ?? host,
      accept: HTML,
      "content-type": "application/x-www-form-urlencoded",
      ...cookieHeader(ask.cookies),
    },
    remoteAddress: ask.from ?? freshAddress(),
    payload: new URLSearchParams(fields).toString(),
  });
}

function setCookies(reply: LightMyRequestResponse): string[] {
  const set = reply.headers["set-cookie"];
  return Array.isArray(set) ? set : typeof set === "string" ? [set] : [];
}

function cookieOf(reply: LightMyRequestResponse, name: string): string | undefined {
  for (const c of setCookies(reply)) {
    const m = new RegExp(`^${name}=([^;]+)`).exec(c);
    if (m?.[1] !== undefined) return m[1];
  }
  return undefined;
}

/** The code in the newest email to an address. */
async function codeFor(email: string): Promise<string> {
  await mailer.outbox.idle();
  const mail = sent.filter((m) => m.to === email).at(-1);
  const digits = /^(\d{4}) (\d{4})$/m.exec(mail?.text ?? "");
  if (digits === null) throw new Error(`no code emailed to ${email}`);
  return `${digits[1] ?? ""}${digits[2] ?? ""}`;
}

/** Asks for a code; gives the browser's cookie for it. */
async function askCode(email: string, host = PUBLIC): Promise<string> {
  const r = await post("/site/account/code", { email }, { host });
  expect(r.statusCode, r.body).toBe(303);
  return cookieOf(r, CODE) ?? "";
}

const enter = (code: string, cookie: string | undefined, host = PUBLIC) =>
  post("/site/account/sign-in", { code }, { host, cookies: { [CODE]: cookie } });

/** Signs an address in as a visitor would; gives their session's token. */
async function signIn(email: string, host = PUBLIC): Promise<string> {
  // As if an hour had passed since the address's last codes.
  await w.db.execute(sql`DELETE FROM public.visitor_sign_in_codes WHERE email = ${email}`);
  const cookie = await askCode(email, host);
  const r = await enter(await codeFor(email), cookie, host);
  expect(r.statusCode, r.body).toBe(303);
  const token = cookieOf(r, SESSION);
  if (token === undefined) throw new Error("no visitor session");
  return token;
}

async function staffCall(
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
  site: SiteId = w.a1,
) {
  const token = staff[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      [SITE_HEADER]: site,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

interface Member {
  visitorId: string;
  email: string;
  steward: boolean;
}

const membersAt = (group: string, site: SiteId = w.a1) =>
  `/api/sites/${site}/visitor-groups/${group}/members`;

async function addMember(group: string, email: string): Promise<Member> {
  const r = await staffCall("POST", membersAt(group), "manager", { email });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  const member = (r.json.members as Member[]).find((m) => m.email === email);
  if (member === undefined) throw new Error("not added");
  return member;
}

async function removeMember(group: string, email: string): Promise<void> {
  const list = (await staffCall("GET", membersAt(group), "manager")).json.members as Member[];
  const member = list.find((m) => m.email === email);
  if (member !== undefined) {
    await staffCall("DELETE", `${membersAt(group)}/${member.visitorId}`, "manager");
  }
}

async function makeGroup(name: string, site: SiteId = w.a1): Promise<string> {
  const r = await staffCall(
    "POST",
    `/api/sites/${site}/visitor-groups`,
    "root",
    { name, kind: "community" },
    site,
  );
  return (r.json.groups as { id: string; name: string }[]).find((g) => g.name === name)?.id ?? "";
}

async function makeProtocol(body: Record<string, unknown>): Promise<string> {
  const r = await staffCall("POST", `/api/sites/${w.a1}/cultural-protocols`, "root", body);
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return (
    (r.json.protocols as { id: string; name: string }[]).find((p) => p.name === body.name)?.id ?? ""
  );
}

async function putUnder(record: string, protocolId: string): Promise<void> {
  const r = await staffCall("PUT", `/api/records/${record}/cultural-protocol`, "root", {
    protocolId,
  });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
}

const turn = async (on: boolean, site: SiteId = w.a1) => {
  const r = await staffCall("PUT", `/api/sites/${site}/visitor-sign-in`, "root", { on }, site);
  expect(r.status).toBe(200);
  // A page keeps its site's look for up to two seconds.
  await new Promise((resolve) => setTimeout(resolve, 2_100));
};

/** Runs `work` with 0660's guards off, to make a row as old as it would be later. */
async function later(table: "sessions" | "codes", minutes: number, email: string): Promise<void> {
  await w.db.transaction(async (tx) => {
    if (table === "codes") {
      await tx.execute(
        sql`ALTER TABLE public.visitor_sign_in_codes DISABLE TRIGGER visitor_sign_in_codes_fixed`,
      );
      await tx.execute(sql`
        UPDATE public.visitor_sign_in_codes
        SET created_at = created_at - make_interval(mins => ${minutes}),
            expires_at = expires_at - make_interval(mins => ${minutes})
        WHERE email = ${email}`);
      await tx.execute(
        sql`ALTER TABLE public.visitor_sign_in_codes ENABLE ALWAYS TRIGGER visitor_sign_in_codes_fixed`,
      );
      return;
    }
    await tx.execute(
      sql`ALTER TABLE public.visitor_sessions DISABLE TRIGGER visitor_sessions_fixed`,
    );
    await tx.execute(sql`
      UPDATE public.visitor_sessions s
      SET created_at = s.created_at - make_interval(mins => ${minutes}),
          expires_at = s.expires_at - make_interval(mins => ${minutes})
      FROM public.visitor_accounts v WHERE v.id = s.visitor_id AND v.email = ${email}`);
    await tx.execute(
      sql`ALTER TABLE public.visitor_sessions ENABLE ALWAYS TRIGGER visitor_sessions_fixed`,
    );
  });
}

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t172c_reader_${newSiteId().slice(0, 8)}`;
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", readerRole));
  } finally {
    await server.close();
  }
  await w.db.transaction((q) => grantPublicReaderRole(q, readerRole));
  const url = new URL(w.testDb.url);
  url.username = readerRole;
  reader = openDatabase(url.toString(), { max: 4 });
  for (const key of ["t-object", "t-asset", "t-unit"]) {
    ok(
      await w.service.saveDublinCoreMapping(
        { organizationId: w.a, actor: actorOf(w.root) },
        key,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
  staff.root = (await fullSession(w.db, w.root, w.a)).token;
  staff.manager = (await fullSession(w.db, w.manager, w.a)).token;
  staff.cataloger = (await fullSession(w.db, w.cataloger, w.a)).token;
  staff.reader = (await fullSession(w.db, w.reader, w.a)).token;
  staff.stranger = (await fullSession(w.db, w.stranger, w.b)).token;

  dir = mkdtempSync(join(tmpdir(), "oculus-t172c-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t172c-files-"));
  mailer = createMailer({
    transport: {
      sender: "smtp",
      send: (mail) => {
        sent.push(mail);
        return Promise.resolve();
      },
    },
    adminOrigin: ADMIN,
    production: false,
    log: () => undefined,
  });
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    mailer,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC},${SECOND}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1},${SECOND}=${w.a2}`,
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });

  // An open record; one for any group; one for the clan only; and one for the
  // clan at another time of year.
  ids.open = (await makeObject(w, w.a, w.a1, "An invented open lantern")).id;
  ids.group = (await makeObject(w, w.a, w.a1, "An invented shared basket")).id;
  ids.clan = (await makeObject(w, w.a, w.a1, "An invented clan mask")).id;
  ids.season = (await makeObject(w, w.a, w.a1, "An invented winter story")).id;
  // A scan of the clan's object, with a picture.
  ids.scan = await makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title: "An invented clan photograph",
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });
  const uploaded = await app.inject({
    method: "POST",
    url: `/api/records/${ids.scan}/files`,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${staff.root}`,
      [CSRF_HEADER]: csrfTokenFor(staff.root) ?? "",
      "content-type": "application/octet-stream",
      "if-match": '"v1"',
      [FILE_NAME_HEADER]: "mask.jpg",
    },
    payload: makeJpeg(64, 48),
  });
  expect([200, 201], uploaded.body).toContain(uploaded.statusCode);
  ids.file = uploaded.json<{ file: { id: string } }>().file.id;
  for (const id of [ids.open, ids.group, ids.clan, ids.season, ids.scan]) {
    await publishAs(w, w.a, id);
  }

  ids.clanGroup = await makeGroup("Invented Clan");
  ids.friends = await makeGroup("Invented Friends");
  const anyGroup = await makeProtocol({ name: "Any group", access: "group" });
  const clanOnly = await makeProtocol({
    name: "Clan only",
    access: "strict",
    groupIds: [ids.clanGroup],
  });
  // A single day about half a year from now, whatever today is.
  const far = new Date(Date.now() + 182 * 86_400_000).toISOString().slice(5, 10);
  const outOfSeason = await makeProtocol({
    name: "Clan, another time of year",
    access: "strict",
    groupIds: [ids.clanGroup],
    season: { from: far === "02-29" ? "02-28" : far, to: far === "02-29" ? "02-28" : far },
  });
  await putUnder(ids.group, anyGroup);
  await putUnder(ids.clan, clanOnly);
  await putUnder(ids.scan, clanOnly);
  await putUnder(ids.season, outOfSeason);
}, 180_000);

afterAll(async () => {
  await app.close();
  await mailer.close();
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

describe("before a site manager turns visitors' sign-in on", () => {
  it("there is no such page, no code is sent, and only a manager may turn it on", async () => {
    const missing = await get("/no-such-page");
    expect(missing.body).not.toContain("/site/account");
    for (const url of [
      "/site/account",
      "/site/account/code",
      "/site/account/items",
      "/site/account/delete",
      `/site/account/groups/${ids.clanGroup ?? ""}`,
    ]) {
      const r = await get(url);
      expect([url, r.statusCode, r.body]).toEqual([url, 404, missing.body]);
    }
    const asked = await post("/site/account/code", { email: "ada@invented.example" });
    expect(asked.statusCode).toBe(404);
    await mailer.outbox.idle();
    expect(sent).toEqual([]);
    const setting = `/api/sites/${w.a1}/visitor-sign-in`;
    for (const who of ["cataloger", "reader", "stranger"]) {
      expect((await staffCall("GET", setting, who)).status).toBe(404);
      expect((await staffCall("PUT", setting, who, { on: true })).status).toBe(404);
      expect((await staffCall("GET", membersAt(ids.clanGroup ?? ""), who)).status).toBe(404);
      expect(
        (await staffCall("POST", membersAt(ids.clanGroup ?? ""), who, { email: "x@y.example" }))
          .status,
      ).toBe(404);
    }
    expect((await staffCall("GET", setting, "manager")).json).toEqual({ on: false, email: true });
    expect((await staffCall("PUT", setting, "manager", { on: "yes" })).status).toBe(422);
    expect((await staffCall("PUT", setting, "manager", { on: true })).json).toEqual({
      on: true,
      email: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    const page = await get("/site/account");
    expect(page.statusCode).toBe(200);
    expect(page.headers["cache-control"]).toContain("no-store");
    expect(page.body).toContain('name="email"');
    // The other site is as it was.
    expect((await get("/site/account", { host: SECOND })).statusCode).toBe(404);
  });
});

describe("with visitors' sign-in on", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it("asks, emails and answers alike for every address, whether or not it has an account", async () => {
    // One who signed in before, one only added to a group, one of the staff, one nobody knows.
    await signIn("known@invented.example");
    await addMember(ids.friends ?? "", "added@invented.example");
    const [row] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.manager}::uuid`,
    );
    const people = [
      "known@invented.example",
      "added@invented.example",
      row?.email ?? "",
      "nobody@invented.example",
    ];
    sent.length = 0;
    const answers = [];
    for (const email of people) {
      const r = await post("/site/account/code", { email: ` ${email.toUpperCase()} ` });
      const wrong = await enter("0000 0000", cookieOf(r, CODE));
      const headers: Record<string, unknown> = { ...r.headers };
      delete headers.date;
      answers.push({
        status: r.statusCode,
        body: r.body,
        headers: { ...headers, "set-cookie": setCookies(r).map((c) => c.replace(/=[^;]+/, "=…")) },
        wrong: [wrong.statusCode, wrong.body],
      });
    }
    for (const a of answers) expect(a).toEqual(answers[0]);
    expect(answers[0]?.status).toBe(303);
    await mailer.outbox.idle();
    // Every one got the same email but for its code: no name, no link, nothing of an account.
    expect(sent.map((m) => m.to)).toEqual(people);
    const plain = sent.map((m) =>
      [m.subject, m.text, m.html].join("\n").replace(/\d{4} \d{4}|\d\d:\d\d UTC/g, "…"),
    );
    expect(new Set(plain).size).toBe(1);
    expect(plain[0]).not.toContain("http");
    // Asking made no account for the address nobody knows.
    expect(
      await w.db.rows(
        sql`SELECT 1 FROM public.visitor_accounts WHERE email = 'nobody@invented.example'`,
      ),
    ).toEqual([]);
    // What isn't an address is said, for anyone.
    expect((await post("/site/account/code", { email: "not an address" })).statusCode).toBe(422);
    await removeMember(ids.friends ?? "", "added@invented.example");
  });

  it("answers the same past an address's five codes an hour, and sends no more", async () => {
    const email = "often@invented.example";
    const seen = new Set<string>();
    let last = "";
    for (let n = 0; n < 7; n += 1) {
      const r = await post("/site/account/code", { email });
      last = cookieOf(r, CODE) ?? "";
      seen.add(
        JSON.stringify([
          r.statusCode,
          r.body,
          r.headers.location,
          setCookies(r).map((c) => c.replace(/=[^;]+/, "=…")),
        ]),
      );
    }
    expect(seen.size).toBe(1);
    await mailer.outbox.idle();
    expect(sent).toHaveLength(5);
    // The last cookie has no code behind it, and says so as any wrong code does.
    const none = await enter("1234 5678", last);
    expect(none.statusCode).toBe(422);
    // Asked at once, still no more than five.
    const email2 = "atonce@invented.example";
    await Promise.all(
      Array.from({ length: 9 }, () => post("/site/account/code", { email: email2 })),
    );
    await mailer.outbox.idle();
    expect(sent.filter((m) => m.to === email2)).toHaveLength(5);
  });

  it("limits what one computer may ask for and try", async () => {
    const from = freshAddress();
    const statuses = [];
    for (let n = 0; n <= VISITOR_LIMITS.codesPerAddressPerHour; n += 1) {
      const email = `many${String(n)}@invented.example`;
      statuses.push((await post("/site/account/code", { email }, { from })).statusCode);
    }
    expect(statuses.slice(0, -1).every((s) => s === 303)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    const tries = freshAddress();
    let status = 0;
    for (let n = 0; n <= VISITOR_LIMITS.triesPerAddressPerHour; n += 1) {
      status = (await post("/site/account/sign-in", { code: "12345678" }, { from: tries }))
        .statusCode;
    }
    expect(status).toBe(429);
  });

  it("takes a code five times at most, once, for ten minutes, in the browser that asked", async () => {
    const email = "careful@invented.example";
    // Another browser: with no cookie, someone else's, or a made-up one.
    const cookie = await askCode(email);
    const code = await codeFor(email);
    const other = await askCode("someone@invented.example");
    for (const wrong of [undefined, other, "A".repeat(43)]) {
      const r = await enter(code, wrong);
      expect(r.statusCode).toBe(422);
      expect(cookieOf(r, SESSION)).toBeUndefined();
    }
    // As typed from the email, with its space; then never again.
    const r = await enter(`${code.slice(0, 4)} ${code.slice(4)}`, cookie);
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe("/site/account");
    const set = setCookies(r).find((c) => c.startsWith(`${SESSION}=`)) ?? "";
    for (const part of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=604800"]) {
      expect(set).toContain(part);
    }
    expect((await enter(code, cookie)).statusCode).toBe(422);

    // Five wrong tries: the right one no longer works. Sent together, no more get through.
    const second = await askCode(email);
    const right = await codeFor(email);
    const wrong = right === "00000000" ? "11111111" : "00000000";
    await Promise.all(Array.from({ length: 8 }, () => enter(wrong, second)));
    expect((await enter(right, second)).statusCode).toBe(422);
    const [tried] = await w.db.rows<{ tries: number }>(
      sql`SELECT max(tries)::int AS tries FROM public.visitor_sign_in_codes WHERE email = ${email}`,
    );
    expect(tried?.tries).toBe(5);

    // Eleven minutes later.
    const third = await askCode(email);
    const old = await codeFor(email);
    await later("codes", 11, email);
    expect((await enter(old, third)).statusCode).toBe(422);
    // Nothing kept lets anyone work a code out: neither it nor the browser's token is stored.
    const stored = JSON.stringify(await w.db.rows(sql`SELECT * FROM public.visitor_sign_in_codes`));
    expect(stored).not.toContain(third);
    expect(stored).not.toContain(old);
  });

  it("ends a sign-in after seven days, on sign-out, past five browsers, and never stores its token", async () => {
    const email = "days@invented.example";
    const token = await signIn(email);
    const asked = { cookies: { [SESSION]: token } };
    expect((await get("/site/account", asked)).body).toContain(email);
    expect(
      JSON.stringify(await w.db.rows(sql`SELECT * FROM public.visitor_sessions`)),
    ).not.toContain(token);
    // Using it doesn't lengthen it.
    await later("sessions", 7 * 24 * 60 - 5, email);
    expect((await get("/site/account", asked)).body).toContain(email);
    await later("sessions", 10, email);
    expect((await get("/site/account", asked)).body).not.toContain(email);
    await runCleanup(w.db);
    expect(
      await w.db.rows(sql`
        SELECT 1 FROM public.visitor_sessions s JOIN public.visitor_accounts v ON v.id = s.visitor_id
        WHERE v.email = ${email}`),
    ).toEqual([]);

    // The table itself refuses a longer one, or one made longer.
    await expect(
      w.db.execute(sql`
        INSERT INTO public.visitor_sessions
          (token_hash, organization_id, site_id, visitor_id, created_at, expires_at)
        SELECT repeat('a', 64), organization_id, site_id, id, now(), now() + interval '8 days'
        FROM public.visitor_accounts WHERE email = ${email}`),
    ).rejects.toMatchObject({ code: "23514" });
    const browsers = [];
    for (let n = 0; n < 6; n += 1) browsers.push(await signIn(email));
    await expect(
      w.db.execute(sql`
        UPDATE public.visitor_sessions SET expires_at = expires_at + interval '1 minute'`),
    ).rejects.toMatchObject({ constraint: "visitor_accounts_fixed" });
    const signedIn = [];
    for (const t of browsers) {
      signedIn.push(
        (await get("/site/account", { cookies: { [SESSION]: t } })).body.includes(email),
      );
    }
    expect(signedIn).toEqual([false, true, true, true, true, true]);

    const last = browsers.at(-1);
    const out = await post("/site/account/sign-out", {}, { cookies: { [SESSION]: last } });
    expect(out.statusCode).toBe(303);
    expect(setCookies(out).join()).toContain("Max-Age=0");
    expect((await get("/site/account", { cookies: { [SESSION]: last } })).body).not.toContain(
      email,
    );
  });

  it("takes its forms only from the site's own pages", async () => {
    const token = await signIn("forms@invented.example");
    for (const url of ["/site/account/code", "/site/account/sign-out", "/site/account/delete"]) {
      const r = await post(
        url,
        { email: "forms@invented.example" },
        { origin: "https://elsewhere.example", cookies: { [SESSION]: token } },
      );
      expect(r.statusCode).toBe(403);
    }
    expect((await get("/site/account", { cookies: { [SESSION]: token } })).body).toContain(
      "forms@invented.example",
    );
  });

  it("never lets a visitor's sign-in reach a staff route, in any cookie", async () => {
    // The most a visitor can be: in every group, and a steward, with a manager's own address.
    const [row] = await w.db.rows<{ email: string }>(
      sql`SELECT email FROM public.users WHERE id = ${w.manager}::uuid`,
    );
    const email = row?.email ?? "";
    for (const group of [ids.clanGroup ?? "", ids.friends ?? ""]) {
      const member = await addMember(group, email);
      await staffCall("PUT", `${membersAt(group)}/${member.visitorId}`, "manager", {
        steward: true,
      });
    }
    const token = await signIn(email);
    const routes = staffApiRoutes({ db: w.db, service: w.service, log: () => undefined });
    expect(routes.length).toBeGreaterThan(300);
    const known: Record<string, string> = {
      id: ids.open ?? "",
      groupId: ids.clanGroup ?? "",
      visitorId: ids.open ?? "",
    };
    let checked = 0;
    for (const route of routes) {
      const url = route.path
        .replace(/:([A-Za-z]+)/g, (_, name: string) =>
          route.path.startsWith("/api/sites/:id") && name === "id" ? w.a1 : (known[name] ?? "x"),
        )
        .replace("*", "x");
      const ask = (cookie: string | undefined) =>
        app.inject({
          method: route.method,
          url,
          headers: {
            host: "localhost",
            origin: ADMIN,
            [SITE_HEADER]: w.a1,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            ...(cookie === undefined ? {} : { cookie }),
          },
          remoteAddress: freshAddress(),
        });
      const none = await ask(undefined);
      for (const cookie of [
        `${SESSION}=${token}`,
        `${OCULUS_COOKIES.session}=${token}`,
        `${OCULUS_COOKIES.session}=${token}; ${SESSION}=${token}`,
      ]) {
        const r = await ask(cookie);
        // Exactly what someone with no cookie at all gets.
        expect([route.method, url, r.statusCode, r.body]).toEqual([
          route.method,
          url,
          none.statusCode,
          none.body,
        ]);
        // The connector's own description of itself is anyone's; every `/api` route is not.
        if (url.startsWith("/api/")) {
          expect(r.statusCode, `${route.method} ${url}`).not.toBe(200);
        }
      }
      checked += 1;
    }
    expect(checked).toBe(routes.length);
    // The staff's own sign-in state neither, nor the public host's `/api`.
    const session = await app.inject({
      method: "GET",
      url: "/api/session",
      headers: { host: "localhost", cookie: `${OCULUS_COOKIES.session}=${token}` },
    });
    expect(session.statusCode).not.toBe(200);
    expect(
      (await get("/api/session", { cookies: { [OCULUS_COOKIES.session]: token } })).statusCode,
    ).toBe(404);
    // And a member of the staff's session is no visitor's, on the public site.
    for (const name of [SESSION, OCULUS_COOKIES.session]) {
      const r = await get(`/records/${ids.clan ?? ""}`, { cookies: { [name]: staff.root } });
      expect(r.statusCode).toBe(404);
    }
    // Signing in made no person on the staff, and gave the manager's account nothing.
    const people = await w.db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.users WHERE email = ${email}`,
    );
    expect(people[0]?.n).toBe(1);
    expect(
      await w.db.rows(sql`
        SELECT 1 FROM public.visitor_accounts v JOIN public.users u ON u.id = v.id`),
    ).toEqual([]);
    for (const group of [ids.clanGroup ?? "", ids.friends ?? ""]) await removeMember(group, email);
  }, 120_000);

  it("shows a visitor what their groups' protocols allow, and no one else anything", async () => {
    const member = "clan@invented.example";
    const friend = "friend@invented.example";
    await addMember(ids.clanGroup ?? "", member);
    await addMember(ids.friends ?? "", friend);
    const clan = { [SESSION]: await signIn(member) };
    const friends = { [SESSION]: await signIn(friend) };
    const outside = { [SESSION]: await signIn("outside@invented.example") };
    const missing = (await get("/no-such-page")).body;
    const read = async (id: string | undefined, cookies?: Record<string, string>) => {
      const url = `/records/${id ?? ""}`;
      const r = await get(url, cookies === undefined ? {} : { cookies });
      // Hidden is the missing page, byte for byte (D-133), and as data the same 404.
      if (r.statusCode === 404) expect(r.body).toBe(missing);
      const json = await get(url, {
        accept: "application/json",
        ...(cookies === undefined ? {} : { cookies }),
      });
      expect(json.statusCode).toBe(r.statusCode);
      expect(r.headers["cache-control"]).toContain("no-store");
      expect(json.headers["cache-control"]).toContain("no-store");
      return r.statusCode;
    };
    const table = async (id: string | undefined) => [
      await read(id),
      await read(id, outside),
      await read(id, friends),
      await read(id, clan),
    ];
    expect(await table(ids.open)).toEqual([200, 200, 200, 200]);
    expect(await table(ids.group)).toEqual([404, 404, 200, 200]);
    expect(await table(ids.clan)).toEqual([404, 404, 404, 200]);
    // Its time of year hides it from its own group too.
    expect(await table(ids.season)).toEqual([404, 404, 404, 404]);
    // A made-up or another kind of token opens nothing.
    for (const t of ["B".repeat(43), "short", staff.root ?? ""]) {
      expect(await read(ids.clan, { [SESSION]: t })).toBe(404);
    }

    // Its page says who it is shown to, and offers nothing only a public record has.
    const page = (await get(`/records/${ids.clan ?? ""}`, { cookies: clan })).body;
    expect(page).toContain("An invented clan mask");
    expect(page).toContain("Shown to you as a member of a group");
    expect(page).not.toContain("/site/messages/");
    expect(page).not.toContain("/mods");
    const open = (await get(`/records/${ids.open ?? ""}`, { cookies: clan })).body;
    expect(open).not.toContain("Shown to you as a member of a group");
    expect(open).toContain("/site/messages/");
    // The reads that follow, by anyone, are anyone's: nothing was kept.
    expect(await read(ids.clan)).toBe(404);

    // Its picture: for the member only, and kept by no cache.
    for (const url of [
      `/records/${ids.scan ?? ""}/files/${ids.file ?? ""}`,
      `/site/images/${ids.scan ?? ""}/${ids.file ?? ""}`,
      `/records/${ids.scan ?? ""}/files/${ids.file ?? ""}/iiif/info.json`,
      `/records/${ids.scan ?? ""}/files/${ids.file ?? ""}/iiif/full/max/0/default.jpg`,
    ]) {
      expect((await get(url)).statusCode).toBe(404);
      expect((await get(url, { cookies: friends })).statusCode).toBe(404);
      const shown = await get(url, { cookies: clan });
      expect([url, shown.statusCode]).toEqual([url, 200]);
      expect(shown.headers["cache-control"]).toContain("no-store");
      expect(shown.headers["access-control-allow-origin"]).toBeUndefined();
      expect((await get(url)).statusCode).toBe(404);
    }
    // What other systems read stays the public's: never the visitor's.
    for (const url of [
      `/iiif/${ids.scan ?? ""}/manifest`,
      `/records/${ids.clan ?? ""}/mods`,
      `/search?q=mask`,
      `/browse`,
      `/sitemap.xml`,
    ]) {
      const theirs = await get(url, { cookies: clan });
      expect([url, theirs.statusCode, theirs.body]).toEqual([
        url,
        (await get(url)).statusCode,
        (await get(url)).body,
      ]);
      expect(theirs.body).not.toContain("clan mask");
    }

    // Their list has what they may see now, and nothing more.
    const list = async (cookies: Record<string, string>) =>
      (await get("/site/account/items", { cookies })).body;
    const clans = await list(clan);
    expect(clans).toContain("An invented clan mask");
    expect(clans).toContain("An invented shared basket");
    expect(clans).not.toContain("winter story");
    const theirs = await list(friends);
    expect(theirs).toContain("An invented shared basket");
    expect(theirs).not.toContain("clan mask");
    expect(await list(outside)).not.toContain("An invented");
    expect((await get("/site/account/items")).headers.location).toBe("/site/account");

    // Taken out of the group: gone from the very next request.
    await removeMember(ids.clanGroup ?? "", member);
    expect(await read(ids.clan, clan)).toBe(404);
    expect(await read(ids.group, clan)).toBe(404);
    expect(await list(clan)).not.toContain("An invented");
    await removeMember(ids.friends ?? "", friend);
  }, 60_000);

  it("keeps each site's visitors, groups and codes its own", async () => {
    await turn(true, w.a2);
    const email = "both@invented.example";
    await addMember(ids.clanGroup ?? "", email);
    // Signed in on the second site: nothing on the first, whichever host is asked.
    const second = await signIn(email, SECOND);
    expect(
      (await get("/site/account", { host: SECOND, cookies: { [SESSION]: second } })).body,
    ).toContain(email);
    expect((await get("/site/account", { cookies: { [SESSION]: second } })).body).not.toContain(
      email,
    );
    expect(
      (await get(`/records/${ids.clan ?? ""}`, { cookies: { [SESSION]: second } })).statusCode,
    ).toBe(404);
    // A code asked for on one site isn't taken on the other.
    const cookie = await askCode(email);
    const code = await codeFor(email);
    expect((await enter(code, cookie, SECOND)).statusCode).toBe(422);
    expect((await enter(code, cookie)).statusCode).toBe(303);
    // A manager of the first can't reach the second's groups, nor name one as the first's.
    const theirs = await makeGroup("Invented Second Group", w.a2);
    expect((await staffCall("GET", membersAt(theirs, w.a2), "manager")).status).toBe(404);
    expect((await staffCall("GET", membersAt(theirs), "manager")).status).toBe(404);
    expect(
      (await staffCall("POST", membersAt(theirs), "manager", { email: "x@invented.example" }))
        .status,
    ).toBe(404);
    await removeMember(ids.clanGroup ?? "", email);
  });

  it("lets a group's steward, and no other visitor, add and remove its members", async () => {
    const group = ids.clanGroup ?? "";
    const address = `/site/account/groups/${group}`;
    const steward = await addMember(group, "steward@invented.example");
    const plain = await addMember(group, "plain@invented.example");
    const other = await addMember(group, "second-steward@invented.example");
    for (const m of [steward, other]) {
      const r = await staffCall("PUT", `${membersAt(group)}/${m.visitorId}`, "manager", {
        steward: true,
      });
      expect((r.json.members as Member[]).find((x) => x.email === m.email)?.steward).toBe(true);
    }
    const theirs = { cookies: { [SESSION]: await signIn("steward@invented.example") } };
    const members = { cookies: { [SESSION]: await signIn("plain@invented.example") } };
    const missing = (await get("/no-such-page")).body;
    const list = async () =>
      ((await staffCall("GET", membersAt(group), "manager")).json.members as Member[]).map(
        (m) => m.email,
      );
    const before = await list();

    // Not signed in, a plain member, a steward of another group's page: the missing page.
    for (const ask of [{}, members]) {
      for (const r of [
        await get(address, ask),
        await post(`${address}/add`, { email: "sneaky@invented.example" }, ask),
        await post(`${address}/remove`, { member: steward.visitorId }, ask),
      ]) {
        expect([r.statusCode, r.body]).toEqual([404, missing]);
      }
    }
    const elsewhere = `/site/account/groups/${ids.friends ?? ""}`;
    expect((await get(elsewhere, theirs)).statusCode).toBe(404);
    expect(
      (await post(`${elsewhere}/add`, { email: "sneaky@invented.example" }, theirs)).statusCode,
    ).toBe(404);
    expect(await list()).toEqual(before);

    // The steward's page: its members, and a new one added, then removed.
    const page = await get(address, theirs);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("plain@invented.example");
    const added = await post(`${address}/add`, { email: " New@Invented.example " }, theirs);
    expect([added.statusCode, added.headers.location]).toEqual([303, address]);
    expect(await list()).toContain("new@invented.example");
    expect(
      (await post(`${address}/add`, { email: "new@invented.example" }, theirs)).statusCode,
    ).toBe(422);
    expect((await post(`${address}/add`, { email: "nonsense" }, theirs)).statusCode).toBe(422);
    expect((await post(`${address}/remove`, { member: plain.visitorId }, theirs)).statusCode).toBe(
      303,
    );
    expect(await list()).not.toContain("plain@invented.example");
    // Not a steward, themselves included, and not another group's member.
    for (const id of [other.visitorId, steward.visitorId, "nonsense"]) {
      expect((await post(`${address}/remove`, { member: id }, theirs)).statusCode).toBe(303);
    }
    expect(await list()).toEqual(expect.arrayContaining([steward.email, other.email]));

    // No longer a steward: the page is gone at once.
    await staffCall("PUT", `${membersAt(group)}/${steward.visitorId}`, "manager", {
      steward: false,
    });
    expect((await get(address, theirs)).statusCode).toBe(404);

    // Each change is logged, with who made it, and never an address.
    const log = await w.db.rows<{ action: string; by_visitor: boolean }>(sql`
      SELECT action, actor_visitor_id IS NOT NULL AS by_visitor FROM public.visitor_group_events
      WHERE group_id = ${group}::uuid AND actor_visitor_id = ${steward.visitorId}::uuid
      ORDER BY occurred_at`);
    expect(log.map((e) => e.action)).toEqual(["member_added", "member_removed"]);
    const all = JSON.stringify(await w.db.rows(sql`SELECT * FROM public.visitor_group_events`));
    expect(all).not.toContain("@");
    await expect(w.db.execute(sql`DELETE FROM public.visitor_group_events`)).rejects.toMatchObject({
      constraint: "visitor_group_events_append_only",
    });
    for (const m of await list()) await removeMember(group, m);
  }, 60_000);

  it("checks what a manager sends about members", async () => {
    const group = ids.friends ?? "";
    expect(codes(await staffCall("POST", membersAt(group), "manager", { email: "no" }))).toEqual([
      "invalid_email",
    ]);
    const member = await addMember(group, "twice@invented.example");
    expect(
      codes(
        await staffCall("POST", membersAt(group), "manager", { email: "twice@invented.example" }),
      ),
    ).toEqual(["already_member"]);
    const at = `${membersAt(group)}/${member.visitorId}`;
    expect((await staffCall("PUT", at, "manager", { steward: "yes" })).status).toBe(422);
    expect((await staffCall("DELETE", at, "manager")).json).toEqual({ members: [] });
    expect((await staffCall("DELETE", at, "manager")).status).toBe(404);
    // An address that never signed in and is in no group isn't kept.
    expect(
      await w.db.rows(
        sql`SELECT 1 FROM public.visitor_accounts WHERE email = 'twice@invented.example'`,
      ),
    ).toEqual([]);
  });

  it("deletes a visitor's account when they ask, address and all", async () => {
    const email = "leaving@invented.example";
    await addMember(ids.clanGroup ?? "", email);
    const cookies = { [SESSION]: await signIn(email) };
    expect((await get("/site/account/delete", { cookies })).statusCode).toBe(200);
    const done = await post("/site/account/delete", {}, { cookies });
    expect(done.statusCode).toBe(303);
    expect((await get(`/records/${ids.clan ?? ""}`, { cookies })).statusCode).toBe(404);
    for (const rows of [
      await w.db.rows(sql`SELECT 1 FROM public.visitor_accounts WHERE email = ${email}`),
      await w.db.rows(sql`SELECT 1 FROM public.visitor_sign_in_codes WHERE email = ${email}`),
      (await staffCall("GET", membersAt(ids.clanGroup ?? ""), "manager")).json.members as Member[],
    ]) {
      expect(rows).toEqual([]);
    }
  });

  it("signs every visitor out at once when a manager turns it off", async () => {
    const email = "off@invented.example";
    await addMember(ids.clanGroup ?? "", email);
    const cookies = { [SESSION]: await signIn(email) };
    const waiting = await askCode(email);
    const code = await codeFor(email);
    expect((await get(`/records/${ids.clan ?? ""}`, { cookies })).statusCode).toBe(200);
    await staffCall("PUT", `/api/sites/${w.a1}/visitor-sign-in`, "manager", { on: false });
    // The next request, before any page's copy of the site's look runs out.
    expect((await get(`/records/${ids.clan ?? ""}`, { cookies })).statusCode).toBe(404);
    expect((await get("/site/account", { cookies })).statusCode).toBe(404);
    expect((await enter(code, waiting)).statusCode).toBe(404);
    await turn(true);
    // On again: the old sign-in and code stay ended; the group kept its member.
    expect((await get(`/records/${ids.clan ?? ""}`, { cookies })).statusCode).toBe(404);
    expect((await enter(code, waiting)).statusCode).toBe(422);
    const again = { [SESSION]: await signIn(email) };
    expect((await get(`/records/${ids.clan ?? ""}`, { cookies: again })).statusCode).toBe(200);
    await removeMember(ids.clanGroup ?? "", email);
  });

  it("gives the public reader nothing but its own answer", async () => {
    await addMember(ids.clanGroup ?? "", "reader@invented.example");
    const token = await signIn("reader@invented.example");
    // The reader's connection can read none of the tables, whatever it sets.
    for (const query of [
      sql`SELECT email FROM public.visitor_accounts`,
      sql`SELECT token_hash FROM public.visitor_sessions`,
      sql`SELECT 1 FROM public.visitor_group_members`,
    ]) {
      await expect(reader.rows(query)).rejects.toMatchObject({ code: "42501" });
    }
    // Naming a visitor's ID, or the token itself, opens nothing: only the hash of a live session does.
    const [visitor] = await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.visitor_accounts WHERE email = 'reader@invented.example'`,
    );
    const [protocol] = await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.cultural_protocols WHERE name = 'Clan only'`,
    );
    for (const named of ["", visitor?.id ?? "", token]) {
      const [seen] = await reader.transaction(async (tx) => {
        await tx.execute(sql`SELECT set_config('oculus.visitor_session', ${named}, true)`);
        return tx.rows<{ ok: boolean }>(sql`
          SELECT public.visitor_sees_protocol(${w.a}::uuid, ${protocol?.id ?? ""}::uuid) AS ok`);
      });
      expect(seen?.ok).toBe(false);
    }
    await removeMember(ids.clanGroup ?? "", "reader@invented.example");
  });

  it("tells the change in the audit trail, a visitor's own as no one's on the staff", async () => {
    const trail = await staffCall("GET", "/api/audit?limit=100", "root");
    expect(trail.status).toBe(200);
    const lines = (
      trail.json.entries as { type: string; action?: string; actor: string; name?: string }[]
    ).filter((e) => e.type === "cultural_protocol");
    expect(lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "member_added", name: "Invented Clan" }),
        expect.objectContaining({ action: "sign_in_off" }),
        expect.objectContaining({ action: "member_removed", actor: "visitor" }),
      ]),
    );
  });
});

// Visitors' favourites and saved lists (T-172e, D-667). Sign-in is on here
// (the tests above end with it on). The rules, each with its attack: a list
// shows only what its visitor may see now; no one else can read or change it.
describe("a visitor's favourites and saved lists", () => {
  const LISTS = "/site/account/lists";
  const asked = (token: string) => ({ cookies: { [SESSION]: token } });
  const saveAt = (id: string | undefined) => `/site/account/save/${id ?? ""}`;
  const add = (id: string | undefined, list: string, token: string) =>
    post(saveAt(id), { list, do: "add" }, asked(token));

  async function makeList(name: string, token: string): Promise<string> {
    const r = await post(LISTS, { name }, asked(token));
    expect(r.statusCode, r.body).toBe(303);
    const at = String(r.headers.location);
    expect(at).toMatch(/^\/site\/account\/lists\/[0-9a-f-]{36}$/);
    return at.slice(LISTS.length + 1);
  }

  const shown = async (list: string, token: string): Promise<string> => {
    const r = await get(`${LISTS}/${list}`, asked(token));
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toContain("no-store");
    return r.body;
  };

  /** Everything kept of every visitor's lists. */
  const kept = () =>
    w.db.rows(sql`
      SELECT v.email, l.name, x.record_id::text AS record
      FROM public.visitor_lists l
      JOIN public.visitor_accounts v ON v.id = l.visitor_id
      LEFT JOIN public.visitor_list_records x ON x.list_id = l.id
      ORDER BY v.email, l.name NULLS FIRST, x.record_id`);

  it("keeps favourites and named lists, from the item's page and back", async () => {
    const token = await signIn("keeper@invented.example");
    const item = await get(`/records/${ids.open ?? ""}`, asked(token));
    expect(item.body).toContain(`href="${saveAt(ids.open)}"`);
    // The link is the same for someone not signed in: the page says nothing of who asks.
    expect((await get(`/records/${ids.open ?? ""}`)).body).toBe(item.body);

    const before = await get(saveAt(ids.open), asked(token));
    expect(before.body).toContain("An invented open lantern");
    expect(before.body).toContain("Add to Favourites");
    const saved = await add(ids.open, "favourites", token);
    expect([saved.statusCode, saved.headers.location]).toEqual([303, saveAt(ids.open)]);
    // Sent twice, or at once: there once.
    await Promise.all([1, 2, 3].map(() => add(ids.open, "favourites", token)));
    expect((await get(saveAt(ids.open), asked(token))).body).toContain("Remove from Favourites");
    expect((await shown("favourites", token)).split("/records/")).toHaveLength(2);

    // A new list made while saving has the item; its name is only ever text.
    const made = await post(saveAt(ids.open), { name: "  Boats <b>&  nets " }, asked(token));
    expect(made.statusCode).toBe(303);
    const page = (await get(LISTS, asked(token))).body;
    expect(page).toContain("Boats &lt;b&gt;&amp; nets");
    expect(page).not.toContain("<b>");
    const key = /lists\/([0-9a-f-]{36})"/.exec(page)?.[1] ?? "";
    expect(await shown(key, token)).toContain("An invented open lantern");

    // Renamed, one item taken out, then deleted; the favourites stay.
    expect((await post(`${LISTS}/${key}/rename`, { name: "Nets" }, asked(token))).statusCode).toBe(
      303,
    );
    expect(await shown(key, token)).toContain("<h1>Nets</h1>");
    await post(`${LISTS}/${key}/remove`, { record: ids.open ?? "" }, asked(token));
    expect(await shown(key, token)).not.toContain("lantern");
    expect(await shown("favourites", token)).toContain("lantern");
    expect((await get(`${LISTS}/${key}/delete`, asked(token))).body).toContain("Nets");
    expect((await post(`${LISTS}/${key}/delete`, {}, asked(token))).headers.location).toBe(LISTS);
    expect((await get(`${LISTS}/${key}`, asked(token))).statusCode).toBe(404);
    expect(await shown("favourites", token)).toContain("lantern");
    // The favourites are never renamed or deleted.
    for (const what of ["rename", "delete"]) {
      const r = await post(`${LISTS}/favourites/${what}`, { name: "Mine" }, asked(token));
      expect(r.statusCode).toBe(404);
    }
    await post(saveAt(ids.open), { list: "favourites", do: "remove" }, asked(token));
    expect(await shown("favourites", token)).not.toContain("lantern");
  });

  it("drops a record from a visitor's lists the moment it is hidden from them", async () => {
    const email = "hidden@invented.example";
    await addMember(ids.clanGroup ?? "", email);
    const token = await signIn(email);
    const list = await makeList("Family things", token);
    const passing = (await makeObject(w, w.a, w.a1, "An invented passing kite")).id;
    await publishAs(w, w.a, passing);
    for (const id of [ids.open, ids.group, ids.clan, passing]) {
      for (const at of ["favourites", list])
        expect((await add(id, at, token)).statusCode).toBe(303);
    }
    const titles = {
      open: "An invented open lantern",
      group: "An invented shared basket",
      clan: "An invented clan mask",
      passing: "An invented passing kite",
    };
    const see = async () => {
      const pages = [await shown("favourites", token), await shown(list, token)];
      const seen = pages.map((body) =>
        Object.entries(titles).flatMap(([key, title]) => (body.includes(title) ? [key] : [])),
      );
      expect(seen[0]).toEqual(seen[1]);
      // Nor is a hidden one there by its address, or by any words about it.
      for (const [key, id] of Object.entries({ ...ids, passing })) {
        if (!(key in titles) || seen[0]?.includes(key) === true) continue;
        for (const body of pages) expect(body).not.toContain(id);
      }
      return seen[0];
    };
    expect(await see()).toEqual(["open", "group", "clan", "passing"]);

    // Put under a protocol of a group they aren't in.
    const friendsOnly = await makeProtocol({
      name: "Friends only",
      access: "strict",
      groupIds: [ids.friends],
    });
    await putUnder(passing, friendsOnly);
    expect(await see()).toEqual(["open", "group", "clan"]);
    // One they can't see can't be saved, seen or taken out: the missing page, as for no record.
    const missing = (await get("/no-such-page")).body;
    for (const id of [passing, ids.season, newSiteId(), "nonsense"]) {
      for (const r of [
        await get(saveAt(id), asked(token)),
        await add(id, "favourites", token),
        await post(saveAt(id), { name: "Sneaky" }, asked(token)),
      ]) {
        expect([id, r.statusCode, r.body]).toEqual([id, 404, missing]);
      }
    }
    expect((await get(LISTS, asked(token))).body).not.toContain("Sneaky");

    // Taken out of the group: everything the group showed them goes, at once.
    await removeMember(ids.clanGroup ?? "", email);
    expect(await see()).toEqual(["open"]);
    // Back in: what they saved is there again.
    await addMember(ids.clanGroup ?? "", email);
    expect(await see()).toEqual(["open", "group", "clan"]);
    await removeMember(ids.clanGroup ?? "", email);
  }, 60_000);

  it("lets no other visitor, and no one not signed in, read or change a list", async () => {
    const mine = await signIn("mine@invented.example");
    const list = await makeList("Private plans", mine);
    await add(ids.open, list, mine);
    await add(ids.open, "favourites", mine);
    const before = await kept();
    const missing = (await get("/no-such-page")).body;

    // Another visitor, who has the list's own address: as if it never was.
    const theirs = await signIn("theirs@invented.example");
    const attempts = (ask: Ask) => [
      () => get(`${LISTS}/${list}`, ask),
      () => get(`${LISTS}/${list}/delete`, ask),
      () => post(`${LISTS}/${list}/delete`, {}, ask),
      () => post(`${LISTS}/${list}/rename`, { name: "Taken over" }, ask),
      () => post(`${LISTS}/${list}/remove`, { record: ids.open ?? "" }, ask),
      () => post(saveAt(ids.open), { list, do: "add" }, ask),
      () => post(saveAt(ids.open), { list, do: "remove" }, ask),
    ];
    for (const attempt of attempts(asked(theirs))) {
      const r = await attempt();
      expect([r.statusCode, r.body]).toEqual([404, missing]);
    }
    for (const url of [LISTS, `${LISTS}/favourites`, saveAt(ids.open), "/site/account"]) {
      const r = await get(url, asked(theirs));
      expect(r.statusCode).toBe(200);
      expect(r.body).not.toContain("Private plans");
      expect(r.body).not.toContain(list);
    }
    expect(await shown("favourites", theirs)).not.toContain("lantern");
    // Taking the same record out of their own favourites leaves the other's.
    await post(`${LISTS}/favourites/remove`, { record: ids.open ?? "" }, asked(theirs));

    // Not signed in, a made-up token, or a member of the staff: asked to sign in.
    for (const ask of [
      {},
      asked("C".repeat(43)),
      asked(staff.root ?? ""),
      { cookies: { [OCULUS_COOKIES.session]: staff.root } },
    ]) {
      for (const attempt of attempts(ask)) {
        const r = await attempt();
        expect(r.statusCode).toBe(303);
        expect(String(r.headers.location)).toMatch(/^\/site\/account(\?save=[0-9a-f-]{36})?$/);
      }
    }
    // The same visitor's address signed in on the other site has none of them.
    const second = await signIn("mine@invented.example", SECOND);
    const other = { host: SECOND, cookies: { [SESSION]: second } };
    expect((await get(`${LISTS}/${list}`, other)).statusCode).toBe(404);
    expect((await get(LISTS, other)).body).not.toContain("Private plans");
    // A form sent from another website changes nothing.
    const forged = await post(
      `${LISTS}/${list}/delete`,
      {},
      { ...asked(mine), origin: "https://elsewhere.example" },
    );
    expect(forged.statusCode).toBe(403);

    expect(await kept()).toEqual(before);
    expect(await shown(list, mine)).toContain("An invented open lantern");
    // The database itself hands no list to anyone else, and the public reader reads none.
    await expect(
      w.db.execute(sql`
        UPDATE public.visitor_lists SET visitor_id =
          (SELECT id FROM public.visitor_accounts WHERE email = 'theirs@invented.example')
        WHERE id = ${list}::uuid`),
    ).rejects.toMatchObject({ constraint: "visitor_lists_fixed" });
    for (const query of [
      sql`SELECT 1 FROM public.visitor_lists`,
      sql`SELECT 1 FROM public.visitor_list_records`,
    ]) {
      await expect(reader.rows(query)).rejects.toMatchObject({ code: "42501" });
    }
  }, 60_000);

  it("carries the item someone chose to save through the sign-in, and nothing else", async () => {
    const email = "carried@invented.example";
    const id = ids.open ?? "";
    // The same answer for an item that is hidden, or was never there.
    for (const any of [id, ids.clan ?? "", newSiteId()]) {
      const r = await get(saveAt(any));
      expect([r.statusCode, r.headers.location]).toEqual([303, `/site/account?save=${any}`]);
    }
    expect((await get(`/site/account?save=${id}`)).body).toContain(`name="save" value="${id}"`);
    const sentTo = await post("/site/account/code", { email, save: id });
    expect(sentTo.headers.location).toBe(`/site/account/code?save=${id}`);
    expect((await get(`/site/account/code?save=${id}`)).body).toContain(`value="${id}"`);
    const done = await post(
      "/site/account/sign-in",
      { code: await codeFor(email), save: id },
      { cookies: { [CODE]: cookieOf(sentTo, CODE) } },
    );
    expect(done.headers.location).toBe(saveAt(id));
    // Only ever an item's ID: no address of anyone's choosing.
    for (const bad of ["//elsewhere.example", "https://elsewhere.example", "../x", `${id}/..`]) {
      const url = `/site/account?save=${encodeURIComponent(bad)}`;
      expect((await get(url)).body).not.toContain('name="save"');
      const r = await post("/site/account/code", { email, save: bad });
      expect(r.headers.location).toBe("/site/account/code");
    }
  });

  it("checks names and keeps to its limits", async () => {
    const email = "limits@invented.example";
    const token = await signIn(email);
    for (const name of ["", "   ", "x".repeat(101), "a\u0000b"]) {
      expect((await post(LISTS, { name }, asked(token))).statusCode).toBe(422);
    }
    const list = await makeList("Boats", token);
    const again = await post(LISTS, { name: "boats" }, asked(token));
    expect(again.statusCode).toBe(422);
    expect(again.body).toContain("You already have a list with that name.");
    // Its own name, in other capitals, isn't taken by another.
    const own = await post(`${LISTS}/${list}/rename`, { name: "BOATS" }, asked(token));
    expect(own.statusCode).toBe(303);
    await makeList("Second", token);
    expect(
      (await post(`${LISTS}/${list}/rename`, { name: "second" }, asked(token))).statusCode,
    ).toBe(422);

    // As many lists as there may be, asked for at once: never one more.
    const [who] = await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.visitor_accounts WHERE email = ${email}`,
    );
    await w.db.execute(sql`
      INSERT INTO public.visitor_lists (organization_id, site_id, id, visitor_id, name)
      SELECT ${w.a}::uuid, ${w.a1}::uuid, gen_random_uuid(), ${who?.id ?? ""}::uuid, 'n' || n
      FROM generate_series(1, 47) n`);
    const last = await Promise.all(
      ["one", "two", "three"].map((name) => post(LISTS, { name }, asked(token))),
    );
    expect(last.map((r) => r.statusCode).sort()).toEqual([303, 422, 422]);
    // The favourites aren't counted among them.
    expect((await add(ids.open, "favourites", token)).statusCode).toBe(303);
  });

  it("fills each page with what the visitor may see, past what they may not", async () => {
    const email = "pages@invented.example";
    const token = await signIn(email);
    const list = await makeList("Many", token);
    const made: string[] = [];
    for (let n = 0; n < 27; n += 1) {
      const { id } = await makeObject(w, w.a, w.a1, `Invented item ${String(n)}.`);
      await publishAs(w, w.a, id);
      made.push(id);
    }
    // Newest first, with one hidden from them before, among and after the others.
    const order = [ids.clan, ...made.slice(0, 10), ids.season, ...made.slice(10), ids.group];
    for (const [n, id] of order.entries()) {
      await w.db.execute(sql`
        INSERT INTO public.visitor_list_records (organization_id, list_id, record_id, added_at)
        VALUES (${w.a}::uuid, ${list}::uuid, ${id ?? ""}::uuid, now() - make_interval(mins => ${n}))`);
    }
    const items = (body: string) =>
      [...body.matchAll(/Invented item (\d+)\.<\/a>/g)].map((m) => m[1]);
    const first = await shown(list, token);
    expect(items(first)).toEqual(Array.from({ length: 25 }, (_, n) => String(n)));
    const next = /href="([^"]+\?from=\d+)"/.exec(first)?.[1] ?? "";
    const second = (await get(next, asked(token))).body;
    expect(items(second)).toEqual(["25", "26"]);
    // The last one is hidden: no page after says there is more.
    expect(second).not.toContain("?from=");
  }, 60_000);

  it("deletes a visitor's lists with their account", async () => {
    const email = "gone@invented.example";
    const token = await signIn(email);
    await add(ids.open, await makeList("Last things", token), token);
    await add(ids.open, "favourites", token);
    expect(JSON.stringify(await kept())).toContain(email);
    const orphans = () =>
      w.db.rows(sql`
        SELECT 1 FROM public.visitor_list_records x
        WHERE NOT EXISTS (SELECT 1 FROM public.visitor_lists l WHERE l.id = x.list_id)`);
    await post("/site/account/delete", {}, asked(token));
    expect(JSON.stringify(await kept())).not.toContain(email);
    expect(await orphans()).toEqual([]);
    // The same address signed in again starts with none.
    expect((await get(LISTS, asked(await signIn(email)))).body).not.toContain("Last things");
  });
});
