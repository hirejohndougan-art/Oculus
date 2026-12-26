// An exhibit's Previous and Next as buttons (S-1300): on its regular pages,
// its touch screen and its preview link, in its own colours or the site's,
// each naming the page it goes to, and back to the main page from the last.
// Every name is invented; what must never be seen says "Hush".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, makeExhibitHosts, type ExhibitHosts } from "./exhibit-hosts.fixtures.js";
import { pt } from "./public-words.js";

let h: ExhibitHosts;
let hushed = "";
const LOOK = {
  colors: {
    ...{ page: "#101820", surface: "#182430", text: "#f4f4f4", heading: "#ffffff" },
    ...{ muted: "#d0d0d0", link: "#9fd3ff", highlight: "#ffd27f", inputBorder: "#c0c0c0" },
    ...{ inputBackground: "#101820", accent: "#ffd27f", onAccent: "#101820" },
  },
};

/** The buttons under a page: each link's words, address and `rel`. */
function buttons(body: string) {
  const nav = /<nav class="exhibit-pager"[^>]*>([\s\S]*?)<\/nav>/.exec(body)?.[1];
  if (nav === undefined) return undefined;
  return [...nav.matchAll(/<a\s([^>]*)>([^<]*)<\/a>/g)].map(([, written = "", words]) => {
    const rel = /rel="([^"]*)"/.exec(written)?.[1];
    const to = /href="([^"]*)"/.exec(written)?.[1];
    return { words, to, ...(rel === undefined ? {} : { rel }) };
  });
}
const page = async (url: string) => {
  const reply = await h.get("a1", url);
  expect([url, reply.statusCode]).toEqual([url, 200]);
  return reply.body;
};
/** The page's stylesheets, as its browser would load them. */
const sheets = async (url: string) => {
  const links = [...(await page(url)).matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)];
  const all = await Promise.all(links.map((m) => h.get("a1", m[1] ?? "", "*/*")));
  return all.map((r) => r.body).join("\n");
};

beforeAll(async () => {
  h = await makeExhibitHosts();
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const three = (at: string, name: string) => [
    h.page(`/exhibits/${at}`, name, text("Main")),
    h.page(`/exhibits/${at}/coal`, "Coal & <steam>", text("One")),
    h.page(`/exhibits/${at}/nets`, "Nets", text("Two")),
    { ...h.page(`/exhibits/${at}/hush`, "Hush, not ready", text("Hush")), draft: true },
  ];
  await h.exhibit(h.w.a1, "Tugboats", three("tugs", "Tugboats"), { more: { look: LOOK } });
  await h.exhibit(h.w.a1, "Piers", [
    h.page("/exhibits/piers", "Piers", text("Main")),
    h.page("/exhibits/piers/planks", "Planks", text("One")),
  ]);
  hushed = await h.exhibit(h.w.a1, "Buoys", three("buoys", "Buoys"), { publish: false });
}, 120_000);
afterAll(() => h.close());

describe("an exhibit's Previous and Next buttons (S-1300)", () => {
  it("name the pages they go to, and the last page's leads back to the main page", async () => {
    const cover = "/exhibits/tugs";
    expect(buttons(await page(cover))).toBeUndefined();
    const first = await page(`${cover}/coal`);
    expect(first).toContain('<nav class="exhibit-pager" aria-label="Exhibit: Tugboats">');
    expect(buttons(first)).toEqual([
      { words: "Previous: Tugboats", to: cover, rel: "prev" },
      { words: "Next: Nets", to: `${cover}/nets`, rel: "next" },
    ]);
    // The page after it is a draft: this is the last one, and nothing says there is more.
    const last = await page(`${cover}/nets`);
    expect(buttons(last)).toEqual([
      { words: "Previous: Coal &amp; &lt;steam&gt;", to: `${cover}/coal`, rel: "prev" },
      { words: "Back to the main page: Tugboats", to: cover },
    ]);
    expect(last).not.toContain("Hush");
    // Of one page only, the way back is there once.
    expect(buttons(await page("/exhibits/piers/planks"))).toEqual([
      { words: "Back to the main page: Piers", to: "/exhibits/piers" },
    ]);
  });

  it("are on its touch screen, and never lead out of it", async () => {
    const touch = "/exhibits/tugs/touch";
    expect(buttons(await page(`${touch}/coal`))).toEqual([
      { words: "Previous: Tugboats", to: touch },
      { words: "Next: Nets", to: `${touch}/nets` },
    ]);
    expect(buttons(await page(`${touch}/nets`))).toEqual([
      { words: "Previous: Coal &amp; &lt;steam&gt;", to: `${touch}/coal` },
      { words: "Back to the main page: Tugboats", to: touch },
    ]);
    // Its own look leaves them as the exhibit draws them, only larger.
    const css = await sheets(`${touch}/coal`);
    expect(css).toMatch(/\.touch :is\([^)]*\.exhibit-pager a[^)]*\)\{min-height:48px/);
    expect(css).not.toMatch(/\.exhibit-pager[^{}]*\{[^}]*border:2px solid currentColor/);
  });

  it("are in its preview link, and stay under it", async () => {
    const made = await h.staff(
      h.w.root,
      "POST",
      `/api/sites/${h.w.a1}/exhibits/${hushed}/preview`,
      { days: 7 },
    );
    const { path } = made.json<{ path: string }>();
    expect(buttons(await page(`${path}/coal`))).toEqual([
      { words: "Previous: Buoys", to: path, rel: "prev" },
      { words: "Next: Nets", to: `${path}/nets`, rel: "next" },
    ]);
    const last = await page(`${path}/nets`);
    expect(buttons(last)?.[1]).toEqual({ words: "Back to the main page: Buoys", to: path });
    expect(last).not.toContain("Hush");
    expect((await h.get("a1", "/exhibits/buoys/nets", BROWSER)).statusCode).toBe(404);
  });

  it("are drawn in the exhibit's own colours, and in the site's when it has none", async () => {
    const drawn = (css: string) => ({
      outlined: /\.exhibit-pager a\{([^}]*)\}/.exec(css)?.[1] ?? "",
      filled: /\.exhibit-pager a:last-child\{([^}]*)\}/.exec(css)?.[1] ?? "",
    });
    const own = drawn(await sheets("/exhibits/tugs/coal"));
    expect(own.outlined).toContain("min-height:44px");
    expect(own.outlined).toContain("border:2px solid #9fd3ff");
    expect(own.outlined).toContain("color:#9fd3ff");
    expect(own.filled).toContain("background:#ffd27f;color:#101820;border-color:#ffd27f");
    // The way on is at the end of the line, whichever way the language is read.
    expect(own.filled).toContain("margin-inline-start:auto");
    const css = await sheets("/exhibits/piers/planks");
    const accent = /\.skip\{[^}]*background:(#[0-9a-f]{6});color:(#[0-9a-f]{6})/i.exec(css);
    const link = /(?:^|\n|\})a\{color:(#[0-9a-f]{6})/i.exec(css)?.[1] ?? "none";
    const site = drawn(css);
    expect(site.outlined).toContain(`border:2px solid ${link}`);
    expect(site.filled).toContain(
      `background:${accent?.[1] ?? "none"};color:${accent?.[2] ?? "none"}`,
    );
    expect(site).not.toEqual(own);
  });

  it("have their words in Spanish too", () => {
    expect(pt("es", "public.exhibit.main", { title: "Remolcadores" })).toBe(
      "Volver a la página principal: Remolcadores",
    );
  });
});
