/**
 * A signed-in visitor's favourites and saved lists on a public site
 * (T-172e, D-667): saving an item, and the lists' own pages. Loaded on
 * first use (visitor-pages.ts), and like every page there they work with
 * scripts off and exist only while the site lets visitors sign in.
 *
 * - **Their own only.** Whose lists is always the visitor the session's
 *   token names now (`readSignedInVisitor`), never anything in the address
 *   or the form. Another visitor's list is the site's page-not-found page,
 *   as one that never was; so is a record they may not see.
 * - **What a list shows is read again each time** as that visitor
 *   (`recordText`): a record hidden from them, withdrawn or moved to another
 *   site is left out, with nothing saying that anything was.
 */
import { isRecordId, type RecordId } from "@oculus/core";
import {
  FAVOURITES,
  MAX_VISITOR_LISTS,
  MAX_VISITOR_LIST_NAME,
  MAX_VISITOR_LIST_RECORDS,
  addToVisitorList,
  deleteVisitorList,
  makeVisitorList,
  readSignedInVisitor,
  readVisitorList,
  readVisitorLists,
  removeFromVisitorList,
  renameVisitorList,
  visitorListName,
  visitorListRecords,
  type VisitorList,
  type VisitorListOwner,
} from "@oculus/db/on-demand";
import { Refusal } from "./errors.js";
import { html, type PageReply, type SafeHtml } from "./pages.js";
import { pt } from "./public-words.js";
import {
  ACCOUNT,
  VISITOR_LIMITS,
  field,
  goTo,
  page,
  problemHtml,
  within,
  type VisitorListPage,
  type VisitorPageRequest,
} from "./visitor-pages.js";

const LISTS = "/site/account/lists";
/** The most records one page of a list reads to fill itself; more are on its next page. */
export const MAX_LIST_READS = 100;

const say = (
  r: VisitorPageRequest,
  key: string,
  values?: Readonly<Record<string, string | number>>,
): string => pt(r.look.language, `public.lists.${key}`, values);

const nameOf = (r: VisitorPageRequest, list: VisitorList): string =>
  list.name ?? say(r, "favourites");

const nameField = (label: string, value = ""): SafeHtml =>
  html`<div class="form-field">
    <label for="v-list">${label}</label>
    <input
      id="v-list"
      name="name"
      type="text"
      autocomplete="off"
      maxlength="${MAX_VISITOR_LIST_NAME}"
      value="${value}"
      required
    />
  </div>`;

// ---------------------------------------------------------------------------
// The lists

async function listsPage(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  problem?: string,
): Promise<PageReply> {
  const lists = await readVisitorLists(r.db, owner);
  return page(
    r,
    say(r, "title"),
    html`<div class="panel">
      <p>${say(r, "help", { site: r.look.siteName })}</p>
      <ul>
        ${lists.map((l) => html`<li><a href="${LISTS}/${l.key}">${nameOf(r, l)}</a></li>`)}
      </ul>
      <form class="site-form" method="post" action="${LISTS}">
        ${problemHtml(problem)} ${nameField(say(r, "name"))}
        <p><button type="submit">${say(r, "make")}</button></p>
      </form>
      <p><a href="${ACCOUNT}">${pt(r.look.language, "public.account.back")}</a></p>
    </div>`,
    problem === undefined ? 200 : 422,
  );
}

/** Makes the list the form names, with `recordId` in it if given; else what is wrong. */
async function makeList(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  recordId?: RecordId,
): Promise<{ readonly key: string } | { readonly problem: string }> {
  const name = visitorListName(field(r, "name"));
  if (name === undefined) {
    return { problem: say(r, "problem.name", { max: MAX_VISITOR_LIST_NAME }) };
  }
  const made = await makeVisitorList(r.db, owner, name, recordId);
  if (made === "taken") return { problem: say(r, "problem.taken") };
  if (made === "full") return { problem: say(r, "problem.full", { max: MAX_VISITOR_LISTS }) };
  // The account was deleted in between: the next page asks them to sign in.
  return made === "missing" ? { key: FAVOURITES } : made;
}

// ---------------------------------------------------------------------------
// One list

interface ShownRecord {
  readonly id: string;
  readonly title: string;
  readonly date?: string;
}

