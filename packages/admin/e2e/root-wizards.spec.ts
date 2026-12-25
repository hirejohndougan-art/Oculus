// Wizards on their own screens (S-931) in a real browser at a phone's width,
// against a throwaway database: the main button opens "What do you have?",
// the wizard is left unfinished and picked up from the records list, and the
// saved item's own page opens Move with that item filled in. Siteimprove
// Alfa's rules run on each screen, and nothing may scroll sideways or be too
// small to tap. Everything is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "wizards");

test("a wizard is started, left, picked up and finished from its own screen", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 360, height: 780 });
  const { siteName } = seed();
  const errors = collectErrors(page);
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  const home = page.url();
  const good = async (screen: string) => {
    await accessible(page, screen);
    expect(await measure(page), screen).toEqual([]);
    await page.screenshot({
      path: join(SHOTS, `${screen.replace(/[^a-z]+/gi, "-")}.png`),
      fullPage: true,
    });
  };

  // The main button opens the wizard, which asks what it is.
  await page.getByRole("link", { name: "+ Catalog an item" }).click();
  await expect(page.getByRole("heading", { name: /^What do you have\?/ })).toBeVisible();
  await good("What do you have");
  await page.getByRole("radio", { name: "I'm not sure" }).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /^What is it like\?/ })).toBeFocused();
  await good("What is it like");
  await page.getByText("One thing I can pick up").click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: /^Which is closest\?/ })).toBeVisible();
  await page.getByText("It is a picture taken with a camera").click();
  await page.getByRole("button", { name: "Next" }).click();
  // Past the files, to its name; then left there.
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("textbox", { name: /^Title/ }).fill("Invented ferry landing");
  const kept = page.waitForResponse(
    (r) => r.request().method() === "PUT" && r.url().includes("/api/wizard-drafts/") && r.ok(),
  );
  await page.getByRole("button", { name: "Next" }).click();
  await kept;
  await page.goto(home);

  // Waiting quietly on the records list, and on no other screen.
  const box = page.getByRole("list", { name: "Pick up where you left off" });
  await expect(box.getByRole("listitem")).toHaveCount(1);
  await good("Pick up where you left off");
  await page.goto("/loans");
  await expect(page.getByRole("link", { name: "Lend an item" })).toBeVisible();
  await expect(box).toHaveCount(0);
  await good("Loans");
  await page.goto(home);
  await box.getByRole("link", { name: /Invented ferry landing/ }).click();

  // Finished: saved as an item, and gone from the list.
  const save = page.getByRole("button", { name: "Save as a draft record" });
  for (let i = 0; i < 12 && !(await save.isVisible()); i += 1) {
    await page.getByRole("button", { name: "Next" }).click();
    await page.waitForTimeout(100);
  }
  await good("Check your answers");
  await save.click();
  await page.getByRole("link", { name: "Open it" }).click();

  // The item's own page: Move, with the item already in it.
  await expect(
    page.getByRole("heading", { level: 1, name: "Invented ferry landing" }),
  ).toBeVisible();
  await good("An item's own page");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem")).toContainText(["Print", "Move", "Lend", "Deaccession"]);
  await page.getByRole("menuitem", { name: "Move" }).click();
  await expect(page.getByRole("button", { name: "Remove Invented ferry landing" })).toBeVisible();
  await good("Move with the item filled in");
  await page.goto(home);
  await expect(page.getByRole("link", { name: "+ Catalog an item" })).toBeVisible();
  await expect(box).toHaveCount(0);
  expect(errors).toEqual([]);
});
