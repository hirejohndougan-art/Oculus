// Server-built pages (T-080a, D-147): every value escaped, only html``
// markup goes in as markup, a page reply only from pageReply, and pages
// asked for only by requests that want HTML. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  hasPostForm,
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

  it("has no other maker: no exported way to turn a string into markup", () => {
    expect(Object.getOwnPropertyNames(SafeHtml).sort()).toEqual([
      "is",
      "length",
      "name",
      "prototype",
    ]);
    // Called as a function with strings made at run time: refused, not taken as markup.
    const call = html as unknown as (strings: unknown, ...values: unknown[]) => SafeHtml;
    expect(() => call(["<script>alert(1)</script>"])).toThrow(TypeError);
    const lookAlike = Object.freeze(
      Object.assign(["<script>alert(1)</script>"], { raw: ["<script>alert(1)</script>"] }),
    );
    expect(() => call(lookAlike)).toThrow(TypeError);
    expect(() =>
      call(Object.freeze(Object.assign(["a", "b", "c"], { raw: Object.freeze([]) })), 1),
    ).toThrow(TypeError);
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
    // Only the statuses a page has: never a redirect or an empty reply.
    for (const status of [204, 301, 302, 500]) {
      expect(() => pageReply(status as 200, html`<!doctype html><title>x</title>`)).toThrow(
        TypeError,
      );
    }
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

describe("embed pages' framing (T-167, D-493)", () => {
  const page = html`<!doctype html><title>x</title>`;

  it("lets the site and the listed websites frame the page, nothing else changed", () => {
    const reply = pageReply(200, page, {
      frameAncestors: ["https://wp.example.org", "https://www.example.org:8443"],
    });
    const csp = pageSecurityHeaders(reply)["content-security-policy"] ?? "";
    expect(csp).toBe(
      (PAGE_SECURITY_HEADERS["content-security-policy"] ?? "").replace(
        "frame-ancestors 'none'",
        "frame-ancestors 'self' https://wp.example.org https://www.example.org:8443",
      ),
    );
    expect(pageSecurityHeaders(pageReply(200, page))).toBe(PAGE_SECURITY_HEADERS);
  });

  it("refuses anything that isn't 1 to 20 https origins", () => {
    for (const frameAncestors of [
      [],
      ["http://wp.example.org"],
      ["*"],
      ["'self'"],
      ["https://wp.example.org/page"],
      ["https://wp.example.org; script-src *"],
      Array.from({ length: 21 }, (_, i) => `https://s${String(i)}.example.org`),
    ]) {
      expect(() => pageReply(200, page, { frameAncestors }), String(frameAncestors)).toThrow(
        TypeError,
      );
    }
    // A look-alike reply never loosens the frame rule.
    expect(
      pageSecurityHeaders({
        status: 200,
        body: "",
        frameAncestors: ["https://x.org; script-src *"],
      }),
    ).toBe(PAGE_SECURITY_HEADERS);
  });
});

describe("pages with a form posted without a script (S-677)", () => {
  const doc = (inner: SafeHtml) => html`<!doctype html><title>t</title>${inner}`;

  it("send their Referer, and so their Origin, to this host only", () => {
    for (const form of [
      html`<form method="post" action="/site/unlock"><button>Open</button></form>`,
      html`<form class="site-form panel" method="post" action="/site/forms/x"></form>`,
      html`<form method="POST" action="/site/transcribe"></form>`,
    ]) {
      const page = pageReply(200, doc(form));
      expect(page.posts).toBe(true);
      expect(pageSecurityHeaders(page)["referrer-policy"]).toBe("same-origin");
    }
  });

  it("keep no-referrer without one, a search form sent with GET included", () => {
    for (const inner of [
      html`<p>No form here, nor method="post".</p>`,
      html`<form class="site-search" action="/search" method="get" role="search"></form>`,
      html`<p>${'<form method="post">'}</p>`,
    ]) {
      const page = pageReply(200, doc(inner));
      expect(page.posts).toBeUndefined();
      expect(pageSecurityHeaders(page)["referrer-policy"]).toBe("no-referrer");
    }
  });

  it("count the edit bar's form added as the page is sent", () => {
    const page = pageReply(200, doc(html`<p>A site page.</p>`));
    expect(pageSecurityHeaders(page)["referrer-policy"]).toBe("no-referrer");
    const sent = `${page.body}<form method="post" action="/site/editor/leave"></form>`;
    expect(pageSecurityHeaders(page, sent)["referrer-policy"]).toBe("same-origin");
    expect(hasPostForm(sent)).toBe(true);
  });

  it("keep a map page's strict-origin, which sends the Origin too", () => {
    const page = pageReply(200, doc(html`<form method="post" action="/x"></form>`), {
      imageOrigin: "https://tile.openstreetmap.org",
    });
    expect(pageSecurityHeaders(page)["referrer-policy"]).toBe("strict-origin");
  });
});

describe("pages with a script of this server's own (S-1596)", () => {
  const doc = (inner: SafeHtml) =>
    html`<!doctype html>
      <html lang="en">
        <body>
          ${inner}
        </body>
      </html>`;
  const policy = (inner: SafeHtml) =>
    pageSecurityHeaders(pageReply(200, doc(inner)))["content-security-policy"];

  it("may load it, whatever part of the page brought it", () => {
    expect(
      policy(html`<dialog open><script src="/site/search.js?v=1"></script></dialog>`),
    ).toContain("script-src 'self'");
  });

  it("and no page without one, nor one whose words look like one", () => {
    expect(policy(html`<p>No script.</p>`)).not.toContain("script-src");
    expect(policy(html`<p>${'<script src="/site/search.js"></script>'}</p>`)).not.toContain(
      "script-src",
    );
  });
});
