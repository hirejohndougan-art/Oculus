/**
 * Two of the standard pages' lists (T-205c), so the main menu has somewhere
 * to go: `/newspapers`, the newspaper titles the site shows, and
 * `/deed-of-gift`, the deed forms it offers online. Drawn without script;
 * every value is escaped (D-147). Loaded on first use (public-pages.ts),
 * never at start-up.
 */
import { html, pageReply, type PageReply } from "./pages.js";
import { layout, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** The newspaper titles, each linking to its list of issues. */
export function newspapersPage(
  look: Look,
  titles: readonly { readonly id: string; readonly title: string }[],
  where: { readonly page: number; readonly pages: number },
): PageReply {
  const language = look.language;
  const { page, pages } = where;
  const heading = pt(language, "public.newspapers.title");
  return pageReply(
    200,
    layout(look, {
      title: page > 1 ? pt(language, "public.newspapers.page_title", { n: String(page) }) : heading,
      main: html`<h1>${heading}</h1>
        ${
          titles.length === 0
            ? html`<p class="muted">${pt(language, "public.newspapers.none")}</p>`
            : html`<p class="muted">${pt(language, "public.newspapers.lead")}</p>
                <ul>
                  ${titles.map((t) => html`<li><a href="/newspapers/${t.id}">${t.title}</a></li>`)}
                </ul>`
        }
        ${pageNumbers(page, pages, (n) => (n === 1 ? "/newspapers" : `/newspapers?page=${String(n)}`))}`,
    }),
  );
}

/** The deed forms the site offers, or that it has none, with the way to its Contact page if it has one. */
export function deedFormsPage(
  look: Look,
  forms: readonly {
    readonly templateId: string;
    readonly title: string;
    readonly language: string;
  }[],
  contact: boolean,
): PageReply {
  const language = look.language;
  const heading = pt(language, "public.deed_forms.title");
  return pageReply(
    200,
    layout(look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        ${
          forms.length === 0
            ? html`<p>${pt(language, "public.deed_forms.none")}</p>`
            : html`<p>${pt(language, "public.deed_forms.lead")}</p>
                <ul>
                  ${forms.map(
                    (f) =>
                      html`<li>
                        <a href="/deed-of-gift/${f.templateId}" lang="${f.language}">${f.title}</a>
                      </li>`,
                  )}
                </ul>`
        }
        ${
          contact
            ? html`<p><a href="/contact">${pt(language, "public.deed_forms.contact")}</a></p>`
            : ""
        }`,
    }),
  );
}
