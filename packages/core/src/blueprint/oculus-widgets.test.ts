// Oculus's own widgets as the blocks they stand for (T-200d). Every name is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_FILMSTRIP_ITEMS,
  MAX_GRID_ITEMS,
  MAX_MAP_PLACES,
  MAX_RANDOM_ITEMS,
  MAX_RECENT_ITEMS,
  RANDOM_KINDS,
  pageBlocks,
  validateSitePages,
  type SitePage,
} from "../site-pages.js";
import { checkDesignAccessibility } from "../site-accessibility.js";
import { ICONS } from "./art.js";
import { BLOCK_LIMITS, OCULUS_WIDGETS, settingBlock, videoOf } from "./oculus-widgets.js";
import type { Settings } from "./types.js";

const id = (n: number) => `1a2b3c4d-0000-4000-8000-${String(n).padStart(12, "0")}`;
const to = (n: number) => ({ link: { type: "record", recordId: id(n) } });

const pageWith = (widgetType: string, settings: Settings): SitePage =>
  ({
    id: id(99),
    title: "Visit",
    address: "/visit",
    blocks: [],
    blueprint: {
      v: 1,
      elements: [
        {
          id: "s1",
          elType: "container",
          settings: {},
          elements: [{ id: "w1", elType: "widget", widgetType, settings }],
        },
      ],
    },
  }) as unknown as SitePage;
const block = (name: string, settings: Settings = {}) => {
  const checked = validateSitePages({ pages: [pageWith(name, settings)] });
  expect(checked.ok ? [] : checked.issues, name).toEqual([]);
  return pageBlocks(pageWith(name, settings));
};

const ALL: readonly (readonly [string, Settings, object])[] = [
  [
    "places-map",
    { heading: "Where", places: [{ _id: "a", place: to(1) }] },
    { type: "map", heading: "Where", places: [{ recordId: id(1) }] },
  ],
  [
    "places-map",
    { places: [{ _id: "a", place: to(1) }], tour: "walking", route: "1,1;1,2" },
    {
      type: "map",
      places: [{ recordId: id(1) }],
      tour: { by: "walking", route: "1,1;1,2" },
    },
  ],
  ["records-map", { linked_places: "yes" }, { type: "recordmap", linkedPlaces: true }],
  [
    "collection-items",
    { collection: to(2), count: 8 },
    { type: "items", recordId: id(2), count: 8 },
  ],
  ["collection-outline", { collection: to(2) }, { type: "tree", recordId: id(2) }],
  [
    "filmstrip",
    { frames: [{ _id: "a", record: to(3) }] },
    { type: "filmstrip", frames: [{ recordId: id(3) }] },
  ],
  ["random-items", { count: 4, kind: "agent" }, { type: "random", count: 4, kind: "agent" }],
  [
    "featured-record",
    { record: to(4), alt: "A lamp", caption: "Lit" },
    { type: "featured", recordId: id(4), description: "A lamp", caption: "Lit" },
  ],
  [
    "postcard",
    { record: to(4), alt: "A pier", message: "Wish you were here" },
    { type: "postcard", recordId: id(4), description: "A pier", message: "Wish you were here" },
  ],
  ["browse-facets", { heading: "Look" }, { type: "facets", heading: "Look" }],
  ["arrivals-board", {}, { type: "departures", count: 6 }],
  [
    "recording",
    { record: to(6), heading: "Hear her" },
    { type: "recordfiles", recordId: id(6), show: "play", heading: "Hear her" },
  ],
  ["file-download", { record: to(6) }, { type: "recordfiles", recordId: id(6), show: "download" }],
  ["visiting-details", { institution: to(5) }, { type: "institution", recordId: id(5) }],
];

describe("Oculus's own widgets (T-200d)", () => {
  it.each(ALL)(
    "%s is the block it stands for, one the simple editor would take",
    (name, s, made) => {
      expect(block(name, s)).toEqual([made]);
      const old = { id: id(98), title: "Old", address: "/old", blocks: [made] };
      expect(validateSitePages({ pages: [old] }).ok).toBe(true);
    },
  );

  it("shows nothing until a record is chosen, and never a link that isn't one", () => {
    for (const name of [
      "places-map",
      "filmstrip",
      "collection-items",
      "collection-outline",
      "featured-record",
      "postcard",
      "visiting-details",
      "recording",
      "file-download",
    ])
      expect(block(name), name).toEqual([]);
    const away = { link: { type: "url", url: "https://example.org/" } };
    expect(block("collection-items", { collection: away })).toEqual([]);
    expect(
      block("filmstrip", {
        frames: [away, to(1), to(1)].map((record, i) => ({ _id: `f${String(i)}`, record })),
      }),
    ).toEqual([{ type: "filmstrip", frames: [{ recordId: id(1) }] }]);
  });

  it("plays a video from any address YouTube and Vimeo give out, and from nowhere else", () => {
    const tube = { provider: "youtube", videoId: "dQw4w9WgXcQ" };
    for (const address of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s",
      "https://m.youtube.com/watch?app=x&v=dQw4w9WgXcQ",
      "youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ])
      expect(videoOf(address), address).toEqual(tube);
    for (const address of ["https://vimeo.com/123456", "https://player.vimeo.com/video/123456?h=1"])
      expect(videoOf(address), address).toEqual({ provider: "vimeo", videoId: "123456" });
    for (const address of [
      "",
      "a flood",
      "https://example.org/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.example.org/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/@museum",
      "javascript:alert(1)",
      'https://youtu.be/"><script>',
    ])
      expect(videoOf(address), address).toBeUndefined();
    const s = { address: "https://youtu.be/dQw4w9WgXcQ", title: "The flood", transcript: to(1) };
    expect(block("video", s)).toEqual([
      { type: "video", ...tube, title: "The flood", transcript: to(1).link },
    ]);
    // A player without a name can't be told from another.
    expect(block("video", { address: s.address })).toEqual([]);
  });

  it("keeps to each block's own limits", () => {
    expect(BLOCK_LIMITS).toEqual({
      places: MAX_MAP_PLACES,
      frames: MAX_FILMSTRIP_ITEMS,
      grid: MAX_GRID_ITEMS,
      random: MAX_RANDOM_ITEMS,
      recent: MAX_RECENT_ITEMS,
    });
    const frames = Array.from({ length: 20 }, (_, i) => ({ _id: `f${String(i)}`, record: to(i) }));
    expect(block("filmstrip", { frames })).toMatchObject([
      {
        frames: frames
          .slice(0, MAX_FILMSTRIP_ITEMS)
          .map((f) => ({ recordId: f.record.link.recordId })),
      },
    ]);
    const kinds = settingBlock("random-items")?.controls.find((c) => c.name === "kind")?.options;
    expect(Object.keys(kinds ?? {})).toEqual(["", ...RANDOM_KINDS]);
  });

  it("has an icon for each", () => {
    for (const [name, info] of Object.entries(OCULUS_WIDGETS))
      expect(Object.hasOwn(ICONS, info.icon), name).toBe(true);
  });

  it("asks for no description where the record's title is said", () => {
    const found = checkDesignAccessibility({
      menus: { main: [], footer: [] },
      pages: { pages: [pageWith("featured-record", { record: to(4) })] },
      headerFooter: { header: { blocks: [] }, footer: { blocks: [] } },
    });
    expect(found).toEqual([]);
  });
});
