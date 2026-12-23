/**
 * Visitors' own pages on a public site (T-172c, D-658): signing in with an
 * email address and an emailed code, their groups and the records those
 * groups let them see, and, for a group's steward, its members. Loaded on
 * first use (public-pages.ts), never at start-up. Every page works with
 * scripts off, and none exists (the site's page-not-found page) while the
 * site doesn't let visitors sign in. Their favourites and saved lists are
 * in visitor-list-pages.ts (T-172e).
 *
 * - **Never staff.** These pages read two cookies of their own
 *   (`__Host-oculus_visitor_session` and `…_visitor_code`) and never the
 *   staff's session; no staff route reads theirs. What signing in opens is
 *   decided by the database at each read (0660's `visitor_sees_protocol`).
 * - **Nothing says whether an address has an account.** Every address that
 *   could be one gets the same answer, in the same steps: a code is made
 *   and emailed whether or not it has an account (the first sign-in makes
 *   it), and past the address's own limit the answer is still the same.
 *   Only the limits on the asking computer and the whole site are told.
 * - **A code** works for 10 minutes and 5 tries, only in the browser that
 *   asked (its cookie), and once. Every reason one isn't taken is one
 *   answer. **A sign-in** lasts 7 days at most, with a new token each time.
 * - **Google and Microsoft** (S-655): only where the site's manager turned
 *   one on; visitor-provider-sign-in.ts does it, loaded only then. The
 *   emailed code stays beside it.
 * - Every change is a form post, which the server takes only from this
 *   site's own pages (the Origin check), and answers with a redirect, so a
 *   page loaded again changes nothing.
 */
import { isRecordId, normalizeEmail } from "@oculus/core";
import type { Database, SecretKeyring } from "@oculus/db";
import {
  VISITOR_CODE_SECONDS,
  VISITOR_SESSION_SECONDS,
  addGroupMember,
  asGroupSteward,
  decoyVisitorToken,
  deleteOwnVisitorAccount,
  deleteVisitorTie,
  endVisitorSession,
  finishVisitorCode,
  listGroupMembers,
  offeredVisitorProviders,
  readSignedInVisitor,
  readVisitorSignIn,
  readVisitorTies,
  removeGroupMember,
  startVisitorCode,
  visitorRecordCandidates,
  type SignedInVisitor,
  type VisitorGroupMember,
  type VisitorProvider,
} from "@oculus/db/on-demand";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import type { VisitorCodeMailInput } from "./mail-messages.js";
import { html, pageReply, type PageReply, type SafeHtml } from "./pages.js";
import { layout, type Look } from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { pt } from "./public-words.js";
import type { SharedCounts } from "./rate-limit.js";
import type { OculusReply, OculusRequest } from "./routes.js";
import type { FormCounter } from "./site-form-page.js";

const HOUR = 3_600_000;

/** How often visitors may ask and try, beside each code's and address's own limits (0660). */
export const VISITOR_LIMITS = Object.freeze({
  /** Codes one client address may ask for in an hour. */
  codesPerAddressPerHour: 10,
  /** Codes a whole site sends in a day. */
  codesPerSitePerDay: 500,
  /** Codes one client address may try in an hour. */
  triesPerAddressPerHour: 30,
  /** Changes to groups' members from one client address in an hour. */
  changesPerAddressPerHour: 200,
  /** Sign-ins with Google or Microsoft one client address may start in an hour (S-655). */
  providerStartsPerAddressPerHour: 30,
  /** The same for a whole site in a day. */
  providerStartsPerSitePerDay: 2_000,
  /** Changes to visitors' own lists from one client address in an hour (T-172e). */
  listChangesPerAddressPerHour: 600,
  /** Records on a page of "Items shared with your groups", and of a list. */
  recordsPerPage: 25,
});

