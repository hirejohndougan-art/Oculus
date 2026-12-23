/**
 * Forms on a site's own pages, drawn and taken on its public host without
 * script (T-088h2, D-173 on D-150 and D-147).
 *
 * - **Drawn** (`formHtml`) inside the page's layout: the block's
 *   introduction, then each of the kind's fixed fields (core's
 *   `FORM_FIELDS`) with its label, whether it is required, its hint and
 *   its problems (linked with `aria-describedby`, `aria-invalid`), the
 *   browser's own `autocomplete` names, a hidden honeypot and the form's
 *   seal. Every value is escaped (D-147); what the visitor typed comes back
 *   as typed after a refusal.
 * - **The seal** (`SubmissionSeal`): a token sealed with this server's own
 *   key (HMAC-SHA-256) over the site, the page, the time the page was drawn
 *   and a random nonce. A post is taken only with an unbroken seal for that
 *   page, drawn at least `FORM_LIMITS.minFillSeconds` and at most
 *   `FORM_LIMITS.maxFillHours` before, and never twice: the service spends
 *   the seal's nonce in the database with the submission it carried (S-399,
 *   D-400), so a second post, from this process or another (one-request
 *   mode), stores nothing; this process also remembers the nonces it spent,
 *   to answer a repeat without asking. The key comes from OCULUS_SECRET_KEY
 *   (D-389).
 * - **Limits** (D-150's kind, with no outside service): the honeypot must be
 *   empty; at most `perAddressPerHour` submissions from a client address
 *   (an IPv6 /64) and `perSitePerDay` from anywhere for a site, counted
 *   here; then the service's own per-site cap (D-173). A refused post
 *   stores nothing and shows the form again with what was typed and why.
 * - **Taken**: the service gets the answers (`f.<field>` fields, empty
 *   ones left out) as `system:public-form`; its problems are shown by the
 *   field they concern; once taken, a thank-you page (no redirect: the seal
 *   is spent, so sending the same post again only says it was sent).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { FORM_FIELDS, type FormField, type FormKind, type SitePage } from "@oculus/core";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { layout, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** The limits a public form is taken within (D-173, on D-150's). */
export const FORM_LIMITS = Object.freeze({
  /** A post sooner than this after the page was drawn is refused (bots fill instantly). */
  minFillSeconds: 5,
  /** A page drawn longer ago than this must be drawn again. */
  maxFillHours: 24,
  perAddressPerHour: 5,
  perSitePerDay: 100,
  /**
   * Refused posts one address may have answered with the whole page again
   * in an hour (S-412); past it, the page comes back without its pictures,
   * media and collections, so refused posts can't make it read them on and on.
   */
  refusedPerAddressPerHour: 30,
  /** The most spent seals remembered at once. */
  maxSpent: 50_000,
});

