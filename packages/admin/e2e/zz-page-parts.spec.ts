// Runs after the others: it publishes the whole design, drafts of theirs included.
// The pages Oculus draws itself, arranged (T-205f), in a real browser against
// a throwaway database: Design › Pages opens the item page's elements; one is
// dragged by its handle, one moved with the arrows, a locked one can't be
// taken off, text is added; published, a visitor sees the item in that order,
// at desktop and phone width. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, gradientPng, seed, signInRoot } from "./helpers";

test.describe.configure({ timeout: 150_000 });
const shots = join("test-results", "page-parts");

/** Publishes the design, whatever the accessibility check asks about. */
async function publish(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Publish changes" }).click();
  const anyway = page.getByRole("button", { name: "Publish anyway" });
  const done = page.getByText("Published. The public site shows", { exact: false });
  await expect(anyway.or(done)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(done).toBeVisible();
}

/** Nothing wider than the screen. */
async function fits(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
}

/** The names of the elements, in the order the screen lists them. */
const order = (page: Page) =>
  page
    .getByRole("button", { name: /^Move .* up$/ })
    .evaluateAll((all) =>
      all.map((b) => (b.getAttribute("aria-label") ?? "").replace(/^Move (.*) up$/, "$1")),
    );

async function siteOf(page: Page): Promise<{ siteId: string; origin: string }> {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  // Another test may have made a second site: then it asks which one first.
  const { siteName } = seed();
  const home = page.getByRole("heading", { level: 1, name: siteName });
  const choose = page.getByRole("main").getByRole("button", { name: siteName });
  await expect(home.or(choose).first()).toBeVisible();
  if (!(await home.isVisible())) await choose.click();
  await expect(home).toBeVisible();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
  const url = new URL(page.url());
  mkdirSync(shots, { recursive: true });
  return {
    siteId: url.pathname.split("/")[2] ?? "",
    origin: url.origin.replace("localhost", "127.0.0.1"),
  };
}

/** A published scan with a picture, made as an editor makes one. */
async function publishScan(page: Page, siteId: string): Promise<string> {
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      mediaType: "image/png",
      title: "An invented water tower",
      templateKey: "arranged_scan",
      fields: {
        rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        creator: "Marsh, Ada",
        description: "An invented tower beside the invented bayou.",
        topic: ["Water towers"],
      },
    },
  });
  const id = (made.record as { id: string }).id;
  const sent = await ask(
    page,
    siteId,
    "POST",
    `/api/records/${id}/files`,
    gradientPng(1200, 800).toString("base64"),
    {
      "if-match": `"v${String(made.version)}"`,
      "x-oculus-file-name": "invented-tower.png",
      "x-oculus-file-type": "image/png",
    },
  );
  const version = (sent.version as number | undefined) ?? (made.version as number);
  const match = { "if-match": `"v${String(version)}"` };
  await ask(page, siteId, "POST", `/api/records/${id}/publish`, {}, match);
  return id;
}

const field = (key: string, label: string, kind: string, extra: object = {}) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

