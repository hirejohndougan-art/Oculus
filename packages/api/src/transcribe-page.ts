/**
 * Volunteer transcription on a site's public host (T-140c, D-606, on
 * D-504 and D-509): drawn and taken without script, loaded on first use
 * (public-pages.ts), never at start-up.
 *
 * - `GET /site/transcribe/:recordId`: an open record's pages, each "needs
 *   text", "needs review" or "done", with a progress bar; `?file=&page=`
 *   shows one page: its image (or a link to open the PDF at that page)
 *   beside the form: name, email address, whether to be credited, and the
 *   text (or, for a record opened with columns, a table of rows to fill in),
 *   a hidden honeypot and the form's seal. Every value is escaped (D-147);
 *   what was typed comes back after a refusal.
 * - `POST /site/transcribe/:recordId`: an empty honeypot, an unbroken seal
 *   for this site and record drawn at least `minFillSeconds` and at most
 *   `maxFillHours` before (site forms' `FORM_LIMITS`) (the service spends it with the page, S-399,
 *   D-400), at most `TRANSCRIBE_LIMITS.perAddressPerHour` pages from an
 *   address and `perSitePerDay` for the site (in the database in
 *   one-request mode), then the service's own caps (D-504, S-507). A
 *   refused post stores nothing. Once taken, a thank-you page with the next
 *   page that needs text.
 * - `GET /site/volunteers`: the names of the volunteers who agreed to be
 *   credited, with their approved pages; never an email address.
 * - A record that isn't open on the site (closed, a draft, another site's,
 *   a missing one) answers as any missing page (D-133).
 */
