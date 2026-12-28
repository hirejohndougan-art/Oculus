// Partner collections (T-216, D-1470) against a fresh migrated database and an
// invented partner answering on this computer: nothing is asked or shown until
// a manager records the written permission and turns the partner on; pages are
// collected a few at a time; what the partner removes goes; and its records
// are kept apart from the site's own. No real partner is ever asked.
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newSiteId } from "@oculus/core";
import { MAX_PARTNER_RECORDS } from "@oculus/core/partner-collections";
import {
  grantPublicReaderRole,
  openDatabase,
  readPublicAccess,
  sql,
  writePublicAccess,
  type Database,
  type Queryable,
} from "@oculus/db";
import type { PartnersView } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { testServerUrl } from "../../db/src/test-database.fixtures.js";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { collectFromPartners, waitAsked } from "./partner-collector.js";
import { publicFetch } from "./public-fetch.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const ADMIN = "http://localhost";
const PUBLIC = "http://127.0.0.1";
const HTML = "text/html,application/xhtml+xml";
const BASE = "https://records.invented-bay.net/oai";

let w: World;
let reader: Database;
let readerRole: string;
let app: FastifyInstance;
let dir: string;
let filesDir: string;
let partner: Server;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

/** The invented partner: its records, how it answers, and what it was asked. */
const source = {
  records: new Map<string, { title: string; deleted?: true; stamp: string }>(),
  deletedRecord: "persistent",
  onAPage: 2,
  size: undefined as number | undefined,
  fail: undefined as { status: number; retryAfter?: string } | undefined,
  /** A reply to a request for records, in place of the usual one. */
  instead: undefined as string | undefined,
  asked: [] as string[],
  /** Done while a request for records is being answered. */
  meanwhile: undefined as (() => Promise<void>) | undefined,
  clock: "2026-12-28T09:00:00Z",
};
const envelope = (inside: string) =>
  `<?xml version="1.0"?><OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><responseDate>${source.clock}</responseDate>${inside}</OAI-PMH>`;

function answerTo(query: URLSearchParams): string {
  if (query.get("verb") === "Identify") {
    return envelope(
      `<Identify><repositoryName>Invented</repositoryName><deletedRecord>${source.deletedRecord}</deletedRecord><granularity>YYYY-MM-DDThh:mm:ssZ</granularity></Identify>`,
    );
  }
  if (source.instead !== undefined) return source.instead;
  const [start, from] = (query.get("resumptionToken") ?? `0|${query.get("from") ?? ""}`).split("|");
  const all = [...source.records].filter(([, r]) => r.stamp >= (from ?? ""));
  const at = Number(start);
  const some = all.slice(at, at + source.onAPage);
  if (some.length === 0) return envelope('<error code="noRecordsMatch">None</error>');
  const next =
    at + source.onAPage < all.length ? `${String(at + source.onAPage)}|${from ?? ""}` : "";
  const size = source.size ?? all.length;
  return envelope(
    `<ListRecords>${some
      .map(([id, r]) =>
        r.deleted
          ? `<record><header status="deleted"><identifier>${id}</identifier></header></record>`
          : `<record><header><identifier>${id}</identifier></header><metadata><oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${r.title}</dc:title><dc:creator>Ada Invented</dc:creator><dc:date>1931</dc:date><dc:identifier>https://records.invented-bay.net/items/${id.split(":")[2] ?? ""}</dc:identifier></oai_dc:dc></metadata></record>`,
      )
      .join(
        "",
      )}<resumptionToken completeListSize="${String(size)}">${next}</resumptionToken></ListRecords>`,
  );
}

/** The guarded fetch's stand-in: the invented name is this computer's own little server. */
const toPartner: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== "https://records.invented-bay.net") throw new TypeError("another host");
  const { port } = partner.address() as AddressInfo;
  return fetch(`http://127.0.0.1:${String(port)}${url.pathname}${url.search}`, init);
};

const as = (who = w.root) => ({ organizationId: w.a, actor: actorOf(who) });
const collect = (fetcher = toPartner) =>
  collectFromPartners({
    db: w.db,
    signal: new AbortController().signal,
    fetcher,
    pauseMs: 0,
    timeoutMs: 2_000,
  });
