/**
 * Two of the standard pages' lists (T-205c), so the main menu has somewhere to go: `/newspapers`, the newspaper titles the site shows, and
 * `/deed-of-gift`, the deed forms it offers online. Drawn without script;
 * every value is escaped (D-147). Loaded on first use (public-pages.ts),
 * never at start-up.
 */
import { html, type PageReply } from "./pages.js";
import { arrangedPage, listPage, pageNumbers, type Look } from "./public-pages.js";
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
  return listPage(look, "newspapers", {
    title: heading,
    ...(page > 1 ? { tab: pt(language, "public.newspapers.page_title", { n: String(page) }) } : {}),
    ...(titles.length === 0 ? {} : { lead: pt(language, "public.newspapers.lead") }),
    parts: {
      list:
        titles.length === 0
          ? html`<p class="muted">${pt(language, "public.newspapers.none")}</p>`
          : html`<ul>
              ${titles.map((t) => html`<li><a href="/newspapers/${t.id}">${t.title}</a></li>`)}
            </ul>`,
      page_numbers: pageNumbers(
        page,
        pages,
        (n) => (n === 1 ? "/newspapers" : `/newspapers?page=${String(n)}`),
        language,
      ),
    },
  });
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
  const arranged = arrangedPage(look, "deed");
  return listPage(look, "deed", {
    title: pt(language, "public.deed_forms.title"),
    ...(forms.length === 0 ? {} : { lead: pt(language, "public.deed_forms.lead") }),
    plain: true,
    parts: {
      list:
        forms.length === 0
          ? html`<p>${pt(language, "public.deed_forms.none")}</p>`
          : html`<ul>
              ${forms.map(
                (f) =>
                  html`<li>
                    <a href="/deed-of-gift/${f.templateId}" lang="${f.language}">${f.title}</a>
                  </li>`,
              )}
            </ul>`,
      contact: contact
        ? html`<p>
            <a href="/contact"
              >${arranged?.words("contact") ?? pt(language, "public.deed_forms.contact")}</a
            >
          </p>`
        : "",
    },
  });
}
