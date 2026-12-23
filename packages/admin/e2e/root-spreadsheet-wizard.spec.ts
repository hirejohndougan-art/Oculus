// Import a spreadsheet step by step, end to end (T-186): a file with a
// suggested column and a bad row becomes drafts, then one of them is
// changed by its ID number. Alfa checks every step, and none is wider than a
// phone. Every record is invented.
// Named root-… so it runs before site-lock.spec.ts adds more sites: with one
// site, signing in opens it.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";

const SHOTS = join("test-results", "spreadsheet-wizard");

async function choose(page: Page, label: RegExp, option: string) {
  await page.getByRole("button", { name: label }).first().click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** The step's screen checked at full size and at a phone's width, then the next one. */
async function look(page: Page, step: string, last = false) {
  await accessible(page, `Import a spreadsheet, ${step}`);
  await page.screenshot({ path: join(SHOTS, `${step}.png`), fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({ path: join(SHOTS, `${step}-phone.png`), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });
  if (!last) await page.getByRole("button", { name: "Next", exact: true }).click();
}

async function start(
  page: Page,
  site: string,
  mode: string,
  template: string,
  name: string,
  csv: string,
) {
  await page.goto(`/sites/${site}/wizards/import-spreadsheet`);
  await choose(page, /What the rows do/, mode);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await choose(page, /Template/, template);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  if (template === "Archival description") {
    await choose(page, /Level of the units/, "file");
    await page.getByRole("button", { name: "Next", exact: true }).click();
  }
  await page
    .getByLabel(/CSV file or Excel workbook/)
    .setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(csv) });
}

test("the guided import makes drafts, then changes one of them", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: seed().siteName })).toBeVisible();
  const site = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await start(
    page,
    site,
    "Make new drafts",
    "Object",
    "guided-new.csv",
    "Name,ID number\nInvented anvil,2032.001\nInvented bellows,2032.002\n,2032.003\n",
  );
  await expect(page.getByText("3 rows to import.")).toBeVisible();
  await look(page, "file");
  await expect(page.getByText("Holds: Invented anvil · Invented bellows")).toBeVisible();
  await accessible(page, "Import a spreadsheet, a column suggested");
  await page.getByRole("button", { name: "Use it: Title for Name" }).click();
  await look(page, "columns");
  await expect(page.getByRole("article", { name: "Invented anvil" })).toBeVisible();
  await look(page, "preview");
  await expect(page.getByText("Type a title in this row, or delete the row.")).toBeVisible();
  await page.getByRole("checkbox", { name: /Leave out the row with a problem/ }).check();
  await look(page, "check");
  await expect(page.getByText("2 new drafts, leaving out 1 row")).toBeVisible();
  await look(page, "review", true);
  await page.getByRole("button", { name: "Import them" }).click();
  await expect(page.getByText(/Saved 2 new drafts\./)).toBeVisible();
  await look(page, "done", true);

  await start(
    page,
    site,
    "Update records already here",
    "Object",
    "guided-changes.csv",
    "ID number,Title\n2032.002,Invented bellows with nozzle\n2032.9,No\n",
  );
  await expect(page.getByText("2 rows to import.")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Holds: 2032.002 · 2032.9")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator("ins")).toHaveText("Invented bellows with nozzle");
  await look(page, "changes");
  await page.getByRole("button", { name: "Import them" }).click();
  await expect(page.getByText("1 record was updated.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Undo the update from guided-changes.csv" }),
  ).toBeVisible();
  await accessible(page, "Import a spreadsheet, an update done");

  // Names in term and link columns: one kept as a term, one found in the catalog.
  await start(
    page,
    site,
    "Make new drafts",
    "Archival description",
    "folders.csv",
    "Title,Creator,Subjects\nInvented letters,The donor,Harness\n",
  );
  await expect(page.getByText("1 row to import.")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("2 names, 1 still to match")).toBeVisible();
  await page.getByRole("button", { name: "Find the record: The donor" }).click();
  await page
    .getByRole("searchbox", { name: "Find the record “The donor” means" })
    .fill(seed().donorName);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("button", { name: `Choose ${seed().donorName}` })).toBeVisible();
  await accessible(page, "Import a spreadsheet, finding a name");
  await page.screenshot({ path: join(SHOTS, "names-finding.png"), fullPage: true });
  await page.getByRole("button", { name: `Choose ${seed().donorName}` }).click();
  await expect(page.getByText("2 names, all settled")).toBeVisible();
  await look(page, "names");
  await expect(
    page.getByRole("article", { name: "Invented letters" }).getByText(seed().donorName),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
