// Someone given one exhibit to edit and nothing else (T-207f), in a real
// browser against a throwaway database, at desktop and phone width: a site
// manager gives it, they edit it and send it, it comes back with a note, and
// it is published. Every value is invented; what is made is taken off.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, makeMember, seed, signInAndSetUp, signInRoot } from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "exhibit-editor");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("a volunteer edits one exhibit, sends it, and a site manager publishes it", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  const { password } = seed();
  const email = "exhibit.volunteer@example.org";
  await makeMember({ email, displayName: "Exhibit Volunteer", roles: [] });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const design = `/sites/${siteId}/design`;
  await page.goto(`${design}/exhibits`);
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented ferries");
  await page.getByRole("button", { name: "Make the exhibit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Invented ferries" })).toBeVisible();
  const exhibit = new URL(page.url()).pathname.replace(/\/overview$/, "");

  // Given to them on its Overview.
  const card = page.getByRole("region", { name: "Who can edit only this exhibit" });
  await expect(card.getByText("Nobody. The site's managers can always edit it.")).toBeVisible();
  await card.getByRole("button", { name: /Person/ }).click();
  await page.getByRole("option", { name: "Exhibit Volunteer" }).click();
  await card.getByRole("button", { name: "Let them edit it" }).click();
  await expect(card.getByText(/can edit this exhibit and nothing else/)).toBeVisible();
  for (const [name, width] of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `An exhibit's Overview with its editors (${name})`);
    await card.screenshot({ path: join(SHOTS, `given-${name}.png`) });
  }

  // They sign in and land on it: the exhibit is all they are offered.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const theirs = await context.newPage();
  const theirErrors = collectErrors(theirs);
  await signInAndSetUp(theirs, email, password);
  await expect(theirs.getByRole("heading", { level: 1, name: "Your exhibits" })).toBeVisible();
  const nav = theirs.getByRole("navigation", { name: "Oculus" });
  await expect(nav.getByRole("link", { name: "Your exhibits" })).toBeVisible();
  for (const gone of ["Design", "Items", "Home", "People"])
    await expect(nav.getByRole("link", { name: gone, exact: true })).toHaveCount(0);
  await theirs.getByRole("link", { name: "Invented ferries" }).click();
  await expect(theirs.getByRole("heading", { level: 1, name: "Invented ferries" })).toBeVisible();
  await expect(theirs.getByText("Who can edit only this exhibit")).toHaveCount(0);
  await theirs.getByRole("textbox", { name: /Summary/ }).fill("Invented words about ferries.");
  await theirs.getByRole("button", { name: "Save overview" }).click();
  const saved = theirs.getByText("Saved in the exhibit's draft.", { exact: false });
  await expect(saved).toBeVisible();
  for (const [name, width] of WIDTHS) {
    await theirs.setViewportSize({ width, height: 900 });
    for (const tab of ["", "/overview", "/pages", "/header", "/menus", "/publish"]) {
      await theirs.goto(tab === "" ? `${design}/exhibits` : `${exhibit}${tab}`);
      await expect(theirs.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(theirs.getByText("Loading…")).toHaveCount(0);
      expect([tab, name, (await fits(theirs)) <= 0]).toEqual([tab, name, true]);
      await accessible(theirs, `An exhibit's editor${tab} (${name})`);
      await theirs.screenshot({
        path: join(SHOTS, `editor${tab.replace("/", "-")}-${name}.png`),
        fullPage: true,
      });
    }
  }

  // Its main page in the page builder, where finishing sends it on.
  await theirs.goto(`${exhibit}/pages`);
  await theirs.getByRole("link", { name: "Edit Invented ferries" }).click();
  const canvas = theirs.locator("iframe").first().contentFrame();
  await expect(canvas.getByRole("heading", { name: "In this exhibit" })).toBeVisible();
  await expect(theirs.getByRole("button", { name: "Submit for review" })).toBeVisible();
  await theirs.screenshot({ path: join(SHOTS, "editor-builder.png") });

  await theirs.goto(`${exhibit}/publish`);
  await theirs.getByRole("textbox", { name: /Note to the site manager/ }).fill("Is it too long?");
  await theirs.getByRole("button", { name: "Send it for review" }).click();
  await expect(theirs.getByText(/Sent for review by Exhibit Volunteer/)).toBeVisible();

  // The site manager reads it, sends it back, and it is sent again.
  await page.goto(`${exhibit}/publish`);
  await expect(page.getByText(/sent it to be published/)).toBeVisible();
  await expect(page.getByText("Is it too long?")).toBeVisible();
  await page.getByRole("button", { name: "Send it back" }).click();
  await page.getByRole("textbox", { name: /What to change/ }).fill("Say when they ran.");
  await accessible(page, "An exhibit sent for review, being sent back");
  await page.screenshot({ path: join(SHOTS, "review.png"), fullPage: true });
  await page.getByRole("button", { name: "Send it back" }).click();
  await expect(page.getByText(/sent it back on/)).toBeVisible();
  await theirs.reload();
  await expect(theirs.getByText("Say when they ran.")).toBeVisible();
  await theirs.screenshot({ path: join(SHOTS, "sent-back.png"), fullPage: true });
  await theirs.getByRole("button", { name: "Send it for review" }).click();
  await expect(theirs.getByText(/Sent for review by/)).toBeVisible();
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  await theirs.reload();
  await expect(theirs.getByText("Visitors see this exhibit as it is here.")).toBeVisible();

  // Taken back: nothing is left for them.
  await page.goto(`${exhibit}/overview`);
  await page.getByRole("button", { name: "Take it back from Exhibit Volunteer" }).click();
  await expect(page.getByText("Exhibit Volunteer can no longer edit it.")).toBeVisible();
  const shut = await theirs.request.get(`/api/sites/${siteId}/pages`);
  expect(shut.status()).toBe(403);
  await context.close();

  await page.goto(`${design}/exhibits`);
  await page.getByRole("button", { name: "Remove Invented ferries" }).click();
  await page.getByRole("button", { name: "Take it off" }).click();
  await page
    .getByRole("region", { name: "Coming off the site" })
    .getByRole("button", { name: "Publish the exhibit" })
    .click();
  await expect(page.getByRole("region", { name: "Coming off the site" })).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(theirErrors).toEqual([]);
});
