// The ways a new exhibit's first page can start (T-207p) in a real browser:
// each is made, opened in the page builder, and read as visitors would, at
// phone and desktop width. Every value is invented; what is made is taken
// off again.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot, throwAway } from "./helpers";

test.describe.configure({ timeout: 240_000 });

const SHOTS = join("test-results", "exhibit-layouts");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const LAYOUTS = [
  ["Photo essay", "photo-essay", "Photo essay", "[Say what these pictures are of,", /^Photo story/],
  ["Timeline", "timeline", "Timeline", "[What happened]", /^Timeline/],
  ["Map tour", "map-tour", "Map tour", "[Name of the stop]", /^Map tour/],
  [
    "One object in depth",
    "a-closer-look",
    "A closer look",
    "[Point out one detail:",
    /^One thing up close/,
  ],
  ["Cards", "the-story", "The story", "[Name of the item]", /^Cards/],
] as const;

test("a new exhibit starts as a photo essay, a timeline, a map tour or one object, or as cards", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const list = `/sites/${siteId}/design/exhibits`;

  for (const [layout, end, title, words, kind] of LAYOUTS) {
    await page.goto(`${list}/new`);
    const name = `Invented ${layout.toLowerCase()}`;
    await page.getByRole("textbox", { name: "Name of the exhibit" }).fill(name);
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("radio", { name: kind }).check();
    if (end === "map-tour") {
      for (const [size, width] of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        expect([size, (await fits(page)) <= 0]).toEqual([size, true]);
        await accessible(page, `Making an exhibit with a layout (${size})`);
        await page.screenshot({ path: join(SHOTS, `new-${size}.png`), fullPage: true });
      }
    }
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(/\/setup\/4$/);
    const exhibit = new URL(page.url()).pathname.replace(/\/setup\/4$/, "");

    await page.goto(`${exhibit}/pages`);
    await page.getByRole("link", { name: `Edit ${title}` }).click();
    const canvas = page.frameLocator("iframe.bpb-frame");
    await expect(canvas.getByText(words).first()).toBeVisible();
    await page.screenshot({ path: join(SHOTS, `builder-${end}.png`) });

    // Read through its preview link, as whoever has it would.
    await page.goto(`${exhibit}/publish`);
    await page.getByRole("button", { name: "Make the link" }).click();
    const link = page.getByRole("region", { name: "Private preview link" }).getByRole("link");
    const address = (await link.getAttribute("href")) ?? "";
    for (const [size, width] of WIDTHS) {
      const visitor = await browser.newPage({ viewport: { width, height: 900 } });
      await visitor.goto(`${address}/${end}`);
      await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(visitor.getByText(words).first()).toBeVisible();
      expect([layout, size, (await fits(visitor)) <= 0]).toEqual([layout, size, true]);
      await accessible(visitor, `${layout}, as it starts (${size})`);
      await visitor.screenshot({ path: join(SHOTS, `${end}-${size}.png`), fullPage: true });
      await visitor.close();
    }
    await throwAway(page, siteId);
  }
  expect(errors).toEqual([]);
});
