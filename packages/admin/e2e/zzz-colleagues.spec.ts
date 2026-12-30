// The people who sign in, for each other (S-3170), in a real browser: the card
// on Home asks for a profile, a photo is made small there and saved, the People
// page finds them, and both fit a phone. Pictures go to test-results/colleagues/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  collectErrors,
  gradientPng,
  makeMember,
  openSeedSite,
  signInRoot,
} from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "colleagues");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

test("a person fills in their profile, and others find them", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await makeMember({
    email: "colleague@example.org",
    displayName: "Vera Colleague",
    roles: ["cataloger"],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const home = `/sites/${new URL(page.url()).pathname.split("/")[2] ?? ""}/home`;
  await page.goto(home);

  const card = page.getByRole("region", { name: "Set up your profile" });
  await expect(card).toBeVisible();
  await picture(page, "home-card");
  await card.getByRole("link", { name: "Set it up" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
  await page.getByLabel("Job or role").fill("Keeper of invented maps");
  await page.getByLabel("About", { exact: true }).fill("Looks after the invented maps.");
  await page.getByLabel("Ask about", { exact: true }).fill("Maps, deeds");
  await page.getByLabel("Work phone", { exact: true }).fill("555-0100");
  await page.getByRole("checkbox", { name: "Tue" }).check();
  await page.getByRole("radio", { name: "Email" }).check();
  await page.locator('input[type="file"]').setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: gradientPng(900, 600),
  });
  await page.getByRole("slider", { name: "Bring the photo closer" }).fill("1.5");
  await picture(page, "profile");
  await accessible(page, "one's own profile");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  // The photo is in the bar as well, and really shows.
  await expect
    .poll(() =>
      page
        .locator("header img")
        .first()
        .evaluate((i) => (i as HTMLImageElement).naturalWidth),
    )
    .toBe(512);

  await page.goto("/directory");
  await expect(page.getByRole("link", { name: "Vera Colleague", exact: true })).toBeVisible();
  await picture(page, "people");
  await accessible(page, "the People page");
  await page.getByLabel("Name, job or subject").fill("deeds");
  await expect(page.getByRole("link", { name: "Vera Colleague", exact: true })).toBeHidden();
  await page.getByRole("main").getByRole("heading", { level: 2 }).getByRole("link").click();
  // Their own page, not the list still, which says the same of them.
  await expect(page).toHaveURL(/\/directory\/[^/]+$/);
  await expect(page.locator("h1#colleague")).toBeVisible();
  await expect(page.getByText("Keeper of invented maps")).toBeVisible();
  await picture(page, "person");
  await accessible(page, "one person");

  await page.setViewportSize({ width: 360, height: 760 });
  for (const path of ["/profile", "/directory"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await measure(page), path).toEqual([]);
    await picture(page, `phone${path.replace("/", "-")}`);
  }
  // Someone with a profile isn't asked again.
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
