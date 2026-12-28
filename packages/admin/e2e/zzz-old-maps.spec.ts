// An old map laid over today's (T-215) in a real browser against the built
// server and a throwaway database: staff paste the annotation of an invented
// map, see what it covers and show it; visitors at phone and desktop width get
// the bent map over today's, fade it by keyboard, move it, and read what it
// covers; without scripts or WebGL the server's own drawing stays. Nothing but
// this site and the map provider is asked, and the picture only once until a
// visitor looks closer. The provider is answered here; every value is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { accessible, ask, collectErrors, openSeedSite, signInRoot } from "./helpers";

test.describe.configure({ timeout: 300_000 });
test.use({ actionTimeout: 20_000 });
const SHOTS = join("test-results", "old-maps");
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

/** The invented town: streets by longitude and latitude, and a bayou. */
const WEST = -95.07;
const EAST = -95.03;
const NORTH = 29.48;
const SOUTH = 29.445;
const mercator = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
const STREETS = {
  lngs: [-95.062, -95.056, -95.05, -95.044, -95.038],
  lats: [29.451, 29.457, 29.463, 29.469, 29.475],
};
const BAYOU = Array.from({ length: 30 }, (_, i) => ({
  lng: -95.075 + i * 0.0018,
  lat: 29.4595 + Math.sin(i / 2.4) * 0.0035,
}));

/** One tile of today's map: the same streets, in today's look. */
function tile(z: number, x: number, y: number): string {
  const scale = 256 * 2 ** z;
  const at = (lng: number, lat: number) =>
    [((lng + 180) / 360) * scale - x * 256, mercator(lat) * scale - y * 256] as const;
  const line = (points: readonly (readonly [number, number])[], style: string) =>
    `<polyline fill="none" ${style} points="${points.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")}"/>`;
  const road = `stroke="#ffffff" stroke-width="${String(Math.max(3, (z - 11) * 2.5))}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e8ece4"/>
${line(
  BAYOU.map((p) => at(p.lng, p.lat)),
  `stroke="#9cc4dc" stroke-width="${String(Math.max(4, (z - 11) * 4))}"`,
)}
${STREETS.lngs.map((lng) => line([at(lng, 29.4), at(lng, 29.52)], road)).join("")}
${STREETS.lats.map((lat) => line([at(-95.12, lat), at(-94.98, lat)], road)).join("")}</svg>`;
}
const tiles = (page: Page) =>
  page.context().route("https://tile.openstreetmap.org/**", async (route) => {
    const [, z, x, y] = /\/(\d+)\/(\d+)\/(\d+)\.png/.exec(route.request().url()) ?? [];
    await route.fulfill({
      contentType: "image/svg+xml",
      body: tile(Number(z), Number(x), Number(y)),
    });
  });

const WIDTH = 2400;
const HEIGHT = 2300;
/** The invented scan is turned a little and drawn a little crooked: where a point of the ground is on it. */
function onScan(lng: number, lat: number): [number, number] {
  const u = (lng - WEST) / (EAST - WEST);
  const v = (mercator(lat) - mercator(NORTH)) / (mercator(SOUTH) - mercator(NORTH));
  const x = 200 + u * 1900 + v * 90;
  const y = 170 + v * 1900 - u * 110 + 100;
  return [Math.round(x), Math.round(y)];
}

/** The scan, drawn by the browser: parchment, brown streets, a bayou, a title. */
const scan = (page: Page): Promise<string> =>
  page.evaluate(
    ({ width, height, lines, bayou, border }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const c = canvas.getContext("2d");
      if (c === null) throw new Error("No canvas.");
      const path = (points: number[][]) => {
        c.beginPath();
        points.forEach(([x = 0, y = 0], i) => {
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        });
        c.stroke();
      };
      c.fillStyle = "#cbb58a";
      c.fillRect(0, 0, width, height);
      c.fillStyle = "#ecdcb6";
      c.beginPath();
      border.forEach(([x = 0, y = 0]) => {
        c.lineTo(x, y);
      });
      c.fill();
      c.strokeStyle = "#4d3b22";
      c.lineWidth = 8;
      path([...border, border[0] ?? []]);
      c.strokeStyle = "#6f8f8a";
      c.lineWidth = 34;
      path(bayou);
      c.strokeStyle = "#5a4526";
      c.lineWidth = 9;
      for (const l of lines) path(l);
      c.fillStyle = "#4d3b22";
      c.font = "italic 92px serif";
      c.fillText("Map of the Invented Townsite", 480, 520);
      c.font = "60px serif";
      c.fillText("Surveyed 1893", 860, 610);
      c.font = "italic 54px serif";
      c.fillText("Invented Bayou", 1300, 1340);
      return canvas.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
    },
    {
      width: WIDTH,
      height: HEIGHT,
      lines: [
        ...STREETS.lngs.map((lng) => [onScan(lng, NORTH), onScan(lng, SOUTH)]),
        ...STREETS.lats.map((lat) => [onScan(WEST, lat), onScan(EAST, lat)]),
      ],
      bayou: BAYOU.filter((p) => p.lng > WEST && p.lng < EAST).map((p) => onScan(p.lng, p.lat)),
      border: [onScan(WEST, NORTH), onScan(EAST, NORTH), onScan(EAST, SOUTH), onScan(WEST, SOUTH)],
    },
  );

