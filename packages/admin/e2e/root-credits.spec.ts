// The credits element in a real browser (T-207o): added in the page
// builder, given a name and a logo with its description, and read by
// visitors at phone and desktop width. Every value is invented; what is made
// is taken off at the end.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, gradientPng, signInRoot } from "./helpers";

test.describe.configure({ timeout: 120_000 });

const SHOTS = join("test-results", "credits");
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("an exhibit's page thanks its curator and its sponsor", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await page.locator('a[href^="/sites/"]').first().click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill("Invented kites");
  await page.getByRole("button", { name: "Make the exhibit" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Invented kites" })).toBeVisible();
  const exhibit = new URL(page.url()).pathname.replace(/\/overview$/, "");
  await page.goto(`${exhibit}/pages`);
  await page.getByRole("link", { name: "Edit First page" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  await expect(canvas.getByText("[Begin the story here.]")).toBeVisible();

  const editor = page.locator("#bpb-editor");
  await editor.getByRole("button", { name: "Credits", exact: true }).first().click();
  // It starts with three roles to fill in.
  await expect(canvas.getByRole("heading", { name: "Credits" })).toBeVisible();
  await expect(canvas.getByText("Curator")).toBeVisible();
  await expect(canvas.getByText("Lender")).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "added.png") });
  const first = editor.locator(".bpb-repeater__item").first();
  await first.locator(".bpb-repeater__toggle").click();
  await first.getByLabel("Name", { exact: true }).fill("Ada Example");
  await expect(canvas.getByText("Ada Example")).toBeVisible();
  await first.getByRole("button", { name: "Choose file" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByLabel(/Picture file/).setInputFiles({
    name: "anchor.png",
    mimeType: "image/png",
    buffer: gradientPng(240, 120),
  });
  await picker.getByLabel(/What the picture shows/).fill("A blue anchor on a white ground");
  await picker.getByRole("button", { name: "Add and use it" }).click();
  await expect(picker).toHaveCount(0);
  const logo = canvas.getByRole("img", { name: "A blue anchor on a white ground" });
  await expect(logo).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "filled.png") });
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();

  await page.goto(`${exhibit}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();
  for (const [name, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    const visitor = await browser.newPage({ viewport: { width, height: 900 } });
    await visitor.goto(`${publicSite}/exhibits/invented-kites/first-page`);
    await expect(visitor.getByRole("heading", { level: 2, name: "Credits" })).toBeVisible();
    await expect(visitor.getByRole("term").first()).toHaveText("Curator");
    await expect(visitor.getByRole("definition").first()).toContainText("Ada Example");
    // The roles nobody filled in don't show.
    await expect(visitor.getByRole("term")).toHaveCount(1);
    await expect(
      visitor.getByRole("img", { name: "A blue anchor on a white ground" }),
    ).toBeVisible();
    expect([name, (await fits(visitor)) <= 0]).toEqual([name, true]);
    await accessible(visitor, `A page with credits (${name})`);
    await visitor.screenshot({ path: join(SHOTS, `page-${name}.png`), fullPage: true });
    await visitor.close();
  }

  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("button", { name: "Remove Invented kites" }).click();
  await page.getByRole("button", { name: "Take it off" }).click();
  await page
    .getByRole("region", { name: "Coming off the site" })
    .getByRole("button", { name: "Publish the exhibit" })
    .click();
  await expect(page.getByRole("region", { name: "Coming off the site" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
