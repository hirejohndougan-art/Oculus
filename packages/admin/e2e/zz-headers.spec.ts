// A site's header (T-206) in a real browser against a throwaway database:
// its elements put in order with the buttons and by dragging from the
// keyboard, the main menu locked there and in the page builder, at desktop
// and phone width, and the public site as visitors then see it. Every value
// is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, openSeedSite, publish, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000, mode: "serial" });

const SHOTS = join("test-results", "headers");
const SAVED = "Header and footer saved in the draft. Publish to show them.";

/** One signed-in page for the whole file: each sign-in uses up one of the first admin's codes. */
let page: Page;
let design = "";
let publicSite = "";

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  await signInRoot(page);
  await openSeedSite(page);
  // The public site answers one address 300 times a minute. The file before
  // this one (zz-exhibit-buttons) uses over half of that, and on a fast
  // machine both fit in one minute: start in a minute of this file's own.
  await page.waitForTimeout(60_000);
  design = `/sites/${new URL(page.url()).pathname.split("/")[2] ?? ""}/design`;
  publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
});
test.afterAll(async () => {
  await page.context().close();
});

async function saveHeader(page: Page): Promise<void> {
  // The server's answer, since the words may still be those of the save before.
  const [answer] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().endsWith("/design/header-footer"),
    ),
    page.getByRole("button", { name: "Save header and footer" }).click(),
  ]);
  expect(answer.ok()).toBe(true);
  await expect(page.getByText(SAVED)).toBeVisible();
}

/** No sideways scrolling at this width. */
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a header's elements are arranged, and the menu always stays (T-206a)", async () => {
  const errors = collectErrors(page);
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
  // Whatever the menu links to: other tests change it.
  const mainMenu = canvas.getByRole("navigation", { name: "Main" });
  await mainMenu.getByRole("link").first().click();
  const why = /The main menu is always in the header/;
  await expect(editor.getByRole("note").filter({ hasText: why })).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(mainMenu).toHaveCount(1);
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