/** What the editor gives for it: matched street corners, in a copy half the size. */
const annotation = (address: string) => ({
  "@context": ["http://iiif.io/api/extension/georef/1/context.json"],
  id: "https://annotations.example/maps/invented",
  type: "Annotation",
  motivation: "georeferencing",
  target: {
    type: "SpecificResource",
    source: { id: address, type: "ImageService3", width: WIDTH / 2, height: HEIGHT / 2 },
    selector: {
      type: "SvgSelector",
      value: `<svg width="${String(WIDTH / 2)}" height="${String(HEIGHT / 2)}"><polygon points="${[
        onScan(WEST, NORTH),
        onScan(EAST, NORTH),
        onScan(EAST, SOUTH),
        onScan(WEST, SOUTH),
      ]
        .map(([x, y]) => `${String(x / 2)},${String(y / 2)}`)
        .join(" ")}" /></svg>`,
    },
  },
  body: {
    type: "FeatureCollection",
    transformation: { type: "polynomial", options: { order: 1 } },
    features: [0, 2, 4].flatMap((i) =>
      [0, 4].map((j) => {
        const lng = STREETS.lngs[i] ?? 0;
        const lat = STREETS.lats[j] ?? 0;
        return {
          type: "Feature",
          properties: { resourceCoords: onScan(lng, lat).map((n) => n / 2) },
          geometry: { type: "Point", coordinates: [lng, lat] },
        };
      }),
    ),
  },
});

