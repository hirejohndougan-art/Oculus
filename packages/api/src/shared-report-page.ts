/**
 * The page a person without an account opens from a shared report's link
 * (T-176b1; the report: `@oculus/core/report-shares`, T-176a; D-466 as
 * added to): one condition, treatment or assessment report, its
 * photographs, and its PDF. Nothing here reads the database: the link's
 * route (T-176b2) finds the link by its secret's hash, builds the report
 * as the person who shared it, and hands it here.
 *
 * - **What is shown.** The report's name ("Condition report", …), the
 *   organization's name, the title of what it is about, each fact as a
 *   label and its value in words (core's `sharedFactWords`), and the
 *   photographs (before, then after, at most `MAX_PAGE_PHOTOS`), each with
 *   its title as its text alternative and caption. The day the link
 *   closes, and a link to the same report as a PDF.
 * - **Only through the link.** Every address on the page is under
 *   `/shared-report/<secret>/`: the PDF at `report.pdf`, each photograph at
 *   `photos/<n>` by its place in the report (`sharedReportPhotoAt` reads it
 *   back), never by a record's ID, so the page names no ID and opens no
 *   other address. A secret that isn't one (`isReportShareToken`) is
 *   refused before any address is made.
 * - **Never indexed, never kept.** `noindex, nofollow, noarchive`, no referrer, and the page reply's own
 *   `no-store` and content security policy (pages.ts): no script, no
 *   inline style, pictures from this host only.
 * - **Its look** (T-176b2): one small stylesheet of this server's own.
 * - **A closed link** (`sharedReportClosedPage`): one 404 page for a secret
 *   that is unknown, expired or revoked, so the page never tells which.
 */
import {
  REPORT_REPLY_LIMITS,
  SHARED_REPORT_FACT_WORDS,
  SHARED_REPORT_KIND_WORDS,
  isReportShareToken,
  sharedFactWords,
  type SharedReport,
  type SharedReportPhoto,
} from "@oculus/core/report-shares";
import { html, pageReply, type PageReply } from "./pages.js";

/** The most photographs shown on the page (as the PDF draws). */
export const MAX_PAGE_PHOTOS = 40;

/** The addresses under one link: the page, its PDF and its photographs. */
export interface SharedReportPaths {
  readonly page: string;
  readonly pdf: string;
  /** The form its reader sends a reply with (T-176c). */
  readonly reply: string;
  photo(index: number): string;
}

/** The addresses under a link's secret; a string that isn't a secret is refused. */
export function sharedReportPaths(token: string): SharedReportPaths {
  if (!isReportShareToken(token)) throw new TypeError("Not a shared report's link.");
  const page = `/shared-report/${token}`;
  return Object.freeze({
    page,
    pdf: `${page}/report.pdf`,
    reply: `${page}/reply`,
    photo: (index: number) => {
      if (!Number.isSafeInteger(index) || index < 0) throw new RangeError("A photo's place.");
      return `${page}/photos/${String(index)}`;
    },
  });
}

/** The photographs the page shows, in their order: before, then after, at most `MAX_PAGE_PHOTOS`. */
export function shownPhotos(report: SharedReport): readonly SharedReportPhoto[] {
  const before = report.photos.filter((p) => p.side === "before");
  const after = report.photos.filter((p) => p.side === "after");
  return [...before, ...after].slice(0, MAX_PAGE_PHOTOS);
}

/**
 * The photograph at `index` (`photos/<index>` as the page wrote it): the
 * route serves its picture only when this finds one. Digits only, no
 * leading zero, within the photographs shown.
 */
export function sharedReportPhotoAt(
  report: SharedReport,
  index: string,
): SharedReportPhoto | undefined {
  if (!/^(0|[1-9][0-9]{0,3})$/.test(index)) return undefined;
  return shownPhotos(report)[Number(index)];
}

export interface SharedReportPageInput {
  readonly report: SharedReport;
  /** The link's secret, as opened. */
  readonly token: string;
  /** When the link closes. */
  readonly expiresAt: Date;
  /** Its reader may send a reply (T-176c): a link to the form. */
  readonly allowReply?: boolean;
}

