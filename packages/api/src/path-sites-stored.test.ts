// Sites' public path names kept in Oculus (S-197, D-289): merged with the
// settings file's `OCULUS_PATH_SITES` (which wins on a clash), former
// names sent on, and the one-request front reading them from the database.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listStoredPathSites, sql, type Queryable } from "@oculus/db";
import { FAKE_TEST_SECRET_KEY } from "../../db/src/second-factor.fixtures.js";
import { answerCgiRequest } from "./cgi.js";
import {
  loadPathSites,
  pathSiteSettings,
  pathSitesFromEnv,
  routePathSite,
  withStoredPathSites,
  type PathSites,
} from "./path-sites.js";
import { makeWorld, type World } from "./staff-api.fixtures.js";

const ADMIN = "https://oculus.example.org";
const SITE = "0b8c1a52-4c1e-4f6a-9d4e-1f2a3b4c5d6e";
const OTHER = "5f0e7d6c-1b2a-4c3d-8e9f-0a1b2c3d4e5f";
const THIRD = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const ENV = { OCULUS_ADMIN_ORIGIN: ADMIN, OCULUS_PUBLIC_DATABASE_URL: "postgresql://reader@x/y" };

function names(p: PathSites | undefined) {
  return {
    sites: (p?.sites ?? []).map((s) => `${s.name}=${s.siteId}`),
    formers: (p?.formers ?? []).map((f) => `${f.name}>${f.to.name}`),
  };
}

describe("names kept in Oculus beside OCULUS_PATH_SITES (S-197)", () => {
  it("serves a stored name with the same stand-in and address as the settings file's", () => {
    const p = withStoredPathSites(ENV, undefined, [
      { name: "library", siteId: SITE, current: true },
    ]);
    expect(p?.sites).toEqual([
      {
        name: "library",
        siteId: SITE,
        standIn: "https://library.path-site.invalid",
        base: `${ADMIN}/library`,
      },
    ]);
  });

  it("lets the settings file win: its names, and its sites, are never taken by a stored name", () => {
    const fromEnv = pathSitesFromEnv({ ...ENV, OCULUS_PATH_SITES: `archives=${SITE}` });
    const p = withStoredPathSites(ENV, fromEnv, [
      // Another site claiming the file's name: left out.
      { name: "archives", siteId: OTHER, current: true },
      // The file's site under a second name: left out (the file says where it is).
      { name: "dhs", siteId: SITE, current: true },
      { name: "library", siteId: THIRD, current: true },
    ]);
    expect(names(p)).toEqual({ sites: [`archives=${SITE}`, `library=${THIRD}`], formers: [] });
  });

  it("never serves a stored name that breaks the rules, a reserved one above all", () => {
    const p = withStoredPathSites(ENV, undefined, [
      { name: "api", siteId: SITE, current: true },
      { name: "settings", siteId: OTHER, current: true },
      { name: "../admin", siteId: THIRD, current: true },
      { name: "Library", siteId: THIRD, current: true },
      { name: "ok", siteId: "not-a-site", current: true },
    ]);
    expect(names(p)).toEqual({ sites: [], formers: [] });
    // A reserved former name doesn't redirect either.
    const q = withStoredPathSites(ENV, undefined, [
      { name: "library", siteId: SITE, current: true },
      { name: "api", siteId: SITE, current: false },
      { name: "templates", siteId: SITE, current: false },
    ]);
    expect(names(q)).toEqual({ sites: [`library=${SITE}`], formers: [] });
  });

  it("sends a former name on to the site's name now, keeping the rest of the path and the query", () => {
    const p = withStoredPathSites(ENV, undefined, [
      { name: "dpl", siteId: SITE, current: true },
      { name: "library", siteId: SITE, current: false },
      // A former name with nowhere to go (the site has no address now): dropped.
      { name: "old-walk", siteId: OTHER, current: false },
    ]);
    if (p === undefined) throw new Error("no path sites");
    expect(names(p)).toEqual({ sites: [`dpl=${SITE}`], formers: ["library>dpl"] });
    expect(routePathSite(p, "/library", {})).toEqual({ kind: "redirect", location: "/dpl/" });
    expect(routePathSite(p, "/library/items/x?q=1", {})).toEqual({
      kind: "redirect",
      location: "/dpl/items/x?q=1",
    });
    expect(routePathSite(p, "/library-annex/", {})).toEqual({ kind: "other" });
    expect(routePathSite(p, "/old-walk/", {})).toEqual({ kind: "other" });
    expect(routePathSite(p, "/dpl/", { host: "x" })).toMatchObject({ kind: "site", url: "/" });
  });

  it("never redirects a settings file's name, nor to one", () => {
    const fromEnv = pathSitesFromEnv({ ...ENV, OCULUS_PATH_SITES: `archives=${SITE}` });
    const p = withStoredPathSites(ENV, fromEnv, [
      // The file moved this site: the stored former name isn't Oculus's to send on.
      { name: "old-archives", siteId: SITE, current: false },
      { name: "archives", siteId: OTHER, current: false },
    ]);
    expect(names(p)).toEqual({ sites: [`archives=${SITE}`], formers: [] });
  });

  it("leaves stored names out without an https admin origin to put them under", () => {
    const stored = [{ name: "library", siteId: SITE, current: true }];
    expect(withStoredPathSites({}, undefined, stored)).toBeUndefined();
    expect(
      withStoredPathSites({ OCULUS_ADMIN_ORIGIN: "http://localhost" }, undefined, stored),
    ).toBeUndefined();
  });

  it("uses the settings file alone, and says so in the log, when the names can't be read", async () => {
    const fromEnv = pathSitesFromEnv({ ...ENV, OCULUS_PATH_SITES: `archives=${SITE}` });
    const said: string[] = [];
    const broken = {
      rows: () => Promise.reject(Object.assign(new Error("relation missing"), { code: "42P01" })),
      execute: () => Promise.reject(new Error("no")),
    } as unknown as Queryable;
    const p = await loadPathSites(ENV, fromEnv, broken, (line) => said.push(line));
    expect(p).toBe(fromEnv);
    expect(said).toEqual([
      "Oculus could not read the sites' public addresses (42P01); using OCULUS_PATH_SITES alone.",
    ]);
  });

  it("never reads stored names without the public reader every public site needs (D-080)", async () => {
    const said: string[] = [];
    const untouched = {
      rows: () => Promise.reject(new Error("must not be asked")),
    } as unknown as Queryable;
    const env = { OCULUS_ADMIN_ORIGIN: ADMIN };
    expect(await loadPathSites(env, undefined, untouched, (l) => said.push(l))).toBeUndefined();
    expect(said).toEqual([]);
    expect(pathSiteSettings(env, "one-request")).toBeUndefined();
  });

  it("tells the admin where names go only behind the PHP front, with the file's own names", () => {
    const env = { ...ENV, OCULUS_PATH_SITES: `archives=${SITE}` };
    expect(pathSiteSettings(env, "port")).toBeUndefined();
    expect(pathSiteSettings({}, "one-request")).toBeUndefined();
    expect(pathSiteSettings(env, "one-request")).toEqual({
      base: `${ADMIN}/`,
      fixed: [{ name: "archives", siteId: SITE }],
    });
  });
});

