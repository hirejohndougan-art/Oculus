// @vitest-environment jsdom
// The admin's language for a person (T-139a4, D-406): their own choice when
// Oculus has a catalog for it, else their browser's best, else English; the
// page's lang and dir follow it.
import { describe, expect, it } from "vitest";
import { applyAdminLanguage, chooseAdminLanguage } from "../i18n";

describe("chooseAdminLanguage", () => {
  it("takes the person's own choice when it has a catalog", () => {
    expect(chooseAdminLanguage("en", ["fr"])).toBe("en");
  });

  it("follows the browser when there is no choice, or none it can show", () => {
    expect(chooseAdminLanguage(null, ["fr-CA", "en-GB"])).toBe("en");
    expect(chooseAdminLanguage("xx", ["en-US"])).toBe("en");
  });

  it("falls back to English", () => {
    expect(chooseAdminLanguage(undefined, [])).toBe("en");
    expect(chooseAdminLanguage(null, ["fr", "de"])).toBe("en");
  });
});

describe("applyAdminLanguage", () => {
  it("sets the page's lang and dir", () => {
    applyAdminLanguage("ar");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    applyAdminLanguage("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
  });
});
