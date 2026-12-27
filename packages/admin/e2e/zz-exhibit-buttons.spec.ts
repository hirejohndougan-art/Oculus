// An exhibit's Previous and Next as buttons (S-1300) in a real browser, at
// phone and desktop width: large enough, in reading order, full width and one
// under the other on a phone, at the two ends of a line on a desktop (swapped
// where the language is read from the right), working without JavaScript, and
// the same on its preview link and its touch screen. Every value is invented;
// what is made is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const uuid = (n: number) => `c1a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const SHOTS = join("test-results", "exhibit-buttons");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const COLORS = {
  ...{ page: "#101820", surface: "#182430", text: "#f4f4f4", heading: "#ffffff" },
  ...{ muted: "#d0d0d0", link: "#9fd3ff", highlight: "#ffd27f", inputBorder: "#c0c0c0" },
  ...{ inputBackground: "#101820", accent: "#ffd27f", onAccent: "#101820" },
};
const BUILT = {
  v: 1,
  elements: [
    {
      ...{ id: "box1", elType: "container", settings: {} },
      elements: [
        {
          ...{ id: "w1", elType: "widget", widgetType: "text-editor" },
          settings: { editor: [{ type: "paragraph", runs: [{ text: "The last page." }] }] },
        },
      ],
    },
  ],
};
const LONG = "The long summer when every tugboat on the invented bay was painted green";
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** Each button under the page: its box, and what it is drawn with. */
const drawn = (page: Page) =>
  page.locator(".exhibit-pager a").evaluateAll((links) =>
    links.map((a) => {
      const { left, right, top, bottom, width, height } = a.getBoundingClientRect();
      const { backgroundColor, color, borderTopColor } = getComputedStyle(a);
      // The room the two share: the nav's, within its own padding.
      const nav = a.parentElement ?? a;
      const { paddingLeft, paddingRight } = getComputedStyle(nav);
      const line = nav.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      return {
        ...{ left, right, top, bottom, width, height, backgroundColor, color, borderTopColor },
        line,
      };
    }),
  );
type Drawn = Awaited<ReturnType<typeof drawn>>;

/** Two buttons where they should be for this width; `rtl` when read from the right. */
function placed(name: string, [one, two]: Drawn, rtl = false): void {
  if (one === undefined || two === undefined) throw new Error(`${name}: not two buttons`);
  for (const b of [one, two]) expect([name, b.height >= 44]).toEqual([name, true]);
  if (name.startsWith("phone")) {
    expect(two.top).toBeGreaterThanOrEqual(one.bottom);
    for (const b of [one, two]) expect(Math.abs(b.width - b.line)).toBeLessThan(1);
  } else {
    const [first, second] = rtl ? [two, one] : [one, two];
    expect(second.left).toBeGreaterThan(first.right);
    expect(Math.abs(second.right - first.left - one.line)).toBeLessThan(1);
  }
}

// This test opens about 160 public pages, styles and fonts in 12 seconds, and
// zz-headers, next, about 200 more: past the 300 a minute one address may ask
// for (D-100), so its last page was refused on a quick machine. The limit is
// real, so the minute is waited out, as phone.spec.ts does.
test.afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 61_000));
});

