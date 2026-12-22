// Picking a record's position on a map (S-493b part 2, D-640) in a real
// browser against the built admin and a throwaway database: the admin's own
// policy lets the map provider's pictures through (and no other host's),
// they carry the admin's origin as their Referer, a click and the keyboard
// pick a point, and saving keeps it. The provider is answered here: nothing
// leaves the machine. Siteimprove Alfa's rules run with the map open, at
// desktop and at phone width.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, seed, signInRoot } from "./helpers";

/** One pale grey tile, so the pictures are real ones. */
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe6e9" stroke="#b2bec3"/></svg>`;

test("pick a record's position on the map and save it", async ({ page }) => {
  const { siteName, recordTitle } = seed();
  const errors = collectErrors(page);
  const referers: (string | undefined)[] = [];
  await page.context().route("https://tile.openstreetmap.org/**", async (route) => {
    referers.push(route.request().headers().referer);
    await route.fulfill({ contentType: "image/svg+xml", body: TILE });
  });
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  await page.getByRole("link", { name: recordTitle }).first().click();
  await page.getByRole("tab", { name: "Community" }).click();
  const panel = page.getByRole("region", { name: "Position on a map" });
  await expect(panel.getByText("No position yet.")).toBeVisible();
  expect(referers).toEqual([]);

  await panel.getByRole("button", { name: "Pick on a map" }).click();
  const map = panel.getByRole("application", { name: "Map to pick the position on" });
  await expect(map).toBeVisible();
  await expect
    .poll(() =>
      map
        .locator("img")
        .evaluateAll(
          (all) =>
            all.length > 0 && all.every((i) => i instanceof HTMLImageElement && i.naturalWidth > 0),
        ),
    )
    .toBe(true);
  const origin = new URL(page.url()).origin;
  expect(new Set(referers)).toEqual(new Set([`${origin}/`]));
  await expect(panel.getByRole("link", { name: "© OpenStreetMap contributors" })).toBeVisible();
  await accessible(page, "Position map");

  // Another host's picture is still refused by the page's policy.
  const refused = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const image = new Image();
        image.onload = () => {
          resolve(false);
        };
        image.onerror = () => {
          resolve(true);
        };
        image.src = "https://elsewhere.example.org/x.png";
      }),
  );
  expect(refused).toBe(true);
  expect(errors.splice(0).every((e) => e.includes("elsewhere.example.org"))).toBe(true);

  const latitude = panel.getByLabel(/^Latitude/);
  const longitude = panel.getByLabel(/^Longitude/);
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 120, y: 100 } });
  const clicked = await latitude.inputValue();
  expect(Number(clicked)).toBeGreaterThan(20);
  // The marker is where the click was.
  const box = await map.boundingBox();
  const marker = await panel.getByTestId("position-marker").boundingBox();
  if (box === null || marker === null) throw new Error("no map");
  expect(Math.abs(marker.x + marker.width / 2 - box.x - 120)).toBeLessThanOrEqual(3);
  expect(Math.abs(marker.y + marker.height / 2 - box.y - 100)).toBeLessThanOrEqual(3);

  // Dragging moves the map and picks nothing.
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 230, { steps: 4 });
  await page.mouse.up();
  expect(await latitude.inputValue()).toBe(clicked);
  const dragged = await panel.getByTestId("position-marker").boundingBox();
  expect(Math.abs((dragged?.x ?? 0) - marker.x - 60)).toBeLessThanOrEqual(2);

  // By keyboard: closer in, along, and the middle picked.
  await map.focus();
  await page.keyboard.press("+");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  expect(await latitude.inputValue()).not.toBe(clicked);
  await expect(panel.getByText(/^Picked .* Save the position to keep it\.$/)).toBeVisible();

  const shots = join("test-results", "position-map");
  mkdirSync(shots, { recursive: true });
  await panel.screenshot({ path: join(shots, "desktop.png") });
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(async () => (await map.boundingBox())?.width ?? 999).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await accessible(page, "Position map on a phone");
  await panel.screenshot({ path: join(shots, "phone.png") });

  const at = `At ${await latitude.inputValue()}, ${await longitude.inputValue()} (shown exactly).`;
  await panel.getByRole("button", { name: "Save the position" }).click();
  await expect(panel.getByText("Position saved.")).toBeVisible();
  await expect(panel.getByText(at)).toBeVisible();
  expect(errors).toEqual([]);
});
