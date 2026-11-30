// IIIF Presentation 3.0 manifests (T-058b, D-131): built from a record's
// public Dublin Core and its listed images only; rights only as IIIF takes
// them; at most MAX_MANIFEST_CANVASES canvases. Every value is invented.
import { describe, expect, it } from "vitest";
import {
  buildManifest,
  manifestRights,
  MAX_MANIFEST_CANVASES,
  PRESENTATION_CONTEXT,
} from "./iiif.js";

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
    // The vocabulary's own (http) form, though the record holds the https address.
    expect(manifest.rights).toBe("http://creativecommons.org/publicdomain/zero/1.0/");
    // The record's public reply is data: seeAlso, not a homepage for people.
    expect(manifest.homepage).toBeUndefined();
    expect(manifest.seeAlso).toEqual([
      {
        id: "https://archive.example.org/records/r",
        type: "Dataset",
        label: { none: ["An invented harbour view"] },
        format: "application/json",
      },
    ]);
    // The description is the summary, not said again in the metadata.
    expect(manifest.metadata).toEqual([
      { label: { en: ["Creator"] }, value: { none: ["Invented Studio"] } },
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

  it("takes only rights URIs the two vocabularies define, in their http form", () => {
    for (const [value, rights] of [
      ["https://rightsstatements.org/vocab/InC/1.0/", "http://rightsstatements.org/vocab/InC/1.0/"],
      [
        "http://rightsstatements.org/vocab/NoC-US/1.0/",
        "http://rightsstatements.org/vocab/NoC-US/1.0/",
      ],
      [
        "https://creativecommons.org/licenses/by-nc/4.0/",
        "http://creativecommons.org/licenses/by-nc/4.0/",
      ],
      [
        "http://creativecommons.org/licenses/by/3.0/us/",
        "http://creativecommons.org/licenses/by/3.0/us/",
      ],
      [
        "http://creativecommons.org/publicdomain/mark/1.0/",
        "http://creativecommons.org/publicdomain/mark/1.0/",
      ],
      ["https://creativecommons.org/licenses/by/4.0/legalcode", undefined],
      ["https://creativecommons.org/licenses/by/4.0", undefined],
      ["https://creativecommons.org/licenses/../x/", undefined],
      ["https://creativecommons.org/publicdomain/other/1.0/", undefined],
      ["https://rightsstatements.org/page/InC/1.0/", undefined],
      ["https://rightsstatements.org/vocab/InC/1.0/\n", undefined],
      ["https://evil.example/creativecommons.org/licenses/by/4.0/", undefined],
    ] as const) {
      expect([value, manifestRights([value])]).toEqual([value, rights]);
    }
    expect(manifestRights(["Free to use.", "https://creativecommons.org/licenses/by/4.0/"])).toBe(
      "http://creativecommons.org/licenses/by/4.0/",
    );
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