/** The partner's next turn is now, whatever it was. */
const due = () =>
  w.db.execute(sql`UPDATE public.partners SET next_at = clock_timestamp()
  WHERE enabled`);
const get = (url: string) =>
  app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: HTML } });

const DETAILS = {
  name: "Invented Bay Library",
  homeUrl: "https://www.invented-bay.net/",
  baseUrl: BASE,
  about: "Photographs of an invented bay.",
  credit: "Courtesy of the Invented Bay Library",
};
const PERMISSION = {
  by: "A. Reader, Director",
  on: "2026-12-03",
  document: "Letter, Partners file",
};

const only = (view: PartnersView) => {
  const [first] = view.partners;
  if (first === undefined) throw new Error("no partner");
  return first;
};
const now = async () => only(ok(await w.service.sitePartners(as(), w.a1)));
/** A partner with its permission on file, on. */
async function turnedOn() {
  const added = only(
    ok(await w.service.addPartner(as(), w.a1, { ...DETAILS, permission: PERMISSION })),
  );
  return only(ok(await w.service.turnPartner(as(), w.a1, added.id, true)));
}
const codesOf = (result: { ok: boolean; issues?: readonly { code: string }[] }) =>
  result.issues?.map((i) => i.code) ?? [];
const titles = async (): Promise<string[]> =>
  (
    await w.db.rows<{ title: string }>(sql`SELECT title FROM public.partner_records ORDER BY title`)
  ).map((r) => r.title);

