/**
 * Lessons on the public sites (T-209d, D-1102): what a lesson's page has
 * beside its own content, its printable version, and the Lessons list, which
 * visitors narrow by grade and subject with plain links and a form (no
 * script). Every value is escaped; a record is shown only while it is public
 * on the site. Loaded on first use, never at start-up.
 */
import type { SitePage } from "@oculus/core";
import type { LessonsFound } from "@oculus/db/lessons";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { listPage, pageNumbers, type Look, type PageImage } from "./public-pages.js";
import { pictureSrc, recordHref } from "./public-sites.js";
import { pt } from "./public-words.js";

type Lesson = NonNullable<SitePage["lesson"]>;

/** How many lessons one page lists. */
export const LESSONS_ON_A_PAGE = 24;

/** "K" or "3", as a visitor reads a grade. */
const gradeWord = (grade: number, language?: string): string =>
  grade === 0 ? pt(language, "public.lessons.kindergarten") : String(grade);

/** "Grade 3", "Grades 3 to 5". */
export function gradesWords(
  grades: { readonly from: number; readonly to: number },
  language?: string,
): string {
  const { from, to } = grades;
  if (from === to) {
    return from === 0
      ? gradeWord(0, language)
      : pt(language, "public.lessons.grade", { grade: String(from) });
  }
  return pt(language, "public.lessons.grades", {
    from: gradeWord(from, language),
    to: String(to),
  });
}

/** What goes above and below a lesson's own content. */
export function lessonHtml(
  look: Look,
  page: { readonly address: string; readonly lesson: Lesson },
  shown: {
    /** The titles of its records that are public on the site. */
    readonly titles: ReadonlyMap<string, string>;
    readonly images: ReadonlyMap<string, PageImage>;
    /** What the page may show: another site's item, in an exhibit (T-207j), leads to its page there. */
    readonly records: ReadonlySet<string>;
    /** The words that say which site such an item is from. */
    readonly from: (id: string) => SafeHtml | "";
    /** The printable version, which needs no link to itself. */
    readonly print: boolean;
  },
): { readonly top: SafeHtml; readonly bottom: SafeHtml } {
  const { language } = look;
  const { lesson } = page;
  const fact = (name: string, value: string) =>
    html`<div>
      <dt>${pt(language, `public.lessons.${name}`)}</dt>
      <dd>${value}</dd>
    </div>`;
  const records = lesson.records.flatMap((id) => {
    const title = shown.titles.get(id);
    return title === undefined ? [] : [{ id, title, image: shown.images.get(id) }];
  });
  return {
    top: html`<dl class="item-facts lesson-facts">
        ${fact("for", gradesWords(lesson.grades, language))} ${fact("subject", lesson.subject)}
        ${lesson.time === undefined ? "" : fact("time", lesson.time)}
      </dl>
      ${
        shown.print
          ? ""
          : html`<p class="lesson-print">
              <a href="${page.address}?print=1">${pt(language, "public.lessons.print")}</a>
            </p>`
      }
      ${
        lesson.goals.length === 0
          ? ""
          : html`<section class="lesson-goals">
              <h2>${pt(language, "public.lessons.goals")}</h2>
              <ul>
                ${lesson.goals.map((goal) => html`<li>${goal}</li>`)}
              </ul>
            </section>`
      }`,
    bottom: html`${
      lesson.activities.length === 0
        ? ""
        : html`<section class="lesson-activities">
            <h2>${pt(language, "public.lessons.activities")}</h2>
            <ol>
              ${lesson.activities.map(
                (activity) =>
                  html`<li>
                    <h3>${activity.title}</h3>
                    ${(activity.text ?? "")
                      .split(/\n{2,}/)
                      .filter((p) => p !== "")
                      .map(
                        (p) =>
                          html`<p>
                            ${p.split("\n").map((l, i) => (i === 0 ? l : html`<br />${l}`))}
                          </p>`,
                      )}
                  </li>`,
              )}
            </ol>
          </section>`
    }
    ${
      records.length === 0
        ? ""
        : html`<section class="lesson-records">
            <h2>${pt(language, "public.lessons.records")}</h2>
            <ul class="home-cards">
              ${records.map(
                ({ id, title, image }) =>
                  html`<li>
                    <a href="${recordHref(shown.records, id) ?? `/records/${id}`}"
                      >${
                        image === undefined
                          ? ""
                          : html`<img
                              class="home-card-picture"
                              src="${pictureSrc(shown.records, image.recordId, image.fileId, true)}"
                              alt=""
                            />`
                      }<span class="home-card-title">${title}</span></a
                    >${shown.from(id)}
                  </li>`,
              )}
            </ul>
          </section>`
    }`,
  };
}

