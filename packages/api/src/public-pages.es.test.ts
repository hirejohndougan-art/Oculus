/**
 * The public pages in Spanish (T-139c): the draft catalog's words reach the
 * page, its `lang` and `dir` say so, and words it lacks stay English.
 */
import { describe, expect, it } from "vitest";
import type { PublicSiteLook } from "@oculus/db";
import {
  defaultHomePage,
  eventsListPage,
  newsListPage,
  lookOf,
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

describe("the footer in the page's language (S-1597)", () => {
  const stored: PublicSiteLook = {
    siteName: "Casa Museo",
    theme: null,
    adjustments: null,
    logo: null,
    menus: { main: [], footer: [{ label: "Horario", link: { type: "home" } }] },
    pageAddresses: { "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b": "/privacy" },
    languages: { offered: ["es"], default: "es" },
  };

  it("names its menu and the legal pages in it", () => {
    const own = notFoundPage(lookOf(stored, false, Date.now(), true)).body;
    expect(own).toContain('aria-label="Pie de página"');
    expect(own).toContain('aria-label="Información legal"');
    expect(own).toContain('<a href="/privacy">Privacidad</a>');
    const english: PublicSiteLook = { ...stored, languages: null };
    const usual = notFoundPage(lookOf(english, false)).body;
    expect(usual).toContain('aria-label="Footer"');
    expect(usual).toContain('aria-label="Legal"');
    expect(usual).toContain('<a href="/privacy">Privacy</a>');
  });
});
