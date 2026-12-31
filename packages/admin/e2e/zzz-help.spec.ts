// Help inside Oculus (S-3320) in a real browser against the built admin and
// a throwaway database: the button's two choices, help beside the page, the
// full help with its contents, index and search, its own window, F1, and a
// phone. Siteimprove Alfa's rules run on each, and nothing is wider than the
// phone. The guides are the real ones.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

const SHOTS = join("test-results", "help");

test("help with this page, and the full help", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await signInRoot(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/storage");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "This page" })).toBeVisible();
  await expect(
    page.getByText("Looking after the collection: Rooms, shelves and boxes"),
  ).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "ask.png") });
  await page.getByRole("menuitem", { name: "This page" }).click();
  const panel = page.getByRole("complementary", { name: "Help with this page" });
  await expect(panel.getByRole("heading", { name: "Rooms, shelves and boxes" })).toBeFocused();
  // Beside the page, not over it.
  const main = await page.locator("#main").boundingBox();
  const side = await panel.boundingBox();
  expect((main?.x ?? 0) + (main?.width ?? 0)).toBeLessThanOrEqual((side?.x ?? 0) + 1);
  // To the end of the text, so its last links are seen whole and not under the
  // panel's bottom bar, where the target-size rule would take them as crowding it.
  await panel.getByRole("navigation", { name: "See also" }).getByRole("link").last().hover();
  await accessible(page, "Help with this page");
  await page.screenshot({ path: join(SHOTS, "page.png") });

  const popup = page.waitForEvent("popup");
  await panel.getByRole("button", { name: "Open in its own window" }).click();
  const own = await popup;
  await expect(own.getByRole("heading", { name: "Rooms, shelves and boxes" })).toBeVisible();
  await expect(own.getByRole("banner")).toBeHidden();
  await own.screenshot({ path: join(SHOTS, "window.png") });
  await own.close();
  await expect(panel).toHaveCount(0);

  // The key, then the full help from the panel, at the same topic.
  await page.keyboard.press("F1");
  await panel.getByRole("button", { name: "Full help" }).click();
  await expect(page.getByRole("textbox", { name: "Search help" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Rooms, shelves and boxes", level: 2 }),
  ).toBeVisible();
  await accessible(page, "Full help");
  await page.screenshot({ path: join(SHOTS, "full.png") });
  await page.getByRole("textbox", { name: "Search help" }).fill("barcode");
  await expect(page.getByRole("status").filter({ hasText: /\d+ topics/ })).toBeVisible();
  await accessible(page, "Full help, a search");
  await page.screenshot({ path: join(SHOTS, "search.png") });
  await page.getByRole("button", { name: "Index", exact: true }).click();
  await page.screenshot({ path: join(SHOTS, "index.png") });
  // A long managers' guide with tables and code, within its column.
  await page.goto("/help?topic=admin%2Fsettings%23email");
  await expect(page.getByRole("heading", { name: "Email", level: 2 })).toBeVisible();
  await accessible(page, "Full help, a managers' topic");
  await page.screenshot({ path: join(SHOTS, "managers.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/storage");
  await expect(page.getByRole("heading", { name: "Storage", level: 1 })).toBeVisible();
  await page.keyboard.press("F1");
  await expect(panel.getByRole("heading", { name: "Rooms, shelves and boxes" })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "phone-page.png") });
  await panel.getByRole("button", { name: "Full help" }).click();
  await expect(page.getByRole("textbox", { name: "Search help" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Rooms, shelves and boxes", level: 2 }),
  ).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await accessible(page, "Full help on a phone");
  await page.screenshot({ path: join(SHOTS, "phone-full.png"), fullPage: true });
  await page.getByRole("button", { name: "Close help and go back" }).click();
  await expect(page).toHaveURL(/\/storage$/);
  expect(errors).toEqual([]);
});
