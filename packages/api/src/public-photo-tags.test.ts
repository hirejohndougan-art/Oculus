// "Who's in this photo" on the public pages and in IIIF (T-195b, D-471):
// the list beside the picture with names linked, typed names and
// "Unidentified" with its note, every value escaped; the boxes the script
// outlines only on pictures the page shows; the script linked only when
// there are tags; a person's page listing the photos they are in once per
// item; the script itself; and each public tag as a Web Annotation on its
// canvas, in pixels, "identifying" with the person's page or "tagging".
// Every name and record is invented.
import { describe, expect, it } from "vitest";
import { tagRegionPixels } from "@oculus/core/photo-tags";
import { buildManifest } from "./iiif.js";
import { TAGS_SCRIPT } from "./zoom-script.js";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";
import type { PublicPhotoTag } from "@oculus/db";
import type { PublicItemView } from "./public-api.js";

const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const ASSET = "0b0e0c4a-1111-4222-8333-444455556667";
const FILE_1 = "0b0e0c4a-1111-4222-8333-444455556668";
const FILE_2 = "0b0e0c4a-1111-4222-8333-444455556669";
const PDF = "0b0e0c4a-1111-4222-8333-44445555666a";
const ADA = "0b0e0c4a-1111-4222-8333-44445555666b";

const look = { ...DEFAULT_LOOK, siteName: "Invented Society", logo: undefined };

const image = {
  service: `/records/${RECORD}/files/${FILE_1}/iiif`,
  width: 1000,
  height: 800,
  tileWidth: 512,
  scaleFactors: [1, 2, 4],
  sizes: [{ width: 250, height: 200 }],
};

function view(files: string[] = [FILE_1]): PublicItemView {
  return {
    id: `https://archive.example/records/${RECORD}`,
    recordId: RECORD,
    dublinCore: { title: ["An invented picnic"] },
    files: files.map((id) => ({
      id,
      url: `/records/${RECORD}/files/${id}`,
      size: 1000,
      mediaType: id === PDF ? "application/pdf" : "image/jpeg",
      ...(id === PDF
        ? {}
        : { image: { ...image, service: `/records/${RECORD}/files/${id}/iiif` } }),
    })),
  };
}

const box = { x: 0.1, y: 0.2, w: 0.25, h: 0.5 };
const TAGS: [PublicPhotoTag, PublicPhotoTag, PublicPhotoTag] = [
  {
    id: "t1",
    assetId: ASSET,
    fileId: FILE_1,
    ...box,
    personId: ADA,
    personTitle: "Invented <Ada>",
  },
  { id: "t2", assetId: ASSET, fileId: FILE_1, ...box, name: "Invented & Plain" },
  {
    id: "t3",
    assetId: ASSET,
    fileId: FILE_1,
    ...box,
    unidentified: true as const,
    note: "man, second from left",
  },
];

describe("the item page's \"Who's in this photo\"", () => {
  it("lists every public tag beside the picture, names linked and escaped", () => {
    const body = itemPage(look, view(), undefined, undefined, undefined, { tags: TAGS }).body;
    const section = /<section class="photo-tags"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
    expect(section).toContain("Who’s in this photo");
    expect(section).toContain(`<a href="/records/${ADA}">Invented &lt;Ada&gt;</a>`);
    expect(section).toContain("Invented &amp; Plain");
    expect(section).toContain("Unidentified");
    expect(section).toContain("(man, second from left)");
    expect(section).not.toContain("<Ada>");
    // Each name carries its picture and box; a name with no link can be focused.
    expect(section.match(/data-box="0.1,0.2,0.25,0.5"/g)).toHaveLength(3);
    expect(section.match(/tabindex="0"/g)).toHaveLength(2);
    expect(body).toContain(`data-original="/records/${RECORD}/files/${FILE_1}"`);
    expect(body).toMatch(/<script src="\/site\/tags\.js\?v=[0-9a-f]{16}"><\/script>/);
  });

  it("draws nothing, and links no script, when there are no public tags", () => {
    const body = itemPage(look, view(), undefined, undefined, undefined, { tags: [] }).body;
    expect(body).not.toContain("photo-tags");
    expect(body).not.toContain("/site/tags.js");
    expect(itemPage(look, view()).body).not.toContain("/site/tags.js");
  });

  it("numbers the pictures when tags are on several, and puts no box on a page of a PDF", () => {
    const tags = [
      { ...TAGS[1], id: "a", fileId: FILE_2 },
      { ...TAGS[2], id: "b", fileId: PDF, page: 3 },
    ];
    const body = itemPage(look, view([FILE_1, FILE_2, PDF]), undefined, undefined, undefined, {
      tags,
    }).body;
    const section = /<section class="photo-tags"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "";
    expect(section).toContain("Who’s in these photos");
    expect(section).toContain("picture 2");
    expect(section.match(/data-box=/g)).toHaveLength(1);
  });

  it("lists a person's photos once per item, linking the item or the scan", () => {
    const photo = { fileId: FILE_1, ...box };
    const body = itemPage(look, view([]), undefined, undefined, undefined, {
      tags: [],
      photosOf: [
        { ...photo, tagId: "1", assetId: ASSET, assetTitle: "Invented scan", itemId: RECORD },
        { ...photo, tagId: "2", assetId: ASSET, assetTitle: "Invented scan", itemId: RECORD },
        { ...photo, tagId: "3", assetId: FILE_2, assetTitle: "Invented <loose> scan" },
      ],
    }).body;
    const section =
      /<section class="panel" aria-labelledby="item-tagged-in">[\s\S]*?<\/section>/.exec(body)?.[0];
    expect(section).toContain("Photos they appear in");
    expect(section?.match(/<li>/g)).toHaveLength(2);
    expect(section).toContain(`<a href="/records/${RECORD}">Invented scan</a>`);
    expect(section).toContain(`<a href="/records/${FILE_2}">Invented &lt;loose&gt; scan</a>`);
  });

  it("shows the Spanish words on a Spanish site", () => {
    const body = itemPage({ ...look, language: "es" }, view(), undefined, undefined, undefined, {
      tags: [TAGS[2]],
    }).body;
    expect(body).toContain("Quién aparece en esta foto");
    expect(body).toContain("Sin identificar");
  });
});

