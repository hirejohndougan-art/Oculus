/**
 * "Do you know more about this item? · Report a problem" on a site's public
 * host (T-196a): the form at `/site/messages/:recordId`, drawn and taken
 * without script, for a record public on that site. Loaded on first use
 * (public-pages.ts), never at start-up.
 *
 * - **Drawn** inside the site's layout: what the message is about (five
 *   kinds, as radio buttons), the sender's name, email address and phone
 *   (optional), the message and "how do you know this?" (optional), each
 *   with its label, whether it is required and its problem (linked with
 *   `aria-describedby`, `aria-invalid`); a line saying they may be contacted
 *   and their details are never published; a hidden honeypot and the form's
 *   seal. Every value is escaped (D-147); what was typed comes back after a
 *   refusal.
 * - **Taken** within the site forms' limits (D-173 on D-150, `FORM_LIMITS`):
 *   an empty honeypot, an unbroken seal for this site and record drawn at
 *   least `minFillSeconds` and at most `maxFillHours` before and never spent
 *   (the service spends it with the message, S-399, D-400), at most
 *   `perAddressPerHour` from an address and `perSitePerDay` for the site
 *   (in the database in one-request mode), then the service's own daily cap.
 *   A refused post stores nothing. Once taken, a thank-you page.
 * - A record not public on the site (a draft, another site's, a missing
 *   one) answers as any missing page (D-133).
 * - **A photo or document** (T-196c2b, D-610), where the server keeps files:
 *   the form posts `multipart/form-data` (still no script) with one optional
 *   file, read by `multipart-form.ts` (loaded here only) from a body the
 *   route limits to `MESSAGE_POST_MAX_BYTES`, received into the store and
 *   handed to the service, which checks its bytes, size and name; a refused
 *   file is said beside the field and nothing is kept. A form shown again
 *   for any other reason asks for the file again (S-1750).
 * - **A web link in it** (S-3360): the message waits in Junk, and the page
 *   asks for the six digits emailed to the address given; typed right, it
 *   goes to the staff. The digits are posted here with the message's ID, at
 *   most `CODES_PER_ADDRESS_PER_HOUR` tries an address.
 */
import { isRecordId } from "@oculus/core";
import { PUBLIC_ITEM_MESSAGE_ACTOR, ITEM_MESSAGE_KINDS } from "@oculus/core/item-messages";
import type { FileStore, RecordService } from "@oculus/service";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import type { VisitorMessageCodeMailInput } from "./mail-messages.js";
import { layout, type Look } from "./public-pages.js";
import { pt } from "./public-words.js";
import type { SharedCounts } from "./rate-limit.js";
import { FORM_LIMITS, FormCounter, SubmissionSeal } from "./site-form-page.js";

/** What the public host hands this module for one request. */
export interface ItemMessageRequest {
  readonly site: { readonly organizationId: string; readonly siteId: string };
  readonly look: Look;
  readonly recordId: string;
  /** The client's address key (`clientKey`), for the per-address limit. */
  readonly client: string;
  /** The posted fields (a form post). */
  readonly fields?: Readonly<Record<string, string>>;
  /** A multipart post's body (T-196c2b): its boundary and its bytes, read once. */
  readonly multipart?: {
    readonly boundary: string;
    readonly chunks: () => AsyncIterable<Uint8Array>;
  };
  readonly messages: {
    readonly seal: SubmissionSeal;
    readonly target: RecordService["itemMessageTarget"];
    readonly submit: RecordService["receiveItemMessage"];
    /** With a file (T-196c2b); left out, the form takes no file. */
    readonly submitWithFile?: RecordService["receiveItemMessageWithFile"];
    /** The code for a message with a web link (S-3360); left out, none is asked for. */
    readonly deliverCode?: (message: VisitorMessageCodeMailInput) => Promise<void>;
    readonly confirm?: RecordService["confirmItemMessage"];
    readonly anotherCode?: RecordService["anotherItemMessageCode"];
  };
  /** Where a visitor's file is received (T-196c2b); left out, the form takes no file. */
  readonly store?: FileStore;
  readonly counts: FormCounter;
  readonly shared?: SharedCounts;
  readonly now: number;
  readonly notFound: () => PageReply;
}

