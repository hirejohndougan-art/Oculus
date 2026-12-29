/**
 * The Authorities screen through the service (roadmap T-138a, D-293): the
 * working site's agent, place and event records with what needs attention,
 * and the records that link to one.
 *
 * **Who.** Exactly as the items list (`listItems`, D-074, D-079): anyone
 * holding `records.view` somewhere, and of what they hold it for, only the
 * whole sites they see every record of, narrowed to the working site when
 * one is given (a site they don't work on answers like a missing one). Both
 * the authorities and the records whose links are counted come from those
 * sites only, so no count says anything about a record the person can't
 * see. An authority's own page (`authorityUses`) takes the same sites, and
 * the authority itself must be one of them, or it answers as missing.
 *
 * **Needs attention** (core's authorities.ts): `no_uri`, `stale_label`,
 * `duplicate` (another authority of the kind on those sites has the same
 * name key) and `unused`. Filtering, searching and paging happen here, over
 * one kind's list read whole (db's `readAuthorities`), under the search time
 * limit.
 *
 * STAFF ONLY: names and states of unpublished records. Nothing here is ever
 * public.
 */
import {
  AUTHORITY_RELATIONS,
  CARRIED_OUT_BY_FIELD,
  MAX_EAC_CPF_FUNCTIONS,
  authorityNameKey,
  authorityRelations,
  type AuthorityRelation,
  type FieldValue,
  AUTHORITY_ATTENTION,
  foldName,
  holdsAnywhere,
  isAuthorityAttention,
  isAuthorityKind,
  isRecordId,
  isTemplateKey,
  issue,
  likelyDuplicates,
  type AuthorityAttention,
  type AuthorityKind,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import {
  readRecordPlace,
  sql,
  type AuthorityRow,
  type AuthorityRows,
  type AuthoritySites,
  type LinkingRecord,
  type Queryable,
} from "@oculus/db";
import {
  agentsRelatedTo,
  countAuthorities,
  readAuthorities,
  functionsCarriedOutBy,
  readEventsNamed,
  recordsLinkingTo,
} from "@oculus/db/on-demand";
import { RecordAccess, noSuchRecord, notPermitted, readAccess, wholeSites } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One authority as the screen lists it. */
export interface ListedAuthority extends AuthorityRow {
  /** What needs attention, in `AUTHORITY_ATTENTION`'s order; empty when nothing does. */
  readonly attention: readonly AuthorityAttention[];
}

export interface AuthorityList {
  readonly kind: AuthorityKind;
  /** How many authorities of each kind the person sees here, for the tabs. */
  readonly counts: Readonly<Record<AuthorityKind, number>>;
  /** How many of this kind need each kind of attention (before the search and filter). */
  readonly attentionCounts: Readonly<Record<AuthorityAttention, number>>;
  readonly authorities: readonly ListedAuthority[];
  /** Present when there are more: pass it back as `after`. */
  readonly next?: string;
  /** True when the kind has more authorities than are read at once (db's `MAX_AUTHORITIES`). */
  readonly truncated: boolean;
}

/** A relationship, with what its card says of the other one (S-2870). */
export interface ListedRelation extends AuthorityRelation {
  /** `person`, `organization` or `family`. */
  readonly otherType?: string;
  /** Its dates as recorded (EDTF or words). */
  readonly otherDates?: string;
}

export interface AuthorityUses {
  readonly authority: ListedAuthority;
  /**
   * An agent's relationships to other agents, from both sides (T-138c2,
   * D-297), each named from this agent's side; only agents on the sites the
   * person sees here. Left out for places and events.
   */
  readonly relations?: {
    readonly list: readonly ListedRelation[];
    /** More related agents than are read at once, or listed, exist. */
    readonly truncated: boolean;
  };
  readonly records: readonly LinkingRecord[];
  /** Present when there are more: pass it back as `after`. */
  readonly next?: string;
}

export interface AuthorityOperations {
  /**
   * The working site's authorities of one kind (D-293). `options`: `kind`
   * (`agent`, the default, `place` or `event`), `attention` (one of
   * `AUTHORITY_ATTENTION`), `query` (words of the name, any order), `after`
   * (the previous page's `next`) and `limit` (1 to 100, default 50).
   */
  listAuthorities(context: unknown, options?: unknown): Promise<ServiceResult<AuthorityList>>;
  /**
   * One authority with its counts, and the records that link to it, by
   * title, a page at a time. `options`: `after` and `limit` (1 to 100,
   * default 50).
   */
  authorityUses(
    context: unknown,
    recordId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<AuthorityUses>>;
  /**
   * The records of functions an agent carried out (ISDF's `carried_out_by`,
   * S-635) that the person sees here, by title: their IDs, at most
   * `MAX_EAC_CPF_FUNCTIONS`, and whether there are more.
   */
  agentFunctions(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<{ readonly ids: readonly RecordId[]; readonly more: boolean }>>;
  /**
   * The events of a template that the person sees here with one of these
   * names, whatever the case (S-635: what an import would make twice); at
   * most `MAX_EAC_CPF_FUNCTIONS` names.
   */
  eventsNamed(
    context: unknown,
    templateKey: unknown,
    names: unknown,
  ): Promise<ServiceResult<readonly { readonly recordId: RecordId; readonly title: string }[]>>;
}

/** service.ts's runner, with the working site it reads from the context. */
export type SiteRunner = <T>(
  operation: string,
  context: unknown,
  work: (
    tx: Queryable,
    who: {
      readonly organizationId: OrganizationId;
      readonly actor: string;
      readonly siteId: SiteId | null;
    },
  ) => Promise<ServiceResult<T>>,
) => Promise<ServiceResult<T>>;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MAX_QUERY_LENGTH = 200;
const MAX_AFTER = 100_000;

export function readOptions(
  options: unknown,
  allowed: readonly string[],
): ServiceResult<Readonly<Record<string, unknown>>> {
  if (options === undefined) return { ok: true, value: {} };
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    return refusal(["options"], "invalid_options", "options is an object.");
  }
  if (!hasOnly(options, allowed)) {
    return refusal(["options"], "invalid_options", `options may hold ${allowed.join(", ")}.`);
  }
  return { ok: true, value: options as Record<string, unknown> };
}

export function readPage(
  opts: Readonly<Record<string, unknown>>,
): ServiceResult<{ offset: number; limit: number }> {
  const after = own(opts, "after");
  const limit = own(opts, "limit") ?? 50;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 100.");
  }
  let offset = 0;
  if (after !== undefined) {
    if (typeof after !== "string" || !/^(0|[1-9][0-9]{0,5})$/.test(after)) {
      return refusal(["after"], "invalid_after", "after is the previous page's next.");
    }
    offset = Number(after);
    if (offset > MAX_AFTER) {
      return refusal(["after"], "invalid_after", "after is the previous page's next.");
    }
  }
  return { ok: true, value: { offset, limit } };
}

/**
 * The sites whose records the person sees here (as `listItems`), or a
 * refusal: `not_permitted` without `records.view` anywhere, `unknown_site`
 * for a working site they don't work on.
 */
export async function sitesFor(
  tx: Queryable,
  who: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly siteId: SiteId | null;
  },
): Promise<ServiceResult<AuthoritySites>> {
  const org = who.organizationId;
  const access = await readAccess(tx, org, who.actor);
  if (!access.ok) return access;
  if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
  const whole = await wholeSites(tx, org, access.value, "records.view");
  if (who.siteId === null) return { ok: true, value: whole as AuthoritySites };
  const checker = new RecordAccess(tx, org, access.value, "read");
  if (!(await checker.worksOn(who.siteId))) {
    return refusal(["context", "siteId"], "unknown_site", "There is no such site.");
  }
  return {
    ok: true,
    value: whole === "all" || whole.includes(who.siteId) ? [who.siteId] : [],
  };
}

