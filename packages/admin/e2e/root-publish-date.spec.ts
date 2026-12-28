// Setting a date to publish on in a real browser (T-207m), at phone and
// desktop width, for an exhibit and for the site's own changes: set on the
// organization's clocks, said, changed and taken away. That it is kept when
// it comes is tested with the API. Every value is invented; what is made is
// taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "publish-date");
const PAGE = "f4b3a5d2-4c6e-4f80-9bac-000000000001";
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function setOne(page: Page, what: "exhibit" | "site") {
  if (what === "exhibit") {
    await page.getByRole("button", { name: "Publish on a set date" }).click();
    const when = page.getByLabel("Publish on");
    const day = (await when.inputValue()).slice(0, 10);
    await when.fill(`${day}T14:30`);
  } else {
    // Among the site's changes the day and time stand ready (S-2800).
    await page.getByLabel("Time", { exact: true }).fill("14:30");
  }
  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    expect([what, name, (await fits(page)) <= 0]).toEqual([what, name, true]);
    await accessible(page, `${what}: a date to publish on (${name})`);
    await page.screenshot({ path: join(SHOTS, `${what}-${name}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "Set the date", exact: true }).click();
  await expect(page.getByText(/published by itself on .* at 2:30\sPM/).last()).toBeVisible();
  await page.reload();
  await expect(page.getByText(/published by itself on .* at 2:30\sPM/).last()).toBeVisible();
  await page.screenshot({ path: join(SHOTS, `${what}-set.png`) });
}

test("an exhibit and the site are set to be published on a date", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented windmills");
  await page.getByRole("button", { name: "Make the exhibit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Invented windmills" })).toBeVisible();
  await page.getByRole("link", { name: "Publish", exact: true }).click();
  await setOne(page, "exhibit");
  await page.getByRole("button", { name: "Take the date away" }).click();
  await expect(page.getByText(/^The date was taken away/)).toBeVisible();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await expect(page).toHaveURL(/\/design\/exhibits$/);

  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [{ id: PAGE, title: "Invented hours", address: "/invented-hours", blocks: [] }],
    versions: { [PAGE]: 0 },
  });
  await page.goto(`/sites/${siteId}/design/changes`);
  await setOne(page, "site");
  // Thrown away with the changes it was for.
  await page.getByRole("button", { name: "Undo all of them" }).click();
  await page.getByRole("button", { name: "Undo all of them" }).click();
  await expect(page.getByText(/published by itself/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
