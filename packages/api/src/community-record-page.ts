/**
 * "Describe this item in your own words" on a site's public host (T-174,
 * D-661): the form an invited community, family or person opens from the
 * one-time link staff sent, at `/site/community-record?t=<secret>`, drawn
 * and taken without script. Loaded on first use (public-pages.ts), never at
 * start-up.
 *
 * - **The link is the only key.** Its secret is in the query string, which
 *   the server never logs, then in a hidden field. A used, withdrawn,
 *   run-out or unknown one gets the same page, saying only that the link is
 *   no longer open. No seal or time limit on the form itself: people may
 *   take days over their words, and nothing can be sent without the secret.
 * - **What the page tells.** Who is invited, what staff wrote to them, and
 *   the item's title only when the public may see the item.
 * - **Sending** hands the words to the service, which keeps them in review
 *   and closes the link in the same step. Refused, the form comes back with
 *   what was typed and each problem beside its field. Every value is escaped
 *   (D-147).
 */
import {
  MAX_COMMUNITY_CREDIT,
  MAX_COMMUNITY_DATES,
  MAX_COMMUNITY_DESCRIPTION,
  MAX_COMMUNITY_NOTE,
  MAX_COMMUNITY_TITLE,
  PUBLIC_COMMUNITY_RECORD_ACTOR,
} from "@oculus/core/community-records";
import type { RecordService } from "@oculus/service";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { layout, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";

/** What the public host hands this module for one request. */
export interface CommunityRecordRequest {
  readonly site: { readonly organizationId: string; readonly siteId: string };
  readonly look: Look;
  /** The link's secret, as given. */
  readonly token: string;
  /** The posted fields (a form post). */
  readonly fields?: Readonly<Record<string, string>>;
  readonly form: RecordService["communityInvitationForLink"];
  readonly submit: RecordService["receiveCommunityRecord"];
}

type Kind = "line" | "text" | "email";

/** The form's fields, in order, and the service's names for them. */
const FIELDS: readonly {
  readonly name: string;
  readonly key: string;
  readonly kind: Kind;
  readonly required: boolean;
  readonly max: number;
  readonly rows?: number;
  readonly hint?: true;
}[] = [
  {
    name: "credit",
    key: "credit",
    kind: "line",
    required: true,
    max: MAX_COMMUNITY_CREDIT,
    hint: true,
  },
  {
    name: "author",
    key: "author",
    kind: "line",
    required: false,
    max: MAX_COMMUNITY_CREDIT,
    hint: true,
  },
  {
    name: "title",
    key: "title",
    kind: "line",
    required: true,
    max: MAX_COMMUNITY_TITLE,
    hint: true,
  },
  {
    name: "description",
    key: "description",
    kind: "text",
    required: true,
    max: MAX_COMMUNITY_DESCRIPTION,
    rows: 12,
    hint: true,
  },
  {
    name: "dates",
    key: "dates",
    kind: "line",
    required: false,
    max: MAX_COMMUNITY_DATES,
    hint: true,
  },
  { name: "names", key: "names", kind: "text", required: false, max: 11_000, rows: 4, hint: true },
  { name: "language", key: "language", kind: "line", required: false, max: 35, hint: true },
  {
    name: "wishes",
    key: "staffNote",
    kind: "text",
    required: false,
    max: MAX_COMMUNITY_NOTE,
    rows: 4,
    hint: true,
  },
  { name: "email", key: "contactEmail", kind: "email", required: false, max: 254, hint: true },
];

interface FormState {
  readonly fields: Readonly<Record<string, string>>;
  /** Problems by form field name ("" for the whole form). */
  readonly problems?: Readonly<Record<string, string>>;
}

function fieldHtml(
  language: string | undefined,
  field: (typeof FIELDS)[number],
  state: FormState,
): SafeHtml {
  const id = `c-${field.name}`;
  const value = state.fields[field.name] ?? "";
  const problem = state.problems?.[field.name];
  const described = [
    ...(field.hint === true ? [`${id}-hint`] : []),
    ...(problem === undefined ? [] : [`${id}-problem`]),
  ].join(" ");
  const about = html`${described === "" ? "" : html` aria-describedby="${described}"`}${
    problem === undefined ? "" : html` aria-invalid="true"`
  }${field.required ? html` required` : ""}`;
  return html`<div class="form-field">
    <label for="${id}"
      >${pt(language, `public.voices.form.${field.name}`)}
      <span class="muted"
        >${pt(language, field.required ? "public.message.required" : "public.message.optional")}</span
      ></label
    >
    ${field.hint === true ? html`<p class="muted" id="${id}-hint">${pt(language, `public.voices.form.${field.name}_hint`)}</p>` : ""}
    ${problem === undefined ? "" : html`<p class="problem" id="${id}-problem">${problem}</p>`}
    ${
      field.kind === "text"
        ? html`<textarea
            id="${id}"
            name="${field.name}"
            rows="${field.rows ?? 4}"
            maxlength="${field.max}"
            ${about}
          >
${value}</textarea>`
        : html`<input
            id="${id}"
            name="${field.name}"
            type="${field.kind === "email" ? "email" : "text"}"
            maxlength="${field.max}"
            value="${value}"
            ${field.kind === "email" ? html` autocomplete="email"` : ""}${about}
          />`
    }
  </div>`;
}

const context = (site: CommunityRecordRequest["site"]) => ({
  organizationId: site.organizationId,
  actor: PUBLIC_COMMUNITY_RECORD_ACTOR,
});

function plainPage(look: Look, title: string, text: string, status: 200 | 404): PageReply {
  return pageReply(
    status,
    layout(look, {
      title,
      main: html`<h1>${title}</h1>
        <div class="panel">
          <p>${text}</p>
          <p><a href="/">${pt(look.language, "public.go_home", { site: look.siteName })}</a></p>
        </div>`,
    }),
  );
}

/** One page for every link that isn't open, whatever the reason. */
const closedPage = (look: Look): PageReply =>
  plainPage(
    look,
    pt(look.language, "public.link_expired.title"),
    pt(look.language, "public.voices.form.closed", { site: look.siteName }),
    404,
  );

type Open = Extract<
  Awaited<ReturnType<RecordService["communityInvitationForLink"]>>,
  { ok: true }
>["value"];

function formPage(
  r: CommunityRecordRequest,
  open: Open,
  state: FormState,
  status: 200 | 422 = 200,
): PageReply {
  const { look } = r;
  const language = look.language;
  const heading = pt(language, "public.voices.form.heading");
  const whole = state.problems?.[""];
  const agree = state.problems?.agree;
  return pageReply(
    status,
    layout(look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        <p>
          ${pt(language, "public.voices.form.invited", { who: open.invited, site: look.siteName })}
        </p>
        ${open.itemTitle === null ? "" : html`<p>${pt(language, "public.message.about", { title: open.itemTitle })}</p>`}
        ${
          open.message === ""
            ? ""
            : html`<blockquote class="panel">
                ${open.message.split("\n").map((line) => html`<p>${line}</p>`)}
              </blockquote>`
        }
        <form class="site-form panel" method="post" action="/site/community-record">
          <p>${pt(language, "public.voices.form.intro")}</p>
          ${whole === undefined ? "" : html`<div class="problem" role="alert"><p>${whole}</p></div>`}
          <input type="hidden" name="t" value="${r.token}" />
          ${FIELDS.map((f) => fieldHtml(language, f, state))}
          <div class="form-field">
            ${agree === undefined ? "" : html`<p class="problem" id="c-agree-problem">${agree}</p>`}
            <label class="choice"
              ><input
                type="checkbox"
                name="agree"
                value="yes"
                required${state.fields.agree === "yes" ? html` checked` : ""}${agree === undefined ? "" : html` aria-invalid="true" aria-describedby="c-agree-problem"`}
              />
              ${pt(language, "public.voices.form.agree", { site: look.siteName })}</label
            >
          </div>
          <p><button type="submit">${pt(language, "public.voices.form.send")}</button></p>
        </form>`,
    }),
  );
}

/** `GET /site/community-record?t=`: the form, starting with who was invited as the credit. */
export async function showCommunityRecordForm(r: CommunityRecordRequest): Promise<PageReply> {
  const open = await r.form(context(r.site), r.site.siteId, r.token);
  if (!open.ok) return closedPage(r.look);
  return formPage(r, open.value, { fields: { credit: open.value.invited } });
}

/** `POST /site/community-record`: handed to the service, once. */
export async function takeCommunityRecord(r: CommunityRecordRequest): Promise<PageReply> {
  const language = r.look.language;
  const fields = r.fields ?? {};
  const open = await r.form(context(r.site), r.site.siteId, r.token);
  if (!open.ok) return closedPage(r.look);
  const problems: Record<string, string> = {};
  if (fields.agree !== "yes") problems.agree = pt(language, "public.voices.form.problem.agree");
  const words: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const value = fields[field.name] ?? "";
    if (value.trim() === "") continue;
    words[field.key] =
      field.name === "names" ? value.split(/\r\n|\r|\n/u).filter((n) => n.trim() !== "") : value;
  }
  // Without their agreement nothing is sent: the link stays open.
  if (Object.keys(problems).length > 0) {
    return formPage(r, open.value, { fields, problems }, 422);
  }
  const result = await r.submit(context(r.site), r.site.siteId, r.token, words);
  if (!result.ok) {
    if (result.issues.some((i) => i.code === "unknown_link")) return closedPage(r.look);
    for (const i of result.issues) {
      const field = FIELDS.find((f) => f.key === i.path[0]);
      if (field !== undefined) {
        problems[field.name] = pt(language, `public.voices.form.problem.${field.name}`);
      }
    }
    if (Object.keys(problems).length === 0) {
      problems[""] = pt(language, "public.voices.form.problem.again");
    }
    return formPage(r, open.value, { fields, problems }, 422);
  }
  return plainPage(
    r.look,
    pt(language, "public.message.sent_title"),
    pt(language, "public.voices.form.sent", { site: r.look.siteName }),
    200,
  );
}
