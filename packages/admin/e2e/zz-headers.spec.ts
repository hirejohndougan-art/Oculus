// A site's header (T-206) in a real browser against a throwaway database:
// its elements put in order with the buttons and by dragging from the
// keyboard, the main menu locked there and in the page builder, at desktop
// and phone width, and the public site as visitors then see it. Every value
// is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "headers");
const SAVED = "Header and footer saved in the draft. Publish to show them.";

/** Publishes the design, whatever the accessibility check asks about. */
async function publish(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Publish changes" }).click();
  const anyway = page.getByRole("button", { name: "Publish anyway" });
  const done = page.getByText("Published. The public site shows", { exact: false });
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();
}

async function openDesign(page: Page) {
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  return { design: `/sites/${siteId}/design`, publicSite };
}

async function saveHeader(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save header and footer" }).click();
  await expect(page.getByText(SAVED)).toBeVisible();
}

/** No sideways scrolling at this width. */
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a header's elements are arranged, and the menu always stays (T-206a)", async ({ page }) => {
  const errors = collectErrors(page);
  const { design, publicSite } = await openDesign(page);
  await page.goto(`${design}/headers-footers`);
  const arrange = page.getByRole("button", { name: /^Move, add or take out/ });
  const list = page.getByRole("list", { name: "Header elements" });
  await expect(arrange.or(list)).toBeVisible();
  if (await arrange.isVisible()) await arrange.click();
  const names = () =>
    list
      .getByRole("listitem")
      .evaluateAll((all) => all.map((r) => r.querySelector("strong")?.textContent));
  await expect(list.getByRole("button", { name: "Remove Main menu" })).toHaveCount(0);
  await list.getByRole("button", { name: /^Locked: why Main menu/ }).click();
  await expect(page.getByText("The menu is always in the header.", { exact: false })).toBeVisible();

  await accessible(page, "Design, header elements");

  // Up by its button until it is first, down by keyboard on its dots, and up again by dragging.
  const up = list.getByRole("button", { name: "Move up: Main menu" });
  while (await up.isEnabled()) await up.click();
  expect((await names())[0]).toBe("Main menu");
  await list.getByRole("button", { name: "Drag Main menu" }).focus();
  await page.keyboard.press("ArrowDown");
  expect((await names())[1]).toBe("Main menu");
  await expect(list.getByRole("button", { name: "Drag Main menu" })).toBeFocused();
  const dots = await list.getByRole("button", { name: "Drag Main menu" }).boundingBox();
  const first = await list.getByRole("listitem").first().boundingBox();
  if (dots === null || first === null) throw new Error("the list isn't drawn");
  await page.mouse.move(dots.x + dots.width / 2, dots.y + dots.height / 2);
  await page.mouse.down();
  await page.mouse.move(dots.x + 10, first.y + 4, { steps: 6 });
  await page.mouse.up();
  expect((await names())[0]).toBe("Main menu");

  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.getByRole("textbox", { name: "Words: Text" }).last().fill("Open Saturdays, invented");
  await page.screenshot({ path: join(SHOTS, "elements.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: join(SHOTS, "elements-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await saveHeader(page);
  await publish(page);

  // The page builder has the same header, with a lock on its menu.
  await page.goto(`${design}/headers-footers/header/builder`);
  const canvas = page.frameLocator("iframe.bpb-frame");
  const editor = page.locator("#bpb-editor");
  await expect(canvas.getByText("Open Saturdays, invented")).toBeVisible();
  await canvas.getByRole("link", { name: "Browse" }).first().click();
  const why = /The main menu is always in the header/;
  await expect(editor.getByRole("note").filter({ hasText: why })).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(canvas.getByRole("link", { name: "Browse" })).toHaveCount(1);
  await page.screenshot({ path: join(SHOTS, "builder.png") });

  // As visitors see it: the menu before the site's name.
  const visitor = await page.context().newPage();
  await visitor.goto(`${publicSite}/`);
  const header = visitor.getByRole("banner");
  await expect(header.getByText("Open Saturdays, invented")).toBeVisible();
  const before = await header.evaluate((h) => {
    const nav = h.querySelector("nav.site-nav");
    const brand = h.querySelector(".site-brand");
    return nav !== null && brand !== null
      ? (nav.compareDocumentPosition(brand) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      : false;
  });
  expect(before).toBe(true);
  await visitor.setViewportSize({ width: 375, height: 800 });
  expect(await fits(visitor)).toBe(true);
  await visitor.screenshot({ path: join(SHOTS, "public-phone.png") });
  await visitor.close();
  expect(errors).toEqual([]);
});
