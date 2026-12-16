// Message catalogs (T-139a, D-387): ICU MessageFormat's simple arguments,
// numbers, dates, plurals by the language's own rules, selects, quoting;
// nothing throws; a translation is checked against English.
import { describe, expect, it } from "vitest";
import { EN } from "./catalogs/en.js";
import { EN_BUILDER } from "./catalogs/en-builder.js";
import {
  catalogProblems,
  formatMessage,
  isReadableMessage,
  messageArguments,
  translate,
} from "./messages.js";

describe("formatMessage (T-139a)", () => {
  it("fills values, numbers and dates in the language's own way", () => {
    expect(formatMessage("Hello {name}", "en", { name: "Ada" })).toBe("Hello Ada");
    expect(formatMessage("{n, number} items", "en", { n: 12345 })).toBe("12,345 items");
    expect(formatMessage("{n, number}", "de", { n: 12345.5 })).toBe("12.345,5");
    const when = new Date(Date.UTC(2026, 11, 8, 12));
    expect(formatMessage("{d, date, long}", "en", { d: when })).toContain("2026");
    expect(formatMessage("{d, date}", "es", { d: "2026-12-08T12:00:00Z" })).toContain("2026");
    expect(formatMessage("Hi {missing}!", "en")).toBe("Hi !");
    // A date-only value is that day wherever the reader is.
    expect(formatMessage("{d, date, long}", "en", { d: "2026-12-08" })).toBe("December 8, 2026");
    // Only a value's own names: never inherited ones.
    expect(formatMessage("[{constructor}{toString}]", "en", {})).toBe("[]");
  });

  it("chooses plural forms by the language's rules, exact matches first", () => {
    const m = "{count, plural, =0 {none} one {# record} other {# records}}";
    expect(formatMessage(m, "en", { count: 0 })).toBe("none");
    expect(formatMessage(m, "en", { count: 1 })).toBe("1 record");
    expect(formatMessage(m, "en", { count: 1500 })).toBe("1,500 records");
    // Polish has "few" and "many": a catalog without them falls back to other.
    const pl = "{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}";
    expect(formatMessage(pl, "pl", { n: 2 })).toBe("2 pliki");
    expect(formatMessage(pl, "pl", { n: 5 })).toBe("5 plików");
    expect(formatMessage("{n, plural, other {# x}}", "pl", { n: 2 })).toBe("2 x");
  });

  it("selects by a word, and quotes as ICU does", () => {
    const m = "{kind, select, person {Someone} family {A family} other {Something}}";
    expect(formatMessage(m, "en", { kind: "family" })).toBe("A family");
    expect(formatMessage(m, "en", { kind: "<b>" })).toBe("Something");
    expect(formatMessage("It''s '{literal}'", "en")).toBe("It's {literal}");
    expect(formatMessage("{n, plural, other {'#' is #}}", "en", { n: 3 })).toBe("# is 3");
    expect(formatMessage("don't", "en")).toBe("don't");
  });

  it("reads an apostrophe inside a quoted span, and formats the same twice (S-397)", () => {
    expect(formatMessage("'{it''s}' ok", "en")).toBe("{it's} ok");
    expect(formatMessage("a '{x''}' b '{y}'", "en")).toBe("a {x'} b {y}");
    expect(isReadableMessage("'{unclosed")).toBe(false);
    const m = "{n, number} on {d, date, long}: {n, plural, one {# item} other {# items}}";
    const values = { n: 1234, d: "2026-12-14" };
    // The formatters are kept per language and style; a second call gives the same words.
    expect(formatMessage(m, "en", values)).toBe("1,234 on December 14, 2026: 1,234 items");
    expect(formatMessage(m, "en", values)).toBe("1,234 on December 14, 2026: 1,234 items");
    expect(formatMessage(m, "es", values)).toBe("1234 on 14 de diciembre de 2026: 1234 items");
  });

  it("reads the admin's merge-field help as written (M3 review, S-397)", () => {
    expect(formatMessage("Fields like '{{'donor.name'}}' are filled in.", "en")).toBe(
      "Fields like {{donor.name}} are filled in.",
    );
    expect(
      formatMessage(EN["admin.deeds.deed_templates.plain_text_merge_fields_like"] ?? "", "en"),
    ).toBe("Plain text. Merge fields like {{donor.name}} are filled in for each donor.");
  });

  it("keeps working past the formatter cache's limit of 200 entries (S-397)", () => {
    const m = "{n, number}";
    for (let i = 0; i < 260; i++) {
      expect(formatMessage(m, `en-x-t${String(i)}`, { n: 1234 })).toBe("1,234");
    }
    expect(formatMessage(m, "en", { n: 1234 })).toBe("1,234");
    expect(formatMessage(m, "es", { n: 12345 })).toBe("12.345");
  });

  it("never throws: an unreadable message gives its fallback, values stay text", () => {
    for (const bad of ["{", "{a, plural, one {x}}", "{a, nonsense}", "x}", "{a, date, weird}"]) {
      expect(isReadableMessage(bad)).toBe(false);
      expect(formatMessage(bad, "en", {}, "the.key")).toBe("the.key");
    }
    const deep = "{a, select, other {".repeat(20) + "x" + "}}".repeat(20);
    expect(formatMessage(deep, "en", {}, "k")).toBe("k");
    expect(formatMessage("{v}", "en", { v: "<script>" })).toBe("<script>");
    expect(formatMessage("{n, number}", "not a tag!", { n: 1 })).toBe("1");
  });

  it("translates with English as the fallback, and checks a catalog against it", () => {
    const es = { "common.save": "Guardar", "common.next": "{" };
    expect(translate("common.save", "es", es, EN)).toBe("Guardar");
    expect(translate("common.next", "es", es, EN)).toBe("Next");
    expect(translate("common.back", "es", es, EN)).toBe("Back");
    expect(translate("nope", "es", es, EN)).toBe("nope");
    expect(translate("toString", "es", es, EN)).toBe("toString");
    expect(translate("common.records", "en", {}, EN, { count: 2 })).toBe("2 records");
    expect(messageArguments(EN["common.records"] ?? "")).toEqual(new Set(["count"]));
    expect(
      catalogProblems(EN, {
        "common.save": "Guardar",
        "common.next": "{",
        "common.records": "{total} registros",
        extra: "x",
      }),
    ).toEqual([
      "common.next: can't be read",
      "common.records: names {total} where English names {count}",
      "extra: not in the English catalog",
    ]);
  });

  it("has an English catalog that reads whole", () => {
    for (const [key, text] of Object.entries(EN)) {
      expect(key).toMatch(/^[a-z_]+(\.[a-z0-9_]+)+$/);
      expect(isReadableMessage(text)).toBe(true);
    }
  });

  it("has the page builder's own words apart, reading whole, none of them in the shared catalog (D-515)", () => {
    for (const [key, text] of Object.entries(EN_BUILDER)) {
      expect(key).toMatch(/^builder(\.[a-z0-9_]+)+$/);
      expect(isReadableMessage(text)).toBe(true);
      expect(Object.hasOwn(EN, key), key).toBe(false);
    }
  });
});