test("the header's picture is chosen, sized and placed (T-206b)", async () => {
  const errors = collectErrors(page);
  const pick = async (field: RegExp, option: string) => {
    await page.getByRole("button", { name: field }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  const visitor = await page.context().newPage();
  const band = visitor.locator(".home-banner");
  await visitor.goto(`${publicSite}/`);
  // Until someone chooses, the falling icons as they have always been.
  await expect(band.locator("svg").first()).toBeAttached();
  expect((await band.boundingBox())?.height).toBe(160);

  // A picture of the site's, added under Media and described there.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGNkYPjPwMDAxAADjAwAAAz9AQUu0qjPAAAAAElFTkSuQmCC",
    "base64",
  );
  await page.goto(`${design}/media`);
  await page
    .getByLabel("Image", { exact: true })
    .setInputFiles({ name: "quay.png", mimeType: "image/png", buffer: png });
  await page.getByRole("textbox", { name: /What the image shows/ }).fill("The invented quay");
  await page.getByRole("button", { name: "Add image" }).click();
  await expect(page.getByRole("img", { name: "The invented quay" })).toBeVisible();

  await page.goto(`${design}/headers-footers`);
  await pick(/What it is/, "A picture");
  await page.getByRole("radio", { name: "The invented quay" }).check();
  await pick(/Where it goes/, "Behind the menu");
  await page.getByRole("slider", { name: /Height on a phone/ }).focus();
  await page.keyboard.press("ArrowRight");
  await accessible(page, "Design, header picture");
  await page.screenshot({ path: join(SHOTS, "picture.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: join(SHOTS, "picture-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await saveHeader(page);
  await publish(page);
  await visitor.reload();
  await expect(visitor.getByRole("img", { name: "The invented quay" })).toBeVisible();
  const top = (await band.boundingBox())?.y ?? -1;
  expect((await visitor.getByRole("banner").boundingBox())?.y).toBe(top);
  expect((await band.boundingBox())?.height).toBe(200);
  await accessible(visitor, "A public page with its picture behind the menu");
  await visitor.screenshot({ path: join(SHOTS, "public-behind.png") });
  await visitor.setViewportSize({ width: 375, height: 800 });
  expect((await band.boundingBox())?.height).toBe(100);
  expect(await fits(visitor)).toBe(true);
  await visitor.getByText("Menu", { exact: true }).click();
  const menuNow = visitor.getByRole("navigation", { name: "Main" });
  await expect(menuNow.getByRole("link").first()).toBeVisible();
  await visitor.screenshot({ path: join(SHOTS, "public-behind-phone.png") });

  // A color, below the menu; then nothing at all.
  await pick(/What it is/, "A plain color");
  await pick(/Where it goes/, "Below the menu");
  await saveHeader(page);
  await publish(page);
  await visitor.setViewportSize({ width: 1280, height: 900 });
  await visitor.reload();
  const header = await visitor.getByRole("banner").boundingBox();
  expect((await band.boundingBox())?.y).toBeGreaterThanOrEqual(
    (header?.y ?? 0) + (header?.height ?? 0) - 1,
  );
  await visitor.screenshot({ path: join(SHOTS, "public-color.png") });
  await pick(/What it is/, "Nothing");
  await saveHeader(page);
  await publish(page);
  await visitor.reload();
  await expect(visitor.getByRole("banner")).toBeVisible();
  await expect(band).toHaveCount(0);
  await visitor.close();
  expect(errors).toEqual([]);
});

test("the home page has its own picture, and the menu stays in view (T-209a)", async () => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${design}/headers-footers`);
  await page.getByText("The home page has its own header").click();
  const home = page.getByRole("group", { name: "Header picture, on the home page" });
  await home.getByRole("button", { name: /What it is/ }).click();
  await page.getByRole("option", { name: "A plain color", exact: true }).click();
  await home.getByRole("button", { name: /Where it goes/ }).click();
  await page.getByRole("option", { name: "Behind the menu", exact: true }).click();
  await page.getByText("The menu stays in view", { exact: true }).click();
  await accessible(page, "Design, the home page's own header");
  await page.screenshot({ path: join(SHOTS, "home-header.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await saveHeader(page);
  await publish(page);

  const visitor = await page.context().newPage();
  const band = visitor.locator(".home-banner");
  const menu = visitor.getByRole("banner").getByRole("navigation", { name: "Main" });
  for (const [name, width, height] of [
    ["desktop", 1280, 700],
    ["phone", 375, 700],
  ] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.goto(`${publicSite}/`);
    await expect(band).toHaveCount(1);
    // The picture shows around the header's parts, not only where the header isn't.
    const seen = await visitor.evaluate(() => {
      const box = document.querySelector(".home-banner")?.getBoundingClientRect();
      const toggle = document.querySelector(".menu-toggle");
      const rows = [...document.querySelectorAll(".header-stays .bpb > *")];
      const others = rows.filter((r) => !r.contains(toggle));
      const clear = "rgba(0, 0, 0, 0)";
      return (
        box !== undefined && others.every((r) => getComputedStyle(r).backgroundColor === clear)
      );
    });
    expect([name, seen]).toEqual([name, true]);
    await accessible(visitor, `The home page with its own header (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `home-own-${name}.png`) });
    // Every other page has the slim one. A long page, whatever this site holds.
    await visitor.goto(`${publicSite}/browse`);
    await expect(band).toHaveCount(0);
    await visitor.evaluate(() => {
      const list = document.createElement("ul");
      for (let n = 0; n < 60; n += 1) {
        const line = document.createElement("li");
        const link = document.createElement("a");
        link.href = `#invented-${String(n)}`;
        link.textContent = `Invented line ${String(n)}`;
        line.append(link);
        list.append(line);
      }
      document.querySelector("main")?.append(list);
      window.scrollTo(0, 900);
    });
    const button = visitor.getByText("Menu", { exact: true });
    await expect(name === "phone" ? button : menu).toBeInViewport();
    const bar = await visitor.evaluate(() => {
      const at = document.querySelector(".menu-toggle");
      let row = at?.parentElement ?? null;
      while (row !== null && getComputedStyle(row).position !== "sticky") row = row.parentElement;
      return row?.getBoundingClientRect().toJSON() as { top: number; height: number } | undefined;
    });
    expect([name, bar?.top]).toEqual([name, 0]);
    // It takes little room.
    expect(bar?.height ?? 999).toBeLessThan(name === "phone" ? 130 : 160);
    expect(await fits(visitor)).toBe(true);
    await visitor.screenshot({ path: join(SHOTS, `stays-${name}.png`) });

    // Neither Tab nor Shift+Tab brings the focus under it, a menu left open included.
    const hidden: string[] = [];
    const walk = async (key: string, times: number) => {
      for (let n = 0; n < times; n += 1) {
        await visitor.keyboard.press(key);
        const under = await visitor.evaluate(() => {
          const at = document.activeElement;
          if (at?.closest("main") == null) return null;
          const box = at.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + 2, box.top + 2);
          return top?.closest("header") == null ? null : at.textContent;
        });
        if (under !== null) hidden.push(`${key} ${under}`);
      }
    };
    await visitor.getByRole("link", { name: "Invented line 40" }).focus();
    await walk("Shift+Tab", 25);
    if (name === "phone") {
      await visitor.getByRole("checkbox").first().focus();
      await visitor.keyboard.press("Space");
      await expect(menu).toBeVisible();
      await visitor.screenshot({ path: join(SHOTS, "stays-open-phone.png") });
      await visitor.getByRole("link", { name: "Invented line 20" }).focus();
      await walk("Tab", 5);
      await expect(menu).toBeHidden();
    }
    expect([name, hidden]).toEqual([name, []]);
    // Lying on its side, a phone has no room for it.
    if (name === "phone") {
      await visitor.setViewportSize({ width: 740, height: 360 });
      await visitor.evaluate(() => {
        window.scrollTo(0, 900);
      });
      await expect(button).not.toBeInViewport();
    }
  }
  await visitor.close();

  await page.getByText("The home page has its own header").click();
  await page.getByText("The menu stays in view", { exact: true }).click();
  await saveHeader(page);
  await publish(page);
  expect(errors).toEqual([]);
});

