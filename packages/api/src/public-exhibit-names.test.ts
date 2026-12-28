// The names in an exhibit's text (S-2450), read together (review run 6,
// S-1451): a page that names many people asks the database no more than one
// that names two. Every name is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Database, Queryable } from "@oculus/db";
import { csrfTokenFor } from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import { OCULUS_COOKIES } from "./cookies.js";
import { ADMIN, servePublicSite, type PublicServer } from "./public-server.fixtures.js";
import { CSRF_HEADER } from "./staff-api.js";
import {
  INC,
  actorOf,
  field,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const PEOPLE = 24;

let w: World;
let server: PublicServer;
let asked = 0;

/** `db` with its statements counted. */
function counted<T extends Database | Queryable>(q: T): T {
  return new Proxy(q, {
    get(target, name) {
      const value: unknown = Reflect.get(target, name);
      if (typeof value !== "function") return value;
      const call = value as (...a: unknown[]) => unknown;
      if (name === "transaction") {
        return (work: (tx: Queryable) => Promise<unknown>, ...rest: unknown[]) =>
          call.call(target, (tx: Queryable) => work(counted(tx)), ...rest);
      }
      return (...args: unknown[]) => {
        if (name === "rows" || name === "execute") asked += 1;
        return call.apply(target, args);
      };
    },
  });
}

const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const get = (url: string) =>
  server.app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: BROWSER } });
const nameOf = (n: number) => `Invented ${String.fromCharCode(65 + n)}marsh`;

const person = (title: string) =>
  makeAs(w, w.a, w.a1, {
    ...{ kind: "agent", agentType: "person", title, templateKey: "t-person" },
    fields: { rights: { uri: INC } },
  });
const ids: string[] = [];

beforeAll(async () => {
  w = await makeWorld();
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-person",
      organizationId: w.a,
      label: "Person",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
  );
  ok(
    await w.service.saveDublinCoreMapping(
      as(),
      "t-person",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  server = await servePublicSite(w, counted);
}, 120_000);
afterAll(async () => {
  await server.close();
});

it("links the names a visitor may read of, however many, with the same few questions", async () => {
  for (let n = 0; n < PEOPLE; n += 1) {
    const [given = "", last = ""] = nameOf(n).split(" ");
    ids.push(await person(`${last}, ${given}, 1866-1934`));
  }
  for (const id of ids) await publishAs(w, w.a, id);
  await person("Unseen, Invented");

  const words = (names: readonly string[]) => ({
    v: 1,
    elements: [
      {
        ...{ id: "s1", elType: "section", settings: {} },
        elements: [
          {
            ...{ id: "c1", elType: "column", settings: {} },
            elements: [
              {
                ...{ id: "t1", elType: "widget", widgetType: "text-editor" },
                settings: {
                  editor: [{ type: "paragraph", runs: [{ text: `Of ${names.join(", ")}.` }] }],
                },
              },
            ],
          },
        ],
      },
    ],
  });
  const made = ok(await w.service.startSiteExhibit(as(), w.a1, "Invented lives"));
  const few = randomUUID();
  const many = randomUUID();
  const page = (id: string, title: string, address: string, names: readonly string[]) => ({
    ...{ id, title, address, blocks: [], blueprint: words(names) },
  });
  const all = Array.from({ length: PEOPLE }, (_, n) => nameOf(n));
  ok(
    await w.service.saveSitePageChanges(as(), w.a1, {
      pages: [
        page(few, "Few", "/exhibits/invented-lives/few", all.slice(0, 2)),
        page(many, "Many", "/exhibits/invented-lives/many", [...all, "Invented Unseen"]),
      ],
      exhibits: [{ ...made.exhibit, pageIds: [...made.exhibit.pageIds, few, many] }],
      versions: { [made.id]: made.version, [few]: 0, [many]: 0 },
    }),
  );
  const first = await w.service.publishSiteExhibit(as(), w.a1, made.id);
  if (!first.ok) {
    const confirm = first.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    ok(await w.service.publishSiteExhibit(as(), w.a1, made.id, { confirm }));
  }

  const visit = async (address: string) => {
    await get(address); // What is loaded once is loaded.
    asked = 0;
    const { body } = await get(address);
    return { asked, linked: ids.filter((id) => body.includes(`href="/records/${id}"`)), body };
  };
  const two = await visit("/exhibits/invented-lives/few");
  expect(two.linked).toEqual(ids.slice(0, 2));
  const lots = await visit("/exhibits/invented-lives/many");
  expect(lots.linked).toEqual(ids);
  expect(lots.body).toContain("Invented Unseen.");
  expect(lots.asked).toBeLessThanOrEqual(two.asked + 4);
}, 60_000);

it("draws a page in the page builder with the same few questions too, whoever it links to", async () => {
  const { token } = await fullSession(w.db, w.root, w.a);
  const draw = async (linked: readonly string[]) => {
    const elements = [
      {
        ...{ id: "t1", elType: "widget", widgetType: "text-editor" },
        settings: {
          editor: linked.map((id) => ({
            type: "paragraph",
            runs: [{ text: `About ${id}`, link: { type: "record", recordId: id } }],
          })),
        },
      },
    ];
    asked = 0;
    const reply = await server.app.inject({
      method: "POST",
      url: `/api/sites/${w.a1}/builder-preview`,
      headers: {
        host: "localhost",
        origin: ADMIN,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/json",
      },
      payload: {
        part: "page",
        elements: [{ ...{ id: "b1", elType: "container", settings: {} }, elements }],
      },
    });
    expect(reply.statusCode).toBe(200);
    const html = reply.json<{ html: string }>().html;
    return { asked, linked: ids.filter((id) => html.includes(`href="/records/${id}"`)) };
  };
  await draw(ids.slice(0, 1));
  const two = await draw(ids.slice(0, 2));
  expect(two.linked).toEqual(ids.slice(0, 2));
  const lots = await draw(ids);
  expect(lots.linked).toEqual(ids);
  expect(lots.asked).toBeLessThanOrEqual(two.asked + 4);
});