/** What the public host hands this module for one request. */
export interface VisitorPageRequest {
  readonly site: PublicSite;
  readonly look: Look;
  /** The writer's pool: accounts, codes and sessions, never the public reader's. */
  readonly db: Database;
  readonly request: OculusRequest;
  readonly reply: OculusReply;
  /** The client's address key (`clientKey`), for the per-address limits. */
  readonly client: string;
  /** Queues a code's email; left out, this server sends none and no one can sign in. */
  readonly deliver?: (message: VisitorCodeMailInput) => Promise<void>;
  readonly counts: FormCounter;
  readonly shared?: SharedCounts;
  /** A record's title and date as the visitor asking may read them now; undefined when they may not. */
  readonly recordText: (
    id: string,
  ) => Promise<{ readonly title: string; readonly date?: string } | undefined>;
  readonly notFound: () => PageReply;
  /** Signing in with Google or Microsoft (S-655); left out, this server offers neither. */
  readonly providers?: VisitorProviderSetting;
}

/** What signing in with Google or Microsoft needs of this server. */
export interface VisitorProviderSetting {
  /** The keyring the organization's details are sealed with. */
  readonly keyring: SecretKeyring;
  /** The site's own address, as visitors reach it (no path of a request's). */
  readonly address: string;
  /** Logs why one failed: a fixed code, never a value from the provider. */
  readonly failed: (code: string) => void;
  /** Reaches the providers (tests give a made-up one); default the global `fetch`. */
  readonly fetch?: typeof fetch;
}

/** The pages, by what the address names. */
export type VisitorPage =
  | "account"
  | "askCode"
  | "codeForm"
  | "signIn"
  | "signOut"
  | "deleteForm"
  | "delete"
  | "items"
  | "group"
  | "addMember"
  | "removeMember"
  | "providerStart"
  | "providerCallback"
  | "providerRemove"
  | VisitorListPage;

/** The pages of a visitor's own lists (visitor-list-pages.ts, T-172e). */
export type VisitorListPage =
  | "lists"
  | "makeList"
  | "list"
  | "removeFromList"
  | "renameList"
  | "deleteListForm"
  | "deleteList"
  | "saveForm"
  | "save";

export const ACCOUNT = "/site/account";

/** Sends the browser on, with whatever cookies were set: no page of its own. */
export function goTo(r: VisitorPageRequest, address: string): PageReply | undefined {
  r.reply.status(303).header("location", address);
  return undefined;
}

/** One posted field, as typed; "" when it isn't there. */
export function field(r: VisitorPageRequest, name: string): string {
  const body = r.request.body;
  if (typeof body !== "object" || body === null || !Object.hasOwn(body, name)) return "";
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" ? value : "";
}

/** Counts one for `key`; false past `limit` in the window (one-request mode: in the database). */
export async function within(
  r: VisitorPageRequest,
  bucket: string,
  key: string,
  limit: number,
  windowMs = HOUR,
): Promise<boolean> {
  if (r.shared !== undefined) return r.shared.take(bucket, key, limit, windowMs);
  const name = `${bucket}:${key}`;
  if (!r.counts.allows(name, limit, windowMs)) return false;
  r.counts.count(name);
  return true;
}

const say = (
  r: VisitorPageRequest,
  key: string,
  values?: Readonly<Record<string, string | number>>,
): string => pt(r.look.language, `public.account.${key}`, values);

export function page(
  r: VisitorPageRequest,
  title: string,
  main: SafeHtml,
  status: 200 | 422 | 429 = 200,
  formOrigins: readonly string[] = [],
): PageReply {
  return pageReply(
    status,
    layout(r.look, {
      title,
      main: html`<h1>${title}</h1>
        ${main}`,
    }),
    { formOrigins },
  );
}

export const problemHtml = (problem: string | undefined): SafeHtml | "" =>
  problem === undefined ? "" : html`<div class="problem" role="alert"><p>${problem}</p></div>`;

// ---------------------------------------------------------------------------
// Signing in

/**
 * The item someone not signed in chose to save (T-172e), carried through the
 * sign-in by its ID in each address and form: only an ID, never an address,
 * so it can send the browser nowhere but to that item's own save page.
 */
function toSave(r: VisitorPageRequest): string | undefined {
  const asked = r.request.query.save;
  const id = typeof asked === "string" ? asked : field(r, "save");
  return isRecordId(id) ? id : undefined;
}

const withSave = (r: VisitorPageRequest, address: string): string => {
  const id = toSave(r);
  return id === undefined ? address : `${address}?save=${id}`;
};

const saveField = (r: VisitorPageRequest): SafeHtml | "" => {
  const id = toSave(r);
  return id === undefined ? "" : html`<input type="hidden" name="save" value="${id}" />`;
};

