// @vitest-environment jsdom
// The admin's words (T-139a, D-387): English by default, English for a
// language with no catalog yet, the key for a key not in any catalog.
import { afterEach, describe, expect, it } from "vitest";
import { adminLanguage, t } from "./i18n";

afterEach(() => {
  document.documentElement.lang = "";
});

describe("t (T-139a)", () => {
  it("shows English words, formatted", () => {
    expect(adminLanguage()).toBe("en");
    expect(t("common.save")).toBe("Save");
    expect(t("common.records", { count: 3 })).toBe("3 records");
    expect(t("no.such.key")).toBe("no.such.key");
  });

  it("falls back to English for a language without a catalog, formatting numbers its way", () => {
    document.documentElement.lang = "de";
    expect(t("common.save")).toBe("Save");
    expect(t("common.page_of", { page: 1000, pages: 2000 })).toBe("Page 1.000 of 2.000");
  });
});
