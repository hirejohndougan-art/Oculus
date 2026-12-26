// S-996: a site's own pictures (its home page's) kept for the web server at
// the version its pages link, through index.php, a real Oculus and a real
// database: kept only where a public card would be, and gone when the picture
// is removed, replaced or found infected. Every value is invented.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startFakeClamd } from "../../service/src/clamd.fixtures.js";
import { makeJpeg, noisePng, webpHeader } from "../../service/src/images.fixtures.js";
import { loadAdminFiles } from "./admin-files.js";
import { buildAdminServer } from "./admin-server.js";
import { hasPhpCurl, makeSavedFront, type SavedFront } from "./saved-front.fixtures.js";
import { ok } from "./staff-api.fixtures.js";
import { clearCardCopies, removeOldCardCopies } from "./static-cache.js";

let f: SavedFront;
let banner = { id: "", version: 0 };

const kept = (name = "archives") => {
  try {
    return readdirSync(join(f.web, "oculus-cache", name, "card", "media")).sort();
  } catch {
    return [];
  }
};
async function upload(bytes: Uint8Array, site = f.w.a1): Promise<{ id: string; version: number }> {
  const sent = await f.staff(
    f.w.root,
    "POST",
    `/api/sites/${site}/media?description=${encodeURIComponent("An invented banner")}`,
    bytes,
  );
  expect(sent.status, sent.body).toBe(201);
  return (JSON.parse(sent.body) as { media: { id: string; version: number } }).media;
}
const at = (media: { id: string; version: number }, name = "archives") =>
  `/${name}/site/media/${media.id}?v=${String(media.version)}`;

