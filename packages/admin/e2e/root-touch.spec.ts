// An exhibit's touch screen in a real browser (T-207q), at phone, tablet and
// desktop width: nothing is asked for outside its address, whatever can be
// pressed is large enough, the bar never covers what has the focus, and it
// goes back to the start by itself after asking. Every value is invented; all
// of it is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const uuid = (n: number) => `f3a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const SHOTS = join("test-results", "touch");
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an exhibit's touch screen keeps a visitor in the exhibit", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const exhibit = `/sites/${siteId}/design/exhibits/${uuid(9)}`;
  const long = Array.from({ length: 30 }, (_, n) => `Invented paragraph ${String(n + 1)}.`);
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: uuid(1),
        title: "Invented ferries",
        address: "/exhibits/invented-ferries",
        blocks: [
          { type: "text", paragraphs: ["Invented words about ferries."] },
          {
            type: "links",
            items: [
              { label: "The first ferry", link: { type: "page", pageId: uuid(2) } },
              { label: "The whole site", link: { type: "home" } },
            ],
          },
        ],
      },
      {
        id: uuid(2),
        title: "The first ferry",
        address: "/exhibits/invented-ferries/first",
        blocks: [
          { type: "text", paragraphs: long },
          {
            type: "links",
            items: long
              .map((label) => ({ label, link: { type: "page", pageId: uuid(1) } }))
              .slice(0, 12),
          },
        ],
      },
    ],
    exhibits: [
      { id: uuid(9), title: "Ferries of the bay", coverPageId: uuid(1), pageIds: [uuid(2)] },
    ],
    versions: { [uuid(1)]: 0, [uuid(2)]: 0, [uuid(9)]: 0 },
  });
  await page.goto(`${exhibit}/overview`);
  await expect(page.getByText(/^Its address shows here once/)).toBeVisible();
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  await page.goto(`${exhibit}/overview`);
  const link = page.getByRole("link", { name: /\/exhibits\/invented-ferries\/touch$/ });
  await expect(link).toBeVisible();
  const start = (await link.getAttribute("href")) ?? "";
  expect(start).toBe(`${publicSite}/exhibits/invented-ferries/touch`);

  for (const [name, width, height] of [
    ["phone", 390, 844],
    ["tablet", 1024, 768],
    ["desktop", 1920, 1080],
  ] as const) {
    const visitor = await browser.newPage({ viewport: { width, height } });
    const asked: string[] = [];
    visitor.on("request", (r) => asked.push(r.url()));
    const wrong = collectErrors(visitor);
    await visitor.clock.install();
    await visitor.goto(start);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Invented ferries");
    // The site's own link keeps its words, with nothing to press.
    await expect(visitor.getByText("The whole site")).toBeVisible();
    await expect(visitor.getByRole("link", { name: "The whole site" })).toHaveCount(0);
    await expect(visitor.getByRole("contentinfo")).toHaveCount(0);
    expect([name, (await fits(visitor)) <= 0]).toEqual([name, true]);
    await accessible(visitor, `A touch screen's start (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `start-${name}.png`), fullPage: true });
    // Idle at the start, nothing is asked.
    await visitor.clock.runFor(10 * 60_000);
    await expect(visitor.getByRole("alertdialog")).toHaveCount(0);

    await visitor.getByRole("main").getByRole("link", { name: "The first ferry" }).first().click();
    await expect(visitor).toHaveURL(`${start}/first`);
    await accessible(visitor, `A touch screen's page (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `page-${name}.png`) });
    const small = await visitor.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a,button,summary,label.menu-button")]
        .filter((e) => e.offsetParent !== null && !e.closest("dialog") && !e.matches(".skip"))
        .filter((e) => e.getBoundingClientRect().height < 47.5)
        .map((e) => e.textContent),
    );
    expect([name, small]).toEqual([name, []]);
    // Whatever Tab reaches is clear of the bar at the foot of the screen.
    for (let n = 0; n < 24; n += 1) {
      await visitor.keyboard.press("Tab");
      const covered = await visitor.evaluate(() => {
        const at = document.activeElement;
        const bar = document.querySelector(".touch-bar");
        if (at === null || at === document.body || bar === null || bar.contains(at)) return null;
        const a = at.getBoundingClientRect();
        const b = bar.getBoundingClientRect();
        return a.bottom > b.top + 1 && a.top < b.bottom ? at.textContent : null;
      });
      expect([name, n, covered]).toEqual([name, n, null]);
    }

    // From the top again: Alfa measures a link the window's edge cuts in two by the part it sees.
    // The scroll is said a frame later and counts as use, so it is waited for.
    await visitor.evaluate(
      () =>
        new Promise<void>((done) => {
          if (window.scrollY === 0) {
            done();
            return;
          }
          window.addEventListener(
            "scroll",
            () => {
              done();
            },
            { once: true },
          );
          window.scrollTo({ top: 0, behavior: "instant" });
        }),
    );
    // Nobody uses it: it asks, takes an answer, asks again and goes back.
    await visitor.clock.runFor(121_000);
    const question = visitor.getByRole("alertdialog", { name: "Are you still there?" });
    await expect(question).toBeVisible();
    await expect(question.getByRole("button", { name: "Keep looking" })).toBeFocused();
    await visitor.screenshot({ path: join(SHOTS, `question-${name}.png`) });
    await accessible(visitor, `A touch screen's question (${name})`);
    await visitor.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(visitor).toHaveURL(`${start}/first`);
    await visitor.clock.runFor(121_000);
    await expect(question).toBeVisible();
    await visitor.clock.runFor(31_000);
    await expect(visitor).toHaveURL(start);
    await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Invented ferries");

    // The browser never asked for anything outside the touch address.
    expect(asked.filter((url) => url !== start && !url.startsWith(`${start}/`))).toEqual([]);
    expect(wrong).toEqual([]);
    await visitor.close();
  }

  // Design keeps how long it waits, at both widths.
  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${exhibit}/overview`);
    await expect(page.getByRole("heading", { name: "Touch screen in the museum" })).toBeVisible();
    await expect(link).toBeVisible();
    expect([name, (await fits(page)) <= 0]).toEqual([name, true]);
    await accessible(page, `Design, an exhibit's touch screen (${name})`);
    await page.screenshot({ path: join(SHOTS, `overview-${name}.png`), fullPage: true });
  }
  // Its codes (T-207r): one for the exhibit and one a page, and only the signs come out on paper.
  await expect(page.getByRole("img", { name: "QR code for Ferries of the bay" })).toBeVisible();
  await expect(page.getByText(`${publicSite}/r/${uuid(9)}`)).toBeVisible();
  const scanned = await page.request.get(`${publicSite}/r/${uuid(2)}`, { maxRedirects: 0 });
  expect(scanned.headers().location).toBe("/exhibits/invented-ferries/first");
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await page.getByRole("button", { name: "Print all 2" }).click();
  await page.emulateMedia({ media: "print" });
  const sign = page.getByRole("heading", { name: "The first ferry", exact: true });
  await expect(sign).toBeVisible();
  await expect(page.getByRole("heading", { name: "Touch screen in the museum" })).toBeHidden();
  await page.screenshot({ path: join(SHOTS, "signs.png"), fullPage: true });
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(sign).toHaveCount(0);

  await page.getByRole("button", { name: /Go back to the start after/ }).click();
  await page.getByRole("option", { name: "1 minute", exact: true }).click();
  await page.getByRole("button", { name: "Save touch screen" }).click();
  await expect(
    page.getByText("Saved in the exhibit's draft. Publish it to show it."),
  ).toBeVisible();

  // Taken down, its touch screen is found nowhere; then thrown away.
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Take it down" }).click();
  await page.getByRole("button", { name: "Take it down now" }).click();
  await expect(page.getByText("This exhibit isn't published yet.", { exact: true })).toBeVisible();
  const gone = await page.request.get(start, { headers: { accept: "text/html" } });
  expect(gone.status()).toBe(404);
  await page.getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("button", { name: "Throw them away" }).click();
  await expect(page.getByText("This site has no exhibits yet.")).toBeVisible();
  expect(errors).toEqual([]);
});
