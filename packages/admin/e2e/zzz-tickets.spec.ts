// A ticket (S-3310) in a real browser: reported from Help, listed, given to
// someone, answered and noted; every screen on a desktop and a phone.
// Pictures go to test-results/tickets/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "tickets");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

test("a ticket is sent from Help, answered and moved on", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInRoot(page);
  await page.goto("/directory");
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Report or suggest something" }).click();
  await expect(page.getByLabel("Where in Oculus")).toHaveValue("People");
  await page.getByLabel("In a few words").fill("Invented labels are cut off");
  await page
    .getByLabel("What happened, and what did you expect?")
    .fill("The last column is cut in half.");
  await picture(page, "new");
  await accessible(page, "a new ticket");
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Invented labels are cut off" }),
  ).toBeVisible();
  const ticket = new URL(page.url()).pathname;
  await page.getByRole("textbox", { name: "Reply" }).fill("Only for managers.");
  await page.getByRole("button", { name: "Save as a private note" }).click();
  await expect(page.getByText("Only system managers see this")).toBeVisible();
  await page.getByRole("button", { name: /Where it stands/ }).click();
  await page.getByRole("option", { name: "Looking into it" }).click();
  await expect(page.getByText(/set it to “Looking into it”/)).toBeVisible();
  await page.getByRole("button", { name: "Pass it on" }).click();
  await expect(page.getByLabel("What to tell them")).toHaveValue(/^The last column/);
  await picture(page, "ticket");
  await accessible(page, "a ticket");

  await page.goto("/tickets");
  await expect(page.getByRole("link", { name: "Invented labels are cut off" })).toBeVisible();
  await picture(page, "list");
  await accessible(page, "Tickets");
  await page.setViewportSize({ width: 360, height: 760 });
  for (const [name, path] of [
    ["phone-list", "/tickets"],
    ["phone-ideas", "/tickets?view=ideas"],
    ["phone-new", "/tickets/new"],
    ["phone-ticket", ticket],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await measure(page), path).toEqual([]);
    await picture(page, name);
  }
  expect(errors).toEqual([]);
});
