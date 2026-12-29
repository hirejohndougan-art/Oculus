/**
 * The search page, dates, types, forms and lists in the visitor's language
 * (S-466): Spanish reaches every one of them, and English stays as it was.
 */
import { describe, expect, it } from "vitest";
import { EN_BASE as EN } from "@oculus/core/i18n";
import { MAX_FACET_HITS, type SearchFacets } from "@oculus/db";
import { editorBar } from "./editor-bar.js";
import { html } from "./pages.js";
import {
  DEFAULT_LOOK,
  browsePage,
  defaultHomePage,
  eventTime,
  newsDay,
  type Look,
} from "./public-pages.js";
import {
  chipsOf,
  countWords,
  resultsCsv,
  sayIn,
  searchResultsPage,
  type SearchDrawing,
  type SearchResults,
  type SearchState,
} from "./public-search-page.js";
import { booksPage } from "./public-books.js";
import { itemNoun } from "./public-item-parts.js";
import { newspapersPage } from "./public-standard-lists.js";
import { dateWords, typeWords } from "./public-words.js";
import { formHtml } from "./site-form-page.js";

const DCMI = "http://purl.org/dc/dcmitype/";
const ID = "0f9d7b52-3c1e-4a57-9a55-0a6f3a1c2b3d";
const state: SearchState = {
  q: "vieja estación",
  part: "title",
  exact: true,
  conditions: [{ op: "not", words: "tren" }],
  sort: "relevance",
  page: 1,
  filters: { type: `${DCMI}StillImage`, decade: 1920, from: 1900, to: 1930, image: true },
  did: "in",
};
const facets: SearchFacets = {
  types: [{ value: `${DCMI}StillImage`, count: 3 }],
  subjects: [{ value: "Puentes", count: 2 }],
  decades: [{ value: "1920", count: 2 }],
  places: [{ value: "Dickinson", count: 1 }],
  collections: [{ value: "Fotos", count: 1 }],
  images: 2,
};
const draw = (language: string): SearchDrawing => ({
  language,
  layout: ({ title, main }) => html`<!doctype html><title>${title}</title>${main}`,
  cards: () => html``,
  pageNumbers: () => html``,
  scriptSrc: "/site/search.js",
});
const found = (more: Partial<SearchResults> = {}): SearchResults => ({
  state,
  view: "research",
  entries: [{ id: ID, title: "Puente", type: `${DCMI}StillImage`, date: "1921-03" }],
  total: 1,
  before: 12,
  more: false,
  facets,
  chipCounts: new Map([["type", 4]]),
  sortFields: [{ key: "taken", label: "Toma" }],
  ...more,
});

/** The English words of the search page that show in a page, tags and addresses left out. */
function englishIn(body: string): string[] {
  const text = body
    .replace(/<script[^>]*><\/script>/g, "")
    .replace(/(?:href|action|class|id|name|value|for|type|src)="[^"]*"/g, "")
    .replace(/\s+/g, " ");
  return Object.entries(EN)
    .filter(([key, words]) => key.startsWith("public.search.") && /[a-z] [a-z]/.test(words))
    .filter(([, words]) => !words.includes("{") && text.includes(words))
    .map(([key]) => key);
}

describe("the search page in the visitor's language (S-466)", () => {
  it("draws both views, the empty form, no results and the refusal in Spanish", () => {
    const research = searchResultsPage(draw("es"), state, "research", found()).body;
    const none = found({
      entries: [],
      total: 0,
      noResults: {
        suggestion: "estación",
        subjects: facets.subjects,
        decades: facets.decades,
        places: facets.places ?? [],
        collections: facets.collections ?? [],
        contact: "/contacto",
      },
    });
    const pages = [
      research,
      searchResultsPage(draw("es"), state, "browse", found({ view: "browse" })).body,
      searchResultsPage(draw("es"), state, "research", none).body,
      searchResultsPage(draw("es"), { ...state, q: "" }, "browse", undefined, {
        siteFacets: facets,
      }).body,
      searchResultsPage(draw("es"), state, "browse", undefined, { tooLong: true }).body,
    ];
    for (const body of pages) expect(englishIn(body)).toEqual([]);
    expect(research).toContain("1 resultado de «vieja estación»");
    expect(research).toContain("Solo títulos: 1 resultado (eran 12 en todos los campos).");
    expect(research).toContain("Tipo: Imagen fija");
    expect(research).toContain("Fechas: de 1900 a 1930");
    expect(research).toContain("NO tren");
    expect(research).toContain("<strong>Explorar</strong> muestra imágenes");
    expect(research).toContain("marzo de 1921");
    expect(research).toContain("Toma, de lo más antiguo a lo más reciente");
    expect(pages[2]).toMatch(/¿Quiso decir <a href="[^"]*"\s*>estación<\/a\s*>\?/);
  });

  it("keeps the English words, and escapes what the visitor typed in either language", () => {
    const evil = { ...state, q: "<b>x y</b>" };
    for (const language of ["en", "es"]) {
      const { body } = searchResultsPage(draw(language), evil, "browse", found({ state: evil }));
      expect(body).not.toContain("<b>x y");
      expect(body).toContain("&lt;b&gt;x y");
    }
    const english = searchResultsPage(draw("en"), state, "research", found()).body;
    expect(english).toContain("1 result for “vieja estación”");
    expect(english).toContain("Titles only: 1 result (was 12 in all fields).");
    expect(chipsOf(state).map((c) => c.label)).toEqual([
      "Type: Still Image",
      "Decade: 1920s",
      "Dates: 1900 to 1930",
      "Has a picture",
      "Look in: Title",
      "Exact phrase",
      "NOT tren",
    ]);
    expect(countWords(MAX_FACET_HITS + 1)).toBe("5,000 or more");
    expect(countWords(MAX_FACET_HITS + 1, sayIn("es"))).toMatch(/^5\D?000 o más$/);
  });

  it("names the CSV's columns, dates and types in the page's language", () => {
    const csv = resultsCsv("https://x.example", found().entries, "es").split("\r\n");
    expect(csv[0]).toBe(
      '\uFEFF"Título","Tipo","Fecha","Lugar","Identificador","Colección","Dirección"',
    );
    expect(csv[1]).toContain('"Imagen fija","marzo de 1921"');
    expect(resultsCsv("https://x.example", []).split("\r\n")[0]).toContain('"Title","Type"');
  });
});