/**
 * A page of what a list shows this visitor now, from its record number
 * `from`: the records they may see, and where the next page starts, if any.
 */
async function shownRecords(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  key: string,
  from: number,
): Promise<{ readonly shown: readonly ShownRecord[]; readonly next?: number }> {
  const ids = await visitorListRecords(r.db, owner, key, {
    offset: from,
    limit: MAX_LIST_READS + 1,
  });
  const shown: ShownRecord[] = [];
  for (const [n, id] of ids.entries()) {
    if (n === MAX_LIST_READS) return { shown, next: from + n };
    const text = await r.recordText(id);
    if (text === undefined) continue;
    // One more they may see than fits: the next page starts with it.
    if (shown.length === VISITOR_LIMITS.recordsPerPage) return { shown, next: from + n };
    shown.push({ id, ...text });
  }
  return { shown };
}

async function listPage(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  list: VisitorList,
  problem?: string,
): Promise<PageReply> {
  const address = `${LISTS}/${list.key}`;
  const asked = r.request.query.from;
  const from = typeof asked === "string" && /^[1-9][0-9]{0,2}$/.test(asked) ? Number(asked) : 0;
  const { shown, next } = await shownRecords(r, owner, list.key, from);
  return page(
    r,
    nameOf(r, list),
    html`<div class="panel">
      ${
        shown.length === 0
          ? next === undefined
            ? html`<p>${say(r, "empty")}</p>`
            : ""
          : html`<ul>
              ${shown.map(
                (s) =>
                  html`<li>
                    <a href="/records/${s.id}">${s.title}</a>
                    ${s.date === undefined ? "" : html`<span class="muted">${s.date}</span>`}
                    <form method="post" action="${address}/remove">
                      <input type="hidden" name="record" value="${s.id}" />
                      <button type="submit">${say(r, "remove", { title: s.title })}</button>
                    </form>
                  </li>`,
              )}
            </ul>`
      }
      ${
        from > 0 || next !== undefined
          ? html`<p>
              ${from > 0 ? html`<a href="${address}">${say(r, "first")}</a>` : ""}
              ${
                next === undefined
                  ? ""
                  : html`<a href="${address}?from=${next}"
                      >${pt(r.look.language, "public.account.next")}</a
                    >`
              }
            </p>`
          : ""
      }
      ${
        list.name === undefined
          ? ""
          : html`<form class="site-form" method="post" action="${address}/rename">
                ${problemHtml(problem)} ${nameField(say(r, "rename"), list.name)}
                <p><button type="submit">${say(r, "save_name")}</button></p>
              </form>
              <p><a href="${address}/delete">${say(r, "delete")}</a></p>`
      }
      <p><a href="${LISTS}">${say(r, "back")}</a></p>
    </div>`,
    problem === undefined ? 200 : 422,
  );
}

async function renameList(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  list: VisitorList,
): Promise<PageReply | undefined> {
  const name = visitorListName(field(r, "name"));
  if (name === undefined) {
    return listPage(r, owner, list, say(r, "problem.name", { max: MAX_VISITOR_LIST_NAME }));
  }
  const saved = await renameVisitorList(r.db, owner, list.key, name);
  if (saved === "missing") return r.notFound();
  if (saved === "taken") return listPage(r, owner, list, say(r, "problem.taken"));
  return goTo(r, `${LISTS}/${list.key}`);
}

function deleteListForm(r: VisitorPageRequest, list: VisitorList): PageReply {
  const address = `${LISTS}/${list.key}`;
  return page(
    r,
    say(r, "delete"),
    html`<form class="panel" method="post" action="${address}/delete">
      <p>${say(r, "delete_help", { list: nameOf(r, list) })}</p>
      <p><button type="submit">${say(r, "delete")}</button></p>
      <p><a href="${address}">${say(r, "back_to_list", { list: nameOf(r, list) })}</a></p>
    </form>`,
  );
}

// ---------------------------------------------------------------------------
// Saving an item

