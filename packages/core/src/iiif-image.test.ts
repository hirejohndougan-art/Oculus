// IIIF Image API 3.0 requests and image information (T-058c1, D-136),
// checked against the spec's own rules and examples (iiif.io/api/image/3.0,
// §4.1 to §4.8 and §5; compliance §3).
import { describe, expect, it } from "vitest";
import {
  IIIF_OUTPUT_LIMITS,
  iiifImageInformation,
  iiifImageRequest,
  iiifListed,
  type IiifAnswer,
  type IiifLimits,
} from "./iiif-image.js";

/** The spec's examples crop a 300 × 200 image ("Returned image is 175,185" for 125,15,200,200 needs height 200). */
const IMAGE = { width: 300, height: 200 };
const LARGE = { width: 6000, height: 4000 };

function ask(
  region: string,
  size = "max",
  extra: Partial<{ rotation: string; quality: string; format: string }> = {},
  image = IMAGE,
  limits: IiifLimits = IIIF_OUTPUT_LIMITS,
): IiifAnswer {
  return iiifImageRequest(
    {
      region,
      size,
      rotation: extra.rotation ?? "0",
      quality: extra.quality ?? "default",
      format: extra.format ?? "jpg",
    },
    image,
    limits,
  );
}

function rendered(answer: IiifAnswer) {
  if (!answer.ok) throw new Error(JSON.stringify(answer.refusal));
  return answer.value;
}

function refused(answer: IiifAnswer) {
  if (answer.ok) throw new Error(`answered ${answer.value.canonical}`);
  return [answer.refusal.status, answer.refusal.code];
}

describe("regions (§4.1)", () => {
  it("full, square (centred), pixels and percentages", () => {
    expect(rendered(ask("full")).region).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(rendered(ask("square")).region).toEqual({ x: 50, y: 0, w: 200, h: 200 });
    expect(rendered(ask("125,15,120,140")).region).toEqual({ x: 125, y: 15, w: 120, h: 140 });
    expect(rendered(ask("pct:50,25,50,50")).region).toEqual({ x: 150, y: 50, w: 150, h: 100 });
  });

  it("crops a region past the edge, as the spec's example 5 (175,185 px)", () => {
    const r = rendered(ask("125,15,200,200"));
    expect(r.region).toEqual({ x: 125, y: 15, w: 175, h: 185 });
    expect(r.size).toEqual({ width: 175, height: 185 });
  });

  it("refuses an empty region, one wholly outside, and anything not in the forms", () => {
    for (const region of ["0,0,0,10", "0,0,10,0", "300,0,10,10", "0,200,10,10", "pct:101,0,1,1"]) {
      expect(refused(ask(region))).toEqual([400, "empty_region"]);
    }
    for (const region of [
      "",
      "FULL",
      "-1,0,10,10",
      "1,2,3",
      "1,2,3,4,5",
      "1.5,0,10,10",
      "1e3,0,10,10",
      "0x10,0,10,10",
      " 1,0,10,10",
      "1234567890,0,1,1",
      "pct:-1,0,10,10",
      "pct:1,2,3",
      "pct:NaN,0,1,1",
      "pct:+1,0,1,1",
    ]) {
      expect(refused(ask(region))).toEqual([400, "bad_region"]);
    }
  });
});

