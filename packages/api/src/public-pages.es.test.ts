/**
 * The public pages in Spanish (T-139c): the draft catalog's words reach the
 * page, its `lang` and `dir` say so, and words it lacks stay English.
 */
import { describe, expect, it } from "vitest";
import {
  defaultHomePage,
  eventsListPage,
  newsListPage,
  notFoundPage,
  passwordPage,
  restrictedPage,
  DEFAULT_LOOK,
  type Look,
} from "./public-pages.js";
import { pt } from "./public-words.js";

const english: Look = { ...DEFAULT_LOOK, siteName: "Casa Museo", logo: undefined };
const spanish: Look = { ...english, language: "es" };

describe("the public pages in Spanish (draft, T-139c)", () => {
  it("says the language and direction of the page", () => {
    expect(notFoundPage(english).body).toMatch(/<html\s+lang="en"\s+dir="ltr"/);
    expect(notFoundPage(spanish).body).toMatch(/<html\s+lang="es"\s+dir="ltr"/);
  });

  it("draws the page-not-found page in Spanish, with the site's name", () => {
    const page = notFoundPage(spanish);
    expect(page.status).toBe(404);
    expect(page.body).toContain("Página no encontrada");
    expect(page.body).toContain("Ir a la página de inicio de Casa Museo");
    expect(page.body).toContain("Saltar al contenido principal");
    expect(page.body).not.toContain("Page not found");
  });

  it("draws the news and events lists, the home page and the closed pages in Spanish", () => {
    const list = { posts: [], page: 1, more: false } as const;
    expect(newsListPage(spanish, list).body).toContain("Todavía no hay noticias.");
    expect(
      eventsListPage(spanish, { events: [], page: 1, more: false, timeZone: "UTC" }).body,
    ).toContain("No hay eventos próximos.");
    const home = defaultHomePage(spanish).body;
    expect(home).toContain("Buscar en la colección");
    expect(home).toContain("Los registros aparecerán aquí");
    expect(restrictedPage(spanish).body).toContain("Este sitio es de acceso restringido");
    const asked = passwordPage(spanish, { state: { kind: "ask" }, returnTo: "/" }).body;
    expect(asked).toContain("Este sitio necesita una contraseña");
    expect(asked).toContain("Abrir el sitio");
  });

  it("falls back to English for a language with no catalog, and for a key it lacks", () => {
    expect(pt("xx", "public.news.title")).toBe("News");
    expect(pt("es", "public.news.title")).toBe("Noticias");
    expect(pt("es", "no.such.key")).toBe("no.such.key");
    expect(pt("es", "public.home.records", { count: 1 })).toBe("1 registro");
  });
});
