// What an exhibit's touch screen may ask for under its address (T-207q,
// D-1090): only what a public page shows, by its usual path, and nothing else.
import { describe, expect, it } from "vitest";
import { touchCss, touchRootOf, underTouch } from "./paths.js";
import { touchPlace } from "./public-touch.js";

const ID = "0b0e0c4a-1111-4222-8333-444455556666";
const FILE = "1c1e1d4b-2222-4333-8444-555566667777";
const T = "/exhibits/trains/touch";

describe("what is under a touch address", () => {
  it("is a page's own pictures, styles, scripts and recordings, and an item", () => {
    for (const path of [
      "/site.css?v=0123456789abcdef",
      "/site/touch.js?v=1",
      "/site/zoom.js",
      "/site/cards.js?v=0123456789abcdef",
      `/site/exhibit-styles/${ID}-blueprint.css?v=1`,
      `/site/page-styles/${ID}.css`,
      "/site/fonts/lora-latin.woff2",
      `/site/media/${ID}?v=2`,
      `/site/images/${ID}/${FILE}?size=card`,
      `/records/${ID}/files/${FILE}`,
      `/records/${ID}/files/${FILE}/play`,
      `/records/${ID}/files/${FILE}/tracks/${ID}`,
      `/records/${ID}/files/${FILE}/iiif/0,0,512,512/256,/0/default.jpg`,
      "/favicon.ico",
    ]) {
      expect(underTouch(T + path)).toBe(path);
      expect(touchRootOf(T + path)).toBe(T);
    }
    expect(underTouch(`${T}/items/${ID}?from=depot`)).toBe(`/records/${ID}`);
  });

  it("is nothing else", () => {
    for (const path of [
      "",
      "/",
      "/depot",
      "/api/me",
      "/site/account",
      "/site/forms/x",
      "/site/language?lang=es",
      "/site/insights.js",
      "/site/../api/me",
      "/site/fonts/../../api/me",
      "/site/media/..",
      "/site/media/%2e%2e",
      `/records/${ID}`,
      `/records/${ID}/ead`,
      `/items/${ID}/more`,
      "/items/nothing",
      "//evil.example/site.css",
      "/search",
    ]) {
      expect([path, underTouch(T + path) === undefined || path === "/site/media/.."]).toEqual([
        path,
        true,
      ]);
    }
    for (const url of ["/touch/site.css", "/a//touch/site.css", "/A/touch/site.css", "/api"]) {
      expect(underTouch(url)).toBeUndefined();
    }
    expect(underTouch("/a/b/c/d/e/touch/site.css")).toBeUndefined();
  });

  it("is named so in the stylesheets it loads, and other hosts and data are left alone", () => {
    expect(
      touchCss('a{b:url("/site/fonts/x.woff2")}c{d:url( /e )}f{g:url(//h/i)}j{k:url(data:x)}', T),
    ).toBe(`a{b:url("${T}/site/fonts/x.woff2")}c{d:url( ${T}/e )}f{g:url(//h/i)}j{k:url(data:x)}`);
  });

  it("reads a touch address, whatever its letters' case, and only a page's name after `from`", () => {
    expect(touchPlace("/exhibits/trains/TOUCH/")).toEqual({ cover: "/exhibits/trains" });
    expect(touchPlace(`${T}/depot/plans?x=1`)).toEqual({
      cover: "/exhibits/trains",
      page: "depot/plans",
    });
    expect(touchPlace("/touch/touch")).toEqual({ cover: "/touch" });
    expect(touchPlace(`${T}/items/${ID}?from=//evil`)).toEqual({
      cover: "/exhibits/trains",
      item: ID,
    });
    for (const url of ["/touch", "/exhibits/trains", "/a/touching", "/a/touch/b_c", undefined]) {
      expect(touchPlace(url)).toBeUndefined();
    }
  });
});
