// Managing people from the People page (S-3330) in a real browser: a site
// manager invites someone to their site with a role, sends it again and
// withdraws it, and gives a coworker a role beneath their profile; accounts
// stay the system manager's. Pictures go to test-results/manage-people/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, makeMember, seed, signInAndSetUp } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "manage-people");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

test("a site manager invites and manages the people of their site", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await makeMember({
    email: "site.manager@example.org",
    displayName: "Sita Manager",
    roles: ["site_manager"],
  });
  await makeMember({
    email: "site.helper@example.org",
    displayName: "Hal Helper",
    roles: ["read_only"],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAndSetUp(page, "site.manager@example.org", seed().password);
  await page.goto("/directory");
  await page
    .getByRole("navigation", { name: "Views of People" })
    .getByRole("link", { name: "Manage" })
    .click();
  await expect(page.getByRole("link", { name: "Hal Helper", exact: true })).toBeVisible();
  await page.goto("/people/invite");
  await page.getByLabel("Their email address").fill("late.comer@example.org");
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Cataloger" });
  await accessible(page, "inviting to one's own site");
  await picture(page, "invite");
  await page.getByRole("button", { name: "Send the invitation" }).click();
  await expect(page.getByText(/invitation is on its way to late.comer@example.org/)).toBeVisible();
  await page.getByRole("link", { name: "Back to People" }).click();
  const waiting = page.getByRole("region", { name: "Invited, not here yet" });
  await expect(waiting.getByText("late.comer@example.org").first()).toBeVisible();
  await waiting.getByRole("button", { name: "Send again to late.comer@example.org" }).click();
  await expect(waiting.getByText(/The link before it no longer works/)).toBeVisible();
  await picture(page, "manage");
  await accessible(page, "People, Manage");
  await waiting.getByRole("button", { name: /^Withdraw it: / }).click();
  await waiting.getByRole("button", { name: "Withdraw it", exact: true }).last().click();
  await expect(waiting.getByText(/was withdrawn/)).toBeVisible();

  await page.getByRole("link", { name: "Hal Helper", exact: true }).click();
  const give = page.getByRole("form", { name: "Give a role" });
  await give.getByLabel("Role").selectOption({ label: "Scanner" });
  await give.getByLabel("Site").selectOption({ index: 1 });
  await give.getByRole("button", { name: "Give the role" }).click();
  await expect(page.getByText("The role was given.")).toBeVisible();
  await expect(page.getByRole("button", { name: /password reset|two-step|Disable/ })).toHaveCount(
    0,
  );
  await accessible(page, "a person to manage");
  await picture(page, "person");
  const person = new URL(page.url()).pathname;
  await page.setViewportSize({ width: 360, height: 760 });
  for (const [name, path] of [
    ["phone-manage", "/people"],
    ["phone-invite", "/people/invite"],
    ["phone-person", person],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await measure(page), path).toEqual([]);
    await picture(page, name);
  }
  expect(errors).toEqual([]);
});