async function savePage(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  record: { readonly id: RecordId; readonly title: string },
  problem?: string,
): Promise<PageReply> {
  const lists = await readVisitorLists(r.db, owner, record.id);
  const address = `/site/account/save/${record.id}`;
  return page(
    r,
    say(r, "save_title"),
    html`<div class="panel">
      <p><a href="/records/${record.id}">${record.title}</a></p>
      ${problemHtml(problem)}
      <ul>
        ${lists.map((l) => {
          const list = nameOf(r, l);
          return html`<li>
            ${l.has ? html`<a href="${LISTS}/${l.key}">${say(r, "added", { list })}</a>` : ""}
            <form method="post" action="${address}">
              <input type="hidden" name="list" value="${l.key}" />
              <input type="hidden" name="do" value="${l.has ? "remove" : "add"}" />
              <button type="submit">${say(r, l.has ? "remove_from" : "add", { list })}</button>
            </form>
          </li>`;
        })}
      </ul>
      <form class="site-form" method="post" action="${address}">
        ${nameField(say(r, "name"))}
        <p><button type="submit">${say(r, "make_and_add")}</button></p>
      </form>
      <p><a href="${LISTS}">${say(r, "back")}</a></p>
    </div>`,
    problem === undefined ? 200 : 422,
  );
}

async function save(
  r: VisitorPageRequest,
  owner: VisitorListOwner,
  record: { readonly id: RecordId; readonly title: string },
): Promise<PageReply | undefined> {
  const key = field(r, "list");
  if (key === "") {
    const made = await makeList(r, owner, record.id);
    if ("problem" in made) return savePage(r, owner, record, made.problem);
  } else {
    const list = await readVisitorList(r.db, owner, key);
    if (list === undefined) return r.notFound();
    if (field(r, "do") === "remove") {
      await removeFromVisitorList(r.db, owner, key, record.id);
    } else {
      const saved = await addToVisitorList(r.db, owner, key, record.id);
      if (saved === "missing") return r.notFound();
      if (saved === "full") {
        const values = { list: nameOf(r, list), max: MAX_VISITOR_LIST_RECORDS };
        return savePage(r, owner, record, say(r, "problem.list_full", values));
      }
    }
  }
  return goTo(r, `/site/account/save/${record.id}`);
}

/** Answers one of the lists' pages: a page, or `undefined` after a redirect was set. */
export async function visitorListPage(
  r: VisitorPageRequest,
  which: VisitorListPage,
  token: string | undefined,
): Promise<PageReply | undefined> {
  const { organizationId, siteId } = r.site;
  const saving = which === "save" || which === "saveForm";
  const recordId = r.request.params.recordId ?? "";
  if (saving && !isRecordId(recordId)) return r.notFound();
  const visitor = await readSignedInVisitor(r.db, organizationId, siteId, token);
  // The same for every item, there or not, before anything of it is read.
  if (visitor === undefined) return goTo(r, saving ? `${ACCOUNT}?save=${recordId}` : ACCOUNT);
  if (
    r.request.method === "POST" &&
    !(await within(r, "visitorList", r.client, VISITOR_LIMITS.listChangesPerAddressPerHour))
  ) {
    throw new Refusal(429, "rate_limited");
  }
  const owner: VisitorListOwner = { organizationId, siteId, visitorId: visitor.id };
  if (which === "lists") return listsPage(r, owner);
  if (which === "makeList") {
    const made = await makeList(r, owner);
    return "problem" in made ? listsPage(r, owner, made.problem) : goTo(r, `${LISTS}/${made.key}`);
  }
  if (saving && isRecordId(recordId)) {
    // Read as this visitor: one they may not see is as one that isn't there.
    const text = await r.recordText(recordId);
    if (text === undefined) return r.notFound();
    const record = { id: recordId, title: text.title };
    return which === "save" ? save(r, owner, record) : savePage(r, owner, record);
  }
  const list = await readVisitorList(r.db, owner, r.request.params.listId ?? "");
  if (list === undefined) return r.notFound();
  if (which === "list") return listPage(r, owner, list);
  if (which === "removeFromList") {
    await removeFromVisitorList(r.db, owner, list.key, field(r, "record"));
    return goTo(r, `${LISTS}/${list.key}`);
  }
  // The favourites have no name to change and are never deleted.
  if (list.name === undefined) return r.notFound();
  if (which === "renameList") return renameList(r, owner, list);
  if (which === "deleteListForm") return deleteListForm(r, list);
  await deleteVisitorList(r.db, owner, list.key);
  return goTo(r, LISTS);
}
