// Which answers the web server may keep a copy of (S-186a, D-254).
import { describe, expect, it } from "vitest";
import { assetVersion, staticMarkOf } from "./static-cache.js";

const CSS = Buffer.from("body{color:red}");
const V = assetVersion(CSS);
const ok = (url: string, extra: Partial<Parameters<typeof staticMarkOf>[0]> = {}) =>
  staticMarkOf({ method: "GET", url, status: 200, headers: {}, body: CSS, ...extra });

describe("staticMarkOf", () => {
  it("is 16 hex digits of the content's SHA-256", () => {
    expect(V).toMatch(/^[0-9a-f]{16}$/);
    expect(assetVersion("body{color:red}")).toBe(V);
  });

  it("marks a versioned address only at its content's own version", () => {
    expect(ok(`/site.css?v=${V}`)).toBe("versioned");
    expect(ok(`/site/zoom.js?v=${V}`)).toBe("versioned");
    expect(ok(`/site/search.js?v=${V}`)).toBe("versioned");
    expect(ok("/site.css")).toBeUndefined();
    expect(ok("/site.css?v=0000000000000000")).toBeUndefined();
    expect(ok(`/site.css?v=${V}&x=1`)).toBeUndefined();
    expect(ok(`/site.css?v=${V.toUpperCase()}`)).toBeUndefined();
    expect(ok(`/other.css?v=${V}`)).toBeUndefined();
  });

  it("marks fixed files asked for without a query", () => {
    for (const path of [
      "/site/fonts/Inter-Regular.woff2",
      "/site/artifact-icons/photograph.svg",
      "/favicon.ico",
      "/oculus-icon.svg",
      "/apple-touch-icon.png",
    ]) {
      expect(ok(path)).toBe("fixed");
      expect(ok(`${path}?a=1`)).toBeUndefined();
    }
    for (const path of [
      "/site/fonts/../x.woff2",
      "/site/fonts/a/b.woff2",
      "/site/logo",
      "/site/media/1",
      "/site/images/a/b",
      "/items/1",
      "/",
      "/site/fonts/.x.woff2",
    ]) {
      expect(ok(path)).toBeUndefined();
    }
  });

  it("never marks anything but a GET's 200 without a cookie and with a body", () => {
    expect(ok("/favicon.ico", { method: "HEAD" })).toBeUndefined();
    expect(ok("/favicon.ico", { method: "POST" })).toBeUndefined();
    expect(ok("/favicon.ico", { status: 304 })).toBeUndefined();
    expect(ok("/favicon.ico", { status: 403 })).toBeUndefined();
    expect(ok("/favicon.ico", { headers: { "Set-Cookie": "a=b" } })).toBeUndefined();
    expect(ok("/favicon.ico", { body: Buffer.alloc(0) })).toBeUndefined();
  });
});
