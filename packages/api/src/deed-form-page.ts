/**
 * The online deed of gift form on a site's public host (T-067c1, T-067c2a,
 * T-067c2b, on D-150, D-151, D-146 and D-147). It works without script; its
 * one script (`deed-sign-script.ts`) adds the drawing pad and steps.
 *
 * - **What is shown.** The approved version of an approved template the
 *   site offers (`deedFormForSite`, as `system:deed-form`), on the site's
 *   layout: every block a donor may see (never a staff-only section or the
 *   receiving organization's signature), its wording with the merge fields
 *   the page knows filled in (organization, site, today), every value
 *   escaped (D-147). A block shown only for some answers says so beside it
 *   ("Only if …"); left empty, it is not sent, so it is never refused as a
 *   hidden answer. Signatures and initials are typed names, or drawn
 *   where the script runs (T-067c2a). A file block takes photos and files
 *   through the script (T-067c2c2, D-158: each sent at once and held for
 *   this page's seal, their IDs in a hidden `f.<block>` field); without
 *   script it says to send them to the organization separately.
 * - **Steps and languages** (T-067c2b). Each section, split again at its
 *   page breaks, is a step (`<section class="step">`); on a small screen the
 *   script shows one at a time with Back and Next, and without it the whole
 *   form shows. With two or more approved translations offered (D-146), the
 *   top of the form links to each, named in its own language; the form's
 *   wording carries its language (`lang`). The page's own wording (buttons,
 *   hints, problems, the thank-you pages) is in the template's language where
 *   an approved wording exists (T-089, `deed-form-words.ts`), else English;
 *   it says which (`lang`), and the page's own `lang` follows it.
 * - **The form's seal** (D-150): every page carries a token sealed with
 *   this server's own key (HMAC-SHA-256) over the site, the template, its
 *   approved version and the time it was opened. A submit is taken only
 *   with an unbroken seal for that form, opened at least 15 seconds and at
 *   most 24 hours before, with the hidden `website` field left empty (a
 *   honeypot), and within the per-address (5 an hour, an IPv6 /64) and
 *   per-site (100 a day) limits. A refused attempt stores nothing; the
 *   donor sees why in plain words, with what they typed kept.
 * - **Answers** come from the form's fields: `a.<block>` for one value,
 *   `a.<block>.<option>` for each ticked option of a multiple choice, and
 *   `a.<block>.<row>.<column>` for an item list's rows. Empty fields are
 *   left out; core checks the rest against the version shown, and its
 *   problems are shown beside the fields they concern.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  DEED_FORM_LIMITS,
  visibleDeedBlocks,
  type DeedBlock,
  type DeedTemplate,
} from "@oculus/core";
import { ENGLISH_WORDS, type DeedFormWords } from "./deed-form-words.js";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import type { Look } from "./public-pages.js";
import { layout } from "./public-pages.js";

/** Rows an item list offers on the page without script. */
export const ITEM_ROWS = 5;

/** What a form page shows: the form, what the donor typed, and the problems found. */
export interface DeedFormState {
  readonly templateId: string;
  readonly approvedVersion: number;
  readonly template: DeedTemplate;
  readonly organizationName: string;
  readonly siteName: string;
  readonly seal: string;
  /** The fields as sent (on a page shown again after a refusal). */
  readonly fields?: Readonly<Record<string, string>>;
  /** Problems by block ID ("" for the whole form). */
  readonly problems?: Readonly<Record<string, readonly string[]>>;
  /** Where the form is sent; `/deed-of-gift/<templateId>` unless it was opened from a link (T-067d1). */
  readonly action?: string;
  /** The files already sent with this opening of the form (T-067c2c2), shown again. */
  readonly files?: readonly {
    readonly id: string;
    readonly blockId: string;
    readonly name: string;
    readonly size: number;
  }[];
  /** The languages the form is offered in here (T-067c2b); a choice is shown for two or more. */
  readonly languages?: readonly { readonly templateId: string; readonly language: string }[];
  /** The page's own wording (T-089, `deedFormWords`); English when left out. */
  readonly words?: DeedFormWords;
}

const ENGLISH = ENGLISH_WORDS;

