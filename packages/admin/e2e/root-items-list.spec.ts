// The Items list in a real browser (S-3500, S-3510): every kind in the
// filter, ordered by its headings, gone to a page by its number, and several
// records ticked, published, returned to draft and deleted together; with
// Siteimprove Alfa's rules, at desktop and phone width. Every record is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, seed, signInRoot } from "./helpers";

test("the Items list: kinds, headings, pages and several at once", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/list_item",
    {
      template: {
        key: "list_item",
        label: "List item",
        appliesTo: ["object", "event"],
        fields: [
          {
            key: "rights",
            label: "Rights statement",
            kind: "rights",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      },
    },
    { "if-none-match": "*" },
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/list_item/dublin-core",
    {
      mapping: { template: "list_item", entries: [{ field: "rights", term: "rights" }] },
    },
    { "if-none-match": "*" },
  );
  for (let n = 1; n <= 28; n += 1) {
    await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "object",
        title: `Listed teacup ${String(n).padStart(2, "0")}`,
        templateKey: "list_item",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
      },
    });
  }
  const shots = join("test-results", "items-list");
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  const table = page.getByRole("table");
  const search = page.getByLabel(/^Search this site's records/);
  await search.fill("teacup");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(table).toContainText("Search results, page 1 of 2 (28 records)");

  // Every kind, whether or not the organization has record types.
  await page.getByRole("button", { name: /Any type/ }).click();
  await expect(page.getByRole("option", { name: "Place" })).toBeVisible();
  await page.screenshot({ path: join(shots, "kinds.png") });
  await page.getByRole("option", { name: "Object", exact: true }).click();
  await expect(table).toContainText("page 1 of 2");

  const first = table.getByRole("link").first();
  await table.getByRole("button", { name: "Title" }).click();
  await expect(first).toHaveText("Listed teacup 01");
  await table.getByRole("button", { name: "Title" }).click();
  await expect(first).toHaveText("Listed teacup 28");
  await page.getByRole("textbox", { name: "Page", exact: true }).fill("2");
  await page.keyboard.press("Enter");
  await expect(table).toContainText("page 2 of 2");
  await expect(first).toHaveText("Listed teacup 03");
  await accessible(page, "Items list");

  const bar = page.getByRole("group", { name: "Several records at once" });
  await bar.getByText("Select all 3 on this page").click();
  await expect(bar.getByText("3 selected")).toBeVisible();
  await bar.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Publish 3 records?")).toBeVisible();
  await accessible(page, "Items list, asking");
  await page.screenshot({ path: join(shots, "asking.png") });
  await page.getByRole("button", { name: "Publish them" }).click();
  await expect(page.getByText("3 records published.")).toBeVisible();
  await expect(table.getByText("Published")).toHaveCount(3);
  await page.screenshot({ path: join(shots, "published.png"), fullPage: true });

  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Nothing here can be done to these records.")).toBeVisible();
  await page.getByRole("button", { name: "Leave them as they are" }).click();
  await bar.getByRole("button", { name: "Return to draft" }).click();
  await page.getByRole("button", { name: "Return them to draft" }).click();
  await expect(page.getByText("3 records returned to draft.")).toBeVisible();
  await bar.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete them" }).click();
  await expect(page.getByText("3 records deleted.")).toBeVisible();
  // The page they were on is gone: back on the last one there is.
  await expect(table).toContainText("page 1 of 1 (25 records)");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("checkbox", { name: "Select Listed teacup 25" }).check();
  await expect(bar.getByText("1 selected")).toBeVisible();
  // Back at the top, and still there: ticking the box scrolled the page, and the
  // target-size rule reads buttons half under the top bar as too small.
  await expect
    .poll(async () => {
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await page.waitForTimeout(150);
      return page.evaluate(() => window.scrollY);
    })
    .toBe(0);
  await accessible(page, "Items list, phone");
  await page.screenshot({ path: join(shots, "phone.png"), fullPage: true });
  // All of them, from the phone; other tests find the list as it was.
  await bar.getByText("Select all 25 on this page").click();
  await expect(bar.getByText("25 selected")).toBeVisible();
  await bar.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete them" }).click();
  await expect(page.getByText("25 records deleted.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^No records match/)).toBeVisible();
  expect(errors).toEqual([]);
});