test("an exhibit's pages lead on and back with buttons", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const exhibit = `/sites/${siteId}/design/exhibits/${uuid(9)}`;
  const text = (words: string) => [{ type: "text", paragraphs: [words] }];
  const at = "/exhibits/invented-tugboats";
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      { id: uuid(1), title: "Invented tugboats", address: at, blocks: text("Main page.") },
      { id: uuid(2), title: LONG, address: `${at}/green`, blocks: text("The first page.") },
      // Made in the page builder, whose own stylesheet comes after the site's.
      { id: uuid(3), title: "Nets", address: `${at}/nets`, blocks: [], blueprint: BUILT },
    ],
    exhibits: [
      {
        ...{ id: uuid(9), title: "Tugboats", coverPageId: uuid(1), pageIds: [uuid(2), uuid(3)] },
        look: { colors: COLORS },
      },
    ],
    versions: { [uuid(1)]: 0, [uuid(2)]: 0, [uuid(3)]: 0, [uuid(9)]: 0 },
  });

  // Unpublished, by its preview link.
  await page.goto(`${exhibit}/publish`);
  const card = page.getByRole("region", { name: "Private preview link" });
  await card.getByRole("button", { name: "Make the link" }).click();
  const preview = (await card.getByRole("link").getAttribute("href")) ?? "";
  for (const [name, width] of WIDTHS) {
    const visitor = await browser.newPage({ viewport: { width, height: 900 } });
    await visitor.goto(`${preview}/green`);
    placed(name, await drawn(visitor));
    await visitor.getByRole("link", { name: "Next: Nets" }).click();
    await expect(visitor).toHaveURL(`${preview}/nets`);
    await visitor.getByRole("link", { name: "Back to the main page: Invented tugboats" }).click();
    await expect(visitor).toHaveURL(preview);
    await visitor.close();
  }

  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();

  for (const [name, width] of WIDTHS) {
    // As every visitor has them, with JavaScript off.
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      javaScriptEnabled: false,
    });
    const visitor = await context.newPage();
    await visitor.goto(`${publicSite}${at}/green`);
    const pager = visitor.getByRole("navigation", { name: "Exhibit: Tugboats" });
    await expect(pager.getByRole("link")).toHaveText(["Previous: Invented tugboats", "Next: Nets"]);
    const next = pager.getByRole("link", { name: "Next: Nets" });
    await expect(next).toHaveAttribute("rel", "next");
    await next.press("Enter");
    await expect(visitor).toHaveURL(`${publicSite}${at}/nets`);
    await expect(pager.getByRole("link")).toHaveText([
      `Previous: ${LONG}`,
      "Back to the main page: Invented tugboats",
    ]);
    await pager.getByRole("link", { name: `Previous: ${LONG}` }).click();
    await expect(visitor).toHaveURL(`${publicSite}${at}/green`);
    await context.close();

    const seen = await browser.newPage({ viewport: { width, height: 900 } });
    const wrong = collectErrors(seen);
    for (const part of ["green", "nets"]) {
      await seen.goto(`${publicSite}${at}/${part}`);
      const both = await drawn(seen);
      placed(name, both);
      // The exhibit's own colours: Previous outlined, the way on filled.
      expect(both.map((b) => [b.backgroundColor, b.color, b.borderTopColor])).toEqual([
        ["rgba(0, 0, 0, 0)", "rgb(159, 211, 255)", "rgb(159, 211, 255)"],
        ["rgb(255, 210, 127)", "rgb(16, 24, 32)", "rgb(255, 210, 127)"],
      ]);
      expect([name, (await fits(seen)) <= 0]).toEqual([name, true]);
      await accessible(seen, `An exhibit's page, ${part} (${name})`);
      await seen.screenshot({ path: join(SHOTS, `${part}-${name}.png`), fullPage: true });
    }
    // The ring of whatever has the focus is the theme's, clear of the button.
    await seen.getByRole("link", { name: /^Previous: / }).focus();
    await seen.keyboard.press("Tab");
    const ring = await seen
      .getByRole("link", { name: /^Back to the main page/ })
      .evaluate((a) => [getComputedStyle(a).outlineStyle, getComputedStyle(a).outlineColor]);
    expect(ring).toEqual(["solid", "rgb(244, 244, 244)"]);
    // Read from the right, the way on is on the left.
    await seen.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    placed(`${name}, from the right`, await drawn(seen), true);
    expect(wrong).toEqual([]);

    // On the touch screen: larger still, and never out of it.
    await seen.goto(`${publicSite}${at}/touch/nets`);
    const large = await drawn(seen);
    placed(name, large);
    expect(large.every((b) => b.height >= 48)).toBe(true);
    await accessible(seen, `A touch screen's last page (${name})`);
    await seen.screenshot({ path: join(SHOTS, `touch-${name}.png`), fullPage: true });
    await seen.getByRole("link", { name: "Back to the main page: Invented tugboats" }).click();
    await expect(seen).toHaveURL(`${publicSite}${at}/touch`);
    await seen.close();
  }

  // Taken down, then thrown away.
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Take it down" }).click();
  await page.getByRole("button", { name: "Take it down now" }).click();
  await expect(page.getByText("This exhibit isn't published yet.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByText("This site has no exhibits yet.")).toBeVisible();
  expect(errors).toEqual([]);
});
