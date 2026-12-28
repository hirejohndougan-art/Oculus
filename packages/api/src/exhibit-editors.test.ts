// Editing one exhibit and nothing else (T-207f, D-1061): someone given an
// exhibit works on it and sends it for review; every way past it is tried,
// through the service, the API and the Claude connector's own tools. Every
// name is invented; what must never be seen says "Hush".
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type UserId } from "@oculus/core";
import { setSitePassword, sql, writePublicSearchDocuments } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { ADMIN, servePublicSite, type PublicServer } from "./public-server.fixtures.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  publishAs,
  staleReauth,
  type World,
} from "./staff-api.fixtures.js";

let w: World;
let app: FastifyInstance;
let server: PublicServer;
let editor: UserId;
let session: { token: string; sessionId: string };
let managers: { token: string; sessionId: string };

/** The editor's exhibit, its main page and first page. */
let mine = { id: "", main: "", first: "" };
/** Another exhibit of the same site, a page of the site's own, and records shown and not. */
let theirs = { id: "", main: "", first: "" };
let sitePage = "";
let livePage = "";
let shownRecord = "";
let draftRecord = "";
/** On the organization's other site, and public nowhere. */
let awayRecord = "";

const as = (user: UserId) => ({ organizationId: w.a, actor: actorOf(user) });
const uuid = () => randomUUID() as string;

