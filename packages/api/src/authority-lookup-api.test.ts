// Look-ups in outside authority files over HTTP (T-138f1, D-299), with a fake
// transport: what is sent (the typed words only, to the source's one host),
// what comes back (checked results only), and how failures look (503, the
// words never logged). Every person is invented.
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { authorityLookupsEnabled, LOOKUPS_AT_ONCE } from "./authority-lookup-api.js";
import { buildServer } from "./server.js";
import { staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import type { HttpGet, HttpReply } from "./update-github.js";

let w: World;
let app: FastifyInstance;
let off: FastifyInstance;
let token = "";
const asked: { url: URL; headers: Readonly<Record<string, string>> }[] = [];
const logs: ApiLogRecord[] = [];
let next: (url: URL) => Promise<HttpReply> = () => Promise.reject(new Error("unset"));

function reply(status: number, body: string, type = "application/json"): HttpReply {
  return {
    status,
    header: (name) => (name === "content-type" ? type : undefined),
    body: Readable.from([Buffer.from(body)]),
    close: () => undefined,
  };
}

const fakeGet: HttpGet = (url, headers) => {
  asked.push({ url, headers });
  return next(url);
};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: (r) => logs.push(r),
      authorityLookups: { enabled: true, get: fakeGet },
    }),
  });
  off = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      authorityLookups: { enabled: false, get: fakeGet },
    }),
  });
  token = (await fullSession(w.db, w.cataloger, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await off.close();
  await w.db.close();
  await w.testDb.drop();
});

