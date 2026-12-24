// The edit bar's passes, cookie values, landing paths and markup (T-087a,
// D-166), without a server: a pass works once, for its own site, until it
// runs out; anything altered, another key's or malformed is refused alike;
// the bar's cookie names its site and runs out; landing paths stay on the
// host; the bar escapes what it draws. Every ID is invented.
import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import {
  EDITOR_BAR_TTL_MS,
  EDITOR_PASS_TTL_MS,
  EditorPasses,
  MAX_LANDING_PATH,
  MAX_USED_PASSES,
  editorBar,
  landingPath,
} from "./editor-bar.js";
import { EDITOR_BAR_MARKER, html, pageBodyWith, pageReply, type EditRecord } from "./pages.js";

const SITE = "3f2a1b0c-4d5e-4f60-8a71-92b3c4d5e6f7";
const OTHER = "9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b";
const PAGE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const RECORD = "7b3e5d2f-4c6e-4f80-9b0c-1d2e3f4a5b6c";
const ITEM = "8c4f6e30-5d7f-4091-8c1d-2e3f4a5b6c7d";
const BOTH = { design: true, records: true };
const RECORDS = { design: false, records: true };

function clocked(start = 1_800_000_000_000) {
  let now = start;
  const passes = new EditorPasses({ clock: () => now, key: randomBytes(32) });
  return {
    passes,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

/** The token with one byte changed. */
function altered(token: string, at: number): string {
  const bytes = Buffer.from(token, "base64url");
  bytes[at] = (bytes[at] ?? 0) ^ 0x01;
  return bytes.toString("base64url");
}

describe("editor passes", () => {
  it("work once, for their own site", () => {
    const { passes } = clocked();
    const pass = passes.issuePass(SITE, BOTH);
    expect(passes.takePass(pass, OTHER)).toBeUndefined();
    expect(passes.takePass(pass, SITE)).toEqual(BOTH);
    expect(passes.takePass(pass, SITE)).toBeUndefined();
    // Each pass is new.
    expect(passes.issuePass(SITE, BOTH)).not.toBe(passes.issuePass(SITE, BOTH));
  });

  it("run out after EDITOR_PASS_TTL_MS", () => {
    const { passes, advance } = clocked();
    const early = passes.issuePass(SITE, BOTH);
    const late = passes.issuePass(SITE, BOTH);
    advance(EDITOR_PASS_TTL_MS - 1);
    expect(passes.takePass(early, SITE)).toEqual(BOTH);
    advance(1);
    expect(passes.takePass(late, SITE)).toBeUndefined();
  });

  it("refuse any altered byte, another process's key, and look-alikes", () => {
    const { passes } = clocked();
    const pass = passes.issuePass(SITE, BOTH);
    const length = Buffer.from(pass, "base64url").length;
    for (let at = 0; at < length; at++) {
      expect(passes.takePass(altered(pass, at), SITE)).toBeUndefined();
    }
    const elsewhere = new EditorPasses().issuePass(SITE, BOTH);
    expect(passes.takePass(elsewhere, SITE)).toBeUndefined();
    // A bar cookie is not a pass.
    expect(passes.takePass(passes.barCookie(SITE, BOTH), SITE)).toBeUndefined();
    for (const odd of [
      undefined,
      null,
      42,
      ["x"],
      { toString: () => pass },
      "",
      `${pass}=`,
      `${pass}A`,
      pass.slice(1),
      "a".repeat(201),
      "not base64!",
    ]) {
      expect(passes.takePass(odd, SITE)).toBeUndefined();
    }
    // Still good after all of that.
    expect(passes.takePass(pass, SITE)).toEqual(BOTH);
  });

  it("refuse site IDs that aren't ones", () => {
    const { passes } = clocked();
    expect(() => passes.issuePass("not-a-site", BOTH)).toThrow();
    expect(passes.takePass(passes.issuePass(SITE, BOTH), SITE.toUpperCase())).toBeUndefined();
  });

  it("forget used passes once they would have run out, and refuse when full", () => {
    const { passes, advance } = clocked();
    const made = Array.from({ length: MAX_USED_PASSES + 1 }, () => passes.issuePass(SITE, BOTH));
    for (const pass of made.slice(0, MAX_USED_PASSES)) {
      expect(passes.takePass(pass, SITE)).toEqual(BOTH);
    }
    // Full of passes that haven't run out: refused, never one forgotten.
    expect(passes.takePass(made[MAX_USED_PASSES], SITE)).toBeUndefined();
    advance(EDITOR_PASS_TTL_MS);
    // Room again, and the old ones have run out anyway.
    expect(passes.takePass(made[0], SITE)).toBeUndefined();
    expect(passes.takePass(passes.issuePass(SITE, BOTH), SITE)).toEqual(BOTH);
  });

  it("carry what their holder may do, into the bar's cookie too (S-907b)", () => {
    const { passes } = clocked();
    for (const may of [BOTH, RECORDS, { design: true, records: false }]) {
      expect(passes.takePass(passes.issuePass(SITE, may), SITE)).toEqual(may);
      expect(passes.barShown(passes.barCookie(SITE, may), SITE)).toEqual(may);
    }
    const none = { design: false, records: false };
    expect(() => passes.issuePass(SITE, none)).toThrow();
    expect(() => passes.barCookie(SITE, none)).toThrow();
  });

  it("fit in one part of an address, for the desktop launcher (S-907b)", () => {
    // server.ts's MAX_PARAM_LENGTH.
    expect(clocked().passes.issuePass(SITE, BOTH).length).toBeLessThanOrEqual(100);
  });

  it("need a key of at least 32 bytes", () => {
    expect(() => new EditorPasses({ key: new Uint8Array(16) })).toThrow();
  });
});

describe("the bar's cookie", () => {
  it("shows the bar for its own site until EDITOR_BAR_TTL_MS", () => {
    const { passes, advance } = clocked();
    const value = passes.barCookie(SITE, BOTH);
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(passes.barShown(value, SITE)).toEqual(BOTH);
    expect(passes.barShown(value, OTHER)).toBeUndefined();
    advance(EDITOR_BAR_TTL_MS - 1);
    expect(passes.barShown(value, SITE)).toEqual(BOTH);
    advance(1);
    expect(passes.barShown(value, SITE)).toBeUndefined();
  });

  it("refuses altered values, other keys, passes and nothing", () => {
    const { passes } = clocked();
    const value = passes.barCookie(SITE, BOTH);
    const length = Buffer.from(value, "base64url").length;
    for (let at = 0; at < length; at++) {
      expect(passes.barShown(altered(value, at), SITE)).toBeUndefined();
    }
    expect(passes.barShown(new EditorPasses().barCookie(SITE, BOTH), SITE)).toBeUndefined();
    expect(passes.barShown(passes.issuePass(SITE, BOTH), SITE)).toBeUndefined();
    expect(passes.barShown(undefined, SITE)).toBeUndefined();
    expect(passes.barShown("", SITE)).toBeUndefined();
    expect(passes.barShown(value, "nope")).toBeUndefined();
  });
});

describe("landing paths", () => {
  it("keep plain paths on the host", () => {
    for (const ok of ["/", "/about", "/visit/hours", "/records/abc-1_2.x~y", "/a//b"]) {
      expect(landingPath(ok)).toBe(ok);
    }
    expect(landingPath(`/${"a".repeat(MAX_LANDING_PATH - 1)}`)).toBeDefined();
  });

  it("refuse anything that could leave the host or isn't a plain path", () => {
    for (const bad of [
      undefined,
      42,
      ["/"],
      "",
      "about",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "https://evil.example/",
      "javascript:alert(1)",
      "/%2F%2Fevil.example",
      "/about?x=1",
      "/about#top",
      "/a/../b",
      "/./a",
      "/ about",
      "/about\n",
      "/café",
      `/${"a".repeat(MAX_LANDING_PATH)}`,
    ]) {
      expect(landingPath(bad)).toBeUndefined();
    }
  });
});

describe("the bar's markup", () => {
  it("links to the page in the admin on a site page, the design on any page", () => {
    const withPage = editorBar({
      adminOrigin: "https://admin.example.org",
      siteId: SITE,
      may: BOTH,
      pageId: PAGE,
    }).toString();
    expect(withPage).toContain(
      `href="https://admin.example.org/sites/${SITE}/design/pages/${PAGE}"`,
    );
    expect(withPage).toContain(`href="https://admin.example.org/sites/${SITE}/design"`);
    expect(withPage).toContain('action="/site/editor/leave"');
    expect(withPage).toContain('aria-label="Editing this site"');
    const without = editorBar({
      adminOrigin: "https://admin.example.org",
      siteId: SITE,
      may: BOTH,
    });
    expect(without.toString()).not.toContain("Edit page");
    // A page ID that isn't one is left out; a site ID that isn't one throws.
    expect(
      editorBar({
        adminOrigin: "https://a.example",
        siteId: SITE,
        may: BOTH,
        pageId: '"><x',
      }).toString(),
    ).not.toContain("Edit page");
    expect(() => editorBar({ adminOrigin: "https://a.example", siteId: "x", may: BOTH })).toThrow();
  });

  it("opens a builder page in the page builder (T-131q)", () => {
    const built = editorBar({
      adminOrigin: "https://admin.example.org",
      siteId: SITE,
      may: BOTH,
      pageId: PAGE,
      builder: true,
    }).toString();
    expect(built).toContain(
      `href="https://admin.example.org/sites/${SITE}/design/pages/${PAGE}/builder"`,
    );
  });

  it("names the record's link for what it opens, a scan's with its item (S-907a)", () => {
    const bar = (record: EditRecord, language?: string) =>
      editorBar(
        { adminOrigin: "https://admin.example.org", siteId: SITE, may: RECORDS, record },
        language,
      ).toString();
    for (const [as, words] of [
      ["item", "Edit item"],
      ["file", "Edit file"],
      ["collection", "Edit collection"],
      ["series", "Edit series"],
      ["folder", "Edit folder"],
      ["person", "Edit person"],
      ["group", "Edit group"],
      ["place", "Edit place"],
    ] as const) {
      const drawn = bar({ id: RECORD, as }).replace(/\s+/g, " ");
      expect(drawn).toContain(
        `<a href="https://admin.example.org/sites/${SITE}/records/${RECORD}" >${words}</a >`,
      );
      expect(drawn).not.toContain("Edit its item");
    }
    const scan = bar({ id: RECORD, as: "scan", itemId: ITEM });
    expect(scan).toContain("Edit scan");
    expect(scan).toContain(`/sites/${SITE}/records/${RECORD}"`);
    expect(scan).toContain("Edit its item");
    expect(scan).toContain(`/sites/${SITE}/records/${ITEM}"`);
    expect(bar({ id: RECORD, as: "item" }, "es")).toContain("Editar el objeto");
    expect(bar({ id: '"><x', as: "item", itemId: '"><y' })).not.toContain("/records/");
  });

  it("draws only the links the person may use (S-907b)", () => {
    const all = {
      adminOrigin: "https://admin.example.org",
      siteId: SITE,
      pageId: PAGE,
      record: { id: RECORD, as: "item" },
    } as const;
    const records = editorBar({ ...all, may: RECORDS }).toString();
    expect(records).toContain("Edit item");
    expect(records).not.toContain("/design");
    expect(records).not.toContain("Site design");
    expect(records).toContain("You can edit this site&#39;s records.");
    const design = editorBar({ ...all, may: { design: true, records: false } }).toString();
    expect(design).toContain("Edit page");
    expect(design).toContain("Site design");
    expect(design).not.toContain("/records/");
  });

  it("escapes the admin's origin", () => {
    const bar = editorBar({ adminOrigin: 'https://a.example"><script>', siteId: SITE, may: BOTH });
    expect(bar.toString()).not.toContain("<script>");
    expect(bar.toString()).toContain("&quot;&gt;&lt;script&gt;");
  });
});

describe("the bar's place on a page", () => {
  const page = (main: string) =>
    pageReply(
      200,
      html`<!doctype html>
        <body>
          <a class="skip" href="#main">Skip</a>
          <!--oculus-editor-bar-->
          <main>${main}</main>
        </body>`,
      { editPageId: PAGE },
    );

  it("is filled with the bar, or emptied, and only the layout's marker counts", () => {
    const reply = page(EDITOR_BAR_MARKER);
    expect(reply.editPageId).toBe(PAGE);
    // The value's marker was escaped, so it isn't one.
    expect(reply.body.split(EDITOR_BAR_MARKER)).toHaveLength(2);
    const plain = pageBodyWith(reply);
    expect(plain).not.toContain(EDITOR_BAR_MARKER);
    expect(plain).toContain("&lt;!--oculus-editor-bar--&gt;");
    const bar = editorBar({ adminOrigin: "https://admin.example.org", siteId: SITE, may: BOTH });
    const drawn = pageBodyWith(reply, bar);
    expect(drawn.indexOf("editor-bar")).toBeGreaterThan(drawn.indexOf('class="skip"'));
    expect(drawn.indexOf("editor-bar")).toBeLessThan(drawn.indexOf("<main>"));
  });

  it("takes only real page replies and markup", () => {
    expect(() => pageBodyWith({ status: 200, body: "<!doctype html>" })).toThrow();
    expect(() =>
      pageBodyWith(page("x"), "<b>" as unknown as ReturnType<typeof editorBar>),
    ).toThrow();
  });
});
