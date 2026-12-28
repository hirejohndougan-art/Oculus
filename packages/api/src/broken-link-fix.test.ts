// A broken link mended where it is listed (S-2860): in the draft of whatever
// holds it, through that part's own checks, so nothing visitors see changes
// until it is published; and only by the site's managers. Every name and
// address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import { fixBrokenLink } from "./broken-link-fix.js";
import { checkSomeLinks } from "./link-checker.js";
import { actorOf, makeWorld, ok, type World } from "./staff-api.fixtures.js";

const GONE = "https://gone.invented-society.net/old";
const NEW = "https://new.invented-society.net/";
const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const OTHER = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const NOTE = "2d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const old = { type: "url", url: GONE };

let w: World;
const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });
const broken = async () => ok(await w.service.siteBrokenLinks(as(), w.a1)).links;
const fix = (place: string, to: unknown, context = as()) =>
  fixBrokenLink(w.service, context, w.a1, { place, kind: "url", target: GONE, to });
const codes = (r: Awaited<ReturnType<typeof fix>>) => (r.ok ? [] : r.issues.map((i) => i.code));

beforeAll(async () => {
  w = await makeWorld();
  const links = [
    { type: "text", paragraphs: ["Words."] },
    { type: "links", items: [{ label: "Old page", link: old }] },
  ];
  ok(
    await w.service.saveSitePageChanges(as(), w.a1, {
      pages: [
        { id: ABOUT, title: "Invented about", address: "/about", blocks: links },
        {
          id: OTHER,
          title: "Invented visit",
          address: "/visit",
          blocks: [{ type: "global", globalId: NOTE }],
        },
      ],
      globals: [{ id: NOTE, name: "Invented note", blocks: links }],
      versions: { [ABOUT]: 0, [OTHER]: 0, [NOTE]: 0 },
    }),
  );
  ok(
    await w.service.saveSiteMenusDraft(
      as(),
      w.a1,
      {
        main: [
          { label: "Home", link: { type: "home" } },
          { label: "Old page", link: old },
        ],
        footer: [],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(
    await w.service.saveSiteHeaderFooterDraft(
      as(),
      w.a1,
      { header: { blocks: [] }, footer: { blocks: links } },
      { expectedVersion: 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as(), w.a1));
  // Asked twice, a week apart: then it is told of.
  for (let i = 0; i < 2; i += 1) {
    await checkSomeLinks({
      db: w.db,
      signal: new AbortController().signal,
      ask: () => Promise.resolve({ status: 404 }),
      pauseMs: 0,
    });
    await w.db.execute(sql`
      UPDATE public.site_link_checks SET next_at = next_at - interval '8 days'`);
  }
}, 120_000);
afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

describe("mending a broken link from the list", () => {
  it("changes the draft wherever the link is kept, and says so until it is published", async () => {
    const places = (await broken()).map((l) => l.place).sort();
    expect(places).toEqual([`global/${NOTE}`, `page/${ABOUT}`, "footer", "menu/main"].sort());
    expect((await broken()).some((l) => l.drafted)).toBe(false);

    expect(await fix(`page/${ABOUT}`, { url: ` ${NEW} ` })).toEqual({ ok: true });
    expect(await fix(`global/${NOTE}`, { pageId: OTHER })).toEqual({ ok: true });
    expect(await fix("menu/main", null)).toEqual({ ok: true });
    expect(await fix("footer", { url: NEW })).toEqual({ ok: true });
    // Visitors' pages still have it, so it is listed still, as put right in the draft.
    expect((await broken()).map((l) => l.drafted)).toEqual([true, true, true, true]);
    const page = ok(await w.service.readSitePage(as(), w.a1, ABOUT));
    expect(JSON.stringify(page.document)).toContain(NEW);
    expect(JSON.stringify(page.liveDocument)).toContain(GONE);
    const { menus } = ok(await w.service.readSiteDesignDraft(as(), w.a1));
    expect(menus?.menus.main.map((m) => m.label)).toEqual(["Home"]);
    // Done already, there or anywhere there is nothing.
    for (const place of [`page/${ABOUT}`, "menu/main", "header", "arranged/item", "elsewhere"])
      expect([place, codes(await fix(place, null))]).toEqual([place, ["nothing_to_fix"]]);

    ok(await w.service.publishSiteDesign(as(), w.a1));
    expect(await broken()).toEqual([]);
  });

  it("refuses what isn't an address or a page, and anyone but the site's managers", async () => {
    for (const to of [
      undefined,
      "https://x.example",
      { url: "javascript:alert(1)" },
      { pageId: "x" },
    ])
      expect(codes(await fix(`page/${ABOUT}`, to))).toEqual(["invalid_link"]);
    // The page's own checks hold: a page the site doesn't have can't be linked to.
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [
          {
            id: ABOUT,
            title: "Invented about",
            address: "/about",
            blocks: [{ type: "links", items: [{ label: "Old page", link: old }] }],
          },
        ],
        versions: { [ABOUT]: ok(await w.service.readSitePage(as(), w.a1, ABOUT)).version },
      }),
    );
    const nowhere = { pageId: "9d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d" };
    expect((await fix(`page/${ABOUT}`, nowhere)).ok).toBe(false);
    const cataloger = { organizationId: w.a, actor: actorOf(w.cataloger) };
    for (const place of [`page/${ABOUT}`, "menu/main"])
      expect(codes(await fix(place, null, cataloger))).toEqual(["unknown_site"]);
    expect(JSON.stringify(ok(await w.service.readSitePage(as(), w.a1, ABOUT)).document)).toContain(
      GONE,
    );
  });
});