import { PUBLIC_TRANSCRIPTION_ACTOR } from "@oculus/core/transcriptions";
import type { RecordService } from "@oculus/service";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { layout, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";
import type { SharedCounts } from "./rate-limit.js";
import { FormCounter, SubmissionSeal } from "./site-form-page.js";

/** The public host's own limits on pages sent (the service caps the site's day too). */
export const TRANSCRIBE_LIMITS = Object.freeze({
  perAddressPerHour: 30,
  perSitePerDay: 500,
});

/** Empty rows offered for a record opened with columns (T-140b). */
const TABLE_ROWS = 15;

type Target = Extract<
  Awaited<ReturnType<RecordService["transcriptionTarget"]>>,
  { ok: true }
>["value"];
type TargetPage = Target["pages"][number];

/** What the public host hands this module for one request. */
export interface TranscribeRequest {
  readonly site: { readonly organizationId: string; readonly siteId: string };
  readonly look: Look;
  readonly recordId: string;
  /** `?file=` and `?page=`, or the posted ones. */
  readonly fileId?: string;
  readonly page?: string;
  /** The client's address key (`clientKey`), for the per-address limit. */
  readonly client: string;
  /** The posted fields (a form post). */
  readonly fields?: Readonly<Record<string, string>>;
  readonly transcriptions: {
    readonly seal: SubmissionSeal;
    readonly target: RecordService["transcriptionTarget"];
    readonly submit: RecordService["receiveTranscription"];
    readonly credits: RecordService["transcriptionCredits"];
  };
  readonly counts: FormCounter;
  readonly shared?: SharedCounts;
  readonly now: number;
  readonly notFound: () => PageReply;
}

const context = (site: TranscribeRequest["site"]) => ({
  organizationId: site.organizationId,
  actor: PUBLIC_TRANSCRIPTION_ACTOR,
});

const pageHref = (recordId: string, p: { fileId: string; page: number }): string =>
  `/site/transcribe/${recordId}?file=${encodeURIComponent(p.fileId)}&page=${String(p.page)}`;

/** The types a browser shows inline: sent as the site's page images (watermarked, as the item page). */
const SHOWN_INLINE: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** A page shown inline, or the file to download (a PDF, a TIFF). */
const imageHref = (p: TargetPage): string => `/site/images/${p.fileRecordId}/${p.fileId}`;
const downloadHref = (p: TargetPage): string => `/records/${p.fileRecordId}/files/${p.fileId}`;

/** "Page 3", or "File 2, page 3" when the record has more than one file. */
function pageName(language: string | undefined, target: Target, p: TargetPage): string {
  const files = [...new Set(target.pages.map((x) => x.fileId))];
  return files.length > 1
    ? pt(language, "public.transcribe.file_page", {
        file: files.indexOf(p.fileId) + 1,
        page: p.page,
      })
    : pt(language, "public.transcribe.page", { page: p.page });
}

function stateWords(language: string | undefined, state: TargetPage["state"]): string {
  return pt(language, `public.transcribe.state.${state}`);
}

function progressHtml(language: string | undefined, target: Target): SafeHtml {
  return html`<div class="transcribe-progress">
    <label for="t-progress"
      >${pt(language, "public.transcribe.progress", {
        done: target.done,
        total: target.pages.length,
        waiting: target.needsReview,
      })}</label
    >
    <progress id="t-progress" max="100" value="${String(target.percent)}">
      ${String(target.percent)}%
    </progress>
  </div>`;
}

/** Each page with where it stands, linked to its form while it needs text. */
function pagesListHtml(language: string | undefined, target: Target): SafeHtml {
  return html`<ol class="transcribe-pages">
    ${target.pages.map((p) => {
      const name = pageName(language, target, p);
      return html`<li>
        ${
          p.state === "open"
            ? html`<a href="${pageHref(target.recordId, p)}" rel="nofollow">${name}</a>`
            : html`<span>${name}</span>`
        }
        · <span class="muted">${stateWords(language, p.state)}</span>
      </li>`;
    })}
  </ol>`;
}

interface FormState {
  readonly token: string;
  readonly fields?: Readonly<Record<string, string>>;
  /** Problems by form field name ("" for the whole form). */
  readonly problems?: Readonly<Record<string, string>>;
}

function inputHtml(
  language: string | undefined,
  name: "name" | "email",
  state: FormState,
): SafeHtml {
  const id = `t-${name}`;
  const problem = state.problems?.[name];
  const invalid =
    problem === undefined ? "" : html` aria-invalid="true" aria-describedby="${id}-problem"`;
  return html`<div class="form-field">
    <label for="${id}"
      >${pt(language, `public.transcribe.${name}`)}
      <span class="muted">${pt(language, "public.message.required")}</span></label
    >
    ${problem === undefined ? "" : html`<p class="problem" id="${id}-problem">${problem}</p>`}
    <input
      id="${id}"
      name="${name}"
      type="${name === "email" ? "email" : "text"}"
      maxlength="${name === "email" ? "254" : "100"}"
      autocomplete="${name}"
      value="${state.fields?.[name] ?? ""}"
      required${invalid}
    />
  </div>`;
}

/** The text box, or for a record opened with columns a table of rows (T-140b). */
function textHtml(
  language: string | undefined,
  columns: readonly string[] | null,
  state: FormState,
): SafeHtml {
  const problem = state.problems?.text;
  const problemHtml =
    problem === undefined ? "" : html`<p class="problem" id="t-text-problem">${problem}</p>`;
  if (columns === null || columns.length === 0) {
    const described =
      problem === undefined
        ? html` aria-describedby="t-text-hint"`
        : html` aria-invalid="true" aria-describedby="t-text-hint t-text-problem"`;
    return html`<div class="form-field">
      <label for="t-text"
        >${pt(language, "public.transcribe.text")}
        <span class="muted">${pt(language, "public.message.required")}</span></label
      >
      <p class="muted" id="t-text-hint">${pt(language, "public.transcribe.text_hint")}</p>
      ${problemHtml}
      <textarea id="t-text" name="text" rows="18" maxlength="100000" required${described}>
${state.fields?.text ?? ""}</textarea>
    </div>`;
  }
  return html`<fieldset
    class="form-field"
    aria-describedby="t-rows-hint${problem === undefined ? "" : " t-text-problem"}"
  >
    <legend>${pt(language, "public.transcribe.rows")}</legend>
    <p class="muted" id="t-rows-hint">${pt(language, "public.transcribe.rows_hint")}</p>
    ${problemHtml}
    <div class="table-wrap">
      <table class="transcribe-table">
        <thead>
          <tr>
            ${columns.map((c) => html`<th scope="col">${c}</th>`)}
          </tr>
        </thead>
        <tbody>
          ${Array.from(
            { length: TABLE_ROWS },
            (_, r) =>
              html`<tr>
                ${columns.map((c, k) => {
                  const name = `cell_${String(r)}_${String(k)}`;
                  return html`<td>
                    <input
                      name="${name}"
                      type="text"
                      maxlength="500"
                      aria-label="${pt(language, "public.transcribe.cell", { row: r + 1, column: c })}"
                      value="${state.fields?.[name] ?? ""}"
                    />
                  </td>`;
                })}
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
  </fieldset>`;
}

/** The overview, or one page beside its form. */
export function transcribePage(
  look: Look,
  target: Target,
  shown: TargetPage | undefined,
  state: FormState | undefined,
  status: 200 | 422 | 429 = 200,
): PageReply {
  const language = look.language;
  const title = target.title === "" ? target.recordId : target.title;
  const heading = pt(language, "public.transcribe.title", { title });
  const back = html`<a href="/records/${target.recordId}"
    >${pt(language, "public.message.back", { title })}</a
  >`;
  if (shown === undefined || state === undefined) {
    return pageReply(
      status,
      layout(look, {
        title: heading,
        main: html`<h1>${heading}</h1>
          <p>${pt(language, "public.transcribe.intro")} · ${back}</p>
          ${progressHtml(language, target)}
          ${
            target.pages.length === 0
              ? html`<p>${pt(language, "public.transcribe.no_pages")}</p>`
              : pagesListHtml(language, target)
          }
          <p>
            <a href="/site/volunteers">${pt(language, "public.transcribe.volunteers_link")}</a>
          </p>`,
      }),
    );
  }
  const whole = state.problems?.[""];
  const label = pageName(language, target, shown);
  // An image a browser shows, as the item page sends it; a PDF or TIFF is
  // downloaded, its page named (D-606).
  const image = SHOWN_INLINE.has(shown.mediaType)
    ? html`<img src="${imageHref(shown)}" alt="${label}" />`
    : html`<p>
        <a href="${downloadHref(shown)}"
          >${pt(language, "public.transcribe.download", { page: shown.page })}</a
        >
      </p>`;
  // The site's privacy page, when it is live (as the item message form, T-196c5).
  const privacy = look.legal?.find((l) => l.href === "/privacy");
  return pageReply(
    status,
    layout(look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        <p>
          <a href="/site/transcribe/${target.recordId}"
            >${pt(language, "public.transcribe.all_pages")}</a
          >
          · ${back}
        </p>
        ${progressHtml(language, target)}
        <div class="transcribe">
          <figure class="transcribe-image">
            ${image}
            <figcaption>${label}</figcaption>
          </figure>
          <form
            class="site-form transcribe-form panel"
            method="post"
            action="/site/transcribe/${target.recordId}"
          >
            <p>
              ${pt(language, "public.transcribe.who_reads")}
              ${
                privacy === undefined
                  ? ""
                  : html`<a href="${privacy.href}">${pt(language, "public.message.privacy")}</a>`
              }
            </p>
            ${
              whole === undefined
                ? ""
                : html`<div class="problem" role="alert"><p>${whole}</p></div>`
            }
            <input type="hidden" name="t" value="${state.token}" />
            <input type="hidden" name="file" value="${shown.fileId}" />
            <input type="hidden" name="page" value="${String(shown.page)}" />
            ${textHtml(language, target.columns, state)} ${inputHtml(language, "name", state)}
            ${inputHtml(language, "email", state)}
            <div class="form-field">
              <label class="choice"
                ><input
                  type="checkbox"
                  name="credit"
                  value="yes"
                  ${state.fields?.credit === "yes" ? html` checked` : ""}
                />
                ${pt(language, "public.transcribe.credit")}</label
              >
            </div>
            <div class="trap" aria-hidden="true">
              <label for="t-website">Leave this empty</label>
              <input id="t-website" name="website" type="text" tabindex="-1" autocomplete="off" />
            </div>
            <p><button type="submit">${pt(language, "public.transcribe.send")}</button></p>
          </form>
        </div>`,
    }),
  );
}

