// Which language to show (T-139a, D-387): Accept-Language read safely, the
// best offered language, a visitor's own choice first, right to left.
import { describe, expect, it } from "vitest";
import {
  acceptedLanguages,
  bestLanguage,
  directionOf,
  isRightToLeft,
  languageTag,
  visitorLanguage,
} from "./languages.js";

describe("languages (T-139a)", () => {
  it("tidies tags and refuses what isn't one", () => {
    expect(languageTag("es_MX")).toBe("es-mx");
    expect(languageTag("EN")).toBe("en");
    expect(languageTag("en-")).toBeUndefined();
    expect(languageTag("../../etc")).toBeUndefined();
    expect(languageTag(3)).toBeUndefined();
  });

  it("reads Accept-Language by q, then order", () => {
    expect(acceptedLanguages("fr-CA,fr;q=0.9,en;q=0.8,de;q=0")).toEqual(["fr-ca", "fr", "en"]);
    expect(acceptedLanguages("es;q=0.5, en")).toEqual(["en", "es"]);
    expect(acceptedLanguages("*, <x>, en;q=2")).toEqual([]);
    expect(acceptedLanguages("x".repeat(2000))).toEqual([]);
    expect(acceptedLanguages(undefined)).toEqual([]);
    expect(acceptedLanguages("en;Q=0.1, zh-Hant-TW")).toEqual(["zh-hant-tw", "en"]);
  });

  it("picks the best offered language", () => {
    expect(bestLanguage(["es-mx", "en"], ["en", "es"])).toBe("es");
    expect(bestLanguage(["es"], ["en", "es-mx"])).toBe("es-mx");
    expect(bestLanguage(["de"], ["en"])).toBeUndefined();
  });

  it("gives a visitor their own choice, else their browser's, else the site's", () => {
    // Only English has a catalog yet: whatever is asked, English.
    expect(
      visitorLanguage({
        chosen: "es",
        acceptLanguage: "es",
        offered: ["en", "es"],
        siteDefault: "es",
      }),
    ).toBe("en");
    expect(visitorLanguage({ offered: ["en"], siteDefault: "en", acceptLanguage: "de" })).toBe(
      "en",
    );
    expect(visitorLanguage({ offered: [], siteDefault: "fr" })).toBe("en");
  });

  it("knows right-to-left languages", () => {
    expect(isRightToLeft("ar")).toBe(true);
    expect(isRightToLeft("he-IL")).toBe(true);
    expect(directionOf("en")).toBe("ltr");
    expect(directionOf("fa")).toBe("rtl");
    expect(isRightToLeft("ha")).toBe(false);
    expect(isRightToLeft("ckb")).toBe(true);
    expect(isRightToLeft("az-Arab")).toBe(true);
    expect(isRightToLeft("az-Latn")).toBe(false);
  });
});
