// Each site's own storage (S-3540) in a real browser against the built admin
// and a throwaway database: a second site starts with no boxes, one made
// there isn't on the first site's list, and each list says whose it is.
// Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

const SHOTS = join("test-results", "storage");

/**
 * The site page is loaded and its site kept as the one worked in (S-928): it
 * is kept once `/api/me` has answered, which the page's frame doesn't wait for.
 */
async function remembered(page: Page): Promise<void> {
  const open = new URL(page.url()).pathname.split("/")[2] ?? "";
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(window.sessionStorage)
          .filter((key) => key.startsWith("oculus.site."))
          .map((key) => window.sessionStorage.getItem(key)),
      ),
    )
    .toEqual([open]);
}

test("each site's storage is its own", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await openSeedSite(page);
  const first = new URL(page.url()).pathname.split("/")[2] ?? "";
  const made = (await ask(page, first, "POST", "/api/sites", {
    name: "Invented storage library",
  })) as { siteId?: string; site?: { id?: string; siteId?: string } };
  const second = made.siteId ?? made.site?.siteId ?? made.site?.id ?? "";
  expect(second, JSON.stringify(made)).not.toBe("");
  await ask(page, first, "POST", "/api/storage/locations", {
    location: { kind: "storage", name: "Archive room", level: 0 },
  });

  await page.goto(`/sites/${second}/home`);
  await remembered(page);
  await page.goto("/storage");
  await expect(page.getByText(/Where Invented storage library keeps everything/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Locations" })).toHaveCount(0);
  await page.getByRole("button", { name: "Add a place" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Library cabinet");
  await page.getByRole("button", { name: "Save" }).click();
  const list = page.getByRole("list", { name: "Locations" });
  await expect(list.getByRole("link", { name: /Library cabinet/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /Archive room/ })).toHaveCount(0);
  await accessible(page, "Storage, a second site");
  await page.screenshot({ path: join(SHOTS, "second-site.png"), fullPage: true });

  await page.goto(`/sites/${first}/home`);
  await remembered(page);
  await page.goto("/storage");
  await expect(page.getByText(/keeps everything/)).toBeVisible();
  await expect(page.getByText(/Where Invented storage library/)).toHaveCount(0);
  await expect(list.getByRole("link", { name: /Archive room/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /Library cabinet/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});
