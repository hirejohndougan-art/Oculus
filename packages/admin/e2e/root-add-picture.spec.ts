// "Add a photo" in the page builder in a real browser (S-2750 to S-2770;
// John's mockups of 2026-12-27): one from the archive brings its caption, its
// source and its entry in the page's sources; one from the computer asks
// where it came from, and is on no live page until someone answers; and both
// are said under the picture, in the photo viewer and in the list. Every
// value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openDatabase, sql, writePublicSearchDocuments } from "@oculus/db";
import {
  accessible,
  accessibleDialog,
  ask,
  collectErrors,
  gradientPng,
  openSeedSite,
  seed,
  signInRoot,
} from "./helpers";

test.describe.configure({ timeout: 180_000 });

const SHOTS = join("test-results", "add-picture");
const uuid = (n: number) => `c5a2f4c1-3b5d-4e7f-8a9b-${String(n).padStart(12, "0")}`;
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Makes the public search find these, as its background job does. */
async function findable(siteId: string, ids: readonly string[]): Promise<void> {
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    const [site] = await db.rows<{ org: string }>(
      sql`SELECT organization_id::text AS org FROM public.sites WHERE id = ${siteId}::uuid`,
    );
    const document = { text: "strawberry", types: [], subjects: [], decades: [] };
    await writePublicSearchDocuments(
      db,
      site?.org as never,
      siteId as never,
      new Map(ids.map((id) => [id, document])) as never,
    );
  } finally {
    await db.close();
  }
}