/** The page's own wording for this form. */
const wordsOf = (state: { readonly words?: DeedFormWords }): DeedFormWords =>
  state.words ?? ENGLISH;

/**
 * ` lang="…"` for a piece of the page's own wording inside the template's
 * wording, when the two are in different languages (an English fallback on
 * a form in a language with no approved wording); nothing when they agree.
 */
function own(state: DeedFormState): SafeHtml {
  const words = wordsOf(state);
  const template = state.template.language.toLowerCase();
  return template === words.language || template.startsWith(`${words.language}-`)
    ? html``
    : html`lang="${words.language}"`;
}

/** Seals and checks the form's token (D-150) with this server's own key. */
export class FormSeal {
  readonly #key: Buffer;
  constructor(key: Buffer = randomBytes(32)) {
    if (key.length < 32) throw new RangeError("A seal key is at least 32 bytes.");
    this.#key = key;
  }

  #mac(text: string): string {
    return createHmac("sha256", this.#key).update(text).digest("base64url");
  }

  /**
   * A token for this form, opened now (`now` in milliseconds), with a random
   * nonce (S-399), so no two openings share a seal (or the files held for
   * it), and the service can spend each once (D-400).
   */
  seal(form: { siteId: string; templateId: string; version: number }, now: number): string {
    const opened = String(Math.floor(now)).padStart(13, "0");
    const nonce = randomBytes(16).toString("hex");
    const body = `${form.siteId}.${form.templateId}.${String(form.version)}.${opened}.${nonce}`;
    return `${opened}.${nonce}.${this.#mac(body)}`;
  }