/** The page after a page was taken, with the next one that needs text. */
export function transcribeSentPage(
  look: Look,
  target: Target,
  sent: TargetPage,
  already = false,
): PageReply {
  const language = look.language;
  const at = target.pages.findIndex((p) => p.fileId === sent.fileId && p.page === sent.page);
  const next =
    target.pages.slice(at + 1).find((p) => p.state === "open") ??
    target.pages.find(
      (p) => p.state === "open" && !(p.fileId === sent.fileId && p.page === sent.page),
    );
  return pageReply(
    200,
    layout(look, {
      title: pt(language, "public.transcribe.sent_title"),
      main: html`<h1>${pt(language, "public.transcribe.sent_title")}</h1>
        <div class="panel">
          <p>
            ${
              already
                ? pt(language, "public.transcribe.already")
                : pt(language, "public.transcribe.sent", { site: look.siteName })
            }
          </p>
          <p>
            ${
              next === undefined
                ? ""
                : html`<a href="${pageHref(target.recordId, next)}"
                      >${pt(language, "public.transcribe.next")}</a
                    >
                    · `
            }
            <a href="/site/transcribe/${target.recordId}"
              >${pt(language, "public.transcribe.all_pages")}</a
            >
          </p>
        </div>`,
    }),
  );
}

/** The transcription from a post: text, or the filled rows of a table (empty rows left out). */
export function transcriptionFromPost(
  fields: Readonly<Record<string, string>>,
  columns: readonly string[] | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    name: fields.name ?? "",
    email: fields.email ?? "",
    credit: fields.credit === "yes",
  };
  if (columns === null || columns.length === 0) {
    out.text = fields.text ?? "";
    return out;
  }
  const rows: string[][] = [];
  for (let r = 0; r < TABLE_ROWS; r++) {
    const row = columns.map((_, k) => fields[`cell_${String(r)}_${String(k)}`] ?? "");
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  out.rows = rows;
  return out;
}

