// A place's own point picked on a map (T-210i) in a real browser against the
// built admin and a throwaway database: a click and the keyboard fill in the
// place's latitude and longitude, how sure the point is is chosen beside the
// map, and saving the place keeps them; the same map is on a new place.
// Siteimprove Alfa's rules run with the map open, at desktop and at phone
// width. The map provider is answered here. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

const SHOTS = join("test-results", "place-point");
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe6e9" stroke="#b2bec3"/></svg>`;

test("pick a place's point on the map, say how sure it is, and save it", async ({ page }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.context().route("https://tile.openstreetmap.org/**", async (route) => {
    await route.fulfill({ contentType: "image/svg+xml", body: TILE });
  });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const plain = { required: false, repeatable: false, visibility: "public", inherited: false };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/pointed_place",
    {
      template: {
        key: "pointed_place",
        label: "Pointed place",
        appliesTo: ["place"],
        fields: [
          {
            ...plain,
            key: "location_certainty",
            label: "How sure the map position is",
            kind: "list",
            options: [
              { value: "exact", label: "Exact" },
              { value: "approximate", label: "Approximate" },
            ],
          },
        ],
      },
    },
    { "if-none-match": "*" },
  );
  const { record } = (await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "place",
      title: "Invented ferry landing",
      templateKey: "pointed_place",
      coordinates: { lat: 29.46, lng: -95.05 },
      fields: {},
    },
  })) as { record: { id: string } };

  await page.goto(`/sites/${siteId}/records/${record.id}`);
  const main = page.getByRole("main");
  await main
    .getByRole("button", { name: /Coordinates/ })
    .first()
    .click();
  await main.getByRole("button", { name: "Pick on a map" }).click();
  const map = main.getByRole("application", { name: "Map to pick the position on" });
  await expect(map.locator("img").first()).toBeVisible();
  const latitude = main.getByRole("textbox", { name: "Latitude" });
  const longitude = main.getByRole("textbox", { name: "Longitude" });
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 120, y: 100 } });
  await expect(latitude).not.toHaveValue("29.46");
  const clicked = await latitude.inputValue();
  await map.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(latitude).not.toHaveValue(clicked);
  await expect(main.getByText(/^Picked .* Save the record to keep it\.$/)).toBeVisible();
  await main.getByRole("button", { name: /How sure the map position is/ }).click();
  await page.getByRole("option", { name: "Exact" }).click();
  await accessible(page, "Place point");
  await page.screenshot({ path: join(SHOTS, "desktop.png") });

  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(async () => (await map.boundingBox())?.width ?? 999).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await accessible(page, "Place point on a phone");
  await map.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, "phone.png") });

  const lat = Number(await latitude.inputValue());
  const lng = Number(await longitude.inputValue());
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await expect
    .poll(async () => {
      const read = (await ask(page, siteId, "GET", `/api/records/${record.id}`, undefined)) as {
        record: { coordinates?: unknown; fields: unknown };
      };
      return [read.record.coordinates, read.record.fields];
    })
    .toEqual([{ lat, lng }, { location_certainty: "exact" }]);

  // A new place has the same map before it is saved.
  await page.goto(`/sites/${siteId}/records/new?kind=place`);
  await page.getByRole("button", { name: "Start cataloging" }).click();
  await main.getByRole("button", { name: "Pick on a map" }).click();
  await map.focus();
  await page.keyboard.press("Enter");
  await expect(latitude).not.toHaveValue("");
  expect(errors).toEqual([]);
});