async function emailForm(
  r: VisitorPageRequest,
  problem?: string,
  status?: 422 | 429,
): Promise<PageReply> {
  const { site } = r;
  const privacy = r.look.legal?.find((l) => l.href === "/privacy");
  const offered =
    r.providers === undefined
      ? []
      : await offeredVisitorProviders(r.db, site.organizationId, site.siteId);
  const provider = offered.length === 0 ? undefined : await import("./visitor-provider-sign-in.js");
  return page(
    r,
    say(r, "sign_in"),
    html`<form class="site-form panel" method="post" action="/site/account/code">
        ${saveField(r)}
        <p>${say(r, "sign_in_help", { site: r.look.siteName })}</p>
        ${problemHtml(problem)}
        ${
          r.deliver === undefined
            ? html`<p>${say(r, "no_email")}</p>`
            : html`<div class="form-field">
                  <label for="v-email">${say(r, "email")}</label>
                  <input
                    id="v-email"
                    name="email"
                    type="email"
                    autocomplete="email"
                    maxlength="254"
                    required
                  />
                </div>
                <p class="muted">
                  ${say(r, "email_kept")}
                  ${
                    privacy === undefined
                      ? ""
                      : html`<a href="${privacy.href}"
                          >${pt(r.look.language, "public.message.privacy")}</a
                        >`
                  }
                </p>
                <p><button type="submit">${say(r, "send_code")}</button></p>`
        }
      </form>
      ${
        provider === undefined
          ? ""
          : html`<section class="panel" aria-labelledby="v-providers">
              <h2 id="v-providers">${say(r, "provider_title")}</h2>
              <p>${say(r, "provider_help")}</p>
              ${offered.map(
                (p) =>
                  html`<form method="post" action="/site/account/provider/${p}">
                    <p>
                      <button type="submit">
                        ${say(r, "provider_with", { provider: provider.PROVIDER_FACTS[p].name })}
                      </button>
                    </p>
                  </form>`,
              )}
            </section>`
      }`,
    status ?? 200,
    provider?.providerOrigins(offered),
  );
}

async function askCode(r: VisitorPageRequest): Promise<PageReply | undefined> {
  const { site, client, deliver } = r;
  if (deliver === undefined) return emailForm(r);
  const email = normalizeEmail(field(r, "email").trim());
  if (email === undefined) return emailForm(r, say(r, "problem.email"), 422);
  if (
    !(await within(r, "visitorCode", client, VISITOR_LIMITS.codesPerAddressPerHour)) ||
    !(await within(r, "visitorCodeSite", site.siteId, VISITOR_LIMITS.codesPerSitePerDay, 24 * HOUR))
  ) {
    return emailForm(r, say(r, "problem.too_many"), 429);
  }
  const started = await startVisitorCode(r.db, site.organizationId, site.siteId, email);
  if (started !== undefined) {
    // Queued, never waited for; one that can't be queued looks like any
    // email that didn't arrive (the outbox logs it).
    await deliver({
      email: started.email,
      code: started.code,
      expiresAt: started.expiresAt,
      siteName: r.look.siteName,
      ...(r.look.language === undefined ? {} : { language: r.look.language }),
    }).catch(() => undefined);
  }
  // An address past its own limit gets the same answer and a cookie like any other.
  r.reply.setCookie(OCULUS_COOKIES.visitorCode, started?.token ?? decoyVisitorToken(), {
    maxAgeSeconds: VISITOR_CODE_SECONDS,
    sameSite: "strict",
  });
  return goTo(r, withSave(r, "/site/account/code"));
}

function codeForm(r: VisitorPageRequest, problem?: string, status?: 422 | 429): PageReply {
  return page(
    r,
    say(r, "code_title"),
    html`<form class="site-form panel" method="post" action="/site/account/sign-in">
      ${saveField(r)}
      <p>${say(r, "code_sent")}</p>
      ${problemHtml(problem)}
      <div class="form-field">
        <label for="v-code">${say(r, "code")}</label>
        <input
          id="v-code"
          name="code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="20"
          required
        />
      </div>
      <p><button type="submit">${say(r, "sign_in")}</button></p>
      <p><a href="${withSave(r, ACCOUNT)}">${say(r, "new_code")}</a></p>
    </form>`,
    status ?? 200,
  );
}

