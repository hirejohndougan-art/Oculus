// The second safety check of saved copies of public pages (S-1004, D-983;
// chat C9, 2026-12-26): each test tries to make a saved page show what Oculus
// itself no longer would, through index.php, a real Oculus kept running and a
// real database. Every value is invented.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import { publishWhatIsDue } from "./publish-dates.js";
import {
  hasPhpCurl,
  listOnBrowse,
  makeSavedFront,
  type SavedFront,
} from "./saved-front.fixtures.js";
import { atLocalHour, makeObject, ok, publishAs } from "./staff-api.fixtures.js";
import { clearCardCopies } from "./static-cache.js";

const TITLE = "An invented lantern of the check";
const OPEN = "/archives/exhibits/open";

let f: SavedFront;
let lamp = "";
let exhibit = "";
let secret = "";

const RECORD = () => `/archives/records/${lamp}`;

/** Saves the address's page and says it is now answered from the copy. */
async function save(uri: string, headers: Record<string, string> = {}): Promise<string> {
  const first = await f.ask(uri, headers);
  expect([uri, first.status]).toEqual([uri, 200]);
  const next = await f.ask(uri, headers);
  expect([uri, next.saved]).toEqual([uri, true]);
  return next.body;
}
const saved = async (uri: string, headers: Record<string, string> = {}) => {
  await f.ask(uri, headers);
  return (await f.ask(uri, headers)).saved;
};
/** A change's answer, which must have worked. */
async function change(...asked: Parameters<SavedFront["staff"]>) {
  const done = await f.staff(...asked);
  expect([asked[1], asked[2], done.status < 300 ? "ok" : done.body]).toEqual([
    asked[1],
    asked[2],
    "ok",
  ]);
  return done;
}
const versionOf = async (id: string) => {
  const [row] = await f.w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
  );
  return { "if-match": `"v${String(row?.version)}"` };
};
const tagOf = async (id: string) => ({
  "if-match": `"${ok(await f.w.service.readSiteExhibit(f.as, f.w.a1, id)).tag}"`,
});
const page = (address: string, title: string, blocks: readonly object[] = []) => ({
  id: randomUUID(),
  title,
  address,
  blocks,
});
async function addExhibit(title: string, pages: ReturnType<typeof page>[], publish: boolean) {
  const id = randomUUID();
  const made = { id, title, coverPageId: pages[0]?.id, pageIds: pages.slice(1).map((p) => p.id) };
  ok(
    await f.w.service.saveSitePageChanges(f.as, f.w.a1, {
      pages,
      exhibits: [made],
      versions: Object.fromEntries([...pages, made].map((p) => [p.id, 0])),
    }),
  );
  if (publish) ok(await f.w.service.publishSiteExhibit(f.as, f.w.a1, id));
  return id;
}