describe("sizes (§4.2)", () => {
  it("max, w, ,h, pct:n, w,h and !w,h, keeping the shape where the spec says", () => {
    expect(rendered(ask("full", "max")).size).toEqual({ width: 300, height: 200 });
    expect(rendered(ask("full", "150,")).size).toEqual({ width: 150, height: 100 });
    expect(rendered(ask("full", ",150")).size).toEqual({ width: 225, height: 150 });
    expect(rendered(ask("full", "pct:50")).size).toEqual({ width: 150, height: 100 });
    expect(rendered(ask("full", "225,100")).size).toEqual({ width: 225, height: 100 });
    // The spec's example 6: !225,100 of 300 × 200 is 150,100.
    expect(rendered(ask("full", "!225,100")).size).toEqual({ width: 150, height: 100 });
  });

  it("never upscales: plain forms past the region are 400, ^ forms that would upscale 501", () => {
    for (const size of ["301,", ",201", "301,200", "pct:120"]) {
      expect(refused(ask("full", size))).toEqual([400, "bad_size"]);
    }
    for (const size of ["^301,", "^,201", "^301,200", "^pct:120"]) {
      expect(refused(ask("full", size))).toEqual([501, "upscaling"]);
    }
    // A ^ form that needs no upscaling is answered.
    expect(rendered(ask("full", "^150,")).size).toEqual({ width: 150, height: 100 });
    expect(rendered(ask("full", "^max")).size).toEqual({ width: 300, height: 200 });
  });

  it("keeps max within the limits, and refuses an explicit size past them", () => {
    const max = rendered(ask("full", "max", {}, LARGE)).size;
    expect(max.width).toBeLessThanOrEqual(IIIF_OUTPUT_LIMITS.maxWidth);
    expect(max.width * max.height).toBeLessThanOrEqual(IIIF_OUTPUT_LIMITS.maxArea);
    expect(Math.abs(max.width / max.height - 1.5)).toBeLessThan(0.01);
    expect(refused(ask("full", "3001,", {}, LARGE))).toEqual([400, "too_large"]);
    expect(refused(ask("full", "2500,2000", {}, LARGE))).toEqual([400, "too_large"]);
    const small: IiifLimits = { maxWidth: 100, maxHeight: 50, maxArea: 4000 };
    const capped = rendered(ask("full", "max", {}, IMAGE, small)).size;
    expect(capped.width).toBeLessThanOrEqual(100);
    expect(capped.height).toBeLessThanOrEqual(50);
    expect(capped.width * capped.height).toBeLessThanOrEqual(4000);
  });

  it("makes !w,h and max as large as they may be, never a pixel short (Stage 2 review)", () => {
    // Floating point once made these 99×99 and 2999×1.
    expect(rendered(ask("full", "!100,161", {}, { width: 161, height: 161 })).size).toEqual({
      width: 100,
      height: 100,
    });
    expect(rendered(ask("full", "max", {}, { width: 4177, height: 1 })).size.width).toBe(
      IIIF_OUTPUT_LIMITS.maxWidth,
    );
    for (let side = 2; side <= 400; side++) {
      for (const cap of [1, 7, 50, 99, 100, 101, 199]) {
        if (cap > side) continue;
        const size = rendered(
          ask("full", `!${String(cap)},${String(side)}`, {}, { width: side, height: side }),
        ).size;
        expect([side, cap, size.width]).toEqual([side, cap, cap]);
      }
    }
  });

  it("refuses zero, empty and malformed sizes", () => {
    for (const size of [
      "",
      ",",
      "0,",
      ",0",
      "pct:0",
      "!0,10",
      "!10",
      "10,10,10",
      "-5,",
      "1.5,",
      "pct:abc",
      "MAX",
      "w,h",
      "9999999999,",
    ]) {
      expect(refused(ask("full", size))[0]).toBe(400);
    }
  });

  it("never answers a size below one pixel", () => {
    const thin = { width: 3000, height: 1 };
    expect(rendered(ask("full", "pct:10", {}, thin)).size).toEqual({ width: 300, height: 1 });
    expect(rendered(ask("full", "10,", {}, thin)).size).toEqual({ width: 10, height: 1 });
  });
});

describe("rotation, quality and format (§4.3 to §4.5)", () => {
  it("serves no rotation, default and color quality, and jpg only", () => {
    expect(rendered(ask("full", "max", { rotation: "0.0" })).canonical).toBe(
      "full/max/0/default.jpg",
    );
    expect(rendered(ask("full", "max", { quality: "color" })).canonical).toBe(
      "full/max/0/color.jpg",
    );
    for (const rotation of ["90", "!0", "-0", "360", "0.5", "", "abc"]) {
      expect(refused(ask("full", "max", { rotation }))).toEqual([400, "bad_rotation"]);
    }
    for (const quality of ["gray", "bitonal", "Default", ""]) {
      expect(refused(ask("full", "max", { quality }))).toEqual([400, "bad_quality"]);
    }
    for (const format of ["png", "tif", "webp", "JPG", "jpeg", ""]) {
      expect(refused(ask("full", "max", { format }))).toEqual([400, "bad_format"]);
    }
  });
});

describe("the canonical form (§4.8)", () => {
  it("is full or x,y,w,h, then max or w,h", () => {
    expect(rendered(ask("pct:0,0,100,100", "pct:100")).canonical).toBe("full/max/0/default.jpg");
    expect(rendered(ask("square", "100,")).canonical).toBe("50,0,200,200/100,100/0/default.jpg");
    expect(rendered(ask("125,15,200,200", "max")).canonical).toBe(
      "125,15,175,185/max/0/default.jpg",
    );
    expect(rendered(ask("full", "!225,100")).canonical).toBe("full/150,100/0/default.jpg");
  });
});