async function lookup(query: string, server = app, as = token) {
  const res = await server.inject({
    method: "GET",
    url: `/api/authority-lookup${query}`,
    headers: { origin: SAME_ORIGIN.origin, cookie: `${OCULUS_COOKIES.session}=${as}` },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("authority look-ups", () => {
  it("sends only the typed words to the source's one host, and gives checked results", async () => {
    asked.length = 0;
    next = () =>
      Promise.resolve(
        reply(
          200,
          JSON.stringify({
            hits: [
              {
                aLabel: "Smith, John, 1580-1631",
                uri: "http://id.loc.gov/authorities/names/n78086005",
              },
              { aLabel: "<img src=x onerror=alert(1)>", uri: "javascript:alert(1)" },
            ],
          }),
          "application/json; charset=utf-8",
        ),
      );
    const r = await lookup("?source=lcnaf&q=Smith%2C%20John");
    expect(r.status).toBe(200);
    expect(r.json).toEqual({
      source: "lcnaf",
      results: [
        { label: "Smith, John, 1580-1631", uri: "http://id.loc.gov/authorities/names/n78086005" },
      ],
    });
    expect(asked).toHaveLength(1);
    const sent = asked[0];
    expect(sent?.url.href).toBe(
      "https://id.loc.gov/authorities/names/suggest2?q=Smith%2C+John&count=20",
    );
    // No cookie, session or record detail goes out.
    expect(Object.keys(sent?.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
    expect(JSON.stringify(sent?.headers)).not.toContain(token);
  });

  it("VIAF and GNIS go to their one fixed host with the words only (S-250)", async () => {
    asked.length = 0;
    next = (url) =>
      Promise.resolve(
        url.hostname === "viaf.org"
          ? reply(
              200,
              JSON.stringify({ result: [{ term: "Twain, Mark, 1835-1910", viafid: "50566653" }] }),
            )
          : reply(
              200,
              JSON.stringify({
                results: [{ attributes: { gaz_id: 1331468, gaz_name: "Dickinson Bayou" } }],
              }),
              "application/json;charset=utf-8",
            ),
      );
    const v = await lookup("?source=viaf&q=Twain");
    expect(v.json).toEqual({
      source: "viaf",
      results: [{ label: "Twain, Mark, 1835-1910", uri: "http://viaf.org/viaf/50566653" }],
    });
    const g = await lookup("?source=gnis&q=Dickinson%20Bayou");
    expect(g.json).toEqual({
      source: "gnis",
      results: [
        {
          label: "Dickinson Bayou",
          uri: "https://edits.nationalmap.gov/apps/gaz-domestic/public/summary/1331468",
        },
      ],
    });
    expect(asked.map((a) => a.url.host)).toEqual(["viaf.org", "carto.nationalmap.gov"]);
    expect(asked[0]?.url.searchParams.get("query")).toBe("Twain");
    for (const a of asked) expect(Object.keys(a.headers).sort()).toEqual(["accept", "user-agent"]);
  });

  it("lists the sources and says whether look-ups are on", async () => {
    const on = await app.inject({
      method: "GET",
      url: "/api/authority-lookup/sources",
      headers: { origin: SAME_ORIGIN.origin, cookie: `${OCULUS_COOKIES.session}=${token}` },
    });
    expect(on.json<{ enabled: boolean; sources: { key: string }[] }>()).toMatchObject({
      enabled: true,
    });
    expect(on.json<{ sources: { key: string }[] }>().sources.map((s) => s.key)).toEqual([
      "lcnaf",
      "lcsh",
      "lcgft",
      "wikidata",
      "viaf",
      "gnis",
    ]);
    const offList = await off.inject({
      method: "GET",
      url: "/api/authority-lookup/sources",
      headers: { origin: SAME_ORIGIN.origin, cookie: `${OCULUS_COOKIES.session}=${token}` },
    });
    expect(offList.json<{ enabled: boolean }>().enabled).toBe(false);
  });

  it("is off unless OCULUS_AUTHORITY_LOOKUPS=on: 404, nothing asked", async () => {
    asked.length = 0;
    const r = await lookup("?source=lcnaf&q=Smith", off);
    expect([r.status, r.json]).toEqual([404, { error: "lookups_off" }]);
    expect(asked).toHaveLength(0);
    expect(authorityLookupsEnabled({ OCULUS_AUTHORITY_LOOKUPS: " ON " })).toBe(true);
    for (const v of [undefined, "", "off", "yes", "1", "true"]) {
      expect(authorityLookupsEnabled({ OCULUS_AUTHORITY_LOOKUPS: v })).toBe(false);
    }
  });

  it("refuses the signed-out, unknown sources and bad words before asking anyone", async () => {
    asked.length = 0;
    expect((await lookup("?source=lcnaf&q=Smith", app, "")).status).toBe(401);
    for (const q of [
      "?source=geonames&q=x",
      "?source=__proto__&q=x",
      "?q=x",
      "?source=lcnaf",
      "?source=lcnaf&q=%20",
      `?source=lcnaf&q=${"x".repeat(201)}`,
      "?source=lcnaf&q=a%E2%80%AEb",
    ]) {
      const r = await lookup(q);
      expect([q, r.status]).toEqual([q, 422]);
    }
    expect((await lookup("?source=lcnaf&source=lcsh&q=x")).status).toBe(400);
    expect(asked).toHaveLength(0);
  });

  it("a redirect, an error, HTML, a huge or broken answer, or no connection is 503, never the source's text", async () => {
    logs.length = 0;
    const cases: (() => Promise<HttpReply>)[] = [
      () => Promise.resolve(reply(302, "")),
      () => Promise.resolve(reply(500, '{"secret":"x"}')),
      () => Promise.resolve(reply(200, "<html>secret</html>", "text/html")),
      () => Promise.resolve(reply(200, '{"search":[]}', "application/json-seq")),
      () => Promise.resolve(reply(200, "{not json secret")),
      () => Promise.resolve(reply(200, "x".repeat(600 * 1024))),
      () => Promise.reject(new Error("ECONNREFUSED secret")),
    ];
    for (const make of cases) {
      next = make;
      const r = await lookup("?source=wikidata&q=Private%20Words");
      expect(r.status).toBe(503);
      expect(r.json).toEqual({ error: "lookup_unavailable" });
    }
    expect(logs.filter((l) => l.event === "authority_lookup_failed")).toHaveLength(cases.length);
    expect(JSON.stringify(logs)).not.toMatch(/Private|secret/);
  });

  it(`runs at most ${String(LOOKUPS_AT_ONCE)} at once`, async () => {
    const waiting: (() => void)[] = [];
    next = () =>
      new Promise((resolve) => {
        waiting.push(() => {
          resolve(reply(200, '{"search":[]}'));
        });
      });
    const pending = Array.from({ length: LOOKUPS_AT_ONCE }, () => lookup("?source=wikidata&q=x"));
    while (waiting.length < LOOKUPS_AT_ONCE) await new Promise((r) => setTimeout(r, 5));
    const busy = await lookup("?source=wikidata&q=x");
    expect([busy.status, busy.json]).toEqual([503, { error: "lookup_busy" }]);
    for (const release of waiting) release();
    for (const r of await Promise.all(pending)) expect(r.status).toBe(200);
  });
});

async function book(query: string, server = app) {
  const res = await server.inject({
    method: "GET",
    url: `/api/book-lookup${query}`,
    headers: { origin: SAME_ORIGIN.origin, cookie: `${OCULUS_COOKIES.session}=${token}` },
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

describe("book look-ups (T-149b, D-476)", () => {
  it("checks the ISBN, asks Open Library for it only, and gives the form's fields", async () => {
    asked.length = 0;
    next = () =>
      Promise.resolve(
        reply(
          200,
          JSON.stringify({
            "ISBN:9780140328721": {
              title: "Invented <b>Fox</b>",
              authors: [{ name: "Invented Author" }],
              publishers: [{ name: "Invented Press" }],
              publish_date: "1988",
              number_of_pages: 96,
              identifiers: { isbn_10: ["0140328726"] },
            },
          }),
        ),
      );
    const r = await book("?isbn=0-14-032872-6");
    expect(r.status).toBe(200);
    expect(r.json.book).toEqual({
      title: "Invented <b>Fox</b>",
      fields: {
        authors: ["Invented Author"],
        publisher: "Invented Press",
        publication_date: "1988",
        pages: "96 pages",
        isbn: ["9780140328721"],
      },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url.href).toBe(
      "https://openlibrary.org/api/books?bibkeys=ISBN%3A9780140328721&format=json&jscmd=data",
    );
    expect(Object.keys(asked[0]?.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
  });

  it("refuses a bad ISBN before asking, answers 404 for an unknown book, 503 when down", async () => {
    asked.length = 0;
    expect((await book("?isbn=0-14-032872-5")).status).toBe(422);
    expect(asked).toHaveLength(0);
    next = () => Promise.resolve(reply(200, "{}"));
    expect((await book("?isbn=9780140328721")).status).toBe(404);
    next = () => Promise.resolve(reply(302, ""));
    expect((await book("?isbn=9780140328721")).status).toBe(503);
    expect(JSON.stringify(logs)).not.toContain("9780140328721");
  });

  it("searches by title words and gives results with a checked ISBN", async () => {
    asked.length = 0;
    next = () =>
      Promise.resolve(
        reply(
          200,
          JSON.stringify({
            docs: [
              {
                title: "Invented History",
                author_name: ["Invented Writer"],
                first_publish_year: 1998,
                isbn: ["123", "9780140328721"],
              },
            ],
          }),
        ),
      );
    const r = await book("?title=Invented%20History");
    expect(r.json).toEqual({
      results: [
        {
          title: "Invented History",
          authors: ["Invented Writer"],
          year: "1998",
          isbn: "9780140328721",
        },
      ],
    });
    expect(asked[0]?.url.hostname).toBe("openlibrary.org");
    expect(asked[0]?.url.searchParams.get("title")).toBe("Invented History");
  });

  it("asks the Library of Congress over HTTPS when named, reading its MARCXML (S-484)", async () => {
    const xml = (records: string) =>
      `<searchRetrieveResponse xmlns="http://www.loc.gov/zing/srw/"><records>${records}</records></searchRetrieveResponse>`;
    const record = `<record><recordData><record xmlns="http://www.loc.gov/MARC21/slim"><leader>00000nam a2200000 a 4500</leader><datafield tag="020" ind1=" " ind2=" "><subfield code="a">0140328726</subfield></datafield><datafield tag="245" ind1="1" ind2="0"><subfield code="a">Invented &lt;b&gt;Fox&lt;/b&gt; /</subfield></datafield></record></recordData></record>`;
    const answers = (body: string, type = "text/xml; charset=utf-8") => {
      next = () => Promise.resolve(reply(200, body, type));
    };
    asked.length = 0;
    answers(xml(record));
    const found = await book("?isbn=0-14-032872-6&source=loc");
    expect(found.json).toEqual({
      book: { title: "Invented <b>Fox</b>", fields: { isbn: ["9780140328721"] } },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url.origin).toBe("https://lx2.loc.gov");
    expect(Object.keys(asked[0]?.headers ?? {}).sort()).toEqual(["accept", "user-agent"]);
    expect((await book("?title=fox&source=loc")).json).toMatchObject({
      results: [{ title: "Invented <b>Fox</b>", isbn: "9780140328721", book: { fields: {} } }],
    });
    expect((await book("?isbn=9780306406157&source=loc")).status).toBe(404);
    // Not an answer, not XML, or moved: unavailable, never followed.
    answers("<html/>");
    expect((await book("?title=fox&source=loc")).status).toBe(503);
    answers("{}", "application/json");
    expect((await book("?title=fox&source=loc")).status).toBe(503);
    next = () => Promise.resolve(reply(302, ""));
    expect((await book("?title=fox&source=loc")).status).toBe(503);
    expect(logs.at(-1)).toMatchObject({ operation: "loc" });
    expect((await book("?title=fox&source=elsewhere")).status).toBe(422);
  });

  it("is off with the other look-ups", async () => {
    expect((await book("?isbn=9780140328721", off)).status).toBe(404);
  });
});
