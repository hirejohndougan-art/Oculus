// Creating an exhibit step by step (S-2950) in a real browser, at computer
// and phone width: each step is saved by itself, one is left and carried on,
// and the builder that opens at the end saves by itself too. Every value is
// invented; what is made is erased again.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, eraseExhibit, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "exhibit-wizard");
const WIDTHS = [
  ["phone", 390],
  ["desktop", 1280],
] as const;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an exhibit is made in five steps, left for later and carried on, then built", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const list = `/sites/${siteId}/design/exhibits`;
  const heading = (name: string) =>
    expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const saved = () => expect(page.getByText(/^Saved by itself, /)).toBeVisible();
  const next = () => page.getByRole("button", { name: "Next" }).click();
  const look = async (step: string) => {
    for (const [size, width] of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      expect([step, size, (await fits(page)) <= 0]).toEqual([step, size, true]);
      await accessible(page, `Creating an exhibit: ${step} (${size})`);
      await page.screenshot({ path: join(SHOTS, `${step}-${size}.png`), fullPage: true });
    }
  };

  await page.goto(list);
  await page.getByRole("link", { name: "Create exhibit" }).click();
  await heading("What is your exhibit called?");
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented berry trains");
  await page
    .getByRole("textbox", { name: /One or two sentences/ })
    .fill("How invented berries reached the city.");
  await look("1-name");
  await next();

  await heading("Your opening page");
  await page.getByRole("textbox", { name: /Introduction/ }).fill("Every spring, invented trains.");
  await saved();
  await look("2-opening");
  await next();

  await heading("What should your first story page look like?");
  await page.getByRole("radio", { name: /^Photo story/ }).check();
  await saved();
  await look("3-first");
  await next();

  // Left for later, and found again at the same step.
  await heading("Choose the header");
  await page.getByRole("button", { name: "Save and finish later" }).click();
  await expect(page).toHaveURL(/show=drafts/);
  await page.getByRole("button", { name: "Keep building: Invented berry trains" }).click();
  await heading("Choose the header");
  await page.getByRole("radio", { name: "Navy" }).check();
  await saved();
  await look("4-header");
  await next();

  await heading("When can people see it?");
  await look("5-dates");
  await page.getByRole("button", { name: "Create and start building" }).click();

  // The builder saves by itself, only in the draft.
  await expect(page).toHaveURL(/\/builder$/);
  const canvas = page.frameLocator("iframe.bpb-frame");
  await expect(canvas.getByText("Every spring, invented trains.")).toBeVisible();
  const editor = page.locator("#bpb-editor");
  await editor.getByRole("button", { name: "Words", exact: true }).click();
  await editor.locator(".bpb-rte__area").fill("Carloads of invented berries.");
  await expect(page.getByText(/^Saved by itself, /)).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "builder.png") });
  await page.reload();
  await expect(canvas.getByText("Carloads of invented berries.")).toBeVisible();
  const visitor = await browser.newPage();
  expect((await visitor.goto(`${publicSite}/exhibits/invented-berry-trains`))?.status()).toBe(404);

  // Its header is plain, in the color chosen, with the way back and its menu.
  await page.goto(list);
  await page.goto(`${list}?show=drafts`);
  await page.getByRole("button", { name: "Keep building: Invented berry trains" }).click();
  // All five steps are done, so it opens in the builder, and is published from there (S-3240).
  await expect(page).toHaveURL(/\/builder$/);
  await expect(canvas.getByText("Every spring, invented trains.")).toBeVisible();
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  const publish = page.getByRole("dialog", { name: "Publish this exhibit" });
  await publish.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(
    publish.getByText("Published. Visitors see the exhibit as it is here."),
  ).toBeVisible();
  await publish.getByRole("button", { name: "Close" }).click();
  await expect(publish).toHaveCount(0);
  await expect(canvas.getByText("Every spring, invented trains.")).toBeVisible();
  for (const [size, width] of WIDTHS) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.goto(`${publicSite}/exhibits/invented-berry-trains`);
    const header = visitor.getByRole("banner");
    await expect(header.getByText("Invented berry trains").first()).toBeVisible();
    await expect(visitor.locator(".home-banner-image")).toHaveCount(0);
    expect([size, (await fits(visitor)) <= 0]).toEqual([size, true]);
    await accessible(visitor, `An exhibit as the steps make it (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `public-${size}.png`), fullPage: true });
  }
  await eraseExhibit(page, siteId, "Invented berry trains");
  expect(errors).toEqual([]);
});
