// Visitor analytics and heatmaps (T-203) in a real browser against a
// throwaway database: turned on in the site's settings, a visitor's page
// shows the notice, counts their clicks as they leave and asks Google's
// address with both IDs; the numbers show under Visitors and the click map
// draws them over the page; a visitor who says no sends nothing. Google is
// never reached: its address is answered here. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, signInRoot } from "./helpers";

const AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

/** How long the public pages may show a site as it was before its last change, and a second. */
const SETTLED_MS = 61_000;

test("visitors are counted, mapped and may say no", async ({ page }) => {
  // The tests before this one may have changed the home page just now.
  const started = Date.now();
  test.setTimeout(90_000 + SETTLED_MS);
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const admin = new URL(page.url()).origin;
  const publicSite = admin.replace("localhost", "127.0.0.1");
  const shots = join("test-results", "insights");
  mkdirSync(shots, { recursive: true });

  await page.goto(`/sites/${siteId}/statistics/settings`);
  await page.getByLabel("Measurement ID").fill("G-SHARED1234");
  await page.getByRole("button", { name: "Save for every site" }).click();
  await expect(page.getByText("Saved.").first()).toBeVisible();
  await page.getByLabel(/Additional Google Analytics ID/).fill("G-SITE00001");
  await page.getByLabel("Count visitors and clicks in Oculus").check();
  await page.getByRole("button", { name: "Save for this site" }).click();
  await expect(page.getByText("Saved.")).toHaveCount(2);
  await accessible(page, "Visitors and Google Analytics settings");
  await page.screenshot({ path: join(shots, "settings.png"), fullPage: true });

  // A browser that names itself as a person's: a context's own `userAgent`
  // isn't sent with the message of a page being left, and "Headless" is a bot.
  const browser = await chromium.launch({
    ...test.info().project.use.launchOptions,
    args: [`--user-agent=${AGENT}`],
  });
  /** A visitor of their own; Playwright's browser says it is automated, which is never counted. */
  const visitor = async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
    });
    const google: string[] = [];
    await context.route("https://www.googletagmanager.com/**", async (route) => {
      google.push(route.request().url());
      await route.fulfill({ contentType: "text/javascript", body: "window.googleLoaded = true;" });
    });
    return { shown: await context.newPage(), google, context };
  };
  /** What the server counted so far: Playwright doesn't see a request sent as its page goes. */
  const counted = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const base = `/api/sites/${siteId}`;
    const report = await ask(
      page,
      siteId,
      "GET",
      `${base}/insights?from=${today}&to=${today}`,
      undefined,
    );
    const maps = await ask(page, siteId, "GET", `${base}/heatmaps`, undefined);
    const pages = maps.pages as { address: string; count: number }[];
    return {
      ...(report.totals as { visitors: number; views: number; clicks: number }),
      home: pages.find((p) => p.address === "/")?.count ?? 0,
    };
  };

  const one = await visitor();
  const errors = collectErrors(one.shown);
  // The public pages read a changed setting within a minute.
  await expect(async () => {
    await one.shown.goto(`${publicSite}/`);
    await expect(one.shown.locator("#oculus-notice")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 75_000 });
  // Clicks are kept by the page's shape: a home page still taking up the last
  // test's change would split them between two maps (S-1340).
  await one.shown.waitForTimeout(Math.max(0, started + SETTLED_MS - Date.now()));
  await one.shown.goto(`${publicSite}/`);
  await expect(one.shown.locator("#oculus-notice")).toBeVisible();
  await expect.poll(() => one.shown.evaluate(() => "googleLoaded" in window)).toBe(true);
  expect(one.google.at(-1)).toContain("id=G-SHARED1234");
  const configured = await one.shown.evaluate(() =>
    (window as unknown as { dataLayer: ArrayLike<unknown>[] }).dataLayer
      .filter((a) => a[0] === "config")
      .map((a) => a[1]),
  );
  expect(configured).toEqual(["G-SHARED1234", "G-SITE00001"]);
  await one.shown.goto(`${publicSite}/browse`);
  await expect(one.shown.locator("#oculus-notice")).toBeVisible();
  await accessible(one.shown, "A public page with the visitor notice");
  await one.shown.goto(`${publicSite}/`);
  // With its advanced search, folded under the search box (S-973).
  await expect(one.shown.locator("#advanced-search")).toBeVisible();
  await accessible(one.shown, "A public home page");
  await one.shown.screenshot({ path: join(shots, "notice.png") });
  await one.shown.getByRole("button", { name: "OK" }).click();
  await expect(one.shown.locator("#oculus-notice")).toBeHidden();
  await one.shown.locator("main h1").click();
  await one.shown.locator("main h1").click();
  await one.shown.getByRole("link", { name: "Browse" }).first().click();
  await expect(one.shown).toHaveURL(/\/browse$/);
  // They answered: the next page has no notice.
  await expect(one.shown.locator("#oculus-notice")).toHaveCount(0);
  await one.shown.goto("about:blank");
  expect(errors).toEqual([]);
  // Two clicks on the heading and one on the menu's link, each on the map; one visitor.
  await expect.poll(async () => (await counted()).home, { timeout: 15_000 }).toBe(3);
  const first = await counted();
  expect(first).toMatchObject({ visitors: 1, clicks: 1 });

  const two = await visitor();
  await two.shown.goto(`${publicSite}/`);
  await two.shown.getByRole("button", { name: "Don't count me" }).click();
  await two.shown.locator("main h1").click();
  await two.shown.goto(`${publicSite}/browse`);
  await two.shown.goto("about:blank");
  await two.shown.waitForTimeout(1500);
  expect(await counted()).toEqual(first);
  await browser.close();

  await page.goto(`/sites/${siteId}/statistics/visitors`);
  await expect(page.getByRole("table", { name: "Most viewed pages" })).toBeVisible();
  await accessible(page, "Visitors");
  await page.screenshot({ path: join(shots, "visitors.png"), fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: join(shots, "visitors-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.goto(`/sites/${siteId}/statistics/heatmaps`);
  await expect(page.getByRole("button", { name: /open the map for Computer/ })).toBeVisible();
  await accessible(page, "Heatmaps");
  const opened = page.context().waitForEvent("page");
  await page.getByRole("button", { name: "Home page: open the map for Computer" }).click();
  const map = await opened;
  const mapErrors = collectErrors(map);
  await expect(map).toHaveURL(/\/site\/heatmap\/desktop\/?$/);
  await expect(map.locator("#map-clicks")).toHaveText("3");
  const canvas = map.frameLocator("#map-frame").locator("canvas");
  await expect(canvas).toHaveAttribute("data-points", /^[1-9]/);
  await expect(map.locator("#map-note")).toBeHidden();
  await map.screenshot({ path: join(shots, "heatmap.png") });
  // The clicks are drawn over the heading that was clicked.
  const over = await map.evaluate(() => {
    const doc = (document.getElementById("map-frame") as HTMLIFrameElement).contentDocument;
    const r = doc?.querySelector("main h1")?.getBoundingClientRect();
    const c = doc?.querySelector("canvas")?.getContext("2d");
    if (r === undefined || c === undefined || c === null) return null;
    const at = c.getImageData(
      Math.round(r.left + r.width / 2),
      Math.round(r.top + r.height / 2),
      1,
      1,
    );
    return [...at.data];
  });
  expect(over?.[0]).toBeGreaterThan((over?.[1] ?? 255) + 40);
  expect(mapErrors).toEqual([]);
  // The framed page is a picture (inert, hidden from assistive technology),
  // which Alfa reads as a page all the same: the map's own page is checked without it.
  await map.evaluate(() => {
    (document.getElementById("map-frame") as HTMLIFrameElement).remove();
  });
  await accessible(map, "The click map");

  await ask(page, siteId, "PUT", "/api/system/google-analytics", { googleId: null });
});
