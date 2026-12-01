// The picture an item page is shared with (T-088c4b, D-169): `og:image`
// with its size and `og:image:alt`, from the first picture the page shows,
// at an absolute address on the site's own host; none without a picture.
// Through the real server (a held or unpublished file never the one):
// public-api.pages.test.ts. The record and images are invented.
import { describe, expect, it } from "vitest";
import { iiifImageInformation } from "@oculus/core";
import type { PublicImageService, PublicItemView } from "./public-api.js";
import { DEFAULT_LOOK, itemPage } from "./public-pages.js";

const ORIGIN = "https://harbour.invented.org";
const RECORD = "0b0e0c4a-1111-4222-8333-444455556666";
const FILES = ["1c1e1d4b-2222-4333-8444-555566667777", "2d2f2e5c-3333-4444-8555-666677778888"];
const look = { ...DEFAULT_LOOK, siteName: "Invented Harbour Society", logo: undefined };

function serviceOf(file: string, width: number, height: number): PublicImageService {
  const service = `/records/${RECORD}/files/${file}/iiif`;
  const info = iiifImageInformation(`${ORIGIN}${service}`, { width, height });
  const tile = info.tiles[0];
  if (tile === undefined) throw new Error("no tiles");
  return {
    service,
    width,
    height,
    tileWidth: tile.width,
    scaleFactors: [...tile.scaleFactors],
    sizes: info.sizes.map((z) => ({ width: z.width, height: z.height })),
  };
}

const fileOf = (id: string, image?: PublicImageService): PublicItemView["files"][number] => ({
  id,
  url: `${ORIGIN}/records/${RECORD}/files/${id}`,
  size: 1234,
  mediaType: image === undefined ? "application/pdf" : "image/jpeg",
  ...(image === undefined ? {} : { image }),
});

const view = (files: PublicItemView["files"], title = "An invented <harbour> photograph") => ({
  id: `${ORIGIN}/records/${RECORD}`,
  recordId: RECORD,
  dublinCore: { title: [title] },
  files,
});

const metas = (body: string) =>
  [...body.matchAll(/<meta property="(og:image[^"]*)" content="([^"]*)"/g)].map(
    (m) => `${m[1] ?? ""}=${m[2] ?? ""}`,
  );

describe("the shared picture on an item page (T-088c4b)", () => {
  it("is the page's first picture: its address on the site's host, size and description", () => {
    const [a] = FILES as [string, string];
    const page = itemPage(
      look,
      view([fileOf(a, serviceOf(a, 1300, 700))]),
      undefined,
      undefined,
      ORIGIN,
    );
    expect(metas(page.body)).toEqual([
      `og:image=${ORIGIN}/records/${RECORD}/files/${a}/iiif/full/650,350/0/default.jpg`,
      "og:image:type=image/jpeg",
      "og:image:width=650",
      "og:image:height=350",
      "og:image:alt=An invented &lt;harbour&gt; photograph",
    ]);
    // The same picture the page shows, at the same size.
    expect(page.body).toContain(
      `src="/records/${RECORD}/files/${a}/iiif/full/650,350/0/default.jpg"`,
    );
  });

  it("skips files with no picture, and numbers the description when there are several", () => {
    const [a, b] = FILES as [string, string];
    const page = itemPage(
      look,
      view([fileOf(a), fileOf(b, serviceOf(b, 800, 600)), fileOf(a, serviceOf(a, 400, 300))]),
      undefined,
      undefined,
      ORIGIN,
    );
    const tags = metas(page.body);
    expect(tags[0]).toBe(
      `og:image=${ORIGIN}/records/${RECORD}/files/${b}/iiif/full/800,600/0/default.jpg`,
    );
    expect(tags).toContain("og:image:alt=An invented &lt;harbour&gt; photograph, image 1 of 2");
    expect(tags.filter((t) => t.startsWith("og:image="))).toHaveLength(1);
  });

  it("has none when the page shows no picture, or without the host's origin", () => {
    const [a] = FILES as [string, string];
    expect(metas(itemPage(look, view([fileOf(a)]), undefined, undefined, ORIGIN).body)).toEqual([]);
    expect(metas(itemPage(look, view([]), undefined, undefined, ORIGIN).body)).toEqual([]);
    expect(metas(itemPage(look, view([fileOf(a, serviceOf(a, 640, 480))])).body)).toEqual([]);
  });

  it("has none for a service that isn't a path on the site's own host", () => {
    const [a] = FILES as [string, string];
    const elsewhere = {
      ...serviceOf(a, 640, 480),
      service: "https://elsewhere.invented.org/iiif/x",
    };
    expect(
      metas(itemPage(look, view([fileOf(a, elsewhere)]), undefined, undefined, ORIGIN).body),
    ).toEqual([]);
  });
});
