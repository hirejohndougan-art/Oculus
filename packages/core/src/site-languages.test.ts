import { describe, expect, it } from "vitest";
import { visitorLanguage } from "./languages.js";
import {
  DEFAULT_SITE_LANGUAGES,
  awaitsReview,
  siteLanguageChoices,
  validateSiteLanguages,
  visitorLanguages,
} from "./site-languages.js";

describe("a site's languages (T-139a4b, D-611)", () => {
  it("may keep only languages with a catalog, reviewed or a draft", () => {
    expect(siteLanguageChoices()).toEqual(["en", "es"]);
    expect(awaitsReview("es")).toBe(true);
    expect(awaitsReview("en")).toBe(false);
  });

  it("accepts one to twenty distinct catalog languages and a default among them", () => {
    const ok = validateSiteLanguages({ offered: ["en", "es"], default: "es" });
    expect(ok).toEqual({ ok: true, value: { offered: ["en", "es"], default: "es" } });
    const codes = (v: unknown) => {
      const r = validateSiteLanguages(v);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes(null)).toEqual(["invalid_languages"]);
    expect(codes(["en"])).toEqual(["invalid_languages"]);
    expect(codes({ offered: [], default: "en" })).toEqual(["invalid_offered"]);
    expect(codes({ offered: "en", default: "en" })).toEqual(["invalid_offered"]);
    expect(codes({ offered: [1], default: "en" })).toEqual(["invalid_offered"]);
    expect(codes({ offered: ["fr"], default: "fr" })).toEqual(["unknown_language"]);
    // Written exactly as Oculus keeps tags.
    expect(codes({ offered: ["EN"], default: "EN" })).toEqual(["unknown_language"]);
    expect(codes({ offered: ["en", "en"], default: "en" })).toEqual(["repeated_language"]);
    expect(codes({ offered: ["en"], default: "es" })).toEqual(["invalid_default"]);
    expect(codes({ offered: ["en"] })).toEqual(["invalid_default"]);
    expect(codes({ offered: Array.from({ length: 21 }, () => "en"), default: "en" })).toEqual([
      "invalid_offered",
    ]);
    // Other catalogs, when a caller names them.
    expect(validateSiteLanguages({ offered: ["fr"], default: "fr" }, ["fr"]).ok).toBe(true);
  });

  it("offers visitors only reviewed languages", () => {
    // Spanish is a draft: kept in the setting, never offered.
    expect(visitorLanguages({ offered: ["es", "en"], default: "es" })).toEqual({
      offered: ["en"],
      default: "en",
    });
    expect(visitorLanguages(undefined)).toEqual(DEFAULT_SITE_LANGUAGES);
    expect(visitorLanguages({ offered: ["es"], default: "es" })).toEqual(DEFAULT_SITE_LANGUAGES);
    // Once reviewed (here: named as available), in the site's order, its default kept.
    expect(visitorLanguages({ offered: ["es", "en"], default: "es" }, ["en", "es"])).toEqual({
      offered: ["es", "en"],
      default: "es",
    });
    expect(visitorLanguages({ offered: ["es", "en"], default: "fr" }, ["en", "es"])).toEqual({
      offered: ["es", "en"],
      default: "es",
    });
  });

  it("chooses the visitor's language among the available ones", () => {
    const available = ["en", "es"];
    const offered = ["en", "es"];
    expect(visitorLanguage({ chosen: "es", offered, siteDefault: "en", available })).toBe("es");
    expect(
      visitorLanguage({ acceptLanguage: "es-MX,en;q=0.5", offered, siteDefault: "en", available }),
    ).toBe("es");
    expect(
      visitorLanguage({
        chosen: "fr",
        acceptLanguage: "de",
        offered,
        siteDefault: "es",
        available,
      }),
    ).toBe("es");
    // Not available: never chosen, whatever is asked.
    expect(visitorLanguage({ chosen: "es", offered, siteDefault: "es" })).toBe("en");
  });
});
