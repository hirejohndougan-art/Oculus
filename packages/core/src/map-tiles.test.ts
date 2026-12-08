// Map tiles (T-086b1, D-179): the provider setting's checks, and laying
// places out on a fixed-size map of tiles. Every place here is invented or
// a well-known public landmark's rough position.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAP_TILES,
  MAP_HEIGHT,
  MAP_MAX_ZOOM,
  MAP_WIDTH,
  TILE_SIZE,
  mapLayout,
  tileOrigin,
  tileUrl,
  validateMapTiles,
} from "./map-tiles.js";
import { newRecordId } from "./record-id.js";
import { validateSitePages } from "./site-pages.js";
import { mapTilesOf, validateSystemSettings } from "./system-settings.js";

const codes = (input: unknown) => {
  const result = validateMapTiles(input);
  return result.ok ? [] : result.issues.map((i) => i.code);
};
const provider = (extra: Record<string, unknown> = {}) => ({
  template: "https://tiles.example.org/{z}/{x}/{y}.png?key=public",
  attribution: "© Invented Maps",
  maxZoom: 18,
  ...extra,
});

describe("the map tile provider", () => {
  it("accepts an https template with each placeholder once, and none (null)", () => {
    expect(validateMapTiles(provider())).toEqual({ ok: true, value: provider() });
    expect(validateMapTiles(null)).toEqual({ ok: true, value: null });
    expect(validateMapTiles(DEFAULT_MAP_TILES).ok).toBe(true);
    expect(tileOrigin(DEFAULT_MAP_TILES)).toBe("https://tile.openstreetmap.org");
    expect(tileUrl(DEFAULT_MAP_TILES, 3, 1, 2)).toBe("https://tile.openstreetmap.org/3/1/2.png");
    // A port, and an address with a number for a host, are fine (S-399).
    for (const template of [
      "https://tiles.example.org:8443/{z}/{x}/{y}.png",
      "https://192.0.2.10/tiles/{z}/{x}/{y}.png",
      "https://tiles.example.org/?z={z}&x={x}&y={y}",
    ]) {
      expect([template, validateMapTiles(provider({ template })).ok]).toEqual([template, true]);
    }
  });

  it("refuses http, other hosts' tricks, missing or doubled placeholders and bad credits", () => {
    for (const template of [
      "http://tiles.example.org/{z}/{x}/{y}.png",
      "https://tiles.example.org/{z}/{x}.png",
      "https://tiles.example.org/{z}/{x}/{y}/{y}.png",
      "https://tiles.example.org/{z}/{x}/{y}.png{s}",
      "https://user:pw@tiles.example.org/{z}/{x}/{y}.png",
      "javascript:alert(1)//{z}{x}{y}",
      "https://tiles.example.org/{z}/{x}/{y}.png\n",
      "https://{z}.example.org/{x}/{y}.png ",
      // S-399: placeholders only in the path, and an origin a page may name.
      "https://{z}.example.org/{x}/{y}.png",
      "https://tiles{z}.example.org/{x}/{y}.png",
      "https://tiles.example.org:8{z}/{x}/{y}.png",
      "https://[::1]/{z}/{x}/{y}.png",
      "https://[2001:db8::1]:8443/{z}/{x}/{y}.png",
      "https://Tiles.Example.org/{z}/{x}/{y}.png",
      "https://tiles.example.org:443/{z}/{x}/{y}.png",
      "https://tiles.example.org.{z}/{x}/{y}.png",
    ]) {
      expect([template, codes(provider({ template }))]).toEqual([template, ["invalid_template"]]);
    }
    expect(codes(provider({ attribution: "" }))).toEqual(["invalid_attribution"]);
    expect(codes(provider({ attribution: "x‮" }))).toEqual(["invalid_attribution"]);
    expect(codes(provider({ attributionUrl: "http://example.org" }))).toEqual(["invalid_url"]);
    expect(codes(provider({ maxZoom: 23 }))).toEqual(["invalid_zoom"]);
    expect(codes(provider({ apiSecret: "x" }))).toEqual(["unknown_setting"]);
  });

  it("is an optional system setting: left out, OpenStreetMap; null, no maps", () => {
    const base = { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 };
    const plain = validateSystemSettings(base);
    expect(plain.ok && mapTilesOf(plain.value)).toEqual(DEFAULT_MAP_TILES);
    expect(plain.ok && Object.keys(plain.value)).toEqual([
      "sessionIdleMinutes",
      "sessionAbsoluteMinutes",
    ]);
    const off = validateSystemSettings({ ...base, mapTiles: null });
    expect(off.ok && mapTilesOf(off.value)).toBe(null);
    const own = validateSystemSettings({ ...base, mapTiles: provider() });
    expect(own.ok && mapTilesOf(own.value)).toEqual(provider());
    const bad = validateSystemSettings({ ...base, mapTiles: provider({ template: "x" }) });
    expect(bad.ok ? [] : bad.issues.map((i) => i.path.join("."))).toEqual(["mapTiles.template"]);
  });

  it("reads stored settings with a template from before the origin rule; maps refuse it (S-399)", () => {
    const base = { sessionIdleMinutes: 30, sessionAbsoluteMinutes: 720 };
    for (const template of [
      "https://[::1]/{z}/{x}/{y}.png",
      "https://{z}.example.org/{x}/{y}.png",
      "https://Tiles.Example.org/{z}/{x}/{y}.png",
    ]) {
      // The whole row still reads (its sign-in rules with it)...
      expect([
        template,
        validateSystemSettings({ ...base, mapTiles: provider({ template }) }).ok,
      ]).toEqual([template, true]);
      // ...and the map pages draw no map from it.
      expect([template, validateMapTiles(provider({ template })).ok]).toEqual([template, false]);
    }
  });
});