describe("a site's public path name, stored (S-197)", () => {
  let w: World;
  const root = () => ({ organizationId: w.a, actor: `user:${w.root}` });
  const ON = { suggest: true } as const;

  beforeAll(async () => {
    w = await makeWorld();
  }, 120_000);

  afterAll(async () => {
    await w.db.close();
    await w.testDb.drop();
  });

  async function current(siteId: string): Promise<string | null> {
    const [row] = await w.db.rows<{ name: string }>(sql`
      SELECT name FROM public.site_public_paths WHERE site_id = ${siteId}::uuid AND current`);
    return row?.name ?? null;
  }

  it("stores no name unless asked where this install serves no sites at a path", async () => {
    const made = await w.service.createSite(root(), { name: "Invented hosted site" });
    if (!made.ok) throw new Error("not made");
    expect(made.value.publicPath).toBe(null);
    expect(await current(made.value.id)).toBe(null);
  });

  it("gives a new site a name made from its own when none is asked for", async () => {
    const made = await w.service.createSite(root(), { name: "Invented Public Library" }, ON);
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    expect(made.value.publicPath).toBe("invented-public-library");
    expect(await current(made.value.id)).toBe("invented-public-library");
    // A second one with the same name gets the next free name.
    const again = await w.service.createSite(root(), { name: "Invented Public Library" }, ON);
    expect(again.ok && again.value.publicPath).toBe("invented-public-library-2");
    // The settings file's names are never suggested.
    const fixed = await w.service.createSite(
      root(),
      { name: "Archives" },
      { fixed: [{ name: "archives", siteId: SITE }], suggest: true },
    );
    expect(fixed.ok && fixed.value.publicPath).toBe("archives-2");
  });

  it("takes an asked-for name or none, and refuses a bad, reserved or taken one without making the site", async () => {
    const named = await w.service.createSite(root(), {
      name: "Invented cemetery walk",
      publicPath: "cemetery",
    });
    expect(named.ok && named.value.publicPath).toBe("cemetery");
    const none = await w.service.createSite(root(), {
      name: "Invented staff site",
      publicPath: null,
    });
    expect(none.ok && none.value.publicPath).toBe(null);
    if (none.ok) expect(await current(none.value.id)).toBe(null);
    const [{ count: before } = { count: "0" }] = await w.db.rows<{ count: string }>(
      sql`SELECT count(*)::text AS count FROM public.sites`,
    );
    for (const [publicPath, code] of [
      ["cemetery", "public_path_taken"],
      ["api", "reserved_public_path"],
      ["settings", "reserved_public_path"],
      ["Bad Name", "invalid_public_path"],
      ["../x", "invalid_public_path"],
      [12, "invalid_public_path"],
    ] as const) {
      const refused = await w.service.createSite(root(), { name: "Invented", publicPath });
      expect([publicPath, !refused.ok && refused.issues[0]?.code]).toEqual([publicPath, code]);
    }
    const fixedName = await w.service.createSite(
      root(),
      { name: "Invented", publicPath: "archives" },
      { fixed: [{ name: "archives", siteId: SITE }] },
    );
    expect(!fixedName.ok && fixedName.issues[0]?.code).toBe("public_path_taken");
    const [{ count: after } = { count: "0" }] = await w.db.rows<{ count: string }>(
      sql`SELECT count(*)::text AS count FROM public.sites`,
    );
    expect(after).toBe(before);
  });

  it("changes a name, keeps the old one sending links on, and lets a former name be taken over", async () => {
    const made = await w.service.createSite(root(), {
      name: "Invented reading room",
      publicPath: "reading",
    });
    if (!made.ok) throw new Error("not made");
    const site = made.value.id;
    const renamed = await w.service.setSitePublicPath(root(), {
      siteId: site,
      publicPath: "river-room",
    });
    expect(renamed).toEqual({
      ok: true,
      value: { organizationId: w.a, siteId: site, publicPath: "river-room" },
    });
    const stored = await listStoredPathSites(w.db);
    expect(stored.filter((s) => s.siteId === site).map((s) => [s.name, s.current])).toEqual([
      ["river-room", true],
      ["reading", false],
    ]);
    // Back to the old name: it is the site's own again, no copy.
    await w.service.setSitePublicPath(root(), { siteId: site, publicPath: "reading" });
    expect(
      (await listStoredPathSites(w.db))
        .filter((s) => s.siteId === site)
        .map((s) => [s.name, s.current]),
    ).toEqual([
      ["reading", true],
      ["river-room", false],
    ]);
    // Another site takes over the former name: the redirect ends.
    const other = await w.service.createSite(root(), {
      name: "Invented annex",
      publicPath: "river-room",
    });
    expect(other.ok && other.value.publicPath).toBe("river-room");
    // But never another site's address now.
    const taken = await w.service.setSitePublicPath(root(), {
      siteId: site,
      publicPath: "river-room",
    });
    expect(!taken.ok && taken.issues[0]?.code).toBe("public_path_taken");
    // Taking the address away removes its old names too: nothing to send them to.
    await w.service.setSitePublicPath(root(), { siteId: site, publicPath: null });
    expect((await listStoredPathSites(w.db)).filter((s) => s.siteId === site)).toEqual([]);
    const log = await w.db.rows<{ name: string | null }>(sql`
      SELECT name FROM public.site_public_path_events WHERE site_id = ${site}::uuid
      ORDER BY occurred_at, name`);
    expect(log.map((r) => r.name)).toEqual(["reading", "river-room", "reading", null]);
  });

  it("never loses an address when two sites claim one name at once", async () => {
    const sites: string[] = [];
    for (const n of [1, 2]) {
      const made = await w.service.createSite(root(), {
        name: `Invented racer ${String(n)}`,
        publicPath: `racer-${String(n)}`,
      });
      if (!made.ok) throw new Error("not made");
      sites.push(made.value.id);
    }
    for (let round = 0; round < 5; round += 1) {
      const name = `contested-${String(round)}`;
      const results = await Promise.all(
        sites.map((siteId) => w.service.setSitePublicPath(root(), { siteId, publicPath: name })),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      for (const r of results) {
        if (!r.ok) expect(r.issues[0]?.code).toBe("public_path_taken");
      }
      for (const siteId of sites) expect(await current(siteId)).not.toBe(null);
    }
  });

  it("refuses a change that doesn't say the new name (null takes the address away)", async () => {
    const refused = await w.service.setSitePublicPath(root(), { siteId: w.a2 });
    expect(!refused.ok && refused.issues[0]?.code).toBe("invalid_request");
  });

  it("is for system managers and the site's own manager, and a site the settings file lists is changed there", async () => {
    // A site manager's reach is their own site (S-3340, D-1505).
    const far = await w.service.setSitePublicPath(
      { organizationId: w.a, actor: `user:${w.manager}` },
      { siteId: w.a2, publicPath: "hijack" },
    );
    expect(!far.ok && far.issues[0]?.code).toBe("unknown_site");
    for (const who of [w.cataloger, w.stranger]) {
      const refused = await w.service.setSitePublicPath(
        { organizationId: who === w.stranger ? w.b : w.a, actor: `user:${who}` },
        { siteId: w.a1, publicPath: "hijack" },
      );
      expect(refused.ok).toBe(false);
      const made = await w.service.createSite(
        { organizationId: w.a, actor: `user:${who}` },
        { name: "Invented", publicPath: "hijack" },
      );
      expect(made.ok).toBe(false);
    }
    const listed = await w.service.listSitePublicPaths({
      organizationId: w.a,
      actor: `user:${w.manager}`,
    });
    expect(listed.ok).toBe(false);
    const fixed = await w.service.setSitePublicPath(
      root(),
      { siteId: w.a1, publicPath: "elsewhere" },
      { fixed: [{ name: "archives", siteId: w.a1 }] },
    );
    expect(!fixed.ok && fixed.issues[0]?.code).toBe("public_path_fixed");
    const fixedNone = await w.service.setSitePublicPath(
      root(),
      { siteId: w.a1, publicPath: null },
      { fixed: [{ name: "archives", siteId: w.a1 }] },
    );
    expect(!fixedNone.ok && fixedNone.issues[0]?.code).toBe("public_path_fixed");
    expect(await current(w.a1)).not.toBe("hijack");
  });

  it("is refused by the database outside the name's shape, and the change log never changes", async () => {
    await expect(
      w.db.execute(sql`
        INSERT INTO public.site_public_paths (name, organization_id, site_id, current, changed_by)
        VALUES ('../admin', ${w.a}::uuid, ${w.a2}::uuid, false, ${w.root}::uuid)`),
    ).rejects.toThrow(/site_public_paths_name_shape/);
    await expect(
      w.db.execute(sql`UPDATE public.site_public_path_events SET name = 'x'`),
    ).rejects.toThrow(/never changed/);
  });

  it("is read by the one-request front: the site's bare name and a former name are sent on", async () => {
    const made = await w.service.createSite(root(), {
      name: "Invented map room",
      publicPath: "maps-old",
    });
    if (!made.ok) throw new Error("not made");
    // "maps" is the admin's: refused; another name instead.
    const reserved = await w.service.setSitePublicPath(root(), {
      siteId: made.value.id,
      publicPath: "maps",
    });
    expect(!reserved.ok && reserved.issues[0]?.code).toBe("reserved_public_path");
    await w.service.setSitePublicPath(root(), { siteId: made.value.id, publicPath: "map-room" });
    const env = {
      NODE_ENV: "development",
      OCULUS_ORIGINS: ADMIN,
      OCULUS_ADMIN_ORIGIN: ADMIN,
      OCULUS_SECRET_KEY: FAKE_TEST_SECRET_KEY,
      OCULUS_FILES_DIR: mkdtempSync(join(tmpdir(), "oculus-s197-files-")),
      OCULUS_DATABASE_URL: w.testDb.url,
      // Only named for the stored names to be served; the redirects answer before it is opened.
      OCULUS_PUBLIC_DATABASE_URL: w.testDb.url,
    };
    const said: string[] = [];
    const ask = (url: string) =>
      answerCgiRequest({ method: "GET", url, headers: {} }, env, (line) => said.push(line));
    expect(await ask("/map-room")).toMatchObject({
      status: 308,
      headers: { location: "/map-room/" },
    });
    expect(await ask("/maps-old/items/1?x=2")).toMatchObject({
      status: 308,
      headers: { location: "/map-room/items/1?x=2" },
    });
    expect(said).toEqual([]);
    // The settings file wins: map-room given there to another site.
    const withFile = { ...env, OCULUS_PATH_SITES: `map-room=${w.a2}` };
    const answer = await answerCgiRequest(
      { method: "GET", url: "/maps-old/", headers: {} },
      withFile,
      () => undefined,
    );
    // map-room is now the file's (another site): the stored site has no name
    // here, so its former name has nowhere to go and isn't redirected.
    expect(answer.headers.location).toBeUndefined();
  }, 60_000);
});
