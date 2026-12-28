// The weekly check for broken links (T-209c) against a fresh migrated
// database, with invented sites answering: only what is published is read;
// an address is told of after it fails twice, and forgotten once it works or
// its link is gone; a redirect is followed through the same guard; nothing
// private is ever asked; and only the site's managers see the list.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import {
  LINK_SWEEP_PARTS,
  framePlaces,
  linksIn,
  sweepSiteLinks,
  type BrokenLinks,
} from "@oculus/db/link-checks";
import { askLink, checkSomeLinks, type Ask } from "./link-checker.js";
import { publicAnswer } from "./public-fetch.js";
import { actorOf, makeObject, makeWorld, ok, publishAs, type World } from "./staff-api.fixtures.js";

const GONE = "https://gone.invented-society.net/old";
const FINE = "https://fine.invented-society.net/";
const DRAFT = "https://draft.invented-society.net/secret";
const ABOUT = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const WAITING = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

const link = (label: string, to: object) => ({ label, link: to });
const url = (address: string) => ({ type: "url", url: address });

describe("finding links", () => {
  it("reads every shape of link core keeps, each target once, by its nearest words", () => {
    const recordId = "0b0e0c4a-1111-4222-8333-444455556666";
    expect(
      linksIn({
        title: "Visit",
        blocks: [
          { type: "links", items: [link("Old site", url(GONE)), link("Again", url(GONE))] },
          { type: "richtext", content: [{ runs: [{ text: "here", link: url(FINE) }] }] },
        ],
        blueprint: {
          elements: [
            { settings: { text: "Donate", link: { link: { type: "page", pageId: ABOUT } } } },
            { settings: { link: { link: { type: "record", recordId } } } },
          ],
        },
      }),
    ).toEqual([
      { kind: "url", target: GONE, label: "Old site" },
      { kind: "url", target: FINE, label: "here" },
      { kind: "page", target: ABOUT, label: "Donate" },
      { kind: "record", target: recordId, label: "Visit" },
    ]);
    expect(linksIn({ link: url("javascript:alert(1)") })).toEqual([]);
    expect(linksIn(null)).toEqual([]);
  });

  it("knows the menus, the header, the footer and the arranged pages apart", () => {
    const frame = framePlaces(
      { main: [], footer: [] },
      { header: {}, footer: {}, notice: { text: "x" }, pageParts: { item: [] } },
    );
    expect(frame.map((p) => p.place)).toEqual([
      "menu/main",
      "menu/footer",
      "header",
      "footer",
      "arranged/item",
    ]);
  });
});

describe("asking one address", () => {
  const says =
    (status: number, location?: string): Ask =>
    () =>
      Promise.resolve({ status, ...(location === undefined ? {} : { location }) });
  const fails =
    (code?: string): Ask =>
    () =>
      Promise.reject(Object.assign(new Error("x"), code === undefined ? {} : { code }));

  it.each([
    [200, "ok"],
    [404, "not_found"],
    [410, "not_found"],
    [500, "server_error"],
    [503, "server_error"],
    // There, but not for a program.
    [401, "ok"],
    [403, "ok"],
    [405, "ok"],
    [429, "ok"],
  ])("reads %i as %s", async (status, answer) => {
    expect(await askLink(FINE, says(status))).toBe(answer);
  });

  it("follows redirects a few steps, and says when they never end", async () => {
    const asked: string[] = [];
    const steps: Ask = (address) => {
      asked.push(address);
      return Promise.resolve(
        address.endsWith("/new") ? { status: 404 } : { status: 301, location: "/new" },
      );
    };
    expect(await askLink(GONE, steps)).toBe("not_found");
    expect(asked).toEqual([GONE, "https://gone.invented-society.net/new"]);
    expect(await askLink(GONE, says(302, "/round"))).toBe("redirects");
  });

  it("counts nothing when the trouble is this server's, or it is closing", async () => {
    expect(await askLink(FINE, fails("ENOTFOUND"))).toBe("no_answer");
    expect(await askLink(FINE, fails())).toBe("no_answer");
    expect(await askLink(FINE, fails("EAI_AGAIN"))).toBe("unknown");
    expect(await askLink(FINE, fails("ENETUNREACH"))).toBe("unknown");
    expect(await askLink(FINE, fails("CERT_HAS_EXPIRED"))).toBe("certificate");
    expect(await askLink(FINE, fails("UNABLE_TO_VERIFY_LEAF_SIGNATURE"))).toBe("ok");
    expect(await askLink(FINE, fails(), AbortSignal.abort())).toBe("unknown");
  });

  it("gives up on one that never answers", async () => {
    const silent: Ask = (_address, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          reject(new Error("late"));
        });
      });
    expect(await askLink(FINE, silent, undefined, 30)).toBe("no_answer");
  });
});

