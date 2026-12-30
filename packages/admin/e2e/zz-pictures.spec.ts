// Design's Pictures, the media browser, in a real browser (S-2810; John's
// mockups of 2026-12-27): several dropped in at once, each answered for;
// found, filed, turned and cropped, replaced and deleted, at a computer's
// width and a phone's; and the page builder picking from the same browser.
// Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  accessibleDialog,
  ask,
  collectErrors,
  gradientPng,
  openSeedSite,
  signInRoot,
} from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "pictures");
const uuid = (n: number) => `d7b2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("the site's pictures are added, found, filed, cropped and deleted", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  await page.goto(`/sites/${siteId}/design/media`);
  const shelves = page.getByRole("navigation", { name: "Which pictures" });
  await expect(shelves).toBeVisible();

  // A folder, then three pictures into it at once.
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByRole("textbox", { name: "Folder name" }).fill("Farms");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(shelves.getByRole("button", { name: /^Farms/ })).toBeVisible();
  await page.getByRole("button", { name: "Add pictures" }).click();
  await page.locator("input[type=file][multiple]").setInputFiles([
    { name: "berry-crates.png", mimeType: "image/png", buffer: gradientPng(640, 400) },
    { name: "depot_tower.png", mimeType: "image/png", buffer: gradientPng(400, 640) },
    { name: "picnic day.png", mimeType: "image/png", buffer: gradientPng(900, 300) },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Invented") },
  ]);
  const adding = page.getByRole("list", { name: "Pictures being added" });
  await expect(adding.getByText("Needs a source")).toHaveCount(3);
  await expect(adding.getByText("Not added")).toHaveCount(1);
  await page.getByRole("button", { name: "Say where it came from: berry-crates.png" }).click();
  const asked = page.getByRole("dialog", { name: "Where it came from" });
  await asked.getByLabel(/What the picture shows/).fill("Crates full of strawberries");
  await asked.getByRole("textbox", { name: "Who holds it" }).fill("Example State Library");
  await asked.getByLabel("May we show it?").selectOption("permission");
  await accessibleDialog(page, "Where a picture came from");
  await page.screenshot({ path: join(SHOTS, "source.png") });
  await asked.getByRole("button", { name: "Save", exact: true }).click();
  await expect(adding.getByText("Done")).toHaveCount(1);
  await accessible(page, "Pictures being added");
  await page.screenshot({ path: join(SHOTS, "add.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(SHOTS, "add-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Back to the pictures" }).click();

  // On a page, so that the browser says where it is used.
  const { media } = (await ask(page, siteId, "GET", `/api/sites/${siteId}/media`, undefined)) as {
    media: { id: string; description: string }[];
  };
  const crates = media.find((m) => m.description === "Crates full of strawberries")?.id ?? "";
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        ...{ id: uuid(1), title: "Invented farms", address: "/invented-farms", blocks: [] },
        blueprint: {
          v: 1,
          elements: [
            {
              ...{ id: "s1", elType: "section", settings: {} },
              elements: [
                {
                  ...{ id: "c1", elType: "column", settings: { _column_size: 100 } },
                  elements: [
                    {
                      ...{ id: "i1", elType: "widget", widgetType: "image" },
                      settings: { image: { mediaId: crates, alt: "Crates" } },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ],
    versions: { [uuid(1)]: 0 },
  });
  await page.reload();
  await shelves.getByRole("button", { name: /^Farms/ }).click();
  const pictures = page.getByRole("list", { name: "Pictures" });
  await expect(pictures.getByRole("button")).toHaveCount(3);
  await pictures.getByRole("button", { name: "Crates full of strawberries" }).click();
  const about = page.getByRole("region", { name: /^About/ });
  await expect(about.getByText("Invented farms page (not live yet)")).toBeVisible();
  await accessible(page, "Pictures");
  await page.screenshot({ path: join(SHOTS, "pictures.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await fits(page)).toBeLessThanOrEqual(0);
  // At the end of the page the details are after the pictures, over none of them.
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  await accessible(page, "Pictures (phone)");
  // The pictures stay in sight over the chosen one's details.
  await page.getByRole("textbox", { name: "Find a picture" }).evaluate((e) => {
    e.scrollIntoView();
  });
  const tile = await pictures.getByRole("listitem").first().boundingBox();
  const sheet = await about.boundingBox();
  expect((tile?.y ?? 0) + (tile?.height ?? 999)).toBeLessThanOrEqual(sheet?.y ?? 0);
  await page.screenshot({ path: join(SHOTS, "pictures-phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("row", { name: /Crates full/ })).toContainText("1 place");
  await accessible(page, "Pictures as a list");
  await page.screenshot({ path: join(SHOTS, "list.png") });
  await page.getByRole("button", { name: "Pictures", exact: true }).click();

  // Turned and cropped in its place: its size changes, and where it is used doesn't.
  await about.getByRole("button", { name: "Turn, crop" }).click();
  const crop = page.getByRole("dialog", { name: /^Turn or crop/ });
  await crop.getByRole("button", { name: "Turn right" }).click();
  await crop.getByLabel("Shape").selectOption({ label: "Square" });
  await expect(crop.getByRole("img")).toBeVisible();
  await accessibleDialog(page, "Turn or crop a picture");
  await page.screenshot({ path: join(SHOTS, "crop.png") });
  await crop.getByRole("button", { name: "Save", exact: true }).click();
  await expect(crop).toHaveCount(0);
  await expect(about.getByText(/400 × 400 pixels/)).toBeVisible();
  await expect(about.getByText("Invented farms page (not live yet)")).toBeVisible();

  // Another picture in its place.
  await about.locator("input[type=file]").setInputFiles({
    ...{ name: "other.png", mimeType: "image/png", buffer: gradientPng(500, 200) },
  });
  await expect(about.getByText(/500 × 200 pixels/)).toBeVisible();

  // The page builder picks from the same browser.
  await page.goto(`/sites/${siteId}/design/pages`);
  await page.getByRole("link", { name: "Edit Invented farms" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  await canvas.locator('[data-id="i1"]').click();
  await page.locator("#bpb-editor").getByRole("button", { name: "Choose file" }).first().click();
  const picker = page.getByRole("dialog", { name: "Add a photo" });
  await picker.getByRole("tab", { name: "Already on this site" }).click();
  await picker.getByRole("textbox", { name: "Find a picture" }).fill("picnic");
  await expect(picker.getByRole("list", { name: "Pictures" }).getByRole("button")).toHaveCount(1);
  await accessibleDialog(page, "Add a photo already on this site");
  await page.screenshot({ path: join(SHOTS, "picker.png") });
  await picker.getByRole("button", { name: "Close" }).click();
  // Deleted only after saying where it is used.
  await page.goto(`/sites/${siteId}/design/media`);
  await pictures.getByRole("button", { name: "Crates full of strawberries" }).click();
  await about.getByRole("button", { name: "Delete", exact: true }).click();
  const before = about.getByRole("group", { name: "Before it goes" });
  await expect(before.getByRole("listitem")).toHaveText(["Invented farms page (not live yet)"]);
  await page.screenshot({ path: join(SHOTS, "delete.png") });
  // The tests before this one leave pictures of their own.
  const were = await pictures.getByRole("button").count();
  await before.getByRole("button", { name: "Delete it" }).click();
  await expect(pictures.getByRole("button", { name: "Crates full of strawberries" })).toHaveCount(
    0,
  );
  await expect(pictures.getByRole("button")).toHaveCount(were - 1);

  expect(errors).toEqual([]);

  // As it was, for the tests after this one.
  await page.goto(`/sites/${siteId}/design/media`);
  for (const name of [/depot tower/, /picnic day/]) {
    await page.getByRole("list", { name: "Pictures" }).getByRole("button", { name }).click();
    await about.getByRole("button", { name: "Delete", exact: true }).click();
    await about.getByRole("button", { name: "Delete it" }).click();
    await expect(about).toHaveCount(0);
  }
  await shelves.getByRole("button", { name: /^Farms/ }).click();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await page.getByRole("button", { name: "Delete folder" }).click();
  await expect(shelves.getByRole("button", { name: /^Farms/ })).toHaveCount(0);
  // Another test's page may have had this ID: put back, it has a version of its own (S-1938).
  const farms = `/api/sites/${siteId}/design/pages/${uuid(1)}`;
  const left = (await ask(page, siteId, "GET", farms, undefined)) as { page: { version: number } };
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    ...{ pages: [], remove: [uuid(1)], versions: { [uuid(1)]: left.page.version } },
  });
});
