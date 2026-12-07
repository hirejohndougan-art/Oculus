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
import { readAuthorities, recordsWithNames } from "@oculus/db/on-demand";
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
  readonly records: readonly (Omit<NamedRecord, "names"> & { readonly name: string })[];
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
  readonly records: (Omit<NamedRecord, "names"> & { name: string })[];
  count: number;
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
          // A single link field that links anywhere is done; in a list, a
          // name is done once a link's label has its name key.
          const read = await recordsWithNames(
            tx,
            who.organizationId,
            sites.value,
            templateKey,
            textField,
            linkField,
            onlyUnlinked && !link.repeatable,
          );
          const groups = new Map<string, Building>();
          for (const record of read.records) {
            // A link labelled with the authority's name (its words may be more:
            // "Teller, Ada, 1850-1920" for "Ada Teller") marks the name done.
            const linkedWords = record.linkedLabels.map(
              (l) => new Set(authorityNameKey(l).split(" ")),
            );
            const seen = new Set<string>();
            for (const raw of record.names) {
              const name = raw.trim();
              const key = authorityNameKey(name);
              if (key === "" || seen.has(key)) continue;
              if (
                onlyUnlinked &&
                linkedWords.some((words) => key.split(" ").every((w) => words.has(w)))
              ) {
                continue;
              }
              seen.add(key);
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
              truncated: read.truncated,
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
