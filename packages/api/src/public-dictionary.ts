/**
 * A site's public dictionary (T-175b, D-556): its dictionary entries (the
 * `dictionary-entry` template's records the site shows) A to Z, by
 * language, each with its part of speech, pronunciation, translations and
 * other spellings from its public output, and a recording of its own played
 * on the page by the browser's player (T-141's, no script); and the word
 * lists that hold them. Everything comes through the public reader, so
 * protocols, NAGPRA marks and drafts stay out. Drawn without script; every
 * value is escaped (D-147). Loaded on first use (public-pages.ts), never
 * at start-up.
 */
import type { PublicDictionaryEntry } from "@oculus/core";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { arrangedPage, listPage, pageNumbers, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** One entry as the page shows it: only public output. */
export interface ShownWord {
  readonly id: string;
  readonly title: string;
  /** Its language, as its public Dublin Core names it. */
  readonly language?: string;
  readonly entry?: PublicDictionaryEntry;
  /** Its first recording a browser plays, served from this host. */
  readonly recording?: { readonly fileId: string; readonly mediaType: string };
}

/** One word list as the page links it. */
export interface ShownWordList {
  readonly id: string;
  readonly title: string;
}

/** The address of the dictionary at `letter` (all when undefined) and `page`. */
export function dictionaryHref(letter: string | undefined, page = 1): string {
  const query = [
    ...(letter === undefined ? [] : [`letter=${encodeURIComponent(letter)}`]),
    ...(page === 1 ? [] : [`page=${String(page)}`]),
  ];
  return query.length === 0 ? "/dictionary" : `/dictionary?${query.join("&")}`;
}

/** The words of a page grouped by language, languages in order of first use, unnamed last. */
export function byLanguage(words: readonly ShownWord[]): [string | undefined, ShownWord[]][] {
  const groups = new Map<string | undefined, ShownWord[]>();
  for (const word of words) {
    const key = word.language === undefined || word.language === "" ? undefined : word.language;
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [word]);
    else list.push(word);
  }
  const named = [...groups.entries()].filter(([k]) => k !== undefined);
  named.sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""));
  const unnamed = groups.get(undefined);
  return unnamed === undefined ? named : [...named, [undefined, unnamed]];
}

function wordHtml(language: string | undefined, word: ShownWord): SafeHtml {
  const e = word.entry;
  const about = [e?.partOfSpeech, e?.pronunciation].filter(
    (v): v is string => v !== undefined && v !== "",
  );
  const src = (fileId: string) => `/records/${word.id}/files/${fileId}`;
  const listen = pt(language, "public.dictionary.listen", { word: word.title });
  return html`<li class="dictionary-entry">
    <h3><a href="/records/${word.id}">${word.title}</a></h3>
    ${about.length === 0 ? "" : html`<p class="muted">${about.join(" · ")}</p>`}
    ${
      e?.translations === undefined
        ? ""
        : html`<ul class="dictionary-translations">
            ${e.translations.map((t) => html`<li>${t}</li>`)}
          </ul>`
    }
    ${
      e?.variants === undefined
        ? ""
        : html`<p>
            ${pt(language, "public.dictionary.variants", { list: e.variants.join(", ") })}
          </p>`
    }
    ${
      word.recording === undefined
        ? ""
        : word.recording.mediaType.startsWith("video/")
          ? html`<video
              controls
              preload="none"
              src="${src(word.recording.fileId)}/play"
              aria-label="${listen}"
            >
              <a href="${src(word.recording.fileId)}" download>${listen}</a>
            </video>`
          : html`<audio
              controls
              preload="none"
              src="${src(word.recording.fileId)}/play"
              aria-label="${listen}"
            >
              <a href="${src(word.recording.fileId)}" download>${listen}</a>
            </audio>`
    }
  </li>`;
}

/** The dictionary page: the A to Z, the words by language, the word lists and page numbers. */
export function dictionaryPage(
  look: Look,
  words: readonly ShownWord[],
  where: {
    readonly page: number;
    readonly pages: number;
    readonly letter?: string;
    readonly letters: readonly string[];
    readonly lists: readonly ShownWordList[];
  },
): PageReply {
  const language = look.language;
  const { page, pages, letter } = where;
  const heading =
    letter === undefined
      ? pt(language, "public.dictionary.title")
      : pt(language, "public.dictionary.letter_title", { letter });
  const title =
    page > 1
      ? pt(language, "public.dictionary.page_title", { title: heading, n: String(page) })
      : heading;
  // A letter's link, marked when it is the page shown.
  const letterLink = (href: string, text: string, here: boolean): SafeHtml =>
    here
      ? html`<li><a href="${href}" aria-current="page">${text}</a></li>`
      : html`<li><a href="${href}">${text}</a></li>`;
  const letters =
    where.letters.length === 0
      ? ""
      : html`<nav aria-label="${pt(language, "public.dictionary.letters")}">
          <ul class="dictionary-letters">
            ${letterLink("/dictionary", pt(language, "public.dictionary.all"), letter === undefined)}
            ${where.letters.map((l) => letterLink(dictionaryHref(l), l, l === letter))}
          </ul>
        </nav>`;
  const groups = byLanguage(words);
  const arranged = arrangedPage(look, "dictionary");
  return listPage(look, "dictionary", {
    title: heading,
    tab: title,
    fixed: letter !== undefined,
    lead: pt(language, "public.dictionary.lead"),
    parts: {
      letters,
      list: html`${
        words.length === 0
          ? html`<p class="muted">
              ${
                letter === undefined
                  ? pt(language, "public.dictionary.none")
                  : pt(language, "public.dictionary.none_letter", { letter })
              }
            </p>`
          : groups.map(
              ([name, list]) =>
                html`<section class="dictionary-language">
                  <h2>${name ?? pt(language, "public.dictionary.other_language")}</h2>
                  <ul class="dictionary-list">
                    ${list.map((w) => wordHtml(language, w))}
                  </ul>
                </section>`,
            )
      } `,
      page_numbers: pageNumbers(page, pages, (n) => dictionaryHref(letter, n), language),
      word_lists:
        where.lists.length === 0
          ? ""
          : html`<section class="dictionary-lists" aria-labelledby="dictionary-lists">
              <h2 id="dictionary-lists">
                ${arranged?.words("word_lists") ?? pt(language, "public.dictionary.word_lists")}
              </h2>
              <ul>
                ${where.lists.map((l) => html`<li><a href="/records/${l.id}">${l.title}</a></li>`)}
              </ul>
            </section>`,
    },
  });
}