describe.skipIf(!hasPhpCurl())("saved pages, tried hard (S-1004's second check)", () => {
  beforeAll(async () => {
    f = await makeSavedFront({ env: { OCULUS_PUBLIC_DRAFT_LANGUAGES: "on" } });
    lamp = (await makeObject(f.w, f.w.a, f.w.a1, TITLE)).id;
    await publishAs(f.w, f.w.a, lamp);
    await listOnBrowse(f, [lamp]);
    exhibit = await addExhibit(
      "Open railroads",
      [
        page("/exhibits/open", "Open railroads", [
          { type: "text", paragraphs: ["An invented depot."] },
          { type: "featured", recordId: lamp, description: "An invented lamp" },
        ]),
        page("/exhibits/open/depot", "The depot"),
        page("/exhibits/open/ask", "Ask us", [{ type: "form", kind: "contact" }]),
      ],
      true,
    );
    const hidden = await addExhibit(
      "Hidden one",
      [page("/exhibits/hidden", "Hidden one"), page("/exhibits/hidden/one", "Within")],
      false,
    );
    const made = await change(f.w.root, "POST", `/api/sites/${f.w.a1}/exhibits/${hidden}/preview`, {
      days: 7,
    });
    secret = (JSON.parse(made.body) as { path: string }).path;
  }, 180_000);
  afterAll(async () => {
    await f.close();
  });
  beforeEach(() => {
    clearCardCopies(f.web);
    f.asked();
  });

  it("a record withdrawn, published, put under a protocol or deleted is gone from every copy at once", async () => {
    const everywhere = [RECORD(), "/archives/browse", OPEN, "/library/"];
    const seen = async () => {
      for (const uri of everywhere) await save(uri);
      expect(await save(RECORD())).toContain(TITLE);
      expect(await save("/archives/browse")).toContain(TITLE);
    };
    const gone = async () => {
      for (const uri of everywhere) {
        const now = await f.ask(uri);
        expect([uri, now.saved, now.body.includes(TITLE)]).toEqual([uri, false, false]);
      }
      expect((await f.ask(RECORD())).status).toBe(404);
      expect((await f.ask(RECORD())).saved).toBe(false);
    };
    await seen();
    await change(
      f.w.root,
      "POST",
      `/api/records/${lamp}/withdraw`,
      { reason: "Checked." },
      await versionOf(lamp),
    );
    await gone();
    await change(f.w.root, "POST", `/api/records/${lamp}/publish`, {}, await versionOf(lamp));
    await listOnBrowse(f, [lamp]);
    await seen();
    // Kept to one group of visitors.
    const at = `/api/sites/${f.w.a1}`;
    const groups = JSON.parse(
      (
        await change(f.w.root, "POST", `${at}/visitor-groups`, {
          name: "Elders",
          kind: "community",
        })
      ).body,
    ) as { groups: { id: string }[] };
    const made = JSON.parse(
      (
        await change(f.w.root, "POST", `${at}/cultural-protocols`, {
          name: "Elders only",
          access: "strict",
          groupIds: [groups.groups[0]?.id],
        })
      ).body,
    ) as { protocols: { id: string }[] };
    await seen();
    const put = `/api/records/${lamp}/cultural-protocol`;
    await change(f.w.root, "PUT", put, { protocolId: made.protocols[0]?.id });
    await gone();
    await change(f.w.root, "PUT", put, { protocolId: null });
    await listOnBrowse(f, [lamp]);
    await seen();
    // Deleted: another record, so the rest of the tests keep this one.
    const other = (await makeObject(f.w, f.w.a, f.w.a1, "An invented lost trunk")).id;
    await publishAs(f.w, f.w.a, other);
    await save(`/archives/records/${other}`);
    await change(
      f.w.root,
      "POST",
      `/api/records/${other}/withdraw`,
      { reason: "x" },
      await versionOf(other),
    );
    await change(
      f.w.root,
      "DELETE",
      `/api/records/${other}`,
      { reason: "Checked." },
      await versionOf(other),
    );
    expect(await f.ask(`/archives/records/${other}`)).toMatchObject({ status: 404, saved: false });
  });

  it("a site closed, or given a password, shows none of its pages; each new password clears again", async () => {
    const access = `/api/sites/${f.w.a1}/public-access`;
    const uris = ["/archives/", "/archives/browse", RECORD(), OPEN];
    const set = async (to: string) => {
      const now = await f.staff(f.w.root, "GET", access);
      const etag = now.headers.get("etag");
      await change(
        f.w.root,
        "PUT",
        access,
        { access: to },
        etag === null ? { "if-none-match": "*" } : { "if-match": etag },
      );
    };
    const closed = async (status: number) => {
      for (let round = 0; round < 2; round++) {
        for (const uri of uris) {
          const now = await f.ask(uri);
          expect([uri, now.status, now.saved, now.body.includes(TITLE)]).toEqual([
            uri,
            status,
            false,
            false,
          ]);
        }
      }
      expect(f.pages()).toEqual([]);
    };
    for (const uri of uris) await save(uri);
    await set("restricted");
    await closed((await f.ask("/archives/")).status);
    await change(f.w.root, "PUT", `/api/sites/${f.w.a1}/password`, {
      password: "an invented lantern pass phrase",
    });
    await set("password");
    await closed((await f.ask("/archives/")).status);
    // Another site of the same address keeps its own.
    await save("/library/");
    await change(f.w.root, "PUT", `/api/sites/${f.w.a1}/password`, {
      password: "another invented lantern phrase",
    });
    expect(f.pages("library")).toEqual([]);
    await closed((await f.ask("/archives/")).status);
    await set("open");
    for (const uri of uris) await save(uri);
  });

  it("an exhibit taken down is gone at once, and stays gone", async () => {
    // The look is read again for a page that may be saved: Oculus kept
    // running holds it a moment, and a copy would hold it for an hour.
    await f.ask(OPEN, { cookie: "__Host-oculus_language-archives=en" });
    for (const uri of [OPEN, `${OPEN}/depot`, "/archives/exhibits"]) await save(uri);
    const at = `/api/sites/${f.w.a1}/exhibits/${exhibit}`;
    await change(f.w.root, "POST", `${at}/unpublish`, {}, await tagOf(exhibit));
    for (const uri of [OPEN, `${OPEN}/depot`]) {
      expect(await f.ask(uri)).toMatchObject({ status: 404, saved: false });
    }
    expect((await f.ask("/archives/exhibits")).body).not.toContain("Open railroads");
    ok(await f.w.service.publishSiteExhibit(f.as, f.w.a1, exhibit));
    clearCardCopies(f.web);
  });

  it("a page drawn from what a server kept running still remembers isn't saved", async () => {
    // Read once, so it is remembered (two seconds, S-113).
    await f.ask("/archives/browse", { cookie: "__Host-oculus_language-archives=en" });
    const draft = ok(await f.w.service.readSiteDesignDraft(f.as, f.w.a1));
    const named = await f.w.db.rows<{ name: string }>(
      sql`SELECT name FROM public.sites WHERE id = ${f.w.a1}::uuid`,
    );
    expect(draft).toBeDefined();
    // A change by another process (the cron run, a command), which clears the copies as it ends.
    await f.w.db.execute(
      sql`UPDATE public.sites SET name = 'Renamed since' WHERE id = ${f.w.a1}::uuid`,
    );
    clearCardCopies(f.web);
    await f.ask("/archives/browse");
    const again = await f.ask("/archives/browse");
    expect([again.saved, again.body.includes("Renamed since")]).toEqual([true, true]);
    await f.w.db.execute(
      sql`UPDATE public.sites SET name = ${named[0]?.name ?? ""} WHERE id = ${f.w.a1}::uuid`,
    );
  });

  it("a change made while a page is drawn leaves no copy, whoever makes it", async () => {
    f.during(RECORD(), async () => {
      await change(
        f.w.root,
        "POST",
        `/api/records/${lamp}/withdraw`,
        { reason: "Meanwhile." },
        await versionOf(lamp),
      );
    });
    expect((await f.ask(RECORD())).body).toContain(TITLE);
    expect(f.pages()).toEqual([]);
    expect(await f.ask(RECORD())).toMatchObject({ status: 404, saved: false });
    await change(f.w.root, "POST", `/api/records/${lamp}/publish`, {}, await versionOf(lamp));
    // The background job, which index.php never sees.
    f.during(RECORD(), () => {
      clearCardCopies(f.web);
      return Promise.resolve();
    });
    await f.ask(RECORD());
    expect(f.pages()).toEqual([]);
  });

  it("a copy from before a change is refused even where it was left behind", async () => {
    // As if index.php was stopped between writing it and looking again.
    await save(RECORD());
    const [name = ""] = f.pages();
    const file = join(f.web, "oculus-cache", "archives", "card", "page", name);
    const text = readFileSync(file, "utf8");
    clearCardCopies(f.web);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, text);
    expect((await f.ask(RECORD())).saved).toBe(false);
  });

  it("what is published by its date clears the copies, though nobody asked", async () => {
    ok(await f.w.service.unpublishSiteExhibit(f.as, f.w.a1, exhibit));
    const at = `/api/sites/${f.w.a1}/exhibits/${exhibit}`;
    await change(
      f.w.root,
      "PUT",
      `${at}/publish-date`,
      { at: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16) },
      await tagOf(exhibit),
    );
    // Its time has come.
    await f.w.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE public.site_publish_dates SET state = 'cancelled', ended_at = now()
        WHERE owner_id = ${exhibit}::uuid AND state = 'waiting'`);
      await tx.execute(sql`
        INSERT INTO public.site_publish_dates
          (organization_id, site_id, id, owner_id, publish_at, tag, confirmed, set_by, set_at)
        SELECT organization_id, site_id, gen_random_uuid(), owner_id, now() - interval '1 minute',
               tag, confirmed, set_by, set_at
        FROM public.site_publish_dates WHERE owner_id = ${exhibit}::uuid`);
    });
    await save("/archives/browse");
    const done = await publishWhatIsDue({
      db: f.w.db,
      service: f.w.service,
      env: f.env,
      log: () => undefined,
    });
    expect([done, f.pages()]).toEqual([1, []]);
    expect((await f.ask(OPEN)).status).toBe(200);
  });

  it("no preview link, touch screen, search, form, download or staff page is ever saved", async () => {
    const [file] = await f.w.db.rows<{ id: string }>(sql`SELECT gen_random_uuid()::text AS id`);
    for (const uri of [
      `/archives${secret}`,
      `/archives${secret}/one`,
      `${OPEN}/touch`,
      `${OPEN}/touch/depot`,
      `${OPEN}/touch/items/${lamp}`,
      "/archives/search",
      "/archives/search?q=lantern",
      "/archives/deed-of-gift/link",
      `${OPEN}/ask`,
      `/archives/records/${lamp}/files/${file?.id ?? ""}`,
      "/archives/site/account",
      "/archives/site/unlock",
      "/archives/sitemap.xml",
      "/sign-in",
      `/sites/${f.w.a1}/home`,
      `/records/${lamp}`,
      `/api/records/${lamp}`,
      `/archives/api/public/records/${lamp}`,
    ]) {
      expect([uri, await saved(uri)]).toEqual([uri, false]);
    }
    expect(f.pages()).toEqual([]);
  });

  it("someone signed in, with the edit bar or a language chosen, never gets one, makes one or changes one", async () => {
    const plain = await save(RECORD());
    const mine = await f.staff(f.w.root, "GET", RECORD(), undefined, { accept: "text/html" });
    expect([mine.saved, mine.body.includes("editor-bar")]).toEqual([false, true]);
    expect(await save(RECORD())).toBe(plain);
    clearCardCopies(f.web);
    await f.staff(f.w.root, "GET", RECORD(), undefined, { accept: "text/html" });
    for (const name of [
      "visitor",
      "visitor_session",
      "visitor_code",
      "visitor_provider",
      "editor",
      "popups",
      "search_view",
      "language",
    ]) {
      await f.ask(RECORD(), { cookie: `__Host-oculus_${name}-archives=abc` });
      await f.ask(RECORD(), { cookie: `a=b; __Host-oculus_${name}=abc` });
    }
    expect(f.pages()).toEqual([]);
    expect(plain).not.toContain("editor-bar");
  });

  it("each visitor gets a page in a language they read, never the last visitor's", async () => {
    const spanish = { "accept-language": "es-MX,es;q=0.9" };
    const english = { "accept-language": "en-US,en;q=0.9" };
    const lang = (body: string) => /<html\s+lang="([\w-]+)"/.exec(body)?.[1];
    // One language: one copy for everyone.
    expect(lang(await save("/archives/browse", spanish))).toBe("en");
    expect((await f.ask("/archives/browse", english)).saved).toBe(true);
    ok(
      await f.w.service.saveSiteLanguages(
        f.as,
        f.w.a1,
        { offered: ["en", "es"], default: "en" },
        { expectedVersion: 0 },
      ),
    );
    clearCardCopies(f.web);
    await new Promise((r) => setTimeout(r, 2100));
    const theirs = lang((await f.ask("/archives/browse", spanish)).body);
    expect(theirs).toBe("es");
    expect(lang((await f.ask("/archives/browse", english)).body)).toBe("en");
    expect(lang((await f.ask("/archives/browse")).body)).toBe("en");
    // Each has copies of its own from then on.
    expect(lang(await save("/archives/browse", spanish))).toBe("es");
    expect(lang(await save("/archives/browse", english))).toBe("en");
    expect(lang(await save("/archives/browse"))).toBe("en");
    // One copy in each, however a browser asks: nobody can make them without end (S-1422).
    const copies = () => f.pages().filter((name) => name.endsWith(".json")).length;
    expect(copies()).toBe(2);
    for (const [asked, shown] of [
      ["es", "es"],
      ["ES-ar;q=0.7, en;q=0.3", "es"],
      ["en;q=0.3,es-419;q=0.7", "es"],
      ["en;q=0.7,es;q=0.7", "en"],
      ["fr-CA,fr;q=0.9,es;q=0.1", "es"],
      ["es;q=0,en;q=0.1", "en"],
      ["es;q=2,en;q=0.1", "en"],
      ["zz, es_MX", "es"],
      ["*", "en"],
      ["fr", "en"],
      [`${"x".repeat(1200)},es`, "en"],
      ...Array.from({ length: 6 }, (_, i) => [`x${String.fromCharCode(97 + i)}-made`, "en"]),
    ] as const) {
      const drawn = await f.ask("/archives/browse", { "accept-language": asked ?? "" });
      expect([asked, drawn.saved, lang(drawn.body)]).toEqual([asked, true, shown]);
    }
    expect(copies()).toBe(2);
    // The same choice Oculus makes for itself: a copy is never another language's.
    clearCardCopies(f.web);
    expect(lang((await f.ask("/archives/browse", { "accept-language": "fr,es-MX" })).body)).toBe(
      "es",
    );
    expect(lang((await f.ask("/archives/browse", spanish)).body)).toBe("es");
    // A language taken off since is never read from what was offered before.
    const version = ok(await f.w.service.readSiteLanguages(f.as, f.w.a1)).version;
    ok(
      await f.w.service.saveSiteLanguages(
        f.as,
        f.w.a1,
        { offered: ["en"], default: "en" },
        { expectedVersion: version },
      ),
    );
    clearCardCopies(f.web);
    await new Promise((r) => setTimeout(r, 2100));
    expect(lang(await save("/archives/browse", spanish))).toBe("en");
  });

  it("no copy outlives the day, when an item's season may end", async () => {
    // Late in the evening: less is left of the day than a record's copy lasts.
    await atLocalHour(f.w.db, f.w.a, 21);
    await save(RECORD());
    const [name = ""] = f.pages();
    const { until } = JSON.parse(
      readFileSync(join(f.web, "oculus-cache", "archives", "card", "page", name), "utf8"),
    ) as { until: number };
    const [row] = await f.w.db.rows<{ midnight: number }>(sql`
      SELECT extract(epoch FROM ((now() AT TIME ZONE o.time_zone)::date + 1)::timestamp
                                AT TIME ZONE o.time_zone)::int AS midnight
      FROM public.organizations o WHERE o.id = ${f.w.a}::uuid`);
    expect(until).toBeLessThanOrEqual(row?.midnight ?? 0);
    expect(until).toBeGreaterThan(Date.now() / 1000 + 3600);
    await atLocalHour(f.w.db, f.w.a, 9);
  });

  it("counts a visit to a copy as it counts its own", async () => {
    rmSync(join(f.web, "..", "..", "..", ".oculus-saved-visits"), { force: true });
    await save(RECORD());
    const lines = readFileSync(join(f.web, "..", "..", "..", ".oculus-saved-visits"), "utf8");
    expect(lines.trim().split("\n")).toHaveLength(1);
    expect(lines).toContain(`"kind":"view","subject":"${lamp}"`);
  });
});
