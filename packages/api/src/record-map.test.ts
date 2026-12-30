// A records map (S-494, D-639): what it reads, filters, lists and draws.
// Every record, place and title is invented.
import { describe, expect, it } from "vitest";
import { DEFAULT_MAP_TILES } from "@oculus/core";
import {
  MAX_LINKED_CHECKS,
  RECORD_MAP_PAGE_SIZE,
  readRecordMap,
  recordMapAsk,
  recordMapHref,
  recordMapHtml,
  type MapRecordFacts,
  type RecordMapReads,
  type StoredMapPoint,
} from "./record-map.js";
import { liveMapAssets } from "./live-map.js";

const id = (n: number): string => `0b1c2d3e-4f5a-4b6c-8d7e-${n.toString(16).padStart(12, "0")}`;
const PLACE = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d";

function reads(
  points: readonly StoredMapPoint[],
  facts: Readonly<Record<string, MapRecordFacts>>,
  options: { readonly linking?: ReadonlySet<string>; readonly gone?: ReadonlySet<string> } = {},
): RecordMapReads & { readonly asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    points,
    facts: (ids) =>
      Promise.resolve(new Map(ids.flatMap((i) => (facts[i] ? [[i, facts[i]] as const] : [])))),
    record: (recordId, linksTo) => {
      asked.push(recordId);
      if (options.gone?.has(recordId) === true) return Promise.resolve(undefined);
      return Promise.resolve({
        title: `Invented <record> ${recordId.slice(-4)}`,
        links: linksTo !== undefined && options.linking?.has(recordId) === true,
      });
    },
  };
}

const near = (n: number): StoredMapPoint => ({
  id: id(n),
  lat: 29.46 + n * 0.001,
  lng: -95.05 - n * 0.001,
  precision: "exact",
});

describe("what a visitor asks for", () => {
  it("reads the type, decade and page, and ignores anything else", () => {
    expect(
      recordMapAsk({ "map-type": "Photograph", "map-decade": "1910", "map-page": "3" }),
    ).toEqual({ type: "Photograph", decade: 1910, page: 3 });
    expect(recordMapAsk({ "map-decade": "1912", "map-page": "0", "map-type": "" })).toEqual({
      page: 1,
    });
    expect(recordMapAsk({ "map-page": "-2", "map-decade": "<1910>" })).toEqual({ page: 1 });
    expect(recordMapAsk(undefined)).toEqual({ page: 1 });
  });

  it("writes links that keep the other filter and start again at page 1", () => {
    expect(recordMapHref("/where", { page: 1 })).toBe("/where");
    expect(recordMapHref("/where", { type: "A & B", decade: 1900, page: 2 })).toBe(
      "/where?map-type=A+%26+B&map-decade=1900&map-page=2",
    );
  });
});