/** A date as `YYYY-MM-DD` (UTC), the way the report writes its days. */
function day(date: Date): string {
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

const FORM_HEAD = html`<meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <link rel="stylesheet" href="/shared-report/style.css" />`;
const HEAD = html`${FORM_HEAD} <meta name="referrer" content="no-referrer" />`;

/** The page's look (T-176b2): plain, readable and printable; no font or picture is fetched. */
export const SHARED_REPORT_STYLE = `:root { color-scheme: light dark; }
body { margin: 0; font: 1rem/1.55 system-ui, sans-serif; }
main { max-width: 46rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
h1 { font-size: 1.7rem; line-height: 1.2; margin: 0; }
h2 { font-size: 1.25rem; margin: 0.25rem 0 1.25rem; }
dl { margin: 0; }
dt { font-weight: 600; margin-top: 0.9rem; }
dd { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
figure { margin: 1.25rem 0; }
img { max-width: 100%; height: auto; }
label { display: block; font-weight: 600; margin-top: 1rem; }
textarea, input { box-sizing: border-box; width: 100%; font: inherit; padding: 0.5rem; }
button { font: inherit; margin-top: 1rem; padding: 0.6rem 1.1rem; min-height: 44px; }
[role="alert"] { border-left: 4px solid #b45309; padding-left: 0.75rem; }
@media print { main { max-width: none; padding: 0; } }
`;

/** The page for one shared report (200). */
export function sharedReportPage(input: SharedReportPageInput): PageReply {
  const { report } = input;
  const paths = sharedReportPaths(input.token);
  const heading = SHARED_REPORT_KIND_WORDS[report.kind];
  const facts = report.facts.map(
    (f) =>
      html`<dt>${SHARED_REPORT_FACT_WORDS[f.key]}</dt>
        <dd>${sharedFactWords(f.key, f.value)}</dd>`,
  );
  const photos = shownPhotos(report);
  const sideWords = { before: "Before", after: "After" } as const;
  const figures = photos.map(
    (p, i) =>
      html`<figure>
        <img src="${paths.photo(i)}" alt="${p.title}" loading="lazy" />
        <figcaption>${sideWords[p.side]}: ${p.title}</figcaption>
      </figure>`,
  );
  const more = report.photos.length - photos.length;
  const closes = day(input.expiresAt);
  return pageReply(
    200,
    html`<!doctype html>
      <html lang="en">
        <head>
          ${HEAD}
          <title>${heading}: ${report.title}</title>
        </head>
        <body>
          <main>
            <p>${report.organizationName}</p>
            <h1>${heading}</h1>
            <h2>${report.title}</h2>
            ${facts.length === 0 ? html`<p>This report has nothing more to show.</p>` : html`<dl>${facts}</dl>`}
            ${
              photos.length === 0
                ? html``
                : html`<section aria-labelledby="photos">
                    <h2 id="photos">Photographs</h2>
                    ${figures}
                    ${more > 0 ? html`<p>${more} more photographs are not shown here; ask the person who sent the link for them.</p>` : html``}
                  </section>`
            }
            <p><a href="${paths.pdf}">Download this report as a PDF</a></p>
            ${input.allowReply === true ? html`<p><a href="${paths.reply}">Send your recommendations and photographs</a></p>` : html``}
            ${closes === "" ? html`` : html`<p>This link stays open until ${closes}. Only the person who has it can open it; please don't pass it on.</p>`}
          </main>
        </body>
      </html>`,
  );
}

/** The one page for a link that is unknown, expired or revoked (404): it never says which. */
export function sharedReportClosedPage(): PageReply {
  return pageReply(
    404,
    html`<!doctype html>
      <html lang="en">
        <head>
          ${HEAD}
          <title>This link is not open</title>
        </head>
        <body>
          <main>
            <h1>This link is not open</h1>
            <p>
              The link may have expired or been withdrawn. Ask the person who sent it for a new one.
            </p>
          </main>
        </body>
      </html>`,
  );
}

/** What the reply form shows again after a problem (T-176c). */
export interface SharedReportReplyState {
  readonly name?: string;
  readonly recommendations?: string;
  /** Problems by field: `name`, `recommendations`, `photos`, or "" for the whole form. */
  readonly problems?: Readonly<Record<string, string>>;
}

/**
 * The form a link's reader sends a reply with (T-176c, D-682): their name,
 * their recommendations and, for a report about a record, up to four
 * photographs. A plain form post, no script. What was typed comes back
 * after a problem; photographs have to be chosen again.
 */
export function sharedReportReplyPage(
  input: SharedReportPageInput & { readonly photos: boolean },
  state: SharedReportReplyState = {},
  status: 200 | 422 | 429 = 200,
): PageReply {
  const paths = sharedReportPaths(input.token);
  const problem = (key: string) => {
    const text = state.problems?.[key];
    return {
      about:
        text === undefined ? html`` : html` aria-invalid="true" aria-describedby="${key}-problem"`,
      line: text === undefined ? html`` : html`<p role="alert" id="${key}-problem">${text}</p>`,
    };
  };
  const [name, words, photos] = ["name", "recommendations", "photos"].map(problem);
  const whole = state.problems?.[""];
  return pageReply(
    status,
    html`<!doctype html>
      <html lang="en">
        <head>
          ${FORM_HEAD}
          <title>Your recommendations: ${input.report.title}</title>
        </head>
        <body>
          <main>
            <p>${input.report.organizationName}</p>
            <h1>Your recommendations</h1>
            <h2>${input.report.title}</h2>
            <p>
              What you send goes to the organization's staff, who decide what to add to their
              records. <a href="${paths.page}">Back to the report</a>
            </p>
            ${whole === undefined ? html`` : html`<p role="alert">${whole}</p>`}
            <form method="post" action="${paths.reply}" enctype="multipart/form-data">
              <label for="name">Your name</label>
              ${name?.line ?? html``}
              <input
                id="name"
                name="name"
                type="text"
                autocomplete="name"
                required
                maxlength="${REPORT_REPLY_LIMITS.name}"
                value="${state.name ?? ""}"
                ${name?.about ?? html``}
              />
              <label for="recommendations">Your recommendations</label>
              ${words?.line ?? html``}
              <textarea
                id="recommendations"
                name="recommendations"
                rows="10"
                required
                maxlength="${REPORT_REPLY_LIMITS.recommendations}"
                ${words?.about ?? html``}
              >
${state.recommendations ?? ""}</textarea>
              ${
                !input.photos
                  ? html``
                  : html`<p>
                        Up to ${REPORT_REPLY_LIMITS.photos} photographs, JPEG or PNG, at most 10 MB
                        each and 20 MB together.
                      </p>
                      ${photos?.line ?? html``}
                      ${Array.from(
                        { length: REPORT_REPLY_LIMITS.photos },
                        (_, i) =>
                          html`<label for="photo${i + 1}">Photograph ${i + 1} (optional)</label>
                            <input
                              id="photo${i + 1}"
                              name="photo${i + 1}"
                              type="file"
                              accept="image/jpeg,image/png"
                            />`,
                      )}`
              }
              <button type="submit">Send</button>
            </form>
          </main>
        </body>
      </html>`,
    { posts: true },
  );
}

/** After a reply was taken (T-176c). */
export function sharedReportReplySentPage(input: SharedReportPageInput): PageReply {
  const paths = sharedReportPaths(input.token);
  return pageReply(
    200,
    html`<!doctype html>
      <html lang="en">
        <head>
          ${HEAD}
          <title>Thank you</title>
        </head>
        <body>
          <main>
            <h1>Thank you</h1>
            <p>Your recommendations were sent to ${input.report.organizationName}.</p>
            <p><a href="${paths.page}">Back to the report</a></p>
          </main>
        </body>
      </html>`,
  );
}
