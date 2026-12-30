// Messages between two people (S-3300) in a real browser: written from the
// People page with a file, counted on the other's icon, opened and answered,
// on a desktop and a phone. Pictures go to test-results/messages/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, makeMember, seed, signInAndSetUp, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "messages");
const picture = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

test("one person writes to another, who answers", async ({ page, browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await makeMember({
    email: "writer@example.org",
    displayName: "Wanda Writer",
    roles: ["cataloger"],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInRoot(page);
  await page.goto("/directory");
  await page.getByRole("link", { name: "Message Wanda Writer" }).click();
  await expect(page.getByRole("checkbox", { name: "Wanda Writer" })).toBeChecked();
  await accessible(page, "a new message");
  await page.getByLabel("Message", { exact: true }).fill("Could you look at this?\nIt came today.");
  await page.locator('input[type="file"]').setInputFiles({
    name: "invented-letter.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("An invented letter."),
  });
  await expect(page.getByText("invented-letter.txt (1 KB)")).toBeVisible();
  await picture(page, "new");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("link", { name: "invented-letter.txt (1 KB)" })).toBeVisible();

  const context = await browser.newContext();
  const other = await context.newPage();
  await signInAndSetUp(other, "writer@example.org", seed().password);
  const icon = other.getByRole("link", { name: "Messages, 1 unread" });
  await expect(icon).toBeVisible();
  await icon.click();
  await picture(other, "list");
  await other.getByRole("link", { name: /Invented Root/ }).click();
  await expect(other.getByText("It came today.")).toBeVisible();
  const [download] = await Promise.all([
    other.waitForEvent("download"),
    other.getByRole("link", { name: "invented-letter.txt (1 KB)" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("invented-letter.txt");
  await expect(other.getByRole("link", { name: "Messages, none unread" })).toBeVisible();
  await other.getByLabel("Write a message").fill("Yes, on Friday.");
  await other.getByRole("button", { name: "Send", exact: true }).click();
  await expect(other.getByText("Yes, on Friday.").first()).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByRole("listitem").getByText("Yes, on Friday.").first()).toBeVisible();
  await picture(page, "conversation");
  await accessible(page, "a conversation");
  await page.setViewportSize({ width: 360, height: 760 });
  for (const [name, path] of [
    ["phone-list", "/messages"],
    ["phone-conversation", new URL(page.url()).pathname],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("link", { name: /^Messages, / })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await measure(page), path).toEqual([]);
    await picture(page, name);
  }
  expect(errors).toEqual([]);
});
