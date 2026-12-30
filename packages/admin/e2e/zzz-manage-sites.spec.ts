// A site manager's own sites (S-3340) and deleting one (S-3350) in a real
// browser: made without approval and closed to visitors, asked to be deleted,
// approved by a system manager, and put back by the site manager.
// Pictures go to test-results/manage-sites/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, makeMember, seed, signInAndSetUp, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "manage-sites");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

test("a site manager makes a site, asks for it to be deleted, and puts it back", async ({
  page,
  browser,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await makeMember({
    email: "sites.manager@example.org",
    displayName: "Sana Sitekeeper",
    roles: ["site_manager"],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAndSetUp(page, "sites.manager@example.org", seed().password);
  await page.getByRole("link", { name: "Manage sites" }).click();
  await page.getByRole("button", { name: "Make a site" }).click();
  await page.getByLabel("Its name").fill("Invented Cemetery");
  await accessible(page, "making a site");
  await picture(page, "make");
  await page.getByRole("button", { name: "Make the site" }).click();
  await expect(page.getByRole("link", { name: "Open Invented Cemetery" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Invented Cemetery", exact: true }),
  });
  await expect(card.getByText("Closed to visitors")).toBeVisible();
  await expect(card.getByText("Sana Sitekeeper")).toBeVisible();
  await card.getByRole("button", { name: "Delete: Invented Cemetery" }).click();
  await card.getByLabel("Why?").fill("It was only a try.");
  await card.getByLabel(/type its name/).fill("Invented Cemetery");
  await accessible(page, "asking for a site to be deleted");
  await picture(page, "delete");
  await card.getByRole("button", { name: "Ask for it to be deleted" }).click();
  await expect(card.getByText("Nothing has changed yet.", { exact: false })).toBeVisible();

  const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const root = await other.newPage();
  await signInRoot(root);
  await root.goto("/manage-sites");
  const theirs = root.getByRole("listitem").filter({
    has: root.getByRole("heading", { name: "Invented Cemetery", exact: true }),
  });
  await expect(theirs.getByText("It was only a try.")).toBeVisible();
  await accessible(root, "a request to delete a site");
  await picture(root, "answer");
  await theirs.getByRole("button", { name: /^Approve, to the trash: / }).click();
  await theirs.getByRole("button", { name: "Approve, to the trash", exact: true }).click();
  const bin = root.getByRole("region", { name: "Trash" });
  await expect(bin.getByRole("heading", { name: "Invented Cemetery" })).toBeVisible();
  await picture(root, "trash");
  await other.close();

  await page.reload();
  const mine = page.getByRole("region", { name: "Trash" });
  await expect(mine.getByText(/Kept at least until/)).toBeVisible();
  await accessible(page, "the trash");
  await page.setViewportSize({ width: 360, height: 760 });
  await page.waitForLoadState("networkidle");
  expect(await measure(page)).toEqual([]);
  await picture(page, "phone-trash");
  await mine.getByRole("button", { name: "Put it back: Invented Cemetery" }).click();
  await expect(card.getByText("Closed to visitors")).toBeVisible();
  await expect(mine.getByText("The trash is empty.")).toBeVisible();
  await card.getByRole("button", { name: "Delete: Invented Cemetery" }).click();
  expect(await measure(page)).toEqual([]);
  await picture(page, "phone-delete");
  expect(errors).toEqual([]);
});
