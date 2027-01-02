// An exhibit's cards in a real browser (S-3800): photos and words put on
// them in the page builder, then read one at a time by visitors, with the
// sides and the arrow keys at desktop width and a swipe on a phone. Every
// value is invented; what is made is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  collectErrors,
  gradientPng,
  savedInBuilder,
  signInRoot,
  eraseExhibit,
  uploadIn,
} from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "exhibit-cards");
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const PHOTOS = [
  { name: "kite.png", buffer: gradientPng(900, 600) },
  { name: "mast.png", buffer: gradientPng(400, 700) },
  { name: "pier.png", buffer: gradientPng(1000, 400) },
];
const TITLES = ["The first kite", "A very tall mast", "The pier at noon"];

test("an exhibit's cards show one item and its story at a time", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");

  await page.goto(`/sites/${siteId}/design/exhibits/new`);
  await page
    .getByRole("textbox", { name: "Name of the exhibit" })
    .fill("Invented kites, one by one");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("radio", { name: /^Cards/ }).check();
  await page.screenshot({ path: join(SHOTS, "wizard.png"), fullPage: true });
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/setup\/4$/);
  const exhibit = new URL(page.url()).pathname.replace(/\/setup\/4$/, "");

  await page.goto(`${exhibit}/pages`);
  await page.getByRole("link", { name: "Edit The story" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  // Under one another here, each ready to fill in.
  await expect(canvas.getByText("[Name of the item]")).toHaveCount(3);
  await canvas.getByText("[Name of the item]").first().click();
  const items = page.locator("#bpb-editor .bpb-repeater__item");
  for (const [n, title] of TITLES.entries()) {
    const item = items.nth(n);
    const title_ = item.getByLabel("Title", { exact: true });
    if (!(await title_.isVisible())) await item.locator(".bpb-repeater__toggle").click();
    await title_.fill(title);
    await item.getByRole("button", { name: "Choose file" }).click();
    const photo = PHOTOS[n];
    if (photo === undefined) throw new Error("no photo");
    await uploadIn(page.getByRole("dialog"), photo, `An invented picture, ${String(n + 1)}`);
    await expect(canvas.getByRole("heading", { name: title })).toBeVisible();
    await expect(
      canvas.getByRole("img", { name: `An invented picture, ${String(n + 1)}` }),
    ).toBeVisible();
    await item.locator(".bpb-repeater__toggle").click();
  }
  await page.screenshot({ path: join(SHOTS, "builder.png") });
  await savedInBuilder(page);
  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  const story = `${publicSite}/exhibits/invented-kites-one-by-one/the-story`;
  /** The card shown is this one, and the others can't be reached. */
  const shows = async (visitor: Page, n: number) => {
    await expect(visitor.locator(".bpb-cards__card:not([inert]) h2")).toHaveText([TITLES[n] ?? ""]);
    await expect(visitor.getByText(`${String(n + 1)} of 3`, { exact: true })).toBeVisible();
  };

  const desk = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const deskErrors = collectErrors(desk);
  await desk.goto(story);
  await shows(desk, 0);
  await expect(desk.getByRole("button", { name: "Back one card" })).toHaveCount(0);
  expect((await fits(desk)) <= 0).toBe(true);
  await accessible(desk, "An exhibit's cards (desktop)");
  await desk.screenshot({ path: join(SHOTS, "desktop-1.png"), fullPage: true });
  await desk.getByRole("button", { name: "Next card" }).click();
  await shows(desk, 1);
  await desk.keyboard.press("ArrowRight");
  await shows(desk, 2);
  await expect(desk).toHaveURL(/#card-/);
  await desk.waitForTimeout(500);
  await desk.screenshot({ path: join(SHOTS, "desktop-3.png") });
  // Its address opens it again.
  await desk.reload();
  await shows(desk, 2);
  // The photo opens in the site's own viewer.
  await desk.getByRole("button", { name: /An invented picture, 3/ }).click();
  await expect(desk.getByRole("dialog")).toBeVisible();
  await desk.keyboard.press("Escape");
  await expect(desk.getByRole("dialog")).toHaveCount(0);
  await desk.getByRole("button", { name: "All cards" }).click();
  await accessible(desk, "All of an exhibit's cards");
  await desk.screenshot({ path: join(SHOTS, "all.png"), fullPage: true });
  await desk.getByRole("button", { name: `2 of 3: ${TITLES[1] ?? ""}` }).click();
  await shows(desk, 1);
  expect(deskErrors).toEqual([]);
  await desk.close();

  const phones = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await phones.newPage();
  await phone.goto(story);
  await shows(phone, 0);
  expect((await fits(phone)) <= 0).toBe(true);
  await accessible(phone, "An exhibit's cards (phone)");
  await phone.screenshot({ path: join(SHOTS, "phone.png"), fullPage: true });
  // A finger, from right to left and back.
  const touch = await phones.newCDPSession(phone);
  const swipe = async (from: number, to: number) => {
    const box = await phone.locator(".bpb-cards__stage").boundingBox();
    const y = (box?.y ?? 0) + 200;
    const at = (x: number) => ({ touchPoints: [{ x, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", ...at(from) });
    for (const part of [0.25, 0.5, 0.75, 1])
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        ...at(from + (to - from) * part),
      });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(320, 80);
  await shows(phone, 1);
  await phone.waitForTimeout(500);
  await phone.screenshot({ path: join(SHOTS, "phone-2.png") });
  await swipe(80, 320);
  await shows(phone, 0);
  // The swipe opened no photo.
  await expect(phone.getByRole("dialog")).toHaveCount(0);
  await phones.close();

  // Without scripts, every card is there, one under another.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const reader = await plain.newPage();
  await reader.goto(story);
  for (const name of TITLES) await expect(reader.getByRole("heading", { name })).toBeVisible();
  await expect(reader.getByRole("button", { name: "Next card" })).toHaveCount(0);
  await reader.screenshot({ path: join(SHOTS, "no-script.png"), fullPage: true });
  await plain.close();

  await page.setViewportSize({ width: 1280, height: 900 });
  await eraseExhibit(page, siteId, "Invented kites, one by one");
  expect(errors).toEqual([]);
});
