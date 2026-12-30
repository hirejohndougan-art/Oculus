// Exhibits in a real browser against a throwaway database, at desktop and
// phone width (T-207a, T-207b): an exhibit's pages go under its cover page,
// it is published by itself while the site's own changes wait, visitors find
// nothing of it before that or after it is taken down, and an old address
// sends them on. Every value is invented; all of it is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  ask,
  collectErrors,
  eraseExhibit,
  makeExhibit,
  savedByItself,
  signInRoot,
  throwAway,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });

const uuid = (n: number) => `e2a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const SHOTS = join("test-results", "exhibits");

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** A site's ID, its public address and its Design, signed in as the system manager. */
async function openSite(page: Page) {
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  return { siteId, publicSite, design: `/sites/${siteId}/design` };
}

test("an exhibit is published, taken down and thrown away by itself", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const { siteId, publicSite, design } = await openSite(page);
  const visit = async (path: string) => {
    const reply = await page.request.get(`${publicSite}${path}`, {
      headers: { accept: "text/html" },
      maxRedirects: 0,
    });
    return { status: reply.status(), to: reply.headers().location, body: await reply.text() };
  };
  const made = (n: number, title: string, address: string) => ({
    id: uuid(n),
    title,
    address,
    blocks: [{ type: "text", paragraphs: [`Invented words about ${title}.`] }],
  });
  const pages = [
    made(1, "Invented lamps", "/invented-lamps"),
    made(2, "The lamplighter", "/lamplighter"),
    made(3, "Waiting page", "/invented-waiting"),
  ];
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages,
    exhibits: [
      { id: uuid(9), title: "Lamps of the town", coverPageId: uuid(1), pageIds: [uuid(2)] },
    ],
    versions: Object.fromEntries([1, 2, 3, 9].map((n) => [uuid(n), 0])),
  });

  // The page went under the cover, and says whose it is.
  await page.goto(`${design}/pages`);
  const lamplighter = page.getByRole("group", { name: "Page: The lamplighter" });
  // An exhibit's own pages are listed when looked for (S-2840).
  const find = page.getByRole("textbox", { name: "Find a page" });
  await expect(lamplighter).toHaveCount(0);
  await find.fill("lamplighter");
  await expect(lamplighter).toContainText("/invented-lamps/lamplighter · in Lamps of the town");

  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${design}/exhibits?show=drafts`);
    // It opens in the builder (S-3240); its other screens keep their addresses.
    await expect(page.getByRole("link", { name: "Lamps of the town" })).toHaveAttribute(
      "href",
      `${design}/exhibits/${uuid(9)}`,
    );
    await page.goto(`${design}/exhibits/${uuid(9)}/publish`);
    await expect(page.getByText("This exhibit isn't published yet.")).toBeVisible();
    expect(await fits(page)).toBeLessThanOrEqual(0);
    await accessible(page, `Design, an exhibit not published (${name})`);
    await page.screenshot({ path: join(SHOTS, `draft-${name}.png`), fullPage: true });
  }
  for (const path of ["/invented-lamps", "/invented-lamps/lamplighter", "/lamplighter"])
    expect([path, (await visit(path)).status]).toEqual([path, 404]);

  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  await accessible(page, "Design, an exhibit published");
  expect((await visit("/invented-lamps")).body).toContain('href="/invented-lamps/lamplighter"');
  // The site's own page waits for the site's own Publish.
  expect((await visit("/invented-waiting")).status).toBe(404);
  // Design says so; the exhibits' own screen doesn't (S-2240).
  await page.goto(`${design}/exhibits`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Exhibits of");
  await expect(page.getByText(/not live yet$/)).toHaveCount(0);
  await page.goto(`${design}/pages`);
  await expect(page.getByText(/not live yet$/)).toBeVisible();

  // Its cover moves, its pages with it, and the old addresses go on.
  const cover = (
    (await page.evaluate(
      async (path) => (await (await fetch(path)).json()) as unknown,
      `/api/sites/${siteId}/pages/${uuid(1)}`,
    )) as { page: { version: number } }
  ).page;
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [{ ...pages[0], address: "/exhibits/lamps" }],
    versions: { [uuid(1)]: cover.version },
  });
  await page.goto(`${design}/exhibits/${uuid(9)}/publish`);
  await expect(page.getByText(/^2 changes to this exhibit aren't published yet/)).toBeVisible();
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  expect(await visit("/invented-lamps/lamplighter")).toMatchObject({
    status: 301,
    to: "/exhibits/lamps/lamplighter",
  });

  // Taken down after asking: visitors find nothing, at the old addresses neither.
  await page.getByRole("button", { name: "Take it down" }).click();
  await expect(page.getByText(/^Visitors will no longer find this exhibit/)).toBeVisible();
  await accessible(page, "Design, taking an exhibit down");
  await page.getByRole("button", { name: "Take it down now" }).click();
  await expect(page.getByText("This exhibit isn't published yet.")).toBeVisible();
  for (const path of [
    "/exhibits/lamps",
    "/exhibits/lamps/lamplighter",
    "/invented-lamps",
    "/invented-lamps/lamplighter",
  ])
    expect([path, (await visit(path)).status]).toEqual([path, 404]);

  // Thrown away, with its pages; the site's own page stays.
  await throwAway(page, siteId);
  await page.goto(`${design}/pages`);
  await expect(page.getByRole("group", { name: "Page: Waiting page" })).toBeVisible();
  await find.fill("lamplighter");
  await expect(page.getByRole("group", { name: "Page: Waiting page" })).toHaveCount(0);
  await expect(lamplighter).toHaveCount(0);
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    remove: [uuid(3)],
    versions: { [uuid(3)]: 1 },
  });
  expect(errors).toEqual([]);
});