/** The form's fields, in order, and the service's names for them. */
const FIELDS = [
  { name: "name", key: "name", label: "public.message.name", required: true, max: 100 },
  { name: "email", key: "email", label: "public.message.email", required: true, max: 254 },
  { name: "phone", key: "phone", label: "public.message.phone", required: false, max: 40 },
  { name: "message", key: "message", label: "public.message.message", required: true, max: 5000 },
  {
    name: "how_known",
    key: "howKnown",
    label: "public.message.how_known",
    required: false,
    max: 2000,
  },
] as const;

const AUTOCOMPLETE: Readonly<Record<string, string>> = {
  name: "name",
  email: "email",
  phone: "tel",
};

/** The file types the form offers (D-610); the service checks the bytes. */
const FILE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain";

interface FormState {
  readonly token: string;
  /** The form takes a file (T-196c2b). */
  readonly files?: boolean;
  readonly fields?: Readonly<Record<string, string>>;
  /** Problems by form field name ("" for the whole form). */
  readonly problems?: Readonly<Record<string, string>>;
}

function fieldHtml(
  language: string | undefined,
  field: (typeof FIELDS)[number],
  state: FormState,
): SafeHtml {
  const id = `m-${field.name}`;
  const value = state.fields?.[field.name] ?? "";
  const problem = state.problems?.[field.name];
  const invalid =
    problem === undefined ? "" : html` aria-invalid="true" aria-describedby="${id}-problem"`;
  const required = field.required ? html` required` : "";
  const auto = AUTOCOMPLETE[field.name];
  const input =
    field.name === "message" || field.name === "how_known"
      ? html`<textarea
          id="${id}"
          name="${field.name}"
          rows="${field.name === "message" ? "8" : "3"}"
          maxlength="${field.max}"
          ${required}${invalid}
        >
${value}</textarea>`
      : html`<input
          id="${id}"
          name="${field.name}"
          type="${field.name === "email" ? "email" : field.name === "phone" ? "tel" : "text"}"
          maxlength="${field.max}"
          value="${value}"
          ${auto === undefined ? "" : html` autocomplete="${auto}"`}${required}${invalid}
        />`;
  return html`<div class="form-field">
    <label for="${id}"
      >${pt(language, field.label)}
      <span class="muted"
        >${pt(language, field.required ? "public.message.required" : "public.message.optional")}</span
      ></label
    >
    ${problem === undefined ? "" : html`<p class="problem" id="${id}-problem">${problem}</p>`}
    ${input}
  </div>`;
}

/** The optional file (T-196c2b): a photo or document, its problem beside it. */
function fileHtml(language: string | undefined, state: FormState): SafeHtml {
  const problem = state.problems?.file;
  const invalid =
    problem === undefined
      ? html` aria-describedby="m-file-hint"`
      : html` aria-invalid="true" aria-describedby="m-file-hint m-file-problem"`;
  return html`<div class="form-field">
    <label for="m-file"
      >${pt(language, "public.message.file")}
      <span class="muted">${pt(language, "public.message.optional")}</span></label
    >
    <p class="muted" id="m-file-hint">${pt(language, "public.message.file_hint")}</p>
    ${problem === undefined ? "" : html`<p class="problem" id="m-file-problem">${problem}</p>`}
    <input id="m-file" name="file" type="file" accept="${FILE_ACCEPT}" ${invalid} />
  </div>`;
}

function kindHtml(language: string | undefined, state: FormState): SafeHtml {
  const chosen = state.fields?.kind ?? "";
  const problem = state.problems?.kind;
  return html`<fieldset
    class="form-field"
    ${problem === undefined ? "" : html` aria-describedby="m-kind-problem"`}
  >
    <legend>
      ${pt(language, "public.message.kind")}
      <span class="muted">${pt(language, "public.message.required")}</span>
    </legend>
    ${problem === undefined ? "" : html`<p class="problem" id="m-kind-problem">${problem}</p>`}
    ${ITEM_MESSAGE_KINDS.map(
      (kind) =>
        html`<label class="choice"
          ><input
            type="radio"
            name="kind"
            value="${kind}"
            required${chosen === kind ? html` checked` : ""}
          />
          ${pt(language, `public.message.kind.${kind}`)}</label
        >`,
    )}
  </fieldset>`;
}