async function signIn(r: VisitorPageRequest): Promise<PageReply | undefined> {
  const { site } = r;
  if (!(await within(r, "visitorTry", r.client, VISITOR_LIMITS.triesPerAddressPerHour))) {
    return codeForm(r, say(r, "problem.too_many"), 429);
  }
  const done = await finishVisitorCode(
    r.db,
    site.organizationId,
    site.siteId,
    r.request.cookies[OCULUS_COOKIES.visitorCode],
    field(r, "code"),
  );
  if (done === undefined) return codeForm(r, say(r, "problem.code"), 422);
  r.reply.clearCookie(OCULUS_COOKIES.visitorCode);
  const save = toSave(r);
  return signedIn(r, done.token, save === undefined ? ACCOUNT : `/site/account/save/${save}`);
}

/** Gives the browser its new sign-in; the one it had before, if any, ends with it. */
async function signedIn(r: VisitorPageRequest, token: string, address: string): Promise<undefined> {
  await endVisitorSession(
    r.db,
    r.site.organizationId,
    r.site.siteId,
    r.request.cookies[OCULUS_COOKIES.visitorSession],
  );
  r.reply.setCookie(OCULUS_COOKIES.visitorSession, token, {
    maxAgeSeconds: VISITOR_SESSION_SECONDS,
  });
  goTo(r, address);
  return undefined;
}

/** Signing in with Google or Microsoft (S-655): sent there, or back from there. */
async function withProvider(
  r: VisitorPageRequest,
  which: "providerStart" | "providerCallback",
): Promise<PageReply | undefined> {
  const { askedProvider, finishProvider, startProvider } =
    await import("./visitor-provider-sign-in.js");
  const provider = askedProvider(r);
  if (provider === undefined) return r.notFound();
  const { client, site } = r;
  if (which === "providerStart") {
    if (
      !(await within(
        r,
        "visitorProvider",
        client,
        VISITOR_LIMITS.providerStartsPerAddressPerHour,
      )) ||
      !(await within(
        r,
        "visitorProviderSite",
        site.siteId,
        VISITOR_LIMITS.providerStartsPerSitePerDay,
        24 * HOUR,
      ))
    ) {
      return emailForm(r, say(r, "problem.too_many"), 429);
    }
    const address = await startProvider(r, provider);
    return address === undefined ? r.notFound() : goTo(r, address);
  }
  const token = await finishProvider(r, provider);
  r.reply.clearCookie(OCULUS_COOKIES.visitorProvider);
  return token === undefined ? goTo(r, `${ACCOUNT}?provider=failed`) : signedIn(r, token, ACCOUNT);
}

// ---------------------------------------------------------------------------
// The visitor's own pages

const PROVIDER_NAMES: Readonly<Record<VisitorProvider, string>> = Object.freeze({
  google: "Google",
  microsoft: "Microsoft",
});

async function accountPage(r: VisitorPageRequest, visitor: SignedInVisitor): Promise<PageReply> {
  const { groups } = visitor;
  const { organizationId, siteId } = r.site;
  const ties = await readVisitorTies(r.db, organizationId, siteId, visitor.id);
  return page(
    r,
    say(r, "title"),
    html`<div class="panel">
      <p>${say(r, "signed_in_as", { email: visitor.email })}</p>
      <p><a href="/site/account/lists">${pt(r.look.language, "public.lists.title")}</a></p>
      <h2>${say(r, "groups")}</h2>
      ${
        groups.length === 0
          ? html`<p>${say(r, "no_groups", { site: r.look.siteName })}</p>`
          : html`<ul>
                ${groups.map(
                  (g) =>
                    html`<li>
                      ${g.name}${g.description === "" ? "" : html` <span class="muted">${g.description}</span>`}
                      ${
                        g.steward
                          ? html`<a href="/site/account/groups/${g.id}"
                              >${say(r, "manage_members", { group: g.name })}</a
                            >`
                          : ""
                      }
                    </li>`,
                )}
              </ul>
              <p><a href="/site/account/items">${say(r, "items")}</a></p>`
      }
      ${ties.map(
        (p) =>
          html`<form method="post" action="/site/account/provider/${p}/remove">
            <p>${say(r, "provider_tied", { provider: PROVIDER_NAMES[p] })}</p>
            <button type="submit">
              ${say(r, "provider_untie", { provider: PROVIDER_NAMES[p] })}
            </button>
          </form>`,
      )}
      <form method="post" action="/site/account/sign-out">
        <button type="submit">${say(r, "sign_out")}</button>
      </form>
      <p><a href="/site/account/delete">${say(r, "delete")}</a></p>
    </div>`,
  );
}