test("an exhibit is made and edited in its own workspace (T-207d)", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const { siteId, publicSite, design } = await openSite(page);
  const exhibit = await makeExhibit(page, siteId, "Invented tides");
  const tab = (name: string) =>
    page.getByRole("navigation", { name: "This exhibit" }).getByRole("link", { name }).click();
  const saved = page.getByText("Saved in the exhibit's draft. Publish it to show it.");

  await page.getByRole("textbox", { name: /Description/ }).fill("Invented words about tides.");
  await savedByItself(page);
  // Its days, by the calendar and the keyboard alone (S-2960).
  await page.getByRole("button", { name: /^On view until: No day set/ }).press("Enter");
  await expect(page.getByRole("combobox", { name: "Month" })).toBeVisible();
  await page.getByRole("combobox", { name: "Year" }).selectOption({ index: 25 });
  await page.getByRole("combobox", { name: "Month" }).selectOption("June");
  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    expect([name, (await fits(page)) <= 0]).toEqual([name, true]);
    await accessible(page, `An exhibit's Overview, its calendar open (${name})`);
    await page.screenshot({ path: join(SHOTS, `overview-days-${name}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: /, June 15, / }).click();
  await expect(page.getByRole("button", { name: /^On view until: / })).toBeFocused();
  await expect(page.getByText("Saving in a moment…")).toBeVisible();
  await savedByItself(page);

  await tab("Pages");
  await page.getByRole("textbox", { name: "Title of a new page" }).fill("High water");
  await page.getByRole("button", { name: "Add a new page" }).click();
  await page.getByRole("button", { name: "Save pages" }).click();
  await expect(saved).toBeVisible();

  await tab("Header");
  const words = page.getByRole("textbox", { name: /Words: Link back/ });
  await words.fill("To the invented archive");
  await page.getByRole("button", { name: "Save header" }).click();
  await expect(saved).toBeVisible();

  await tab("Menus");
  await page.getByRole("button", { name: "Edit Start" }).click();
  await page.getByRole("textbox", { name: "Name in the menu" }).fill("Shoreline");
  await expect(saved).toBeVisible();

  // Its own colors and fonts (T-207h): ones that can't be read are refused where they are.
  await tab("Colors and fonts");
  const color = (name: string) => page.getByRole("textbox", { name, exact: true });
  await expect(page.getByText(/^Site: #/).first()).toBeVisible();
  await expect(color("Footer background")).toHaveCount(0);
  await color("Page background").fill("#fff6e5");
  await color("Body text").fill("#fff0d0");
  await page.getByRole("button", { name: "Save colors and fonts" }).click();
  await expect(page.getByText(/^Some colours are too low in contrast/)).toBeVisible();
  await expect(color("Body text")).toBeFocused();
  await accessible(page, "Design, an exhibit's colours refused");
  await color("Body text").fill("#3a1f00");
  await page.getByRole("button", { name: "Save colors and fonts" }).click();
  await expect(saved).toBeVisible();

  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    for (const part of ["", "/overview", "/pages", "/header", "/menus", "/look", "/publish"]) {
      const path = part === "" ? `${design}/exhibits?show=drafts` : `${exhibit}${part}`;
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      await expect(page.getByText("Loading…")).toHaveCount(0);
      expect([part, name, (await fits(page)) <= 0]).toEqual([part, name, true]);
      await accessible(page, `Design, an exhibit's workspace${part} (${name})`);
      await page.screenshot({
        path: join(SHOTS, `workspace${part.replace("/", "-")}-${name}.png`),
        fullPage: true,
      });
    }
  }

  // Its header in the page builder: its own name and menu, and the link back locked.
  await page.goto(`${exhibit}/header/builder`);
  await expect(page.getByRole("banner").getByText("Invented tides")).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "What to work on" })
      .getByRole("button", { name: "Look", exact: true }),
  ).toHaveAttribute("aria-current", "true");
  const canvas = page.locator("iframe").first().contentFrame();
  await expect(canvas.getByRole("link", { name: "To the invented archive" })).toBeVisible();
  await expect(canvas.getByRole("link", { name: "Invented tides" }).first()).toBeVisible();
  await expect(canvas.getByRole("link", { name: "Shoreline" }).first()).toBeVisible();
  // Drawn in the exhibit's own colours.
  await expect(canvas.locator("body")).toHaveCSS("color", "rgb(58, 31, 0)");
  await page.screenshot({ path: join(SHOTS, "header-builder.png") });

  // Published by itself; a visitor sees its own header and menu, and the site's footer.
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  const visitor = await browser.newPage();
  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/exhibits/invented-tides`);
    const header = visitor.getByRole("banner");
    await expect(header.getByRole("link", { name: "To the invented archive" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Invented tides" }).first()).toBeVisible();
    // Its own colours, and the site's in the footer, as on the site's own pages (T-207h).
    await expect(visitor.locator("body")).toHaveCSS("background-color", "rgb(255, 246, 229)");
    await expect(visitor.locator("body")).toHaveCSS("color", "rgb(58, 31, 0)");
    const footer = () =>
      visitor.getByRole("contentinfo").evaluate((at) => {
        const { color, backgroundColor, fontFamily, borderTopColor } = getComputedStyle(at);
        return { color, backgroundColor, fontFamily, borderTopColor };
      });
    const own = await footer();
    expect(await fits(visitor)).toBeLessThanOrEqual(0);
    await accessible(visitor, `An exhibit's main page with its own header (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `public-${name}.png`), fullPage: true });
    await visitor.goto(`${publicSite}/exhibits`);
    await expect(visitor.locator("body")).not.toHaveCSS("background-color", "rgb(255, 246, 229)");
    expect(own).toEqual(await footer());
  }
  await visitor.close();

  // Deleted, with its pages.
  await eraseExhibit(page, siteId, "Invented tides");
  const gone = await page.request.get(`${publicSite}/exhibits/invented-tides`, {
    headers: { accept: "text/html" },
  });
  expect(gone.status()).toBe(404);
  expect(errors).toEqual([]);
});