describe("the guard", () => {
  let inside: Server;
  let knocks = 0;
  let port = 0;
  beforeAll(async () => {
    inside = createServer((_request, reply) => {
      knocks += 1;
      reply.end("inside");
    });
    await new Promise<void>((resolve) => inside.listen(0, "127.0.0.1", resolve));
    ({ port } = inside.address() as AddressInfo);
  });
  afterAll(() => new Promise((resolve) => inside.close(resolve)));

  it("never asks this server or its network, however it is written", async () => {
    const signal = AbortSignal.timeout(5_000);
    for (const address of [
      `http://127.0.0.1:${String(port)}/`,
      "http://127.0.0.1/",
      "http://localhost/",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/",
      "http://2130706433/",
      "https://user:word@example.org/",
      "ftp://example.org/",
    ]) {
      await expect(publicAnswer(address, signal), address).rejects.toThrow();
    }
    expect(knocks).toBe(0);
  });

  it("holds at every step of a redirect, and says no more than for a name that doesn't exist", async () => {
    const outside: Ask = (address, signal) =>
      address === GONE
        ? Promise.resolve({ status: 302, location: "http://127.0.0.1/admin" })
        : publicAnswer(address, signal);
    expect(await askLink(GONE, outside)).toBe("no_answer");
    expect(await askLink("http://localhost/")).toBe("no_answer");
    // A port of its own is left alone, so the list never says which doors are open.
    expect(await askLink(`http://127.0.0.1:${String(port)}/`)).toBe("ok");
    expect(knocks).toBe(0);
  });
});

