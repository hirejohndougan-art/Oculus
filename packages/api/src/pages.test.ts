// Server-built pages (T-080a, D-147): every value escaped, only html``
// markup goes in as markup, a page reply only from pageReply, and pages
// asked for only by requests that want HTML. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  html,
  isPageReply,
  PAGE_SECURITY_HEADERS,
  pageReply,
  pageSecurityHeaders,
  SafeHtml,
  wantsPage,
} from "./pages.js";

describe("html``", () => {
  it("escapes every interpolated value as text", () => {
    const name = `<script>alert("x")</script> & 'friends'`;
    expect(html`<p title="${name}">${name}</p>`.toString()).toBe(
      '<p title="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;friends&#39;">&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;friends&#39;</p>',
    );
    expect(escapeHtml("a&b")).toBe("a&amp;b");
  });

  it("nests markup it made, joins lists, writes numbers and skips nothing-values", () => {
    const items = ["one", "<two>"].map((t) => html`<li>${t}</li>`);
    expect(
      html`<ul>
          ${items}
        </ul>
        ${null}${undefined}${false}${3}`
        .toString()
        .replace(/\s+/g, ""),
    ).toBe("<ul><li>one</li><li>&lt;two&gt;</li></ul>3");
  });

  it("refuses anything else rather than writing it", () => {
    for (const value of [{ toString: () => "<b>" }, () => "x", Symbol("s"), Number.NaN, Infinity]) {
      expect(() => html`${value}`).toThrow(TypeError);
    }
    // A look-alike of SafeHtml is not markup.
    const fake = Object.create(SafeHtml.prototype) as SafeHtml;
    expect(() => html`${fake}`).toThrow(TypeError);
  });
});

describe("pageReply", () => {
  it("makes a page reply only from a whole html`` page", () => {
    const page = pageReply(404, html`<!doctype html><title>x</title>`);
    expect(isPageReply(page)).toBe(true);
    expect(page.status).toBe(404);
    expect(isPageReply({ ...page })).toBe(false);
    expect(isPageReply({ status: 200, body: "<!doctype html>" })).toBe(false);
    expect(() => pageReply(200, html`<p>not a page</p>`)).toThrow(TypeError);
    expect(() => pageReply(200, "<!doctype html>" as unknown as SafeHtml)).toThrow(TypeError);
  });
});

describe("wantsPage", () => {
  it("is true for a browser's navigation and false for data clients", () => {
    expect(wantsPage("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")).toBe(true);
    expect(wantsPage("text/html")).toBe(true);
    for (const accept of [
      undefined,
      "",
      "*/*",
      "application/json",
      "application/json, text/html;q=0.5",
      "text/html;q=0",
    ]) {
      expect([accept, wantsPage(accept)]).toEqual([accept, false]);
    }
  });
});

describe("a page's image origin (T-086b1)", () => {
  const page = html`<!doctype html><title>Map</title>`;
  it("opens images to that one https origin only, with an origin-only Referer", () => {
    const reply = pageReply(200, page, { imageOrigin: "https://tile.openstreetmap.org" });
    const headers = pageSecurityHeaders(reply);
    expect(headers["content-security-policy"]).toBe(
      "default-src 'none'; style-src 'self'; img-src 'self' https://tile.openstreetmap.org; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    expect(headers["referrer-policy"]).toBe("strict-origin");
    expect(pageSecurityHeaders(pageReply(200, page))).toBe(PAGE_SECURITY_HEADERS);
    expect(pageSecurityHeaders(undefined)).toBe(PAGE_SECURITY_HEADERS);
  });

  it("refuses anything but a bare https origin", () => {
    for (const imageOrigin of [
      "http://tile.example.org",
      "https://tile.example.org/",
      "https://tile.example.org; script-src *",
      "https://*.example.org",
      "https://tile.example.org/path",
      "https://user@tile.example.org",
      "data:",
    ]) {
      expect(() => pageReply(200, page, { imageOrigin })).toThrow(TypeError);
    }
    // A look-alike reply with a bad origin gets the usual headers.
    expect(
      pageSecurityHeaders({ status: 200, body: "", imageOrigin: "https://x.org; script-src *" }),
    ).toBe(PAGE_SECURITY_HEADERS);
  });
});
