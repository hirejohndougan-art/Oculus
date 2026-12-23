/**
 * A site's people on its public pages (T-201, D-730): the "People" block a
 * page may hold, `/profiles` (everyone, by group) and `/profiles/<name>`
 * (one person). Drawn only from `public_site_personnel`'s answer (0824),
 * checked again by core, so a field someone has not turned on is never here
 * to draw. Every value is text, escaped. Loaded with `import()` when a page
 * asks for it.
 */
import { peopleByType, type PersonnelType, type PublicPerson } from "@oculus/core/personnel";
import { html, type SafeHtml } from "./pages.js";
import { pt } from "./public-words.js";

/** The most photos one page reads. */
export const MAX_PERSONNEL_PHOTOS = 100;

/** A photo the site may serve now: one of its own images, with its description there. */
export interface PersonPhoto {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
}

export interface SitePeople {
  readonly types: readonly PersonnelType[];
  readonly people: readonly PublicPerson[];
  /** By media ID; one that isn't here isn't shown. */
  readonly photos: ReadonlyMap<string, PersonPhoto>;
}

function photoOf(person: PublicPerson, data: SitePeople): SafeHtml | "" {
  const photo =
    person.photoMediaId === undefined ? undefined : data.photos.get(person.photoMediaId);
  return photo === undefined
    ? ""
    : html`<img
        src="${photo.src}"
        alt="${photo.alt}"
        width="${photo.width}"
        height="${photo.height}"
        loading="lazy"
      />`;
}

function cards(people: readonly PublicPerson[], data: SitePeople): SafeHtml {
  return html`<ul class="people-cards">
    ${people.map(
      (p) =>
        html`<li>
          ${photoOf(p, data)}
          <a href="/profiles/${p.slug}">${p.name}</a>
          ${p.title === undefined ? "" : html`<span>${p.title}</span>`}
        </li>`,
    )}
  </ul>`;
}

/**
 * The block: one group under its heading, or every group under its own;
 * nothing at all while nobody it would show is listed.
 */
export function personnelBlockHtml(
  block: { readonly heading?: string; readonly group?: string },
  data: SitePeople,
): SafeHtml | "" {
  const groups = peopleByType(data.types, data.people, block.group);
  if (groups.length === 0) return "";
  if (block.group !== undefined) {
    return html`<section class="page-people">
      ${groups.map(
        (g) =>
          html`<h2>${block.heading ?? g.type.plural}</h2>
            ${cards(g.people, data)}`,
      )}
    </section>`;
  }
  // The groups' headings are one level under the block's own, when it has one.
  const heading = (words: string) =>
    block.heading === undefined ? html`<h2>${words}</h2>` : html`<h3>${words}</h3>`;
  return html`<section class="page-people">
    ${block.heading === undefined ? "" : html`<h2>${block.heading}</h2>`}
    ${groups.map((g) => html`${heading(g.type.plural)} ${cards(g.people, data)}`)}
  </section>`;
}

/** What `/profiles` shows, or undefined while nobody is listed. */
export function peoplePageHtml(
  data: SitePeople,
  language: string | undefined,
): { title: string; main: SafeHtml } | undefined {
  const all = personnelBlockHtml({}, data);
  if (all === "") return undefined;
  const title = pt(language, "public.people.title");
  return {
    title,
    main: html`<h1>${title}</h1>
      ${all}`,
  };
}

function yearsWords(person: PublicPerson, language: string | undefined): string | undefined {
  const { since, until } = person;
  if (since !== undefined && until !== undefined) {
    return since === until ? String(since) : `${String(since)}–${String(until)}`;
  }
  if (since !== undefined) return pt(language, "public.people.since_year", { year: String(since) });
  if (until !== undefined) return pt(language, "public.people.until_year", { year: String(until) });
  return undefined;
}

/** One person's page: only what they have turned on. */
export function profilePageHtml(
  person: PublicPerson,
  data: SitePeople,
  language: string | undefined,
): { title: string; main: SafeHtml } {
  const type = data.types.find((t) => t.key === person.type)?.name;
  const years = yearsWords(person, language);
  const row = (key: string, value: SafeHtml | string | undefined): SafeHtml | "" =>
    value === undefined
      ? ""
      : html`<dt>${pt(language, `public.people.${key}`)}</dt>
          <dd>${value}</dd>`;
  const facts = [
    row("years", years),
    row("expertise", person.expertise?.join(", ")),
    row(
      "email",
      person.email === undefined
        ? undefined
        : html`<a href="mailto:${person.email}">${person.email}</a>`,
    ),
    row("phone", person.phone),
    row(
      "website",
      person.website === undefined
        ? undefined
        : html`<a href="${person.website}" rel="noopener nofollow">${person.website}</a>`,
    ),
  ].filter((r) => r !== "");
  return {
    title: person.name,
    main: html`<article class="person-page">
      <h1>${person.name}</h1>
      <p class="muted">${[person.title, type].filter((v) => v !== undefined).join(" · ")}</p>
      ${photoOf(person, data)} ${(person.biography ?? []).map((p) => html`<p>${p}</p>`)}
      ${facts.length === 0 ? "" : html`<dl class="institution-details">${facts}</dl>`}
      <p><a href="/profiles">${pt(language, "public.people.all")}</a></p>
    </article>`,
  };
}
