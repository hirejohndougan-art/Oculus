// An exhibit's own colours and fonts (T-207h, D-1063) through the real admin
// server and the public site: they are over the site's, held to a theme's
// contrast check, seen once published, and never in the footer or on the
// site's own pages. Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_STARTER_THEME_KEY,
  csrfTokenFor,
  starterTheme,
  type Exhibit,
  type ExhibitLook,
  type Theme,
} from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";

import { ADMIN, servePublicSite, type PublicServer } from "./public-server.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { CSRF_HEADER } from "./staff-api.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";

let w: World;
let server: PublicServer;
let app: FastifyInstance;
let id: string;
let site: Theme;

const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const get = async (url: string) =>
  (await app.inject({ method: "GET", url, headers: { host: "127.0.0.1", accept: "text/html" } }))
    .body;
const styleLinks = async (address: string): Promise<readonly string[]> =>
  [...(await get(address)).matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map(
    (m) => m[1] ?? "",
  );
const sheets = async (address: string): Promise<string> =>
  (await Promise.all((await styleLinks(address)).map(get))).join("\n");
const now = async () => ok(await w.service.readSiteExhibit(as(), w.a1, id));
const save = async (look: ExhibitLook | undefined, more: Partial<Exhibit> = {}) => {
  const { exhibit, version } = await now();
  return w.service.saveSitePageChanges(as(), w.a1, {
    // Undefined, it is left out as the page is sent.
    exhibits: [JSON.parse(JSON.stringify({ ...exhibit, ...more, look })) as object],
    versions: { [id]: version },
  });
};
const problems = (result: Awaited<ReturnType<typeof save>>) =>
  result.ok ? [] : result.issues.map((i) => [i.path.join("."), i.code]);
/** Publishes it, saying yes to what Oculus warns of (a new one has a "First page"). */
async function publish() {
  const asked = await w.service.publishSiteExhibit(as(), w.a1, id);
  if (asked.ok || asked.issues.some((i) => i.code !== "needs_confirmation")) return asked;
  const confirm = asked.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
  return w.service.publishSiteExhibit(as(), w.a1, id, { confirm });
}
/** The site's theme now: the default starter, with these colours over it. */
const theme = async (colors: object, version: number) =>
  ok(
    await w.service.saveSiteTheme(
      as(),
      w.a1,
      { themeKey: site.key, adjustments: { colors } },
      { expectedVersion: version },
    ),
  );

const NIGHT = { page: "#101820", surface: "#182430", text: "#f4f4f4", heading: "#ffffff" };
const LOOK: ExhibitLook = {
  colors: {
    ...NIGHT,
    ...{ muted: "#d0d0d0", link: "#9fd3ff", highlight: "#ffd27f", inputBorder: "#c0c0c0" },
    ...{ inputBackground: "#101820", headerBackground: "#331144", headerText: "#ffffff" },
    ...{ headerTitle: "#ffffff" },
  },
  fonts: { body: "lora", heading: "playfair-display" },
};

beforeAll(async () => {
  w = await makeWorld();
  const starter = starterTheme(DEFAULT_STARTER_THEME_KEY);
  if (starter === undefined) throw new Error("no starter");
  site = starter;
  ok(await w.service.installTheme(as(), starter, { expectedRevision: 0 }));
  server = await servePublicSite(w);
  app = server.app;
  id = ok(await w.service.startSiteExhibit(as(), w.a1, "Night ferries")).id;
  ok(await publish());
}, 120_000);

afterAll(async () => {
  await server.close();
});

describe("an exhibit's own colours and fonts (T-207h)", () => {
  it("start as the site's, and are its pages' alone once published", async () => {
    const started = await now();
    expect(started.exhibit.look).toBeUndefined();
    expect(started.siteLook).toEqual({
      colors: site.colors,
      fonts: site.fonts,
      headerStyle: site.header.style,
    });
    const before = await sheets("/exhibits/night-ferries");
    expect(before).toContain(`body{margin:0;background:${site.colors.page};`);
    const whole = await styleLinks("/exhibits");
    const plain = await sheets("/browse");

    ok(await save(LOOK));
    // A draft is nobody else's to see.
    expect(await sheets("/exhibits/night-ferries")).toBe(before);
    ok(await publish());
    const { colors, fonts } = LOOK;
    const css = await sheets("/exhibits/night-ferries");
    expect(css).toContain(`body{margin:0;background:${colors?.page ?? ""};`);
    expect(css).toMatch(/body\{[^}]*font-family:"?Lora/i);
    expect(css).toMatch(/h1,h2,h3\{color:#ffffff;font-family:"?Playfair/i);
    expect(css).toContain("--bpb-c-page:#101820");
    expect(css).toMatch(/\.site-header\{background:#331144/);
    // What it doesn't change is the site's.
    expect(css).toContain(`--bpb-c-accent:${site.colors.accent}`);
    // The site's own pages are as they were; the Exhibits page has the
    // exhibit's card besides (S-2480), whose rules are that card's alone.
    expect(await sheets("/browse")).toBe(plain);
    const listed = await styleLinks("/exhibits");
    const added = listed.filter((l) => !whole.includes(l));
    expect(listed.filter((l) => !added.includes(l))).toEqual(whole);
    expect(added.map((l) => l.split("?")[0])).toEqual([`/site/exhibit-styles/${id}-card.css`]);
    const card = await get(added[0] ?? "");
    const rules = [...card.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1] ?? "");
    expect(rules.length).toBeGreaterThan(0);
    // Its fonts are named too; everything else is that card's.
    for (const rule of rules) if (rule.trim() !== "@font-face") expect(rule).toContain(id);
    expect(fonts).toBeDefined();
  });

  it("leave the footer with the site's look", async () => {
    const css = await sheets("/exhibits/night-ferries");
    const { colors } = site;
    expect(css).toContain(
      `.site-footer{background:${colors.footerBackground};color:${colors.footerText};`,
    );
    const whole = await sheets("/exhibits");
    const family = /body\{[^}]*font-family:([^;}]+)/.exec(whole)?.[1] ?? "none";
    expect(css).toContain(`.site-footer{font-family:${family}}`);
    // One built in the page builder too: its colours are named, so the names are the site's there.
    const named = /\.site-footer \.bpb\{([^}]*)\}/.exec(css)?.[1] ?? "";
    for (const [role, color] of Object.entries(colors)) {
      expect(named).toContain(`--bpb-c-${role}:${color}`);
    }
    expect(named).not.toMatch(/lora|playfair/i);
  });

  it("are refused when they can't be read, as a theme's are", async () => {
    expect(problems(await save({ colors: { text: "#fefefe" } }))).toEqual([
      ["pages.exhibits.0.look.colors.text", "low_contrast"],
      ["pages.exhibits.0.look.colors.text", "low_contrast"],
      ["pages.exhibits.0.look.colors.text", "low_contrast"],
    ]);
    // Against the site's own colours: this text is fine on a page of its own.
    expect(problems(await save({ colors: { footerText: "#000000" } as object }))).toEqual([
      ["pages.exhibits.0.look.colors.footerText", "unknown_key"],
    ]);
    expect((await now()).exhibit.look).toEqual(LOOK);
  });

  it("give way to the site's when its theme changes under them, until they are put right", async () => {
    ok(await save({ colors: { page: "#ffffff" } }));
    ok(await publish());
    // The site goes dark: white behind the exhibit's words can't be read now.
    await theme({ ...LOOK.colors, headerBackground: site.colors.headerBackground }, 0);
    const css = await sheets("/exhibits/night-ferries");
    expect(css).toContain("body{margin:0;background:#101820;");
    expect((await now()).lookUnreadable).toBe(true);
    // Its words may still be changed and published; its colours only to ones that can be read.
    ok(await save({ colors: { page: "#ffffff" } }, { summary: "Lamps on the water." }));
    ok(await publish());
    expect(problems(await save({ colors: { page: "#fffffe" } })).length).toBeGreaterThan(0);
    ok(await save({ colors: { page: "#000000" } }));
    // Drafted before another change of theme: publishing says so, and nothing goes live.
    await theme({}, 1);
    const refused = await publish();
    expect(refused.ok ? [] : [...new Set(refused.issues.map((i) => i.code))]).toEqual([
      "low_contrast",
    ]);
    ok(await save(undefined));
    ok(await publish());
    expect((await now()).lookUnreadable).toBeUndefined();
    expect(await sheets("/exhibits/night-ferries")).toContain(
      `body{margin:0;background:${site.colors.page};`,
    );
  });

  it("are what the page builder draws its header and its pages with, as drafted", async () => {
    ok(await save(LOOK));
    const { exhibit } = await now();
    const session = await fullSession(w.db, w.root, w.a);
    const draw = async (body: object) => {
      const answer = await app.inject({
        method: "POST",
        url: `/api/sites/${w.a1}/builder-preview`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${session.token}`,
          "content-type": "application/json",
          [CSRF_HEADER]: csrfTokenFor(session.token),
        },
        payload: JSON.stringify(body),
      });
      expect(answer.statusCode, answer.body).toBe(200);
      return answer.json<{
        html: string;
        css: string;
        aroundCss?: string;
        look: { colors: object; fonts: object };
      }>();
    };
    // What a page is shown between while it is built (S-2970): the header as it is in the draft.
    const around = await draw({ part: "header", elements: [], exhibit: id, around: true });
    const header = /<header[^>]*role="banner"[\s\S]*<\/header>/.exec(around.html)?.[0] ?? "";
    expect(header).toContain("Night ferries");
    expect(header).toContain('id="menu-toggle"');
    expect(around.html).toContain('role="contentinfo"');
    expect(around.aroundCss).toContain(".bpb");
    expect(await draw({ part: "header", elements: [], exhibit: id })).not.toHaveProperty(
      "aroundCss",
    );
    for (const body of [
      { part: "header", elements: exhibit.header?.blueprint?.elements ?? [], exhibit: id },
      { part: "page", elements: [], page: exhibit.pageIds[0] },
    ]) {
      const { css, look } = await draw(body);
      expect(look.colors).toMatchObject(LOOK.colors ?? {});
      expect(look.fonts).toMatchObject(LOOK.fonts ?? {});
      expect(css).toContain("background:#101820");
    }
    expect((await draw({ part: "page", elements: [] })).look).toEqual({
      colors: site.colors,
      fonts: site.fonts,
    });
  });

  it("a menu on its page is drawn with the exhibit's own, as visitors see it (S-2230)", async () => {
    const { exhibit } = await now();
    const pageId = exhibit.pageIds[0] ?? "";
    const items = [{ label: "Boats", link: { type: "page" as const, pageId } }];
    ok(await save(undefined, { more: [{ id: "mboats123456", name: "The boats", items }] }));
    const session = await fullSession(w.db, w.root, w.a);
    const draw = async (page?: string) => {
      const answer = await app.inject({
        method: "POST",
        url: `/api/sites/${w.a1}/builder-preview`,
        headers: {
          host: "localhost",
          origin: ADMIN,
          cookie: `${OCULUS_COOKIES.session}=${session.token}`,
          "content-type": "application/json",
          [CSRF_HEADER]: csrfTokenFor(session.token),
        },
        payload: JSON.stringify({
          part: "page",
          ...(page === undefined ? {} : { page }),
          elements: [
            {
              id: "aaaaab1",
              elType: "container",
              settings: {},
              elements: [
                {
                  id: "aaaaab2",
                  elType: "widget",
                  widgetType: "nav-menu",
                  settings: { menu: "mboats123456" },
                },
              ],
            },
          ],
        }),
      });
      return answer.json<{ html: string }>().html;
    };
    expect(await draw(pageId)).toContain('aria-label="The boats"');
    expect(await draw()).not.toContain("The boats");
    ok(await save(undefined, { more: [] }));
  });

  it("are what its pages are checked with, all of them when they change", async () => {
    // Orange words: too faint on the site's pale page, plain on the exhibit's dark one.
    const { exhibit } = await now();
    const first = ok(await w.service.readSitePage(as(), w.a1, exhibit.pageIds[0]));
    const blueprint = {
      v: 1,
      elements: [
        {
          id: "aaaaaa1",
          elType: "container",
          settings: {},
          elements: [
            {
              id: "aaaaaa2",
              elType: "widget",
              widgetType: "heading",
              settings: { title: "The last crossing", title_color: "globals/accent", tag: "h4" },
            },
          ],
        },
      ],
    };
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [{ ...(first.document as object), blocks: [], blueprint }],
        versions: { [first.id]: first.version },
      }),
    );
    ok(await save(LOOK));
    ok(await publish());
    ok(await save(undefined));
    const refused = await publish();
    expect(refused.ok ? [] : refused.issues.map((i) => i.message).join("\n")).toMatch(/contrast/i);
    ok(await save(LOOK));
  });

  it("can be set by Claude's connector, by the same rules", async () => {
    const run = async (name: string, input: Record<string, unknown>) => {
      const tool = ASSISTANT_TOOLS.find((t) => t.name === name);
      if (tool === undefined) throw new Error(name);
      return JSON.stringify(await tool.run(w.service, as(), { siteId: w.a1, ...input }, {}));
    };
    const read = await now();
    const put = (look: object) =>
      run("save_site_page_draft", {
        kind: "exhibit",
        document: { ...read.exhibit, look },
        expectedVersion: read.version,
      });
    expect(await put({ colors: { text: "#fefefe" } })).toContain("low_contrast");
    expect((await now()).version).toBe(read.version);
    expect(await put({ fonts: { body: "lora" } })).not.toContain("issues");
    expect((await now()).exhibit.look).toEqual({ fonts: { body: "lora" } });
    expect(await run("read_site_exhibit", { exhibitId: id })).toContain("siteLook");
  });
});
