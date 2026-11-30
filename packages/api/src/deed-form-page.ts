/**
 * The online deed of gift form on a site's public host, without script
 * (T-067c1, on D-150, D-151 and D-147).
 *
 * - **What is shown.** The approved version of an approved template the
 *   site offers (`deedFormForSite`, as `system:deed-form`), on the site's
 *   layout: every block a donor may see (never a staff-only section or the
 *   receiving organization's signature), its wording with the merge fields
 *   the page knows filled in (organization, site, today), every value
 *   escaped (D-147). A block shown only for some answers says so beside it
 *   ("Only if …"); left empty, it is not sent, so it is never refused as a
 *   hidden answer. Signatures and initials are typed names here (the
 *   accessible way, D-150); drawing one, steps on small screens, languages
 *   and files are T-067c2's. A file block says files can be sent to the
 *   organization separately.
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

  /** A token for this form, opened now (`now` in milliseconds). */
  seal(form: { siteId: string; templateId: string; version: number }, now: number): string {
    const body = `${form.siteId}.${form.templateId}.${String(form.version)}.${String(now)}`;
    return `${String(now)}.${this.#mac(body)}`;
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
    if (token === undefined || !/^[0-9]{13}\.[A-Za-z0-9_-]{43}$/.test(token)) return "broken";
    const [openedText = "", mac = ""] = token.split(".");
    const opened = Number(openedText);
    const body = `${form.siteId}.${form.templateId}.${String(form.version)}.${openedText}`;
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

/** Where a block's answer is shown as typed, after a refusal. */
const value = (state: DeedFormState, name: string): string => state.fields?.[name] ?? "";

function problemsHtml(state: DeedFormState, id: string): SafeHtml {
  const found = state.problems?.[id] ?? [];
  return found.length === 0 ? html`` : html`<p class="problem" id="p-${id}">${found.join(" ")}</p>`;
}

function conditionNote(template: DeedTemplate, block: DeedBlock): SafeHtml {
  const condition = block.showIf;
  if (condition === undefined) return html``;
  const source = template.sections.flatMap((s) => s.blocks).find((b) => b.id === condition.block);
  const labels = (ids: readonly string[]) =>
    ids.map((id) => source?.options?.find((o) => o.id === id)?.label ?? id).join(" or ");
  const name = source?.label ?? "the question above";
  return "is" in condition
    ? html`<p class="muted">Only if your answer to “${name}” is ${labels(condition.is)}.</p>`
    : html`<p class="muted">Only if your answer to “${name}” isn't ${labels(condition.isNot)}.</p>`;
}

function blockHtml(state: DeedFormState, block: DeedBlock, today: string): SafeHtml {
  const name = `a.${block.id}`;
  const label = fill(block.label ?? block.text ?? block.id, state, today);
  // A block shown only for some answers is checked by core, not the browser:
  // marked "(required)", but without `required`, or the form couldn't be sent
  // when its condition doesn't hold.
  const marked = block.required === true;
  const required = marked && block.showIf === undefined;
  const mark = marked ? html` <span class="muted">(required)</span>` : "";
  const described = (state.problems?.[block.id]?.length ?? 0) > 0 ? `p-${block.id}` : undefined;
  const input = (type: string, autocomplete: string, max: number) =>
    html`<input
      id="${name}"
      name="${name}"
      type="${type}"
      value="${value(state, name)}"
      maxlength="${max}"
      ${autocomplete === "" ? "" : html`autocomplete="${autocomplete}"`}
      ${required ? html`required` : ""}
      ${described === undefined ? "" : html`aria-describedby="${described}" aria-invalid="true"`}
    />`;
  const field = (control: SafeHtml) =>
    html`<div class="field">
      <label for="${name}">${label}${mark}</label>
      ${conditionNote(state.template, block)} ${control} ${problemsHtml(state, block.id)}
    </div>`;
  switch (block.type) {
    case "heading":
      return html`<h3>${fill(block.text ?? "", state, today)}</h3>`;
    case "text":
      return html`<div class="deed-text">${paragraphs(fill(block.text ?? "", state, today))}</div>`;
    case "pageBreak":
      return html`<hr />`;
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
        >
${value(state, name)}</textarea>`,
      );
    case "initials":
    case "signature":
      // A drawing pad goes in .sign when the script runs (T-067c2a); the typed name always works.
      return html`<div class="field">
        <label for="${name}">${label}${mark}</label>
        ${conditionNote(state.template, block)}
        <div class="sign" data-block="${block.id}"></div>
        <input
          type="hidden"
          id="d.${block.id}"
          name="d.${block.id}"
          value="${drawnSignature(state.fields?.[`d.${block.id}`]) === undefined ? "" : (state.fields?.[`d.${block.id}`] ?? "")}"
        />
        <p class="muted" data-sign-hint="${block.id}">Type your full name to sign.</p>
        ${input("text", "name", 200)} ${problemsHtml(state, block.id)}
      </div>`;
    case "agreement":
      return html`<div class="field">
        ${conditionNote(state.template, block)}
        <input
          id="${name}"
          name="${name}"
          type="checkbox"
          value="yes"
          ${value(state, name) === "yes" ? html`checked` : ""}
          ${required ? html`required` : ""}
        />
        <label for="${name}">${fill(block.text ?? block.label ?? "", state, today)}${mark}</label>
        ${problemsHtml(state, block.id)}
      </div>`;
    case "singleChoice":
    case "multipleChoice": {
      const multiple = block.type === "multipleChoice";
      return html`<fieldset class="field">
        <legend>${label}${mark}</legend>
        ${conditionNote(state.template, block)}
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
      return html`<fieldset class="field">
        <legend>${label}${mark}</legend>
        ${conditionNote(state.template, block)}
        <table class="items">
          <thead>
            <tr>
              ${columns.map((c) => html`<th scope="col">${COLUMN_LABELS[c] ?? c}</th>`)}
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
                        aria-label="${COLUMN_LABELS[c] ?? c}, row ${r + 1}"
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
    case "file":
      return html`<div class="field">
        <p><strong>${label}</strong></p>
        <p class="muted">
          Photos and files can't be added on this page yet: send them to ${state.organizationName}
          separately.
        </p>
      </div>`;
  }
}

const COLUMN_LABELS: Readonly<Record<string, string>> = {
  description: "Description",
  format: "Format",
  quantity: "How many",
  date: "Approximate date",
  condition: "Condition",
  notes: "Notes",
};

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
  return pageReply(
    status,
    layout(look, {
      title: state.template.title,
      main: html`<h1>${state.template.title}</h1>
        ${
          general.length > 0 || Object.keys(state.problems ?? {}).length > 0
            ? html`<div class="panel problem" role="alert">
                <p>Some answers need another look before this can be signed.</p>
                ${general.map((g) => html`<p>${g}</p>`)}
              </div>`
            : ""
        }
        <form method="post" action="/deed-of-gift/${state.templateId}" class="deed-form">
          <input type="hidden" name="seal" value="${state.seal}" />
          <div class="trap" aria-hidden="true">
            <label for="website">Leave this empty</label>
            <input id="website" name="website" type="text" tabindex="-1" autocomplete="off" />
          </div>
          ${sections.map(
            (section) =>
              html`<section class="panel">
                <h2>${fill(section.title, state, today)}</h2>
                ${section.blocks
                  .filter((b) => shown.has(b.id))
                  .map((b) => blockHtml(state, b, today))}
              </section>`,
          )}
          <p><button type="submit">Sign and send</button></p>
        </form>
        <script src="/deed-of-gift/sign.js"></script>`,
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
      case "file":
        break;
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
): PageReply {
  return pageReply(
    200,
    layout(look, {
      title: "Thank you",
      main: html`<h1>Thank you</h1>
        <div class="panel" role="status">
          <p>
            ${form.organizationName} received your signed ${form.title} on
            ${received.signedAt.slice(0, 10)} at ${received.signedAt.slice(11, 16)} (UTC).
          </p>
          <p>
            Keep this reference: <strong>${received.digest.slice(0, 16)}</strong>. Staff will review
            your gift and contact you.
          </p>
        </div>`,
    }),
  );
}