beforeAll(async () => {
  w = await makeWorld();
  readerRole = `oculus_t216_reader_${newSiteId().slice(0, 8)}`;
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
  ok(
    await w.service.saveDublinCoreMapping(
      as(),
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  await publishAs(w, w.a, (await makeObject(w, w.a, w.a1, "Our own shrimp lantern")).id);
  dir = mkdtempSync(join(tmpdir(), "oculus-t216-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Oculus</title>");
  mkdirSync(join(dir, "assets"));
  filesDir = mkdtempSync(join(tmpdir(), "oculus-t216-files-"));
  app = await buildAdminServer({
    db: w.db,
    publicDb: reader,
    env: {
      NODE_ENV: "development",
      OCULUS_ORIGINS: `${ADMIN},${PUBLIC}`,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_PUBLIC_SITES: `${PUBLIC}=${w.a1}`,
      OCULUS_PUBLIC_LOOK_CACHE_MS: "0",
      OCULUS_FILES_DIR: filesDir,
    },
    adminFiles: loadAdminFiles(dir),
    log: () => undefined,
  });
  partner = createServer((request, reply) => {
    void (async () => {
      const query = new URL(request.url ?? "", "http://x").searchParams;
      source.asked.push(query.toString());
      if (query.get("verb") === "ListRecords") await source.meanwhile?.();
      if (source.fail !== undefined) {
        const { status, retryAfter } = source.fail;
        reply.writeHead(status, retryAfter === undefined ? {} : { "retry-after": retryAfter });
        reply.end();
        return;
      }
      reply.writeHead(200, { "content-type": "text/xml" });
      reply.end(answerTo(query));
    })();
  });
  await new Promise<void>((resolve) => partner.listen(0, "127.0.0.1", resolve));
}, 120_000);

afterAll(async () => {
  partner.closeAllConnections();
  partner.close();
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

beforeEach(async () => {
  await w.db.execute(sql`DELETE FROM public.partners`);
  source.records = new Map(
    [1, 2, 3, 4, 5].map((n) => [
      `oai:bay:${String(n)}`,
      { title: `Shrimp boat ${String(n)}`, stamp: "2026-01-01T00:00:00Z" },
    ]),
  );
  Object.assign(source, {
    deletedRecord: "persistent",
    onAPage: 2,
    size: undefined,
    fail: undefined,
    instead: undefined,
    asked: [],
    meanwhile: undefined,
    clock: "2026-12-28T09:00:00Z",
  });
});

describe("a partner's permission", () => {
  it("is needed before the partner can be turned on, asked or shown", async () => {
    const added = only(ok(await w.service.addPartner(as(), w.a1, DETAILS)));
    expect(added.enabled).toBe(false);
    expect(codesOf(await w.service.turnPartner(as(), w.a1, added.id, true))).toEqual([
      "permission_needed",
    ]);
    expect(codesOf(await w.service.collectPartner(as(), w.a1, added.id))).toEqual(["partner_off"]);
    expect(await collect()).toEqual({ asked: 0 });
    expect(source.asked).toEqual([]);
    expect((await get("/partners")).statusCode).toBe(404);
    // Nor by any other way into the database.
    await expect(
      w.db.execute(sql`UPDATE public.partners SET enabled = true, next_at = now()`),
    ).rejects.toThrow();
  });

  it("taken away, or for another address, turns the partner off and hides its records", async () => {
    const on = await turnedOn();
    await collect();
    expect((await get("/partners")).statusCode).toBe(200);
    const { id } = on;
    const off = only(
      ok(await w.service.changePartner(as(), w.a1, id, DETAILS, { expectedVersion: on.version })),
    );
    expect([off.enabled, off.permission]).toEqual([false, undefined]);
    expect((await get("/partners")).statusCode).toBe(404);

    const again = only(
      ok(
        await w.service.changePartner(
          as(),
          w.a1,
          id,
          { ...DETAILS, permission: PERMISSION },
          { expectedVersion: off.version },
        ),
      ),
    );
    const back = only(ok(await w.service.turnPartner(as(), w.a1, id, true)));
    expect(again.records).toBe(5);
    const moved = only(
      ok(
        await w.service.changePartner(
          as(),
          w.a1,
          id,
          { ...DETAILS, baseUrl: `${BASE}/two`, permission: PERMISSION },
          { expectedVersion: back.version },
        ),
      ),
    );
    expect([moved.enabled, moved.records]).toEqual([false, 0]);
  });

  it("is for a site's managers only, and what they do is kept", async () => {
    const on = await turnedOn();
    for (const who of [w.cataloger, w.reader, w.donor]) {
      expect(codesOf(await w.service.sitePartners(as(who), w.a1))).toEqual(["unknown_site"]);
      expect(codesOf(await w.service.addPartner(as(who), w.a1, DETAILS))).toEqual(["unknown_site"]);
      expect(codesOf(await w.service.turnPartner(as(who), w.a1, on.id, false))).toEqual([
        "unknown_site",
      ]);
      expect(codesOf(await w.service.removePartner(as(who), w.a1, on.id))).toEqual([
        "unknown_site",
      ]);
    }
    // Another site's manager screens don't reach it either.
    expect(codesOf(await w.service.removePartner(as(), w.a2, on.id))).toEqual(["unknown_partner"]);
    expect(
      codesOf(await w.service.changePartner(as(), w.a1, on.id, DETAILS, { expectedVersion: 1 })),
    ).toEqual(["version_conflict"]);
    const left = ok(await w.service.removePartner(as(), w.a1, on.id));
    expect(left.partners).toEqual([]);
    expect(left.history.slice(0, 3).map((e) => [e.kind, e.name])).toEqual([
      ["removed", DETAILS.name],
      ["turned_on", DETAILS.name],
      ["added", DETAILS.name],
    ]);
  });
});

describe("collecting", () => {
  it("takes a few pages a run and goes on from there at the next", async () => {
    source.onAPage = 1;
    source.records = new Map(
      Array.from({ length: 8 }, (_, n) => [
        `oai:bay:${String(n)}`,
        { title: `Boat ${String(n)}`, stamp: "2026-01-01T00:00:00Z" },
      ]),
    );
    await turnedOn();
    expect((await collect()).asked).toBe(6);
    expect((await now()).collecting).toBe(true);
    expect(await titles()).toHaveLength(5);
    expect((await collect()).asked).toBe(3);
    const done = await now();
    expect([done.collecting, done.records, done.problem]).toEqual([false, 8, null]);
    expect(source.asked[1]).toBe("verb=ListRecords&metadataPrefix=oai_dc");
    // Not due again for a week.
    expect(await collect()).toEqual({ asked: 0 });
    expect(Date.parse(done.nextAt ?? "") - Date.now()).toBeGreaterThan(6 * 86_400_000);
  });

  it("asks only for what is new, and takes away what the partner says is gone", async () => {
    await turnedOn();
    await collect();
    source.asked = [];
    source.records.set("oai:bay:2", { title: "", deleted: true, stamp: "2026-12-29T00:00:00Z" });
    source.records.set("oai:bay:3", {
      title: "Shrimp boat, renamed",
      stamp: "2026-12-29T00:00:00Z",
    });
    await due();
    await collect();
    expect(source.asked[1]).toContain("from=2026-12-28T09%3A00%3A00Z");
    expect(await titles()).toEqual([
      "Shrimp boat 1",
      "Shrimp boat 4",
      "Shrimp boat 5",
      "Shrimp boat, renamed",
    ]);
    // Nothing new is no fault.
    source.clock = "2026-12-30T09:00:00Z";
    await due();
    await collect();
    source.records.clear();
    await due();
    await collect();
    expect([(await now()).records, (await now()).problem]).toEqual([4, null]);
  });

  it("asks for everything again from a partner that forgets what it removed", async () => {
    source.deletedRecord = "no";
    await turnedOn();
    await collect();
    source.records.delete("oai:bay:4");
    source.asked = [];
    await due();
    await collect();
    expect(source.asked[1]).not.toContain("from=");
    expect(await titles()).not.toContain("Shrimp boat 4");
    expect((await now()).records).toBe(4);
  });

  it("removes nothing when a pass breaks off, and starts an expired one again", async () => {
    source.deletedRecord = "no";
    await turnedOn();
    await collect();
    source.records.delete("oai:bay:1");
    await due();
    source.meanwhile = () => {
      if (source.asked.at(-1)?.includes("resumptionToken") === true) {
        source.instead = envelope('<error code="badResumptionToken">Too old</error>');
      }
      return Promise.resolve();
    };
    await collect();
    expect([(await now()).records, (await now()).problem, (await now()).collecting]).toEqual([
      5,
      "refused",
      false,
    ]);
    source.meanwhile = undefined;
    source.instead = undefined;
    await due();
    await collect();
    expect([(await now()).records, (await now()).problem]).toEqual([4, null]);
  });

  it("waits when it is asked to, and longer each time nothing answers", async () => {
    await turnedOn();
    source.fail = { status: 503, retryAfter: "7200" };
    await collect();
    let at = await now();
    expect(at.problem).toBe("busy");
    expect(Math.round((Date.parse(at.nextAt ?? "") - Date.now()) / 60_000)).toBe(120);
    source.fail = { status: 500 };
    await due();
    await collect();
    at = await now();
    expect(at.problem).toBe("server_error");
    expect(Math.round((Date.parse(at.nextAt ?? "") - Date.now()) / 60_000)).toBe(120);
    source.fail = { status: 404 };
    await due();
    await collect();
    at = await now();
    expect([at.problem, at.records]).toEqual(["not_found", 0]);
    expect(Math.round((Date.parse(at.nextAt ?? "") - Date.now()) / 60_000)).toBe(240);
    // Mended, it goes on by itself.
    source.fail = undefined;
    await due();
    await collect();
    expect([(await now()).records, (await now()).problem]).toEqual([5, null]);
    expect(waitAsked(null)).toBe(3600);
    expect(waitAsked("1")).toBe(60);
    expect(waitAsked("999999999")).toBe(86_400);
    expect(waitAsked("Mon, 28 Dec 2026 10:00:00 GMT", Date.parse("2026-12-28T09:00:00Z"))).toBe(
      3600,
    );
  });

  it("keeps nothing of an answer that isn't a list, repeats itself or is too large", async () => {
    await turnedOn();
    source.instead = "<html><body>Our new website</body></html>";
    await collect();
    expect((await now()).problem).toBe("not_oai");
    source.instead = envelope(
      '<ListRecords><resumptionToken completeListSize="3">same</resumptionToken></ListRecords>',
    );
    await due();
    await collect();
    expect([(await now()).problem, source.asked.length < 10]).toEqual(["not_oai", true]);
    source.instead = undefined;
    source.size = MAX_PARTNER_RECORDS + 1;
    await due();
    await collect();
    expect([(await now()).problem, (await now()).records]).toEqual(["too_large", 0]);
  });

  it("keeps nothing that comes back after the partner was turned off", async () => {
    const on = await turnedOn();
    source.meanwhile = async () => {
      source.meanwhile = undefined;
      ok(await w.service.turnPartner(as(), w.a1, on.id, false));
    };
    await collect();
    expect(await titles()).toEqual([]);
    expect([(await now()).enabled, (await now()).problem]).toEqual([false, null]);
  });

  it("never asks an address inside a network, whoever a partner's name points to", async () => {
    await expect(publicFetch("https://127.0.0.1/oai")).rejects.toThrow("not a public address");
    await turnedOn();
    await w.db.execute(sql`UPDATE public.partners SET base_url = 'https://10.0.0.8/oai'`);
    await collect(publicFetch);
    expect((await now()).problem).toBe("no_answer");
  });
});

describe("what visitors see", () => {
  it("is apart from the site's own records, credited, and leads to the owner", async () => {
    source.records.set("oai:bay:9", {
      title: "&lt;b&gt;Peña&lt;/b&gt; dock",
      stamp: "2026-01-01T00:00:00Z",
    });
    const { id } = await turnedOn();
    await collect();
    const list = await get("/partners");
    expect(list.statusCode).toBe(200);
    expect(list.body).toContain("Invented Bay Library");
    expect(list.body).toContain("See 6 records from Invented Bay Library");
    expect(list.body).not.toContain("A. Reader");
    expect(list.body).not.toContain("records.invented-bay.net/oai");

    const found = await get("/partners?q=pena");
    expect(found.body).toContain("1 record");
    expect(found.body).toContain("&lt;b&gt;Peña&lt;/b&gt; dock");
    expect(found.body).not.toContain("<b>Peña");
    expect(found.body).toContain("Courtesy of the Invented Bay Library");
    expect(found.body).toContain('href="https://records.invented-bay.net/items/9"');
    expect((await get(`/partners?partner=${id}`)).body).toContain("Shrimp boat 5");
    expect((await get("/partners?q=nothinglikeit")).body).toContain("No records match");

    // The site's own search and lists never hold one, and this page never holds the site's own.
    for (const url of ["/search?q=shrimp", "/browse", "/sitemap.xml"]) {
      expect((await get(url)).body, url).not.toContain("Shrimp boat");
    }
    expect((await get("/partners?q=shrimp")).body).not.toContain("Our own shrimp lantern");
  });

  it("has no page for an address no link of ours makes, or for a partner that is off", async () => {
    const { id } = await turnedOn();
    await collect();
    for (const url of [
      "/partners?page=2",
      "/partners?page=0",
      "/partners?partner=x",
      `/partners?partner=${newSiteId()}`,
      "/partners?q=a&q=b",
    ]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
    ok(await w.service.turnPartner(as(), w.a1, id, false));
    for (const url of ["/partners", `/partners?partner=${id}`, "/partners?q=shrimp"]) {
      const reply = await get(url);
      expect([url, reply.statusCode]).toEqual([url, 404]);
      expect(reply.body).not.toContain("Invented Bay");
    }
  });

  it("is closed with the site, and hidden with its page", async () => {
    await turnedOn();
    await collect();
    const access = await readPublicAccess(w.db, w.a, w.a1);
    const set = (to: "open" | "restricted", version: number) =>
      w.db.transaction((tx) => writePublicAccess(tx, w.a, w.a1, to, version, w.root));
    const closed = await set("restricted", access?.version ?? 0);
    if (!closed.ok) throw new Error("not closed");
    expect((await get("/partners")).body).not.toContain("Invented Bay");
    await set("open", closed.value.version);
    expect((await get("/partners")).body).toContain("Invented Bay");
    ok(await w.service.saveSitePageChanges(as(), w.a1, { hide: ["partners"], versions: {} }));
    ok(await w.service.publishSiteDesign(as(), w.a1));
    expect((await get("/partners")).statusCode).toBe(404);
  });
});
