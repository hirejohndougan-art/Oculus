// The full map (S-3120) in a real browser against the built server and a
// throwaway database: at phone and desktop width a visitor zooms in to a group
// of pins, opens one with its pictures, finds a place by name, keeps to items
// or places, and does it all by keyboard; the map by year keeps its place as
// the year changes; without scripts the server's own drawing and list stay.
// The map provider is answered here. Every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

test.describe.configure({ timeout: 240_000 });
const SHOTS = join("test-results", "full-map");
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e8ece4"/><path d="M0 128H256M128 0V256" stroke="#fff" stroke-width="10"/><path d="M0 40Q128 90 256 40" stroke="#9cc4dc" stroke-width="8" fill="none"/></svg>`;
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
const tiles = (page: Page) =>
  page.context().route("https://tile.openstreetmap.org/**", async (route) => {
    await route.fulfill({ contentType: "image/svg+xml", body: TILE });
  });
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** The seed's footer starts with a smaller heading, which skips a level on a page with none of its own. */
const withoutFooterHeading = (page: Page) =>
  page.locator(".site-footer h3").evaluateAll((all) => {
    for (const h of all) h.remove();
  });
/** An invented photo: a sky, the ground and a building. */
const drawing = (page: Page, color: string) =>
  page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const c = canvas.getContext("2d");
    if (c === null) throw new Error("No canvas.");
    c.fillStyle = "#d9cfb8";
    c.fillRect(0, 0, 800, 600);
    c.fillStyle = "#8d7f63";
    c.fillRect(0, 430, 800, 170);
    c.fillStyle = fill;
    c.fillRect(220, 220, 360, 230);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1] ?? "";
  }, color);

