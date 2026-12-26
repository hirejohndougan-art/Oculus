// Publishing on a set date and time (T-207m, D-1081): set on the
// organization's clocks after every check has passed, kept by the background
// job with every check again, as whoever set it; and every way it must not
// publish: a draft changed since, a person who may no longer, a date taken
// away, two runs at once. Everything is invented.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import type { UserId } from "@oculus/core";
import { grant } from "../../service/src/people.fixtures.js";
import { makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { publishWhatIsDue } from "./publish-dates.js";
import { actorOf, ok } from "./staff-api.fixtures.js";

let h: ExhibitHosts;
let manager: UserId;
const logged: unknown[] = [];
beforeAll(async () => {
  h = await makeExhibitHosts();
  await h.w.db.execute(sql`
    UPDATE public.organizations SET time_zone = 'America/Chicago' WHERE id = ${h.w.a}::uuid`);
  manager = h.w.manager;
}, 120_000);
afterAll(() => h.close());

const as = (user: UserId) => ({ organizationId: h.w.a, actor: actorOf(user) });
const text = (words: string) => [{ type: "text", paragraphs: [words] }];
const pass = (env: Record<string, string> = {}) =>
  publishWhatIsDue({ db: h.w.db, service: h.w.service, env, log: (r) => logged.push(r) });
const exhibit = (name: string) => {
  const at = `/exhibits/${name.toLowerCase()}`;
  return h.exhibit(
    h.w.a1,
    name,
    [
      h.page(at, name, text(`About ${name}.`)),
      h.page(`${at}/one`, `${name} one`, text("First words.")),
    ],
    { publish: false },
  );
};
const seen = async (address: string) => (await h.get("a1", address)).statusCode === 200;
const at = (owner: string) =>
  owner === h.w.a1
    ? `/api/sites/${owner}/publish-date`
    : `/api/sites/${h.w.a1}/exhibits/${owner}/publish-date`;
const tagOf = async (owner: string) =>
  owner === h.w.a1
    ? ok(await h.w.service.readSiteDesign(as(h.w.root), h.w.a1)).tag
    : ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, owner)).tag;
const put = async (owner: string, body: object, user = manager, tag?: string) =>
  h.staff(user, "PUT", at(owner), body, { "if-match": `"${tag ?? (await tagOf(owner))}"` });
const read = async (owner: string) =>
  (await h.staff(manager, "GET", at(owner))).json<{
    timeZone: string;
    now: string;
    date: { state: string; local: string; changedSince: boolean; reason?: string } | null;
  }>();
/** A minute of the organization's clocks, days from now. */
const inDays = async (owner: string, days: number) => {
  const { now } = await read(owner);
  return new Date(Date.parse(`${now}:00Z`) + days * 86_400_000).toISOString().slice(0, 16);
};
/** Sets the date for tomorrow, then lets it have come: the same row, some minutes ago. */
const come = async (owner: string, options: { body?: object; minutes?: number } = {}) => {
  const set = await put(owner, { at: await inDays(owner, 1), ...options.body });
  expect(set.statusCode, set.body).toBe(200);
  await h.w.db.transaction(async (tx) => {
    const [row] = await tx.rows<{ id: string }>(sql`
      UPDATE public.site_publish_dates SET state = 'cancelled', ended_at = now()
      WHERE owner_id = ${owner}::uuid AND state = 'waiting' RETURNING id`);
    await tx.execute(sql`
      INSERT INTO public.site_publish_dates
        (organization_id, site_id, id, owner_id, publish_at, tag, confirmed, set_by, set_at)
      SELECT organization_id, site_id, gen_random_uuid(), owner_id,
             now() - make_interval(mins => ${options.minutes ?? 1}::integer),
             tag, confirmed, set_by, set_at
      FROM public.site_publish_dates WHERE id = ${row?.id ?? ""}::uuid`);
  });
};
const bell = async (user = manager) =>
  ok(await h.w.service.listNotifications(as(user), {}))
    .notifications.filter((n) => n.kind.endsWith("published_on_date"))
    .map((n) => [n.kind, n.detail, n.name]);
