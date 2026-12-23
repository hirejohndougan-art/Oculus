// Import a spreadsheet, end to end (T-116): two drafts made with their ID
// numbers, one of them then updated by its number with the change shown
// first, and the update undone. Alfa checks the screen at its fullest, at a
// phone's width too. Every record is invented.
// Named root-… so it runs before site-lock.spec.ts adds more sites: with one
// site, signing in opens it.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "spreadsheet");

async function sheet(page: Page, name: string, csv: string) {
  await page
    .getByLabel(/CSV file or Excel workbook/)
    .setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Check the file" }).click();
}

async function choose(page: Page, label: RegExp, option: string) {
  await page.getByRole("button", { name: label }).first().click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("a spreadsheet makes drafts, updates one by its ID number, and is undone", async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: seed().siteName })).toBeVisible();
  const site = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await page.goto(`/sites/${site}/import-spreadsheet`);
  await sheet(
    page,
    "new.csv",
    "Title,ID number,Files\nInvented churn,2031.001,churn.jpg\nInvented crock,2031.002,\n",
  );
  await expect(page.getByText("2 rows: 2 would be made, 0 refused")).toBeVisible();
  await page.getByRole("button", { name: "Save as drafts" }).click();
  await expect(page.getByText("2 drafts were saved.")).toBeVisible();

  await choose(page, /What the rows do/, "Update records already here");
  await sheet(
    page,
    "changes.csv",
    "ID number,Title\n2031.002,Invented crock with lid\n2031.9,No\n",
  );
  await expect(
    page.getByText("2 rows: 1 would change a record, 0 would change nothing, 1 can't be used."),
  ).toBeVisible();
  await expect(page.locator("ins")).toHaveText("Invented crock with lid");
  await accessible(page, "Import a spreadsheet, an update");
  await page.screenshot({ path: join(SHOTS, "update.png"), fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({ path: join(SHOTS, "update-phone.png"), fullPage: true });
  await page.getByRole("button", { name: "Save the changes to 1 record" }).click();
  await expect(page.getByText("1 record was updated.")).toBeVisible();

  await page.getByRole("button", { name: "Undo the update from changes.csv" }).click();
  await page.getByRole("button", { name: "Yes, undo it" }).click();
  await expect(page.getByText(/changes\.csv: 1 record, 1 undone/)).toBeVisible();
  await accessible(page, "Import a spreadsheet, after an undo");
  expect(errors).toEqual([]);
});
