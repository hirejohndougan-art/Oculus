import { describe, expect, it } from "vitest";
import { omekaBasePath, planOmekaRedirects, type OmekaImported } from "./omeka-redirects.js";
import { MAX_SITE_REDIRECTS } from "./site-redirects.js";

const imported: OmekaImported[] = [
  {
    omekaId: 10,
    kind: "item",
    recordId: "rec-item-10",
    published: true,
    siteSlugs: ["archive", "school"],
  },
  { omekaId: 11, kind: "item", recordId: "rec-item-11", published: false, siteSlugs: ["archive"] },
  { omekaId: 2, kind: "item_set", recordId: "rec-set-2", published: true, siteSlugs: ["archive"] },
  {
    omekaId: 31,
    kind: "media",
    recordId: "rec-asset-31",
    published: true,
    fileId: "file-1",
    omekaFilename: "def456.jpg",
  },
  {
    omekaId: 32,
    kind: "media",
    recordId: "rec-asset-32",
    published: false,
    fileId: "file-2",
    omekaFilename: "x.png",
  },
];

describe("planOmekaRedirects", () => {
  it("redirects published items, item sets and files, and nothing private", () => {
    const plan = planOmekaRedirects(imported, "/omeka");
    expect(plan.redirects).toEqual([
      { from: "/omeka/s/archive/item/10", to: "/records/rec-item-10" },
      { from: "/omeka/s/school/item/10", to: "/records/rec-item-10" },
      { from: "/omeka/item/10", to: "/records/rec-item-10" },
      { from: "/omeka/s/archive/item-set/2", to: "/records/rec-set-2" },
      { from: "/omeka/item-set/2", to: "/records/rec-set-2" },
      { from: "/omeka/files/original/def456.jpg", to: "/records/rec-asset-31/files/file-1" },
      { from: "/omeka/files/large/def456.jpg", to: "/records/rec-asset-31/files/file-1" },
    ]);
    expect(plan.notPublished).toBe(2);
    expect(JSON.stringify(plan)).not.toContain("rec-item-11");
    expect(JSON.stringify(plan)).not.toContain("x.png");
  });

  it("works from the host's root and stops at the site's limit, items first", () => {
    const plan = planOmekaRedirects(imported, "", MAX_SITE_REDIRECTS - 2);
    expect(plan.redirects.map((r) => r.from)).toEqual(["/s/archive/item/10", "/s/school/item/10"]);
    expect(plan.overLimit).toBe(5);
  });

  it("skips a path that can't be one", () => {
    const plan = planOmekaRedirects(
      [
        {
          omekaId: 40,
          kind: "media",
          recordId: "r",
          published: true,
          fileId: "f",
          omekaFilename: "a\u0001b.jpg",
        },
      ],
      "",
    );
    expect(plan.redirects).toEqual([]);
    expect(plan.invalid).toBe(2);
  });

  it("reads the installation's path", () => {
    expect(omekaBasePath("https://example.org/omeka")).toBe("/omeka");
    expect(omekaBasePath("https://example.org")).toBe("");
    expect(omekaBasePath("not an address")).toBe("");
  });
});