describe.skipIf(!hasPhpCurl())("a site's own pictures kept for the web server (S-996)", () => {
  beforeAll(async () => {
    f = await makeSavedFront();
    banner = await upload(makeJpeg(120, 40));
    const draft = ok(await f.w.service.readSiteDesignDraft(f.as, f.w.a1));
    ok(
      await f.w.service.saveSitePagesDraft(
        f.as,
        f.w.a1,
        {
          pages: [
            {
              id: randomUUID(),
              title: "Welcome",
              address: "/",
              blocks: [{ type: "media", mediaId: banner.id, description: "An invented quay" }],
            },
          ],
        },
        { expectedVersion: draft.pages?.version ?? 0 },
      ),
    );
    ok(await f.w.service.publishSiteDesign(f.as, f.w.a1));
  }, 120_000);
  afterAll(async () => {
    await f.close();
  });
  beforeEach(() => {
    clearCardCopies(f.web);
  });

  it("keeps the picture its home page links, byte for byte, by its own kind", async () => {
    const home = await f.ask("/archives/");
    const src = /src="(\/archives\/site\/media\/[^"]+)"/.exec(home.body)?.[1];
    expect(src).toBe(at(banner));
    const sent = await f.ask(at(banner));
    expect([sent.status, sent.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect(sent.headers.get("cache-control")).toBe("private, no-store");
    // What Oculus tells index.php never reaches a browser.
    for (const name of ["x-oculus-static", "x-oculus-card-copy"]) {
      expect(sent.headers.get(name), name).toBeNull();
    }
    expect(kept()).toEqual([`${banner.id}-${String(banner.version)}.jpg`]);
    const file = join(f.web, "oculus-cache", "archives", "card", "media", kept()[0] ?? "");
    expect(readFileSync(file).equals(makeJpeg(120, 40))).toBe(true);
    // A big one comes to index.php in a file or whole: kept either way.
    const big = await upload(noisePng(700, 500));
    await f.ask(at(big));
    expect(kept()).toEqual([`${big.id}-${String(big.version)}.png`]);
    const webp = await upload(webpHeader(40, 30));
    await f.ask(at(webp));
    expect(kept()).toEqual([`${webp.id}-${String(webp.version)}.webp`]);
  });

  it("keeps no other version, other site's picture or made-up one", async () => {
    const theirs = await upload(makeJpeg(30, 30), f.w.a2);
    for (const uri of [
      `/archives/site/media/${banner.id}`,
      at({ ...banner, version: banner.version + 1 }),
      `${at(banner)}&x=1`,
      `/archives/site/media/${banner.id}?v=0${String(banner.version)}`,
      at(theirs),
      at({ id: randomUUID(), version: 1 }),
    ]) {
      await f.ask(uri);
      expect([uri, kept()]).toEqual([uri, []]);
    }
    await f.ask(at(theirs, "library"));
    expect([kept(), kept("library")]).toEqual([[], [`${theirs.id}-${String(theirs.version)}.jpg`]]);
  });

  it("clears it when it is described again, removed or replaced", async () => {
    const old = await upload(makeJpeg(50, 50));
    await f.ask(at(old));
    expect(kept()).toHaveLength(1);
    const path = `/api/sites/${f.w.a1}/media/${old.id}`;
    const again = await f.staff(
      f.w.root,
      "PUT",
      `${path}/description`,
      { description: "An invented pier" },
      { "if-match": `"v${String(old.version)}"` },
    );
    expect([again.status, kept()]).toEqual([200, []]);
    // Its old version is still answered, never kept.
    await f.ask(at(old));
    expect(kept()).toEqual([]);
    await f.ask(at({ ...old, version: old.version + 1 }));
    expect(kept()).toHaveLength(1);
    expect((await f.staff(f.w.root, "DELETE", path)).status).toBe(200);
    expect(kept()).toEqual([]);
    expect((await f.ask(at({ ...old, version: old.version + 1 }))).status).toBe(404);
    expect(kept()).toEqual([]);
  });

  it("keeps none removed while it was being sent", async () => {
    const gone = await upload(makeJpeg(60, 50));
    f.during(at(gone), async () => {
      const path = `/api/sites/${f.w.a1}/media/${gone.id}`;
      expect((await f.staff(f.w.root, "DELETE", path)).status).toBe(200);
    });
    expect((await f.ask(at(gone))).status).toBe(200);
    expect(kept()).toEqual([]);
  });

  it("keeps none of a site that isn't open to everyone", async () => {
    await f.ask(at(banner));
    expect(kept()).toHaveLength(1);
    const access = `/api/sites/${f.w.a1}/public-access`;
    const set = async (to: string, headers: Record<string, string>) => {
      const done = await f.staff(f.w.root, "PUT", access, { access: to }, headers);
      expect(done.status, done.body).toBe(200);
      return { "if-match": done.headers.get("etag") ?? "" };
    };
    const now = await set("restricted", { "if-none-match": "*" });
    expect(kept()).toEqual([]);
    await f.ask(at(banner));
    expect(kept()).toEqual([]);
    await set("open", now);
  });

  it("clears it when the scan finds it infected", async () => {
    await f.ask(at(banner));
    expect(kept()).toHaveLength(1);
    const admin = mkdtempSync(join(tmpdir(), "oculus-s996-"));
    mkdirSync(join(admin, "assets"));
    writeFileSync(join(admin, "index.html"), "<!doctype html><title>Oculus</title>");
    const clamd = await startFakeClamd({ mode: "found", tcp: true });
    // The background job, with a scanner: what has no result yet is scanned at its start.
    const { host, port } = clamd.address as { host: string; port: number };
    const job = await buildAdminServer({
      db: f.w.db,
      env: { ...f.env, OCULUS_CLAMD_HOST: host, OCULUS_CLAMD_PORT: String(port) },
      adminFiles: loadAdminFiles(admin),
      log: () => undefined,
      warn: () => undefined,
      housekeeping: false,
    });
    try {
      await expect.poll(() => kept(), { timeout: 15_000 }).toEqual([]);
    } finally {
      await job.close();
      await clamd.close();
      rmSync(admin, { recursive: true, force: true });
    }
  }, 40_000);

  it("keeps none the scanner hasn't found clean yet", async () => {
    const clamd = await startFakeClamd({ mode: "silent", tcp: true });
    const { host, port } = clamd.address as { host: string; port: number };
    const scanned = await makeSavedFront({
      env: { OCULUS_CLAMD_HOST: host, OCULUS_CLAMD_PORT: String(port) },
    });
    const usual = f;
    f = scanned;
    try {
      const waiting = await upload(makeJpeg(33, 44));
      expect((await f.ask(at(waiting))).status).toBe(404);
      expect(kept()).toEqual([]);
    } finally {
      f = usual;
      await clamd.close();
      await scanned.close();
    }
  }, 60_000);

  it("is deleted by the cron run after six hours, as a page is", async () => {
    await f.ask(at(await upload(makeJpeg(70, 20))));
    const hour = 3_600_000;
    removeOldCardCopies(f.web, hour, Date.now() + 5 * hour);
    expect(kept()).toHaveLength(1);
    removeOldCardCopies(f.web, hour, Date.now() + 7 * hour);
    expect(kept()).toEqual([]);
  });
});