test("a photo brings or asks for its source", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const publicSite = new URL(page.url()).origin.replace("localhost", "127.0.0.1");

  // Two published photographs.
  const key = "add_picture_scan";
  const rights = {
    ...{ key: "rights", label: "Rights statement", kind: "rights", required: false },
    ...{ repeatable: false, visibility: "public", inherited: false },
  };
  const template = {
    template: { key, label: key, appliesTo: ["digital_asset"], fields: [rights] },
  };
  await ask(page, siteId, "PUT", `/api/templates/${key}`, template, { "if-none-match": "*" });
  await ask(
    page,
    siteId,
    "PUT",
    `/api/templates/${key}/dublin-core`,
    { mapping: { template: key, entries: [{ field: "rights", term: "rights" }] } },
    { "if-none-match": "*" },
  );
  const photo = async (title: string, width: number) => {
    const made = await ask(page, siteId, "POST", "/api/records", {
      record: {
        ...{ kind: "digital_asset", mediaType: "image/png", title, templateKey: key },
        fields: { rights: { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" } },
      },
    });
    const { id } = made.record as { id: string };
    const sent = await ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/files`,
      gradientPng(width, 500).toString("base64"),
      {
        "if-match": `"v${String(made.version)}"`,
        "x-oculus-file-name": "invented.png",
        "x-oculus-file-type": "image/png",
      },
    );
    const version = String(sent.version ?? made.version);
    await ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/publish`,
      {},
      { "if-match": `"v${version}"` },
    );
    return id;
  };
  const photos = [
    await photo("An invented family harvesting strawberries, 1909", 800),
    await photo("Three invented carloads of strawberries, 1909", 700),
  ];
  await findable(siteId, photos);

  const at = "/exhibits/strawberry-season";
  const words = [{ type: "paragraph", runs: [{ text: "Whole families went out to the fields." }] }];
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        ...{ id: uuid(1), title: "Strawberry season", address: at },
        blocks: [{ type: "text", paragraphs: ["Invented words."] }],
      },
      {
        ...{ id: uuid(2), title: "Picking day", address: `${at}/picking-day`, blocks: [] },
        blueprint: {
          v: 1,
          elements: [
            {
              ...{ id: "s1", elType: "section", settings: { gap: "no" } },
              elements: [
                {
                  ...{ id: "c1", elType: "column", settings: { _column_size: 100 } },
                  elements: [
                    {
                      ...{ id: "w1", elType: "widget", widgetType: "text-editor" },
                      settings: { editor: words },
                    },
                    { id: "i1", elType: "widget", widgetType: "image", settings: {} },
                    { id: "i2", elType: "widget", widgetType: "image", settings: {} },
                  ],
                },
              ],
            },
          ],
        },
      },
    ],
    exhibits: [
      { id: uuid(9), title: "Strawberry season", coverPageId: uuid(1), pageIds: [uuid(2)] },
    ],
    versions: Object.fromEntries([1, 2, 9].map((n) => [uuid(n), 0])),
  });

  await page.goto(`/sites/${siteId}/design/exhibits/${uuid(9)}/pages`);
  await page.getByRole("link", { name: "Edit Picking day" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  const editor = page.locator("#bpb-editor");
  const picker = page.getByRole("dialog", { name: "Add a photo" });
  const choose = async (id: string) => {
    await canvas.locator(`[data-id="${id}"]`).click();
    await editor.getByRole("button", { name: "Choose file" }).first().click();
    await expect(picker).toBeVisible();
  };

  // From the archive: its caption, source and entry are there already.
  await choose("i1");
  await picker.getByRole("textbox", { name: "Find it in your archive" }).fill("strawberry");
  await picker.getByRole("button", { name: /family harvesting/ }).click();
  await expect(picker.getByRole("textbox", { name: "Caption" })).toHaveValue(
    "An invented family harvesting strawberries, 1909",
  );
  await expect(picker.getByText("Filled in from its record")).toBeVisible();
  await accessibleDialog(page, "Add a photo from the archive");
  await page.screenshot({ path: join(SHOTS, "archive-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(SHOTS, "archive-phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await picker.getByRole("button", { name: "Add to the page" }).click();
  await expect(picker).toHaveCount(0);
  await expect(canvas.locator('[data-id="i1"] figcaption')).toContainText(
    /An invented family harvesting strawberries, 1909\s*Source: /,
  );
  await expect(canvas.getByRole("heading", { name: "Sources for this page" })).toBeVisible();
  await expect(canvas.locator(".bpb-sources li")).toHaveCount(1);
  await page.screenshot({ path: join(SHOTS, "editor.png") });

  // From the computer: it asks, and stays off the live page until someone is sure.
  await choose("i2");
  await picker.getByRole("tab", { name: "By URL" }).click();
  await picker.getByLabel(/URL \(web address\)/).fill("http://127.0.0.1/private.png");
  await picker.getByRole("button", { name: "Get it" }).click();
  await expect(picker.getByRole("alert")).toContainText("isn't on the public web");
  await accessibleDialog(page, "Add a photo by its address");
  await page.screenshot({ path: join(SHOTS, "address-desktop.png") });
  await picker.getByRole("tab", { name: "Upload a file" }).click();
  await picker.getByLabel(/Picture file/).setInputFiles({
    name: "berry-crates.png",
    mimeType: "image/png",
    buffer: gradientPng(640, 400),
  });
  await picker.getByLabel(/What the picture shows/).fill("Wooden crates full of strawberries");
  const answer = async (label: string, value: string) =>
    picker.getByRole("textbox", { name: label, exact: true }).fill(value);
  await answer("Caption", "Crates ready for the train");
  await answer("Who made it", "Bay Example");
  await answer("Date", "About 1910");
  await answer("Who holds it", "Example State Library");
  await answer("Its page on their site", "https://photos.example.org/item/123");
  await expect(picker.getByText("Source: Example State Library")).toBeVisible();
  await expect(picker.getByText(/It stays off the live page/)).toBeVisible();
  await accessibleDialog(page, "Add a photo from the computer");
  await page.screenshot({ path: join(SHOTS, "upload-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: join(SHOTS, "upload-phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await picker.getByRole("button", { name: "Add to the page" }).click();
  await expect(picker).toHaveCount(0);
  await expect(canvas.locator(".bpb-sources li")).toHaveCount(2);
  await expect(editor.getByText(/Not on the live page yet/)).toBeVisible();

  // Its entry reworded here is the page's own.
  await editor.getByLabel("In the page's sources").fill("Crates, about 1910. Reworded.");
  await expect(canvas.locator(".bpb-sources")).toContainText("Reworded");
  await page.screenshot({ path: join(SHOTS, "reworded.png") });
  await editor.getByRole("button", { name: "Save draft" }).first().click();
  await expect(page.getByText(/Draft saved/)).toBeVisible();

  const publishIt = async () => {
    await page.goto(`/sites/${siteId}/design/exhibits/${uuid(9)}/publish`);
    await page.getByRole("button", { name: "Publish the exhibit" }).click();
    await expect(
      page.getByText("Published. Visitors see the exhibit as it is here."),
    ).toBeVisible();
  };
  await publishIt();
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const said = collectErrors(visitor);
  await visitor.goto(`${publicSite}${at}/picking-day`);
  await expect(visitor.locator(".bpb-image")).toHaveCount(1);
  await expect(visitor.locator(".bpb-sources li")).toHaveCount(1);
  await expect(visitor.getByText("Example State Library")).toHaveCount(0);

  // Someone says it may be shown: it is there, with nothing to publish again.
  const { media } = (await ask(page, siteId, "GET", `/api/sites/${siteId}/media`, undefined)) as {
    media: { id: string; version: number; description: string; citation: object }[];
  };
  const crates = media.find((m) => m.description === "Wooden crates full of strawberries");
  await ask(
    page,
    siteId,
    "PUT",
    `/api/sites/${siteId}/media/${crates?.id ?? ""}/citation`,
    {
      description: crates?.description,
      citation: { ...crates?.citation, permission: "out_of_copyright" },
    },
    { "if-match": `"v${String(crates?.version)}"` },
  );
  await visitor.waitForTimeout(2_100);
  for (const [size, width] of [
    ["phone", 390],
    ["desktop", 1280],
  ] as const) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.reload();
    await expect(visitor.locator(".bpb-image")).toHaveCount(2);
    await expect(visitor.locator(".bpb-sources li")).toHaveText([
      /An invented family harvesting strawberries, 1909\./,
      /Crates, about 1910\. Reworded\./,
    ]);
    await expect(
      visitor.getByRole("link", { name: "Source: Example State Library" }),
    ).toHaveAttribute("href", "https://photos.example.org/item/123");
    expect([size, (await fits(visitor)) <= 0]).toEqual([size, true]);
    await accessible(visitor, `A page with its sources (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `page-${size}.png`), fullPage: true });
    // The photo viewer says it beside the picture.
    await visitor.getByRole("img", { name: "Wooden crates full of strawberries" }).click();
    const viewer = visitor.getByRole("dialog", { name: "Larger picture" });
    await expect(viewer.getByText("Crates ready for the train")).toBeVisible();
    await expect(viewer.getByText("Bay Example, About 1910")).toBeVisible();
    await expect(viewer.getByRole("link", { name: /Source: Example State Library/ })).toBeVisible();
    await visitor.screenshot({ path: join(SHOTS, `viewer-${size}.png`) });
    await visitor.keyboard.press("Escape");
  }
  await visitor.close();
  expect(said).toEqual([]);
  expect(errors.filter((e) => !/422/.test(e))).toEqual([]);

  // Taken off again, with its records, so the tests after this one find the lists as they were.
  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("button", { name: "Remove Strawberry season" }).click();
  await page.getByRole("button", { name: "Take it off" }).click();
  const off = page.getByRole("region", { name: "Coming off the site" });
  await off.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(off).toHaveCount(0);
  for (const id of photos) {
    const record = `/api/records/${id}`;
    const match = async () => {
      const { version } = await ask(page, siteId, "GET", record, undefined);
      return { "if-match": `"v${String(version)}"` };
    };
    await ask(page, siteId, "POST", `${record}/withdraw`, {}, await match());
    const question = await ask(page, siteId, "GET", `${record}/deletion`, undefined);
    const files = { files: "delete", seen: question.seen };
    await ask(page, siteId, "DELETE", record, files, await match());
  }
});
