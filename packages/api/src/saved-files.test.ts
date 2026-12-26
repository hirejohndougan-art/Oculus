// S-1290: the rest of a page's fixed files, and a site's own icon, kept for the
// web server through index.php, a real Oculus and a real database: each at an
// address that changes with its contents, and nothing of a locked site's own.
// Every value is invented.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pngOf } from "../../service/src/images.fixtures.js";
import { hasPhpCurl, makeSavedFront, type SavedFront } from "./saved-front.fixtures.js";
import { IN_PERSON_HREF } from "./public-item-parts.js";
import { assetVersion, clearCardCopies, removeOldCardCopies } from "./static-cache.js";

let f: SavedFront;
const cache = (...path: string[]) => join(f.web, "oculus-cache", "archives", ...path);
const kept = (folder: string) => {
  try {
    return readdirSync(cache("card", folder)).sort();
  } catch {
    return [];
  }
};
/** A file's address at the version of what Oculus sends, before a path site's own addresses go in. */
async function versioned(path: string): Promise<string> {
  const sent = await f.ask(`/archives${path}`);
  expect([path, sent.status]).toEqual([path, 200]);
  return `/archives${path}?v=${assetVersion(sent.body.replaceAll("/archives/", "/"))}`;
}
async function access(to: string): Promise<void> {
  const at = `/api/sites/${f.w.a1}/public-access`;
  const tag = (await f.staff(f.w.root, "GET", at)).headers.get("etag");
  const done = await f.staff(
    f.w.root,
    "PUT",
    at,
    { access: to },
    tag === null ? { "if-none-match": "*" } : { "if-match": tag },
  );
  expect(done.status, done.body).toBe(200);
}

describe.skipIf(!hasPhpCurl())("the rest of a page's fixed files kept (S-1290)", () => {
  beforeAll(async () => {
    f = await makeSavedFront();
  }, 120_000);
  afterAll(async () => {
    await f.close();
  });
  beforeEach(() => {
    clearCardCopies(f.web);
  });

  it("keeps the scripts and styles every site shares at their own version", async () => {
    for (const path of ["/site/tags.js", "/site/insights.js", "/site/in-person.css"]) {
      const at = await versioned(path);
      const sent = await f.ask(at);
      expect(sent.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(sent.headers.get("x-oculus-static")).toBeNull();
      const file = cache("v", at.slice(-16), path.slice(1));
      expect(readFileSync(file, "utf8")).toBe(sent.body);
      // Another version's address is never kept.
      await f.ask(`/archives${path}?v=0123456789abcdef`);
    }
    expect(existsSync(cache("v", "0123456789abcdef"))).toBe(false);
    // As the pages link it.
    expect(await versioned("/site/in-person.css")).toBe(`/archives${IN_PERSON_HREF}`);
  });

  it("keeps the page builder's stylesheet with the cards, on an open site alone", async () => {
    const at = await versioned("/site/blueprint.css");
    const file = `${at.slice(-16)}.css`;
    expect(kept("style")).toEqual([]);
    const sent = await f.ask(at);
    expect(sent.headers.get("x-oculus-card-copy")).toBeNull();
    expect(kept("style")).toEqual([file]);
    expect(readFileSync(cache("card", "style", file), "utf8")).toBe(sent.body);
    expect(existsSync(cache("v", at.slice(-16)))).toBe(false);
    await access("restricted");
    expect(kept("style")).toEqual([]);
    const locked = await f.ask(at);
    // The locked page still has its look; its visitors' browsers keep it as before.
    expect(locked.status).toBe(200);
    expect(locked.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(kept("style")).toEqual([]);
    expect(existsSync(cache("v", at.slice(-16)))).toBe(false);
    await access("open");
    // One locked while the file was being sent isn't kept either.
    f.during(at, () => access("restricted"));
    await f.ask(at);
    expect(kept("style")).toEqual([]);
    await access("open");
  });

  it("deletes the stylesheet's copy after six hours, as a page's", async () => {
    await f.ask(await versioned("/site/blueprint.css"));
    const hour = 3_600_000;
    removeOldCardCopies(f.web, hour, Date.now() + 5 * hour);
    expect(kept("style")).toHaveLength(1);
    removeOldCardCopies(f.web, hour, Date.now() + 7 * hour);
    expect(kept("style")).toEqual([]);
  });

  it("links a site's own icon at its version, so it is kept, and anew when it changes", async () => {
    const icons = async () =>
      [
        ...(await f.ask("/archives/search")).body.matchAll(
          /<link rel="(?:apple-touch-)?icon" href="([^"]+)"/g,
        ),
      ].map((m) => m[1] ?? "");
    expect(await icons()).toContain("/archives/favicon.ico");
    const upload = async (mark: number) => {
      const sent = await f.staff(
        f.w.root,
        "POST",
        `/api/sites/${f.w.a1}/media?description=${encodeURIComponent("An invented emblem")}`,
        pngOf(64, 64, new Uint8Array([mark])),
      );
      expect(sent.status, sent.body).toBe(201);
      return (JSON.parse(sent.body) as { media: { id: string; version: number } }).media;
    };
    const icon = await upload(1);
    const path = `/api/sites/${f.w.a1}/search`;
    const chosen = await f.staff(
      f.w.root,
      "PUT",
      path,
      { indexing: "allow", description: "", favicon: icon.id },
      { "if-none-match": "*" },
    );
    expect(chosen.status, chosen.body).toBe(200);
    const at = `/archives/site/media/${icon.id}?v=`;
    expect(await icons()).toEqual([`${at}1`, `${at}1`]);
    expect((await f.ask(`${at}1`)).status).toBe(200);
    expect(kept("media")).toEqual([`${icon.id}-1.png`]);
    const again = await f.staff(
      f.w.root,
      "PUT",
      `/api/sites/${f.w.a1}/media/${icon.id}/description`,
      { description: "An invented crest" },
      { "if-match": '"v1"' },
    );
    expect([again.status, kept("media")]).toEqual([200, []]);
    expect(await icons()).toEqual([`${at}2`, `${at}2`]);
    // Behind a lock, it isn't kept.
    await access("restricted");
    await f.ask(`${at}2`);
    expect(kept("media")).toEqual([]);
    await access("open");
  });
});