/** The form page. */
export function itemMessageFormPage(
  look: Look,
  recordId: string,
  title: string,
  state: FormState,
  status: 200 | 422 | 429 = 200,
): PageReply {
  const language = look.language;
  const whole = state.problems?.[""];
  const heading = pt(language, "public.message.title");
  // What the form keeps and who reads it, and the site's privacy page when it is live (T-196c5).
  const privacy = look.legal?.find((l) => l.href === "/privacy");
  return pageReply(
    status,
    layout(look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        <p>
          ${pt(language, "public.message.about", { title: title === "" ? "—" : title })} ·
          <a href="/records/${recordId}"
            >${pt(language, "public.message.back", { title: title === "" ? recordId : title })}</a
          >
        </p>
        <form
          class="site-form item-message panel"
          method="post"
          action="/site/messages/${recordId}"
          ${state.files === true ? html` enctype="multipart/form-data"` : ""}
        >
          <p>${pt(language, "public.message.intro")}</p>
          <p>
            ${pt(language, "public.message.who_reads")}
            ${
              privacy === undefined
                ? ""
                : html`<a href="${privacy.href}">${pt(language, "public.message.privacy")}</a>`
            }
          </p>
          ${whole === undefined ? "" : html`<div class="problem" role="alert"><p>${whole}</p></div>`}
          <input type="hidden" name="t" value="${state.token}" />
          ${kindHtml(language, state)} ${FIELDS.map((f) => fieldHtml(language, f, state))}
          ${state.files === true ? fileHtml(language, state) : ""}
          <div class="trap" aria-hidden="true">
            <label for="m-website">${pt(language, "public.form.leave_empty")}</label>
            <input id="m-website" name="website" type="text" tabindex="-1" autocomplete="off" />
          </div>
          <p><button type="submit">${pt(language, "public.message.send")}</button></p>
        </form>`,
    }),
  );
}

/** The page after a message was taken. */
export function itemMessageSentPage(
  look: Look,
  recordId: string,
  title: string,
  already = false,
): PageReply {
  const language = look.language;
  return pageReply(
    200,
    layout(look, {
      title: pt(language, "public.message.sent_title"),
      main: html`<h1>${pt(language, "public.message.sent_title")}</h1>
        <div class="panel">
          <p>
            ${
              already
                ? pt(language, "public.message.already")
                : pt(language, "public.message.sent", { site: look.siteName })
            }
          </p>
          <p>
            <a href="/records/${recordId}"
              >${pt(language, "public.message.back", { title: title === "" ? recordId : title })}</a
            >
          </p>
        </div>`,
    }),
  );
}

/** The page that asks for the emailed digits (S-3360). */
function itemMessageCodePage(
  look: Look,
  recordId: string,
  messageId: string,
  said: { readonly problem?: string; readonly note?: string } = {},
  status: 200 | 422 | 429 = 200,
): PageReply {
  const language = look.language;
  const { problem, note } = said;
  const heading = pt(language, "public.message.code_title");
  return pageReply(
    status,
    layout(look, {
      title: heading,
      main: html`<h1>${heading}</h1>
        <form
          class="site-form item-message panel"
          method="post"
          action="/site/messages/${recordId}"
        >
          <p>${pt(language, "public.message.code_why")}</p>
          ${note === undefined ? "" : html`<p role="status">${note}</p>`}
          <input type="hidden" name="waiting" value="${messageId}" />
          <div class="form-field">
            <label for="m-code">${pt(language, "public.message.code")}</label>
            ${
              problem === undefined
                ? ""
                : html`<p class="problem" id="m-code-problem" role="alert">${problem}</p>`
            }
            <input
              id="m-code"
              name="code"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="12"
              ${
                problem === undefined
                  ? ""
                  : html` aria-invalid="true" aria-describedby="m-code-problem"`
              }
            />
          </div>
          <p>
            <button type="submit">${pt(language, "public.message.code_send")}</button>
            <button type="submit" name="again" value="1">
              ${pt(language, "public.message.code_again")}
            </button>
          </p>
        </form>`,
    }),
  );
}

/** Tries of a code, and codes sent again, an address may make in an hour. */
export const CODES_PER_ADDRESS_PER_HOUR = 30;

/** Emails a code; what the page says when it couldn't be sent. */
async function sendCode(
  r: ItemMessageRequest,
  code: Omit<VisitorMessageCodeMailInput, "language">,
): Promise<string | undefined> {
  try {
    if (r.messages.deliverCode === undefined) throw new Error("no mail");
    await r.messages.deliverCode({ ...code, language: r.look.language });
    return undefined;
  } catch {
    return pt(r.look.language, "public.message.problem.code_not_sent");
  }
}

/** The digits typed, or another code asked for (S-3360). */
async function takeCode(r: ItemMessageRequest, title: string): Promise<PageReply> {
  const { fields = {}, messages, look } = r;
  const language = look.language;
  const waiting = fields.waiting ?? "";
  const { confirm, anotherCode } = messages;
  if (confirm === undefined || anotherCode === undefined || !isRecordId(waiting)) {
    return r.notFound();
  }
  const key = `code:${r.client}`;
  let allowed: boolean;
  if (r.shared === undefined) {
    allowed = r.counts.allows(key, CODES_PER_ADDRESS_PER_HOUR, 3_600_000);
    if (allowed) r.counts.count(key);
  } else {
    allowed = await r.shared.take(
      "itemMessageCode",
      r.client,
      CODES_PER_ADDRESS_PER_HOUR,
      3_600_000,
    );
  }
  const page = (said: Parameters<typeof itemMessageCodePage>[3], status: 200 | 422 | 429) =>
    itemMessageCodePage(look, r.recordId, waiting, said, status);
  if (!allowed) {
    return page({ problem: pt(language, "public.message.problem.code_too_many") }, 429);
  }
  if (fields.again !== undefined) {
    const code = await anotherCode(context(r.site), r.site.siteId, waiting);
    if (!code.ok)
      return page({ problem: pt(language, "public.message.problem.no_more_codes") }, 422);
    const problem = await sendCode(r, code.value);
    return problem === undefined
      ? page({ note: pt(language, "public.message.code_sent_again") }, 200)
      : page({ problem }, 422);
  }
  const tried = await confirm(context(r.site), r.site.siteId, waiting, fields.code ?? "");
  if (tried.ok && tried.value.confirmed) return itemMessageSentPage(look, r.recordId, title);
  return page({ problem: pt(language, "public.message.problem.code") }, 422);
}

/** The message from a post: the form's fields as the service takes them, empty ones left out. */
export function itemMessageFromPost(
  fields: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const kind = fields.kind ?? "";
  if (kind !== "") out.kind = kind;
  for (const field of FIELDS) {
    const value = fields[field.name] ?? "";
    if (value.trim() !== "") out[field.key] = value;
  }
  return out;
}

/** The service's problems, by form field, in the page's words. */
function problemsOf(
  language: string | undefined,
  issues: readonly { readonly path: readonly (string | number)[] }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = String(i.path[0] ?? "");
    if (key === "file") {
      const code = (i as { readonly code?: string }).code;
      out.file = pt(
        language,
        code === "file_type_refused"
          ? "public.message.problem.file_type"
          : code === "file_too_large"
            ? "public.message.problem.file_size"
            : "public.message.problem.file",
      );
    }
    if (key === "kind") out.kind = pt(language, "public.message.problem.kind");
    const field = FIELDS.find((f) => f.key === key);
    if (field !== undefined) out[field.name] = pt(language, `public.message.problem.${field.name}`);
  }
  if (Object.keys(out).length === 0) out[""] = pt(language, "public.message.problem.again");
  return out;
}

const context = (site: ItemMessageRequest["site"]) => ({
  organizationId: site.organizationId,
  actor: PUBLIC_ITEM_MESSAGE_ACTOR,
});

/** The record's title when it takes messages on the site, else `undefined`. */
async function targetOf(r: ItemMessageRequest): Promise<string | undefined> {
  const found = await r.messages.target(context(r.site), r.site.siteId, r.recordId);
  return found.ok ? found.value.title : undefined;
}

/** Whether the form takes a file here (T-196c2b): files are kept, and the service takes them. */
const takesFiles = (r: ItemMessageRequest): boolean =>
  r.store !== undefined && r.messages.submitWithFile !== undefined;

/** `GET /site/messages/:recordId`: the empty form, sealed now. */
export async function showItemMessage(r: ItemMessageRequest): Promise<PageReply> {
  const title = await targetOf(r);
  if (title === undefined) return r.notFound();
  return itemMessageFormPage(r.look, r.recordId, title, {
    token: r.messages.seal.seal(r.site.siteId, r.recordId, r.now),
    files: takesFiles(r),
  });
}

/** Multipart posts read per address in an hour, whatever came of them (R1, 2026-12-16). */
export const MULTIPART_PER_ADDRESS_PER_HOUR = FORM_LIMITS.perAddressPerHour * 2;

/** A multipart post's fields and its file, or `undefined` when it can't be read (T-196c2b). */
async function readPost(multipart: NonNullable<ItemMessageRequest["multipart"]>): Promise<
  | {
      readonly fields: Readonly<Record<string, string>>;
      readonly file?: { readonly fileName: string; readonly bytes: Buffer };
    }
  | undefined
> {
  const chunks: Buffer[] = [];
  for await (const chunk of multipart.chunks()) chunks.push(Buffer.from(chunk));
  const { readMultipart } = await import("./multipart-form.js");
  const read = readMultipart(Buffer.concat(chunks), multipart.boundary, {
    maxParts: 20,
    maxFieldBytes: 20_000,
    maxFiles: 1,
  });
  if (!read.ok) return undefined;
  const file = read.files[0];
  if (file !== undefined && file.field !== "file") return undefined;
  return {
    fields: read.fields,
    ...(file === undefined ? {} : { file: { fileName: file.fileName, bytes: file.bytes } }),
  };
}

async function* oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

/** `POST /site/messages/:recordId`: checked, limited, then sent to the service. */
export async function takeItemMessage(r: ItemMessageRequest): Promise<PageReply> {
  const title = await targetOf(r);
  if (title === undefined) return r.notFound();
  const language = r.look.language;
  const { counts, shared, now } = r;
  const seal = r.messages.seal;
  const files = takesFiles(r);
  if (r.fields?.waiting !== undefined) return takeCode(r, title);
  // A multipart post (T-196c2b): its fields and file read here; anything
  // unreadable answers as a broken post, with nothing kept.
  let fields: Readonly<Record<string, string>> = r.fields ?? {};
  let file: { readonly fileName: string; readonly bytes: Buffer } | undefined;
  let unreadable = false;
  if (r.multipart !== undefined) {
    // Found by R1 (2026-12-16): a multipart body (up to 10 MiB) is read
    // into memory before the seal and the counts, and a post refused for
    // its seal counts nothing, so one address could make the server read
    // body after body. Every multipart post is counted per address first,
    // twice the messages' own limit (room for a refused post sent again),
    // and one over it is refused before a byte of its body is read.
    const uploads = `upload:${r.client}`;
    const limit = MULTIPART_PER_ADDRESS_PER_HOUR;
    let mayRead: boolean;
    if (r.shared === undefined) {
      mayRead = r.counts.allows(uploads, limit, 3_600_000);
      if (mayRead) r.counts.count(uploads);
    } else {
      mayRead = await r.shared.take("itemMessageFile", r.client, limit, 3_600_000);
    }
    if (!mayRead) {
      return itemMessageFormPage(
        r.look,
        r.recordId,
        title,
        {
          token: r.messages.seal.seal(r.site.siteId, r.recordId, r.now),
          problems: {
            "": pt(r.look.language, "public.message.problem.too_many", {
              site: r.look.siteName,
            }),
          },
          files,
        },
        429,
      );
    }
    const post = files ? await readPost(r.multipart) : undefined;
    if (post === undefined) unreadable = true;
    else {
      fields = post.fields;
      file = post.file;
    }
  }
  const again = (problems: Record<string, string>, status: 422 | 429 = 422): PageReply =>
    itemMessageFormPage(
      r.look,
      r.recordId,
      title,
      {
        token: seal.seal(r.site.siteId, r.recordId, now),
        fields,
        // A browser never puts a chosen file back: said, or the message goes without it (S-1750).
        problems:
          file === undefined || problems.file !== undefined
            ? problems
            : { ...problems, file: pt(language, "public.message.problem.file_again") },
        files,
      },
      status,
    );
  if (unreadable) return again({ "": pt(language, "public.message.problem.again") });
  // The honeypot: a person never fills it in.
  if ((fields.website ?? "") !== "") {
    return again({ "": pt(language, "public.message.problem.again") });
  }
  const token = fields.t;
  const sealed = seal.check(token, r.site.siteId, r.recordId, now);
  if (sealed === "spent") return itemMessageSentPage(r.look, r.recordId, title, true);
  if (sealed === "too_soon") return again({ "": pt(language, "public.message.problem.too_soon") });
  if (sealed !== "ok" || token === undefined) {
    return again({ "": pt(language, "public.message.problem.expired") });
  }
  const client = `client:${r.client}`;
  const whole = `site:${r.site.siteId}`;
  const allowed =
    shared === undefined
      ? counts.allows(client, FORM_LIMITS.perAddressPerHour, 3_600_000) &&
        counts.allows(whole, FORM_LIMITS.perSitePerDay, 86_400_000)
      : (await shared.take("itemMessage", client, FORM_LIMITS.perAddressPerHour, 3_600_000)) &&
        (await shared.take("itemMessage", whole, FORM_LIMITS.perSitePerDay, 86_400_000));
  if (!allowed) {
    return again(
      { "": pt(language, "public.message.problem.too_many", { site: r.look.siteName }) },
      429,
    );
  }
  const submitWithFile = r.messages.submitWithFile;
  const how = { language, codes: r.messages.deliverCode !== undefined };
  let result: Awaited<ReturnType<RecordService["receiveItemMessage"]>>;
  if (file !== undefined && r.store !== undefined && submitWithFile !== undefined) {
    // Into the store's temporary area; the service checks it and keeps it or not.
    const received = await r.store.receive(
      r.site.organizationId as Parameters<FileStore["receive"]>[0],
      oneChunk(file.bytes),
    );
    if (!received.ok) {
      return again({
        file: pt(
          language,
          received.code === "file_too_large"
            ? "public.message.problem.file_size"
            : "public.message.problem.file",
        ),
      });
    }
    result = await submitWithFile(
      context(r.site),
      r.site.siteId,
      r.recordId,
      itemMessageFromPost(fields),
      SubmissionSeal.nonceOf(token),
      { received: received.file, name: file.fileName },
      how,
    );
  } else {
    result = await r.messages.submit(
      context(r.site),
      r.site.siteId,
      r.recordId,
      itemMessageFromPost(fields),
      SubmissionSeal.nonceOf(token),
      how,
    );
  }
  if (!result.ok) {
    const codes = new Set(result.issues.map((i) => i.code));
    if (codes.has("seal_spent")) {
      seal.spend(token, now);
      return itemMessageSentPage(r.look, r.recordId, title, true);
    }
    if (codes.has("unknown_item") || codes.has("unknown_site")) return r.notFound();
    if (codes.has("too_many_messages")) {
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
  const { id, code } = result.value;
  if (code !== undefined) {
    const problem = await sendCode(r, code);
    return itemMessageCodePage(
      r.look,
      r.recordId,
      id,
      problem === undefined ? {} : { problem },
      problem === undefined ? 200 : 422,
    );
  }
  return itemMessageSentPage(r.look, r.recordId, title);
}
