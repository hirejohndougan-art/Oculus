// Design with more pages and exhibits than a screen holds (T-208c), in a
// real browser against a throwaway database, at desktop and phone width: the
// Pages tab shows a screenful and more when asked, the server finds a page by
// its words, a menu's link is chosen by typing, and an exhibit is found and
// given a page the same way. Every value is invented; all of it is taken off
// again at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const uuid = (kind: string, n: number) =>
  `${kind}a2f4c1e-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("long lists of pages and exhibits are read a screenful at a time", async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const design = `/sites/${siteId}/design`;
  const save = (changes: object) =>
    ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, changes);
  const shots = join("test-results", "many-pages");
  mkdirSync(shots, { recursive: true });

  const pages = Array.from({ length: 130 }, (_, i) => ({
    id: uuid("1", i + 1),
    title: `Invented page ${String(i + 1).padStart(3, "0")}`,
    address: `/invented/page-${String(i + 1)}`,
    blocks: [],
    blueprint: { v: 1, elements: [] },
  }));
  const exhibits = Array.from({ length: 60 }, (_, i) => ({
    id: uuid("2", i + 1),
    title: `Invented exhibit ${String(i + 1).padStart(3, "0")}`,
    coverPageId: uuid("1", i + 1),
    // One of its own, after the sixty covers.
    pageIds: [uuid("1", i + 61)],
  }));
  const zeros = (list: readonly { readonly id: string }[]) =>
    Object.fromEntries(list.map((p) => [p.id, 0]));
  await save({ pages, versions: zeros(pages) });
  await save({ exhibits, versions: zeros(exhibits) });

  const added = page.getByRole("region", { name: "Pages you write" });
  const rows = added.getByRole("group", { name: /^Page: Invented page/ });
  const find = page.getByRole("textbox", { name: "Find a page" });
  for (const [name, width] of [
    ["desktop", 1280],
    ["phone", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${design}/pages`);
    // With the exhibits' own pages, which are left out unless asked for (S-2840).
    await page.getByText("Order, and exhibits' pages").click();
    await page.getByRole("button", { name: /Belongs to/ }).click();
    await page.getByRole("option", { name: "The site or an exhibit" }).click();
    await expect(added.getByText(/^Showing 50 of \d+$/)).toBeVisible();
    await added.getByRole("button", { name: "Show more" }).click();
    await expect(added.getByText(/^Showing 100 of \d+$/)).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `Design, many pages (${name})`);
    await find.fill("page 11");
    await expect(rows).toHaveCount(10);
    await page.screenshot({ path: join(shots, `pages-${name}.png`), fullPage: true });
  }

  // A page found, opened, renamed and saved, on the phone.
  await rows
    .first()
    .getByRole("button", { name: /^More for/ })
    .click();
  await rows.first().getByRole("button", { name: "Name, address and settings" }).click();
  const title = page.getByRole("textbox", { name: /Title/ });
  await expect(title).toHaveValue("Invented page 110");
  await title.fill("Invented page 110, renamed");
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(page.getByText("Pages saved in the draft. Publish to show them.")).toBeVisible();
  await expect(
    added.getByRole("group", { name: "Page: Invented page 110, renamed" }),
  ).toBeVisible();

  // A menu's link, by keyboard: typed, chosen with the arrow keys and Enter.
  await page.goto(`${design}/menus`);
  await page.getByRole("button", { name: "Another website" }).click();
  await page.getByRole("textbox", { name: /Web address/ }).fill("https://example.org/");
  await page.getByRole("textbox", { name: "Name in the menu" }).fill("Invented link");
  await page.getByRole("button", { name: "Add to the menu" }).click();
  await page.getByRole("button", { name: "Edit Invented link" }).click();
  await page.getByRole("button", { name: "Change where it goes" }).click();
  await page.getByRole("button", { name: /Goes to/ }).click();
  await page.getByRole("option", { name: "One of the site's pages" }).click();
  const target = page.getByRole("combobox", { name: /The page/ });
  await target.click();
  await target.pressSequentially("renamed");
  await expect(page.getByRole("option", { name: /^Invented page 110, renamed/ })).toBeVisible();
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(target).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listbox")).toHaveAccessibleName(/The page/);
  await page.screenshot({ path: join(shots, "picker-phone.png") });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(target).toHaveValue("Invented page 110, renamed (/invented/page-50/page-110)");
  await expect(page.getByRole("option")).toHaveCount(0);
  // With the list closed: while one is open, everything around it is hidden from readers on purpose.
  await expect(page.locator("[data-live-announcer]")).toHaveText("", { timeout: 15_000 });
  // From the top: scrolled, the bar that stays in view covers part of the tabs.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await accessible(page, "Design, a page chosen");
  // It was saved as it was made: taken out again for the tests that follow.
  await page.getByRole("button", { name: "Remove from the menu" }).click();
  await expect(page.getByText("Saved. Publish to show it.")).toBeVisible();

  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    // Never published, so they are all in Drafts (S-2940).
    await page.goto(`${design}/exhibits?show=drafts`);
    await expect(page.getByText("Showing 50 of 60")).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await page.getByRole("textbox", { name: /Find an exhibit/ }).fill("060");
    await expect(page.getByRole("region", { name: "Drafts" }).getByRole("listitem")).toHaveCount(1);
    await accessible(page, `Design, many exhibits (${name})`);
    await page.screenshot({ path: join(shots, `exhibits-${name}.png`), fullPage: true });
  }
  // It opens in the builder (S-3240); its other screens keep their addresses.
  const found = page.getByRole("link", { name: "Invented exhibit 060" });
  await page.goto(`${(await found.getAttribute("href")) ?? ""}/pages`);
  await expect(page.getByRole("combobox", { name: /Use another page as the opening/ })).toHaveValue(
    "Invented page 060 (/invented/page-60)",
  );
  const add = page.getByRole("combobox", { name: /Or a page the site has/ });
  await add.click();
  await add.pressSequentially("page 129");
  await page.getByRole("option", { name: "Invented page 129 (/invented/page-129)" }).click();
  await page.getByRole("button", { name: "Put it in the exhibit" }).click();
  const inOrder = page.getByRole("list", { name: "Other pages, in order" });
  await expect(inOrder.getByRole("listitem")).toHaveCount(2);
  await expect(inOrder.getByRole("listitem").last()).toContainText("Invented page 129");
  await expect(page.locator("[data-live-announcer]")).toHaveText("", { timeout: 15_000 });
  await accessible(page, "Design, an exhibit's pages");
  await page.screenshot({ path: join(shots, "exhibit.png"), fullPage: true });
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(
    page.getByText("Saved in the exhibit's draft. Publish it to show it."),
  ).toBeVisible();

  // All of it off again, the exhibits first: they name the pages. The pages
  // they led to went under their covers (T-207a), so each is at a new version.
  await save({
    remove: exhibits.map((e) => e.id),
    versions: Object.fromEntries(exhibits.map((e) => [e.id, e.id === uuid("2", 60) ? 2 : 1])),
  });
  const versionOf = (n: number) => (n === 110 ? 3 : (n > 60 && n <= 120) || n === 129 ? 2 : 1);
  await save({
    remove: pages.map((p) => p.id),
    versions: Object.fromEntries(pages.map((p, i) => [p.id, versionOf(i + 1)])),
  });
  await page.goto(`${design}/exhibits?show=drafts`);
  await expect(page.getByText("There are no drafts.")).toBeVisible();
  expect(errors).toEqual([]);
});