function attentionOf(row: AuthorityRow, duplicate: boolean): readonly AuthorityAttention[] {
  const has: Record<AuthorityAttention, boolean> = {
    no_uri: !row.hasUri,
    stale_label: row.staleLabels > 0,
    duplicate,
    unused: row.linkedRecords === 0,
  };
  return Object.freeze(AUTHORITY_ATTENTION.filter((a) => has[a]));
}

/** Whether every word of `query` (folded) begins a word of the folded name. */
function matches(name: string, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const have = foldName(name).split(" ");
  return words.every((w) => have.some((h) => h.startsWith(w)));
}

/** The words the search in SQL takes (db's `readAuthorities`), at most 20. */
function asciiWords(words: readonly string[]): readonly string[] {
  return words.filter((w) => /^[a-z0-9]{1,100}$/.test(w)).slice(0, 20);
}

function timedOut(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "57014"
  );
}

const TIMEOUT = (): ServiceRefusal =>
  refusal(
    ["query"],
    "search_timeout",
    "The list took too long and was stopped. Try a filter or more specific words.",
  );

export function authorityOperations(run: SiteRunner, searchTimeoutMs: number): AuthorityOperations {
  async function limitTime(tx: Queryable): Promise<void> {
    await tx.rows(sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`);
  }

  /** One kind's authorities on `sites`, each with what needs attention. */
  async function listed(
    tx: Queryable,
    org: OrganizationId,
    kind: AuthorityKind,
    sites: AuthoritySites,
    words: readonly string[] = [],
  ): Promise<{ readonly authorities: readonly ListedAuthority[]; readonly truncated: boolean }> {
    let read = await readAuthorities(tx, org, kind, sites);
    // Past the first MAX_AUTHORITIES, a search reads its matches in SQL
    // (S-241); below it, the whole list is read once, as before.
    if (read.truncated && words.length > 0) {
      read = await readAuthorities(tx, org, kind, sites, words);
    }
    return withAttention(read);
  }

  /**
   * One authority of `kind` on `sites` with what needs attention, past the
   * first MAX_AUTHORITIES too (S-1954): then it is read by its ID, beside
   * those that share its words, which any likely duplicate is among.
   */
  async function listedOne(
    tx: Queryable,
    org: OrganizationId,
    kind: AuthorityKind,
    sites: AuthoritySites,
    recordId: RecordId,
  ): Promise<ListedAuthority | undefined> {
    const all = await listed(tx, org, kind, sites);
    const found = all.authorities.find((a) => a.recordId === recordId);
    if (found !== undefined || !all.truncated) return found;
    const [alone] = (await readAuthorities(tx, org, kind, sites, [], recordId)).authorities;
    if (alone === undefined) return undefined;
    const words = asciiWords(authorityNameKey(alone.title).split(" "));
    const near =
      words.length === 0
        ? { authorities: [alone], truncated: false }
        : await readAuthorities(tx, org, kind, sites, words, recordId);
    return withAttention(near).authorities.find((a) => a.recordId === recordId);
  }

  function withAttention(read: AuthorityRows): {
    readonly authorities: readonly ListedAuthority[];
    readonly truncated: boolean;
  } {
    const duplicates = likelyDuplicates(
      read.authorities.map((a) => ({ id: a.recordId, kind: a.kind, title: a.title })),
    );
    return {
      truncated: read.truncated,
      authorities: read.authorities.map((a) =>
        Object.freeze({ ...a, attention: attentionOf(a, duplicates.has(a.recordId)) }),
      ),
    };
  }

  return {
    async listAuthorities(context, options) {
      return run("listAuthorities", context, async (tx, who) => {
        const opts = readOptions(options, ["kind", "attention", "query", "after", "limit"]);
        if (!opts.ok) return opts;
        const kind = own(opts.value, "kind") ?? "agent";
        if (!isAuthorityKind(kind)) {
          return refusal(["kind"], "invalid_kind", "kind is agent, place or event.");
        }
        const attention = own(opts.value, "attention");
        if (attention !== undefined && !isAuthorityAttention(attention)) {
          return refusal(
            ["attention"],
            "invalid_attention",
            `attention is one of ${AUTHORITY_ATTENTION.join(", ")}.`,
          );
        }
        const query = own(opts.value, "query");
        if (
          query !== undefined &&
          (typeof query !== "string" || query.trim() === "" || query.length > MAX_QUERY_LENGTH)
        ) {
          return refusal(
            ["query"],
            "invalid_query",
            `Search words are 1 to ${String(MAX_QUERY_LENGTH)} characters.`,
          );
        }
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await limitTime(tx);
        try {
          const counts = await countAuthorities(tx, who.organizationId, sites.value);
          const words = query === undefined ? [] : foldName(query).split(" ").filter(Boolean);
          const all = await listed(tx, who.organizationId, kind, sites.value, asciiWords(words));
          const attentionCounts: Record<AuthorityAttention, number> = {
            no_uri: 0,
            stale_label: 0,
            duplicate: 0,
            unused: 0,
          };
          for (const a of all.authorities) for (const x of a.attention) attentionCounts[x] += 1;
          const chosen = all.authorities.filter(
            (a) =>
              (attention === undefined || a.attention.includes(attention)) &&
              matches(a.title, words),
          );
          const { offset, limit } = page.value;
          const shown = chosen.slice(offset, offset + limit);
          const more = chosen.length > offset + limit && offset + limit <= MAX_AFTER;
          return {
            ok: true,
            value: Object.freeze({
              kind,
              counts,
              attentionCounts: Object.freeze(attentionCounts),
              authorities: Object.freeze(shown),
              ...(more ? { next: String(offset + limit) } : {}),
              truncated: all.truncated,
            }),
          };
        } catch (error) {
          if (timedOut(error)) return TIMEOUT();
          throw error;
        }
      });
    },

    async agentFunctions(context, recordId) {
      return run("agentFunctions", context, async (tx, who) => {
        if (!isRecordId(recordId)) return noSuchRecord();
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await limitTime(tx);
        try {
          return {
            ok: true,
            value: await functionsCarriedOutBy(
              tx,
              who.organizationId,
              recordId,
              sites.value,
              CARRIED_OUT_BY_FIELD,
              MAX_EAC_CPF_FUNCTIONS,
            ),
          };
        } catch (error) {
          if (timedOut(error)) return TIMEOUT();
          throw error;
        }
      });
    },

    async eventsNamed(context, templateKey, names) {
      return run("eventsNamed", context, async (tx, who) => {
        if (
          !isTemplateKey(templateKey) ||
          !Array.isArray(names) ||
          names.length > MAX_EAC_CPF_FUNCTIONS ||
          !names.every((n): n is string => typeof n === "string")
        ) {
          return refusal(["names"], "invalid_request", "Give a template and up to 50 names.");
        }
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        await limitTime(tx);
        try {
          return {
            ok: true,
            value: await readEventsNamed(tx, who.organizationId, sites.value, templateKey, names),
          };
        } catch (error) {
          if (timedOut(error)) return TIMEOUT();
          throw error;
        }
      });
    },

    async authorityUses(context, recordId, options) {
      return run("authorityUses", context, async (tx, who) => {
        if (!isRecordId(recordId)) return noSuchRecord();
        const opts = readOptions(options, ["after", "limit"]);
        if (!opts.ok) return opts;
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const place = await readRecordPlace(tx, who.organizationId, recordId);
        // Another organization's record, a missing one, one that isn't an
        // authority, or one on a site the person doesn't see here: all alike.
        if (
          place === undefined ||
          !isAuthorityKind(place.kind) ||
          (sites.value !== "all" && (place.siteId === null || !sites.value.includes(place.siteId)))
        ) {
          return noSuchRecord();
        }
        await limitTime(tx);
        try {
          const authority = await listedOne(
            tx,
            who.organizationId,
            place.kind,
            sites.value,
            recordId,
          );
          if (authority === undefined) return noSuchRecord();
          const found = await recordsLinkingTo(
            tx,
            who.organizationId,
            recordId,
            sites.value,
            page.value,
          );
          let relations: AuthorityUses["relations"];
          if (place.kind === "agent") {
            // An extra: on a statement timeout the page shows without it,
            // behind a savepoint so the transaction stays usable.
            await tx.execute(sql`SAVEPOINT relations`);
            const related = await agentsRelatedTo(
              tx,
              who.organizationId,
              recordId,
              sites.value,
              AUTHORITY_RELATIONS.map((k) => k.field),
            ).then(
              async (value) => {
                await tx.execute(sql`RELEASE SAVEPOINT relations`);
                return value;
              },
              async (error: unknown) => {
                if (!timedOut(error)) throw error;
                await tx.execute(sql`ROLLBACK TO SAVEPOINT relations`);
                return undefined;
              },
            );
            const rows = (related?.agents ?? []).map((a) => ({
              ...a,
              fields: a.fields as Readonly<Record<string, FieldValue>>,
            }));
            const me = rows.find((a) => a.id === recordId);
            if (related === undefined) {
              relations = Object.freeze({ list: Object.freeze([]), truncated: true });
            } else if (me !== undefined) {
              const listed = authorityRelations(me, rows);
              const others = new Map(rows.map((a) => [a.id, a]));
              relations = Object.freeze({
                list: Object.freeze(
                  listed.relations.map((r): ListedRelation => {
                    const other = others.get(r.otherId);
                    return Object.freeze({
                      ...r,
                      ...(other?.agentType == null ? {} : { otherType: other.agentType }),
                      ...(other?.dates == null ? {} : { otherDates: other.dates }),
                    });
                  }),
                ),
                truncated: related.truncated || listed.truncated,
              });
            }
          }
          return {
            ok: true,
            value: Object.freeze({
              authority,
              ...(relations === undefined ? {} : { relations }),
              records: found.records,
              ...(found.next === undefined ? {} : { next: String(found.next) }),
            }),
          };
        } catch (error) {
          if (timedOut(error)) return TIMEOUT();
          throw error;
        }
      });
    },
  };
}
