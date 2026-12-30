// An item's photos beside its fields (S-2780) and turning one in the viewer
// (S-2790), in a real browser: the photo stays in view while the fields are
// typed, what was typed is kept, a turn is tried and then saved, the public
// page shows it that way, and a visitor turns it only to look; with
// Siteimprove Alfa's rules, at desktop and phone width. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, scene, seed, signInRoot } from "./helpers";

const field = (key: string, label: string, kind: string) => ({
  key,
  label,
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
});

test("an item's photos beside its fields, turned, saved and looked at", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const keys = ["rights", "creator", "date", "description"];
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/photo_item",
    {
      template: {
        key: "photo_item",
        label: "Photo item",
        appliesTo: ["object", "digital_asset"],
        fields: [
          field("rights", "Rights statement", "rights"),
          field("creator", "Creator", "text"),
          field("date", "Date", "date"),
          field("description", "Description", "long_text"),
          ...["place", "maker", "size", "material", "marks", "story"].map((k) =>
            field(`more_${k}`, `Invented ${k}`, "text"),
          ),
        ],
      },
    },
    { "if-none-match": "*" },
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/photo_item/dublin-core",
    { mapping: { template: "photo_item", entries: keys.map((k) => ({ field: k, term: k })) } },
    { "if-none-match": "*" },
  );
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (record: object) =>
    ((await ask(page, siteId, "POST", "/api/records", { record })).record as { id: string }).id;
  const item = await make({
    kind: "object",
    title: "A family harvesting strawberries",
    templateKey: "photo_item",
    fields: {
      rights,
      date: "1909",
      creator: "Marsh, Ada",
      description: "An invented family picks strawberries in an open field.",
      ...Object.fromEntries(
        ["place", "maker", "size", "material", "marks", "story"].map((k) => [
          `more_${k}`,
          `An invented ${k}`,
        ]),
      ),
    },
  });
  const publish = (id: string, version: number) =>
    ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/publish`,
      {},
      {
        "if-match": `"v${String(version)}"`,
      },
    );
  for (const [n, x, sky] of [
    [1, 20, "#b9cfdc"],
    [2, 60, "#d9c7a8"],
    [3, 40, "#cfd8c2"],
  ] as const) {
    const scan = await make({
      kind: "digital_asset",
      mediaType: "image/png",
      title: `Strawberry field ${String(n)}`,
      templateKey: "photo_item",
      represents: item,
      fields: { rights },
    });
    const sent = await ask(
      page,
      siteId,
      "POST",
      `/api/records/${scan}/files`,
      (await scene(browser, 1200, 900, x, sky)).toString("base64"),
      {
        "if-match": '"v1"',
        "x-oculus-file-name": `field-${String(n)}.png`,
        "x-oculus-file-type": "image/png",
      },
    );
    await publish(scan, (sent.version as number | undefined) ?? 1);
  }
  await publish(item, 1);

  const shots = join("test-results", "item-photos");
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/sites/${siteId}/records/${item}`);
  const photos = page.getByRole("region", { name: "Its pictures" });
  await expect(photos.getByText("1 of 3")).toBeVisible();
  const loaded = () =>
    photos
      .locator("img")
      .evaluateAll((all) => all.map((i) => (i as HTMLImageElement).naturalWidth > 0));
  await expect.poll(loaded).toEqual([true, true, true, true]);
  // The left third, the fields beside it.
  const left = await photos.boundingBox();
  const tabs = await page.getByRole("tablist").boundingBox();
  expect(left?.width ?? 999).toBeLessThan(340);
  expect(tabs?.x ?? 0).toBeGreaterThan((left?.x ?? 0) + (left?.width ?? 0));
  // Every fact under the photo in full, however many (S-3520): it was cut off at 260 px.
  const facts = page.getByRole("list", { name: "Key facts" });
  await expect(facts.getByRole("listitem").nth(4)).toBeAttached();
  await expect
    .poll(() => facts.evaluate((list) => list.scrollHeight - list.clientHeight))
    .toBeLessThanOrEqual(0);
  // Hidden from the public with one press, said on the photo, and shown again (S-3530).
  await photos.getByRole("button", { name: "Hide from the public" }).click();
  await expect(photos.getByText("Hidden", { exact: true }).first()).toBeVisible();
  await expect(photos.getByRole("button", { name: "Show to the public" })).toBeEnabled();
  await accessible(page, "Item with a hidden photo");
  await page.screenshot({ path: join(shots, "hidden.png") });
  await photos.getByRole("button", { name: "Show to the public" }).click();
  await expect(photos.getByRole("button", { name: "Hide from the public" })).toBeEnabled();
  await accessible(page, "Item with photos");
  await page.screenshot({ path: join(shots, "item.png") });

  // Typed, then the photo opened: what was typed is still there, and the photo in view.
  await page.getByRole("button", { name: "Edit Title" }).click();
  await page.getByRole("textbox", { name: /^Title/ }).fill("A family picking strawberries");
  await page.mouse.move(900, 600);
  await page.mouse.wheel(0, 500);
  await expect(photos.getByRole("button", { name: /^Open Strawberry field 1/ })).toBeInViewport();
  await photos.getByRole("button", { name: /^Open Strawberry field 1/ }).click();
  const viewer = page.getByRole("dialog", { name: "Strawberry field 1" });
  await expect(viewer.getByRole("button", { name: "Save" })).toBeDisabled();
  await viewer.getByRole("button", { name: "Turn right" }).click();
  const hand = viewer.getByRole("slider", { name: "Turn by hand" });
  await hand.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByText("1 degree", { exact: true })).toBeVisible();
  await expect(viewer.locator("svg[role=img]")).toBeVisible();
  await accessible(page, "Turning a photo", { modal: true });
  await page.screenshot({ path: join(shots, "turning.png") });
  await viewer.getByRole("button", { name: "Save" }).click();
  await expect(viewer.getByText("Saved. It shows this way everywhere now.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue(
    "A family picking strawberries",
  );
  // Its small copy was asked for again, and stands upright now.
  await expect
    .poll(() =>
      photos
        .getByRole("button", { name: /^Open Strawberry field 1/ })
        .locator("img")
        .evaluate(
          (i) => (i as HTMLImageElement).naturalHeight > (i as HTMLImageElement).naturalWidth,
        ),
    )
    .toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await accessible(page, "Item with photos, phone");
  await page.screenshot({ path: join(shots, "item-phone.png"), fullPage: true });

  // The public page shows it as saved; a visitor turns it only to look.
  const origin = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const visitor = await context.newPage();
  const wrong = collectErrors(visitor);
  const written: string[] = [];
  visitor.on("request", (r) => {
    if (r.method() !== "GET" && !r.url().includes("/site/visit")) written.push(r.url());
  });
  await visitor.goto(`${origin}/records/${item}`);
  const first = visitor.locator("#item-image-1 .zoom-picture");
  const shape = await first.boundingBox();
  expect(shape?.height ?? 0).toBeGreaterThan(shape?.width ?? 0);
  await visitor.locator("#item-image-1").getByRole("button", { name: "Zoom" }).click();
  const larger = visitor.getByRole("dialog", { name: "Larger picture" });
  await larger.getByRole("button", { name: "Turn left" }).click();
  await larger.getByRole("button", { name: "Flip" }).click();
  const tilt = larger.getByRole("slider", { name: /^Turn by hand/ });
  await tilt.focus();
  for (let n = 0; n < 12; n += 1) await visitor.keyboard.press("ArrowRight");
  await expect(larger.getByText("12 degrees")).toBeVisible();
  await expect(larger.getByText("Nothing is saved.")).toBeVisible();
  await expect(larger.getByRole("button", { name: "Save" })).toHaveCount(0);
  await accessible(visitor, "Public viewer, turned");
  await visitor.screenshot({ path: join(shots, "public.png") });
  // Whole, wherever it is turned: no corner of it past the dark stage.
  const fits = await visitor.evaluate(() => {
    const stage = document.querySelector(".overlay-stage")?.getBoundingClientRect();
    const seen = (
      document.querySelector(".zoom-overlay .zoom-under") ??
      document.querySelector(".zoom-overlay .overlay-plain image")
    )?.getBoundingClientRect();
    if (stage === undefined || seen === undefined) return "nothing shown";
    return seen.left >= stage.left - 1 &&
      seen.right <= stage.right + 1 &&
      seen.top >= stage.top - 1 &&
      seen.bottom <= stage.bottom + 1
      ? "whole"
      : JSON.stringify([stage, seen]);
  });
  expect(fits).toBe("whole");
  await larger.getByRole("button", { name: "Restore" }).click();
  await expect(larger.getByText("0 degrees")).toBeVisible();
  await visitor.setViewportSize({ width: 390, height: 844 });
  // The photo is whole again in the smaller window, and Next is in reach.
  await expect(larger.getByText("100%", { exact: true })).toBeVisible();
  await expect(larger.getByRole("button", { name: "Next image" })).toBeInViewport({ ratio: 1 });
  // Only the viewer: the page under it can't be reached, but Alfa measures its links too.
  const under = (hidden: boolean) =>
    visitor.evaluate((off) => {
      for (const e of document.querySelectorAll<HTMLElement>("body > :not(dialog)")) {
        e.style.visibility = off ? "hidden" : "";
      }
    }, hidden);
  await under(true);
  await accessible(visitor, "Public viewer, phone", { modal: true });
  await under(false);
  await visitor.screenshot({ path: join(shots, "public-phone.png") });
  // Its next photo comes up as it is kept.
  await larger.getByRole("button", { name: "Turn right" }).click();
  await larger.getByRole("button", { name: "Next image" }).click();
  await expect(larger.getByText("Image 2 of 3")).toBeVisible();
  await expect(larger.locator(".zoom-turn")).not.toHaveAttribute("style", /matrix/);
  expect(written).toEqual([]);
  expect(wrong).toEqual([]);
  await context.close();
  expect(errors).toEqual([]);
});
