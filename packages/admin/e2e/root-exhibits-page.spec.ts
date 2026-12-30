// The Exhibits page and what a new exhibit starts with, in a real browser
// against a throwaway database, at desktop and phone width (T-207e). Every
// value is invented; all of it is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, makeExhibit, savedByItself, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "exhibits-page");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The list as it is now, at both widths. */
async function shoot(page: Page, place: string): Promise<void> {
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect([place, name, (await fits(page)) <= 0]).toEqual([place, name, true]);
    await accessible(page, `Design, the exhibits: ${place} (${name})`);
    await page.screenshot({ path: join(SHOTS, `list-${place}-${name}.png`), fullPage: true });
  }
}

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

  const exhibit = await makeExhibit(page, siteId, "Invented harbour lights");
  await page.getByRole("textbox", { name: /Description/ }).fill("Invented words about lights.");
  await savedByItself(page);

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

  // Moved to Past exhibits, it is off the site: its old link says it has closed (S-2940).
  const list = `${design}/exhibits`;
  await page.goto(list);
  await page.getByRole("button", { name: "Move to past: Invented harbour lights" }).click();
  await accessible(page, "Design, the exhibits, asking before one is moved");
  await page.getByRole("button", { name: "Move it to past exhibits" }).click();
  await expect(page.getByText(/is in Past exhibits\. Visitors no longer see it/)).toBeVisible();
  for (const [name, width] of WIDTHS) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/exhibits`);
    await expect(visitor.getByText("Invented harbour lights")).toHaveCount(0);
    await visitor.goto(`${publicSite}/exhibits/invented-harbour-lights`);
    await expect(
      visitor.getByRole("heading", { level: 1, name: "This exhibit has closed" }),
    ).toBeVisible();
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `An old link to a past exhibit (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `closed-${name}.png`), fullPage: true });
  }

  // Looked through as visitors saw it, then put back up, then deleted: each place at both widths.
  const place = (name: RegExp) => page.getByRole("link", { name }).click();
  await place(/^Past exhibits/);
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: /^Look through it: Invented harbour lights/ }).click();
  const past = await opened;
  await expect(past.getByText("Invented words about lights.").first()).toBeVisible();
  await past.close();
  await shoot(page, "past");
  await page.getByRole("button", { name: "Put back on the site: Invented harbour lights" }).click();
  await page.getByRole("button", { name: "Put it back", exact: true }).click();
  await expect(page.getByText("Invented harbour lights is on the site again.")).toBeVisible();
  await place(/^On the site/);
  await expect(page.getByText(/^2 pages, always on view$/)).toBeVisible();
  await shoot(page, "site");
  await visitor.goto(`${publicSite}/exhibits/invented-harbour-lights`);
  await expect(visitor.getByRole("heading", { name: "In this exhibit" })).toHaveCount(1);
  await page.getByRole("button", { name: "Delete: Invented harbour lights", exact: true }).click();
  await page.getByRole("button", { name: "Delete it" }).click();
  await expect(page.getByText("Invented harbour lights was deleted.")).toBeVisible();
  await place(/^Trash/);
  await expect(page.getByText(/Erased for good on .*, in 30 days$/)).toBeVisible();
  await shoot(page, "trash");
  const gone = await visitor.goto(`${publicSite}/exhibits/invented-harbour-lights`);
  expect(gone?.status()).toBe(404);
  await expect(visitor.getByText("This exhibit has closed")).toHaveCount(0);
  await visitor.close();

  // Two more, ticked and deleted together, and then the whole Trash emptied (S-3230).
  for (const name of ["Invented kites", "Invented lamps"]) await makeExhibit(page, siteId, name);
  await page.goto(`${list}?show=drafts`);
  for (const name of ["Invented kites", "Invented lamps"])
    await page.getByRole("checkbox", { name: `Select ${name}` }).press("Space");
  await expect(page.getByText("2 selected")).toBeVisible();
  // Published from the list, one and then several (S-3390), and deleted from On the site.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Publish 2 exhibits?")).toBeVisible();
  await shoot(page, "publishing-several");
  await page.getByRole("button", { name: "Leave them as they are" }).click();
  await page.getByRole("button", { name: "Publish: Invented kites" }).click();
  await expect(page.getByText("Publish Invented kites?")).toBeVisible();
  await shoot(page, "publishing");
  await page.getByRole("button", { name: "Publish it", exact: true }).click();
  await expect(page.getByText("Invented kites is on the site. Visitors see it now.")).toBeVisible();
  await expect(page.getByText("1 selected")).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish them" }).click();
  // Its first page has the same title as the other's: the check asks once more.
  await expect(page.getByText(/so 1 exhibit isn't on the site yet:/)).toBeVisible();
  await shoot(page, "publishing-warned");
  await page.getByRole("button", { name: "Publish them anyway" }).click();
  await expect(page.getByText("1 exhibit is on the site. Visitors see it now.")).toBeVisible();
  const seen = await browser.newPage();
  await seen.goto(`${publicSite}/exhibits`);
  for (const name of ["Invented kites", "Invented lamps"])
    await expect(seen.getByRole("link", { name })).toBeVisible();
  await seen.close();
  await place(/^On the site \(2\)/);
  for (const name of ["Invented kites", "Invented lamps"])
    await page.getByRole("checkbox", { name: `Select ${name}` }).press("Space");
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await shoot(page, "several");
  await page.getByRole("button", { name: "Delete them" }).click();
  await expect(page.getByText("2 exhibits were deleted.")).toBeVisible();
  await place(/^Trash \(3\)/);
  await page.getByRole("button", { name: "Empty the Trash" }).click();
  await expect(
    page.getByText("Empty the Trash? 3 exhibits will be erased for good."),
  ).toBeVisible();
  await shoot(page, "emptying");
  await page.getByRole("button", { name: "Erase everything in the Trash" }).click();
  await expect(page.getByText("The Trash is empty.")).toBeVisible();
  expect(errors).toEqual([]);
});