type Call = "GET" | "POST" | "PUT" | "DELETE";
async function call(
  who: { token: string },
  method: Call,
  url: string,
  body?: object,
  headers: Record<string, string> = {},
) {
  return app.inject({
    method,
    url,
    headers: {
      host: "localhost",
      origin: ADMIN,
      cookie: `${OCULUS_COOKIES.session}=${who.token}`,
      "x-oculus-site": w.a1,
      [CSRF_HEADER]: csrfTokenFor(who.token),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

/** Runs one of the connector's tools as this person. */
async function tool(user: UserId, name: string, input: Record<string, unknown>) {
  const found = ASSISTANT_TOOLS.find((t) => t.name === name);
  if (found === undefined) throw new Error(`no tool ${name}`);
  return await found.run(w.service, as(user), input, {});
}

async function exhibit(title: string) {
  const { id, exhibit: made } = ok(await w.service.startSiteExhibit(as(w.root), w.a1, title));
  return { id, main: made.coverPageId, first: made.pageIds[0] ?? "" };
}
const own = async (id: string) => ok(await w.service.readSiteExhibit(as(w.root), w.a1, id));
const partOf = async (id: string) => ok(await w.service.readSitePage(as(w.root), w.a1, id));
/** Everything of the site there is, as stored: to prove nothing moved. */
const everything = async () =>
  JSON.stringify(
    await w.db.rows(sql`
      SELECT p.id, p.version, p.live, p.draft, p.draft_removed, p.next_address
      FROM public.site_page_parts p WHERE p.site_id = ${w.a1}::uuid ORDER BY p.id`),
  );
const save = (user: UserId, changes: object) =>
  w.service.saveSitePageChanges(as(user), w.a1, changes);

beforeAll(async () => {
  w = await makeWorld();
  server = await servePublicSite(w);
  app = server.app;
  editor = await w.member(w.a, "Volunteer");
  session = await fullSession(w.db, editor, w.a);
  managers = await fullSession(w.db, w.manager, w.a);
  mine = await exhibit("Harbour lights");
  theirs = await exhibit("Hush exhibit");
  sitePage = uuid();
  livePage = uuid();
  ok(
    await save(w.root, {
      pages: [
        { id: livePage, title: "Visit us", address: "/visit", blocks: [] },
        {
          id: sitePage,
          title: "Hush page",
          address: "/hush-page",
          blocks: [{ type: "text", paragraphs: ["Hush words"] }],
        },
      ],
      versions: { [livePage]: 0, [sitePage]: 0 },
    }),
  );
  // One page public, the other marked as a draft.
  const draft = await partOf(sitePage);
  ok(
    await save(w.root, {
      pages: [{ ...(draft.document as object), draft: true }],
      versions: { [sitePage]: draft.version },
    }),
  );
  ok(await w.service.publishSiteDesign(as(w.root), w.a1));
  ok(
    await w.service.saveDublinCoreMapping(
      as(w.root),
      "t-object",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  shownRecord = (await makeObject(w, w.a, w.a1, "A public lantern")).id;
  await publishAs(w, w.a, shownRecord);
  draftRecord = (await makeObject(w, w.a, w.a1, "Hush lantern")).id;
  awayRecord = (await makeObject(w, w.a, w.a2, "Hush lantern elsewhere")).id;
}, 120_000);

afterAll(async () => {
  await server.close();
});

describe("giving someone an exhibit", () => {
  const at = () => `/api/sites/${w.a1}/exhibits/${mine.id}/editors`;

  it("opens nothing until a site manager does it", async () => {
    expect((await w.service.readSiteExhibit(as(editor), w.a1, mine.id)).ok).toBe(false);
    expect((await call(session, "GET", `/api/sites/${w.a1}/pages?kind=exhibit`)).statusCode).toBe(
      403,
    );
    // Not by themselves, nor by someone who only catalogs or manages another site.
    expect((await call(session, "POST", at(), { userId: editor })).statusCode).not.toBe(200);
    for (const who of [w.cataloger, w.reader, w.other]) {
      const one = await fullSession(w.db, who, w.a);
      const refused = await call(one, "POST", at(), { userId: who });
      expect([403, 404]).toContain(refused.statusCode);
      expect([403, 404]).toContain((await call(one, "GET", at())).statusCode);
    }
  });

  it("needs a recent sign-in, a member they may see, and is in the change log", async () => {
    const old = await fullSession(w.db, w.manager, w.a);
    await staleReauth(w.db, old.sessionId, 3600);
    expect((await call(old, "POST", at(), { userId: editor })).json()).toMatchObject({
      error: "reauthentication_required",
    });
    // Another organization's person, or one who works only on another site.
    for (const who of [w.stranger, w.other, uuid()])
      expect((await call(managers, "POST", at(), { userId: who })).statusCode).toBe(404);
    const given = await call(managers, "POST", at(), { userId: editor });
    expect(given.json()).toEqual({
      editors: [{ userId: editor, displayName: "Invented Volunteer" }],
    });
    // Twice is once.
    expect((await call(managers, "POST", at(), { userId: editor })).json()).toEqual(given.json());
    const log = await w.db.rows<{ kind: string; role: string }>(sql`
      SELECT kind, role FROM public.people_events WHERE subject_id = ${editor}::uuid`);
    expect(log.filter((l) => l.role === "exhibit_editor")).toEqual([
      { kind: "role_granted", role: "exhibit_editor" },
    ]);
  });

  it("lets them into the site for that and nothing else", async () => {
    const me = (await call(session, "GET", "/api/me")).json<{ sites: { siteId: string }[] }>();
    expect(me.sites.map((s) => s.siteId)).toEqual([w.a1]);
    const may = (await call(session, "GET", "/api/working-site")).json<Record<string, unknown>>();
    expect(may).toEqual({
      createKinds: [],
      edit: false,
      donors: false,
      review: false,
      design: false,
      view: false,
      exhibits: true,
      roles: [],
    });
    // Another site of the organization is not theirs at all.
    const other = await call(session, "GET", "/api/working-site", undefined, {
      "x-oculus-site": w.a2,
    });
    expect(other.statusCode).toBe(422);
    expect(other.json()).toMatchObject({ issues: [{ code: "unknown_site" }] });
  });

  it("keeps it shut in a session that hasn't unlocked a site with a password", async () => {
    const pages = () => call(session, "GET", `/api/sites/${w.a1}/pages`);
    expect((await pages()).statusCode).toBe(200);
    const root = await fullSession(w.db, w.root, w.a);
    ok(
      await setSitePassword(w.db, root.token, {
        organizationId: w.a,
        siteId: w.a1,
        password: "Invented tide table 1909",
      }),
    );
    expect((await pages()).statusCode).toBe(403);
    await w.db.execute(sql`DELETE FROM public.site_passwords WHERE site_id = ${w.a1}::uuid`);
    expect((await pages()).statusCode).toBe(200);
  });
});

describe("what they can do in it", () => {
  it("is see it and its pages, and no other, in lists and one by one", async () => {
    const listed = (await call(session, "GET", `/api/sites/${w.a1}/pages`)).json<{
      parts: { id: string }[];
      total: number;
    }>();
    expect(new Set(listed.parts.map((p) => p.id))).toEqual(
      new Set([mine.id, mine.main, mine.first]),
    );
    expect(listed.total).toBe(3);
    for (const asked of [
      `kind=page&exhibit=none`,
      `kind=page&exhibit=${theirs.id}`,
      `ids=${sitePage},${theirs.id},${theirs.main}`,
      `addresses=/hush-page,/exhibits/hush-exhibit`,
      `find=hush`,
      `words=hush`,
      `kind=global`,
    ])
      expect([
        asked,
        (await call(session, "GET", `/api/sites/${w.a1}/pages?${asked}`)).json(),
      ]).toEqual([asked, { parts: [], total: 0, offset: 0 }]);
    for (const id of [sitePage, livePage, theirs.id, theirs.main, theirs.first, uuid()]) {
      const answer = await call(session, "GET", `/api/sites/${w.a1}/pages/${id}`);
      expect([id, answer.statusCode]).toEqual([id, 404]);
      expect(answer.body).not.toMatch(/hush/i);
    }
    // One they can't see is told exactly as one that isn't there.
    const said = await Promise.all(
      [theirs.id, uuid()].map(async (id) =>
        (await call(session, "GET", `/api/sites/${w.a1}/exhibits/${id}`)).json<unknown>(),
      ),
    );
    expect(said[0]).toEqual(said[1]);
  });

  it("is change its words, pages, header and menus, make pages and delete them", async () => {
    const now = await own(mine.id);
    const page = uuid();
    const saved = ok(
      await save(editor, {
        pages: [
          {
            id: page,
            title: "The keeper",
            address: "/keeper",
            blocks: [
              { type: "text", paragraphs: ["Words of the keeper."] },
              { type: "image", recordId: shownRecord, description: "A lantern" },
              {
                type: "links",
                items: [{ label: "Visit", link: { type: "page", pageId: livePage } }],
              },
            ],
          },
        ],
        exhibits: [
          {
            ...now.exhibit,
            summary: "Words about lights.",
            pageIds: [...now.exhibit.pageIds, page],
            menu: [{ label: "The keeper", link: { type: "page", pageId: page } }],
          },
        ],
        versions: { [page]: 0, [mine.id]: now.version },
      }),
    );
    expect(saved.moved).toEqual({ [page]: "/exhibits/harbour-lights/keeper" });
    // The site's own draft has nothing of it.
    expect(saved.draft).toBeUndefined();
    const again = await own(mine.id);
    ok(
      await save(editor, {
        exhibits: [
          { ...again.exhibit, menu: [], pageIds: again.exhibit.pageIds.filter((p) => p !== page) },
        ],
        remove: [page],
        versions: { [mine.id]: again.version, [page]: saved.versions[page] },
      }),
    );
    expect((await own(mine.id)).exhibit.pageIds).toEqual([mine.first]);
  });

  it("is send it for review, which a site manager answers", async () => {
    const at = `/api/sites/${w.a1}/exhibits/${mine.id}`;
    const { tag } = (await call(session, "GET", at)).json<{ exhibit: { tag: string } }>().exhibit;
    const match = { "if-match": `"${tag}"` };
    // Publishing, taking down and throwing away are a site manager's.
    for (const [method, step] of [
      ["POST", "publish"],
      ["POST", "unpublish"],
      ["DELETE", "draft"],
      ["POST", "return"],
    ] as const) {
      const body = method === "DELETE" ? undefined : step === "return" ? { note: "No" } : {};
      const refused = await call(session, method, `${at}/${step}`, body, match);
      expect([step, refused.statusCode]).toEqual([step, 403]);
    }
    const sent = await call(session, "POST", `${at}/review`, { note: "Ready, I think" }, match);
    expect(sent.json()).toMatchObject({
      exhibit: { review: { state: "sent", note: "Ready, I think", changedSince: false } },
    });
    // Changed while it waits, and that shows.
    const now = await own(mine.id);
    ok(
      await save(editor, {
        exhibits: [{ ...now.exhibit, summary: "Better words." }],
        versions: { [mine.id]: now.version },
      }),
    );
    expect((await own(mine.id)).review?.changedSince).toBe(true);
    const manager = await own(mine.id);
    const no = await call(managers, "POST", `${at}/return`, {}, { "if-match": `"${manager.tag}"` });
    expect(no.json()).toMatchObject({ issues: [{ code: "required" }] });
    const back = await tool(w.manager, "return_site_exhibit", {
      siteId: w.a1,
      exhibitId: mine.id,
      note: "Say who the keeper was.",
    });
    expect(JSON.stringify(back)).toContain("returned");
    expect((await call(session, "GET", at)).json()).toMatchObject({
      exhibit: { review: { state: "returned", note: "Say who the keeper was." } },
    });
    // Sent again through the connector, then published: the review is over.
    await tool(editor, "send_site_exhibit_for_review", { siteId: w.a1, exhibitId: mine.id });
    expect((await own(mine.id)).review?.state).toBe("sent");
    ok(await w.service.publishSiteExhibit(as(w.manager), w.a1, mine.id));
    expect((await own(mine.id)).review).toBeUndefined();
  });
});

describe("what is beyond it", () => {
  /** Changes nobody given one exhibit may make, each with what it must be refused as. */
  const attempts = async (): Promise<readonly (readonly [string, object, string])[]> => {
    const now = await own(mine.id);
    const v = { [mine.id]: now.version };
    const main = await partOf(mine.main);
    const first = await partOf(mine.first);
    const hush = await partOf(sitePage);
    const other = await own(theirs.id);
    const page = uuid();
    const made = (more: object = {}) => ({ id: page, title: "New", address: "/new", ...more });
    const joined = (...ids: string[]) => [
      { ...now.exhibit, pageIds: [...now.exhibit.pageIds, ...ids] },
    ];
    const text = (words: string) => ({ blocks: [{ type: "text", paragraphs: [words] }] });
    const shows = (block: object) => ({
      pages: [made({ blocks: [block] })],
      exhibits: joined(page),
      versions: { ...v, [page]: 0 },
    });
    return [
      [
        "a page of the site",
        {
          pages: [{ ...(hush.document as object), title: "Mine now" }],
          versions: { [sitePage]: hush.version },
        },
        "unknown_page",
      ],
      ["a page nobody has", { pages: [made(text("x"))], versions: { [page]: 0 } }, "unknown_page"],
      [
        "a page of the site's put in the exhibit",
        { exhibits: joined(livePage), versions: v },
        "unknown_page",
      ],
      [
        "a page of another exhibit put in this one",
        { exhibits: joined(theirs.first), versions: v },
        "unknown_page",
      ],
      ["an ID that is no page's", { exhibits: joined(uuid()), versions: v }, "unknown_page"],
      [
        "another exhibit",
        {
          exhibits: [{ ...other.exhibit, title: "Mine now" }],
          versions: { [theirs.id]: other.version },
        },
        "unknown_page",
      ],
      [
        "an exhibit of their own making",
        {
          pages: [made(text("x"))],
          exhibits: [{ id: uuid(), title: "Own", coverPageId: mine.first, pageIds: [page] }],
          versions: {},
        },
        "invalid_request",
      ],
      [
        "a new main page",
        {
          exhibits: [{ ...now.exhibit, coverPageId: mine.first, pageIds: [mine.main] }],
          versions: v,
        },
        "not_permitted",
      ],
      [
        "where the exhibit is",
        {
          pages: [{ ...(main.document as object), address: "/hush-page-2" }],
          versions: { [mine.main]: main.version },
        },
        "not_permitted",
      ],
      [
        "a page let go to the site",
        {
          pages: [made(text("x"))],
          exhibits: [{ ...now.exhibit, menu: [], pageIds: [page] }],
          versions: { ...v, [page]: 0 },
        },
        "not_permitted",
      ],
      [
        "the site's header, drafts and all",
        { exhibits: [{ ...now.exhibit, header: "site" }], versions: v },
        "not_permitted",
      ],
      [
        "a page of the site deleted",
        { remove: [sitePage], versions: { [sitePage]: hush.version } },
        "unknown_page",
      ],
      [
        "another exhibit deleted",
        { remove: [theirs.id], versions: { [theirs.id]: other.version } },
        "unknown_page",
      ],
      ["the exhibit itself deleted", { remove: [mine.id], versions: v }, "unknown_page"],
      [
        "its main page deleted",
        { remove: [mine.main], versions: { [mine.main]: main.version } },
        "not_permitted",
      ],
      ["a standard page hidden", { hide: ["news"], versions: {} }, "not_permitted"],
      ["one shown", { show: ["news"], versions: {} }, "not_permitted"],
      [
        "a global block",
        { globals: [{ id: page, name: "Mine", blocks: [] }], versions: { [page]: 0 } },
        "not_permitted",
      ],
      [
        "a record that isn't public",
        shows({ type: "image", recordId: draftRecord, description: "x" }),
        "not_public_here",
      ],
      [
        "a record there isn't",
        shows({ type: "image", recordId: uuid(), description: "x" }),
        "not_public_here",
      ],
      [
        "a picture of the site's Media",
        shows({ type: "media", mediaId: uuid(), description: "x" }),
        "not_public_here",
      ],
      [
        "a link to a page that isn't public",
        shows({
          type: "links",
          items: [{ label: "x", link: { type: "page", pageId: sitePage } }],
        }),
        "not_public_here",
      ],
      [
        "a link to another exhibit that isn't public",
        shows({
          type: "links",
          items: [{ label: "x", link: { type: "page", pageId: theirs.main } }],
        }),
        "not_public_here",
      ],
      [
        "a picture of the site's Media in the header of its main page alone (T-209a)",
        {
          exhibits: [
            {
              ...now.exhibit,
              header: {
                blocks: [],
                homePicture: { kind: "image", mediaId: uuid(), decorative: true },
              },
            },
          ],
          versions: v,
        },
        "not_public_here",
      ],
      [
        "a lesson's record that isn't public (T-209d)",
        {
          pages: [
            made({
              blocks: [],
              lesson: {
                grades: { from: 3, to: 5 },
                subject: "History",
                goals: [],
                activities: [],
                records: [draftRecord],
              },
            }),
          ],
          exhibits: joined(page),
          versions: { ...v, [page]: 0 },
        },
        "not_public_here",
      ],
      [
        "an item of another of the organization's sites that isn't public there (T-207j, S-1090)",
        shows({ type: "featured", recordId: awayRecord, description: "x" }),
        "not_public_here",
      ],
      [
        "a record's ID given to a page to get it past",
        {
          pages: [
            {
              ...made(),
              id: draftRecord,
              blocks: [{ type: "image", recordId: draftRecord, description: "x" }],
            },
          ],
          exhibits: joined(draftRecord),
          versions: { ...v, [draftRecord]: 0 },
        },
        "not_public_here",
      ],
      [
        "a record in the exhibit's own menu",
        {
          exhibits: [
            {
              ...now.exhibit,
              menu: [{ label: "x", link: { type: "record", recordId: draftRecord } }],
            },
          ],
          versions: v,
        },
        "not_public_here",
      ],
      [
        "a record's ID in capitals",
        {
          pages: [
            {
              ...(first.document as object),
              ...text(`See ${draftRecord.toUpperCase()}`),
              blueprint: undefined,
            },
          ],
          versions: { [mine.first]: first.version },
        },
        "not_public_here",
      ],
    ];
  };

  it("is refused in the service, saying nothing of what is there", async () => {
    const before = await everything();
    for (const [what, changes, code] of await attempts()) {
      const refused = await save(editor, changes);
      const codes = refused.ok ? ["saved"] : refused.issues.map((i) => i.code);
      expect([what, codes]).toEqual([what, expect.arrayContaining([code])]);
      expect([what, /hush/i.exec(JSON.stringify(refused))?.[0]]).toEqual([what, undefined]);
    }
    expect(await everything()).toBe(before);
  });

  it("is refused by the API the same", async () => {
    const before = await everything();
    for (const [what, changes] of await attempts()) {
      const answer = await call(session, "PUT", `/api/sites/${w.a1}/design/pages`, changes);
      expect([what, answer.statusCode >= 400 && answer.statusCode < 500]).toEqual([what, true]);
      expect([what, /hush/i.exec(answer.body)?.[0]]).toEqual([what, undefined]);
    }
    const s = `/api/sites/${w.a1}`;
    // Every other page of the site's Design, its settings, its people and its records.
    for (const path of [
      `${s}/design`,
      `${s}/theme`,
      `${s}/menus`,
      `${s}/header-footer`,
      `${s}/page-summary`,
      `${s}/media`,
      `${s}/logo`,
      `${s}/search`,
      `${s}/redirects`,
      `${s}/news`,
      `${s}/events`,
      `${s}/personnel`,
      `${s}/submissions`,
      `${s}/advanced-design`,
      `${s}/builder-templates`,
      `${s}/exhibits/${mine.id}/editors`,
      "/api/people",
      "/api/audit",
      "/api/records?q=lantern",
      `/api/records/${draftRecord}`,
      `/api/records/${shownRecord}`,
      "/api/review-queue",
      "/api/templates",
    ]) {
      const answer = await call(session, "GET", path);
      expect([path, answer.statusCode]).not.toEqual([path, 200]);
      expect([path, /hush/i.exec(answer.body)?.[0]]).toEqual([path, undefined]);
    }
    expect(await everything()).toBe(before);
  });

  // What they may do of these with their own exhibit is in exhibit-editors-items.test.ts (S-1090).
  it("isn't reached by copying, earlier headers, other sites' items or the links' list (T-207i to n, T-209b, T-209c)", async () => {
    const before = await everything();
    const s = `/api/sites/${w.a1}`;
    const tag = { "if-match": `"${(await own(mine.id)).tag}"` };
    for (const [method, path, body, headers] of [
      // Their own exhibit too: a copy of it is a new exhibit, which a site manager makes.
      ["POST", `${s}/pages/${sitePage}/copy`, {}],
      ["POST", `${s}/pages/${theirs.first}/copy`, {}],
      ["POST", `${s}/pages/${theirs.main}/copy`, {}],
      ["POST", `${s}/exhibits/${mine.id}/copy`, {}],
      ["POST", `${s}/exhibits/${theirs.id}/copy`, {}],
      ["GET", `${s}/header-versions`],
      ["GET", `${s}/header-versions?exhibit=${mine.id}`],
      ["GET", `${s}/header-versions?exhibit=${theirs.id}`],
      ["POST", `${s}/header-versions/1/restore`, {}, tag],
      ["POST", `${s}/header-versions/1/restore`, { exhibitId: mine.id }, tag],
      ["POST", `${s}/header-versions/1/restore`, { exhibitId: theirs.id }, tag],
      ["GET", `${s}/exhibits/${theirs.id}/gone-items`],
      ["GET", `/api/sites/${w.a2}/other-sites?q=lantern`],
      ["GET", `${s}/other-sites/${awayRecord}`],
      ["GET", `${s}/other-sites/${awayRecord}/picture`],
      ["GET", `${s}/broken-links`],
      ["POST", `${s}/broken-links/check`, {}],
      ["GET", `${s}/partners`],
      ["POST", `${s}/partners`, { partner: {} }],
      ["POST", `${s}/partners/${uuid()}/turn`, { on: true }],
      ["DELETE", `${s}/partners/${uuid()}`, {}],
      ["GET", `${s}/handwriting`],
      ["POST", `${s}/handwriting`, { recordId: draftRecord }],
      ["GET", `${s}/handwriting/sets/1`],
      ["GET", `${s}/handwriting/${uuid()}/picture`],
      ["GET", `/api/records/${draftRecord}/page-uses`],
      ["GET", `/api/records/${shownRecord}/page-uses`],
    ] as readonly [Call, string, object?, Record<string, string>?][]) {
      const answer = await call(session, method, path, body, headers);
      const what = `${method} ${path} ${JSON.stringify(body ?? {})}`;
      expect([what, [401, 403, 404].includes(answer.statusCode), answer.statusCode]).toEqual([
        what,
        true,
        answer.statusCode,
      ]);
      expect([what, /hush|harbour/i.exec(answer.body)?.[0]]).toEqual([what, undefined]);
    }
    expect(await everything()).toBe(before);
    // They may still choose how long its touch screen waits, and that its menu stays in view.
    const now = await own(mine.id);
    const { header = { blocks: [] } } = now.exhibit;
    ok(
      await save(editor, {
        exhibits: [{ ...now.exhibit, touchMinutes: 5, header: { ...header, sticky: true } }],
        versions: { [mine.id]: now.version },
      }),
    );
    expect((await own(mine.id)).exhibit).toMatchObject({
      touchMinutes: 5,
      header: { sticky: true },
    });
  });

  it("isn't drawn for them either: a preview shows only what visitors see", async () => {
    const at = `/api/sites/${w.a1}/builder-preview`;
    const elements = [
      {
        id: "aaaaaa1",
        elType: "container",
        settings: {},
        elements: [
          {
            id: "aaaaaa2",
            elType: "widget",
            widgetType: "featured-record",
            settings: { record: { link: { type: "record", recordId: draftRecord } } },
          },
          { id: "aaaaaa3", elType: "widget", widgetType: "exhibit-pages", settings: {} },
        ],
      },
    ];
    const drawn = await call(session, "POST", at, { part: "page", elements, page: mine.main });
    expect(drawn.statusCode).toBe(200);
    expect(drawn.body).toContain("In this exhibit");
    expect(drawn.body).not.toMatch(/hush/i);
    for (const body of [
      { part: "page", elements },
      { part: "page", elements, page: sitePage },
      { part: "page", elements, page: theirs.main },
      { part: "header", elements: [] },
      { part: "footer", elements: [] },
      { part: "header", elements: [], exhibit: theirs.id },
      { part: "page", elements: [], around: true },
      { part: "header", elements: [], exhibit: theirs.id, around: true },
      { part: "header", elements: [], exhibit: mine.id, around: "yes" },
    ])
      expect([body, (await call(session, "POST", at, body)).statusCode >= 400]).toEqual([
        body,
        true,
      ]);
  });

  it("offers only what visitors find, among the records too", async () => {
    const document = { text: "lantern", types: [], subjects: [], decades: [] };
    // The index may lag: a record in it that isn't public is still not offered.
    await writePublicSearchDocuments(
      w.db,
      w.a,
      w.a1,
      new Map([
        [shownRecord, document],
        [draftRecord, document],
      ]),
    );
    const s = `/api/sites/${w.a1}/shown-records`;
    const found = await call(session, "GET", `${s}?q=lantern`);
    expect(found.json()).toEqual({
      records: [{ recordId: shownRecord, title: "A public lantern" }],
    });
    // Neither has a picture; one of them isn't there at all, and both are told the same.
    const [one, other] = await Promise.all(
      [shownRecord, draftRecord].map((id) => call(session, "GET", `${s}/${id}/picture`)),
    );
    expect([one?.statusCode, other?.statusCode]).toEqual([404, 404]);
    expect(one?.body).toBe(other?.body);
    // For those who work on the site's pages or an exhibit of it, and nobody else.
    const reader = await fullSession(w.db, w.reader, w.a);
    expect((await call(reader, "GET", `${s}?q=lantern`)).statusCode).toBe(404);
    expect((await call(managers, "GET", `${s}?q=lantern`)).statusCode).toBe(200);
  });

  it("is refused by every tool of the Claude connector", async () => {
    const before = await everything();
    for (const [what, changes] of await attempts()) {
      // The tool saves one part at a time.
      const c = changes as Record<string, { id?: string }[] | undefined> & {
        versions: Record<string, number>;
      };
      for (const [list, kind] of [
        ["pages", "page"],
        ["globals", "global"],
      ] as const) {
        for (const document of c[list] ?? []) {
          const said = JSON.stringify(
            await tool(editor, "save_site_page_draft", {
              siteId: w.a1,
              kind,
              document,
              expectedVersion: c.versions[document.id ?? ""] ?? 0,
            }),
          );
          expect([what, /"ok":false|"error"/.test(said)]).toEqual([what, true]);
        }
      }
    }
    // Every tool there is, asked about everything that isn't theirs.
    const allowed = new Set(["my_access", "list_sites"]);
    const now = await own(theirs.id);
    for (const { name, input_schema: schema } of ASSISTANT_TOOLS) {
      const { properties } = schema as { properties: Record<string, { type?: string }> };
      for (const [record, part] of [
        [draftRecord, theirs.id],
        [draftRecord, sitePage],
        [draftRecord, theirs.main],
      ]) {
        const input: Record<string, unknown> = {};
        for (const [key, { type }] of Object.entries(properties)) {
          if (key === "siteId") input[key] = w.a1;
          else if (key === "exhibitId" || key === "id" || key === "pageId") input[key] = part;
          else if (key === "recordId") input[key] = record;
          else if (key === "recordIds") input[key] = [record];
          else if (key === "document") input[key] = now.exhibit;
          else if (key === "kind") input[key] = "exhibit";
          else if (key === "query" || key === "find" || key === "title") input[key] = "Hush";
          else if (key === "confirm") input[key] = true;
          else if (type === "integer" || type === "number") input[key] = 1;
          else if (type === "string") input[key] = "Hush";
          else if (type === "array") input[key] = [];
          else if (type === "object") input[key] = {};
        }
        let said: string;
        try {
          said = JSON.stringify(await tool(editor, name, input));
        } catch {
          // A tool that needs the server's own settings can't run here, for anyone.
          continue;
        }
        if (allowed.has(name)) continue;
        expect([name, /Hush (page|words|lantern|exhibit)/.exec(said)?.[0]]).toEqual([
          name,
          undefined,
        ]);
      }
    }
    expect(await everything()).toBe(before);
  });

  it("is shut again as soon as it is taken back", async () => {
    // Taken back: the next request finds nothing.
    const at = `/api/sites/${w.a1}/exhibits/${mine.id}/editors/${editor}`;
    const taken = await call(managers, "DELETE", at);
    expect(taken.json()).toEqual({ editors: [] });
    expect((await call(session, "GET", `/api/sites/${w.a1}/pages`)).statusCode).toBe(403);
    expect((await w.service.readSiteExhibit(as(editor), w.a1, mine.id)).ok).toBe(false);
    const me = (await call(session, "GET", "/api/me")).json<{ sites: unknown[] }>();
    expect(me.sites).toEqual([]);
  });

  it("goes with the exhibit: once that is off the site, so is who could edit it", async () => {
    const gone = await exhibit("Short lived");
    const given = await call(managers, "POST", `/api/sites/${w.a1}/exhibits/${gone.id}/editors`, {
      userId: editor,
    });
    expect(given.statusCode).toBe(200);
    expect((await w.service.readSiteExhibit(as(editor), w.a1, gone.id)).ok).toBe(true);
    ok(await w.service.discardSiteExhibitDraft(as(w.manager), w.a1, gone.id));
    expect(await w.service.listSitePages(as(editor), w.a1, {})).toMatchObject({ ok: false });
  });
});
