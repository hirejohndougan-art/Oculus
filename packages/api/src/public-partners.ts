/**
 * Partner collections on the public sites (T-216, D-1470): one page, apart
 * from the site's own records, with the partners staff turned on and a search
 * of what was collected from them. Each record says whose it is, carries the
 * partner's credit and leads to the partner's own page for it; it has no page
 * here, and no list, search or count of the site's own ever holds it. With no
 * partner on there is no such page. Every value is escaped; an address is only
 * ever http or https (core and the database both check it). Loaded on first
 * use, never at start-up.
 */
import type { PublicPartner, PublicPartnerRecord } from "@oculus/db/partner-collections";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** How many of their records one page lists. */
export const PARTNER_RECORDS_ON_A_PAGE = 24;
/** The longest search read. */
export const MAX_PARTNER_SEARCH = 200;

export interface AskedPartners {
  readonly partner?: string;
  readonly text: string;
  readonly page: number;
}

/** What a request for the page asks for; undefined for an address no link or form of ours makes. */
export function askedPartners(url: string): AskedPartners | undefined {
  const query = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "");
  for (const key of ["partner", "q", "page"]) if (query.getAll(key).length > 1) return undefined;
  const partner = query.get("partner") ?? "";
  const page = query.get("page") ?? "1";
  const text = (query.get("q") ?? "").trim();
  if (partner !== "" && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(partner)) {
    return undefined;
  }
  if (!/^[1-9]\d{0,3}$/.test(page) || text.length > MAX_PARTNER_SEARCH) return undefined;
  return { ...(partner === "" ? {} : { partner }), text, page: Number(page) };
}

const hrefOf = (asked: Omit<AskedPartners, "page">, page = 1): string => {
  const query = new URLSearchParams({
    ...(asked.partner === undefined ? {} : { partner: asked.partner }),
    ...(asked.text === "" ? {} : { q: asked.text }),
    ...(page === 1 ? {} : { page: String(page) }),
  }).toString();
  return query === "" ? "/partners" : `/partners?${query}`;
};

/** The most of a description shown in the list. */
const SHOWN_DESCRIPTION = 300;
const shortened = (text: string): string => {
  const letters = Array.from(text);
  return letters.length <= SHOWN_DESCRIPTION
    ? text
    : `${letters
        .slice(0, SHOWN_DESCRIPTION)
        .join("")
        .replace(/\s+\S*$/, "")}…`;
};

function recordHtml(
  record: PublicPartnerRecord,
  partner: PublicPartner,
  language?: string,
): SafeHtml {
  const { creators, dates, types, description, rights } = record.details;
  const facts = [...(creators ?? []).slice(0, 3), dates?.[0], types?.[0]].filter(
    (f) => f !== undefined,
  );
  return html`<li class="partner-record">
    <h3>${record.title}</h3>
    ${facts.length === 0 ? "" : html`<p>${facts.join(" · ")}</p>`}
    ${description === undefined ? "" : html`<p>${shortened(description)}</p>`}
    <p class="muted">${partner.credit}</p>
    ${rights?.[0] === undefined ? "" : html`<p class="muted">${shortened(rights[0])}</p>`}
    <p>
      <a href="${record.url ?? partner.home}" rel="external noopener"
        >${pt(
          language,
          record.url === undefined ? "public.partners.see_site" : "public.partners.see_record",
          { title: record.title, partner: partner.name },
        )}</a
      >
    </p>
  </li>`;
}

/** The page; undefined for a partner or a page of the list there isn't. */
export function partnersPage(
  look: Look,
  partners: readonly PublicPartner[],
  asked: AskedPartners,
  /** What was found, when the visitor searched or chose a partner. */
  found: { readonly total: number; readonly records: readonly PublicPartnerRecord[] } | undefined,
): PageReply | undefined {
  const { language } = look;
  const byId = new Map(partners.map((p) => [p.id, p]));
  const chosen = asked.partner === undefined ? undefined : byId.get(asked.partner);
  if (asked.partner !== undefined && chosen === undefined) return undefined;
  const pages = Math.max(1, Math.ceil((found?.total ?? 0) / PARTNER_RECORDS_ON_A_PAGE));
  if (asked.page > pages) return undefined;
  const visit = (p: PublicPartner) =>
    html`<a href="${p.home}" rel="external noopener"
      >${pt(language, "public.partners.visit", { partner: p.name })}</a
    >`;
  const filters = html`<form class="partner-search" action="/partners" method="get" role="search">
    ${chosen === undefined ? "" : html`<input type="hidden" name="partner" value="${chosen.id}" />`}
    <label
      >${
        chosen === undefined
          ? pt(language, "public.partners.search")
          : pt(language, "public.partners.search_one", { partner: chosen.name })
      } <input type="search" name="q" value="${asked.text}" maxlength="${MAX_PARTNER_SEARCH}"
    /></label>
    <button type="submit">${pt(language, "public.partners.search_button")}</button>
  </form>`;
  const list =
    found === undefined
      ? html`<ul class="contents partner-list">
          ${partners.map(
            (p) =>
              html`<li>
                <h2>${p.name}</h2>
                ${
                  p.about === undefined
                    ? ""
                    : p.about
                        .split(/\n{2,}/)
                        .filter((t) => t.trim() !== "")
                        .map((t) => html`<p>${t}</p>`)
                }
                <p>
                  ${
                    p.records === 0
                      ? pt(language, "public.partners.not_yet")
                      : html`<a href="${hrefOf({ partner: p.id, text: "" })}"
                          >${pt(language, "public.partners.browse", { count: p.records, partner: p.name })}</a
                        >`
                  }
                </p>
                <p>${visit(p)}</p>
              </li>`,
          )}
        </ul>`
      : html`${chosen === undefined ? "" : html`<p>${visit(chosen)}</p>`}
          <h2 role="status">${pt(language, "public.partners.found", { count: found.total })}</h2>
          ${
            found.records.length === 0
              ? ""
              : html`<ol
                  class="contents partner-records"
                  start="${(asked.page - 1) * PARTNER_RECORDS_ON_A_PAGE + 1}"
                >
                  ${found.records.map((r) => {
                    const partner = byId.get(r.partner);
                    return partner === undefined ? "" : recordHtml(r, partner, language);
                  })}
                </ol>`
          }
          <p><a href="/partners">${pt(language, "public.partners.all")}</a></p>`;
  return listPage(look, "partners", {
    title:
      chosen === undefined
        ? pt(language, "public.partners.title")
        : pt(language, "public.partners.title_one", { partner: chosen.name }),
    fixed: chosen !== undefined,
    lead:
      chosen === undefined
        ? pt(language, "public.partners.lead", { site: look.siteName })
        : pt(language, "public.partners.lead_one", { partner: chosen.name, site: look.siteName }),
    suffix: asked.page === 1 ? "" : pt(language, "public.search.page_suffix", { page: asked.page }),
    parts: {
      filters,
      list,
      page_numbers: pageNumbers(asked.page, pages, (n) => hrefOf(asked, n), language),
    },
  });
}
