// Usage statistics (T-151, D-631): the counter leaves bots and prefetches
// out, keeps no visitor's address, counts referring sites by host only,
// counts searches by their words, and writes in one batch.
import { describe, expect, it } from "vitest";
import { UsageCounter, isVisitor, referrerHost, searchWords } from "./usage-counter.js";

const ORG = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const SITE = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const REC = "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const browser = { "user-agent": "Mozilla/5.0 (Macintosh) InventedBrowser/2.0" };

describe("the usage counter (T-151)", () => {
  it("tells visitors from bots, scripts and prefetches", () => {
    expect(isVisitor({ method: "GET", headers: browser })).toBe(true);
    for (const agent of [
      "Googlebot/2.1",
      "Mozilla/5.0 (compatible; bingbot/2.0)",
      "curl/8.0",
      "python-requests/2.31",
      "facebookexternalhit/1.1",
      "",
    ]) {
      expect(isVisitor({ method: "GET", headers: { "user-agent": agent } }), agent).toBe(false);
    }
    expect(isVisitor({ method: "HEAD", headers: browser })).toBe(false);
    expect(isVisitor({ method: "GET", headers: { ...browser, "sec-purpose": "prefetch" } })).toBe(
      false,
    );
  });

  it("keeps a referring site's host only, never the site itself", () => {
    expect(
      referrerHost("https://www.Example.org/some/page?q=secret", "https://archive.example.net"),
    ).toBe("example.org");
    expect(referrerHost("https://archive.example.net/search", "https://archive.example.net")).toBe(
      undefined,
    );
    expect(referrerHost("javascript:alert(1)", undefined)).toBe(undefined);
    expect(referrerHost("not a url", undefined)).toBe(undefined);
  });

  it("counts searches by their words, lower case and trimmed", () => {
    expect(searchWords("  Galveston   STORM\t1900 ")).toBe("galveston storm 1900");
    expect(searchWords("x".repeat(300))).toHaveLength(100);
    expect(searchWords("\u0000\u0007")).toBe("");
  });

  it("adds up what it counts and writes it in one batch, then nothing more", async () => {
    const writes: unknown[][] = [];
    const counter = new UsageCounter({
      write: async (rows) => {
        writes.push([...rows]);
        await Promise.resolve();
      },
      flushMs: 0,
      now: () => Date.parse("2026-12-21T10:00:00Z"),
    });
    const hit = { organizationId: ORG, siteId: SITE, kind: "view" as const, subject: REC };
    counter.count(
      { method: "GET", headers: { ...browser, referer: "https://news.example.com/a" } },
      hit,
      "https://archive.example.net",
    );
    counter.count({ method: "GET", headers: browser }, hit, "https://archive.example.net");
    counter.count({ method: "GET", headers: { "user-agent": "Googlebot" } }, hit);
    counter.count(
      { method: "GET", headers: browser },
      { organizationId: ORG, siteId: SITE, kind: "search", subject: "  Storm " },
    );
    counter.count(
      { method: "GET", headers: browser },
      { organizationId: ORG, siteId: SITE, kind: "search", subject: "   " },
    );
    await counter.flush();
    await counter.flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual(
      expect.arrayContaining([
        {
          organizationId: ORG,
          siteId: SITE,
          day: "2026-12-21",
          kind: "view",
          subject: REC,
          count: 2,
        },
        {
          organizationId: ORG,
          siteId: SITE,
          day: "2026-12-21",
          kind: "referrer",
          subject: "news.example.com",
          count: 1,
        },
        {
          organizationId: ORG,
          siteId: SITE,
          day: "2026-12-21",
          kind: "search",
          subject: "storm",
          count: 1,
        },
      ]),
    );
    expect(writes[0]).toHaveLength(3);
  });

  it("counts a label scan by its record ID, with no referring site (T-166)", async () => {
    const writes: unknown[][] = [];
    const counter = new UsageCounter({
      write: async (rows) => {
        writes.push([...rows]);
        await Promise.resolve();
      },
      flushMs: 0,
      now: () => Date.parse("2026-12-21T10:00:00Z"),
    });
    counter.count(
      { method: "GET", headers: { ...browser, referer: "https://news.example.com/a" } },
      { organizationId: ORG, siteId: SITE, kind: "scan", subject: REC },
      "https://archive.example.net",
    );
    await counter.flush();
    expect(writes).toEqual([
      [
        {
          organizationId: ORG,
          siteId: SITE,
          day: "2026-12-21",
          kind: "scan",
          subject: REC,
          count: 1,
        },
      ],
    ]);
  });

  it("holds at most so many counters between writes, and drops a failed write's", async () => {
    const errors: unknown[] = [];
    const counter = new UsageCounter({
      write: () => Promise.reject(new Error("down")),
      flushMs: 0,
      maxKeys: 2,
      onError: (e) => errors.push(e),
    });
    for (const subject of ["a", "b", "c"]) {
      counter.count(
        { method: "GET", headers: browser },
        { organizationId: ORG, siteId: SITE, kind: "search", subject },
      );
    }
    expect(counter.waiting).toBe(2);
    await counter.flush();
    expect(errors).toHaveLength(1);
    expect(counter.waiting).toBe(0);
  });
});