/** The service's problems, by form field, in the page's words. */
function problemsOf(
  language: string | undefined,
  issues: readonly { readonly path: readonly (string | number)[]; readonly code: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = String(i.path[0] ?? "");
    if (key === "name") out.name = pt(language, "public.transcribe.problem.name");
    else if (key === "email") out.email = pt(language, "public.transcribe.problem.email");
    else if (key === "text" || key === "rows") {
      out.text = pt(language, "public.transcribe.problem.text");
    }
  }
  if (Object.keys(out).length === 0) out[""] = pt(language, "public.message.problem.again");
  return out;
}

/** The record's target when it takes transcriptions on the site, else `undefined`. */
async function targetOf(r: TranscribeRequest): Promise<Target | undefined> {
  const found = await r.transcriptions.target(context(r.site), r.site.siteId, r.recordId);
  return found.ok ? found.value : undefined;
}

/** The page named by `file` and `page`, if the record offers it. */
function pageOf(target: Target, fileId?: string, page?: string): TargetPage | undefined {
  if (fileId === undefined || page === undefined || !/^[1-9][0-9]{0,4}$/.test(page)) {
    return undefined;
  }
  const n = Number(page);
  return target.pages.find((p) => p.fileId === fileId && p.page === n);
}

/** `GET /site/transcribe/:recordId`: the pages, or one page with its form, sealed now. */
export async function showTranscribe(r: TranscribeRequest): Promise<PageReply> {
  const target = await targetOf(r);
  if (target === undefined) return r.notFound();
  if (r.fileId === undefined && r.page === undefined) {
    return transcribePage(r.look, target, undefined, undefined);
  }
  const shown = pageOf(target, r.fileId, r.page);
  // A page that isn't the record's, and one already done or waiting: as missing.
  if (shown?.state !== "open") return r.notFound();
  return transcribePage(r.look, target, shown, {
    token: r.transcriptions.seal.seal(r.site.siteId, r.recordId, r.now),
  });
}