describe("dates, types and lists in the visitor's language (S-466)", () => {
  it.each([
    ["1949-07-14", "July 14, 1949", "14 de julio de 1949"],
    ["1909~", "about 1909", "hacia 1909"],
    ["1909-05?", "May 1909 (uncertain)", "mayo de 1909 (dudoso)"],
    ["188X", "1880s", "década de 1880"],
    ["18XX", "1800s", "años 1800"],
    ["-0043", "44 BCE", "44 a. e. c."],
    ["1880/1889", "1880 to 1889", "1880 a 1889"],
    ["../1919", "1919 or earlier", "1919 o antes"],
    ["1909/..", "1909 or later", "1909 o después"],
    ["{1898,1938..1988,1998}", "1898, 1938 to 1988 and 1998", "1898, 1938 a 1988 y 1998"],
    ["[1667,1668]", "1667 or 1668", "1667 o 1668"],
    ["2001-21", "spring 2001", "primavera de 2001"],
    ["2001-33", "2001-33", "2001-33"],
  ])("writes %s in words", (value, english, spanish) => {
    expect(dateWords(value)).toBe(english);
    expect(dateWords(value, "es-MX")).toBe(spanish);
  });

  it("names types and what an item is called, and keeps a site's own words", () => {
    expect(typeWords(`${DCMI}PhysicalObject`)).toBe("Physical object");
    expect(typeWords(`${DCMI}PhysicalObject`, "es")).toBe("Objeto físico");
    expect(typeWords(`${DCMI}SomethingNew`, "es")).toBe("Something new");
    expect(typeWords("Letter", "es")).toBe("Letter");
    expect(itemNoun({ type: [`${DCMI}StillImage`] }, "es")).toBe("fotografía");
    expect(itemNoun({}, "es")).toBe("objeto");
  });

  it("draws the browse page, the home menu, a form, news and events, and the editor's bar", () => {
    const look: Look = { ...DEFAULT_LOOK, siteName: "Casa Museo", logo: undefined, language: "es" };
    const browse = browsePage(look, [], 1, 1).body;
    expect(browse).toContain("Todavía no se ha publicado nada aquí.");
    expect(browse).toContain('aria-label="Registros"');
    expect(defaultHomePage(look).body).toContain('<a href="/browse">Explorar</a>');
    expect(defaultHomePage(look).body).toContain("Funciona con Oculus");
    const form = formHtml({ kind: "donation_offer" }, ID, { token: "t" }, "es").toString();
    expect(form).toContain("Qué le gustaría ofrecer");
    expect(form).not.toMatch(/Your|required\)|Send/);
    expect(newsDay("2026-12-01", "es")).toBe("1 de diciembre de 2026");
    const event = {
      id: ID,
      title: "Visita",
      startsAt: "2026-12-10T18:00:00.000Z",
      endsAt: "2026-12-10T19:30:00.000Z",
    };
    expect(eventTime(event as never, "UTC", "es")).toBe(
      "jueves 10 de diciembre de 2026, de 18:00 a 19:30 UTC",
    );
    const bar = editorBar(
      {
        adminOrigin: "https://a.example",
        siteId: ID,
        may: { design: true, records: true },
        record: { id: ID, as: "scan", itemId: ID },
      },
      "es",
    ).toString();
    expect(bar).toContain("Ocultar esta barra");
    expect(bar).toContain("Editar la digitalización");
    expect(bar).not.toMatch(/Edit |You can/);
  });
});

describe("page numbers", () => {
  it("are in the visitor's language under books and newspapers too (S-1454)", () => {
    const look: Look = { ...DEFAULT_LOOK, siteName: "Archivo", logo: undefined, language: "es" };
    const where = { page: 2, pages: 3 };
    for (const body of [
      booksPage(look, [], { ...where, q: "" }).body,
      newspapersPage(look, [{ id: "n1", title: "El Diario" }], where).body,
    ]) {
      expect(body).toContain('aria-label="Páginas"');
      expect(body).toContain('rel="prev">Anterior</a>');
      expect(body).not.toMatch(/>(?:Previous|Next)</);
    }
  });
});
