// Runs after the others: it publishes the whole design, drafts of theirs included.
// A picture added to a page Oculus draws itself (S-1120), in a real browser
// against a throwaway database: one of the site's own images is chosen under
// Design › Pages, put beside an element of Home and on a line of its own on
// Page not found; published, a visitor sees it beside at desktop width and
// above on a phone; removed from Media, it is gone. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, gradientPng, publish, seed, signInRoot } from "./helpers";

test.describe.configure({ timeout: 150_000 });
const shots = join("test-results", "part-picture");
const WORDS = "The invented boathouse at dusk";

/** Nothing wider than the screen. */
async function fits(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}
const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (found === null) throw new Error(`Not shown: ${selector}`);
  return found;
};

test("a picture is added beside an element, and a visitor sees it so until it is removed", async ({
  page,
  browser,
}) => {
  mkdirSync(shots, { recursive: true });
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  const { siteName } = seed();
  const siteId = await page.evaluate(async (name) => {
    const me = (await (await fetch("/api/me")).json()) as {
      sites: { siteId: string; siteName: string }[];
    };
    return me.sites.find((s) => s.siteName === name)?.siteId ?? "";
  }, siteName);
  const origin = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const design = `/sites/${siteId}/design`;

  await page.goto(`${design}/media`);
  await page.getByLabel("Image", { exact: true }).setInputFiles({
    name: "invented-boathouse.png",
    mimeType: "image/png",
    buffer: gradientPng(1600, 1000),
  });
  await page.getByRole("textbox", { name: /What the image shows/ }).fill("The invented boathouse");
  await page.getByRole("button", { name: "Add image" }).click();
  await expect(page.getByRole("img", { name: "The invented boathouse" })).toBeVisible();

  const add = async (key: string, side?: string) => {
    await page.goto(`${design}/pages/${key}/parts`);
    await page.getByRole("button", { name: "Picture", exact: true }).click();
    await page.getByRole("radio", { name: "The invented boathouse" }).check();
    await page.getByRole("textbox", { name: /What the picture shows/ }).fill(WORDS);
    if (side === undefined) return;
    await page.getByRole("button", { name: /Where it goes/ }).click();
    await page.getByRole("option", { name: side, exact: true }).click();
  };
  const save = async () => {
    await page.getByRole("button", { name: "Save this page" }).click();
    await expect(page.getByText(/Saved in the draft/)).toBeVisible();
  };

  await add("home", "Left of the next element");
  // Up, by the keyboard, until Recently added is next.
  const names = () =>
    page
      .getByRole("button", { name: /^Move .* up$/ })
      .evaluateAll((all) =>
        all.map((b) => (b.getAttribute("aria-label") ?? "").replace(/^Move (.*) up$/, "$1")),
      );
  const up = page.getByRole("button", { name: "Move Picture up" });
  await up.focus();
  for (let i = 0; i < 20; i += 1) {
    const list = await names();
    if (list[list.indexOf("Picture") + 1] === "Recently added") break;
    await page.keyboard.press("Enter");
  }
  const placed = await names();
  expect(placed[placed.indexOf("Picture") + 1]).toBe("Recently added");
  await accessible(page, "Adding a picture to Home");
  await page.screenshot({ path: join(shots, "arrange.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  // From the top, so no row is half under the bar that stays in view.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await accessible(page, "Adding a picture to Home on a phone");
  await page.screenshot({ path: join(shots, "arrange-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await save();
  await add("not_found");
  // A heading too, as the seeded footer's own would otherwise skip a level after the title.
  await page.getByRole("button", { name: "Heading", exact: true }).click();
  await page.getByRole("textbox", { name: "Heading" }).fill("Still looking? Write to us");
  await save();
  await page.goto(`${design}/pages`);
  await publish(page);

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await context.newPage();
  const picture = visitor.getByRole("img", { name: WORDS });
  await expect
    .poll(async () => {
      await visitor.goto(`${origin}/`);
      return picture.count();
    })
    .toBe(1);
  const figure = "main .page-beside > .page-image";
  const beside = "main .page-beside > div";
  for (const [size, width, height] of [
    ["", 1280, 900],
    ["-phone", 390, 844],
  ] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.goto(`${origin}/`);
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(1600);
    const [left, right] = [await box(visitor, figure), await box(visitor, beside)];
    if (size === "") {
      expect(left.x + left.width).toBeLessThanOrEqual(right.x);
      expect(Math.abs(left.y - right.y)).toBeLessThan(2);
    } else {
      expect(left.y + left.height).toBeLessThanOrEqual(right.y);
      expect(left.width).toBeLessThanOrEqual(width);
    }
    const shown = await box(visitor, `${figure} img`);
    expect(shown.width / shown.height).toBeCloseTo(1.6, 1);
    await fits(visitor);
    await accessible(visitor, `Home with a picture${size}`);
    await visitor.screenshot({ path: join(shots, `home${size}.png`), fullPage: true });
    await visitor.goto(`${origin}/no-such-page`);
    await expect(picture).toBeVisible();
    await fits(visitor);
    await accessible(visitor, `Page not found with a picture${size}`);
    await visitor.screenshot({ path: join(shots, `not-found${size}.png`), fullPage: true });
  }

  // Removed from Pictures: gone from the pages, whose other elements stay.
  await page.goto(`${design}/media`);
  await page
    .getByRole("listitem")
    .filter({ has: page.getByRole("img", { name: "The invented boathouse" }) })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await page.getByRole("button", { name: "Remove it" }).click();
  await expect(page.getByRole("img", { name: "The invented boathouse" })).toHaveCount(0);
  await expect
    .poll(async () => {
      await visitor.goto(`${origin}/`);
      return picture.count();
    })
    .toBe(0);
  await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(visitor.locator("main .page-beside")).toHaveCount(0);
  await context.close();
  await page.goto(`${design}/pages/home/parts`);
  await page.getByRole("button", { name: "Picture", exact: true }).first().click();
  await expect(page.getByText(/was removed from Pictures/)).toBeVisible();

  // Back as they were, for the tests after this one.
  for (const key of ["home", "not_found"]) {
    await page.goto(`${design}/pages/${key}/parts`);
    await page.getByRole("button", { name: "Put it back as it was" }).click();
    await expect(page.getByText(/Saved in the draft/)).toBeVisible();
  }
  await page.goto(`${design}/pages`);
  await publish(page);
  expect(errors).toEqual([]);
});