describe("laying places out on a map", () => {
  it("zooms as close as every place fits with a margin, and covers the map with tiles", () => {
    // Two invented places about a kilometre apart.
    const layout = mapLayout(
      [
        { lat: 29.46, lng: -95.05 },
        { lat: 29.465, lng: -95.04 },
      ],
      19,
    );
    expect(layout).toBeDefined();
    if (layout === undefined) return;
    expect(layout.zoom).toBeGreaterThanOrEqual(12);
    expect(layout.zoom).toBeLessThanOrEqual(MAP_MAX_ZOOM);
    for (const p of layout.points) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left).toBeLessThanOrEqual(MAP_WIDTH);
      expect(p.top).toBeGreaterThanOrEqual(0);
      expect(p.top).toBeLessThanOrEqual(MAP_HEIGHT);
    }
    // Every pixel of the map is under a tile.
    const covered = (x: number, y: number) =>
      layout.tiles.some(
        (t) => x >= t.left && x < t.left + TILE_SIZE && y >= t.top && y < t.top + TILE_SIZE,
      );
    for (const [x, y] of [
      [0, 0],
      [MAP_WIDTH - 1, 0],
      [0, MAP_HEIGHT - 1],
      [MAP_WIDTH - 1, MAP_HEIGHT - 1],
      [MAP_WIDTH / 2, MAP_HEIGHT / 2],
    ] as const) {
      expect(covered(x, y)).toBe(true);
    }
    expect(layout.tiles.length).toBeLessThanOrEqual(20);
  });

  it("keeps one place at the closest zoom allowed, and the provider's maximum below it", () => {
    expect(mapLayout([{ lat: 51.5, lng: -0.12 }], 19)?.zoom).toBe(MAP_MAX_ZOOM);
    expect(mapLayout([{ lat: 51.5, lng: -0.12 }], 10)?.zoom).toBe(10);
  });

  it("zooms out to fit places far apart, never giving a tile outside the world", () => {
    const layout = mapLayout(
      [
        { lat: 60, lng: -120 },
        { lat: -40, lng: 150 },
      ],
      19,
    );
    expect(layout?.zoom).toBeLessThanOrEqual(1);
    for (const t of layout?.tiles ?? []) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(2 ** t.z);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(2 ** t.z);
    }
  });

  it("refuses no places, too many, and points off the map", () => {
    expect(mapLayout([], 19)).toBeUndefined();
    expect(mapLayout([{ lat: 89, lng: 0 }], 19)).toBeUndefined();
    expect(mapLayout([{ lat: 0, lng: 181 }], 19)).toBeUndefined();
    expect(mapLayout([{ lat: Number.NaN, lng: 0 }], 19)).toBeUndefined();
    expect(
      mapLayout(
        Array.from({ length: 51 }, () => ({ lat: 0, lng: 0 })),
        19,
      ),
    ).toBeUndefined();
  });
});

describe("the map block", () => {
  const page = (blocks: unknown[]) => ({
    pages: [{ id: newRecordId(), title: "Where", address: "/where-we-are", blocks }],
  });
  const result = (blocks: unknown[]) => validateSitePages(page(blocks));

  it("holds 1 to 50 places, each once, and names them among the pages' records", () => {
    const [a, b] = [newRecordId(), newRecordId()];
    const ok = result([
      { type: "map", heading: "Where", places: [{ recordId: a }, { recordId: b }] },
    ]);
    expect(ok.ok && ok.value.pages[0]?.blocks[0]).toEqual({
      type: "map",
      heading: "Where",
      places: [{ recordId: a }, { recordId: b }],
    });
    const codesOf = (blocks: unknown[]) => {
      const r = result(blocks);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codesOf([{ type: "map", places: [] }])).toEqual(["invalid_places"]);
    expect(codesOf([{ type: "map", places: [{ recordId: a }, { recordId: a }] }])).toEqual([
      "duplicate_record",
    ]);
    expect(codesOf([{ type: "map", places: [{ recordId: a, lat: 1 }] }])).toEqual(["unknown_key"]);
  });
});
