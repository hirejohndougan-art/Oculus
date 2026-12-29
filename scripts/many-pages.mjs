// What a site of very many pages costs a shared host (T-208d, D-1033): fills
// a throwaway database with an invented site and runs, each in a process of
// its own as one-request mode does, what its people, its visitors and the
// background job do there, held to the memory a shared host allows one
// process (2,025,138 KB on the Society's plan, measured 2026-12-25).
//
//   npm run build:server && node scripts/many-pages.mjs [--pages 10000] [--exhibits 1000] [--kb 20]
//
// `--kb` is how much one page holds. Prints each step's time and the most
// memory its process had reserved and used. It fails when a step does: one
// that goes past the memory allowed is ended by the system. Everything is
// invented, and deleted at the end.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findPostgresBin, startTestDatabase } from "./test-database.mjs";

const HERE = fileURLToPath(import.meta.url);
/** What the host allows one process, in KB (`ulimit -v`). */
export const HOST_LIMIT_KB = 2_025_138;
/** As the host's Node runs (deploy/siteground). */
const FLAGS = ["--v8-pool-size=1", "--disable-wasm-trap-handler"];

/** `--name value`, a whole number. */
export function optionsFrom(args) {
  const number = (name, or, most) => {
    const at = args.indexOf(`--${name}`);
    if (at < 0) return or;
    const value = Number(args[at + 1]);
    if (!Number.isInteger(value) || value < 1 || value > most) {
      throw new Error(`--${name} is a whole number from 1 to ${String(most)}.`);
    }
    return value;
  };
  const pages = number("pages", 10_000, 100_000);
  const exhibits = number("exhibits", 1000, 10_000);
  // The steps use pages of the site's own: an exhibit's are published with it (T-207b, S-2036).
  if (exhibits * 5 > pages - 10) {
    throw new Error("Each exhibit takes five of the pages, and ten are left of the site's own.");
  }
  return { pages, exhibits, kb: number("kb", 20, 400) };
}

const must = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.issues?.slice(0, 3) ?? result));
  return result.value;
};

const pageId = (n) => `${n.toString(16).padStart(8, "0")}-9a9e-4000-8000-0123456789ab`;
const exhibitId = (n) => `${n.toString(16).padStart(8, "0")}-e8b1-4000-8000-0123456789ab`;

/** An invented page of about `kb` thousand characters, in today's format or an older one. */
export function inventedPage(n, kb, older = false) {
  const words = "Invented words about an invented town. ".repeat(24).trim();
  const paragraphs = Array.from(
    { length: Math.max(1, Math.round((kb * 1000) / words.length)) },
    (_, i) => `${String(n)}.${String(i)} ${words}`,
  );
  const own = { id: pageId(n), title: `Invented page ${String(n)}`, address: `/p/${String(n)}` };
  if (older) {
    const blocks = [];
    for (let i = 0; i < paragraphs.length; i += 40) {
      blocks.push({ type: "text", paragraphs: paragraphs.slice(i, i + 40) });
    }
    return { ...own, blocks };
  }
  const elements = paragraphs.map((text, i) => ({
    id: `b${i.toString(16).padStart(6, "0")}`,
    elType: "widget",
    widgetType: "text-editor",
    settings: { editor: [{ type: "paragraph", runs: [{ text }] }] },
  }));
  const boxes = [];
  for (let i = 0; i < elements.length; i += 40) {
    boxes.push({
      id: `a${i.toString(16).padStart(6, "0")}`,
      elType: "container",
      settings: {},
      elements: elements.slice(i, i + 40),
    });
  }
  return { ...own, blocks: [], blueprint: { v: 1, elements: boxes } };
}

