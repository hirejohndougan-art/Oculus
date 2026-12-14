// The page builder's own widgets on the public pages (T-131n, D-513): the
// server's own markup, every word escaped, no script; pictures only where
// served; a video framed only from the two players, only when opened.
import { describe, expect, it } from "vitest";
import { newRecordId, type BuilderBlock } from "@oculus/core";
import { builderBlockHtml } from "./public-pages.js";
import { html, pageReply, pageSecurityHeaders } from "./pages.js";

const RECORD = newRecordId();
const HIDDEN = newRecordId();
const MEDIA = newRecordId();
const PAGE = newRecordId();
const records = new Set([RECORD]);
const addresses = { [PAGE]: "/visit" };
const images = new Map([[RECORD, { recordId: RECORD, fileId: "f1" }]]);
const media = new Map([[MEDIA, { mediaId: MEDIA, version: 3, width: 800, height: 600 }]]);
const draw = (block: BuilderBlock) =>
  builderBlockHtml(block, "en", records, addresses, images, media).toString();

describe("the builder's widgets on a public page", () => {
  it("draws a button as a link where the link may be shown, its words escaped", () => {
    const out = draw({ type: "button", label: "Visit <us>", link: { type: "page", pageId: PAGE } });
    expect(out).toContain('<a href="/visit" class="button">Visit &lt;us&gt;</a>');
    expect(
      draw({ type: "button", label: "Hidden", link: { type: "record", recordId: HIDDEN } }),
    ).not.toContain("<a");
  });

  it("shows only pictures the public rules serve, each with its description", () => {
    const out = draw({
      type: "gallery",
      items: [
        { recordId: RECORD, description: 'A "brass" lantern' },
        { recordId: HIDDEN, description: "Not public" },
        { mediaId: MEDIA, description: "The reading room", caption: "<b>1900</b>" },
      ],
    });
    expect(out).toContain(`src="/site/images/${RECORD}/f1" alt="A &quot;brass&quot; lantern"`);
    expect(out).toContain(
      `src="/site/media/${MEDIA}?v=3" alt="The reading room" width="800" height="600"`,
    );
    expect(out).toContain("&lt;b&gt;1900&lt;/b&gt;");
    expect(out).not.toContain("Not public");
    expect(draw({ type: "gallery", items: [{ recordId: HIDDEN, description: "x" }] })).toBe("");
  });

  it("puts a video in a closed details, from the privacy-enhanced address, with its transcript", () => {
    const out = draw({
      type: "video",
      provider: "youtube",
      videoId: "dQw4w9WgXcQ",
      title: "A walk <through>",
      transcript: { type: "page", pageId: PAGE },
    });
    expect(out).toMatch(/<details>\s*<summary>Play the video: A walk &lt;through&gt;<\/summary>/);
    expect(out).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"');
    expect(out).toContain('loading="lazy"');
    expect(out).toContain('href="/visit" class="transcript">Captions and transcript</a>');
    expect(out).not.toContain("<script");
  });

  it("draws accordions and tabs as details, icons as their drawings, a hero's words on a panel", () => {
    const panels = [
      { title: "Hours", paragraphs: ["Open daily."] },
      { title: "Prices <free>", paragraphs: ["Free."] },
    ];
    expect(draw({ type: "accordion", items: panels })).not.toContain("open");
    const tabs = draw({ type: "tabs", items: panels });
    expect(tabs).toMatch(/<details open>\s*<summary>Hours<\/summary>/);
    expect(tabs).toContain("Prices &lt;free&gt;");
    expect(draw({ type: "icons", items: [{ icon: "catalog-card", text: "Cards" }] })).toMatch(
      /<svg[^>]*aria-hidden="true"/,
    );
    const hero = draw({
      type: "hero",
      heading: "Welcome",
      picture: { recordId: HIDDEN, description: "x" },
    });
    expect(hero).toContain('class="page-hero no-picture"');
    expect(hero).toContain('<div class="hero-words">');
    expect(draw({ type: "spacer", size: "3" })).toContain(
      '<div aria-hidden="true" class="page-spacer spacer-3">',
    );
    expect(draw({ type: "divider" })).toContain("<hr");
  });

  it("lets a page with a video frame the two players, nothing else", () => {
    const page = html`<!doctype html>
      <p>x</p>`;
    const plain = pageSecurityHeaders(pageReply(200, page));
    expect(plain["content-security-policy"]).not.toContain("frame-src");
    const videos = pageSecurityHeaders(pageReply(200, page, { videos: true }));
    expect(videos["content-security-policy"]).toContain(
      "frame-src https://www.youtube-nocookie.com https://player.vimeo.com",
    );
    expect(videos["content-security-policy"]).toContain("default-src 'none'");
    expect(videos["content-security-policy"]).not.toContain("script-src");
  });
});