test("an earlier version of the header comes back as a draft (T-209b)", async () => {
  const errors = collectErrors(page);
  const visitor = await page.context().newPage();
  await visitor.goto(`${publicSite}/`);
  const band = visitor.locator(".home-banner");
  /** The public site keeps how it looks for a moment, so it is asked again. */
  const seen = (count: number) =>
    expect(async () => {
      await visitor.reload();
      await expect(band).toHaveCount(count, { timeout: 500 });
    }).toPass({ timeout: 15_000 });
  // As the test before left it.
  await seen(0);
  const section = page.getByRole("region", {
    name: "Earlier versions of this header and its menus",
  });
  const rows = section.getByRole("listitem");
  const heading = section.getByRole("heading");
  const bringBack = async () => {
    // From the keyboard, as well as with the mouse.
    const button = rows.nth(1).getByRole("button", { name: "Bring back as a draft" });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(section.getByRole("button", { name: "Replace them" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(section.getByText(/is in the draft now/)).toBeVisible();
    await expect(heading).toBeFocused();
  };

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${design}/menus`);
  await page
    .getByRole("link", { name: "Earlier versions of these menus and their header" })
    .click();
  await expect(rows.first().getByText("On the site now")).toBeVisible();
  const before = await rows.count();
  expect(before).toBeGreaterThan(3);
  // The one before had the home page's own header.
  const own = page.getByRole("checkbox", { name: /The home page has its own header/ });
  await expect(own).not.toBeChecked();
  await bringBack();
  await expect(own).toBeChecked();
  await accessible(page, "Design, earlier versions of the header");
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, "versions.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  await rows.nth(2).getByRole("button", { name: "Bring back as a draft" }).click();
  expect(await fits(page)).toBe(true);
  await accessible(page, "Design, earlier versions of the header (phone)");
  await page.screenshot({ path: join(SHOTS, "versions-phone.png"), fullPage: true });
  await section.getByRole("button", { name: "Keep mine" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });

  // Visitors see it once it is published, which is a version of its own.
  await seen(0);
  await publish(page);
  await seen(1);
  // Said here too, without loading the screen again.
  await expect(rows).toHaveCount(before + 1);
  await bringBack();
  await publish(page);
  await seen(0);
  await visitor.close();
  expect(errors).toEqual([]);
});

test("a secondary menu is made, put in the header and on a page, and folds on a phone (T-206c)", async () => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${design}/menus`);
  await page.getByRole("button", { name: "Add another menu" }).click();
  await page.getByRole("textbox", { name: /Menu name/ }).fill("Research links");
  await page.getByRole("button", { name: "Parts of the archive" }).click();
  await page.getByRole("button", { name: "Add Home" }).click();
  await page.getByRole("button", { name: "Edit Home" }).click();
  await page.getByRole("textbox", { name: "Name in the menu" }).fill("Invented maps");
  await page.getByRole("button", { name: "Add Browse" }).click();
  await page.getByRole("button", { name: "One item, or a search" }).click();
  await page.getByRole("textbox", { name: "Words to search for" }).fill("Invented guides");
  await page.getByRole("button", { name: "Add this search" }).click();
  await accessible(page, "Design, a menu's item open");
  await page.getByRole("button", { name: "Close Invented guides" }).click();
  // Dragged by its dots: up past Browse, and to the right to go under what is above.
  const dots = async (name: string) => {
    const box = await page.getByRole("button", { name: `Move ${name}` }).boundingBox();
    if (box === null) throw new Error(`${name} isn't in the list.`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const drag = async (name: string, to: string, right: number) => {
    const [from, at] = [await dots(name), await dots(to)];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + right / 2, (from.y + at.y) / 2, { steps: 4 });
    await page.mouse.move(from.x + right, at.y - 4, { steps: 4 });
    await page.mouse.up();
  };
  await drag("Invented guides", "Browse", 40);
  await expect(page.getByText("Invented guides is now under Invented maps, 1 of 1.")).toBeVisible();
  await page.getByRole("button", { name: "Edit Browse" }).click();
  await page.getByRole("button", { name: "Remove from the menu" }).click();
  await expect(page.getByRole("button", { name: "Put it back" })).toBeVisible();
  await accessible(page, "Design, menus");
  await page.screenshot({ path: join(SHOTS, "menus.png"), fullPage: true });
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await fits(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByText("Saved. Publish to show it.")).toBeVisible();

  await page.getByRole("link", { name: "Put it in the header" }).click();
  await page.getByRole("button", { name: "Menu: Research links" }).click();
  await expect(page.getByRole("button", { name: "Remove Menu: Research links" })).toBeVisible();
  await saveHeader(page);
  await publish(page);

  const visitor = await page.context().newPage();
  await visitor.setViewportSize({ width: 1280, height: 900 });
  await visitor.goto(`${publicSite}/`);
  const banner = visitor.getByRole("banner");
  const second = banner.getByRole("navigation", { name: "Research links" });
  await expect(second).toHaveCount(1);
  await second.getByText("Invented maps").first().click();
  await expect(second.getByRole("link", { name: "Invented guides" })).toBeVisible();
  await accessible(visitor, "A public page with a secondary menu");
  await visitor.screenshot({ path: join(SHOTS, "public-second-menu.png") });

  // Its panel is under its heading, and at the screen's right edge opens to the left (S-2600).
  const panel = second.locator(".sub-menu");
  const heading = second.locator(".has-sub");
  const edges = async () => {
    const [p, h] = [await panel.boundingBox(), await heading.boundingBox()];
    if (p === null || h === null) throw new Error("The drop-down isn't shown.");
    return { left: p.x - h.x, right: p.x + p.width - (h.x + h.width), end: p.x + p.width };
  };
  await second.evaluate((nav) => {
    nav.style.cssText = "position:absolute;top:0;left:20px";
  });
  await expect.poll(async () => Math.abs((await edges()).left)).toBeLessThan(2);
  await second.evaluate((nav) => {
    nav.style.cssText = "position:absolute;top:0;right:20px";
  });
  await expect.poll(async () => Math.abs((await edges()).right)).toBeLessThan(2);
  expect((await edges()).end).toBeLessThanOrEqual(1280);

  // On a phone it isn't there until the Menu button opens it, under its own name.
  await visitor.setViewportSize({ width: 375, height: 800 });
  await visitor.reload();
  await expect(second).toHaveCount(0);
  await visitor.getByRole("checkbox").focus();
  await visitor.keyboard.press("Space");
  await expect(second).toHaveCount(1);
  await expect(visitor.getByText("Research links", { exact: true })).toBeVisible();
  await expect(banner.getByRole("navigation", { name: "Main" })).toBeVisible();
  expect(await fits(visitor)).toBe(true);
  await accessible(visitor, "A public page with its menus open on a phone");
  await visitor.screenshot({ path: join(SHOTS, "public-second-menu-phone.png") });
  await visitor.close();

  // In the page builder a page may have it, by its name.
  await page.goto(`${design}/pages`);
  await page
    .getByRole("link", { name: /^Edit / })
    .first()
    .click();
  const editor = page.locator("#bpb-editor");
  const canvas = page.frameLocator("iframe.bpb-frame");
  await editor.getByRole("button", { name: "Menu", exact: true }).click();
  await editor.getByLabel("Which menu").first().selectOption({ label: "Research links" });
  await expect(canvas.getByRole("navigation", { name: "Research links" })).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "builder-second-menu.png") });
  expect(errors).toEqual([]);
});