const withoutFooterHeading = (page: Page) =>
  page.locator(".site-footer h3").evaluateAll((all) => {
    for (const h of all) h.remove();
  });
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("an old map is lined up, shown, and laid over today's", async ({ page, browser }) => {
  const errors = collectErrors(page);
  mkdirSync(SHOTS, { recursive: true });
  await tiles(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInRoot(page);
  await openSeedSite(page);
  const siteId = new URL(page.url()).pathname.split("/")[2] ?? "";
  const site = new URL(page.url()).origin.replace("localhost", "127.0.0.1");
  const once = { "if-none-match": "*" };
  const template = async (key: string, kind: string, fields: object[], entries: object[]) => {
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
    "old_map_scan",
    "digital_asset",
    [field("rights", "Rights", "rights", { required: true }), field("date", "Date", "date")],
    [
      { field: "rights", term: "rights" },
      { field: "date", term: "date" },
    ],
  );
  await template(
    "old_map_place",
    "place",
    [
      field("description", "Description", "long_text"),
      field("location_certainty", "Certainty", "list", {
        options: ["exact", "approximate", "area"].map((value) => ({ value, label: value })),
      }),
    ],
    [{ field: "description", term: "description" }],
  );
  for (const [title, lat, lng, certainty] of [
    ["Invented depot", 29.463, -95.05, "exact"],
    ["Invented ice house", 29.475, -95.0625, "approximate"],
    ["Invented far farm", 29.6, -95.2, "exact"],
  ] as const) {
    const { record } = (await ask(page, siteId, "POST", "/api/records", {
      record: {
        kind: "place",
        title,
        templateKey: "old_map_place",
        coordinates: { lat, lng },
        fields: { location_certainty: certainty },
      },
    })) as { record: { id: string } };
    const ifMatch = { "if-match": '"v1"' };
    await ask(page, siteId, "POST", `/api/records/${record.id}/publish`, {}, ifMatch);
  }
  const made = await ask(page, siteId, "POST", "/api/records", {
    record: {
      kind: "digital_asset",
      mediaType: "image/jpeg",
      title: "Map of the Invented Townsite",
      templateKey: "old_map_scan",
      fields: { rights: { uri: "http://rightsstatements.org/vocab/NoC-US/1.0/" }, date: "1893" },
    },
  });
  const id = (made.record as { id: string }).id;
  const sent = await ask(page, siteId, "POST", `/api/records/${id}/files`, await scan(page), {
    "if-match": '"v1"',
    "x-oculus-file-name": "invented-townsite.jpg",
    "x-oculus-file-type": "image/jpeg",
  });
  const fileId = (sent.file as { id: string }).id;
  await ask(
    page,
    siteId,
    "POST",
    `/api/records/${id}/publish`,
    {},
    { "if-match": `"v${String((sent.version as number | undefined) ?? 1)}"` },
  );
  const address = `${site}/records/${id}?oldmap=${fileId}`;

  // Off until staff set it up: no page, no list, no link.
  const early = await browser.newContext();
  const first = await early.newPage();
  expect((await first.goto(address))?.status()).toBe(404);
  expect((await first.goto(`${site}/places?view=oldmaps`))?.status()).toBe(404);
  await first.goto(`${site}/records/${id}`);
  await expect(first.locator(".old-map-link")).toHaveCount(0);
  await early.close();

  // Staff: something that isn't an annotation is refused in plain words, then the real one.
  await page.goto(`/sites/${siteId}/records/${id}?tab=files`);
  await page.getByRole("button", { name: "Open Old map over today's" }).click();
  const panel = page.getByRole("dialog", { name: "Old map over today's" });
  await expect(panel.getByLabel(/Give it this picture's address/)).toHaveValue(
    `${site}/records/${id}/files/${fileId}/iiif/info.json`,
  );
  const paste = panel.getByLabel("Georeference Annotation", { exact: true });
  await paste.fill("not an annotation");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    panel.getByText("This isn't a Georeference Annotation.", { exact: false }),
  ).toBeVisible();
  await paste.fill(
    JSON.stringify(annotation(`${site}/records/${id}/files/${fileId}/iiif`), null, 2),
  );
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    panel.getByText("It covers about 2.4 by 2.4 miles, from 6 matched points.", { exact: false }),
  ).toBeVisible();
  await expect(panel.getByText("Lined up, but not shown to visitors yet.")).toBeVisible();
  await page.screenshot({ path: join(SHOTS, "staff.png") });
  await panel.getByRole("button", { name: "Show to visitors" }).click();
  await expect(panel.getByRole("link", { name: "Open the page visitors see" })).toHaveAttribute(
    "href",
    address,
  );
  await accessible(page, "Old map over today's, for staff");

  for (const [size, width] of [
    ["phone", 375],
    ["desktop", 1280],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      hasTouch: size === "phone",
      deviceScaleFactor: 2,
    });
    const visitor = await context.newPage();
    await tiles(visitor);
    const said = collectErrors(visitor);
    const asked: string[] = [];
    visitor.on("request", (r) => asked.push(r.url()));

    await visitor.goto(`${site}/places?view=oldmaps`);
    await visitor.getByRole("link", { name: "Map of the Invented Townsite" }).click();
    await expect(visitor.getByText("The old map is laid over today's.")).toBeVisible({
      timeout: 60_000,
    });
    const map = visitor.getByRole("application", {
      name: "Map of the Invented Townsite, laid over today's map",
    });
    await expect(map).toBeVisible();
    await expect(visitor.locator("[data-still]")).toBeHidden();
    // One request for the whole picture; no part of it, no other service.
    const pictures = () => asked.filter((u) => u.includes("/iiif/"));
    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]).toMatch(/\/iiif\/full\/\d+,\d+\/0\/default\.jpg$/);
    expect(
      [...new Set(asked.map((u) => new URL(u).origin))].filter(
        (o) => o !== site && o !== "https://tile.openstreetmap.org",
      ),
    ).toEqual([]);
    expect(await fits(visitor), size).toBe(true);
    await visitor.waitForTimeout(800);
    await visitor.screenshot({ path: join(SHOTS, `map-${size}.png`), fullPage: true });

    // Bent to the right spot: only the old map showing, its corner streets are where
    // today's are, and nothing of it lies outside the area it covers.
    const fade = visitor.getByRole("slider", { name: "Fade between the maps" });
    await fade.focus();
    await visitor.keyboard.press("End");
    await visitor.waitForTimeout(500);
    const shot = (await map.screenshot({ scale: "css" })).toString("base64");
    const colors = await visitor.evaluate(
      async ({ shot, lng, lat }) => {
        const image = await createImageBitmap(
          await new Blob([Uint8Array.from(atob(shot), (c) => c.charCodeAt(0))])
            .arrayBuffer()
            .then((bytes) => new Blob([bytes], { type: "image/png" })),
        );
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const c = canvas.getContext("2d");
        if (c === null) throw new Error("No canvas.");
        c.drawImage(image, 0, 0);
        const facts = JSON.parse(
          document.querySelector("[data-old-map]")?.getAttribute("data-old-map") ?? "{}",
        ) as { bounds: [[number, number], [number, number]] };
        const y = (l: number) => Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360));
        const [[south, west], [north, east]] = facts.bounds;
        // The map is fitted to the bounds at a whole zoom, in the middle.
        const world = (z: number) => 256 * 2 ** z;
        const wide = (z: number) => ((east - west) / 360) * world(z);
        const tall = (z: number) => ((y(north) - y(south)) / (2 * Math.PI)) * world(z);
        let z = 20;
        while (wide(z) > image.width - 24 || tall(z) > image.height - 24) z -= 1;
        const at = (l: number, m: number) => [
          image.width / 2 + ((l - (west + east) / 2) / 360) * world(z),
          image.height / 2 + (((y(north) + y(south)) / 2 - y(m)) / (2 * Math.PI)) * world(z),
        ];
        const dark = (l: number, m: number) => {
          const [px = 0, py = 0] = at(l, m);
          const d = c.getImageData(Math.round(px) - 4, Math.round(py) - 4, 9, 9).data;
          let least = 255;
          for (let i = 0; i < d.length; i += 4) least = Math.min(least, d[i] ?? 255);
          return least;
        };
        return {
          corners: lng.flatMap((l) => lat.map((m) => dark(l, m))),
          between: dark(-95.059, 29.4755 - 0.0033),
          outside: dark(east + (east - west) * 0.03, (north + south) / 2 + 0.003),
        };
      },
      {
        shot,
        lng: [STREETS.lngs[0] ?? 0, STREETS.lngs[4] ?? 0],
        lat: [STREETS.lats[0] ?? 0, STREETS.lats[4] ?? 0],
      },
    );
    for (const corner of colors.corners) expect(corner, size).toBeLessThan(170);
    expect(colors.between, size).toBeGreaterThan(200);
    expect(colors.outside, size).toBeGreaterThan(200);

    // The words say what the picture shows.
    const covers = visitor.getByRole("region", { name: "What this map covers" });
    await expect(covers).toContainText("North is at the top of the sheet.");
    await expect(covers.getByRole("link", { name: "Invented depot" })).toBeVisible();
    await expect(covers).toContainText(/Upper left\s+Invented ice house \(approximate location\)/);
    await expect(covers).not.toContainText("Invented far farm");
    await withoutFooterHeading(visitor);
    await accessible(visitor, `An old map over today's (${size})`);

    // Fading and moving, by keyboard.
    await fade.focus();
    await visitor.keyboard.press("Home");
    await expect(fade).toHaveAttribute("aria-valuetext", "0% old map");
    await visitor.waitForTimeout(500);
    await visitor.screenshot({ path: join(SHOTS, `today-${size}.png`) });
    await visitor.keyboard.press("End");
    await expect(fade).toHaveAttribute("aria-valuetext", "100% old map");
    await map.focus();
    await visitor.keyboard.press("ArrowRight");
    for (let n = 0; n < 3; n++) {
      await visitor.keyboard.press("+");
      await visitor.waitForTimeout(500);
    }
    // Closer than the whole picture can show, its parts are asked for.
    await expect.poll(() => pictures().length).toBeGreaterThan(1);
    await visitor.screenshot({ path: join(SHOTS, `close-${size}.png`) });
    await visitor.getByRole("button", { name: "Show the whole old map" }).click();
    expect(said).toEqual([]);
    await context.close();
  }

  // Without scripts, or without WebGL, the server's own drawing and words stay.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const still = await plain.newPage();
  await tiles(still);
  await still.goto(address);
  await expect(still.locator("polygon.old-map-outline")).toBeVisible();
  await expect(still.getByRole("link", { name: "Invented depot" })).toBeVisible();
  await still.screenshot({ path: join(SHOTS, "without-scripts.png"), fullPage: true });
  await plain.close();
  const noGl = await browser.newContext();
  await noGl.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: never[]) {
      return (args[0] as string) === "webgl2" ? null : (real.apply(this, args) as never);
    } as typeof real;
  });
  const without = await noGl.newPage();
  await tiles(without);
  await without.goto(address);
  await expect(
    without.getByText("The old map can't be laid over today's in this browser.", { exact: false }),
  ).toBeVisible();
  await expect(without.locator("polygon.old-map-outline")).toBeVisible();
  await noGl.close();

  // Hidden again, it is gone.
  await page.bringToFront();
  await panel.getByRole("button", { name: "Hide from visitors" }).click();
  await expect(panel.getByText("Visitors no longer see this map over today's.")).toBeVisible();
  expect(
    (await page.context().request.get(address, { headers: { accept: "text/html" } })).status(),
  ).toBe(404);
  expect(errors).toEqual([]);
});
