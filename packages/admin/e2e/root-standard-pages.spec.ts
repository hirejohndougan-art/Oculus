// The standard pages (T-205) in a real browser against a throwaway database:
// Design › Pages lists what every site has, at desktop and phone width; News
// is hidden, published and gone from the public site, then back; Contact is
// started as a draft, and in the page builder its details have a lock, can be
// moved by keyboard and can't be deleted; on an About page the site made
// itself, a text is marked as one the page keeps (S-1030); a menu's link to a standard page
// follows whether the page is there. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

/** Publishes the design, whatever the accessibility check asks about. */
async function publish(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Publish changes" }).click();
  const anyway = page.getByRole("button", { name: "Publish anyway" });
  const done = page.getByText("Published. The public site shows", { exact: false });
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();
}

test("standard pages are listed, hidden, started and kept", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const shots = join("test-results", "standard-pages");
  mkdirSync(shots, { recursive: true });
  const status = async (path: string) =>
    (await page.request.get(`${publicSite}${path}`, { headers: { accept: "text/html" } })).status();
  const row = (name: string) => page.getByRole("group", { name: `Page: ${name}`, exact: true });
  const pages = `/sites/${siteId}/design/pages`;

  // A menu that links to News and to Contact, by what they are.
  await page.goto(`/sites/${siteId}/design/menus`);
  for (const name of ["News", "Contact"]) {
    await page.getByRole("button", { name: "Add a link to the main menu" }).click();
    const link = page.getByRole("group", { name: /^Main menu: link \d+$/ });
    await link.getByRole("button", { name: /Goes to/ }).click();
    await page.getByRole("option", { name: "A standard page" }).click();
    await link.getByRole("button", { name: /The standard page/ }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await expect(page.getByRole("group", { name: `Main menu: ${name}` })).toBeVisible();
  }
  await accessible(page, "Design, Menus");
  // With a drop-down too: Contact under News, and out again.
  await page.getByRole("button", { name: "Into the drop-down above: Contact" }).click();
  const under = page.getByRole("list", { name: "The drop-down of News" });
  await expect(under.getByRole("listitem")).toHaveCount(1);
  await accessible(page, "Design, Menus with a drop-down");
  await page.screenshot({ path: join(shots, "menus.png"), fullPage: true });
  await page.getByRole("button", { name: "Out of the drop-down: Contact" }).click();
  await expect(page.getByRole("group", { name: "Main menu: Contact" })).toBeVisible();
  await page.getByRole("button", { name: "Save menus" }).click();
  await expect(page.getByText("Menus saved in the draft. Publish to show them.")).toBeVisible();

  await page.goto(pages);
  await expect(row("Browse")).toBeVisible();
  await expect(row("Browse").getByRole("button")).toHaveCount(0);
  await expect(row("Page not found")).toBeVisible();
  await accessible(page, "Design, Pages");
  await page.screenshot({ path: join(shots, "pages.png"), fullPage: true });

  // News hidden: gone once published, from the menu too, and back again.
  expect(await status("/news")).toBe(200);
  await row("News").getByRole("button", { name: "Hide News" }).click();
  await expect(row("News").getByText("Hidden")).toBeVisible();
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.getByText("Pages saved in the draft. Publish to show them.")).toBeVisible();
  expect(await status("/news")).toBe(200);
  await publish(page);
  await expect.poll(() => status("/news")).toBe(404);
  expect(await status("/events")).toBe(200);
  const menu = async () => {
    const reply = await page.request.get(`${publicSite}/browse`, {
      headers: { accept: "text/html" },
    });
    return /aria-label="Main"[\s\S]*?<\/nav>/.exec(await reply.text())?.[0] ?? "";
  };
  expect(await menu()).not.toMatch(/News|Contact/);
  await row("News").getByRole("button", { name: "Show News" }).click();
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.getByText("Pages saved in the draft. Publish to show them.")).toBeVisible();
  await publish(page);
  await expect.poll(menu).toContain('href="/news"');

  // On a phone: the same list, nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(pages);
  await expect(row("Contact")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await accessible(page, "Design, Pages on a phone");
  await page.screenshot({ path: join(shots, "pages-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Contact, started as a draft and opened in the page builder.
  await page.goto(pages);
  await row("Contact").getByRole("button", { name: "Start Contact" }).click();
  await expect(page.getByRole("checkbox", { name: /still a draft/ })).toBeChecked();
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.getByText("Pages saved in the draft. Publish to show them.")).toBeVisible();
  await expect(page.getByText(/1 page is still a draft/)).toBeVisible();
  expect(await status("/contact")).toBe(404);
  await row("Contact").getByRole("link", { name: "Open in the page builder" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  const editor = page.locator("#bpb-editor");
  const details = canvas.getByText("[Opening days and hours]");
  await details.click();
  const why = /“Contact details” always stays on this page/;
  await expect(editor.getByRole("note").filter({ hasText: why })).toBeVisible();
  await editor.getByRole("tab", { name: "Home", exact: true }).click();
  const remove = editor.getByRole("button", { name: "Delete", exact: true });
  if (!(await remove.first().isVisible())) {
    await editor.getByRole("tab", { name: "Home", exact: true }).click();
  }
  await expect(remove.first()).toBeDisabled();
  await page.screenshot({ path: join(shots, "builder.png") });
  await details.click();
  await page.keyboard.press("Delete");
  await expect(editor.getByText(why)).toHaveCount(2);
  await expect(details).toBeVisible();
  // Moved by keyboard, with its lock.
  const order = () =>
    canvas.locator(".bpb-widget").evaluateAll((all) => all.map((e) => e.getAttribute("data-id")));
  const before = await order();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(order).not.toEqual(before);
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(editor.getByText(/Draft saved/)).toBeVisible();

  // The site's own About page, from before the standard pages: no locks yet.
  await page.goto(pages);
  await row("About the invented archive")
    .getByRole("link", { name: "Open in the page builder" })
    .click();
  const texts = canvas.locator(".bpb-widget");
  await texts.first().click();
  const ask = editor.getByRole("group", { name: /Is this one of the parts/ });
  await expect(ask.getByRole("button")).toHaveText(["About text", "Mission", "Visit details"]);
  await page.screenshot({ path: join(shots, "keep-ask.png") });
  await ask.getByRole("button", { name: "About text" }).press("Enter");
  const kept = editor.getByRole("note").filter({ hasText: /“About text” always stays/ });
  await expect(kept.getByRole("button", { name: "Take this mark back" })).toBeVisible();
  await page.screenshot({ path: join(shots, "keep-marked.png") });
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(editor.getByText(/Draft saved/)).toBeVisible();
  await page.reload();
  await texts.first().click();
  await expect(kept).toBeVisible();
  const count = await texts.count();
  await page.keyboard.press("Delete");
  await expect(editor.getByText(/“About text” always stays/)).toHaveCount(2);
  expect(await texts.count()).toBe(count);
  // Not published yet, so the mark can still be taken back.
  await kept.getByRole("button", { name: "Take this mark back" }).press("Enter");
  await expect(ask).toBeVisible();
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(editor.getByText(/Draft saved/)).toBeVisible();
  expect(errors).toEqual([]);
});