async function fill(url, options) {
  const core = await import("@oculus/core");
  const own = await import("@oculus/db");
  const { createService } = await import("@oculus/service");
  await own.migrate({ connectionString: url });
  const db = own.openDatabase(url, { max: 2 });
  try {
    const { sql } = own;
    const root = must(
      await own.createFirstSystemAdmin(db, {
        email: "root@example.org",
        displayName: "Invented Root",
        password: "Invented river bend lantern 2026",
      }),
    ).userId;
    const organizationId = core.newOrganizationId();
    must(await own.insertOrganization(db, { id: organizationId, name: "Invented Large Society" }));
    const actor = { organizationId, actor: `user:${root}` };
    const service = createService(db);
    const site = must(
      await service.createSite(actor, { organizationId, name: "Invented large archive" }),
    );
    const put = (kind, docs, first) =>
      db.execute(sql`
        INSERT INTO public.site_page_parts
          (organization_id, site_id, id, kind, live, live_position, next_position, version,
           live_version, changed_by, live_changed_by, live_changed_at)
        SELECT ${organizationId}::uuid, ${site.id}::uuid, (d.doc::jsonb ->> 'id')::uuid, ${kind},
               d.doc::jsonb, ${first} + d.n, ${first} + d.n, 1, 1, ${root}::uuid, ${root}::uuid, now()
        FROM unnest(${docs.map((d) => JSON.stringify(d))}::text[]) WITH ORDINALITY AS d(doc, n)`);
    for (let n = 1; n <= options.pages; n += 100) {
      const some = Array.from({ length: Math.min(100, options.pages - n + 1) }, (_, i) =>
        // One in ten as the builders before today's kept it.
        inventedPage(n + i, options.kb, (n + i) % 10 === 0),
      );
      await put("page", some, n + 1000);
    }
    await put(
      "exhibit",
      Array.from({ length: options.exhibits }, (_, i) => ({
        id: exhibitId(i + 1),
        title: `Invented exhibit ${String(i + 1)}`,
      })),
      0,
    );
    await db.execute(sql`
      INSERT INTO public.site_exhibit_pages
        (organization_id, site_id, live, page_id, exhibit_id, position)
      SELECT ${organizationId}::uuid, ${site.id}::uuid, l.live,
             (lpad(to_hex(${options.pages - options.exhibits * 5}::integer + n), 8, '0') || '-9a9e-4000-8000-0123456789ab')::uuid,
             (lpad(to_hex((n - 1) / 5 + 1), 8, '0') || '-e8b1-4000-8000-0123456789ab')::uuid,
             (n - 1) % 5
      FROM generate_series(1, ${options.exhibits * 5}::integer) AS n
      CROSS JOIN (VALUES (true), (false)) AS l(live)`);
    await db.execute(sql`
      INSERT INTO public.site_pages (organization_id, site_id, pages, version, changed_by)
      VALUES (${organizationId}::uuid, ${site.id}::uuid, '{}'::jsonb, 1, ${root}::uuid)
      ON CONFLICT DO NOTHING`);
    await db.execute(sql`ANALYZE public.site_page_parts, public.site_exhibit_pages`);
    return { url, organizationId, siteId: site.id, actor: actor.actor, pages: options.pages };
  } finally {
    await db.close();
  }
}

/** What is done on the site, each in its own process, in this order. */
const STEPS = {
  "nothing (starting)": async () => {},
  "a visitor opens a page": async ({ own, db, org, site }) => {
    await own.readPublicSiteLook(db, org, site);
    if ((await own.readPublicSitePage(db, org, site, "/p/7")) === undefined) throw new Error("no");
  },
  "Design lists fifty pages": async ({ service, as, site }) =>
    must(await service.listSitePages(as, site, { kind: "page", sort: "name" })),
  "a search of all of them": async ({ service, as, site }) =>
    must(await service.listSitePages(as, site, { find: "page 77", offset: 50 })),
  "one page saved": async ({ service, as, site }) =>
    must(
      await service.saveSitePageChanges(as, site, {
        pages: [{ ...inventedPage(7, 20), title: "Changed" }],
        versions: { [pageId(7)]: 1 },
      }),
    ),
  "that page published": async ({ service, as, site }) => must(await publish(service, as, site)),
  "every page outside the exhibits drafted and published at once": async ({
    service,
    as,
    site,
    db,
    sql,
  }) => {
    await db.execute(sql`
      UPDATE public.site_page_parts
      SET draft = live || jsonb_build_object('title', (live ->> 'title') || ' (new)'),
          draft_based_on = live_version, version = version + 1
      WHERE site_id = ${site}::uuid AND kind = 'page' AND live_address <> '/p/7'
        AND id NOT IN (SELECT e.page_id FROM public.site_exhibit_pages e
                       WHERE e.site_id = ${site}::uuid)`);
    const page = must(await service.readSitePage(as, site, pageId(7)));
    must(
      await service.saveSitePageChanges(as, site, {
        pages: [{ ...page.document, title: "Changed again" }],
        versions: { [page.id]: page.version },
      }),
    );
    must(await publish(service, as, site));
  },
  "a new theme, every page checked": async ({ service, as, site, core }) => {
    const theme = core.starterTheme(core.DEFAULT_STARTER_THEME_KEY);
    await service.installTheme(as, theme, { expectedRevision: 0 });
    must(
      await service.saveSiteThemeDraft(
        as,
        site,
        { themeKey: theme.key, adjustments: {} },
        { expectedVersion: 0 },
      ),
    );
    must(await publish(service, as, site));
  },
  "older pages moved to the builder's format": async ({ service, as, site, pages }) => {
    const moved = must(await service.moveSiteToBlueprint(as, site));
    if (moved.pages !== Math.floor(pages / 10)) throw new Error(JSON.stringify(moved));
  },
  "the background job marks a thousand": async ({ db, sql }) => {
    const { markUncheckedSites } = await import("@oculus/db/on-demand");
    await db.execute(
      sql`UPDATE public.site_page_parts SET check_version = NULL, check_mark = NULL`,
    );
    await markUncheckedSites(db);
  },
  "the sitemap's days": async ({ own, db, org, site }) => {
    await own.listPublicPages(db, org, site, { offset: 0, limit: 20_000 });
    await db.rows(
      own.sql`SELECT count(*) FROM public.site_page_prints(${org}::uuid, ${site}::uuid)`,
    );
  },
};

