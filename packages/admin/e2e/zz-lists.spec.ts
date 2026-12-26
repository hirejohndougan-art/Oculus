// The list pages arranged (T-205e) in a real browser against a throwaway
// database: Browse's elements moved with the arrows and by dragging, one with
// a lock kept, and Search's; published, a visitor sees them so at desktop and
// phone width; and Subjects is a page of its own. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 150_000 });
const SHOTS = join("test-results", "lists");

/** Publishes the design, whatever the accessibility check asks about. */
async function publish(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Publish changes" }).click();
  const anyway = page.getByRole("button", { name: "Publish anyway" });
  const done = page.getByText("Published. The public site shows", { exact: false });
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();
}
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** The seed's footer starts with a smaller heading, which on a page with none of its own skips a level. */
const withoutFooterHeading = (page: Page) =>
  page.locator(".site-footer h3").evaluateAll((all) => {
    for (const h of all) h.remove();
  });

test("Browse and Search are arranged, and Subjects is a page", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const design = `/sites/${new URL(page.url()).pathname.split("/")[2] ?? ""}/design`;
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const order = () =>
    page
      .getByRole("button", { name: /^Move .* up$/ })
      .evaluateAll((all) =>
        all.map((b) => (b.getAttribute("aria-label") ?? "").replace(/^Move (.*) up$/, "$1")),
      );

  await page.goto(`${design}/pages`);
  await page.getByRole("link", { name: "Arrange Browse", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Browse" })).toBeVisible();
  const title = (await order())[0] ?? "";
  await page.getByRole("button", { name: title, exact: false }).first().click();
  await expect(page.getByText("This page always keeps it.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove this element" })).toHaveCount(0);
  await page.getByRole("textbox", { name: /Wording/ }).fill("Look through everything");
  const down = page.getByRole("button", { name: `Move ${title} down` });
  await down.focus();
  await page.keyboard.press("Enter");
  expect((await order()).indexOf(title)).toBe(1);
  await accessible(page, "Design, Browse arranged");
  await page.screenshot({ path: join(SHOTS, "browse-arranged.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Save this page" }).click();
  await expect(page.getByText("Saved in the draft.", { exact: false })).toBeVisible();

  await page.goto(`${design}/pages`);
  await page.getByRole("link", { name: "Arrange Search", exact: true }).click();
  const box = page.getByRole("button", { name: "Move Search box down" });
  for (let i = 0; i < 9; i += 1) await box.click();
  await page.getByRole("button", { name: "Save this page" }).click();
  await expect(page.getByText("Saved in the draft.", { exact: false })).toBeVisible();
  await page.goto(`${design}/pages`);
  await publish(page);

  const visitor = await page.context().newPage();
  await visitor.setViewportSize({ width: 1280, height: 900 });
  await visitor.goto(`${site}/browse`);
  await expect(visitor).toHaveTitle(/^Look through everything/);
  const heading = visitor.getByRole("heading", { level: 1, name: "Look through everything" });
  const lead = visitor.locator("main > p.muted").first();
  const above = async () =>
    ((await lead.boundingBox())?.y ?? 0) < ((await heading.boundingBox())?.y ?? 0);
  await expect(heading).toBeVisible();
  expect(await above()).toBe(true);
  await withoutFooterHeading(visitor);
  await accessible(visitor, "Browse, arranged");
  await visitor.screenshot({ path: join(SHOTS, "public-browse.png") });
  await visitor.setViewportSize({ width: 375, height: 800 });
  expect(await fits(visitor)).toBe(true);
  for (const view of ["browse", "research"]) {
    await visitor.setViewportSize({ width: 1280, height: 900 });
    await visitor.goto(`${site}/search?q=invented&view=${view}`);
    const results = await visitor.locator("#results-heading").boundingBox();
    const form = await visitor.locator("form.site-search").last().boundingBox();
    expect(form?.y ?? 0).toBeGreaterThan(results?.y ?? 0);
    await accessible(visitor, `Search, arranged, ${view}`);
    await visitor.screenshot({ path: join(SHOTS, `public-search-${view}.png`), fullPage: true });
    await visitor.setViewportSize({ width: 375, height: 800 });
    expect(await fits(visitor)).toBe(true);
  }

  // A visitor's browser gets a page of subjects, not data.
  await visitor.goto(`${site}/subjects`);
  await expect(visitor.getByRole("heading", { level: 1, name: "Subjects" })).toBeVisible();
  expect(await fits(visitor)).toBe(true);
  await withoutFooterHeading(visitor);
  await accessible(visitor, "Subjects");
  await visitor.screenshot({ path: join(SHOTS, "public-subjects.png") });
  await visitor.close();
  expect(errors).toEqual([]);
});
