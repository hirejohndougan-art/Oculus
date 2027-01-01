// System settings › Health on one page (S-3150): "Check my setup", the
// server's checks as a compact list and the Problems list, in a real browser
// at desktop and phone width with Siteimprove Alfa's rules. All invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

const shots = process.env.OCULUS_E2E_SHOTS;

test("Health holds the setup, the server's checks and the problems", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await signInRoot(page);
  for (const [name, width] of [
    ["desktop", 1280],
    ["phone", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/setup");
    await expect(page.getByRole("list", { name: "Each feature" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Check my setup" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Problems" })).toBeVisible();
    // Nothing slides sideways.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await accessible(page, `Health (${name})`);
    await page.getByRole("button", { name: "Start" }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText(/needs? attention, |checked on this server work/)).toBeVisible({
      timeout: 60_000,
    });
    if (shots !== undefined) {
      mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `health-${name}.png`), fullPage: true });
    }
    // From the top: the wizard scrolled down to its next step, which left the
    // tabs half under the bar that stays at the top.
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await accessible(page, `Health (${name})`);
  }
  // The Problems list's old address goes to that part of the page.
  await page.goto("/settings/problems");
  await expect(page.getByRole("heading", { level: 2, name: "Problems" })).toBeInViewport({
    timeout: 60_000,
  });
  expect(errors).toEqual([]);
});
