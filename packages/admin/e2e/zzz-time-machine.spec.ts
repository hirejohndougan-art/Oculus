// Place pages, the map by year and a tour (T-211 to T-214) in a real browser
// against the built admin and a throwaway database: staff draw a tour's route
// on its own map, by mouse and by keyboard; visitors at phone and desktop
// width slide through the years, see what is near a place, and see where they
// are on a tour only after a tap, with nothing sent. The map provider is
// answered here. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  ask,
  collectErrors,
  openSeedSite,
  savedInBuilder,
  signInRoot,
} from "./helpers";

test.describe.configure({ timeout: 240_000 });
const SHOTS = join("test-results", "time-machine");
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dfe6e9" stroke="#b2bec3"/></svg>`;
const WIDTHS = [
  ["phone", 375],
  ["desktop", 1280],
] as const;
const uuid = (n: number) => `7c1e0f00-0000-4000-8000-00000000021${String(n)}`;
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
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tiles = (page: Page) =>
  page.context().route("https://tile.openstreetmap.org/**", async (route) => {
    await route.fulfill({ contentType: "image/svg+xml", body: TILE });
  });
/** The seed's footer starts with a smaller heading, which skips a level on a page with none of its own. */
const withoutFooterHeading = (page: Page) =>
  page.locator(".site-footer h3").evaluateAll((all) => {
    for (const h of all) h.remove();
  });