  /**
   * Whether `token` is this server's seal for this form, opened between
   * 15 seconds and 24 hours before `now`: `"ok"`, or why not.
   */
  check(
    token: string | undefined,
    form: { siteId: string; templateId: string; version: number },
    now: number,
  ): "ok" | "broken" | "too_soon" | "expired" {
    if (token === undefined || !/^[0-9]{13}\.[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/.test(token)) {
      return "broken";
    }
    const [openedText = "", nonce = "", mac = ""] = token.split(".");
    const opened = Number(openedText);
    const body = `${form.siteId}.${form.templateId}.${String(form.version)}.${openedText}.${nonce}`;
    const expected = Buffer.from(this.#mac(body));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "broken";
    if (now - opened < DEED_FORM_LIMITS.minFillSeconds * 1000) return "too_soon";
    if (now - opened > DEED_FORM_LIMITS.maxFillHours * 3_600_000) return "expired";
    return "ok";
  }
}

/** The merge fields the page can fill before anything is typed. */
function fill(text: string, state: DeedFormState, today: string): string {
  const known: Readonly<Record<string, string>> = {
    "organization.name": state.organizationName,
    "site.name": state.siteName,
    today,
    "gift.date": today,
  };
  return text.replace(/\{\{\s*([a-z]+(?:\.[a-z]+)?)\s*\}\}/g, (whole, name: string) =>
    Object.hasOwn(known, name) ? (known[name] ?? whole) : `[${name.replace(".", " ")}]`,
  );
}

const paragraphs = (text: string): SafeHtml =>
  html`${text
    .split(/\n{2,}/)
    .filter((p) => p.trim() !== "")
    .map((p) => html`<p>${p}</p>`)}`;

/** A file's size for people: "820 KB", "3.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} bytes`;
  if (bytes < 1_000_000) return `${String(Math.round(bytes / 1000))} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** Where a block's answer is shown as typed, after a refusal. */
const value = (state: DeedFormState, name: string): string => state.fields?.[name] ?? "";

function problemsHtml(state: DeedFormState, id: string): SafeHtml {
  const found = state.problems?.[id] ?? [];
  return found.length === 0
    ? html``
    : html`<p class="problem" id="p-${id}" ${own(state)}>${found.join(" ")}</p>`;
}

function conditionNote(state: DeedFormState, block: DeedBlock): SafeHtml {
  const condition = block.showIf;
  if (condition === undefined) return html``;
  const template = state.template;
  const words = wordsOf(state);
  const source = template.sections.flatMap((s) => s.blocks).find((b) => b.id === condition.block);
  const labels = (ids: readonly string[]) =>
    ids.map((id) => source?.options?.find((o) => o.id === id)?.label ?? id).join(` ${words.or} `);
  const name = source?.label ?? words.questionAbove;
  return "is" in condition
    ? html`<p class="muted" ${own(state)}>${words.onlyIf(name, labels(condition.is))}</p>`
    : html`<p class="muted" ${own(state)}>${words.onlyIfNot(name, labels(condition.isNot))}</p>`;
}

function blockHtml(state: DeedFormState, block: DeedBlock, today: string): SafeHtml {
  const name = `a.${block.id}`;
  const label = fill(block.label ?? block.text ?? block.id, state, today);
  // A block shown only for some answers is checked by core, not the browser:
  // marked "(required)", but without `required`, or the form couldn't be sent
  // when its condition doesn't hold.
  const marked = block.required === true;
  const required = marked && block.showIf === undefined;
  const words = wordsOf(state);
  const mark = marked ? html` <span class="muted" ${own(state)}>${words.required}</span>` : "";
  const described = (state.problems?.[block.id]?.length ?? 0) > 0 ? `p-${block.id}` : undefined;
  // Every control says when its answer has a problem, not only the one-line ones (S-1753).
  const wrong =
    described === undefined ? "" : html`aria-describedby="${described}" aria-invalid="true"`;
  // A group can't be marked invalid itself; its words are tied to it.
  const wrongGroup = described === undefined ? "" : html`aria-describedby="${described}"`;
  const input = (type: string, autocomplete: string, max: number) =>
    html`<input
      id="${name}"
      name="${name}"
      type="${type}"
      value="${value(state, name)}"
      maxlength="${max}"
      ${autocomplete === "" ? "" : html`autocomplete="${autocomplete}"`}
      ${required ? html`required` : ""}
      ${wrong}
    />`;
  const field = (control: SafeHtml) =>
    html`<div class="field">
      <label for="${name}">${label}${mark}</label>
      ${conditionNote(state, block)} ${control} ${problemsHtml(state, block.id)}
    </div>`;
  switch (block.type) {
    case "heading":
      return html`<h3>${fill(block.text ?? "", state, today)}</h3>`;
    case "text":
      return html`<div class="deed-text">${paragraphs(fill(block.text ?? "", state, today))}</div>`;
    case "pageBreak":
      // Steps are split at page breaks (stepsOf); nothing of its own is shown.
      return html``;
    case "shortAnswer":
      return field(input("text", "", block.maxLength ?? 200));
    case "name":
      return field(input("text", "name", 200));
    case "email":
      return field(input("email", "email", 254));
    case "phone":
      return field(input("tel", "tel", 40));
    case "date":
      return field(input("date", "", 10));
    case "longAnswer":
    case "address":
      return field(
        html`<textarea
          id="${name}"
          name="${name}"
          rows="4"
          maxlength="${block.maxLength ?? (block.type === "address" ? 1000 : 5000)}"
          ${block.type === "address" ? html`autocomplete="street-address"` : ""}
          ${required ? html`required` : ""}
          ${wrong}
        >
${value(state, name)}</textarea>`,
      );
    case "initials":
    case "signature":
      // A drawing pad goes in .sign when the script runs (T-067c2a); the typed name always works.
      return html`<div class="field">
        <label for="${name}">${label}${mark}</label>
        ${conditionNote(state, block)}
        <div class="sign" data-block="${block.id}"></div>
        <input
          type="hidden"
          id="d.${block.id}"
          name="d.${block.id}"
          value="${drawnSignature(state.fields?.[`d.${block.id}`]) === undefined ? "" : (state.fields?.[`d.${block.id}`] ?? "")}"
        />
        <p class="muted" data-sign-hint="${block.id}" ${own(state)}>${words.typeToSign}</p>
        ${input("text", "name", 200)} ${problemsHtml(state, block.id)}
      </div>`;
    case "agreement":
      return html`<div class="field">
        ${conditionNote(state, block)}
        <input
          id="${name}"
          name="${name}"
          type="checkbox"
          value="yes"
          ${value(state, name) === "yes" ? html`checked` : ""}
          ${required ? html`required` : ""}
          ${wrong}
        />
        <label for="${name}">${fill(block.text ?? block.label ?? "", state, today)}${mark}</label>
        ${problemsHtml(state, block.id)}
      </div>`;
    case "singleChoice":
    case "multipleChoice": {
      const multiple = block.type === "multipleChoice";
      return html`<fieldset class="field" ${wrongGroup}>
        <legend>${label}${mark}</legend>
        ${conditionNote(state, block)}
        ${(block.options ?? []).map((o) => {
          const id = `${name}.${o.id}`;
          const checked = multiple ? value(state, id) === "on" : value(state, name) === o.id;
          return html`<div>
            <input
              id="${id}"
              type="${multiple ? "checkbox" : "radio"}"
              name="${multiple ? id : name}"
              value="${multiple ? "on" : o.id}"
              ${checked ? html`checked` : ""}
            />
            <label for="${id}">${fill(o.label, state, today)}</label>
          </div>`;
        })}
        ${problemsHtml(state, block.id)}
      </fieldset>`;
    }
    case "itemList": {
      const columns = block.columns ?? ["description"];
      return html`<fieldset class="field" ${wrongGroup}>
        <legend>${label}${mark}</legend>
        ${conditionNote(state, block)}
        <table class="items">
          <thead>
            <tr>
              ${columns.map(
                (c) => html`<th scope="col" ${own(state)}>${words.columns[c] ?? c}</th>`,
              )}
            </tr>
          </thead>
          <tbody>
            ${Array.from(
              { length: ITEM_ROWS },
              (_, r) =>
                html`<tr>
                  ${columns.map((c) => {
                    const cell = `${name}.${String(r)}.${c}`;
                    return html`<td>
                      <input
                        name="${cell}"
                        aria-label="${words.cell(words.columns[c] ?? c, r + 1)}"
                        value="${value(state, cell)}"
                        maxlength="1000"
                      />
                    </td>`;
                  })}
                </tr>`,
            )}
          </tbody>
        </table>
        ${problemsHtml(state, block.id)}
      </fieldset>`;
    }
    case "file": {
      // Files go up one at a time through the form's script (T-067c2c2, D-158),
      // held for this page's seal; without script, the donor sends them separately.
      const held = (state.files ?? []).filter((f) => f.blockId === block.id);
      return html`<div class="field">
        <label for="file.${block.id}">${label}${mark}</label>
        ${conditionNote(state, block)}
        <div class="files" data-block="${block.id}">
          <ul class="file-list">
            ${held.map(
              (f) =>
                html`<li data-file-id="${f.id}" data-file-name="${f.name}">
                  ${f.name} <span class="muted">(${sizeText(f.size)})</span>
                </li>`,
            )}
          </ul>
          <p class="muted" data-files-hint="${block.id}" ${own(state)}>
            ${words.filesWithoutScript(state.organizationName)}
          </p>
          <p class="file-status" role="status" aria-live="polite" ${own(state)}></p>
        </div>
        <input
          type="hidden"
          id="f.${block.id}"
          name="f.${block.id}"
          value="${held.map((f) => f.id).join(",")}"
        />
        ${problemsHtml(state, block.id)}
      </div>`;
    }
  }
}

/**
 * A language's name in that language ("Español" for `es`), so a donor finds
 * their own; the tag itself when the name isn't known.
 */
export function languageName(tag: string): string {
  try {
    const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag);
    if (name === undefined || name === "") return tag;
    return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
  } catch {
    return tag;
  }
}

/** The choice of language at the top of the form (T-067c2b, D-146): plain links, one per language. */
function languageChoice(state: DeedFormState): SafeHtml {
  const languages = state.languages ?? [];
  if (languages.length < 2) return html``;
  return html`<nav class="languages" aria-label="${wordsOf(state).languages}">
    <ul>
      ${languages.map((l) =>
        l.templateId === state.templateId
          ? html`<li>
              <a href="/deed-of-gift/${l.templateId}" lang="${l.language}" aria-current="page"
                >${languageName(l.language)}</a
              >
            </li>`
          : html`<li>
              <a href="/deed-of-gift/${l.templateId}" lang="${l.language}" hreflang="${l.language}"
                >${languageName(l.language)}</a
              >
            </li>`,
      )}
    </ul>
  </nav>`;
}

/** One step of the form: part of a section, up to its next page break. */
interface Step {
  readonly title: string;
  /** The first step of its section shows the section's title. */
  readonly first: boolean;
  readonly blocks: readonly DeedBlock[];
}

/**
 * The form's steps (T-067c2b): each section, split again at its page breaks
 * (DEED_TEMPLATES.md: "sections … become steps on a phone"; "Page break:
 * starts a new step on small screens"). Steps with nothing shown are left out.
 */
export function stepsOf(
  sections: readonly { readonly title: string; readonly blocks: readonly DeedBlock[] }[],
  shown: ReadonlySet<string>,
): Step[] {
  const steps: Step[] = [];
  for (const section of sections) {
    let chunk: DeedBlock[] = [];
    let first = true;
    const close = () => {
      if (chunk.length === 0) return;
      steps.push({ title: section.title, first, blocks: chunk });
      first = false;
      chunk = [];
    };
    for (const block of section.blocks) {
      if (block.type === "pageBreak") close();
      else if (shown.has(block.id)) chunk.push(block);
    }
    close();
  }
  return steps;
}

/** Where the form's script is served in a wording's language: `sign.js` in English, `sign.<language>.js` otherwise. */
export function signScriptPath(language: string): string {
  return language === "en" ? "/deed-of-gift/sign.js" : `/deed-of-gift/sign.${language}.js`;
}

/** The form page: 200, or 422 shown again with the problems. */
export function deedFormPage(
  look: Look,
  state: DeedFormState,
  today: string,
  status: 200 | 422 | 429 = 200,
): PageReply {
  // Every block a donor may see: those shown at once, and those shown only for some answers.
  const blocks = visibleDeedBlocks(state.template, {}).concat(conditionalBlocks(state.template));
  const general = state.problems?.[""] ?? [];
  const sections = state.template.sections.filter((s) => s.staffOnly !== true);
  const shown = new Set(blocks.map((b) => b.id));
  const words = wordsOf(state);
  return pageReply(
    status,
    layout(look, {
      title: state.template.title,
      lang: words.language,
      skip: words.skip,
      poweredBy: words.poweredBy,
      main: html`${languageChoice(state)}
        <h1 lang="${state.template.language}">${state.template.title}</h1>
        ${
          general.length > 0 || Object.keys(state.problems ?? {}).length > 0
            ? html`<div class="panel problem" role="alert">
                <p>${words.anotherLook}</p>
                ${general.map((g) => html`<p>${g}</p>`)}
              </div>`
            : ""
        }
        <form
          method="post"
          action="${state.action ?? `/deed-of-gift/${state.templateId}`}"
          class="deed-form"
        >
          <input type="hidden" name="seal" value="${state.seal}" />
          <div class="trap" aria-hidden="true">
            <label for="website">${words.leaveEmpty}</label>
            <input id="website" name="website" type="text" tabindex="-1" autocomplete="off" />
          </div>
          ${stepsOf(sections, shown).map(
            (step) =>
              html`<section
                class="panel step"
                lang="${state.template.language}"
                data-step-title="${fill(step.title, state, today)}"
              >
                ${step.first ? html`<h2>${fill(step.title, state, today)}</h2>` : ""}
                ${step.blocks.map((b) => blockHtml(state, b, today))}
              </section>`,
          )}
          <div class="send">
            <p><button type="submit">${words.send}</button></p>
            <p class="send-status" role="status" aria-live="polite" ${own(state)}></p>
          </div>
        </form>
        <script src="${signScriptPath(words.language)}"></script>`,
    }),
    { script: true },
  );
}

/** Blocks shown only for some answers (they appear with a note, and are sent only when filled). */
function conditionalBlocks(template: DeedTemplate): DeedBlock[] {
  return template.sections
    .filter((s) => s.staffOnly !== true)
    .flatMap((s) => s.blocks)
    .filter(
      (b) => b.showIf !== undefined && !(b.type === "signature" && b.signer === "representative"),
    );
}

/**
 * A drawn signature as the pad sends it: JSON of at most 200,000 characters
 * (core checks its shape and D-150's bounds); `undefined` for none or one
 * that can't be read, so the typed name counts instead.
 */
function drawnSignature(text: string | undefined): unknown {
  if (text === undefined || text === "" || text.length > 200_000) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The donor's answers from the form's fields (empty ones left out), keyed by block. */
export function answersFromForm(
  template: DeedTemplate,
  fields: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  for (const block of template.sections.flatMap((s) => s.blocks)) {
    const name = `a.${block.id}`;
    const one = fields[name]?.trim();
    switch (block.type) {
      case "heading":
      case "text":
      case "pageBreak":
      case "file": {
        // The IDs of the files held for this form (T-067c2c2); the service checks each.
        const ids = (fields[`f.${block.id}`] ?? "")
          .split(",")
          .map((id) => id.trim())
          .filter((id) => id !== "")
          .slice(0, 50);
        if (ids.length > 0) answers[block.id] = ids;
        break;
      }
      case "signature":
      case "initials": {
        // Drawn (T-067c2a), when the pad sent strokes; else the typed name.
        const drawn = drawnSignature(fields[`d.${block.id}`]);
        if (drawn !== undefined) answers[block.id] = drawn;
        else if (one !== undefined && one !== "") answers[block.id] = { kind: "typed", name: one };
        break;
      }
      case "agreement":
        if (fields[name] === "yes") answers[block.id] = true;
        break;
      case "multipleChoice": {
        const picked = (block.options ?? [])
          .filter((o) => fields[`${name}.${o.id}`] === "on")
          .map((o) => o.id);
        if (picked.length > 0) answers[block.id] = picked;
        break;
      }
      case "itemList": {
        const columns = block.columns ?? ["description"];
        const rows: Record<string, string>[] = [];
        for (let r = 0; r < ITEM_ROWS; r++) {
          const row: Record<string, string> = {};
          for (const c of columns) {
            const cell = fields[`${name}.${String(r)}.${c}`]?.trim();
            if (cell !== undefined && cell !== "") row[c] = cell;
          }
          if (Object.keys(row).length > 0) rows.push(row);
        }
        if (rows.length > 0) answers[block.id] = rows;
        break;
      }
      case "longAnswer":
      case "address": {
        const text = fields[name];
        if (text !== undefined && text.trim() !== "")
          answers[block.id] = text.replace(/\r\n/g, "\n").trim();
        break;
      }
      default:
        if (one !== undefined && one !== "") answers[block.id] = one;
    }
  }
  return answers;
}

/** The thank-you page after a form is taken. */
export function deedReceivedPage(
  look: Look,
  form: { readonly title: string; readonly organizationName: string },
  received: { readonly signedAt: string; readonly digest: string },
  words: DeedFormWords = ENGLISH,
): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: words.thankYou,
      lang: words.language,
      skip: words.skip,
      poweredBy: words.poweredBy,
      main: html`<h1>${words.thankYou}</h1>
        <div class="panel" role="status">
          <p>
            ${words.received(
              form.organizationName,
              form.title,
              received.signedAt.slice(0, 10),
              received.signedAt.slice(11, 16),
            )}
          </p>
          <p>
            ${words.keepReference} <strong>${received.digest.slice(0, 16)}</strong>.
            ${words.staffWillReview}
          </p>
        </div>`,
    }),
  );
}

/**
 * Tablet mode's page after a form is sent (T-067d2): staff handed the
 * tablet to a donor in person, so the next person to see the screen may be
 * someone else. It thanks the donor and asks for the tablet back, and shows
 * nothing of what was sent: no name, no reference, no link back to the form
 * (its link is used up, so going back opens nothing either).
 */
export function deedHandBackPage(
  look: Look,
  organizationName: string,
  words: DeedFormWords = ENGLISH,
): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: words.thankYou,
      lang: words.language,
      skip: words.skip,
      poweredBy: words.poweredBy,
      main: html`<h1>${words.thankYou}</h1>
        <div class="panel" role="status">
          <p>${words.receivedForm(organizationName)}</p>
          <p><strong>${words.handBack}</strong></p>
        </div>`,
    }),
  );
}