describe("/site/tags.js", () => {
  it("is plain script that checks what it reads and sets positions through the CSS object model", () => {
    expect(TAGS_SCRIPT.startsWith('"use strict";')).toBe(true);
    expect(TAGS_SCRIPT).toContain("mark.style.left");
    expect(TAGS_SCRIPT).not.toContain("innerHTML");
    expect(TAGS_SCRIPT).not.toContain("fetch(");
    expect(TAGS_SCRIPT).not.toContain('setAttribute("style"');
  });
});

describe("tags in the IIIF manifest", () => {
  const manifest = buildManifest({
    tagPixels: tagRegionPixels,
    manifestUrl: `https://archive.example/iiif/${RECORD}/manifest`,
    recordUrl: `https://archive.example/records/${RECORD}`,
    dublinCore: { title: ["An invented picnic"] },
    images: [
      {
        id: FILE_1,
        url: "https://archive.example/f1",
        mediaType: "image/jpeg",
        width: 1000,
        height: 800,
      },
      {
        id: FILE_2,
        url: "https://archive.example/f2",
        mediaType: "image/jpeg",
        width: 500,
        height: 500,
      },
    ],
    tags: [
      {
        id: "t1",
        fileId: FILE_1,
        ...box,
        label: "Invented Ada",
        personUrl: `https://archive.example/records/${ADA}`,
      },
      { id: "t3", fileId: FILE_1, ...box, note: "man, second from left" },
      { id: "t9", fileId: "0b0e0c4a-1111-4222-8333-000000000000", ...box, label: "Elsewhere" },
    ],
  }) as { items: { id: string; annotations?: { items: Record<string, unknown>[] }[] }[] };

  it("annotates the tagged canvas only, in pixels", () => {
    const [first, second] = manifest.items;
    expect(second?.annotations).toBeUndefined();
    const items = first?.annotations?.[0]?.items ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]?.target).toBe(`${first?.id ?? ""}#xywh=100,160,250,400`);
    expect(JSON.stringify(manifest)).not.toContain("Elsewhere");
  });

  it("identifies a person with their page, and tags an unidentified one with the note", () => {
    const items = manifest.items[0]?.annotations?.[0]?.items ?? [];
    expect(items[0]?.motivation).toBe("identifying");
    expect(items[0]?.body).toEqual([
      { type: "TextualBody", value: "Invented Ada", format: "text/plain", purpose: "identifying" },
      {
        id: `https://archive.example/records/${ADA}`,
        type: "Text",
        format: "text/html",
        label: { none: ["Invented Ada"] },
      },
    ]);
    expect(items[1]?.motivation).toBe("tagging");
    expect(items[1]?.body).toEqual({
      type: "TextualBody",
      value: "Unidentified person (man, second from left)",
      format: "text/plain",
      purpose: "tagging",
    });
  });

  it("adds no annotations when there are no tags", () => {
    const plain = buildManifest({
      manifestUrl: "https://archive.example/iiif/x/manifest",
      recordUrl: "https://archive.example/records/x",
      dublinCore: {},
      images: [
        {
          id: FILE_1,
          url: "https://archive.example/f1",
          mediaType: "image/jpeg",
          width: 10,
          height: 10,
        },
      ],
    });
    expect(JSON.stringify(plain)).not.toContain("annotations");
  });
});