test("the item page's elements are arranged, and a visitor sees them so", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  const { siteId, origin } = await siteOf(page);
  const fresh = { "if-none-match": "*" };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/arranged_scan",
    {
      template: {
        key: "arranged_scan",
        label: "Arranged scan",
        appliesTo: ["digital_asset"],
        fields: [
          field("rights", "Rights statement", "rights"),
          field("creator", "Creator", "text"),
          field("description", "Description", "long_text"),
          field("topic", "Topic", "text", { repeatable: true }),
        ],
      },
    },
    fresh,
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/arranged_scan/dublin-core",
    {
      mapping: {
        template: "arranged_scan",
        entries: [
          { field: "rights", term: "rights" },
          { field: "creator", term: "creator" },
          { field: "description", term: "description" },
          { field: "topic", term: "subject" },
        ],
      },
    },
    fresh,
  );
  const id = await publishScan(page, siteId);

  await page.goto(`/sites/${siteId}/design/pages`);
  await page.getByRole("link", { name: "Arrange Item" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Item" })).toBeVisible();
  await expect.poll(() => order(page)).toContain("Rights");
  const usual = await order(page);
  expect(usual.slice(0, 2)).toEqual(["Picture or file viewer", "Title"]);

  // Dragged by its handle: the title goes above the picture.
  const row = (name: string) =>
    page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: `Move ${name} up` }) });
  const from = await row("Title").locator("span").first().boundingBox();
  const to = await row("Picture or file viewer").boundingBox();
  if (from === null || to === null) throw new Error("The elements aren't shown.");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await order(page))[0]).toBe("Title");

  // Moved with the keyboard, which stays on the arrow: Rights above More about it.
  const up = page.getByRole("button", { name: "Move Rights up" });
  await up.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(up).toBeFocused();
  const now = await order(page);
  expect(now.indexOf("Rights")).toBeLessThan(now.indexOf("More about it"));

  // A lock says why; there is nothing to remove it with.
  await page.getByRole("button", { name: "Rights Locked" }).click();
  await expect(page.getByText(/This page always keeps it/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove this element" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Wording" }).fill("Using this picture");
  await page.getByRole("button", { name: "Subjects", exact: true }).click();
  await page.getByRole("button", { name: "Remove this element" }).click();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.getByRole("textbox", { name: /^Text/ }).fill("Visit us to see the original.");
  await accessible(page, "Arranging the item page");
  await page.screenshot({ path: join(shots, "arrange.png"), fullPage: true });
  await page.getByRole("button", { name: "Save this page" }).click();
  await expect(page.getByText(/Saved in the draft/)).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect.poll(async () => (await order(page))[0]).toBe("Title");
  await fits(page);
  await accessible(page, "Arranging the item page on a phone");
  await page.screenshot({ path: join(shots, "arrange-phone.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await context.newPage();
  const visitorErrors = collectErrors(visitor);
  const top = async (selector: string) =>
    (await visitor.locator(selector).first().boundingBox())?.y ?? -1;
  await visitor.goto(`${origin}/records/${id}`);
  await expect(visitor.getByText("Visit us to see the original.")).toHaveCount(0);
  await page.goto(`/sites/${siteId}/design/pages`);
  await publish(page);
  await expect
    .poll(async () => {
      await visitor.reload();
      return visitor.getByText("Visit us to see the original.").count();
    })
    .toBe(1);
  expect(await top("h1")).toBeLessThan(await top(".item-images"));
  expect(await top("#item-panel-rights")).toBeLessThan(await top("#item-panel-citations"));
  await expect(visitor.getByRole("heading", { name: "Using this picture" })).toBeVisible();
  await expect(visitor.locator("#item-panel-subjects")).toHaveCount(0);
  await accessible(visitor, "An arranged item page");
  await visitor.screenshot({ path: join(shots, "item.png"), fullPage: true });
  await visitor.setViewportSize({ width: 390, height: 844 });
  await fits(visitor);
  await accessible(visitor, "An arranged item page on a phone");
  await visitor.screenshot({ path: join(shots, "item-phone.png"), fullPage: true });
  await context.close();

  // Put back as it was, for the tests after this one.
  await page.goto(`/sites/${siteId}/design/pages/item/parts`);
  await page.getByRole("button", { name: "Put it back as it was" }).click();
  await expect(page.getByText(/Saved in the draft/)).toBeVisible();
  expect(await order(page)).toEqual(usual);
  await page.goto(`/sites/${siteId}/design/pages`);
  await publish(page);
  expect(errors).toEqual([]);
  expect(visitorErrors).toEqual([]);
});

test("Home, page not found and the password page are arranged (T-205g)", async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  const { siteId, origin } = await siteOf(page);
  const save = async (put: () => Promise<void>, name: string) => {
    await page.goto(`/sites/${siteId}/design/pages`);
    await page.getByRole("link", { name: `Arrange ${name}`, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
    await put();
    await page.getByRole("button", { name: "Save this page" }).click();
    await expect(page.getByText(/Saved in the draft/)).toBeVisible();
  };

  await save(async () => {
    // Recently added straight under the title, by the arrow.
    const up = page.getByRole("button", { name: "Move Recently added up" });
    await up.focus();
    while ((await order(page))[1] !== "Recently added") await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Recently added Locked" }).click();
    await page.getByRole("textbox", { name: "Wording" }).fill("Just in");
    await accessible(page, "Arranging Home");
    await page.screenshot({ path: join(shots, "arrange-home.png"), fullPage: true });
  }, "Home");
  await save(async () => {
    expect(await order(page)).toEqual([
      "Title",
      "Message",
      "Search box",
      "Sign-in link",
      "Link home",
    ]);
    await page.getByRole("button", { name: "Heading", exact: true }).click();
    await page.getByRole("textbox", { name: "Heading" }).fill("Still looking? Write to us");
  }, "Page not found");
  await save(async () => {
    // Words only here: no list of links to add.
    await expect(page.getByRole("button", { name: "Links", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Message Locked" }).click();
    await page.getByRole("textbox", { name: "Wording" }).fill("Closed until spring.");
    await page.getByRole("button", { name: "Save this page" }).click();
    await expect(page.getByText(/Keep \{site\} in the wording/).first()).toBeVisible();
    await page.getByRole("textbox", { name: "Wording" }).fill("{site} is closed until spring.");
  }, "Password");
  await page.goto(`/sites/${siteId}/design/pages`);
  await publish(page);

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const visitor = await context.newPage();
  await expect
    .poll(async () => {
      await visitor.goto(`${origin}/no-such-page`);
      return visitor.locator("main form.page-search").count();
    })
    .toBe(1);
  const top = async (selector: string) =>
    (await visitor.locator(selector).first().boundingBox())?.y ?? -1;
  for (const [size, width, height] of [
    ["", 1280, 900],
    ["-phone", 390, 844],
  ] as const) {
    await visitor.setViewportSize({ width, height });
    await visitor.goto(`${origin}/no-such-page`);
    await fits(visitor);
    await accessible(visitor, `Page not found${size}`);
    await visitor.screenshot({ path: join(shots, `not-found${size}.png`), fullPage: true });
    await visitor.goto(`${origin}/`);
    expect(await top("main .home-section")).toBeLessThan(await top("main .home-search"));
    await fits(visitor);
    await accessible(visitor, `Home, arranged${size}`);
    await visitor.screenshot({ path: join(shots, `home${size}.png`), fullPage: true });
  }
  await context.close();

  // Back as they were, for the tests after this one.
  for (const key of ["home", "not_found", "password"]) {
    await page.goto(`/sites/${siteId}/design/pages/${key}/parts`);
    await page.getByRole("button", { name: "Put it back as it was" }).click();
    await expect(page.getByText(/Saved in the draft/)).toBeVisible();
  }
  await page.goto(`/sites/${siteId}/design/pages`);
  await publish(page);
  expect(errors.filter((e) => !e.includes("422"))).toEqual([]);
});