async function publish(service, as, site) {
  const asked = await service.publishSiteDesign(as, site);
  if (asked.ok) return asked;
  const confirm = asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
  return service.publishSiteDesign(as, site, { confirm });
}

async function step(name, where) {
  const own = await import("@oculus/db");
  const core = await import("@oculus/core");
  const { createService } = await import("@oculus/service");
  const db = own.openDatabase(where.url, { max: 1 });
  const service = createService(db);
  const start = performance.now();
  await STEPS[name]({
    own,
    core,
    db,
    service,
    sql: own.sql,
    org: where.organizationId,
    site: where.siteId,
    as: { organizationId: where.organizationId, actor: where.actor },
    pages: where.pages,
  });
  const ms = Math.round(performance.now() - start);
  await db.close();
  const status = readFileSync("/proc/self/status", "utf8");
  const mb = (key) =>
    Math.round(Number(new RegExp(`^${key}:\\s+(\\d+)`, "mu").exec(status)?.[1] ?? 0) / 1024);
  console.log(JSON.stringify({ ms, reserved: mb("VmPeak"), used: mb("VmHWM") }));
}

/** Runs every step under the host's limit; `say` gets each line. */
export async function measureManyPages(options, say = console.log) {
  const bin = findPostgresBin();
  if (bin === undefined) throw new Error("PostgreSQL isn't installed here.");
  const database = startTestDatabase({ bin });
  try {
    const where = await fill(database.url, options);
    say(
      `${String(options.pages)} pages of about ${String(options.kb)} KB, ${String(options.exhibits)} exhibits; one process may reserve ${String(Math.round(HOST_LIMIT_KB / 1024))} MB.`,
    );
    const out = {};
    for (const name of Object.keys(STEPS)) {
      const done = spawnSync(
        "bash",
        [
          "-c",
          `ulimit -v ${String(HOST_LIMIT_KB)} && exec "$@"`,
          "bash",
          process.execPath,
          ...FLAGS,
          HERE,
          "--step",
          name,
          JSON.stringify(where),
        ],
        { encoding: "utf8", env: { PATH: process.env.PATH, UV_THREADPOOL_SIZE: "1" } },
      );
      if (done.status !== 0) {
        throw new Error(
          `"${name}" failed (${String(done.signal ?? done.status)}): ${done.stderr.slice(-1500)}`,
        );
      }
      out[name] = JSON.parse(done.stdout);
      const { ms, reserved, used } = out[name];
      say(`${name}: ${String(ms)} ms, ${String(used)} MB used, ${String(reserved)} MB reserved`);
    }
    return out;
  } finally {
    database.stop();
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const args = process.argv.slice(2);
  if (args[0] === "--step") {
    process.chdir(resolve(dirname(HERE), ".."));
    await step(args[1], JSON.parse(args[2]));
  } else await measureManyPages(optionsFrom(args));
}
