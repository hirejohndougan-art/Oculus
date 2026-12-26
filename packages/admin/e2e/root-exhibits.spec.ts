// Exhibits in a real browser against a throwaway database, at desktop and
// phone width (T-207a, T-207b): an exhibit's pages go under its cover page,
// it is published by itself while the site's own changes wait, visitors find
// nothing of it before that or after it is taken down, and an old address
// sends them on. Every value is invented; all of it is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const uuid = (n: number) => `e2a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const SHOTS = join("test-results", "exhibits");

const fits = async (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an exhibit is published, taken down and thrown away by itself", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const design = `/sites/${siteId}/design`;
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
  await expect(lamplighter).toContainText("/invented-lamps/lamplighter · in Lamps of the town");

  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${design}/exhibits`);
    await page.getByRole("button", { name: "Edit Lamps of the town" }).click();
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
  await expect(page.getByText(/^Not published yet: the pages/)).toBeVisible();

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
  await page.goto(`${design}/exhibits`);
  await page.getByRole("button", { name: "Edit Lamps of the town" }).click();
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
  await page
    .getByRole("group", { name: "Lamps of the town" })
    .getByRole("button", { name: "Discard changes" })
    .click();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByText("This site has no exhibits yet.")).toBeVisible();
  await page.goto(`${design}/pages`);
  await expect(page.getByRole("group", { name: "Page: Waiting page" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Page: The lamplighter" })).toHaveCount(0);
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    remove: [uuid(3)],
    versions: { [uuid(3)]: 1 },
  });
  expect(errors).toEqual([]);
});