describe("image information (§5)", () => {
  it("is level 1 with the required properties, tiles and answerable sizes", () => {
    const info = iiifImageInformation("https://archive.example.org/iiif/3/abc", LARGE);
    expect(info["@context"]).toBe("http://iiif.io/api/image/3/context.json");
    expect(info.type).toBe("ImageService3");
    expect(info.protocol).toBe("http://iiif.io/api/image");
    expect(info.profile).toBe("level1");
    expect(Object.keys(info)[0]).toBe("@context");
    expect([info.width, info.height]).toEqual([6000, 4000]);
    expect(info.tiles).toEqual([{ width: 512, scaleFactors: [1, 2, 4, 8, 16] }]);
    // Every listed size is answered, as the spec requires.
    for (const size of info.sizes) {
      const answer = iiifImageRequest(
        {
          region: "full",
          size: `${String(size.width)},${String(size.height)}`,
          rotation: "0",
          quality: "default",
          format: "jpg",
        },
        LARGE,
      );
      expect(answer.ok).toBe(true);
    }
    expect(info.sizes[0]).toEqual({ width: 375, height: 250 });
    expect(info.sizes.every((s) => s.width * s.height <= info.maxArea)).toBe(true);
  });

  it("answers every tile it describes, edge tiles included", () => {
    const image = { width: 1300, height: 700 };
    const info = iiifImageInformation("https://archive.example.org/iiif/3/abc", image);
    const tile = info.tiles[0];
    for (const factor of tile?.scaleFactors ?? []) {
      const span = 512 * factor;
      for (let y = 0; y < image.height; y += span) {
        for (let x = 0; x < image.width; x += span) {
          const w = Math.min(span, image.width - x);
          const h = Math.min(span, image.height - y);
          const size = `${String(Math.ceil(w / factor))},`;
          const answer = iiifImageRequest(
            {
              region: `${String(x)},${String(y)},${String(w)},${String(h)}`,
              size,
              rotation: "0",
              quality: "default",
              format: "jpg",
            },
            image,
          );
          expect(answer.ok, `${String(factor)} ${String(x)},${String(y)}`).toBe(true);
        }
      }
    }
  });

  it("refuses a bad base URI or image size", () => {
    expect(() => iiifImageInformation("https://archive.example.org/iiif/3/abc/", IMAGE)).toThrow();
    expect(() => iiifImageInformation("javascript:alert(1)", IMAGE)).toThrow();
    expect(() => iiifImageInformation("https://a.example/x", { width: 0, height: 1 })).toThrow();
    expect(refused(ask("full", "max", {}, { width: 0, height: 10 }))).toEqual([400, "bad_image"]);
  });
});

describe("iiifListed (what is cached, T-058c2)", () => {
  it("is true for listed sizes and tiles, edge tiles included, and false for anything else", () => {
    const image = { width: 1300, height: 700 };
    const listed = (region: string, size: string) =>
      iiifListed(rendered(ask(region, size, {}, image)), image);
    expect(listed("0,0,512,512", "512,")).toBe(true);
    expect(listed("1024,512,276,188", "276,")).toBe(true);
    expect(listed("0,0,1024,700", "512,")).toBe(true);
    expect(listed("1024,0,276,700", "138,")).toBe(true);
    const info = iiifImageInformation("https://archive.example.org/iiif/3/abc", image);
    const smallest = info.sizes[0];
    expect(listed("full", `${String(smallest?.width)},${String(smallest?.height)}`)).toBe(true);
    // Not on the tile grid, or another size: rendered, never cached.
    expect(listed("1,0,512,512", "512,")).toBe(false);
    expect(listed("0,0,512,512", "300,")).toBe(false);
    expect(listed("full", "123,")).toBe(false);
    expect(listed("0,0,512,512", "!100,100")).toBe(false);
  });

  it("caches one size per tile: the edge tile's own floor or ceiling, never a pixel beside it (S-079b)", () => {
    const image = { width: 1301, height: 701 };
    const listed = (region: string, size: string) =>
      iiifListed(rendered(ask(region, size, {}, image)), image);
    // 277 / 2 = 138.5 and 701 / 2 = 350.5: a viewer may round either way,
    // so 138 or 139 by 350 or 351 name the same tile; a pixel beyond doesn't.
    expect(listed("1024,0,277,701", "138,350")).toBe(true);
    expect(listed("1024,0,277,701", "139,351")).toBe(true);
    expect(listed("1024,0,277,701", "137,350")).toBe(false);
    expect(listed("1024,0,277,701", "140,351")).toBe(false);
    expect(listed("1024,0,277,701", "138,352")).toBe(false);
    // A full-size tile allows exactly its own width (bigger is refused as upscaling).
    expect(listed("0,0,512,512", "511,")).toBe(false);
  });
});
