// The switch-over (T-131u, D-247): every simple-editor page becomes a
// builder page that draws the same. The public host draws a builder page's
// widgets with the very function that draws a simple page's blocks, in
// reading order, so the same blocks in the same order are the same page.
import { describe, expect, it } from "vitest";
import { newNodeId } from "./builder-layout.js";
import { newRecordId } from "./record-id.js";
import {
  MAX_PAGE_PICTURES,
  PAGE_BLOCK_TYPES,
  pageBlocks,
  switchedSitePages,
  validateSitePages,
  type SitePageBlock,
} from "./site-pages.js";

const makeId = (taken: ReadonlySet<string>) => newNodeId(Math.random, taken);
const record = newRecordId();
const media = newRecordId();
const other = newRecordId();
const global = newRecordId();

/** One block of every kind a simple page holds. */
const EVERY_BLOCK: Record<(typeof PAGE_BLOCK_TYPES)[number], SitePageBlock> = {
  heading: { type: "heading", level: 2, text: "Our history" },
  text: { type: "text", paragraphs: ["Founded by volunteers.", "Open on Saturdays."] },
  image: { type: "image", recordId: record, description: "A brass lantern", caption: "c. 1900" },
  media: { type: "media", mediaId: media, description: "A harbour banner" },
  links: {
    type: "links",
    items: [
      { label: "Search", link: { type: "search", query: "maps" } },
      { label: "The lantern", link: { type: "record", recordId: record } },
    ],
  },
  form: { type: "form", kind: "contact", intro: "We reply." },
  search: { type: "search" },
  facets: { type: "facets" },
  items: { type: "items", recordId: record, count: 12 },
  tree: { type: "tree", recordId: record },
  featured: { type: "featured", recordId: record, description: "A brass lantern" },
  recent: { type: "recent", count: 6 },
  decades: { type: "decades", heading: "By decade" },
  filmstrip: {
    type: "filmstrip",
    heading: "Proofs",
    frames: [{ recordId: record }, { recordId: other }],
  },
  departures: { type: "departures", count: 8 },
  postcard: {
    type: "postcard",
    recordId: record,
    description: "A depot",
    message: "Wish you were here",
  },
  map: { type: "map", heading: "Where", places: [{ recordId: record }, { recordId: other }] },
  recordmap: { type: "recordmap", heading: "All of it", linkedPlaces: true },
  collections: { type: "collections" },
  random: { type: "random", heading: "From the collection", count: 4 },
  richtext: {
    type: "richtext",
    content: [{ type: "paragraph", runs: [{ text: "Bold words", bold: true }] }],
  },
  institution: { type: "institution", recordId: record, heading: "Visit us" },
  personnel: { type: "personnel", heading: "Who we are", group: "archivist" },
  recordfiles: { type: "recordfiles", recordId: record, show: "play", heading: "Hear it" },
} as unknown as Record<(typeof PAGE_BLOCK_TYPES)[number], SitePageBlock>;

describe("switching every page to the builder", () => {
  const blocks = [
    ...PAGE_BLOCK_TYPES.map((type) => EVERY_BLOCK[type]),
    { type: "global", globalId: global },
  ] as SitePageBlock[];
  const stored = validateSitePages({
    pages: [
      {
        id: newRecordId(),
        title: "Everything",
        address: "/",
        blocks,
        popup: { globalId: global, title: "Hours" },
      },
      { id: newRecordId(), title: "Empty", address: "/empty", blocks: [] },
    ],
    globals: [
      { id: global, name: "Hours", blocks: [{ type: "text", paragraphs: ["Saturdays."] }] },
    ],
  });

  it("reads every kind of block (the fixture is a real page)", () => {
    expect(stored.ok ? [] : stored.issues).toEqual([]);
  });

  it("turns each page into a builder page with the same blocks in the same order", () => {
    if (!stored.ok) throw new Error("fixture");
    const result = switchedSitePages(stored.value, makeId);
    expect(result.kept).toEqual([]);
    expect(result.switched).toHaveLength(2);
    const again = validateSitePages(JSON.parse(JSON.stringify(result.pages)));
    expect(again.ok ? [] : again.issues).toEqual([]);
    if (!again.ok) throw new Error("switched");
    stored.value.pages.forEach((page, i) => {
      const now = again.value.pages[i];
      expect(now?.layout).toBeDefined();
      expect(now?.blocks).toEqual([]);
      expect(now === undefined ? [] : pageBlocks(now)).toEqual(page.blocks);
      expect(now?.popup).toEqual(page.popup);
      expect([now?.id, now?.title, now?.address]).toEqual([page.id, page.title, page.address]);
    });
    expect(again.value.globals).toEqual(stored.value.globals);
    // Switching twice changes nothing more.
    expect(switchedSitePages(again.value, makeId).switched).toEqual([]);
  });

  it("leaves a page with more pictures than a builder page shows as it is, and says so", () => {
    const many = Array.from({ length: MAX_PAGE_PICTURES + 1 }, () => ({
      type: "image",
      recordId: newRecordId(),
      description: "A picture",
    }));
    const big = validateSitePages({
      pages: [{ id: newRecordId(), title: "Album", address: "/album", blocks: many.slice(0, 50) }],
    });
    expect(big.ok ? [] : big.issues).toEqual([]);
    if (!big.ok) throw new Error("fixture");
    const result = switchedSitePages(big.value, makeId);
    expect(result.kept).toEqual([big.value.pages[0]?.id]);
    expect(result.pages.pages[0]?.layout).toBeUndefined();
  });
});
