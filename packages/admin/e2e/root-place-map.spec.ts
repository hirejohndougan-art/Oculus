// Picking a place's own point on a map (T-210i) in a real browser against the
// built admin and a throwaway database: a new place's form and a saved one's,
// by click and by keyboard, how sure the point is chosen beside it, and both
// saved with the record. The map's provider is answered here: nothing leaves
// the machine. Siteimprove Alfa's rules run with the map open, at desktop and
// at phone width. Every place is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openItems, seed, signInRoot } from "./helpers";

/** One pale tile with a street or two, so the pictures are real ones. */
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#eef1ea"/><path d="M0 90H256M150 0V256" stroke="#fff" stroke-width="12"/><path d="M0 220Q120 150 256 200" stroke="#a9cbe0" stroke-width="14" fill="none"/></svg>`;

test("pick a place's point on the map and save it with the place", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page
    .context()
    .route("https://tile.openstreetmap.org/**", (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: TILE }),
    );
  await signInRoot(page);
  await openItems(page, seed().siteName);
  const siteId = /\/sites\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  const common = { required: false, repeatable: false, visibility: "staff", inherited: false };
  for (const [key, label, fields] of [
    [
      "mapped_place",
      "Mapped place",
      [
        {
          ...common,
          key: "location_certainty",
          label: "How sure the map position is",
          kind: "list",
          options: [
            { value: "exact", label: "Exact: checked on a map, survey or marker" },
            { value: "approximate", label: "Approximate: an estimate" },
            { value: "area", label: "A town, street or area, not one spot" },
          ],
        },
      ],
    ],
    ["plain_place", "Plain place", [{ ...common, key: "story", label: "Story", kind: "text" }]],
  ] as const) {
    const template = { key, label, appliesTo: ["place"], fields };
    await ask(page, siteId, "PUT", `/api/templates/${key}`, { template }, { "if-none-match": "*" });
  }
  const shots = join("test-results", "place-map");
  mkdirSync(shots, { recursive: true });
  page.setDefaultTimeout(10_000);

  // A new place: the click fills the two fields, and Save keeps them.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/sites/${siteId}/records/new?kind=place`);
  await page.getByRole("button", { name: /Template$/ }).click();
  await page.getByRole("option", { name: "Mapped place" }).click();
  await page.getByRole("button", { name: "Start cataloging" }).click();
  await page.getByRole("textbox", { name: /^Title/ }).fill("Invented landing");
  await page.getByRole("button", { name: "Pick on a map" }).click();
  const map = page.getByRole("application", { name: "Map to pick the position on" });
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 120, y: 100 } });
  const latitude = page.getByRole("textbox", { name: /^Latitude/ });
  const longitude = page.getByRole("textbox", { name: /^Longitude/ });
  const clicked = await latitude.inputValue();
  expect(Number(clicked)).toBeGreaterThan(20);
  await expect(page.getByText(/^Picked .* Save the record to keep it\.$/)).toBeVisible();
  // Asked once, beside the point.
  const sure = page.getByRole("button", { name: /How sure the map position is/ });
  await expect(sure).toHaveCount(1);
  await sure.click();
  await page.getByRole("option", { name: /^Exact/ }).click();
  await accessible(page, "New place with its map");
  await page.screenshot({ path: join(shots, "new.png"), fullPage: true });
  await page.getByRole("button", { name: "Save as a draft" }).click();
  await expect(page).toHaveURL(/\/records\/[0-9a-f-]{36}/);
  const saved = page.getByRole("group", { name: "Coordinates" });
  await expect(saved.getByText(new RegExp(`^${clicked}, `))).toBeVisible();
  await expect(page.getByText("Exact: checked on a map, survey or marker")).toBeVisible();
  // The panel other records have is not here: the point is the place's own.
  await expect(page.getByRole("region", { name: "Position on a map" })).toHaveCount(0);

  // The saved place, by keyboard alone, at phone width.
  await page.getByRole("button", { name: "Edit Coordinates" }).click();
  await page.getByRole("button", { name: "Pick on a map" }).press("Enter");
  await map.focus();
  await page.keyboard.press("-");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(latitude).not.toHaveValue("");
  const moved = await longitude.inputValue();
  await accessible(page, "A place's point on the map");
  await page.screenshot({ path: join(shots, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(async () => (await map.boundingBox())?.width ?? 999).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  // The side menu slides away first.
  await page.waitForTimeout(600);
  await accessible(page, "A place's point on a phone");
  await page.screenshot({ path: join(shots, "phone.png"), fullPage: true });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(saved.getByText(new RegExp(`, ${moved}$`))).toBeVisible();

  // A form without the field says how the point is shown.
  const plain = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "place",
      title: "Invented ford",
      templateKey: "plain_place",
      coordinates: { lat: 29.46, lng: -95.05 },
      fields: {},
    },
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = String(plain.id ?? (plain.record as { id?: string } | undefined)?.id);
  await page.goto(`/sites/${siteId}/records/${id}`);
  await page.getByRole("button", { name: "Edit Coordinates" }).click();
  await expect(page.getByText(/^Public maps show this point as approximate/)).toBeVisible();
  await page.getByRole("button", { name: "Pick on a map" }).click();
  await expect(map).toBeVisible();
  await page.screenshot({ path: join(shots, "plain.png"), fullPage: true });
  expect(errors).toEqual([]);
});
