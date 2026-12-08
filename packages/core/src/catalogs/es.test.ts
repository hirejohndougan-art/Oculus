import { describe, expect, it } from "vitest";
import { catalogProblems, translate } from "../messages.js";
import { EN } from "./en.js";
import { ES } from "./es.js";
import { LANGUAGES_AWAITING_REVIEW, TRANSLATED_LANGUAGES, loadCatalog } from "./load.js";

describe("the Spanish draft catalog (T-139c)", () => {
  it("has no key English lacks, no unreadable message and the same arguments as English", () => {
    expect(catalogProblems(EN, ES)).toEqual([]);
  });

  it("has every public-page word English has", () => {
    const missing = Object.keys(EN).filter((key) => key.startsWith("public.") && !(key in ES));
    expect(missing).toEqual([]);
  });

  it("is marked as awaiting a fluent speaker's review", () => {
    expect(TRANSLATED_LANGUAGES).toContain("es");
    expect(LANGUAGES_AWAITING_REVIEW).toContain("es");
  });

  it("loads for es and es-MX, and not for English or an unknown language", async () => {
    expect(await loadCatalog("es")).toBe(ES);
    expect(await loadCatalog("es-MX")).toBe(ES);
    expect(await loadCatalog("en")).toBeUndefined();
    expect(await loadCatalog("xx")).toBeUndefined();
  });

  it("shows Spanish where it has the words, English where it has not", () => {
    expect(translate("public.news.title", "es", ES, EN)).toBe("Noticias");
    expect(translate("public.home.records", "es", ES, EN, { count: 2 })).toBe("2 registros");
    expect(translate("wizard.team.title", "es", ES, EN)).toBe(EN["wizard.team.title"]);
  });
});
