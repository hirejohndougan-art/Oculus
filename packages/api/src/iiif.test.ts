// IIIF Presentation 3.0 manifests (T-058b, D-131): built from a record's
// public Dublin Core and its listed images only; rights only as IIIF takes
// them; at most MAX_MANIFEST_CANVASES canvases. Every value is invented.
import { describe, expect, it } from "vitest";
import { buildManifest, MAX_MANIFEST_CANVASES, PRESENTATION_CONTEXT } from "./iiif.js";

const image = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  url: `https://archive.example.org/records/r/files/${String(n)}`,
  mediaType: "image/jpeg",
  width: 100 + n,
  height: 200,
});

describe("buildManifest", () => {
  it("labels, describes and lists the record's public values as metadata", () => {
    const manifest = buildManifest({
      manifestUrl: "https://archive.example.org/iiif/r/manifest",
      recordUrl: "https://archive.example.org/records/r",
      dublinCore: {
        title: ["An invented harbour view"],
        creator: ["Invented Studio"],
        description: ["A view of an invented harbour."],
        rights: ["Free to use.", "https://creativecommons.org/publicdomain/zero/1.0/"],
        subject: [],
      },
      images: [image(1)],
    });
    expect(manifest["@context"]).toBe(PRESENTATION_CONTEXT);
    expect(manifest.label).toEqual({ none: ["An invented harbour view"] });
    expect(manifest.summary).toEqual({ none: ["A view of an invented harbour."] });
    expect(manifest.rights).toBe("https://creativecommons.org/publicdomain/zero/1.0/");
    expect(manifest.metadata).toEqual([
      { label: { en: ["Creator"] }, value: { none: ["Invented Studio"] } },
      { label: { en: ["Description"] }, value: { none: ["A view of an invented harbour."] } },
      {
        label: { en: ["Rights"] },
        value: { none: ["Free to use.", "https://creativecommons.org/publicdomain/zero/1.0/"] },
      },
    ]);
    const [canvas] = manifest.items as Record<string, unknown>[];
    expect(canvas).toMatchObject({
      id: `https://archive.example.org/iiif/r/canvas/${image(1).id}`,
      type: "Canvas",
      width: 101,
      height: 200,
    });
  });

  it("leaves out rights IIIF doesn't take, and names an untitled record so", () => {
    const manifest = buildManifest({
      manifestUrl: "https://archive.example.org/iiif/r/manifest",
      recordUrl: "https://archive.example.org/records/r",
      dublinCore: { rights: ["http://example.org/our-terms", "javascript:alert(1)"] },
      images: [image(1)],
    });
    expect(manifest.rights).toBeUndefined();
    expect(manifest.label).toEqual({ en: ["Untitled"] });
    expect(manifest.summary).toBeUndefined();
  });

  it("paints at most MAX_MANIFEST_CANVASES canvases", () => {
    const images = Array.from({ length: MAX_MANIFEST_CANVASES + 5 }, (_, n) => image(n));
    const manifest = buildManifest({
      manifestUrl: "https://archive.example.org/iiif/r/manifest",
      recordUrl: "https://archive.example.org/records/r",
      dublinCore: { title: ["Many"] },
      images,
    });
    expect((manifest.items as unknown[]).length).toBe(MAX_MANIFEST_CANVASES);
  });
});