function deleteForm(r: VisitorPageRequest): PageReply {
  return page(
    r,
    say(r, "delete"),
    html`<form class="panel" method="post" action="/site/account/delete">
      <p>${say(r, "delete_help", { site: r.look.siteName })}</p>
      <p><button type="submit">${say(r, "delete")}</button></p>
      <p><a href="${ACCOUNT}">${say(r, "back")}</a></p>
    </form>`,
  );
}

/** The records the visitor's groups let them see, each read again as that visitor. */
async function itemsPage(r: VisitorPageRequest, visitor: SignedInVisitor): Promise<PageReply> {
  const { site } = r;
  const asked = r.request.query.page;
  const n = typeof asked === "string" && /^[1-9][0-9]{0,3}$/.test(asked) ? Number(asked) : 1;
  const per = VISITOR_LIMITS.recordsPerPage;
  const ids = await visitorRecordCandidates(r.db, site.organizationId, site.siteId, visitor.id, {
    offset: (n - 1) * per,
    limit: per + 1,
  });
  const shown: { id: string; title: string; date?: string }[] = [];
  for (const id of ids.slice(0, per)) {
    const text = await r.recordText(id);
    if (text !== undefined) shown.push({ id, ...text });
  }
  const link = (to: number, words: string) =>
    html`<a href="/site/account/items?page=${to}">${words}</a>`;
  return page(
    r,
    say(r, "items"),
    html`<div class="panel">
      <p>${say(r, "items_help")}</p>
      ${
        shown.length === 0
          ? html`<p>${say(r, "no_items")}</p>`
          : html`<ul>
              ${shown.map(
                (s) =>
                  html`<li>
                    <a href="/records/${s.id}">${s.title}</a>
                    ${s.date === undefined ? "" : html`<span class="muted">${s.date}</span>`}
                  </li>`,
              )}
            </ul>`
      }
      ${
        n > 1 || ids.length > per
          ? html`<p>
              ${n > 1 ? link(n - 1, say(r, "previous")) : ""}
              ${ids.length > per ? link(n + 1, say(r, "next")) : ""}
            </p>`
          : ""
      }
      <p><a href="${ACCOUNT}">${say(r, "back")}</a></p>
    </div>`,
  );
}

// ---------------------------------------------------------------------------
// A steward's group

function groupPage(
  r: VisitorPageRequest,
  group: { readonly id: string; readonly name: string },
  members: readonly VisitorGroupMember[],
  problem?: string,
  status?: 422 | 429,
): PageReply {
  const address = `/site/account/groups/${group.id}`;
  return page(
    r,
    group.name,
    html`<div class="panel">
      <p>${say(r, "group_help")}</p>
      ${problemHtml(problem)}
      <ul>
        ${members.map(
          (m) =>
            html`<li>
              ${m.email}
              ${
                m.steward
                  ? html`<span class="muted">${say(r, "steward")}</span>`
                  : html`<form method="post" action="${address}/remove">
                      <input type="hidden" name="member" value="${m.visitorId}" />
                      <button type="submit">${say(r, "remove", { email: m.email })}</button>
                    </form>`
              }
            </li>`,
        )}
      </ul>
      <form class="site-form" method="post" action="${address}/add">
        <div class="form-field">
          <label for="v-member">${say(r, "member_email")}</label>
          <input
            id="v-member"
            name="email"
            type="email"
            autocomplete="off"
            maxlength="254"
            required
          />
        </div>
        <p><button type="submit">${say(r, "add")}</button></p>
      </form>
      <p><a href="${ACCOUNT}">${say(r, "back")}</a></p>
    </div>`,
    status ?? 200,
  );
}