describe("the type filter (S-1583)", () => {
  it("names a standard type in words, never by its web address", async () => {
    const type = "http://purl.org/dc/dcmitype/StillImage";
    const view = await readRecordMap(reads([near(1)], { [id(1)]: { type } }), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    const out = String(recordMapHtml(view, { index: 0, address: "/where", language: "en" }));
    expect(out).toContain(">Still image</a>");
    expect(out).not.toContain(`>${type}<`);
    // The address still says which.
    expect(out).toContain(`map-type=${encodeURIComponent(type)}`);
  });
});

describe("reading a records map", () => {
  it("leaves out points taken from a linked place unless the map uses them", async () => {
    const points = [near(1), { ...near(2), placeId: PLACE }];
    const off = await readRecordMap(reads(points, {}, { linking: new Set([id(2)]) }), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    expect(off.total).toBe(1);
    expect(off.list.map((e) => e.id)).toEqual([id(1)]);
    const on = await readRecordMap(reads(points, {}, { linking: new Set([id(2)]) }), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: true,
      ask: { page: 1 },
    });
    expect(on.total).toBe(2);
  });

  it("shows a linked place's point only when the record's public output links to it", async () => {
    const points = [
      { ...near(1), placeId: PLACE },
      { ...near(2), placeId: PLACE },
    ];
    const view = await readRecordMap(reads(points, {}, { linking: new Set([id(2)]) }), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: true,
      ask: { page: 1 },
    });
    expect(view.list.map((e) => e.id)).toEqual([id(2)]);
  });

  it("checks at most so many linked records a visit and says some weren't", async () => {
    const points = Array.from({ length: MAX_LINKED_CHECKS + 5 }, (_, i) => ({
      ...near(i + 1),
      placeId: PLACE,
    }));
    const r = reads(points, {}, { linking: new Set(points.map((p) => p.id)) });
    const view = await readRecordMap(r, {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: true,
      ask: { page: 1 },
    });
    expect(view.total).toBe(MAX_LINKED_CHECKS);
    expect(view.unchecked).toBe(true);
    // The checks gave the titles: none read twice.
    expect(new Set(r.asked).size).toBe(r.asked.length);
  });

  it("filters by type and decade, offering only what the points have", async () => {
    const points = [near(1), near(2), near(3)];
    const facts = {
      [id(1)]: { type: "Photograph", year: 1912, sortTitle: "b" },
      [id(2)]: { type: "Text", year: 1935, sortTitle: "a" },
      [id(3)]: { sortTitle: "c" },
    };
    const all = await readRecordMap(reads(points, facts), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    expect(all.types).toEqual(["Photograph", "Text"]);
    expect(all.decades).toEqual([1910, 1930]);
    // By the index's title.
    expect(all.list.map((e) => e.id)).toEqual([id(2), id(1), id(3)]);
    const photos = await readRecordMap(reads(points, facts), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { type: "Photograph", page: 1 },
    });
    expect(photos.list.map((e) => e.id)).toEqual([id(1)]);
    const thirties = await readRecordMap(reads(points, facts), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { decade: 1930, page: 1 },
    });
    expect(thirties.list).toEqual([
      { id: id(2), title: expect.stringContaining("Invented") as string, year: 1935 },
    ]);
    // A type the map doesn't offer is ignored, never an empty map.
    const unknown = await readRecordMap(reads(points, facts), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { type: "Sound", decade: 1800, page: 1 },
    });
    expect(unknown.total).toBe(3);
    expect(unknown.ask).toEqual({ page: 1 });
  });

  it("lists a page at a time, reading titles only for that page", async () => {
    const points = Array.from({ length: RECORD_MAP_PAGE_SIZE + 3 }, (_, i) => near(i + 1));
    const r = reads(points, {});
    const second = await readRecordMap(r, {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 2 },
    });
    expect(second.pages).toBe(2);
    expect(second.list.length).toBe(3);
    expect(r.asked.length).toBe(3);
    const past = await readRecordMap(reads(points, {}), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 9 },
    });
    expect(past.page).toBe(2);
  });

  it("leaves a record no longer public out of the list", async () => {
    const view = await readRecordMap(reads([near(1), near(2)], {}, { gone: new Set([id(1)]) }), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    expect(view.list.map((e) => e.id)).toEqual([id(2)]);
  });

  it("draws no map without a provider, only the list", async () => {
    const view = await readRecordMap(reads([near(1)], {}), {
      tiles: null,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    expect(view.layout).toBeUndefined();
    const body = recordMapHtml(view, { index: 0, address: "/where" }).toString();
    expect(body).not.toContain("<svg");
    expect(body).toContain(`href="/records/${id(1)}"`);
  });
});

describe("drawing a records map", () => {
  it("draws pins, clusters, filters as links and the list, every word escaped", async () => {
    const points = [
      { id: id(1), lat: 29.46, lng: -95.05, precision: "exact" as const },
      { id: id(2), lat: 29.4601, lng: -95.0501, precision: "exact" as const },
      { id: id(3), lat: 40.7, lng: -74.0, precision: "blurred" as const },
    ];
    const facts = {
      [id(1)]: { type: "Photo <graph>", year: 1912 },
      [id(2)]: { type: "Text", year: 1915 },
    };
    const view = await readRecordMap(reads(points, facts), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    const body = recordMapHtml(view, {
      heading: "Around <town>",
      index: 0,
      address: "/where",
    }).toString();
    expect(body).toContain('<h2 id="records-map-1">Around &lt;town&gt;</h2>');
    expect(body).toMatch(/<image\s+href="https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png"/);
    // The two close together are one cluster linking to the list; the far one its own pin.
    expect(body).toContain('<a href="#records-map-1-list"');
    expect(body).toContain("2 records here: see the list");
    expect(body).toMatch(new RegExp(`<a href="/records/${id(3)}"\\s*><title>`));
    expect(body).toContain('href="/where?map-type=Photo+%3Cgraph%3E"');
    expect(body).toContain("Photo &lt;graph&gt;");
    expect(body).toContain('href="/where?map-decade=1910"');
    expect(body).toContain("1910s");
    expect(body).toContain('<strong aria-current="true">All types</strong>');
    expect(body).toContain("3 records on the map.");
    expect(body).toContain("Invented &lt;record&gt;");
    expect(body).toContain("© OpenStreetMap contributors");
    // The map that moves, where the build made its script (S-3121): this site's own, no other.
    expect(body.match(/<script/g) ?? []).toHaveLength(liveMapAssets() === null ? 0 : 1);
    expect(
      body.replace(/<script src="\/site\/live-map\.js\?v=[0-9a-f]{16}" defer>/, ""),
    ).not.toContain("<script");
    // Every record on it, by its position, with the titles the page read and no other.
    expect(view.records.map((r) => r.id).sort()).toEqual([id(1), id(2), id(3)]);
  });

  it("says which positions are estimates, on the pin and in the list (T-210b)", async () => {
    const points = [
      { id: id(1), lat: 29.46, lng: -95.05, precision: "exact" as const },
      { id: id(2), lat: 35.1, lng: -90.0, precision: "exact" as const, approximate: true as const },
      { id: id(3), lat: 40.7, lng: -74.0, precision: "blurred" as const },
    ];
    const view = await readRecordMap(reads(points, {}), {
      tiles: DEFAULT_MAP_TILES,
      linkedPlaces: false,
      ask: { page: 1 },
    });
    expect(view.list.map((e) => [e.id, e.approximate === true])).toEqual([
      [id(1), false],
      [id(2), true],
      [id(3), true],
    ]);
    const body = recordMapHtml(view, { index: 0, address: "/where" }).toString();
    expect(body.match(/class="pin pin-approximate"/g)).toHaveLength(2);
    expect(body.match(/\(approximate location\)<\/title/g)).toHaveLength(2);
    expect(body.match(/<span class="muted"\s*>\(approximate location\)<\/span\s*>/g)).toHaveLength(
      2,
    );
  });
});