const change = async (id: string, words: string) => {
  const { exhibit: now } = ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, id));
  const pageId = now.pageIds[0] ?? "";
  const part = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, pageId));
  const { title, address } = part.document as { title: string; address: string };
  ok(
    await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
      pages: [{ id: pageId, title, address, blocks: text(words) }],
      versions: { [pageId]: part.version },
    }),
  );
};

describe("publishing on a set date (T-207m)", () => {
  it("is set on the organization's clocks, and publishes nothing before its time", async () => {
    const id = await exhibit("Harbors");
    expect((await read(id)).date).toBeNull();
    const when = `${String(new Date().getUTCFullYear() + 1)}-01-05T09:00`;
    const near = (await inDays(id, 200)) > when ? when : await inDays(id, 30);
    const set = await put(id, { at: near });
    expect(set.statusCode, set.body).toBe(200);
    expect(set.json()).toMatchObject({
      timeZone: "America/Chicago",
      date: { state: "waiting", local: near, changedSince: false },
    });
    const [row] = await h.w.db.rows<{ local: string }>(sql`
      SELECT to_char(publish_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD"T"HH24:MI') AS local
      FROM public.site_publish_dates WHERE owner_id = ${id}::uuid`);
    expect(row?.local).toBe(near);
    // Trying the publish, to check it, left nothing public.
    expect(await seen("/exhibits/harbors")).toBe(false);
    expect(await pass()).toBe(0);
    expect(await seen("/exhibits/harbors")).toBe(false);
    expect(await bell()).toEqual([]);

    // Not a time, one gone by, or one too far off.
    for (const bad of ["", "tomorrow", "2027-02-30T09:00", "2027-01-05 09:00", 5, null, undefined])
      expect((await put(id, { at: bad })).statusCode).toBeGreaterThanOrEqual(400);
    for (const days of [-1, 0, 367])
      expect((await put(id, { at: await inDays(id, days) })).body).toContain("still to come");
    // What was set stands.
    expect((await read(id)).date?.local).toBe(near);

    const gone = await h.staff(manager, "DELETE", at(id));
    expect(gone.json()).toMatchObject({ date: null });
    expect(
      await h.w.db.rows(sql`
      SELECT state FROM public.site_publish_dates
      WHERE owner_id = ${id}::uuid AND state IN ('waiting', 'failed')`),
    ).toEqual([]);
  });

  it("publishes that exhibit and nothing else when it comes, says so, and clears the web server's copies", async () => {
    const [due, other] = [await exhibit("Ferries"), await exhibit("Wharves")];
    await come(due);
    const web = mkdtempSync(join(tmpdir(), "oculus-t207m-"));
    const card = join(web, "oculus-cache", "archives", "card");
    mkdirSync(card, { recursive: true });
    writeFileSync(join(card, "a.png"), "x");
    try {
      // Two runs at once publish it once.
      const env = { OCULUS_WEB_DIR: web };
      const done = await Promise.all([pass(env), pass(env)]);
      expect(done.reduce((a, b) => a + b, 0)).toBe(1);
      expect(existsSync(card)).toBe(false);
    } finally {
      rmSync(web, { recursive: true, force: true });
    }
    expect(await seen("/exhibits/ferries")).toBe(true);
    expect(await seen("/exhibits/ferries/one")).toBe(true);
    expect(await seen("/exhibits/wharves")).toBe(false);
    expect((await read(due)).date).toBeNull();
    expect(await bell()).toEqual([["published_on_date", "exhibit_published", "Ferries"]]);
    const log = await h.w.db.rows(sql`
      SELECT action, actor_id::text AS by FROM public.site_design_publications
      WHERE exhibit_id = ${due}::uuid`);
    expect(log).toEqual([{ action: "published", by: manager }]);
    expect(await pass()).toBe(0);
    expect(other).toBeTruthy();
  });

  it("never publishes a draft changed since the date was set, and says so before and after", async () => {
    const id = await exhibit("Lanterns");
    expect((await put(id, { at: await inDays(id, 1) })).statusCode).toBe(200);
    await change(id, "Changed by someone else.");
    expect((await read(id)).date).toMatchObject({ state: "waiting", changedSince: true });
    expect(await bell()).toContainEqual(["not_published_on_date", "exhibit_changed", "Lanterns"]);
    // Set again, it is for the draft as it is now.
    expect((await put(id, { at: await inDays(id, 1) })).statusCode).toBe(200);
    expect((await read(id)).date?.changedSince).toBe(false);
    expect((await bell()).map(([, , name]) => name)).not.toContain("Lanterns");

    await come(id);
    await change(id, "Changed at the last moment.");
    expect(await pass()).toBe(0);
    expect(await seen("/exhibits/lanterns")).toBe(false);
    const { date } = await read(id);
    expect(date?.state).toBe("failed");
    expect(date?.reason).toContain("changed after the date was set");
    expect(await bell()).toContainEqual(["not_published_on_date", "exhibit_failed", "Lanterns"]);
    // It isn't tried again; published by hand, there is nothing more to say.
    expect(await pass()).toBe(0);
    ok(await h.w.service.publishSiteExhibit(as(manager), h.w.a1, id));
    expect((await read(id)).date).toBeNull();
    expect((await bell()).map(([, , name]) => name)).not.toContain("Lanterns");
  });

  it("goes through every check as it is set, and again when it comes", async () => {
    const id = await exhibit("Bridges");
    const { exhibit: now } = ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, id));
    const cover = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, now.coverPageId));
    const { title, address } = cover.document as { title: string; address: string };
    const save = async (page: object) => {
      const { version } = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, now.coverPageId));
      ok(
        await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
          pages: [{ id: now.coverPageId, title, address, ...page }],
          versions: { [now.coverPageId]: version },
        }),
      );
    };
    await save({ blocks: [], draft: true });
    const waits = await put(id, { at: await inDays(id, 1) });
    expect(waits.body).toContain("still marked as a draft");
    expect((await read(id)).date).toBeNull();

    // A warning is shown first, then accepted, and holds when the date comes.
    await save({ blocks: [{ type: "heading", level: 3, text: "Too deep" }, ...text("Words.")] });
    const asked = await put(id, { at: await inDays(id, 1) });
    expect(asked.statusCode, asked.body).not.toBe(200);
    const { issues } = asked.json<{ issues: { path: string[] }[] }>();
    const confirm = issues.map(({ path: [, code, key] }) => ({ code, key }));
    expect(confirm.length).toBeGreaterThan(0);
    expect((await read(id)).date).toBeNull();
    await come(id, { body: { confirm } });

    expect(await pass()).toBe(1);
    expect(await seen("/exhibits/bridges")).toBe(true);
  });

  it("isn't kept when a check no longer passes", async () => {
    const id = await exhibit("Canals");
    ok(await h.w.service.publishSiteExhibit(as(h.w.root), h.w.a1, id));
    // Its draft swaps a page for another; the site's menu comes to link to the one it takes off.
    const { exhibit: now } = ok(await h.w.service.readSiteExhibit(as(h.w.root), h.w.a1, id));
    const [first = ""] = now.pageIds;
    const extra = h.page("/exhibits/canals/two", "Canals two", text("More."));
    const { version } = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, id));
    ok(
      await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
        pages: [extra],
        exhibits: [
          {
            ...now,
            pageIds: [extra.id],
            menu: (now.menu ?? []).filter((m) => !JSON.stringify(m).includes(first)),
          },
        ],
        remove: [first],
        versions: {
          [extra.id]: 0,
          [id]: version,
          [first]: ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, first)).version,
        },
      }),
    );
    await come(id);
    const design = ok(await h.w.service.readSiteDesign(as(h.w.root), h.w.a1));
    ok(
      await h.w.service.saveSiteMenusDraft(
        as(h.w.root),
        h.w.a1,
        {
          main: [{ label: "Canals", link: { type: "page", pageId: now.coverPageId } }],
          footer: [],
        },
        { expectedVersion: design.menus?.version ?? 0 },
      ),
    );
    ok(await h.w.service.publishSiteDesign(as(h.w.root), h.w.a1));
    // Straight in the live menu, as an older Oculus could have left it.
    await h.w.db.execute(sql`
      UPDATE public.site_menus SET menus = jsonb_set(menus, '{main,0,link,pageId}',
        to_jsonb(${first}::text)), version = version + 1,
        changed_at = clock_timestamp()
      WHERE site_id = ${h.w.a1}::uuid`);
    expect(await pass()).toBe(0);
    const { date } = await read(id);
    expect(date?.state).toBe("failed");
    expect(date?.reason).toContain("menus, header or footer still link to a page");
    expect(await seen("/exhibits/canals/one")).toBe(true);
  });

  it("publishes as whoever set it, and not once they no longer may", async () => {
    const id = await exhibit("Mills");
    const leaving = await h.w.member(h.w.a, "Leaving");
    await grant(h.w.service, h.w.root, h.w.a, {
      userId: leaving,
      role: "site_manager",
      siteId: h.w.a1,
    });
    const set = await put(id, { at: await inDays(id, 1) }, leaving);
    expect(set.statusCode, set.body).toBe(200);
    await h.w.db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE public.site_publish_dates SET state = 'cancelled', ended_at = now()
        WHERE owner_id = ${id}::uuid AND state = 'waiting'`);
      await tx.execute(sql`
        INSERT INTO public.site_publish_dates
          (organization_id, site_id, id, owner_id, publish_at, tag, confirmed, set_by, set_at)
        SELECT organization_id, site_id, gen_random_uuid(), owner_id, now() - interval '1 minute',
               tag, confirmed, set_by, set_at
        FROM public.site_publish_dates WHERE owner_id = ${id}::uuid LIMIT 1`);
      await tx.execute(sql`
        UPDATE public.users SET disabled_at = now() WHERE id = ${leaving}::uuid`);
    });
    expect(await pass()).toBe(0);
    expect(await seen("/exhibits/mills")).toBe(false);
    expect((await read(id)).date?.reason).toContain("can no longer publish");
  });

  it("is forgotten when a person publishes, takes down or throws away what it was for", async () => {
    const id = await exhibit("Quays");
    const service = h.w.service;
    const set = async () => {
      expect((await put(id, { at: await inDays(id, 1) })).statusCode).toBe(200);
    };
    await set();
    ok(await service.publishSiteExhibit(as(manager), h.w.a1, id));
    expect((await read(id)).date).toBeNull();
    await change(id, "New words.");
    await set();
    ok(await service.discardSiteExhibitDraft(as(manager), h.w.a1, id));
    expect((await read(id)).date).toBeNull();
    // With nothing to publish, none can be set.
    expect((await put(id, { at: await inDays(id, 1) })).body).toContain("no changes to publish");
    await change(id, "Newer words.");
    await set();
    ok(await service.unpublishSiteExhibit(as(manager), h.w.a1, id));
    expect((await read(id)).date).toBeNull();
    expect(await pass()).toBe(0);
  });

  it("publishes the site's own pages too, and no exhibit's", async () => {
    const id = await exhibit("Piers");
    const page = h.page("/hours", "Hours", text("Open on Saturdays."));
    ok(
      await h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
        pages: [page],
        versions: { [page.id]: 0 },
      }),
    );
    await come(h.w.a1);
    expect(await seen("/hours")).toBe(false);
    expect(await pass()).toBe(1);
    expect(await seen("/hours")).toBe(true);
    expect(await seen("/exhibits/piers")).toBe(false);
    expect((await bell()).map(([kind, detail]) => [kind, detail])).toContainEqual([
      "published_on_date",
      "site_published",
    ]);
    // Changed after it was set again: said, and not published.
    const { version } = ok(await h.w.service.readSitePage(as(h.w.root), h.w.a1, page.id));
    const save = (words: string, from: number) =>
      h.w.service.saveSitePageChanges(as(h.w.root), h.w.a1, {
        pages: [{ ...page, blocks: text(words) }],
        versions: { [page.id]: from },
      });
    ok(await save("Open on Sundays.", version));
    await come(h.w.a1);
    ok(await save("Closed.", version + 1));
    expect((await read(h.w.a1)).date?.changedSince).toBe(true);
    expect(await pass()).toBe(0);
    expect((await h.get("a1", "/hours")).body).toContain("Open on Saturdays.");
    ok(await h.w.service.discardSiteDesignDraft(as(h.w.root), h.w.a1));
    expect((await read(h.w.a1)).date).toBeNull();
    expect(id).toBeTruthy();
  });

  it("stands when an update puts the unchanged draft in the page builder's format", async () => {
    const { moveSitesToBlueprint } = await import("@oculus/service/blueprint-move");
    const older = async () => {
      // A live page in the older format is what has a site moved.
      const name = `older-${randomUUID().slice(0, 8)}`;
      const page = h.page(`/${name}`, name, text("As it was."));
      await h.pages(h.w.a1, [page]);
    };
    const move = async () => {
      const problems: unknown[] = [];
      expect(await moveSitesToBlueprint(h.w.db, (e) => problems.push(e))).toBeGreaterThan(0);
      expect(problems).toEqual([]);
    };
    const kept = await exhibit("Trawlers");
    const edited = await exhibit("Jetties");
    await older();
    await come(kept);
    await come(edited);
    await change(edited, "Changed since.");
    const before = await tagOf(kept);
    await move();
    expect(await tagOf(kept)).not.toBe(before);
    expect((await read(kept)).date).toMatchObject({ state: "waiting", changedSince: false });
    expect((await read(edited)).date).toMatchObject({ state: "waiting", changedSince: true });
    expect(await pass()).toBe(1);
    expect(await seen("/exhibits/trawlers")).toBe(true);
    // One somebody did change still waits for a person to look at it.
    expect(await seen("/exhibits/jetties")).toBe(false);
    expect((await read(edited)).date?.state).toBe("failed");

    // The move made while a run was already on its way with the date as it was.
    const during = await exhibit("Breakwaters");
    await older();
    await come(during);
    let moved = false;
    const service = {
      publishOnDate: async (date: Parameters<typeof h.w.service.publishOnDate>[0]) => {
        if (!moved) await move();
        moved = true;
        return h.w.service.publishOnDate(date);
      },
    };
    expect(await publishWhatIsDue({ db: h.w.db, service, env: {}, log: () => undefined })).toBe(1);
    expect(await seen("/exhibits/breakwaters")).toBe(true);
  });

  it("is kept by a server's own background job", async () => {
    const id = await exhibit("Beacons");
    await come(id);
    const server = await h.another();
    try {
      await expect.poll(() => seen("/exhibits/beacons"), { timeout: 10_000 }).toBe(true);
    } finally {
      await server.close();
    }
  });

  it("is a site manager's to set, see and take away, and names the draft it is for", async () => {
    const id = await exhibit("Docks");
    const editor = await h.w.member(h.w.a, "Volunteer");
    await h.staff(h.w.root, "POST", `/api/sites/${h.w.a1}/exhibits/${id}/editors`, {
      userId: editor,
    });
    const tag = await tagOf(id);
    const when = await inDays(id, 1);
    for (const owner of [id, h.w.a1]) {
      for (const who of [editor, h.w.cataloger, h.w.reader, h.w.other]) {
        expect((await put(owner, { at: when }, who, tag)).statusCode).toBeGreaterThanOrEqual(400);
        for (const method of ["GET", "DELETE"] as const) {
          expect((await h.staff(who, method, at(owner))).statusCode).toBeGreaterThanOrEqual(400);
        }
      }
    }
    expect((await read(id)).date).toBeNull();
    // Without the draft's tag, or with another's, nothing is set.
    expect((await h.staff(manager, "PUT", at(id), { at: when })).statusCode).toBeGreaterThanOrEqual(
      400,
    );
    expect((await put(id, { at: when }, manager, "d-exhibit.1")).statusCode).toBe(412);
    for (const extra of ["trial", "dateId", "how"])
      expect((await put(id, { at: when, [extra]: true })).statusCode).toBeGreaterThanOrEqual(400);
    // A date that hasn't come can't be used to publish early.
    expect((await put(id, { at: when })).statusCode).toBe(200);
    const [row] = await h.w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.site_publish_dates
      WHERE owner_id = ${id}::uuid AND state = 'waiting'`);
    const early = await h.w.service.publishOnDate({
      id: row?.id ?? "",
      organizationId: h.w.a,
      siteId: h.w.a1,
      owner: id,
      tag,
      confirmed: [],
      by: manager,
      late: false,
    });
    expect(early.ok).toBe(false);
    expect(await seen("/exhibits/docks")).toBe(false);
    expect((await read(id)).date?.state).toBe("waiting");
    expect(logged).toEqual([]);
  });
});
