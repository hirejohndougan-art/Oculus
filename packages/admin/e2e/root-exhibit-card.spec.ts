// Exhibits' cards in a real browser (S-1320): made on an exhibit's Card tab,
// shown by the Exhibit Card element, and read by visitors at phone and
// desktop width, who can pause them. Every value is invented; what is made
// is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, gradientPng, signInRoot } from "./helpers";

test.describe.configure({ timeout: 240_000 });

const SHOTS = join("test-results", "exhibit-card");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an exhibit's card is made on its own tab, and several fade on a page", async ({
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
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const list = `/sites/${siteId}/design/exhibits`;

  const make = async (name: string): Promise<string> => {
    await page.goto(list);
    await page.getByRole("textbox", { name: "Name of the exhibit" }).fill(name);
    await page.getByRole("button", { name: "Make the exhibit" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    return new URL(page.url()).pathname.replace(/\/overview$/, "");
  };
  const publish = async (exhibit: string) => {
    await page.goto(`${exhibit}/publish`);
    await page.getByRole("button", { name: "Publish the exhibit" }).click();
    // Both exhibits' first pages have the title they start with.
    const anyway = page.getByRole("button", { name: "Publish anyway" });
    const done = page.getByText("Published. Visitors see the exhibit as it is here.");
    await expect(anyway.or(done)).toBeVisible();
    if (await anyway.isVisible()) await anyway.click();
    await expect(
      page.getByText("Published. Visitors see the exhibit as it is here."),
    ).toBeVisible();
  };
  const photo = async (description: string, width: number, height: number) => {
    await page.getByRole("button", { name: "Add a photo" }).click();
    const picker = page.getByRole("dialog");
    await picker.getByLabel(/Picture file/).setInputFiles({
      name: "invented.png",
      mimeType: "image/png",
      buffer: gradientPng(width, height),
    });
    await picker.getByLabel(/What the picture shows/).fill(description);
    await picker.getByRole("button", { name: "Add and use it" }).click();
    await expect(picker).toHaveCount(0);
  };

  const orchards = await make("Invented orchards");
  await page.getByRole("link", { name: "Card", exact: true }).click();
  await photo("An invented orchard", 360, 240);
  await photo("An invented cider press", 240, 360);
  await page.getByRole("textbox", { name: "Brief text" }).fill("Three hundred trees and a press.");
  const preview = page.getByRole("region", { name: "Preview" });
  await expect(preview.getByRole("img", { name: "An invented orchard" })).toBeVisible();
  await expect(preview.getByText("Three hundred trees and a press.")).toBeVisible();
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(
    page.getByText("Saved in the exhibit's draft. Publish it to show it."),
  ).toBeVisible();
  for (const [size, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect([size, (await fits(page)) <= 0]).toEqual([size, true]);
    await accessible(page, `An exhibit's card (${size})`);
    await page.screenshot({ path: join(SHOTS, `tab-${size}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await publish(orchards);

  const wharves = await make("Invented wharves");
  await page.getByRole("link", { name: "Card", exact: true }).click();
  await page.getByRole("button", { name: /Shape/ }).click();
  await page.getByRole("option", { name: "Side by side" }).click();
  await page.getByRole("button", { name: /Behind the words/ }).click();
  await page.getByRole("option", { name: "Light" }).click();
  await photo("An invented wharf", 300, 300);
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(
    page.getByText("Saved in the exhibit's draft. Publish it to show it."),
  ).toBeVisible();
  await publish(wharves);

  // The element, on a page of the second one: every exhibit on view.
  await page.goto(`${wharves}/pages`);
  await page.getByRole("link", { name: "Edit First page" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  await expect(canvas.getByText("[Begin the story here.]")).toBeVisible();
  const editor = page.locator("#bpb-editor");
  await editor.getByRole("button", { name: "Exhibit Card", exact: true }).first().click();
  await expect(canvas.locator(".xcard").first()).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "builder.png") });
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();
  await publish(wharves);

  for (const [size, width] of WIDTHS) {
    const visitor = await browser.newPage({ viewport: { width, height: 900 } });
    const said = collectErrors(visitor);
    await visitor.goto(`${publicSite}/exhibits/invented-wharves/first-page`);
    const cards = visitor.getByRole("region", { name: "Exhibits" });
    const one = cards.getByRole("link", { name: /Invented orchards/ });
    const other = cards.getByRole("link", { name: /Invented wharves/ });
    await expect(one.or(other)).toHaveCount(1);
    await cards.getByRole("button", { name: "Pause" }).click();
    await cards.getByRole("button", { name: "Show Invented orchards" }).click();
    await expect(one).toBeVisible();
    await expect(other).toHaveCount(0);
    // The words stand on one plain colour, under the photo and never over it.
    const boxes = await cards.locator(".xcards-item.is-on").evaluate((item) => {
      const box = (s: string) => item.querySelector(s)?.getBoundingClientRect();
      return [box(".xcard-photos")?.bottom ?? 0, box(".xcard-words")?.top ?? 0];
    });
    expect(boxes[1]).toBeGreaterThanOrEqual((boxes[0] ?? 0) - 0.5);
    expect([size, (await fits(visitor)) <= 0]).toEqual([size, true]);
    await visitor.waitForTimeout(1300);
    await accessible(visitor, `A page with exhibits' cards (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `page-${size}.png`), fullPage: true });
    await cards.getByRole("button", { name: "Show Invented wharves" }).click();
    await expect(other).toBeVisible();
    // Pointed at, it keeps its shape (side by side here) and gains a shadow (S-2400).
    const shape = () =>
      other.evaluate((card) =>
        [card, ...card.children].map((e) => {
          const { x, y, width, height } = e.getBoundingClientRect();
          return [x, y, width, height].map(Math.round);
        }),
      );
    await visitor.mouse.move(0, 0);
    await visitor.waitForTimeout(1300);
    const before = await shape();
    await other.hover();
    expect([size, await shape()]).toEqual([size, before]);
    await expect(other).not.toHaveCSS("box-shadow", "none");
    // Its photo came, though only asked for now.
    await expect
      .poll(() => other.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await visitor.waitForTimeout(1300);
    await accessible(visitor, `The next exhibit's card (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `next-${size}.png`), fullPage: true });
    await cards.getByRole("button", { name: "Show Invented orchards" }).click();
    await one.click();
    await expect(visitor).toHaveURL(`${publicSite}/exhibits/invented-orchards`);
    expect(said).toEqual([]);
    await visitor.close();
  }

  for (const name of ["Invented orchards", "Invented wharves"]) {
    await page.goto(list);
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await page.getByRole("button", { name: "Take it off" }).click();
    await page
      .getByRole("region", { name: "Coming off the site" })
      .getByRole("button", { name: "Publish the exhibit" })
      .click();
    await expect(page.getByRole("region", { name: "Coming off the site" })).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
