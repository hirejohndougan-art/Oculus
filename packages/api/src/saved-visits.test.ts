// S-1004 (D-983): visits to saved pages, noted by index.php, added up by the
// background job; and the copies' age in the same job. Invented values.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UsageCount } from "@oculus/db/on-demand";
import { answerWithServer } from "./cgi.js";
import { testServer } from "./test-server.fixtures.js";
import { countSavedVisits, savedVisitCounts, savedVisitsFile } from "./saved-visits.js";
import {
  isPlainVisitor,
  isStrayRequest,
  MAX_PAGE_COPY_BYTES,
  PAGE_COPY_HEADER,
  pageCopyKind,
  removeOldCardCopies,
  savedPagesState,
  setSavedPages,
  staticMarkOf,
} from "./static-cache.js";

const ORG = "00000000-0000-4000-8000-00000000000a";
const SITE = "00000000-0000-4000-8000-00000000000b";
const RECORD = "11111111-1111-4111-8111-111111111111";
const place = { organizationId: ORG, siteId: SITE };
const note = (visit: object, more: object = {}) =>
  `${JSON.stringify({ d: "2026-12-25", visit: { ...place, ...visit }, ...more })}\n`;

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-s1004-visits-"));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("visits to saved pages (S-1004)", () => {
  it("adds them up as Oculus counts its own, and passes over anything else", () => {
    const day = "2026-12-25";
    expect(
      savedVisitCounts(
        note({ kind: "page", subject: "/about" }) +
          note({ kind: "page", subject: "/about" }, { from: "example.org" }) +
          note({ kind: "view", subject: RECORD }) +
          "not json\nnull\n{}\n" +
          note({ kind: "download", subject: RECORD }) +
          note({ kind: "view", subject: "/about" }) +
          note({ kind: "page", subject: "" }) +
          note({ kind: "page", subject: "/x", siteId: "x" }) +
          note({ kind: "page", subject: "/about" }, { d: "today" }),
      ),
    ).toEqual([
      { ...place, day, kind: "page", subject: "/about", count: 2 },
      { ...place, day, kind: "referrer", subject: "example.org", count: 1 },
      { ...place, day, kind: "view", subject: RECORD, count: 1 },
    ]);
  });

  it("counts each once, even when the counts can't be written, and never follows a link", async () => {
    const file = savedVisitsFile({ HOME: dir });
    expect(file).toBe(join(dir, ".oculus-saved-visits"));
    const wrote: UsageCount[][] = [];
    const write = (rows: readonly UsageCount[]) => {
      wrote.push([...rows]);
      return Promise.resolve();
    };
    expect(await countSavedVisits(file, write)).toBe(0);
    writeFileSync(file, note({ kind: "page", subject: "/" }));
    expect(await countSavedVisits(file, write)).toBe(1);
    expect(await countSavedVisits(file, write)).toBe(0);
    expect(wrote).toHaveLength(1);
    writeFileSync(file, note({ kind: "page", subject: "/" }));
    await expect(countSavedVisits(file, () => Promise.reject(new Error("down")))).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
    const outside = join(dir, "outside");
    writeFileSync(outside, note({ kind: "page", subject: "/" }));
    symlinkSync(outside, file);
    expect(await countSavedVisits(file, write)).toBe(0);
    expect(existsSync(outside)).toBe(true);
    rmSync(outside);
  });
});

