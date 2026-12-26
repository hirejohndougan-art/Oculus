// The Exhibits page and what a new exhibit starts with, in a real browser
// against a throwaway database, at desktop and phone width (T-207e). Every
// value is invented; all of it is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "exhibits-page");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("a new exhibit's main page keeps its list, and the Exhibits page lists it once published", async ({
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
  const design = `/sites/${siteId}/design`;

  await page.goto(`${design}/exhibits`);
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented harbour lights");
  await page.getByRole("button", { name: "Make the exhibit" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Invented harbour lights" }),
  ).toBeVisible();
  const exhibit = new URL(page.url()).pathname.replace(/\/overview$/, "");
  await page.getByRole("textbox", { name: /Summary/ }).fill("Invented words about lights.");
  await page.getByRole("button", { name: "Save overview" }).click();
  await expect(page.getByText("Saved in the exhibit's draft.", { exact: false })).toBeVisible();

  // Its main page in the page builder: the list as visitors will see it, and locked.
  await page.goto(`${exhibit}/pages`);
  await page.getByRole("link", { name: "Edit Invented harbour lights" }).click();
  const canvas = page.locator("iframe").first().contentFrame();
  await expect(canvas.getByRole("heading", { name: "In this exhibit" })).toBeVisible();
  await expect(canvas.getByRole("link", { name: "First page" })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "builder.png") });

  const visitor = await browser.newPage();
  await visitor.goto(`${publicSite}/exhibits`);
  await expect(visitor.getByText("Invented harbour lights")).toHaveCount(0);

  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  for (const [name, width] of WIDTHS) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/exhibits`);
    await expect(visitor.getByRole("heading", { level: 1, name: "Exhibits" })).toBeVisible();
    await expect(visitor.getByText("Invented words about lights.")).toBeVisible();
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `The Exhibits page (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `public-${name}.png`), fullPage: true });
    await visitor.getByRole("link", { name: "Invented harbour lights" }).click();
    await expect(visitor.getByRole("heading", { name: "In this exhibit" })).toHaveCount(1);
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `An exhibit's main page as Oculus starts it (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `main-${name}.png`), fullPage: true });
  }

  // Its last day over, it is under Past exhibits, at the same address (T-207g).
  await page.goto(`${exhibit}/overview`);
  await page.getByRole("textbox", { name: /On view until/ }).fill("2001-05-06");
  await page.getByRole("button", { name: "Save overview" }).click();
  await expect(page.getByText("Saved in the exhibit's draft.", { exact: false })).toBeVisible();
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  for (const [name, width] of WIDTHS) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/exhibits`);
    const past = visitor.getByRole("region", { name: "Past exhibits" });
    await expect(past.getByText("On view until 6 May 2001")).toBeVisible();
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `The Exhibits page with past exhibits (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `past-${name}.png`), fullPage: true });
    await past.getByRole("link", { name: "Invented harbour lights" }).click();
    await expect(visitor).toHaveURL(`${publicSite}/exhibits/invented-harbour-lights`);
  }
  await page.goto(`${design}/exhibits`);
  await expect(page.getByText("Closed: under Past exhibits, still readable")).toBeVisible();
  await accessible(page, "Design, the exhibits, one of them past");
  await visitor.close();

  await page.goto(`${design}/exhibits`);
  await page.getByRole("button", { name: "Remove Invented harbour lights" }).click();
  await page.getByRole("button", { name: "Take it off" }).click();
  await page
    .getByRole("region", { name: "Coming off the site" })
    .getByRole("button", { name: "Publish the exhibit" })
    .click();
  await expect(page.getByRole("region", { name: "Coming off the site" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