test("the full map: zoom, pins, pictures and finding a place", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const template = async (
    key: string,
    kind: string,
    fields: readonly object[],
    entries: readonly object[],
  ) => {
    const once = { "if-none-match": "*" };
    await ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}`,
      { template: { key, label: key, appliesTo: [kind], fields } },
      once,
    );
    await ask(
      page,
      siteId,
      "PUT",
      `/api/templates/${key}/dublin-core`,
      { mapping: { template: key, entries } },
      once,
    );
  };
  await template(
    "map_place",
    "place",
    [
      field("description", "Description", "long_text"),
      field("opened", "Opened", "date"),
      field("closed", "Closed", "date"),
      field("location_certainty", "Certainty", "list", {
        options: ["exact", "approximate"].map((value) => ({ value, label: value })),
      }),
    ],
    [{ field: "description", term: "description" }],
  );
  await template(
    "map_photo",
    "digital_asset",
    [
      field("rights", "Rights", "rights"),
      field("place_link", "Place", "record_link", { recordKinds: ["place"] }),
    ],
    [
      { field: "rights", term: "rights" },
      { field: "place_link", term: "spatial" },
    ],
  );
  const publish = (id: string, version: number) =>
    ask(
      page,
      siteId,
      "POST",
      `/api/records/${id}/publish`,
      {},
      { "if-match": `"v${String(version)}"` },
    );
  const place = async (title: string, lat: number, lng: number, fields: object) => {
    const { record } = (await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "place",
        title,
        templateKey: "map_place",
        coordinates: { lat, lng },
        fields,
      },
    })) as { record: { id: string } };
    await publish(record.id, 1);
    return record.id;
  };
  /** Takes a record off the public site, whatever its version is now. */
  const withdraw = async (id: string) => {
    const { version } = await ask(page, siteId, "GET", `/api/records/${id}`, undefined);
    const tag = { "if-match": `"v${String(version)}"` };
    await ask(page, siteId, "POST", `/api/records/${id}/withdraw`, {}, tag);
  };
  const photo = async (title: string, color: string, fields: object) => {
    const { record } = (await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "digital_asset",
        mediaType: "image/jpeg",
        title,
        templateKey: "map_photo",
        fields: { rights: { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" }, ...fields },
      },
    })) as { record: { id: string } };
    const sent = await ask(
      page,
      siteId,
      "POST",
      `/api/records/${record.id}/files`,
      await drawing(page, color),
      {
        "if-match": '"v1"',
        "x-oculus-file-name": "invented.jpg",
        "x-oculus-file-type": "image/jpeg",
      },
    );
    await publish(record.id, (sent.version as number | undefined) ?? 1);
    return record.id;
  };
  // What earlier tests left on the public map is set aside meanwhile, so the counts are this test's.
  const before = await page.context().request.get(`${site}/map`, {
    headers: { accept: "text/html" },
  });
  expect(before.status()).toBe(200);
  const others = [
    ...new Set(
      [...(await before.text()).matchAll(/\/records\/([0-9a-f-]{36})/g)].map((m) => m[1] ?? ""),
    ),
  ];
  for (const id of others) await withdraw(id);

  const exact = { location_certainty: "exact" };
  const depot = await place("Invented depot", 29.46, -95.05, { ...exact, opened: "1902" });
  const cafe = await place("Invented corner cafe", 29.4603, -95.0503, {
    ...exact,
    opened: "1922",
    closed: "1948",
  });
  const mill = await place("Invented rope mill", 29.4605, -95.0497, {
    opened: "1910",
    closed: "1930",
  });
  const far = await place("Invented far farm", 29.52, -95.12, exact);
  const there = { place_link: { recordId: depot, label: "Invented depot" } };
  const photos = [
    await photo("Crowd at the invented depot", "#7a3b2e", there),
    await photo("The invented depot in winter", "#4a5b6e", there),
    await photo("The depot's invented baggage cart", "#5e6e3a", there),
  ];
  for (let n = 1; n <= 12; n++)
    photos.push(await photo(`Invented view ${String(n)}`, "#446688", there));
  await ask(page, siteId, "PUT", `/api/sites/${siteId}/design/pages`, {
    pages: [
      {
        id: "7c1e0f00-0000-4000-8000-000000000311",
        title: "Everything on a map",
        address: "/exhibits/invented-map",
        blocks: [{ type: "recordmap", heading: "The invented collection", linkedPlaces: true }],
      },
      {
        id: "7c1e0f00-0000-4000-8000-000000000312",
        title: "More of the map",
        address: "/exhibits/invented-map/more",
        blocks: [{ type: "text", paragraphs: ["More."] }],
      },
    ],
    exhibits: [
      {
        id: "7c1e0f00-0000-4000-8000-000000000318",
        title: "An invented map",
        coverPageId: "7c1e0f00-0000-4000-8000-000000000311",
        pageIds: ["7c1e0f00-0000-4000-8000-000000000312"],
      },
    ],
    versions: {
      "7c1e0f00-0000-4000-8000-000000000311": 0,
      "7c1e0f00-0000-4000-8000-000000000312": 0,
      "7c1e0f00-0000-4000-8000-000000000318": 0,
    },
  });
  await page.goto(`/sites/${siteId}/design/exhibits/7c1e0f00-0000-4000-8000-000000000318/publish`);
  await page.getByRole("button", { name: "Publish the exhibit" }).click();
  await expect(page.getByText("Published. Visitors see the exhibit as it is here.")).toBeVisible();

  for (const [size, width] of [
    ["phone", 375],
    ["desktop", 1280],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      hasTouch: size === "phone",
    });
    const visitor = await context.newPage();
    await tiles(visitor);
    const said = collectErrors(visitor);
    await visitor.goto(`${site}/map`);
    const map = visitor.getByRole("application", { name: "Map of our places and items" });
    await expect(map).toBeVisible();
    await expect(visitor.locator("svg.map")).toBeHidden();
    await expect(visitor.getByText("On the map: 4")).toBeVisible();
    const box = await map.boundingBox();
    if (box === null) throw new Error("No map.");
    // The full width of the window, and most of its height.
    expect(box.width, size).toBeGreaterThan(width - 60);
    expect(box.height, size).toBeGreaterThan(500);
    expect(await fits(visitor), size).toBe(true);
    await withoutFooterHeading(visitor);
    await accessible(visitor, `The full map (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `whole-${size}.png`) });

    // Three close together are one pin, which zooms in to them.
    const group = map.getByRole("button", { name: "3 here: zoom in" });
    await group.click();
    const pin = map.getByRole("button", { name: "Invented depot, opened 1902" });
    await expect(pin).toBeVisible();
    await expect(group).toHaveCount(0);
    await expect(
      map.getByRole("button", { name: /^Invented rope mill.*approximate location/ }),
    ).toBeVisible();
    await pin.click();
    const bubble = map.locator(".leaflet-popup");
    await expect(bubble.getByRole("link", { name: "Invented depot", exact: true })).toHaveAttribute(
      "href",
      new RegExp(`/records/${depot}$`),
    );
    await expect(bubble.locator("img").first()).toBeVisible();
    await expect(bubble.locator("img")).toHaveCount(12);
    await visitor.waitForTimeout(600);
    await accessible(visitor, `A pin's bubble (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `pin-${size}.png`) });
    await bubble.getByRole("button", { name: "Close" }).click();
    await expect(bubble).toHaveCount(0);

    // Closer and farther by their buttons.
    await map.getByRole("button", { name: "Zoom out" }).click();
    await map.getByRole("button", { name: "Zoom in" }).click();

    // By name: the map and the list keep to it.
    const find = visitor.getByRole("searchbox", { name: "Find on the map" });
    await find.fill("farm");
    await expect(visitor.getByText("On the map: 1")).toBeVisible();
    await expect(map.getByRole("button", { name: "Invented far farm" })).toBeVisible();
    await expect(
      visitor.locator("#full-map-list").getByRole("link", { name: "Invented depot" }),
    ).toBeHidden();
    // By keyboard: the pin, its bubble, and back.
    const farm = map.getByRole("button", { name: "Invented far farm" });
    await farm.focus();
    await visitor.keyboard.press("Enter");
    await expect(
      bubble.getByRole("link", { name: "Invented far farm", exact: true }),
    ).toBeFocused();
    await expect(bubble.getByText("No pictures from here yet.")).toBeVisible();
    await visitor.keyboard.press("Escape");
    await expect(bubble).toHaveCount(0);
    await expect(farm).toBeFocused();
    await find.fill("");
    await expect(visitor.getByText("On the map: 4")).toBeVisible();

    // The map by year: the slider changes the pins, not where the visitor was.
    await visitor.goto(`${site}/places?view=map&year=1925`);
    const years = visitor.getByRole("application", { name: "Places by year" });
    await expect(years).toBeVisible();
    await expect(years.locator(".live-pin")).not.toHaveCount(0);
    await visitor.getByRole("slider", { name: "Slide to a year" }).focus();
    await visitor.keyboard.press("Home");
    await expect(visitor).toHaveURL(/year=1902$/);
    await expect(years.locator(".live-pin")).toHaveCount(1);
    await expect(years.getByRole("button", { name: /^Invented depot/ })).toBeVisible();
    await accessible(visitor, `The map by year that moves (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `year-${size}.png`) });

    // A place's own small map leads to the full one.
    await visitor.goto(`${site}/records/${depot}`);
    await expect(visitor.getByRole("application", { name: "On the map" })).toBeVisible();
    await visitor.getByRole("link", { name: "Open the full map" }).click();
    await expect(visitor).toHaveURL(/\/map$/);

    // A records map (S-3121): the fifteen photos at one spot, a few at a time.
    await visitor.goto(`${site}/exhibits/invented-map`);
    const all = visitor.getByRole("application", { name: "The invented collection" });
    const spot = all.getByRole("button", { name: "15 at this spot: see the list" });
    await spot.focus();
    await visitor.keyboard.press("Enter");
    const cards = all.locator(".leaflet-popup .home-cards li");
    await expect(cards).toHaveCount(12);
    await visitor.waitForTimeout(400);
    await accessible(visitor, `A records map's bubble (${size})`);
    await visitor.screenshot({ path: join(SHOTS, `records-${size}.png`) });
    await all.getByRole("button", { name: "Show more (3 left)" }).click();
    await expect(cards).toHaveCount(15);
    expect(await fits(visitor), `records, ${size}`).toBe(true);
    expect(said).toEqual([]);
    await context.close();
  }

  // Two places far from the rest (S-3380): the map opens on the rest, close
  // enough to tell the farm from the town, and the far ones are a press away.
  const away = [
    await place("Invented harbor abroad", 41.01, 28.97, exact),
    await place("Invented farm abroad", -34.9, 138.57, exact),
  ];
  for (const [size, width] of [
    ["phone", 375],
    ["desktop", 1280],
  ] as const) {
    const context = await browser.newContext({ viewport: { width, height: 850 } });
    const visitor = await context.newPage();
    await tiles(visitor);
    await visitor.goto(`${site}/map`);
    const map = visitor.getByRole("application", { name: "Map of our places and items" });
    await expect(visitor.getByText("On the map: 6")).toBeVisible();
    /** Whether the map shows a pin; the map may be taller than the window. */
    const onMap = (pin: Locator, yes: boolean) =>
      expect
        .poll(async () => {
          const [frame, box] = [await map.boundingBox(), await pin.boundingBox()];
          if (frame === null || box === null) return false;
          const [x, y] = [box.x + box.width / 2 - frame.x, box.y + box.height / 2 - frame.y];
          return x > 0 && y > 0 && x < frame.width && y < frame.height;
        })
        .toBe(yes);
    const farm = map.getByRole("button", { name: "Invented far farm" });
    const town = map.getByRole("button", { name: "3 here: zoom in" });
    const abroad = map.getByRole("button", { name: "Invented harbor abroad" });
    await onMap(farm, true);
    await onMap(town, true);
    await onMap(abroad, false);
    await visitor.screenshot({ path: join(SHOTS, `opening-${size}.png`) });
    // The whole map has them all: the four at home are one pin then.
    await visitor.getByRole("button", { name: "Show the whole map" }).click();
    await onMap(map.getByRole("button", { name: "4 here: zoom in" }), true);
    await onMap(abroad, true);
    // Found by name, wherever it is; with the name gone, back to where the map opened.
    const find = visitor.getByRole("searchbox", { name: "Find on the map" });
    await find.fill("harbor");
    await expect(visitor.getByText("On the map: 1")).toBeVisible();
    await onMap(abroad, true);
    await find.fill("");
    await onMap(farm, true);
    await onMap(abroad, false);
    await context.close();
  }
  for (const id of away) await withdraw(id);

  // Without scripts: the server's drawing, its list, and what is at a pin.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const reader = await plain.newPage();
  await tiles(reader);
  await reader.goto(`${site}/map`);
  await expect(reader.locator("svg.map")).toBeVisible();
  await expect(reader.locator("[data-live-frame]")).toBeHidden();
  await reader.goto(`${site}/map?at=${depot}`);
  await expect(reader.locator("[data-at-pin] img").first()).toBeVisible();
  await plain.close();
  expect(errors).toEqual([]);

  // Taken off again, so the tests after this one find the public site's places as they were.
  for (const id of [...photos, depot, cafe, mill, far]) await withdraw(id);
  for (const id of others) {
    const { version } = await ask(page, siteId, "GET", `/api/records/${id}`, undefined);
    await publish(id, version as number);
  }
});