describe("the addresses whose pages may be saved (S-1004)", () => {
  it("is one spelling each of a page, a list and a record", () => {
    expect(pageCopyKind("/", false)).toEqual({ kind: "page" });
    expect(pageCopyKind("/about/our-board", false)).toEqual({ kind: "page" });
    expect(pageCopyKind("/exhibits/touching-history", false)).toEqual({ kind: "page" });
    expect(pageCopyKind("/browse?page=12", true)).toEqual({ kind: "list" });
    expect(pageCopyKind(`/records/${RECORD}`, true)).toEqual({ kind: "record", recordId: RECORD });
    for (const [url, routed] of [
      ["/account", true],
      ["/search", true],
      ["/browse?page=0", true],
      ["/browse?page=2&x", true],
      ["/about?x", false],
      ["/ABOUT", false],
      ["/about/", false],
      ["/a%62out", false],
      ["//about", false],
      [`/records/${RECORD}/files/${RECORD}`, true],
      [`/records/${RECORD}`, false],
      // A preview link, whatever its secret looks like, and a touch screen.
      ["/preview", false],
      [`/preview/${"a1".repeat(21)}b`, false],
      [`/preview/${"a1".repeat(21)}b/depot`, false],
      ["/exhibits/railroads/touch", false],
      ["/exhibits/railroads/touch/depot", false],
    ] as const) {
      expect(pageCopyKind(url, routed), url).toBeUndefined();
    }
  });

  it("is for a visitor without any of Oculus's cookies", () => {
    expect(isPlainVisitor(undefined)).toBe(true);
    expect(isPlainVisitor("a=b")).toBe(true);
    expect(isPlainVisitor("a=b; __Host-oculus_popups=x")).toBe(false);
    expect(isPlainVisitor("__host-OCULUS_session=x")).toBe(false);
    expect(isPlainVisitor(["a=b"])).toBe(false);
    // Visitor analytics' own (T-203) make nobody else's page.
    expect(isPlainVisitor("a=b; __Host-oculus_insights=x.y")).toBe(true);
    expect(isPlainVisitor("__Host-oculus_insights_choice=all; __Host-oculus_insights=x")).toBe(
      true,
    );
    expect(isPlainVisitor("__Host-oculus_insights_choice=maybe")).toBe(false);
    // The search view draws only the search page (S-1422).
    expect(isPlainVisitor("__Host-oculus_search_view=research")).toBe(true);
    expect(isPlainVisitor("__Host-oculus_search_view=other")).toBe(false);
    expect(isPlainVisitor("__Host-oculus_insights=x; __Host-oculus_session=y")).toBe(false);
  });

  it("marks only a whole page Oculus said may be saved", () => {
    const mark = (over: Partial<Parameters<typeof staticMarkOf>[0]> = {}) =>
      staticMarkOf({
        method: "GET",
        url: "/about",
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8", [PAGE_COPY_HEADER]: "{}" },
        body: Buffer.from("<p>"),
        ...over,
      });
    expect(mark()).toBe("page");
    expect(mark({ headers: { "content-type": "text/html" } })).toBeUndefined();
    expect(
      mark({ headers: { "content-type": "application/json", [PAGE_COPY_HEADER]: "{}" } }),
    ).toBe(undefined);
    expect(mark({ status: 404 })).toBeUndefined();
    expect(mark({ method: "HEAD" })).toBeUndefined();
    expect(mark({ body: Buffer.alloc(MAX_PAGE_COPY_BYTES + 1) })).toBeUndefined();
  });

  it("deletes a saved page only past the longest time one is shown", () => {
    const web = join(dir, "web");
    const folder = join(web, "oculus-cache", "archives", "card", "page");
    mkdirSync(folder, { recursive: true });
    for (const [name, hours] of [
      [".htnew.json", 2],
      [".htold.json", 7],
    ] as const) {
      writeFileSync(join(folder, name), "{}");
      const at = Date.now() / 1000 - hours * 3600;
      utimesSync(join(folder, name), at, at);
    }
    expect(removeOldCardCopies(web)).toBe(1);
    expect(readdirSync(folder)).toEqual([".htnew.json"]);
    rmSync(web, { recursive: true, force: true });
  });
});

describe("turning saved pages off and clearing them (S-1004)", () => {
  it("counts them, clears them, and leaves a mark the front reads", () => {
    const web = join(dir, "switch");
    const folder = join(web, "oculus-cache", "archives", "card", "page");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `.ht${"a".repeat(64)}.json`), "{}");
    writeFileSync(join(folder, "other.tmp"), "");
    const env = { OCULUS_WEB_DIR: web };
    expect(savedPagesState(env)).toEqual({ on: true, serverOff: false, pages: 1 });
    expect(setSavedPages(env, false)).toBe(true);
    expect(existsSync(join(web, "oculus-cache", ".pages-off"))).toBe(true);
    expect(savedPagesState(env)).toEqual({ on: false, serverOff: false, pages: 0 });
    expect(setSavedPages(env, true)).toBe(true);
    expect(savedPagesState({ ...env, OCULUS_PAGE_COPIES: "off" })).toEqual({
      on: true,
      serverOff: true,
      pages: 0,
    });
    // No front that keeps pages: nothing to show, nothing to set.
    expect(savedPagesState({})).toBeUndefined();
    expect(setSavedPages({}, true)).toBe(false);
  });

  it("keeps the copies through a bot's request for a program Oculus never had", async () => {
    for (const url of [
      "/wp-login.php",
      "/archives/xmlrpc.php?rsd",
      "/a/b.asp",
      "/x.PHP7",
      "/archives/site/insights/hit",
      "/site/insights/choice",
      // Nor any address no change is ever sent to (S-1424).
      "/",
      "/archives/",
      "/archives/login",
      "/a.phpx",
      "/x?y=/api/records",
      "/archives/exhibits/site/one",
    ]) {
      expect(isStrayRequest(url), url).toBe(true);
    }
    for (const url of [
      "/api/x.php",
      "/api/x?y=a.php",
      "/API/records/1",
      "/archives/site/forms/1",
      "/archives/deed-of-gift/link?t=1",
      "/site/unlock",
      "/api/mcp",
      // Spelled so a route may still read it as the staff API's.
      "/%61pi/records/1/withdraw/x.php",
      "/api%2Frecords/1/x.php",
      "/archives/x;.php",
    ]) {
      expect(isStrayRequest(url), url).toBe(false);
      for (const method of ["GET", "HEAD", "OPTIONS", "PROPFIND"]) {
        expect(isStrayRequest(url, method), `${method} ${url}`).toBe(true);
      }
    }
    const web = join(dir, "stray");
    const card = join(web, "oculus-cache", "archives", "card");
    mkdirSync(card, { recursive: true });
    const { app } = await testServer({}, []);
    try {
      const post = (url: string) =>
        answerWithServer(
          app,
          undefined,
          { kind: "other" },
          "POST",
          { method: "POST", url, headers: { host: "localhost" } },
          undefined,
          undefined,
          { OCULUS_WEB_DIR: web },
        );
      await post("/wp-login.php");
      expect(existsSync(card)).toBe(true);
      await post("/api/anything");
      expect(existsSync(card)).toBe(false);
    } finally {
      await app.close();
    }
  });
});
