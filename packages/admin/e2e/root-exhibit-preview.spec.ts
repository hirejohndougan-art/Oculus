// An exhibit's private preview link in a real browser (T-207l), at phone and
// desktop width: a site manager makes it, someone who isn't signed in reads
// the unpublished exhibit through it, and it opens nothing once turned off.
// Every value is invented; what is made is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "exhibit-preview");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("a preview link shows an unpublished exhibit until it is turned off", async ({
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
  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented lighthouses");
  await page.getByRole("button", { name: "Make the exhibit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Invented lighthouses" })).toBeVisible();
  await page.getByRole("link", { name: "Publish", exact: true }).click();
  const card = page.getByRole("region", { name: "Private preview link" });
  await expect(card.getByText("There is no link now.")).toBeVisible();
  await card.getByRole("button", { name: "Make the link" }).click();
  const link = card.getByRole("link");
  await expect(link).toBeVisible();
  const address = (await link.getAttribute("href")) ?? "";
  expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/preview\/[\w-]{43}$/);
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect([name, (await fits(page)) <= 0]).toEqual([name, true]);
    await accessible(page, `An exhibit's preview link (${name})`);
    await card.screenshot({ path: join(SHOTS, `link-${name}.png`) });
  }

  for (const [name, width] of WIDTHS) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const visitor = await context.newPage();
    const wrong = collectErrors(visitor);
    const failed: string[] = [];
    visitor.on("response", (r) => {
      if (r.status() >= 400) failed.push(r.url());
    });
    await visitor.goto(address);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Invented lighthouses");
    await expect(visitor.getByRole("complementary", { name: "About this preview" })).toBeVisible();
    expect([name, (await fits(visitor)) <= 0]).toEqual([name, true]);
    await accessible(visitor, `A preview's main page (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `main-${name}.png`), fullPage: true });
    await visitor.getByRole("main").getByRole("link", { name: "First page" }).first().click();
    await expect(visitor).toHaveURL(`${address}/first-page`);
    await accessible(visitor, `A preview's page (${name})`);
    // The exhibit's name in its header leads back within the preview.
    await visitor.getByRole("banner").getByRole("link", { name: "Invented lighthouses" }).click();
    await expect(visitor).toHaveURL(address);
    expect(failed).toEqual([]);
    expect(wrong).toEqual([]);
    const usual = await visitor.request.get(`${publicSite}/exhibits/invented-lighthouses`, {
      headers: { accept: "text/html" },
    });
    expect(usual.status()).toBe(404);
    await context.close();
  }

  await page.getByRole("button", { name: "Turn it off" }).click();
  await expect(card.getByText("There is no link now.")).toBeVisible();
  const visitor = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const shut = await visitor.goto(address);
  expect(shut?.status()).toBe(404);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(
    "This preview link doesn't work",
  );
  await accessible(visitor, "A preview link that was turned off");
  await visitor.screenshot({ path: join(SHOTS, "closed.png") });
  await visitor.close();

  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await expect(page).toHaveURL(/\/design\/exhibits$/);
  expect(errors).toEqual([]);
});
