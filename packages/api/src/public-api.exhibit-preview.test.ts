// A preview link that expires (T-207l, D-1080): an unpublished exhibit for
// whoever has its link, and nothing more. Tries to open an ended, turned
// off, guessed or another site's link, and to see through an open one what
// visitors may not: drafts that aren't the exhibit's, and records that
// aren't public. Everything is invented; what must never be seen says "Hush".
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPublicReaderConnection, sql } from "@oculus/db";
import { previewSecretHash } from "@oculus/db/on-demand";
import { BROWSER, HOSTS, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { loggedPath, previewSecret, underPreview } from "./paths.js";
import { actorOf, makeObject, ok, publishAs } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let exhibit = "";
let picture = { id: "", file: "" };
let away = { id: "", file: "" };
let hidden = { id: "", file: "" };
let hiddenAway = { id: "", file: "" };
/** The site's own unpublished page, one marked as a draft, and another exhibit's. */
let ids = { cover: "", depot: "", later: "", ours: "", live: "", other: "" };

const root = () => ({ organizationId: h.w.a, actor: actorOf(h.w.root) });
const flat = (markup: string) => markup.replaceAll(/\s+/g, " ").replaceAll(/ (?=>)/g, "");
const make = async (days = 7, id = exhibit) => {
  const reply = await h.staff(h.w.root, "POST", `/api/sites/${h.w.a1}/exhibits/${id}/preview`, {
    days,
  });
  expect(reply.statusCode, reply.body).toBe(201);
  return reply.json<{ path: string; preview: { id: string; endsAt: string } }>();
};
const shut = async (url: string, accept?: string) => {
  const reply = await h.get("a1", url, accept);
  expect([url, reply.statusCode]).toEqual([url, 404]);
  expect(reply.body).not.toMatch(/Hush|Railroads|The first train|exhibit-styles/);
  return reply;
};
interface Drafted {
  readonly version: number;
  readonly document: { readonly id: string; readonly title: string; readonly address: string };
}
/** The page without what is on it: to be saved with other blocks. */
const bare = ({ id, title, address }: Drafted["document"]) => ({ id, title, address });
const item = (label: string, link: object) => ({ label, link });

beforeAll(async () => {
  h = await makeExhibitHosts();
  const { w } = h;
  picture = await h.picture(w.a1, "An invented locomotive");
  away = await h.picture(w.a2, "An invented library lantern");
  hidden = await h.picture(w.a1, "Hush locomotive", false);
  hiddenAway = await h.picture(w.a2, "Hush lantern", false);
  const live = h.page("/visit", "Visit us");
  await h.pages(w.a1, [live]);
  const ours = h.page("/hush-page", "Hush page of the site");
  const secondOther = h.page("/exhibits/hush/one", "Hush first");
  const other = h.page("/exhibits/hush", "Hush exhibit");
  const depot = h.page("/exhibits/railroads/depot", "The depot", [
    { type: "text", paragraphs: ["Inside the depot."] },
    { type: "form", kind: "contact" },
  ]);
  const later = {
    ...h.page("/exhibits/railroads/later", "Hush, not ready"),
    draft: true,
  };
  const cover = {
    ...h.page("/exhibits/railroads", "Railroads"),
    blueprint: {
      v: 1,
      elements: [
        {
          id: "box1",
          elType: "container",
          settings: {
            background: { type: "classic", image: { recordId: away.id, alt: "" } },
          },
          elements: [
            {
              id: "w0",
              elType: "widget",
              widgetType: "text-editor",
              settings: {
                editor: [{ type: "paragraph", runs: [{ text: "The first train came." }] }],
              },
            },
            ...[picture, away, hidden, hiddenAway].map((one, n) => ({
              id: `w${String(n + 1)}`,
              elType: "widget",
              widgetType: "featured-record",
              settings: { record: { link: { type: "record", recordId: one.id } } },
            })),
            ...[depot, live, ours, other].map((page, n) => ({
              id: `l${String(n + 1)}`,
              elType: "widget",
              widgetType: "heading",
              settings: {
                title: `Go ${String(n)}`,
                link: { link: { type: "page", pageId: page.id } },
              },
            })),
          ],
        },
      ],
    },
  };
  ids = {
    cover: cover.id,
    depot: depot.id,
    later: later.id,
    ours: ours.id,
    live: live.id,
    other: other.id,
  };
  // Unpublished: a page of the site's own, and another exhibit.
  ok(
    await w.service.saveSitePageChanges(root(), w.a1, {
      pages: [ours],
      versions: { [ours.id]: 0 },
    }),
  );
  await h.exhibit(w.a1, "Hush exhibit", [other, secondOther], { publish: false });
  exhibit = await h.exhibit(w.a1, "Railroads", [cover, depot, later], {
    publish: false,
    more: {
      header: "site",
      menu: [
        item("Start", { type: "page", pageId: cover.id }),
        item("The depot", { type: "page", pageId: depot.id }),
        item("Hush menu", { type: "page", pageId: ours.id }),
      ],
    },
  });
}, 120_000);
afterAll(() => h.close());

describe("an unpublished exhibit's preview link (T-207l)", () => {
  it("shows the exhibit without signing in, and only to whoever has the link", async () => {
    expect(await checkPublicReaderConnection(h.reader)).toEqual([]);
    await shut("/exhibits/railroads");
    const { path, preview } = await make();
    expect(path).toMatch(/^\/preview\/[A-Za-z0-9_-]{43}$/);
    const days = (Date.parse(preview.endsAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThan(7.1);

    const page = await h.get("a1", path);
    expect(page.statusCode, page.body).toBe(200);
    const body = flat(page.body);
    expect(body).toContain("The first train came.");
    expect(body).toContain("An invented locomotive");
    expect(body).toContain("A private preview");
    // It stays in the preview; the rest of the site is as visitors have it.
    expect(body).toContain(`href="${path}/depot"`);
    expect(body).toContain('href="/visit"');
    expect(body).not.toMatch(/href="\/exhibits\/railroads/);
    expect(flat((await h.get("a1", `${path}/depot`)).body)).toContain("Inside the depot.");
    expect((await h.get("a1", `${path}/`)).statusCode).toBe(200);
    // Everything else still answers as if there were no such exhibit.
    await shut("/exhibits/railroads");
    await shut("/exhibits/railroads/depot");
    expect(flat((await h.get("a1", "/exhibits")).body)).not.toContain("Railroads");
    expect((await h.get("a1", "/sitemap.xml")).body).not.toMatch(/railroads|preview/);
  });

  it("is kept from search engines and copies, and its secret from the log", async () => {
    const { path } = await make();
    for (const url of [path, `${path}/depot`, `${path}/nothing`]) {
      const page = await h.get("a1", url);
      expect(page.headers["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
      expect(page.headers["cache-control"]).toBe("no-store");
      expect(["no-referrer", "same-origin"]).toContain(page.headers["referrer-policy"]);
    }
    const { body } = await h.get("a1", path);
    expect(body).toContain('<meta name="robots" content="noindex, nofollow, noarchive" />');
    expect(body).not.toMatch(/rel="canonical"|og:url|rel="alternate"|insights\.js/);
    expect(loggedPath(`${path}/depot?x=1`)).toBe("/preview/…");
    expect(loggedPath("/preview/half-a-secret")).toBe("/preview/…");
  });

  it("loads its own stylesheets and pictures under the link, and nothing else is answered there", async () => {
    const { path } = await make();
    const { body } = await h.get("a1", path);
    const loaded = [...body.matchAll(/<(?:link|img)[^>]*?\s(?:href|src)="([^"]+)"/g)].map((m) =>
      (m[1] ?? "").replaceAll("&amp;", "&"),
    );
    const own = loaded.filter((a) => a.startsWith(path));
    for (const kind of ["page-styles", "exhibit-styles", "images"]) {
      expect(own.some((a) => a.includes(`/site/${kind}/`))).toBe(true);
    }
    for (const address of loaded) {
      expect([address, (await h.get("a1", address, "*/*")).statusCode]).toEqual([address, 200]);
      // Without the link, what is only drafted isn't there.
      if (/(?:page|exhibit)-styles/.test(address)) {
        await shut(address.slice(path.length), "*/*");
        await shut(address.replace(path, `/preview/${"A".repeat(43)}`), "*/*");
      }
    }
    // Another site's item, public there: its picture only under the link.
    const theirs = `/site/images/${away.id}/${away.file}`;
    await shut(theirs, "image/*");
    expect((await h.get("a1", `${path}${theirs}`, "image/*")).statusCode).toBe(200);
    const sheet = own.find((a) => a.includes("page-styles")) ?? "";
    expect((await h.get("a1", sheet, "*/*")).body).toContain(`${path}/site/images/${away.id}/`);
    // Never one that isn't public, nor anything but those three kinds.
    for (const { id, file } of [hidden, hiddenAway]) {
      await shut(`${path}/site/images/${id}/${file}`, "image/*");
    }
    expect(underPreview(`${path}/site/images/${away.id}/${away.file}`)).toBe(theirs);
    for (const other of ["/records/x", "/api/me", "/site/editor", "/site/images/../../api/me", ""])
      expect(underPreview(`${path}${other}`)).toBeUndefined();
  });

  it("never shows or names what visitors can't see: records, and drafts that aren't the exhibit's", async () => {
    const { path } = await make();
    for (const url of [path, `${path}/depot`]) {
      const { body } = await h.get("a1", url);
      expect(body).not.toContain("Hush");
      for (const id of [hidden.id, hiddenAway.id, ids.ours, ids.other, ids.later]) {
        expect(body).not.toContain(id);
      }
      expect(body).not.toMatch(/hush-page|exhibits\/hush/);
    }
    for (const name of [
      "later",
      "hush-page",
      "exhibits/hush",
      "visit",
      "nothing",
      "depot/x",
      "%2e%2e/api/me",
    ]) {
      const reply = await h.get("a1", `${path}/${name}`);
      expect([name, [400, 404].includes(reply.statusCode)]).toEqual([name, true]);
      expect(reply.body).not.toContain("Hush");
    }
    for (const id of [ids.ours, ids.other, ids.later]) {
      await shut(`${path}/site/page-styles/${id}.css`, "*/*");
      await shut(`${path}/site/exhibit-styles/${id}.css`, "*/*");
    }
    // A record withdrawn since goes from it at once; one made public comes.
    const lamp = (await makeObject(h.w, h.w.a, h.w.a1, "Hush lamp")).id;
    const { version, document } = ok(
      await h.w.service.readSitePage(root(), h.w.a1, ids.depot),
    ) as Drafted;
    ok(
      await h.w.service.saveSitePageChanges(root(), h.w.a1, {
        pages: [
          {
            ...bare(document),
            blocks: [
              { type: "links", items: [item("Hush lamp", { type: "record", recordId: lamp })] },
              { type: "text", paragraphs: ["Changed since the link was made."] },
              { type: "form", kind: "contact" },
            ],
          },
        ],
        versions: { [ids.depot]: version },
      }),
    );
    const before = flat((await h.get("a1", `${path}/depot`)).body);
    expect(before).toContain("Changed since the link was made.");
    expect(before).not.toContain("Hush lamp");
    await publishAs(h.w, h.w.a, lamp);
    expect((await h.get("a1", `${path}/depot`)).body).toContain(`/records/${lamp}`);
  });

  it("opens nothing for a guessed, changed, ended or turned-off link, all alike", async () => {
    const { path } = await make();
    const secret = previewSecret(path) ?? "";
    const guess = await shut(`/preview/${randomBytes(32).toString("base64url")}`);
    expect(guess.body).toContain("This preview link doesn&#39;t work");
    const last = secret.endsWith("A") ? "B" : "A";
    const wrong = [
      `/preview/${secret.slice(0, -1)}${last}`,
      `/preview/${secret.toLowerCase() === secret ? secret.toUpperCase() : secret.toLowerCase()}`,
      `/preview/${"_".repeat(43)}/depot`,
    ];
    for (const url of wrong) expect((await shut(url)).body).toBe(guess.body);
    // What isn't a secret is any other address there isn't.
    const hash = previewSecretHash(secret) ?? "";
    for (const not of [secret.slice(1), `${secret}x`, hash, exhibit, "", "%00", "' OR 1=1--"])
      expect([400, 404]).toContain((await h.get("a1", `/preview/${not}`)).statusCode);

    // Only on its own site: not another of the organization's, nor another organization's.
    for (const host of ["a2", "b1"] as const) {
      const reply = await h.get(host, path);
      expect(reply.statusCode).toBe(404);
      expect(reply.body).not.toContain("Railroads");
    }

    // Making another turns the one before off; so does turning it off.
    const next = await make(30);
    expect((await shut(path)).body).toBe(guess.body);
    expect((await h.get("a1", next.path)).statusCode).toBe(200);
    const off = await h.staff(
      h.w.root,
      "DELETE",
      `/api/sites/${h.w.a1}/exhibits/${exhibit}/preview`,
    );
    expect(off.json()).toEqual({ preview: null });
    expect((await shut(next.path)).body).toBe(guess.body);
    await shut(`${next.path}/depot`);

    // One whose end has come: made a while ago, as the table keeps it.
    const old = randomBytes(32).toString("base64url");
    const row = (made: string, ends: string) =>
      h.w.db.transaction((tx) =>
        tx.execute(sql`
          INSERT INTO public.exhibit_previews
            (organization_id, site_id, id, exhibit_id, token_hash, created_by, created_at, expires_at)
          VALUES (${h.w.a}::uuid, ${h.w.a1}::uuid, ${randomUUID()}::uuid, ${exhibit}::uuid,
                  ${previewSecretHash(old) ?? ""}, ${h.w.root}::uuid,
                  now() + ${made}::interval, now() + ${ends}::interval)`),
      );
    await expect(row("-1 minute", "31 days")).rejects.toThrow();
    await row("-7 days", "-1 second");
    expect((await shut(`/preview/${old}`)).body).toBe(guess.body);
    await shut(`/preview/${old}/depot`);
    await shut(`/preview/${old}/site/page-styles/${ids.cover}.css`, "*/*");
    const now = await h.staff(h.w.root, "GET", `/api/sites/${h.w.a1}/exhibits/${exhibit}/preview`);
    expect(now.json()).toEqual({ preview: null });
    // An ended one is in nobody's way.
    await make();
  });

  it("keeps only the secret's hash, and a link never changes but to be turned off", async () => {
    const { path } = await make();
    const secret = previewSecret(path) ?? "";
    const rows = await h.w.db.rows(sql`SELECT to_jsonb(l) AS l FROM public.exhibit_previews l`);
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(JSON.stringify(rows)).toContain(previewSecretHash(secret));
    const read = await h.staff(h.w.root, "GET", `/api/sites/${h.w.a1}/exhibits/${exhibit}/preview`);
    expect(Object.keys(read.json<{ preview: object }>().preview).sort()).toEqual([
      "by",
      "endsAt",
      "id",
      "madeAt",
    ]);
    for (const change of [
      sql`UPDATE public.exhibit_previews SET expires_at = expires_at + interval '1 day'`,
      sql`UPDATE public.exhibit_previews SET revoked_at = NULL, revoked_by = NULL
          WHERE revoked_at IS NOT NULL`,
      sql`DELETE FROM public.exhibit_previews`,
    ]) {
      await expect(h.w.db.transaction((tx) => tx.execute(change))).rejects.toThrow();
    }
    // The public reader has no way to the table itself.
    await expect(h.reader.rows(sql`SELECT 1 FROM public.exhibit_previews`)).rejects.toThrow();
  });

  it("is made, seen and turned off by a site manager only", async () => {
    const at = `/api/sites/${h.w.a1}/exhibits/${exhibit}/preview`;
    const { path } = await make();
    const editor = await h.w.member(h.w.a, "Volunteer");
    const given = await h.staff(h.w.root, "POST", at.replace(/preview$/, "editors"), {
      userId: editor,
    });
    expect(given.statusCode, given.body).toBe(200);
    for (const who of [editor, h.w.cataloger, h.w.reader, h.w.other]) {
      for (const [method, body] of [
        ["GET", undefined],
        ["POST", { days: 7 }],
        ["DELETE", undefined],
      ] as const) {
        const reply = await h.staff(who, method, at, body);
        expect([method, [403, 404, 422].includes(reply.statusCode)], reply.body).toEqual([
          method,
          true,
        ]);
        expect(reply.body).not.toContain("/preview/");
      }
    }
    expect((await h.get("a1", path)).statusCode).toBe(200);
    for (const days of [0, 31, 1.5, "7", null, undefined]) {
      expect((await h.staff(h.w.root, "POST", at, { days })).statusCode).not.toBe(201);
    }
  });

  it("counts nobody, and its form can't be sent", async () => {
    const { path } = await make();
    const { body } = await h.get("a1", `${path}/depot`);
    expect(flat(body)).toContain('<button type="submit" disabled>');
    // What is counted is written as a server closes.
    const server = await h.another();
    for (const url of ["/visit", path, `${path}/depot`]) {
      const reply = await server.inject({
        method: "GET",
        url,
        headers: {
          host: HOSTS.a1.slice("http://".length),
          accept: BROWSER,
          "user-agent": "Mozilla/5.0 (X11; Linux x86_64) InventedBrowser/1.0",
        },
      });
      expect(reply.statusCode).toBe(200);
    }
    await server.close();
    const counted = await h.w.db.rows(sql`
      SELECT kind, subject FROM public.usage_counts WHERE site_id = ${h.w.a1}::uuid`);
    expect(counted).toEqual([{ kind: "page", subject: "/visit" }]);
  });

  it("asks for the site's password first, on a site that has one", async () => {
    const { path } = await make();
    await h.access(h.w.a1, "restricted");
    const reply = await h.get("a1", path);
    expect(reply.statusCode).not.toBe(200);
    expect(reply.body).not.toContain("The first train came.");
    await h.access(h.w.a1, "open");
    expect((await h.get("a1", path)).statusCode).toBe(200);
  });

  it("shows a published exhibit's changes, and nothing once its draft takes it off or is thrown away", async () => {
    const { path } = await make();
    ok(await h.w.service.publishSiteExhibit(root(), h.w.a1, exhibit));
    const { version, document } = ok(
      await h.w.service.readSitePage(root(), h.w.a1, ids.depot),
    ) as Drafted;
    ok(
      await h.w.service.saveSitePageChanges(root(), h.w.a1, {
        pages: [{ ...bare(document), blocks: [{ type: "text", paragraphs: ["Rewritten."] }] }],
        versions: { [ids.depot]: version },
      }),
    );
    expect((await h.get("a1", `${path}/depot`)).body).toContain("Rewritten.");
    expect((await h.get("a1", "/exhibits/railroads/depot")).body).not.toContain("Rewritten.");
    ok(await h.w.service.unpublishSiteExhibit(root(), h.w.a1, exhibit));
    expect((await h.get("a1", `${path}/depot`)).body).toContain("Rewritten.");
    ok(await h.w.service.discardSiteExhibitDraft(root(), h.w.a1, exhibit));
    await shut(path);
    await shut(`${path}/depot`);
  });

  it("isn't made for an exhibit whose main page is still marked as a draft", async () => {
    const cover = { ...h.page("/exhibits/later", "Later"), draft: true };
    const id = await h.exhibit(h.w.a1, "Later", [cover, h.page("/exhibits/later/one", "One")], {
      publish: false,
    });
    const at = `/api/sites/${h.w.a1}/exhibits/${id}/preview`;
    const reply = await h.staff(h.w.root, "POST", at, { days: 7 });
    expect(reply.body).toContain("still marked as a draft");
    expect(reply.statusCode).not.toBe(201);
  });
});