describe("a site's links over the weeks", () => {
  let w: World;
  let answers: Record<string, number | "none">;
  let asked: string[];
  const as = () => ({ organizationId: w.a, actor: actorOf(w.root) });

  beforeAll(async () => {
    w = await makeWorld();
  }, 120_000);
  afterAll(async () => {
    await w.db.close();
    await w.testDb.drop();
  });
  beforeEach(() => {
    answers = { [GONE]: 404, [FINE]: 200 };
    asked = [];
  });

  const ask: Ask = (address) => {
    asked.push(address);
    const answer = answers[address] ?? 200;
    return answer === "none"
      ? Promise.reject(new Error("no answer"))
      : Promise.resolve({ status: answer });
  };
  /** One background run. */
  const run = () =>
    checkSomeLinks({ db: w.db, signal: new AbortController().signal, ask, pauseMs: 0 });
  /** As if this many days had gone by. */
  const later = async (days: number) => {
    await w.db.execute(sql`
      UPDATE public.site_link_checks SET next_at = next_at - make_interval(days => ${days}::integer)`);
    await w.db.execute(sql`
      UPDATE public.site_link_sweeps
      SET started_at = started_at - make_interval(days => ${days}::integer),
          finished_at = finished_at - make_interval(days => ${days}::integer)`);
    await w.db.execute(sql`
      UPDATE public.site_links SET sweep = sweep - make_interval(days => ${days}::integer)`);
  };
  const broken = async (): Promise<BrokenLinks> => ok(await w.service.siteBrokenLinks(as(), w.a1));
  const page = (id: string, address: string, items: object[], extra: object = {}) => ({
    id,
    title: `Invented ${address.slice(1)}`,
    address,
    blocks: [{ type: "links", items }],
    ...extra,
  });
  const publish = async (changes: object) => {
    ok(await w.service.saveSitePageChanges(as(), w.a1, changes));
    ok(await w.service.publishSiteDesign(as(), w.a1));
  };

  it("tells of an address on its second failure, and not of one that works or a draft's", async () => {
    const hidden = (await makeObject(w, w.a, w.a1, "An invented hidden lantern")).id;
    const shown = (await makeObject(w, w.a, w.a1, "An invented lantern")).id;
    await publishAs(w, w.a, shown);
    await publish({
      pages: [
        page(ABOUT, "/about", [
          link("Old railroad page", url(GONE)),
          link("A fine page", url(FINE)),
          link("Our lantern", { type: "record", recordId: shown }),
          link("The other lantern", { type: "record", recordId: hidden }),
        ]),
      ],
      versions: { [ABOUT]: 0 },
    });
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        pages: [page(WAITING, "/waiting", [link("Not out yet", url(DRAFT))])],
        versions: { [WAITING]: 0 },
      }),
    );
    expect(await broken()).toMatchObject({ links: [], readAt: null, checking: true });

    await run();
    expect([...asked].sort()).toEqual([FINE, GONE].sort());
    // Failed once: not told of. The record nobody outside can open is known at once.
    const first = await broken();
    expect(first.links).toEqual([
      expect.objectContaining({ problem: "not_public", kind: "record", target: hidden }),
    ]);
    expect(first).toMatchObject({ more: false, checking: false });
    expect(JSON.stringify(first)).not.toContain("hidden lantern");

    // Nothing is due again until the next day, and then only the one that failed.
    asked = [];
    await run();
    expect(asked).toEqual([]);
    await later(1);
    await run();
    expect(asked).toEqual([GONE]);
    const second = await broken();
    expect(second.links.map((l) => l.target)).toEqual([GONE, hidden]);
    expect(second.links[0]).toMatchObject({
      problem: "not_found",
      label: "Old railroad page",
      place: `page/${ABOUT}`,
      name: "Invented about",
      address: "/about",
    });
    expect(second.links[0]?.since).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(JSON.stringify(second)).not.toContain("draft.invented-society.net");
  });

  it("asks again when a manager wants it, and forgets one that works", async () => {
    answers[GONE] = 200;
    asked = [];
    expect(ok(await w.service.checkSiteLinks(as(), w.a1)).checking).toBe(true);
    await run();
    expect(asked).toEqual([GONE]);
    expect((await broken()).links.map((l) => l.kind)).toEqual(["record"]);
  });

  it("leaves out a link taken off the page at once, and its address at the next reading", async () => {
    answers[GONE] = "none";
    for (let i = 0; i < 2; i += 1) {
      await later(8);
      await run();
    }
    expect((await broken()).links.map((l) => l.problem)).toContain("no_answer");
    const read = ok(await w.service.readSitePage(as(), w.a1, ABOUT));
    await publish({
      pages: [page(ABOUT, "/about", [link("A fine page", url(FINE))])],
      versions: { [ABOUT]: read.version },
    });
    expect((await broken()).links).toEqual([]);
    await later(8);
    await run();
    const rows = await w.db.rows<{ url: string }>(sql`SELECT url FROM public.site_link_checks`);
    expect(rows.map((r) => r.url)).not.toContain(GONE);
    expect(rows.map((r) => r.url)).toContain(FINE);
  });

  it("reads an exhibit's own header and menus too, once it is published (S-1458)", async () => {
    const lost = "https://lost.invented-society.net/";
    answers[lost] = 404;
    const { id, exhibit, version } = ok(
      await w.service.startSiteExhibit(as(), w.a1, "Invented rails"),
    );
    ok(
      await w.service.saveSitePageChanges(as(), w.a1, {
        exhibits: [{ ...exhibit, menu: [link("The old line", url(lost))] }],
        versions: { [id]: version },
      }),
    );
    const weeks = async () => {
      for (let i = 0; i < 2; i += 1) {
        await later(8);
        await run();
      }
      return (await broken()).links;
    };
    expect(await weeks()).toEqual([]);
    const asks = await w.service.publishSiteExhibit(as(), w.a1, id);
    const confirm = asks.ok ? [] : asks.issues.map((i) => ({ code: i.path[1], key: i.path[2] }));
    if (!asks.ok) ok(await w.service.publishSiteExhibit(as(), w.a1, id, { confirm }));
    expect(await weeks()).toEqual([
      expect.objectContaining({
        problem: "not_found",
        target: lost,
        label: "The old line",
        place: `exhibit/${id}`,
        name: "Invented rails",
      }),
    ]);
    ok(await w.service.unpublishSiteExhibit(as(), w.a1, id));
    expect((await broken()).links).toEqual([]);
  });

  it("counts nothing when no site at all answers: this server is cut off", async () => {
    const away = ["one", "two", "three"].map((n) => `https://${n}.invented-society.net/`);
    const read = ok(await w.service.readSitePage(as(), w.a1, ABOUT));
    await publish({
      pages: [
        page(
          ABOUT,
          "/about",
          away.map((a) => link(`Away to ${a}`, url(a))),
        ),
      ],
      versions: { [ABOUT]: read.version },
    });
    // The page that waited went out with the last publish, so its link is asked too.
    for (const a of [...away, DRAFT]) answers[a] = "none";
    for (let i = 0; i < 3; i += 1) {
      await later(8);
      await run();
    }
    expect((await broken()).links).toEqual([]);
    const [row] = await w.db.rows<{ most: number }>(sql`
      SELECT max(failures)::integer AS most FROM public.site_link_checks`);
    expect(row?.most).toBe(0);
  });

  it("reads a large site a batch at a time, carrying on where it stopped", async () => {
    const many = LINK_SWEEP_PARTS + 5;
    await w.db.execute(sql`
      INSERT INTO public.site_page_parts
        (organization_id, site_id, id, kind, live, live_position, next_position, version,
         live_version, changed_by, live_changed_by, live_changed_at)
      SELECT ${w.a}::uuid, ${w.a2}::uuid, x.id, 'page',
             jsonb_build_object('id', x.id, 'title', 'Invented ' || x.n, 'address', '/p' || x.n,
               'blocks', jsonb_build_array(jsonb_build_object('type', 'links', 'items',
                 jsonb_build_array(jsonb_build_object('label', 'L', 'link',
                   jsonb_build_object('type', 'url', 'url', 'https://many.example.org/' || x.n)))))),
             x.n, x.n, 1, 1, ${w.root}::uuid, ${w.root}::uuid, clock_timestamp()
      FROM (SELECT n, gen_random_uuid() AS id FROM generate_series(1, ${many}::integer) AS n) x`);
    await later(8);
    const found = async () => {
      const [row] = await w.db.rows<{ n: number }>(sql`
        SELECT count(*)::integer AS n FROM public.site_links WHERE site_id = ${w.a2}::uuid`);
      return row?.n ?? 0;
    };
    const counts: number[] = [];
    while (await sweepSiteLinks(w.db)) counts.push(await found());
    expect(counts).toContain(LINK_SWEEP_PARTS);
    expect(await found()).toBe(many);
    // Heavy pages, fewer at once, however many are left (S-1457): here each is over the limit alone.
    await later(8);
    let batches = 0;
    while (await sweepSiteLinks(w.db, { bytes: 1 })) batches += 1;
    expect(batches).toBeGreaterThanOrEqual(many);
    expect(await found()).toBe(many);
    // Few at a time, whatever is waiting.
    const one = await run();
    expect(one.asked).toBe(10);
  });

  it("is told only to who manages the site", async () => {
    const context = (user: UserId) => ({ organizationId: w.a, actor: actorOf(user) });
    expect(ok(await w.service.siteBrokenLinks(context(w.manager), w.a1)).links).toEqual([]);
    for (const site of [w.a2, w.b1]) {
      const refused = await w.service.siteBrokenLinks(context(w.manager), site);
      expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["unknown_site"]);
    }
    for (const operation of ["siteBrokenLinks", "checkSiteLinks"] as const) {
      const refused = await w.service[operation](context(w.cataloger), w.a1);
      expect(refused.ok ? [] : refused.issues.map((i) => i.code)).toEqual(["unknown_site"]);
    }
  });
});
