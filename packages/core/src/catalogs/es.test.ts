import { describe, expect, it } from "vitest";
import { catalogProblems, translate } from "../messages.js";
import { ALL_ENGLISH as EN, loadWholeCatalog } from "../all-words.js";
import { EN_BASE } from "./en-base.js";
import { ES } from "./es.js";
import { LANGUAGES_AWAITING_REVIEW, TRANSLATED_LANGUAGES, loadCatalog } from "./load.js";

const WHOLE = (await loadWholeCatalog("es-MX")) ?? {};

describe("the Spanish draft catalog (T-139c)", () => {
  it("has no key English lacks, no unreadable message and the same arguments as English", () => {
    expect(catalogProblems(EN, WHOLE)).toEqual([]);
  });

  it("has every public-page word English has", () => {
    const missing = Object.keys(EN).filter((key) => key.startsWith("public.") && !(key in ES));
    expect(missing).toEqual([]);
  });

  it("has every word the admin has, the page builder's and the emails' too (S-467)", () => {
    expect(Object.keys(EN).filter((key) => !Object.hasOwn(WHOLE, key))).toEqual([]);
    expect(translate("admin.people.roles.yes", "es", WHOLE, EN)).toBe("Sí");
  });

  it("keeps a plural or a choice where English has one, and the spaces at either end", () => {
    const choices = (text: string) => (text.match(/, (?:plural|select),/g) ?? []).length;
    const ends = (text: string) => [/^\s/.test(text), /\s$/.test(text)].join();
    const odd = Object.entries(WHOLE).filter(([key, spanish]) => {
      const english = EN[key] ?? "";
      return (
        (choices(english) > 0 && choices(spanish) === 0) ||
        ends(english) !== ends(spanish) ||
        spanish.trim() === ""
      );
    });
    expect(odd.map(([key]) => key)).toEqual([]);
  });

  it("keeps the admin's words out of what the server loads", async () => {
    const server = (await loadCatalog("es")) ?? {};
    expect(Object.keys(server).filter((key) => key.startsWith("admin."))).toEqual([]);
    expect(Object.keys(server).some((key) => key.startsWith("mail."))).toBe(true);
  });

  it("keeps every word the server writes in what the server loads, in both languages (S-467)", async () => {
    const server = (await loadCatalog("es")) ?? {};
    const written = Object.keys(EN).filter((key) => /^(?:public|mail)\./.test(key));
    expect(written.filter((key) => !Object.hasOwn(EN_BASE, key))).toEqual([]);
    expect(written.filter((key) => !Object.hasOwn(server, key))).toEqual([]);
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