/** `POST /site/transcribe/:recordId`: checked, limited, then sent to the service. */
export async function takeTranscribe(r: TranscribeRequest): Promise<PageReply> {
  const target = await targetOf(r);
  if (target === undefined) return r.notFound();
  const fields = r.fields ?? {};
  const shown = pageOf(target, fields.file, fields.page);
  if (shown === undefined) return r.notFound();
  const language = r.look.language;
  const { counts, shared, now } = r;
  const seal = r.transcriptions.seal;
  const again = (problems: Record<string, string>, status: 422 | 429 = 422): PageReply =>
    transcribePage(
      r.look,
      target,
      shown,
      { token: seal.seal(r.site.siteId, r.recordId, now), fields, problems },
      status,
    );
  // The honeypot: a person never fills it in.
  if ((fields.website ?? "") !== "") {
    return again({ "": pt(language, "public.message.problem.again") });
  }
  const token = fields.t;
  const sealed = seal.check(token, r.site.siteId, r.recordId, now);
  if (sealed === "spent") return transcribeSentPage(r.look, target, shown, true);
  if (sealed === "too_soon") return again({ "": pt(language, "public.message.problem.too_soon") });
  if (sealed !== "ok" || token === undefined) {
    return again({ "": pt(language, "public.message.problem.expired") });
  }
  // A page someone else sent meanwhile: said, with the form kept.
  if (shown.state !== "open") {
    return again({ "": pt(language, "public.transcribe.problem.taken") });
  }
  const client = `client:${r.client}`;
  const whole = `site:${r.site.siteId}`;
  const allowed =
    shared === undefined
      ? counts.allows(client, TRANSCRIBE_LIMITS.perAddressPerHour, 3_600_000) &&
        counts.allows(whole, TRANSCRIBE_LIMITS.perSitePerDay, 86_400_000)
      : (await shared.take(
          "transcription",
          client,
          TRANSCRIBE_LIMITS.perAddressPerHour,
          3_600_000,
        )) &&
        (await shared.take("transcription", whole, TRANSCRIBE_LIMITS.perSitePerDay, 86_400_000));
  if (!allowed) {
    return again(
      { "": pt(language, "public.message.problem.too_many", { site: r.look.siteName }) },
      429,
    );
  }
  const result = await r.transcriptions.submit(
    context(r.site),
    r.site.siteId,
    r.recordId,
    shown.fileId,
    shown.page,
    transcriptionFromPost(fields, target.columns),
    { sender: r.client, sealNonce: SubmissionSeal.nonceOf(token) },
  );
  if (!result.ok) {
    const codes = new Set(result.issues.map((i) => i.code));
    if (codes.has("seal_spent")) {
      seal.spend(token, now);
      return transcribeSentPage(r.look, target, shown, true);
    }
    if (codes.has("not_open") || codes.has("unknown_site")) return r.notFound();
    if (codes.has("too_many_from_sender")) {
      return again({ "": pt(language, "public.transcribe.problem.yours_full") }, 429);
    }
    if (codes.has("too_many_transcriptions")) {
      return again(
        { "": pt(language, "public.message.problem.site_full", { site: r.look.siteName }) },
        429,
      );
    }
    return again(problemsOf(language, result.issues));
  }
  seal.spend(token, now);
  if (shared === undefined) {
    counts.count(client);
    counts.count(whole);
  }
  // Read again, so the next page (a PDF's, offered once this one was sent) is linked.
  return transcribeSentPage(r.look, (await targetOf(r)) ?? target, shown);
}

/** `GET /site/volunteers`: the credited volunteers and their approved pages. */
export async function showVolunteers(r: {
  readonly site: TranscribeRequest["site"];
  readonly look: Look;
  readonly credits: RecordService["transcriptionCredits"];
}): Promise<PageReply> {
  const language = r.look.language;
  const found = await r.credits(context(r.site), r.site.siteId);
  const credits = found.ok ? found.value : [];
  const heading = pt(language, "public.transcribe.volunteers_title");
  return pageReply(
    200,
    layout(r.look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        <p>${pt(language, "public.transcribe.volunteers_intro", { site: r.look.siteName })}</p>
        ${
          credits.length === 0
            ? html`<p>${pt(language, "public.transcribe.volunteers_none")}</p>`
            : html`<ul class="volunteers">
                ${credits.map(
                  (c) =>
                    html`<li>
                      ${c.name} ·
                      <span class="muted"
                        >${pt(language, "public.transcribe.volunteer_pages", { count: c.pages })}</span
                      >
                    </li>`,
                )}
              </ul>`
        }`,
    }),
  );
}