/** The group's page, its members read (and changed) only while the visitor is its steward. */
async function stewardPage(
  r: VisitorPageRequest,
  token: string | undefined,
  change?: "add" | "remove",
): Promise<PageReply | undefined> {
  const { site, db } = r;
  const groupId = r.request.params.groupId ?? "";
  if (
    change !== undefined &&
    !(await within(r, "visitorMember", r.client, VISITOR_LIMITS.changesPerAddressPerHour))
  ) {
    throw new Refusal(429, "rate_limited");
  }
  const done = await asGroupSteward(
    db,
    site.organizationId,
    site.siteId,
    token,
    groupId,
    async (tx, { visitorId, group }) => {
      let problem: string | undefined;
      if (change === "add") {
        const email = normalizeEmail(field(r, "email").trim());
        const added =
          email === undefined
            ? "invalid"
            : await addGroupMember(tx, site.organizationId, site.siteId, groupId, email, {
                visitor: visitorId,
              });
        if (added === "invalid") problem = say(r, "problem.email");
        else if (added === "already") problem = say(r, "problem.already");
        else if (added === "full") problem = say(r, "problem.full");
      } else if (change === "remove") {
        // Someone already gone, or a steward: the list as it is now.
        await removeGroupMember(tx, site.organizationId, site.siteId, groupId, field(r, "member"), {
          visitor: visitorId,
        });
      }
      const members = (await listGroupMembers(tx, site.organizationId, site.siteId, groupId)) ?? [];
      return { group, members, problem };
    },
  );
  // Not its steward (any more), or no such group: as any missing page.
  if (done === undefined) return r.notFound();
  if (change !== undefined && done.problem === undefined) {
    return goTo(r, `/site/account/groups/${done.group.id}`);
  }
  return groupPage(
    r,
    done.group,
    done.members,
    done.problem,
    done.problem === undefined ? undefined : 422,
  );
}

/** Answers one of the visitors' pages: a page, or `undefined` after a redirect was set. */
export async function visitorPage(
  r: VisitorPageRequest,
  which: VisitorPage,
): Promise<PageReply | undefined> {
  const { site, db } = r;
  // Read here, not from the look a page may keep for some seconds: off is off.
  if (!(await readVisitorSignIn(db, site.organizationId, site.siteId))) return r.notFound();
  const token = r.request.cookies[OCULUS_COOKIES.visitorSession];
  switch (which) {
    case "askCode":
      return askCode(r);
    case "codeForm":
      return codeForm(r);
    case "signIn":
      return signIn(r);
    case "signOut":
      await endVisitorSession(db, site.organizationId, site.siteId, token);
      r.reply.clearCookie(OCULUS_COOKIES.visitorSession);
      return goTo(r, ACCOUNT);
    case "delete":
      await deleteOwnVisitorAccount(db, site.organizationId, site.siteId, token);
      r.reply.clearCookie(OCULUS_COOKIES.visitorSession);
      return goTo(r, ACCOUNT);
    case "providerStart":
    case "providerCallback":
      return withProvider(r, which);
    case "group":
      return stewardPage(r, token);
    case "addMember":
      return stewardPage(r, token, "add");
    case "removeMember":
      return stewardPage(r, token, "remove");
    case "lists":
    case "makeList":
    case "list":
    case "removeFromList":
    case "renameList":
    case "deleteListForm":
    case "deleteList":
    case "saveForm":
    case "save":
      return (await import("./visitor-list-pages.js")).visitorListPage(r, which, token);
    default: {
      const visitor = await readSignedInVisitor(db, site.organizationId, site.siteId, token);
      if (which === "account") {
        if (visitor !== undefined) return accountPage(r, visitor);
        return emailForm(
          r,
          r.request.query.provider === "failed" ? say(r, "problem.provider") : undefined,
        );
      }
      if (visitor === undefined) return goTo(r, ACCOUNT);
      if (which === "providerRemove") {
        const tied = (await readVisitorTies(db, site.organizationId, site.siteId, visitor.id)).find(
          (p) => p === r.request.params.provider,
        );
        if (tied !== undefined) {
          await deleteVisitorTie(db, site.organizationId, site.siteId, visitor.id, tied);
        }
        return goTo(r, ACCOUNT);
      }
      return which === "items" ? itemsPage(r, visitor) : deleteForm(r);
    }
  }
}
