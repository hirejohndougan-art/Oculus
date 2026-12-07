/**
 * Reconciling free-text names through the service (roadmap T-138e2,
 * D-318): one template's names typed as plain text in a field, grouped by
 * likely match, with the authorities they may be.
 *
 * **Reads only.** The admin links a group by saving each record through the
 * ordinary record routes (`PUT /api/records/:id`, or a proposal while the
 * approval step holds it), so every change has its version, its checks, the
 * approval step (D-140) and the change log, and a person can't change here
 * what they couldn't change in the editor.
 *
 * **Who.** As the Authorities screen (D-293): the working site's records
 * the person sees whole. The template must be the organization's, the text
 * field a `text` field and the link field a `record_link` field of it.
 *
 * STAFF ONLY.
 */
import {
  RECORD_KINDS,
  authorityNameKey,
  isFieldKey,
  isTemplateKey,
  issue,
  type RecordId,
} from "@oculus/core";
import { readTemplate, sql, type NamedRecord } from "@oculus/db";
import {
  MAX_NAME_RECORDS,
  MAX_NAME_SCAN,
  NAME_RECORDS_CHUNK,
  readAuthorities,
  recordsWithNames,
} from "@oculus/db/on-demand";
import { own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One group of names that are likely one person, family, organization, place or event. */
export interface NameGroup {
  /** The name key (core's `authorityNameKey`) the group shares. */
  readonly key: string;
  /** Its spellings, most used first. */
  readonly names: readonly { readonly name: string; readonly records: number }[];
  /** Its records (at most `MAX_GROUP_RECORDS`), with whether their link field already links somewhere. */
  readonly records: readonly (Omit<NamedRecord, "names" | "pendingChange"> & {
    readonly name: string;
  })[];
  /** How many records hold one of its names, even past `MAX_GROUP_RECORDS`. */
  readonly recordCount: number;
  /** Authorities here whose name has the same key: likely the one to link to. */
  readonly suggestions: readonly { readonly recordId: RecordId; readonly title: string }[];
}

export interface NameGroups {
  readonly groups: readonly NameGroup[];
  readonly next?: string;
  /** True when the template had more records than are read at once. */
  readonly truncated: boolean;
  /**
   * Records with a name still to link left out because a change of theirs is
   * waiting for review (S-276): neither a save nor a proposal can link them
   * until it is approved, rejected or withdrawn.
   */
  readonly waitingForReview: number;
  /** The kinds the link field may link to (from the template). */
  readonly linkKinds: readonly string[];
}

export interface NameOperations {
  /**
   * The working site's names typed in `textField` of `templateKey`'s
   * records, grouped, biggest group first. `options`: `templateKey`,
   * `textField`, `linkField` (required), `onlyUnlinked` (default true:
   * leave out records whose link field already links somewhere), `after`
   * and `limit` (1 to 100 groups, default 50).
   */
  nameGroups(context: unknown, options?: unknown): Promise<ServiceResult<NameGroups>>;
}

export const MAX_GROUP_RECORDS = 200;

/** A group while it is gathered. */
interface Building {
  readonly names: Map<string, number>;
  readonly records: (Omit<NamedRecord, "names" | "pendingChange"> & { name: string })[];
  count: number;
}

/** A name to link and its name key. */
interface Named {
  readonly name: string;
  readonly key: string;
}

/**
 * The names of `record` still to link (S-276), each once per record by
 * name key: a name of only punctuation or honorifics never is. With
 * `onlyUnlinked` in a list link field, a name is done once a link's label
 * has all its key's words; and the names left are all done when there are
 * at least as many links no name matched (a name linked to an authority
 * spelled otherwise: "Ada Teler" to "Teller, Ada"). A single link field
 * that links anywhere was left out in the query.
 */
export function namesToLink(
  record: Pick<NamedRecord, "names" | "linked" | "linkedLabels">,
  onlyUnlinked: boolean,
  repeatable: boolean,
): readonly Named[] {
  const seen = new Set<string>();
  const names: Named[] = [];
  for (const raw of record.names) {
    const name = raw.trim();
    const key = authorityNameKey(name);
    if (key === "" || seen.has(key)) continue;
    seen.add(key);
    names.push({ name, key });
  }
  if (!onlyUnlinked || !repeatable || record.linked.length === 0) return names;
  const labelWords = record.linked.map(
    (_, i) => new Set(authorityNameKey(record.linkedLabels[i] ?? "").split(" ")),
  );
  const used = new Set<number>();
  const left: Named[] = [];
  for (const n of names) {
    const words = n.key.split(" ");
    const matches = labelWords.flatMap((label, i) => (words.every((w) => label.has(w)) ? [i] : []));
    for (const i of matches) used.add(i);
    if (matches.length === 0) left.push(n);
  }
  return record.linked.length - used.size >= left.length ? [] : left;
}

/** Records in title order, as the list was before S-276 (case first ignored, then kept, then ID). */
function byTitle(a: NamedRecord, b: NamedRecord): number {
  const la = a.title.toLowerCase();
  const lb = b.title.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  if (a.title !== b.title) return a.title < b.title ? -1 : 1;
  return a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

export function nameOperations(run: SiteRunner, searchTimeoutMs: number): NameOperations {
  return {
    async nameGroups(context, options) {
      return run("nameGroups", context, async (tx, who) => {
        const opts = readOptions(options, [
          "templateKey",
          "textField",
          "linkField",
          "onlyUnlinked",
          "after",
          "limit",
        ]);
        if (!opts.ok) return opts;
        const templateKey = own(opts.value, "templateKey");
        const textField = own(opts.value, "textField");
        const linkField = own(opts.value, "linkField");
        const onlyUnlinked = own(opts.value, "onlyUnlinked") ?? true;
        if (!isTemplateKey(templateKey)) {
          return refusal(["templateKey"], "invalid_template", "templateKey is a template key.");
        }
        if (!isFieldKey(textField) || !isFieldKey(linkField) || textField === linkField) {
          return refusal(
            ["textField"],
            "invalid_field",
            "textField and linkField are two field keys of the template.",
          );
        }
        if (typeof onlyUnlinked !== "boolean") {
          return refusal(["onlyUnlinked"], "invalid_option", "onlyUnlinked is true or false.");
        }
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const template = await readTemplate(tx, who.organizationId, templateKey);
        if (!template?.ok) {
          return refusal(["templateKey"], "unknown_template", "There is no such template.");
        }
        const fields = template.value.template.fields;
        const text = fields.find((f) => f.key === textField);
        const link = fields.find((f) => f.key === linkField);
        if (text?.kind !== "text") {
          return refusal(
            ["textField"],
            "invalid_field",
            "textField is a text field of the template.",
          );
        }
        if (link?.kind !== "record_link") {
          return refusal(
            ["linkField"],
            "invalid_field",
            "linkField is a link field of the template.",
          );
        }
        const linkKinds: readonly string[] = link.recordKinds ?? RECORD_KINDS;
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          // Read on chunk by chunk (S-276), keeping only records with a name
          // still to link, so records already linked (or never linkable) never
          // use up the limit. A single link field that links anywhere is left
          // out in the query.
          const kept: { record: NamedRecord; names: readonly Named[] }[] = [];
          let waitingForReview = 0;
          let scanned = 0;
          let after: RecordId | undefined;
          let truncated = false;
          for (;;) {
            const chunk = await recordsWithNames(
              tx,
              who.organizationId,
              sites.value,
              templateKey,
              textField,
              linkField,
              {
                excludeLinked: onlyUnlinked && !link.repeatable,
                after,
                limit: NAME_RECORDS_CHUNK,
              },
            );
            scanned += chunk.records.length;
            for (const record of chunk.records) {
              const names = namesToLink(record, onlyUnlinked, link.repeatable);
              if (names.length === 0) continue;
              if (onlyUnlinked && record.pendingChange) {
                waitingForReview += 1;
                continue;
              }
              kept.push({ record, names });
            }
            if (!chunk.more || chunk.last === undefined) break;
            if (kept.length >= MAX_NAME_RECORDS || scanned >= MAX_NAME_SCAN) {
              truncated = true;
              break;
            }
            after = chunk.last;
          }
          if (kept.length > MAX_NAME_RECORDS) {
            kept.length = MAX_NAME_RECORDS;
            truncated = true;
          }
          kept.sort((x, y) => byTitle(x.record, y.record));
          const groups = new Map<string, Building>();
          for (const { record, names } of kept) {
            for (const { name, key } of names) {
              let group = groups.get(key);
              if (group === undefined) {
                group = { names: new Map(), records: [], count: 0 };
                groups.set(key, group);
              }
              group.names.set(name, (group.names.get(name) ?? 0) + 1);
              group.count += 1;
              if (group.records.length < MAX_GROUP_RECORDS) {
                group.records.push({
                  recordId: record.recordId,
                  title: record.title,
                  state: record.state,
                  version: record.version,
                  linked: record.linked,
                  linkedLabels: record.linkedLabels,
                  name,
                });
              }
            }
          }
          // Authorities of the kinds the link field takes, by name key.
          const byKey = new Map<string, { recordId: RecordId; title: string }[]>();
          for (const kind of ["agent", "place", "event"] as const) {
            if (!linkKinds.includes(kind)) continue;
            const authorities = await readAuthorities(tx, who.organizationId, kind, sites.value);
            for (const a of authorities.authorities) {
              const key = authorityNameKey(a.title);
              if (!groups.has(key)) continue;
              const list = byKey.get(key) ?? [];
              list.push({ recordId: a.recordId, title: a.title });
              byKey.set(key, list);
            }
          }
          const ordered = [...groups.entries()].sort(
            (a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
          );
          const { offset, limit } = page.value;
          const shown = ordered.slice(offset, offset + limit).map(([key, g]): NameGroup =>
            Object.freeze({
              key,
              names: Object.freeze(
                [...g.names.entries()]
                  .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
                  .map(([name, records]) => Object.freeze({ name, records })),
              ),
              records: Object.freeze(g.records.map((r) => Object.freeze(r))),
              recordCount: g.count,
              suggestions: Object.freeze((byKey.get(key) ?? []).slice(0, 10)),
            }),
          );
          const more = ordered.length > offset + limit && offset + limit <= 100_000;
          return {
            ok: true,
            value: Object.freeze({
              groups: Object.freeze(shown),
              ...(more ? { next: String(offset + limit) } : {}),
              truncated,
              waitingForReview,
              linkKinds: Object.freeze([...linkKinds]),
            }),
          };
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { code?: unknown }).code === "57014"
          ) {
            return refusal(
              ["templateKey"],
              "search_timeout",
              "The list took too long and was stopped. Try again later.",
            );
          }
          throw error;
        }
      });
    },
  };
}