export type SealCheck = "ok" | "broken" | "too_soon" | "expired" | "spent";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^([0-9]{13})\.([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/;

/** Seals and checks the forms' tokens with this server's own key. */
export class SubmissionSeal {
  readonly #key: Buffer;
  /** Spent seals' nonces, each with the time it would have run out. */
  readonly #spent = new Map<string, number>();

  constructor(key: Uint8Array = randomBytes(32)) {
    if (key.length < 32) throw new RangeError("A seal key is at least 32 bytes.");
    this.#key = Buffer.from(key);
  }

  #mac(siteId: string, pageId: string, opened: string, nonce: string): string {
    return createHmac("sha256", this.#key)
      .update(`form.${siteId}.${pageId}.${opened}.${nonce}`)
      .digest("base64url");
  }

  /** A seal for the page's form, drawn at `now` (milliseconds). */
  seal(siteId: string, pageId: string, now: number): string {
    if (!UUID.test(siteId) || !UUID.test(pageId)) throw new Error("not a site's page");
    const opened = String(Math.floor(now)).padStart(13, "0");
    const nonce = randomBytes(16).toString("hex");
    return `${opened}.${nonce}.${this.#mac(siteId, pageId, opened, nonce)}`;
  }

  /** Whether `token` is a seal for this page that may be spent at `now`. */
  check(token: unknown, siteId: string, pageId: string, now: number): SealCheck {
    if (typeof token !== "string") return "broken";
    const match = TOKEN.exec(token);
    if (match === null) return "broken";
    const [, opened = "", nonce = "", mac = ""] = match;
    const expected = Buffer.from(this.#mac(siteId, pageId, opened, nonce));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return "broken";
    const at = Number(opened);
    if (now - at < FORM_LIMITS.minFillSeconds * 1000) return "too_soon";
    if (now - at > FORM_LIMITS.maxFillHours * 3_600_000) return "expired";
    this.#forget(now);
    if (this.#spent.has(nonce)) return "spent";
    return "ok";
  }

  /** The nonce in a seal's token (what the service spends, D-400), if it is one. */
  static nonceOf(token: string): string | undefined {
    return TOKEN.exec(token)?.[2];
  }

  /**
   * Spends a seal `check` passed, so it can't be used again; false when it
   * can't be remembered (too many unexpired ones): then it isn't taken.
   */
  spend(token: string, now: number): boolean {
    const match = TOKEN.exec(token);
    if (match === null) return false;
    const [, opened = "", nonce = ""] = match;
    this.#forget(now);
    if (this.#spent.size >= FORM_LIMITS.maxSpent) return false;
    this.#spent.set(nonce, Number(opened) + FORM_LIMITS.maxFillHours * 3_600_000);
    return true;
  }

  #forget(now: number): void {
    for (const [nonce, until] of this.#spent) if (until < now) this.#spent.delete(nonce);
  }
}

/** Submissions taken per key in a window, counted in this process. */
export class FormCounter {
  readonly #counts = new Map<string, number[]>();
  readonly #clock: () => number;
  constructor(clock: () => number) {
    this.#clock = clock;
  }

  /** Whether one more fits under `limit` in `windowMs` (not counted). */
  allows(key: string, limit: number, windowMs: number): boolean {
    const now = this.#clock();
    const recent = (this.#counts.get(key) ?? []).filter((t) => now - t < windowMs);
    this.#counts.set(key, recent);
    return recent.length < limit;
  }

  /** Counts one more for `key`. */
  count(key: string): void {
    const list = this.#counts.get(key) ?? [];
    list.push(this.#clock());
    this.#counts.set(key, list);
    // Bounded: the oldest key goes when there are too many.
    if (this.#counts.size > 50_000) {
      const oldest = this.#counts.keys().next().value;
      if (oldest !== undefined) this.#counts.delete(oldest);
    }
  }
}

/** What a form shows: its seal, what was typed, and the problems by field ("" for the form). */
export interface FormState {
  readonly token: string;
  readonly fields?: Readonly<Record<string, string>>;
  readonly problems?: Readonly<Record<string, readonly string[]>>;
}

const AUTOCOMPLETE: Readonly<Record<string, string>> = {
  name: "name",
  email: "email",
  phone: "tel",
};

/** A field's name as the form shows it. */
function fieldLabel(field: FormField, language?: string): string {
  return pt(language, `public.form.field.${field.key}`);
}

/** The service's problem with a field, in the page's language where there are words for its code. */
export function fieldProblem(
  field: FormField,
  issue: { readonly code: string; readonly message: string },
  language?: string,
): string {
  return FIELD_PROBLEMS.has(issue.code)
    ? pt(language, `public.form.problem.${issue.code}`, {
        field: fieldLabel(field, language),
        max: field.max,
      })
    : issue.message;
}
const FIELD_PROBLEMS: ReadonlySet<string> = new Set([
  "invalid_text",
  "required",
  "too_long",
  "invalid_email",
  "invalid_phone",
]);

function fieldHtml(field: FormField, state: FormState, language?: string): SafeHtml {
  const id = `f-${field.key}`;
  const value = state.fields?.[`f.${field.key}`] ?? "";
  const problems = state.problems?.[field.key] ?? [];
  const described = [
    ...(field.help === undefined ? [] : [`${id}-help`]),
    ...(problems.length === 0 ? [] : [`${id}-problem`]),
  ].join(" ");
  const shared = {
    id,
    name: `f.${field.key}`,
    describedBy: described,
  };
  const required = field.required ? html` required` : "";
  const invalid = problems.length === 0 ? "" : html` aria-invalid="true"`;
  const describedBy = described === "" ? "" : html` aria-describedby="${described}"`;
  const autocomplete = AUTOCOMPLETE[field.key];
  const input =
    field.type === "paragraphs"
      ? html`<textarea
          id="${shared.id}"
          name="${shared.name}"
          rows="6"
          maxlength="${field.max}"
          ${required}${invalid}${describedBy}
        >
${value}</textarea>`
      : html`<input
          id="${shared.id}"
          name="${shared.name}"
          type="${field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"}"
          maxlength="${field.max}"
          value="${value}"
          ${autocomplete === undefined ? "" : html`autocomplete="${autocomplete}"`}${required}${invalid}${describedBy}
        />`;
  return html`<div class="form-field">
    <label for="${id}"
      >${fieldLabel(field, language)}${field.required ? html` <span class="muted">${pt(language, "public.form.required")}</span>` : ""}</label
    >
    ${field.help === undefined ? "" : html`<p class="muted" id="${id}-help">${pt(language, `public.form.help.${field.key}`)}</p>`}
    ${problems.length === 0 ? "" : html`<p class="problem" id="${id}-problem">${problems.join(" ")}</p>`}
    ${input}
  </div>`;
}

/** The page's form: its introduction, its fields, the honeypot and the seal. */
export function formHtml(
  block: { readonly kind: FormKind; readonly intro?: string },
  pageId: string,
  state: FormState,
  language?: string,
): SafeHtml {
  const whole = state.problems?.[""] ?? [];
  return html`<form class="site-form panel" method="post" action="/site/forms/${pageId}">
    ${block.intro === undefined ? "" : html`<p>${block.intro}</p>`}
    ${whole.length === 0 ? "" : html`<div class="problem" role="alert"><p>${whole.join(" ")}</p></div>`}
    <input type="hidden" name="t" value="${state.token}" />
    ${FORM_FIELDS[block.kind].map((field) => fieldHtml(field, state, language))}
    <div class="trap" aria-hidden="true">
      <label for="f-website">${pt(language, "public.form.leave_empty")}</label>
      <input id="f-website" name="website" type="text" tabindex="-1" autocomplete="off" />
    </div>
    <p><button type="submit">${pt(language, "public.form.send")}</button></p>
  </form>`;
}

/** The page after a form was taken: thanks, and the way back. */
export function formSentPage(look: Look, page: SitePage, already = false): PageReply {
  const { language } = look;
  const thanks = pt(language, "public.form.thank_you");
  return pageReply(
    200,
    layout(look, {
      title: thanks,
      main: html`<h1>${thanks}</h1>
        <div class="panel">
          <p>
            ${
              already
                ? pt(language, "public.form.already_sent")
                : pt(language, "public.form.sent", { site: look.siteName })
            }
          </p>
          <p>
            <a href="${page.address}"
              >${pt(language, "public.form.back_to", { title: page.title })}</a
            >
          </p>
        </div>`,
    }),
  );
}

/** Answers from a form post: the `f.<field>` fields, empty ones left out. */
export function answersFromPost(fields: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (!name.startsWith("f.") || value.trim() === "") continue;
    const key = name.slice(2);
    if (/^[a-z]{1,20}$/.test(key)) out[key] = value;
    else out[`?${key.slice(0, 20)}`] = value;
  }
  return out;
}