test("places through the years, and a tour with a drawn route", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await tiles(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const once = { "if-none-match": "*" };
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/timed_place",
    {
      template: {
        key: "timed_place",
        label: "Timed place",
        appliesTo: ["place"],
        fields: [
          field("description", "Description", "long_text"),
          field("part_of", "Located in", "record_link", { recordKinds: ["place"] }),
          field("opened", "Opened", "date"),
          field("closed", "Closed", "date"),
          field("location_certainty", "Certainty", "list", {
            options: ["exact", "approximate", "area"].map((value) => ({ value, label: value })),
          }),
        ],
      },
    },
    once,
  );
  await ask(
    page,
    siteId,
    "PUT",
    "/api/templates/timed_place/dublin-core",
    {
      mapping: {
        template: "timed_place",
        entries: [
          { field: "description", term: "description" },
          { field: "part_of", term: "isPartOf" },
        ],
      },
    },
    once,
  );
  const make = async (title: string, lat: number, lng: number, fields: object) => {
    const { record } = (await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "place",
        title,
        templateKey: "timed_place",
        coordinates: { lat, lng },
        fields,
      },
    })) as { record: { id: string } };
    await ask(
      page,
      siteId,
      "POST",
      `/api/records/${record.id}/publish`,
      {},
      { "if-match": '"v1"' },
    );
    return record.id;
  };
  const quarter = await make("Invented Old Quarter", 29.4605, -95.0495, {
    location_certainty: "area",
  });
  const cafe = await make("Invented corner cafe", 29.46, -95.05, {
    part_of: { recordId: quarter, label: "Invented Old Quarter" },
    opened: "1922",
    closed: "1948",
    location_certainty: "exact",
  });
  const mill = await make("Invented rope mill", 29.462, -95.052, {
    opened: "1910",
    closed: "1930",
  });
  const hall = await make("Invented dance hall", 29.463, -95.049, { location_certainty: "exact" });

  const at = "/exhibits/invented-walk";
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: uuid(1),
        title: "An invented walk",
        address: at,
        blocks: [],
        blueprint: {
          v: 1,
          elements: [
            {
              ...{ id: "tourbox", elType: "container", settings: {} },
              elements: [
                {
                  ...{ id: "tourmap", elType: "widget", widgetType: "places-map" },
                  settings: {
                    heading: "The stops",
                    tour: "walking",
                    places: [cafe, mill, hall].map((recordId, n) => ({
                      _id: `stop${String(n)}`,
                      place: { link: { type: "record", recordId } },
                    })),
                  },
                },
              ],
            },
          ],
        },
      },
      {
        id: uuid(2),
        title: "More of the walk",
        address: `${at}/more`,
        blocks: [{ type: "text", paragraphs: ["More."] }],
      },
    ],
    exhibits: [
      { id: uuid(8), title: "An invented walk", coverPageId: uuid(1), pageIds: [uuid(2)] },
    ],
    versions: { [uuid(1)]: 0, [uuid(2)]: 0, [uuid(8)]: 0 },
  });

  // Staff draw the route where visitors will see it.
  await page.goto(`/sites/${siteId}/design/exhibits/${uuid(8)}/pages`);
  await page.getByRole("link", { name: "Edit An invented walk" }).click();
  const canvas = page.frameLocator("iframe.bpb-frame");
  await canvas.locator(".tour-stops").click();
  const editor = page.locator("#bpb-editor");
  await expect(editor.getByText("No line yet.", { exact: false })).toBeVisible();
  await editor.getByRole("button", { name: "Draw the route" }).click();
  const drawing = page.getByRole("dialog", { name: "Draw the route" });
  const map = drawing.getByRole("application", { name: "Map to draw the route on" });
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  if (box === null) throw new Error("No map.");
  await map.click({ position: { x: box.width * 0.4, y: box.height * 0.7 } });
  await map.click({ position: { x: box.width * 0.3, y: box.height * 0.4 } });
  await expect(drawing.getByText("Point 2 added.")).toBeVisible();
  await map.focus();
  for (const key of ["ArrowRight", "ArrowUp", "Enter"]) await page.keyboard.press(key);
  await expect(drawing.getByText("Point 3 added.")).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(drawing.getByText("2 points left.")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.screenshot({ path: join(SHOTS, "drawing.png") });
  await drawing.getByRole("button", { name: "Use this route" }).click();
  await expect(editor.getByText("3 points drawn.")).toBeVisible();
  await expect(canvas.locator("polyline.route")).toHaveCount(1);
  await savedInBuilder(page);
  await page.goto(`/sites/${siteId}/design/exhibits/${uuid(8)}/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();

  for (const [size, width] of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      hasTouch: size === "phone",
      geolocation: { latitude: 29.4601, longitude: -95.0501 },
    });
    const visitor = await context.newPage();
    await tiles(visitor);
    const said = collectErrors(visitor);

    await visitor.goto(`${site}/records/${cafe}`);
    await expect(visitor.getByRole("heading", { name: "Nearby", exact: true })).toBeVisible();
    // Where it is stands with its dates, linked to the larger place (T-210j).
    const facts = visitor.locator(".place-facts");
    await expect(facts.getByText("Located in")).toBeVisible();
    await expect(facts.getByRole("link", { name: "Invented Old Quarter" })).toHaveAttribute(
      "href",
      new RegExp(`/records/${quarter}$`),
    );
    await expect(visitor.locator(".place-nearby")).toContainText("Invented rope mill");
    await expect(visitor.locator(".place-map .leaflet-tile").first()).toBeVisible();
    expect(await fits(visitor), `place, ${size}`).toBe(true);
    await withoutFooterHeading(visitor);
    await accessible(visitor, `A place's page (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `place-${size}.png`), fullPage: true });

    // The slider shows a year without leaving the page; by keyboard here.
    await visitor.goto(`${site}/places?view=map`);
    const slider = visitor.getByRole("slider", { name: "Slide to a year" });
    await slider.focus();
    await visitor.keyboard.press("Home");
    await expect(visitor.getByRole("spinbutton", { name: "Year" })).toHaveValue("1910");
    const list = visitor.locator("#year-map-list");
    await expect(visitor.locator("[data-year-said]")).toContainText("1910: 1 there");
    // Show doesn't load the page again (S-3630).
    await visitor.evaluate(() => {
      document.body.dataset.same = "yes";
    });
    await visitor.getByRole("spinbutton", { name: "Year" }).fill("1925");
    await visitor.getByRole("button", { name: "Show", exact: true }).click();
    await expect(visitor).toHaveURL(/view=map&year=1925$/);
    await expect(list.getByRole("heading", { name: "There in 1925" })).toBeVisible();
    await expect(list.getByRole("heading", { name: "Dates not known" })).toBeVisible();
    await expect(visitor.locator("body")).toHaveAttribute("data-same", "yes");
    await slider.focus();
    for (let n = 0; n < 10; n++) await visitor.keyboard.press("ArrowRight");
    await expect(visitor).toHaveURL(/year=1935$/);
    await expect(list).not.toContainText("Invented rope mill");
    await expect(list).toContainText("Invented dance hall");
    expect(await fits(visitor), `years, ${size}`).toBe(true);
    await withoutFooterHeading(visitor);
    await accessible(visitor, `The map by year (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `years-${size}.png`), fullPage: true });

    await visitor.goto(`${site}${at}`);
    const me = visitor.getByRole("button", { name: "Show where I am" });
    await expect(me).toBeVisible();
    await expect(visitor.locator(".live-me")).toHaveCount(0);
    await expect(
      visitor.getByRole("link", { name: /^Directions to Invented corner cafe/ }),
    ).toBeVisible();
    expect(await fits(visitor), `tour, ${size}`).toBe(true);
    await withoutFooterHeading(visitor);
    await accessible(visitor, `A tour (${size})`);
    // Its map moves (S-3121): every stop keeps its number, and says the way there.
    const walk = visitor.getByRole("application", { name: "The stops" });
    await expect(walk.getByRole("button", { name: /^[123]\. / })).toHaveCount(3);
    await expect(walk.locator("path.live-route")).toHaveCount(1);
    await walk.getByRole("button", { name: "Zoom in" }).click();
    await visitor.waitForTimeout(500);
    await walk.getByRole("button", { name: /^1\. Invented corner cafe/ }).focus();
    await visitor.keyboard.press("Enter");
    await expect(
      walk.locator(".leaflet-popup").getByRole("link", { name: /^Directions to/ }),
    ).toBeVisible();
    await visitor.waitForTimeout(400);
    await visitor.screenshot({ path: join(SHOTS, `tour-stop-${size}.png`) });
    await visitor.keyboard.press("Escape");
    await expect(walk.locator(".leaflet-popup")).toHaveCount(0);
    // Refused, the tour still works.
    await me.click();
    await expect(
      visitor.getByText("Your phone didn't say where you are.", { exact: false }),
    ).toBeVisible();
    await context.grantPermissions(["geolocation"]);
    const sent: string[] = [];
    visitor.on("request", (r) => sent.push(r.url()));
    await me.click();
    await expect(visitor.locator(".live-me")).toHaveCount(1);
    await expect(
      visitor.getByText("The nearest stop is Invented corner cafe, about 50 ft (10 m) away."),
    ).toBeVisible();
    await visitor.screenshot({ path: join(SHOTS, `tour-${size}.png`), fullPage: true });
    await visitor.getByRole("button", { name: "Stop showing where I am" }).click();
    await expect(visitor.locator(".live-me")).toHaveCount(0);
    expect(sent).toEqual([]);
    expect(said).toEqual([]);
    await context.close();
  }
  expect(errors).toEqual([]);
});