export interface AskedLessons {
  readonly grade?: number;
  readonly subject?: string;
  readonly page: number;
}

/** What a request for the list asks for; undefined for an address no link or form of ours makes. */
export function askedLessons(url: string): AskedLessons | undefined {
  const query = new URLSearchParams(/\?([^#]*)/.exec(url)?.[1] ?? "");
  const one = (name: string): string | undefined => {
    const all = query.getAll(name);
    return all.length > 1 ? "\u0000" : all[0];
  };
  const grade = one("grade");
  const subject = one("subject")?.trim();
  const page = one("page");
  if (grade !== undefined && grade !== "" && !/^(?:[0-9]|1[0-2])$/.test(grade)) return undefined;
  // eslint-disable-next-line no-control-regex
  if (subject !== undefined && (subject.length > 60 || /[\u0000-\u001f\u007f]/.test(subject))) {
    return undefined;
  }
  if (page !== undefined && !/^[1-9][0-9]{0,4}$/.test(page)) return undefined;
  return {
    ...(grade === undefined || grade === "" ? {} : { grade: Number(grade) }),
    ...(subject === undefined || subject === "" ? {} : { subject }),
    page: page === undefined ? 1 : Number(page),
  };
}

const lessonsHref = (asked: Omit<AskedLessons, "page">, page = 1): string => {
  const query = new URLSearchParams({
    ...(asked.grade === undefined ? {} : { grade: String(asked.grade) }),
    ...(asked.subject === undefined ? {} : { subject: asked.subject }),
    ...(page === 1 ? {} : { page: String(page) }),
  }).toString();
  return query === "" ? "/lessons" : `/lessons?${query}`;
};

/** The Lessons list; undefined for a page there isn't. */
export function lessonsPage(
  look: Look,
  found: LessonsFound,
  asked: AskedLessons,
): PageReply | undefined {
  const { language } = look;
  const pages = Math.max(1, Math.ceil(found.total / LESSONS_ON_A_PAGE));
  if (asked.page > pages) return undefined;
  const all = pt(language, "public.lessons.any");
  const narrowed = asked.grade !== undefined || asked.subject !== undefined;
  const filters =
    found.grades.length === 0
      ? ""
      : html`<form class="lesson-filters" action="/lessons" method="get">
          <label
            >${pt(language, "public.lessons.for")}
            <select name="grade">
              <option value="">${all}</option>
              ${found.grades.map(
                (g) =>
                  html`<option value="${g}" ${g === asked.grade ? "selected" : ""}>
                    ${gradesWords({ from: g, to: g }, language)}
                  </option>`,
              )}
            </select></label
          >
          <label
            >${pt(language, "public.lessons.subject")}
            <select name="subject">
              <option value="">${all}</option>
              ${found.subjects.map(
                (s) =>
                  html`<option
                    value="${s}"
                    ${s.toLowerCase() === asked.subject?.toLowerCase() ? "selected" : ""}
                  >
                    ${s}
                  </option>`,
              )}
            </select></label
          >
          <button type="submit">${pt(language, "public.lessons.show")}</button>
        </form>`;
  return listPage(look, "lessons", {
    title: pt(language, "public.lessons.title"),
    ...(found.grades.length === 0 ? {} : { lead: pt(language, "public.lessons.lead") }),
    suffix: asked.page === 1 ? "" : pt(language, "public.search.page_suffix", { page: asked.page }),
    parts: {
      filters,
      list:
        found.lessons.length === 0
          ? html`<p role="status">
              ${pt(language, narrowed ? "public.lessons.none_like_it" : "public.lessons.none")}
              ${narrowed ? html`<a href="/lessons">${pt(language, "public.lessons.see_all")}</a>` : ""}
            </p>`
          : html`<ul class="contents lesson-list">
              ${found.lessons.map(
                (l) =>
                  html`<li>
                    <a href="${l.address}">${l.title}</a>
                    <span class="muted"
                      >${[gradesWords(l, language), l.subject, ...(l.time === null ? [] : [l.time])].join(" · ")}</span
                    >
                  </li>`,
              )}
            </ul>`,
      page_numbers: pageNumbers(asked.page, pages, (n) => lessonsHref(asked, n), language),
    },
  });
}
