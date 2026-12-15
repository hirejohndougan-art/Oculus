// The password page and the restricted page (T-080f1, D-152, D-133): 403,
// the site's name only (escaped), never anything from the requested path
// but a checked return path; the password form posts to this host only and
// is labelled and accessible; the return path can never leave the host.
// Every name is invented.
import { describe, expect, it } from "vitest";
import { FONT_FILE_NAMES } from "./public-fonts.js";
import type { PublicSiteLook } from "@oculus/db";
import { isPageReply } from "./pages.js";
import {
  lookOf,
  passwordPage,
  restrictedPage,
  RETURN_PATH_MAX,
  safeReturnPath,
  siteCss,
} from "./public-pages.js";

const stored: PublicSiteLook = {
  siteName: "Invented <Mill> & Society",
  theme: null,
  adjustments: null,
  logo: null,
};
const look = lookOf(stored, false);

describe("the return path", () => {
  it("keeps a path on this host, with its query", () => {
    expect(safeReturnPath("/")).toBe("/");
    expect(safeReturnPath("/records/abc?x=1&y=2")).toBe("/records/abc?x=1&y=2");
    expect(safeReturnPath("/a/b/../c")).toBe("/a/c");
  });

  it.each([
    ["another host", "//evil.example/x"],
    ["a backslash host", "/\\evil.example"],
    ["a backslash anywhere", "/a\\b"],
    ["a scheme", "https://evil.example/"],
    ["a javascript URL", "javascript:alert(1)"],
    ["a relative path", "records/abc"],
    ["a tab", "/\t/evil.example"],
    ["a newline", "/a\nLocation: //evil.example"],
    ["DEL", "/a\u007f"],
    ["dot segments to //", "/.//evil.example/x"],
    ["dot-dot to //", "/a/..//evil.example"],
    ["empty", ""],
    ["too long", `/${"a".repeat(RETURN_PATH_MAX)}`],
  ])("sends %s home", (_name, value) => {
    expect(safeReturnPath(value)).toBe("/");
  });

  it("sends anything but a string home", () => {
    for (const value of [undefined, null, 1, ["/a"], { toString: () => "/a" }]) {
      expect(safeReturnPath(value)).toBe("/");
    }
  });
});

describe("the password page", () => {
  it("asks for the password in a labelled form that posts to this host", () => {
    const page = passwordPage(look, { state: { kind: "ask" }, returnTo: "/records/abc" });
    expect(isPageReply(page)).toBe(true);
    expect(page.status).toBe(403);
    expect(page.body).toContain("<h1>This site needs a password</h1>");
    expect(page.body).toContain("Invented &lt;Mill&gt; &amp; Society");
    expect(page.body).not.toContain("<script");
    expect(page.body).toContain('<form method="post" action="/site/unlock">');
    expect(page.body).toContain('<label for="site-password">Password</label>');
    expect(page.body).toMatch(/id="site-password"\s+name="password"/);
    expect(page.body).toContain('autocomplete="current-password"');
    expect(page.body).toContain('<input type="hidden" name="return" value="/records/abc" />');
    expect(page.body).not.toContain("aria-invalid");
    expect(page.body).toContain("<title>This site needs a password · ");
  });

  it("never carries a return path that could leave the host, and escapes one it keeps", () => {
    const away = passwordPage(look, { state: { kind: "ask" }, returnTo: "//evil.example" });
    expect(away.body).toContain('name="return" value="/"');
    const quoted = passwordPage(look, { state: { kind: "ask" }, returnTo: '/a?q="><b>' });
    expect(quoted.body).not.toContain('"><b>');
    // Parsed as a URL first, so its quotes and brackets are percent-encoded too.
    expect(quoted.body).toContain('name="return" value="/a?q=%22%3E%3Cb%3E"');
  });

  it("is the same page for every path but the return field", () => {
    const strip = (body: string) => body.replace(/name="return" value="[^"]*"/, "");
    const a = passwordPage(look, { state: { kind: "ask" }, returnTo: "/records/one" });
    const b = passwordPage(look, { state: { kind: "ask" }, returnTo: "/nothing-here" });
    expect(strip(a.body)).toBe(strip(b.body));
  });

  it("says a wrong password was wrong, tied to the field", () => {
    const page = passwordPage(look, { state: { kind: "wrong" }, returnTo: "/" });
    expect(page.status).toBe(403);
    expect(page.body).toContain('id="password-error"');
    expect(page.body).toContain("That password isn&#39;t right"); // the catalog's words are escaped when put in the page (T-139a3)
    expect(page.body).toContain('aria-invalid="true" aria-describedby="password-error"');
    expect(page.body).toContain("<title>Error: This site needs a password · ");
  });

  it("says how long to wait when throttled, in whole minutes", () => {
    const one = passwordPage(look, {
      state: { kind: "throttled", retryAfterSeconds: 30 },
      returnTo: "/",
    });
    expect(one.body).toContain("Wait 1 minute, then try again.");
    const five = passwordPage(look, {
      state: { kind: "throttled", retryAfterSeconds: 241 },
      returnTo: "/",
    });
    expect(five.body).toContain("Wait 5 minutes, then try again.");
    const odd = passwordPage(look, {
      state: { kind: "throttled", retryAfterSeconds: Number.NaN },
      returnTo: "/",
    });
    expect(odd.body).toContain("Wait 1 minute, then try again.");
    expect(odd.body).toContain('aria-invalid="true"');
  });
});

describe("the restricted page", () => {
  it("is 403, names the site only and is byte-identical every time", () => {
    const a = restrictedPage(look);
    const b = restrictedPage(look);
    expect(a.status).toBe(403);
    expect(a.body).toBe(b.body);
    expect(a.body).toContain("<h1>This site is restricted</h1>");
    expect(a.body).toContain("Invented &lt;Mill&gt; &amp; Society");
    expect(a.body).not.toContain("<script");
    expect(a.body).not.toContain("<form");
  });
});

describe("the stylesheet's form rules", () => {
  it("styles the field, the button and the error from checked colours only", () => {
    const css = siteCss(look);
    expect(css).toContain("input[type=password]{");
    expect(css).toContain(`input[aria-invalid=true]{border-color:${look.colors.highlight}`);
    expect(css).toContain(`button{font:inherit;font-weight:600;color:${look.colors.onAccent}`);
    expect(css).toContain(`.error{color:${look.colors.highlight}`);
    // Nothing is loaded from anywhere else: no @import, and every url() is
    // one of the bundled fonts on this host (T-081b), by its exact name.
    expect(css).not.toMatch(/@import/);
    for (const [, target] of css.matchAll(/url\(([^)]*)\)/g)) {
      const file = /^"\/site\/fonts\/([^"/]+)"$/.exec(target ?? "")?.[1];
      expect([target, FONT_FILE_NAMES.includes(file ?? "")]).toEqual([target, true]);
    }
  });
});
