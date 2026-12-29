/**
 * What a PastPerfect import makes, and how it is undone (S-554, D-720),
 * built only from the service's ordinary operations: never a second write
 * path, and each thing with every check of one made by hand.
 *
 * **Two stages.** `records` makes the people and the records, with contact
 * details: all of it can be taken back. `registers` files what is kept for
 * good once saved (accessions, receipts, memberships, gifts, pledges, storage
 * moves, valuations, condition checks, exhibitions, loans), so staff look at
 * the records first. Undo takes back everything it may; what a register
 * keeps for good is emptied, cancelled or voided, and what must stay is named.
 *
 * **A list of tasks**, always the same for the same files, each with a key.
 * A call does some of them from `after` and says where to go on. What was
 * made is noted by key as it is made, so a call sent twice, or an import
 * gone on with another day, makes nothing twice. A task that is refused is
 * said and not noted: pressing the button again tries it again.
 *
 * **What is here already is left alone.** An object whose number a record
 * has, and a person with the name or the email of someone here (unless staff
 * say they are two people), are linked to, never changed.
 */
import { createHash } from "node:crypto";
import {
  identifierKey,
  isRecordId,
  type FieldTemplate,
  type IdentifierType,
  type RecordId,
} from "@oculus/core";
import {
  NOT_RECORDED,
  PASTPERFECT_CATALOGS,
  PASTPERFECT_NUMBER_TYPE,
  keyFrom,
  looksLikeBody,
  nameKey,
  numberTypeFor,
  planPastPerfectItems,
  readPastPerfect,
  sameContacts,
  staffNotesField,
  type PastPerfectCatalog,
  type PastPerfectContact,
  type PastPerfectItem,
  type PastPerfectParty,
  type PastPerfectRead,
} from "@oculus/core/pastperfect";
import {
  sheetMatchKey,
  type SheetMatch,
  type SpreadsheetRowPlan,
} from "@oculus/core/spreadsheet-import";
import type {
  AgentMatch,
  PastPerfectStep,
  RecordService,
  ServiceContext,
  ServiceRefusal,
  ServiceResult,
} from "@oculus/service";
import type { PastPerfectChoices, PastPerfectUpload } from "./pastperfect-files.js";
import { budgetOf, type BatchLimits } from "./record-batch.js";
import { namesMatched, recordsNumbered } from "./spreadsheet-import-api.js";

export type Stage = "records" | "registers";

/** What a task did: what it made or matched, or why it couldn't. */
type Done =
  | { readonly ok: true; readonly targetId: string | null; readonly made: boolean }
  | { readonly ok: false; readonly why: string };

interface Task {
  readonly key: string;
  readonly thing: string;
  /** Where it comes from, for staff: the table's kind and the row. */
  readonly from: string;
  readonly row: number;
  readonly label: string;
  /** Known before it is tried: why it can't be made. */
  readonly problem?: string;
  readonly run: () => Promise<Done>;
}

const refusedDone = (result: ServiceRefusal): Done => ({
  ok: false,
  why: result.issues.map((i) => i.message).join(" "),
});
const hash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 24);

/** A list in groups a lookup takes. */
function* groups<T>(list: readonly T[], size: number): Generator<readonly T[]> {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

/**
 * A list by its keys, so naming a row's own is one look, not a look through
 * the whole list for each (S-1833): these tasks are worked out on every call.
 */
function indexed<T>(list: readonly T[], keysOf: (one: T) => readonly string[]) {
  const by = new Map<string, number[]>();
  list.forEach((one, i) => {
    for (const key of new Set(keysOf(one))) {
      const at = by.get(key);
      if (at === undefined) by.set(key, [i]);
      else at.push(i);
    }
  });
  /** Those with any of the keys, each once, in the list's order. */
  return (keys: readonly string[]): readonly T[] =>
    [...new Set(keys.flatMap((key) => by.get(key) ?? []))]
      .sort((a, b) => a - b)
      .flatMap((i) => list.slice(i, i + 1));
}

/** Everything before each full stop of a number: `1998.4.2` is under `1998` and `1998.4`. */
const stems = (number: string): readonly string[] =>
  [...number.matchAll(/\./g)].map((dot) => number.slice(0, dot.index));

const UNKNOWN_SOURCE = "Unknown source (PastPerfect)";
const LONGEST_LINE = 200;

/** What a person can mend by another choice of template, or a setting. */
const CHOICE_PROBLEMS: ReadonlySet<string> = new Set([
  "no_template",
  "no_staff_notes",
  "no_number_type",
]);

interface Found {
  readonly templates: Readonly<Partial<Record<PastPerfectCatalog | "agents", FieldTemplate>>>;
  readonly types: readonly IdentifierType[];
  readonly read: PastPerfectRead;
}

export class PastPerfectImport {
  private readonly ids = new Map<string, { targetId: string | null; made: boolean }>();
  private readonly mine = new Set<string>();
  private readonly contactsById = new Map<string, PastPerfectContact>();
  private readonly contactsByKey = new Map<string, PastPerfectContact>();
  private readonly contactsByName = new Map<string, PastPerfectContact[]>();
  private readonly itemsByNumber = new Map<string, PastPerfectItem>();
  private agents: {
    readonly name: Map<string, AgentMatch[]>;
    readonly email: Map<string, AgentMatch>;
  } = {
    name: new Map(),
    email: new Map(),
  };

  private constructor(
    private readonly service: RecordService,
    private readonly context: ServiceContext,
    private readonly choices: PastPerfectChoices,
    private readonly found: Found,
    private readonly today: string,
    private readonly repository: string,
  ) {
    for (const contact of found.read.contacts) {
      if (!this.contactsByKey.has(contact.key)) this.contactsByKey.set(contact.key, contact);
      if (contact.pastPerfectId !== "" && !this.contactsById.has(contact.pastPerfectId)) {
        this.contactsById.set(contact.pastPerfectId, contact);
      }
      const key = nameKey(contact.name);
      if (key !== "")
        this.contactsByName.set(key, [...(this.contactsByName.get(key) ?? []), contact]);
    }
    for (const item of found.read.items) {
      const key = identifierKey(item.number);
      if (key !== "" && !this.itemsByNumber.has(key)) this.itemsByNumber.set(key, item);
    }
  }

  /** The files read, the templates chosen (or the first that fit), and who is here already. */
  static async open(
    service: RecordService,
    context: ServiceContext,
    upload: PastPerfectUpload,
    { today, repository }: { readonly today: string; readonly repository: string },
    steps: readonly PastPerfectStep[],
  ): Promise<{ readonly ok: true; readonly value: PastPerfectImport } | ServiceRefusal> {
    const listed = await service.listTemplates(context);
    if (!listed.ok) return listed;
    const types = await service.listIdentifierTypes(context);
    if (!types.ok) return types;
    const templates: Partial<Record<PastPerfectCatalog | "agents", FieldTemplate>> = {};
    const all = listed.value.map((v) => v.template);
    const prefer: Readonly<Record<PastPerfectCatalog | "agents", RegExp>> = {
      objects: /spectrum|object/,
      photos: /photo|dublin|asset/,
      archives: /dacs|archiv/,
      library: /book|library/,
      agents: /agent|person|isaar/,
    };
    for (const key of [...PASTPERFECT_CATALOGS, "agents"] as const) {
      const kind = key === "agents" ? "agent" : key === "archives" ? "archival_unit" : "object";
      const fit = all.filter((t) => t.appliesTo.includes(kind));
      const chosen = fit.find((t) => t.key === upload.choices.templates[key]);
      const template =
        chosen ??
        fit.find((t) => prefer[key].test(t.key) && staffNotesField(t) !== undefined) ??
        fit.find((t) => staffNotesField(t) !== undefined) ??
        fit[0];
      if (template !== undefined) templates[key] = template;
    }
    const it = new PastPerfectImport(
      service,
      context,
      upload.choices,
      {
        templates,
        types: types.value.map((t) => t.type),
        read: readPastPerfect(upload.tables, upload.choices.columns),
      },
      today,
      repository,
    );
    for (const step of steps) {
      it.ids.set(step.key, { targetId: step.targetId, made: step.made });
      if (step.made && step.targetId !== null) it.mine.add(step.targetId);
    }
    const known = await it.findAgents();
    return known.ok ? { ok: true, value: it } : known;
  }

  // ------------------------------------------------------------ people

  /** Every name the registers give that no contact has: a person of its own. */
  private readonly named = new Map<string, string>();

  private async findAgents(): Promise<{ readonly ok: true } | ServiceRefusal> {
    const { read } = this.found;
    for (const party of [
      ...read.accessions
        .filter((a) => a.receivedOn !== undefined)
        .map((a) =>
          a.from.name === "" && a.from.contactId === ""
            ? { contactId: "", name: UNKNOWN_SOURCE }
            : a.from,
        ),
      ...read.custody.map((c) => c.from),
      ...read.memberships.map((m) => m.from),
      ...read.gifts.filter((g) => g.amount !== undefined).map((g) => g.from),
      ...read.pledges.filter((p) => p.amount !== undefined).map((p) => p.from),
      ...read.loans.map((l) => l.to),
    ]) {
      const who = this.agentOf(party);
      if (who.key?.startsWith("name:") === true) this.named.set(who.key, party.name);
    }
    const names = [
      ...new Set([...read.contacts.map((c) => c.name), ...this.named.values()].map(nameKey)),
    ].filter((n) => n !== "");
    const emails = [...new Set(read.contacts.map((c) => c.email.toLowerCase()))].filter(
      (e) => e !== "",
    );
    const all: AgentMatch[] = [];
    for (const some of groups(names, 5_000)) {
      const got = await this.service.pastPerfectAgents(this.context, some, []);
      if (!got.ok) return got;
      all.push(...got.value);
    }
    for (const some of groups(emails, 5_000)) {
      const got = await this.service.pastPerfectAgents(this.context, [], some);
      if (!got.ok) return got;
      all.push(...got.value);
    }
    for (const match of all) {
      // One this import made isn't "here already".
      if (this.mine.has(match.recordId)) continue;
      if (match.by === "email") {
        if (!this.agents.email.has(match.key)) this.agents.email.set(match.key, match);
      } else {
        this.agents.name.set(match.key, [...(this.agents.name.get(match.key) ?? []), match]);
      }
    }
    return { ok: true };
  }

  /** The task that makes (or matches) who a row names, or why nobody can be told. */
  private agentOf(party: PastPerfectParty): { readonly key?: string; readonly problem?: string } {
    const byId = party.contactId === "" ? undefined : this.contactsById.get(party.contactId);
    if (byId !== undefined) return { key: byId.key };
    if (party.name === "") {
      return {
        problem:
          party.contactId === ""
            ? "It names nobody."
            : "It names a contact that isn't in the contacts file.",
      };
    }
    const turned = /^([^,]+),\s*([^,]+)$/.exec(party.name);
    const keys = [
      nameKey(party.name),
      ...(turned === null ? [] : [nameKey(`${turned[2] ?? ""} ${turned[1] ?? ""}`)]),
    ];
    for (const key of keys) {
      const found = this.contactsByName.get(key) ?? [];
      if (found.length > 1) return { problem: "More than one contact has the name it gives." };
      if (found[0] !== undefined) return { key: found[0].key };
    }
    return { key: `name:${hash(nameKey(party.name))}` };
  }

  /** Who here a contact may already be: by email first, then the one with the name. */
  private hereAlready(contact: PastPerfectContact): AgentMatch | undefined {
    if (this.choices.separate.includes(contact.row)) return undefined;
    const byEmail = this.agents.email.get(contact.email.toLowerCase());
    if (contact.email !== "" && byEmail !== undefined) return byEmail;
    const byName = this.agents.name.get(nameKey(contact.name)) ?? [];
    return byName.length === 1 ? byName[0] : undefined;
  }

  private id(key: string | undefined): RecordId | undefined {
    const target = key === undefined ? undefined : this.ids.get(key)?.targetId;
    return isRecordId(target) ? target : undefined;
  }

  private async makeAgent(
    name: string,
    organization: boolean,
    pastPerfectId: string,
  ): Promise<Done> {
    const template = this.found.templates.agents;
    if (template === undefined) {
      return { ok: false, why: "No template here describes people. Add one, then try again." };
    }
    const fields: Record<string, unknown> = {};
    for (const field of template.fields) {
      if (!field.required) continue;
      if (field.kind === "date") fields[field.key] = "XXXX";
      else if (field.kind === "text" || field.kind === "long_text") {
        fields[field.key] = field.repeatable ? [NOT_RECORDED] : NOT_RECORDED;
      }
    }
    const made = await this.service.createRecord(
      this.context,
      {
        kind: "agent",
        agentType: /\bfamily$/i.test(name) ? "family" : organization ? "organization" : "person",
        title: name,
        templateKey: template.key,
        fields,
      },
      this.withPastPerfectNumber([], pastPerfectId),
    );
    return made.ok ? { ok: true, targetId: made.value.record.id, made: true } : refusedDone(made);
  }

  /** ID numbers to save with a record, PastPerfect's own last. */
  private withPastPerfectNumber(
    numbers: readonly { readonly type: string; readonly value: string }[],
    pastPerfectId: string,
  ) {
    const all = [
      ...numbers,
      ...(pastPerfectId === "" ? [] : [{ type: PASTPERFECT_NUMBER_TYPE, value: pastPerfectId }]),
    ];
    return all.length === 0
      ? {}
      : { identifiers: { current: all.map((n, i) => ({ ...n, primary: i === 0 })), former: [] } };
  }

  // ------------------------------------------------------------ the records

  /** One catalog's rows as records, T-116's way, with the site's own names and Nomenclature's looked up. */
  private async planItems(
    catalog: PastPerfectCatalog,
    items: readonly PastPerfectItem[],
  ): Promise<
    | {
        readonly ok: true;
        readonly rows: readonly SpreadsheetRowPlan[];
        readonly filled: Readonly<Record<string, number>>;
      }
    | ServiceRefusal
  > {
    const template = this.found.templates[catalog];
    if (template === undefined) {
      return {
        ok: false,
        issues: [
          {
            path: ["templates", catalog],
            code: "no_template",
            message: "No template here describes these records. Add one, then check again.",
          },
        ],
      };
    }
    const kind = catalog === "archives" ? "archival_unit" : "object";
    const names = template.fields.find(
      (f) => f.key === "object_name" && f.kind === "controlled_term",
    );
    const options = {
      organizationId: template.organizationId,
      template,
      kind,
      ...(kind === "archival_unit" ? { level: this.choices.level } : {}),
      numberTypes: this.found.types,
      repository: this.repository,
    } as const;
    // Names in term, place and record-link fields, as a spreadsheet's.
    const matches: Record<string, ReadonlyMap<string, SheetMatch>> = {};
    const first = planPastPerfectItems(items, options);
    if (!first.ok) return first;
    const linked = template.fields.filter(
      (f) => f.kind === "controlled_term" || f.kind === "place" || f.kind === "record_link",
    );
    if (linked.length > 0) {
      const texts = linked.map((f) => [
        ...new Set(
          first.value.rows.flatMap((r) =>
            r.record === undefined ? [] : labelsIn(r.record.fields[f.key]),
          ),
        ),
      ]);
      const longest = Math.max(0, ...texts.map((t) => t.length));
      for (let i = 0; i < longest; i += 900) {
        const rows = Array.from({ length: Math.min(900, longest - i) }, (_, j) =>
          texts.map((t) => (t[i + j] ?? "").replace(/\|/g, " ")),
        );
        const got = await namesMatched(
          this.service,
          this.context,
          {
            header: linked.map((f) => f.key),
            rows,
            rowNumbers: rows.map((_, j) => j + 2),
            formulaLike: [],
          },
          template,
          Object.fromEntries(linked.map((f) => [f.key, f.key])),
        );
        if (!got.ok) return got;
        for (const [field, found] of Object.entries(got.matches)) {
          matches[field] = new Map([...(matches[field] ?? []), ...found]);
        }
      }
    }
    // A name two records share stays the words PastPerfect had.
    for (const [field, found] of Object.entries(matches)) {
      matches[field] = new Map([...found].filter(([, m]) => !("ambiguous" in m)));
    }
    if (
      names !== undefined &&
      (names.vocabularies === undefined || names.vocabularies.includes("nomenclature"))
    ) {
      const wanted = [
        ...new Set(
          items.map((i) => i.roles.object_name ?? "").filter((n) => n !== "" && n.length <= 200),
        ),
      ].filter((n) => matches[names.key]?.has(sheetMatchKey(n)) !== true);
      const terms = new Map(matches[names.key] ?? []);
      for (const some of groups(wanted, 50)) {
        const got = await this.service.matchNomenclature(this.context, some, { limit: 1 });
        if (!got.ok) return got;
        if (got.value.termCount === 0) break;
        for (const { name, matches: guesses } of got.value.names) {
          const term = guesses[0];
          // Only the same name: a likely one is for a person to choose.
          if (term?.fit === "same_name") {
            terms.set(sheetMatchKey(name), {
              value: { label: term.label, uri: term.uri, vocabulary: "nomenclature" },
            });
          }
        }
      }
      matches[names.key] = terms;
    }
    const planned = planPastPerfectItems(items, { ...options, matches });
    return planned.ok ? { ok: true, ...planned.value } : planned;
  }

  /** Records here with one of the rows' numbers, by `identifierKey`. */
  private async numbersHere(items: readonly PastPerfectItem[]) {
    const got = await recordsNumbered(
      this.service,
      this.context,
      items.map((i) => i.number).filter((n) => n !== ""),
    );
    if (!got.ok) return got;
    const here = new Map<string, { readonly recordId: RecordId; readonly label: string }>();
    for (const [key, match] of got.found) {
      const { recordId, label } = "value" in match ? match.value : {};
      if (isRecordId(recordId) && !this.mine.has(recordId)) {
        here.set(key, { recordId, label: typeof label === "string" ? label : "" });
      }
    }
    return { ok: true as const, here };
  }

  // ------------------------------------------------------------ tasks

  private recordTasks(): readonly Task[] {
    const { read, templates } = this.found;
    const tasks: Task[] = [
      {
        key: `type:${PASTPERFECT_NUMBER_TYPE}`,
        thing: "number_type",
        from: "import",
        row: 0,
        label: "PastPerfect number",
        run: async () => {
          if (this.found.types.some((t) => t.key === PASTPERFECT_NUMBER_TYPE)) {
            return { ok: true, targetId: null, made: false };
          }
          const saved = await this.service.saveIdentifierType(
            this.context,
            { key: PASTPERFECT_NUMBER_TYPE, label: "PastPerfect number", uniqueness: "none" },
            { expectedTag: null },
          );
          return saved.ok ? { ok: true, targetId: null, made: true } : refusedDone(saved);
        },
      },
    ];
    for (const contact of read.contacts) {
      const base = { from: "contacts", row: contact.row, label: contact.name } as const;
      tasks.push({
        ...base,
        key: contact.key,
        thing: "agent",
        ...(contact.name === "" ? { problem: "It has no name." } : {}),
        run: async () => {
          const here = this.hereAlready(contact);
          if (here !== undefined) return { ok: true, targetId: here.recordId, made: false };
          return this.makeAgent(contact.name, contact.organization, contact.pastPerfectId);
        },
      });
      const { email, phone, address, note } = contact;
      if (email === "" && phone === "" && address === "" && note === "") continue;
      tasks.push({
        ...base,
        key: `contact:${contact.key}`,
        thing: "contact",
        run: async () => {
          const agentId = this.id(contact.key);
          if (agentId === undefined) return { ok: false, why: "Its person wasn't brought in." };
          const details = {
            ...(email === "" ? {} : { email }),
            ...(phone === "" ? {} : { phone }),
            ...(address === "" ? {} : { address }),
            ...(note === "" ? {} : { note }),
          };
          const saved = await this.service.saveDonorContact(this.context, agentId, details, {
            expectedVersion: 0,
          });
          if (saved.ok) return { ok: true, targetId: agentId, made: true };
          if (this.ids.get(contact.key)?.made === false) {
            const there = await this.service.readDonorContact(this.context, agentId);
            if (there.ok) {
              return {
                ok: false,
                why: "This person already has contact details here, which were left as they are.",
              };
            }
          }
          return refusedDone(saved);
        },
      });
    }
    for (const [key, name] of this.named) {
      tasks.push({
        key,
        thing: "agent",
        from: "names",
        row: 0,
        label: name,
        run: async () => {
          const here = this.agents.name.get(nameKey(name)) ?? [];
          const one = here.length === 1 ? here[0] : undefined;
          if (one !== undefined) return { ok: true, targetId: one.recordId, made: false };
          return this.makeAgent(name, looksLikeBody(name), "");
        },
      });
    }
    for (const item of read.items) {
      if (templates[item.catalog] === undefined) continue;
      tasks.push({
        key: item.key,
        thing: "record",
        from: item.catalog,
        row: item.row,
        label: item.title,
        run: async () => {
          const here = await this.numbersHere([item]);
          if (!here.ok) return refusedDone(here);
          const before = here.here.get(identifierKey(item.number));
          if (before !== undefined) return { ok: true, targetId: before.recordId, made: false };
          const planned = await this.planItems(item.catalog, [item]);
          if (!planned.ok) return refusedDone(planned);
          const [row] = planned.rows;
          if (row?.record === undefined) {
            return { ok: false, why: row?.problems.join(" ") ?? "It can't be read." };
          }
          const r = row.record;
          const made = await this.service.createRecord(
            this.context,
            {
              kind: r.kind,
              title: r.title,
              templateKey: r.templateKey,
              ...(r.kind === "archival_unit" ? { level: r.level } : {}),
              fields: r.fields,
            },
            this.withPastPerfectNumber(row.numbers ?? [], item.pastPerfectId),
          );
          return made.ok
            ? { ok: true, targetId: made.value.record.id, made: true }
            : refusedDone(made);
        },
      });
    }
    return tasks;
  }

  /** The record a number names: from these files, or here before. */
  private itemRecord(number: string): RecordId | undefined {
    return this.id(this.itemsByNumber.get(identifierKey(number))?.key);
  }

  /** An object this import made; one that was here before keeps its own history. */
  private madeItem(item: PastPerfectItem | undefined): RecordId | undefined {
    if (item === undefined || this.ids.get(item.key)?.made !== true) return undefined;
    return this.id(item.key);
  }

  private async registerTasks(): Promise<readonly Task[] | ServiceRefusal> {
    const { read, types } = this.found;
    const tasks: Task[] = [];
    const { service, context, today } = this;
    const saveNew = async (
      result: Promise<ServiceResult<{ readonly id: string }>>,
    ): Promise<Done> => {
      const saved = await result;
      return saved.ok ? { ok: true, targetId: saved.value.id, made: true } : refusedDone(saved);
    };
    const mapped = <T, U>(result: ServiceResult<T>, of: (value: T) => U): ServiceResult<U> =>
      result.ok ? { ok: true, value: of(result.value) } : result;
    /** Runs `work` with who a row names, or says why it can't. */
    const withAgent = async (
      key: string | undefined,
      work: (agentId: RecordId) => Promise<Done>,
    ): Promise<Done> => {
      const agentId = this.id(key);
      return agentId === undefined
        ? { ok: false, why: "The person it names wasn't brought in." }
        : work(agentId);
    };
    const lacks = (...missing: readonly (readonly [unknown, string])[]) => {
      const why = missing.find(([value]) => value === undefined || value === "")?.[1];
      return why === undefined ? {} : { problem: why };
    };

    // Accessions, with the records their numbers name.
    const accessionTypes = types.filter((t) => t.public !== true);
    const itemsOf = indexed(read.items, (i) => [
      `accession ${identifierKey(i.accessionNumber)}`,
      ...(i.accessionNumber === "" ? stems(i.number).map((stem) => `stem ${stem}`) : []),
    ]);
    for (const a of read.accessions) {
      const from =
        a.from.name === "" && a.from.contactId === ""
          ? { contactId: "", name: UNKNOWN_SOURCE }
          : a.from;
      const who = this.agentOf(from);
      const type =
        numberTypeFor(
          a.number,
          accessionTypes.filter((t) => t.key.includes("accession")),
        ) ?? numberTypeFor(a.number, accessionTypes);
      const items = itemsOf([`accession ${identifierKey(a.number)}`, `stem ${a.number}`]);
      tasks.push({
        key: a.key,
        thing: "accession",
        from: "accessions",
        row: a.row,
        label: a.number,
        ...lacks(
          [a.number, "It has no accession number."],
          [a.receivedOn, "PastPerfect gives no day it was received that Oculus can read."],
          [who.key, who.problem ?? ""],
          [
            type,
            "No staff-only kind of ID number here fits its number: add one for accession numbers.",
          ],
        ),
        run: () =>
          withAgent(who.key, async (agentId) => {
            const saved = await service.createAccession(context, {
              number: { type, value: a.number },
              sourceAgent: { recordId: agentId, label: this.labelOf(who.key, from.name) },
              receivedOn: a.receivedOn,
              method: a.method,
              materials: a.materials === "" ? NOT_RECORDED : a.materials,
              ...(a.restrictions === "" ? {} : { restrictions: a.restrictions }),
              deedStatus:
                a.deedSignedOn !== undefined
                  ? "signed"
                  : a.method === "purchase"
                    ? "not_needed"
                    : "missing",
              ...(a.deedSignedOn === undefined ? {} : { deedSignedOn: a.deedSignedOn }),
              records: items.flatMap((i) => {
                const recordId = this.id(i.key);
                return recordId === undefined ? [] : [{ recordId, label: i.title }];
              }),
              ...(a.note === "" ? {} : { note: a.note }),
            });
            if (saved.ok) return { ok: true, targetId: saved.value.accession.id, made: true };
            if (saved.issues.some((i) => i.code === "duplicate_number")) {
              return { ok: true, targetId: null, made: false };
            }
            return refusedDone(saved);
          }),
      });
    }

    // Temporary custody receipts as intakes.
    for (const c of read.custody) {
      const who =
        c.from.name === "" && c.from.contactId === "" ? { key: undefined } : this.agentOf(c.from);
      const short = c.description.replace(/\s+/g, " ").trim();
      const fits = short.length <= LONGEST_LINE;
      const notes = [
        ...(fits ? [] : [`Description: ${c.description}`]),
        ...(c.note === "" ? [] : [c.note]),
      ].join("\n");
      tasks.push({
        key: c.key,
        thing: "intake",
        from: "custody",
        row: c.row,
        label: c.number,
        ...lacks(
          [c.number, "It has no receipt number."],
          [c.enteredOn, "PastPerfect gives no day it came in that Oculus can read."],
        ),
        run: async () => {
          const agentId = this.id(who.key);
          const party =
            agentId === undefined
              ? c.from.name === ""
                ? undefined
                : { name: c.from.name }
              : { recordId: agentId };
          return saveNew(
            service
              .saveIntake(
                context,
                null,
                {
                  siteId: context.siteId,
                  number: c.number,
                  status: c.returnedOn === undefined ? "open" : "returned",
                  enteredOn: c.enteredOn,
                  reason: c.reason,
                  ...(party === undefined ? {} : { depositor: party }),
                  objects: [
                    {
                      description:
                        short === ""
                          ? NOT_RECORDED
                          : fits
                            ? short
                            : `${short.slice(0, LONGEST_LINE - 3)}...`,
                    },
                  ],
                  ...(c.returnBy === undefined ? {} : { returnBy: c.returnBy }),
                  ...(c.returnedOn === undefined ? {} : { returnedOn: c.returnedOn }),
                  ...(notes === "" ? {} : { notes }),
                },
                { expectedVersion: 0 },
              )
              .then((r) => mapped(r, (v) => v.intake)),
          );
        },
      });
    }

    // Membership levels, then who has them.
    const members = [
      ...read.contacts.flatMap((c) =>
        c.membership === undefined ? [] : [{ ...c.membership, who: { key: c.key }, name: c.name }],
      ),
      ...read.memberships.map((m) => ({ ...m, who: this.agentOf(m.from), name: m.from.name })),
    ];
    const levels = await service.listMembershipLevels(context);
    if (!levels.ok) return levels;
    // One task for each, here already or not, so the list is the same on every call.
    const levelKeys = named(levels.value.map((l) => l.level));
    const levelsHere = new Set(levels.value.map((l) => l.level.key));
    for (const m of members) {
      const key = levelKeys.keyOf(m.level);
      if (key.listed) continue;
      tasks.push({
        key: `level:${key.key}`,
        thing: "level",
        from: "contacts",
        row: m.row,
        label: m.level,
        run: async () => {
          if (levelsHere.has(key.key)) return { ok: true, targetId: null, made: false };
          const saved = await service.saveMembershipLevel(
            context,
            key.key,
            { label: m.level },
            { expectedVersion: 0 },
          );
          return saved.ok ? { ok: true, targetId: null, made: true } : refusedDone(saved);
        },
      });
    }
    for (const m of members) {
      const joinedOn = m.joinedOn ?? m.renewedOn;
      const who: { readonly key?: string; readonly problem?: string } = m.who;
      tasks.push({
        key: m.key,
        thing: "membership",
        from: m.key.startsWith("member:dues") ? "dues" : "contacts",
        row: m.row,
        label: `${m.name}: ${m.level}`,
        ...lacks(
          [who.key, who.problem ?? ""],
          [joinedOn, "PastPerfect gives no day they joined that Oculus can read."],
        ),
        run: () =>
          withAgent(who.key, async (agentId) => {
            const levelKey = levelKeys.get(m.level);
            const already = await service.listMemberships(context, agentId);
            const same = already.ok
              ? already.value.find(
                  ({ membership: x }) => x.levelKey === levelKey && x.joinedOn === joinedOn,
                )
              : undefined;
            if (same !== undefined) return { ok: true, targetId: same.membership.id, made: false };
            return saveNew(
              service
                .saveMembership(
                  context,
                  null,
                  {
                    agentId,
                    levelKey,
                    joinedOn,
                    ...(m.renewedOn === undefined || m.renewedOn === joinedOn
                      ? {}
                      : { renewedOn: m.renewedOn }),
                    ...(m.expiresOn === undefined ? {} : { expiresOn: m.expiresOn }),
                    status: m.expiresOn !== undefined && m.expiresOn < today ? "lapsed" : "active",
                  },
                  { expectedVersion: 0 },
                )
                .then((r) => mapped(r, (v) => v.membership)),
            );
          }),
      });
    }

    // Funds and campaigns, then the gifts and pledges for them.
    const designations = { fund: named([]), campaign: named([]) };
    for (const kind of ["fund", "campaign"] as const) {
      const wanted = [...read.gifts, ...read.pledges].filter((g) => g[kind] !== "");
      if (wanted.length === 0) continue;
      const here = await service.listGiftDesignations(context, kind);
      if (!here.ok) return here;
      const there = new Set(here.value.map((d) => d.designation.key));
      designations[kind] = named(here.value.map((d) => d.designation));
      for (const g of wanted) {
        const key = designations[kind].keyOf(g[kind]);
        if (key.listed) continue;
        tasks.push({
          key: `${kind}:${key.key}`,
          thing: kind,
          from: "donations",
          row: g.row,
          label: g[kind],
          run: async () => {
            if (there.has(key.key)) return { ok: true, targetId: null, made: false };
            const saved = await service.saveGiftDesignation(
              context,
              kind,
              key.key,
              { label: g[kind] },
              { expectedVersion: 0 },
            );
            return saved.ok ? { ok: true, targetId: null, made: true } : refusedDone(saved);
          },
        });
      }
    }
    const forWhat = (g: { readonly fund: string; readonly campaign: string }) => ({
      ...(g.fund === "" ? {} : { fundKey: designations.fund.get(g.fund) }),
      ...(g.campaign === "" ? {} : { campaignKey: designations.campaign.get(g.campaign) }),
    });
    const { currency } = this.choices;
    for (const g of read.gifts) {
      const who = this.agentOf(g.from);
      tasks.push({
        key: g.key,
        thing: "gift",
        from: g.key.startsWith("dues") ? "dues" : "donations",
        row: g.row,
        label: g.from.name === "" ? this.labelOf(who.key, "") : g.from.name,
        ...lacks(
          [who.key, who.problem ?? ""],
          [g.receivedOn, "PastPerfect gives no day it was given that Oculus can read."],
          [g.amount, "It has no amount."],
        ),
        run: () =>
          withAgent(who.key, async (agentId) => {
            const already = await service.listGifts(context, agentId);
            const same = already.ok
              ? already.value.find(({ gift: x }) => {
                  const amount = "amount" in x ? (x.amount as { amount: string }).amount : "";
                  return (
                    x.receivedOn === g.receivedOn &&
                    Number(amount) === Number(g.amount) &&
                    x.voided !== true &&
                    !this.mine.has(x.id)
                  );
                })
              : undefined;
            if (same !== undefined) return { ok: true, targetId: same.gift.id, made: false };
            return saveNew(
              service
                .saveGift(
                  context,
                  null,
                  {
                    agentId,
                    receivedOn: g.receivedOn,
                    amount: { amount: g.amount, currency },
                    method: g.method,
                    ...(g.chequeNumber === undefined ? {} : { chequeNumber: g.chequeNumber }),
                    ...forWhat(g),
                    ...(g.acknowledgedOn === undefined ? {} : { acknowledgedOn: g.acknowledgedOn }),
                    ...(g.note === "" ? {} : { note: g.note }),
                  },
                  { expectedVersion: 0 },
                )
                .then((r) => mapped(r, (v) => v.gift)),
            );
          }),
      });
    }
    for (const p of read.pledges) {
      const who = this.agentOf(p.from);
      tasks.push({
        key: p.key,
        thing: "pledge",
        from: "pledges",
        row: p.row,
        label: p.from.name === "" ? this.labelOf(who.key, "") : p.from.name,
        ...lacks(
          [who.key, who.problem ?? ""],
          [p.pledgedOn, "PastPerfect gives no day it was pledged that Oculus can read."],
          [p.amount, "It has no amount."],
        ),
        run: () =>
          withAgent(who.key, (agentId) =>
            saveNew(
              service
                .savePledge(
                  context,
                  null,
                  {
                    agentId,
                    pledgedOn: p.pledgedOn,
                    total: { amount: p.amount, currency },
                    schedule: p.schedule,
                    installments: p.installments,
                    firstDueOn: p.firstDueOn,
                    ...forWhat(p),
                    status: p.fulfilled ? "fulfilled" : "open",
                    ...(p.note === "" ? {} : { note: p.note }),
                  },
                  { expectedVersion: 0 },
                )
                .then((r) => mapped(r, (v) => v.pledge)),
            ),
          ),
      });
    }

    const placed = await this.placeTasks();
    if ("ok" in placed) return placed;
    tasks.push(...placed);

    // Valuations and condition checks, for the objects this import made.
    for (const item of read.items) {
      const { valuation, condition } = item;
      if (valuation !== undefined) {
        tasks.push({
          key: `valuation:${item.key}`,
          thing: "valuation",
          from: item.catalog,
          row: item.row,
          label: item.title,
          run: async () => {
            const recordId = this.madeItem(item);
            if (recordId === undefined) return this.notOurs(item);
            const note = [
              ...(valuation.valuedOn === undefined
                ? ["PastPerfect doesn't say when it was valued: this is the day it was brought in."]
                : []),
              ...(valuation.note === undefined ? [] : [valuation.note]),
            ].join("\n");
            const saved = await service.addValuation(context, {
              recordId,
              valuedOn: valuation.valuedOn ?? today,
              valuer: valuation.valuer === "" ? NOT_RECORDED : valuation.valuer,
              amount: valuation.amount,
              currency,
              purpose: "other",
              ...(note === "" ? {} : { note }),
            });
            return saved.ok ? { ok: true, targetId: recordId, made: true } : refusedDone(saved);
          },
        });
      }
      if (condition !== undefined) {
        tasks.push({
          key: `condition:${item.key}`,
          thing: "condition",
          from: item.catalog,
          row: item.row,
          label: item.title,
          run: async () => {
            const recordId = this.madeItem(item);
            if (recordId === undefined) return this.notOurs(item);
            const saved = await service.recordConditionCheck(context, {
              recordId,
              checkedOn: condition.checkedOn ?? today,
              checkedBy: condition.checkedBy === "" ? NOT_RECORDED : condition.checkedBy,
              condition: condition.condition,
              reason: "other",
              note:
                condition.checkedOn === undefined
                  ? `${condition.note}\nPastPerfect doesn't say when it was checked: this is the day it was brought in.`
                  : condition.note,
            });
            return saved.ok ? { ok: true, targetId: recordId, made: true } : refusedDone(saved);
          },
        });
      }
    }

    // Exhibitions, with the objects either side names.
    const shownIn = indexed(read.exhibitItems, (x) => [nameKey(x.of)]);
    const itemsShownIn = indexed(read.items, (i) => i.exhibits.map(nameKey));
    for (const e of read.exhibits) {
      const own = [e.number, e.title].map(nameKey).filter((n) => n !== "");
      const numbers = [
        ...shownIn(own).map((x) => x.number),
        ...itemsShownIn(own).map((i) => i.number),
      ];
      const closed = e.closesOn !== undefined && e.closesOn < today;
      tasks.push({
        key: e.key,
        thing: "exhibition",
        from: "exhibits",
        row: e.row,
        label: e.title === "" ? e.number : e.title,
        ...lacks([e.title, "It has no title."]),
        run: () =>
          saveNew(
            service
              .saveExhibition(
                context,
                null,
                {
                  number: e.number === "" ? `PP-${String(e.row)}` : e.number,
                  title: e.title,
                  type: "temporary",
                  status: closed ? "closed" : "planned",
                  ...(e.venue === "" ? {} : { venue: e.venue }),
                  ...(e.opensOn === undefined ? {} : { opensOn: e.opensOn }),
                  ...(e.closesOn === undefined ? {} : { closesOn: e.closesOn }),
                  curatorIds: [],
                  ...(e.note === "" ? {} : { notes: e.note }),
                  objects: this.recordsNamed(numbers),
                },
                { expectedVersion: 0 },
              )
              .then((r) => mapped(r, (v) => v.exhibition)),
          ),
      });
    }
    // Loans come in as requests: a loan under way needs its objects' moves, which PastPerfect doesn't have.
    const lentOn = indexed(read.loanItems, (x) => [nameKey(x.of)]);
    for (const l of read.loans) {
      const who = this.agentOf(l.to);
      const numbers = lentOn([nameKey(l.number)]).map((x) => x.number);
      tasks.push({
        key: l.key,
        thing: "loan",
        from: "loans",
        row: l.row,
        label: l.number,
        ...lacks(
          [l.number, "It has no loan number."],
          [who.key, who.problem ?? ""],
          [l.beginOn, "PastPerfect gives no day it began that Oculus can read."],
          [l.endOn, "PastPerfect gives no day it is due back that Oculus can read."],
        ),
        run: () =>
          withAgent(who.key, (agentId) =>
            saveNew(
              service
                .saveLoan(
                  context,
                  null,
                  {
                    direction: "out",
                    number: l.number,
                    agentId,
                    beginOn: l.beginOn,
                    endOn: l.endOn,
                    status: "requested",
                    statusOn: today,
                    ...(l.purpose === "" ? {} : { purpose: l.purpose }),
                    ...(l.note === "" ? {} : { note: l.note }),
                    items: this.recordsNamed(numbers),
                  },
                  { expectedVersion: 0 },
                )
                .then((r) => mapped(r, (v) => v.loan)),
            ),
          ),
      });
    }
    return tasks;
  }

  private recordsNamed(numbers: readonly string[]): readonly { readonly recordId: RecordId }[] {
    const ids = numbers.map((n) => this.itemRecord(n)).filter((id) => id !== undefined);
    return [...new Set(ids)].map((recordId) => ({ recordId }));
  }

  private notOurs(item: PastPerfectItem): Done {
    return this.ids.has(item.key)
      ? { ok: true, targetId: null, made: false }
      : { ok: false, why: "Its record wasn't brought in." };
  }

  private labelOf(key: string | undefined, name: string): string {
    if (name !== "") return name;
    return key === undefined ? "" : (this.contactsByKey.get(key)?.name ?? "");
  }

  /** The storage places the locations name, outermost first, then each object's moves through them. */
  private async placeTasks(): Promise<readonly Task[] | ServiceRefusal> {
    const { read } = this.found;
    const { service, context, today } = this;
    const byItem = new Map<
      PastPerfectItem,
      {
        place: readonly string[];
        movedOn: string | undefined;
        key: string;
        from: string;
        row: number;
        note: string;
      }[]
    >();
    const tasks: Task[] = [];
    for (const move of read.moves) {
      const item = this.itemsByNumber.get(identifierKey(move.number));
      const problem =
        item === undefined
          ? "No object in the catalog files has its object ID."
          : move.place.length === 0
            ? "It names no place."
            : move.movedOn === undefined
              ? "PastPerfect gives no day of the move that Oculus can read."
              : undefined;
      if (item === undefined || problem !== undefined) {
        tasks.push({
          key: move.key,
          thing: "move",
          from: "locations",
          row: move.row,
          label: move.number,
          problem: problem ?? "",
          run: () => Promise.resolve({ ok: false, why: problem ?? "" }),
        });
        continue;
      }
      byItem.set(item, [
        ...(byItem.get(item) ?? []),
        { ...move, from: "locations", movedOn: move.movedOn },
      ]);
    }
    for (const list of byItem.values()) {
      list.sort((a, b) =>
        (a.movedOn ?? "") < (b.movedOn ?? "") ? -1 : a.movedOn === b.movedOn ? a.row - b.row : 1,
      );
    }
    for (const item of read.items) {
      if (item.home.length === 0) continue;
      const before = byItem.get(item) ?? [];
      // The last place in its history is where it is.
      if (before.at(-1)?.place.map(nameKey).join("\n") === item.home.map(nameKey).join("\n"))
        continue;
      byItem.set(item, [
        ...before,
        {
          place: item.home,
          movedOn: undefined,
          key: `home:${item.key}`,
          from: item.catalog,
          row: item.row,
          note: "Its home location in PastPerfect. This is the day it was brought in.",
        },
      ]);
    }
    if (byItem.size === 0) return tasks;
    const storage = await service.readStorage(context);
    if (!storage.ok) return storage;
    const deepest = storage.value.levels.levels.length;
    // The places here, by their path of names.
    const paths = new Map<string, string>();
    const parents = new Map(storage.value.locations.map(({ location }) => [location.id, location]));
    for (const { location } of storage.value.locations) {
      const names: string[] = [];
      let at: typeof location | undefined = location;
      while (at !== undefined && names.length < 20) {
        names.unshift(nameKey(at.name));
        at = at.parentId === undefined ? undefined : parents.get(at.parentId);
      }
      if (!paths.has(names.join("\n"))) paths.set(names.join("\n"), location.id);
    }
    /** A place's name at each level; what is deeper than the levels here go is one name. */
    const levelled = (place: readonly string[]): readonly string[] =>
      place.length <= deepest
        ? place
        : [...place.slice(0, deepest - 1), place.slice(deepest - 1).join(", ")];
    const made = new Set<string>();
    for (const { place, from, row } of [...byItem.values()].flat()) {
      const names = levelled(place);
      names.forEach((name, level) => {
        const path = names
          .slice(0, level + 1)
          .map(nameKey)
          .join("\n");
        const key = `place:${hash(path)}`;
        if (made.has(key)) return;
        made.add(key);
        tasks.push({
          key,
          thing: "place",
          from,
          row,
          label: names.slice(0, level + 1).join(", "),
          run: async () => {
            const here = paths.get(path);
            if (here !== undefined) return { ok: true, targetId: here, made: false };
            const parentPath = names.slice(0, level).map(nameKey).join("\n");
            const parentId =
              level === 0 ? undefined : this.ids.get(`place:${hash(parentPath)}`)?.targetId;
            if (level > 0 && (parentId ?? undefined) === undefined) {
              return { ok: false, why: "The place it is in wasn't made." };
            }
            const saved = await service.saveStorageLocation(
              context,
              null,
              { kind: "storage", name, level, ...(level === 0 ? {} : { parentId }) },
              { expectedVersion: 0 },
            );
            return saved.ok
              ? { ok: true, targetId: saved.value.location.id, made: true }
              : refusedDone(saved);
          },
        });
      });
    }
    for (const [item, moves] of byItem) {
      moves.forEach((move, i) => {
        const path = levelled(move.place).map(nameKey).join("\n");
        tasks.push({
          key: move.key,
          thing: "move",
          from: move.from,
          row: move.row,
          label: item.title,
          run: async () => {
            const recordId = this.madeItem(item);
            if (recordId === undefined) return this.notOurs(item);
            const locationId = this.ids.get(`place:${hash(path)}`)?.targetId;
            if (locationId === undefined || locationId === null) {
              return { ok: false, why: "The place it was in wasn't made." };
            }
            const saved = await service.recordMove(context, {
              recordId,
              locationId,
              movedOn: move.movedOn ?? today,
              reason: i === 0 ? "placement" : "rehousing",
              ...(move.note === "" ? {} : { note: move.note }),
            });
            return saved.ok ? { ok: true, targetId: recordId, made: true } : refusedDone(saved);
          },
        });
      });
    }
    return tasks;
  }

  // ------------------------------------------------------------ the check and the run

  private async tasks(stage: Stage): Promise<readonly Task[] | ServiceRefusal> {
    return stage === "records" ? this.recordTasks() : this.registerTasks();
  }

  /** What the import would make, changing nothing. */
  async check() {
    const { read, templates } = this.found;
    const catalogs: {
      catalog: PastPerfectCatalog;
      template: string | null;
      make: number;
      here: number;
      refused: readonly { row: number; title: string; problems: readonly string[] }[];
      filled: Readonly<Record<string, number>>;
      problem?: string;
    }[] = [];
    for (const catalog of PASTPERFECT_CATALOGS) {
      // What this import made already isn't made again.
      const items = read.items.filter((i) => i.catalog === catalog && !this.ids.has(i.key));
      if (items.length === 0) continue;
      const here = await this.numbersHere(items);
      if (!here.ok) return here;
      const isHere = (i: PastPerfectItem): boolean => here.here.has(identifierKey(i.number));
      const fresh = items.filter((i) => !isHere(i));
      const planned = await this.planItems(catalog, fresh);
      const template = templates[catalog]?.key ?? null;
      if (!planned.ok) {
        const first = planned.issues[0];
        if (first === undefined || !CHOICE_PROBLEMS.has(first.code)) return planned;
        catalogs.push({
          catalog,
          template,
          make: 0,
          here: 0,
          refused: [],
          filled: {},
          problem: first.message,
        });
        continue;
      }
      const refused = planned.rows.filter((r) => r.status === "refused");
      catalogs.push({
        catalog,
        template,
        make: planned.rows.length - refused.length,
        here: items.length - fresh.length,
        refused: refused
          .slice(0, 200)
          .map((r) => ({ row: r.row, title: r.title, problems: r.problems })),
        filled: planned.filled,
      });
    }
    const registers = await this.registerTasks();
    if ("ok" in registers) return registers;
    const all = [...this.recordTasks(), ...registers].filter((t) => !this.ids.has(t.key));
    const counts: Record<string, number> = {};
    for (const task of all) {
      if (task.problem === undefined) counts[task.thing] = (counts[task.thing] ?? 0) + 1;
    }
    const matched = read.contacts.flatMap((c) => {
      const match = this.ids.has(c.key) ? undefined : this.hereAlready(c);
      return match === undefined
        ? []
        : [
            {
              row: c.row,
              name: c.name,
              recordId: match.recordId,
              title: match.title,
              by: match.by,
            },
          ];
    });
    const people = counts.agent ?? 0;
    return {
      ok: true as const,
      value: {
        templates: Object.fromEntries(
          Object.entries(templates).map(([key, template]) => [key, template.key]),
        ),
        catalogs,
        people: {
          make: people - matched.length,
          matched: matched.slice(0, 500),
          alike: sameContacts(read.contacts).slice(0, 200),
        },
        counts,
        refused: all
          .filter((t) => t.problem !== undefined)
          .slice(0, 500)
          .map(({ from, row, label, problem }) => ({ from, row, label, why: problem ?? "" })),
        columns: read.columns.filter((c) => c.goes !== "used"),
        moneyLeft: [...read.items, ...read.contacts, ...read.accessions, ...read.custody].filter(
          (x) => x.moneyLeft.length > 0,
        ).length,
        records: this.recordTasks().length,
        registers: registers.length,
        files: this.fileRows(),
      },
    };
  }

  /** The rows that name files, with their records once there are some. */
  private fileRows() {
    return this.found.read.items.flatMap((item) => {
      const names = (item.roles.files ?? "")
        .split("|")
        .map((n) => (n.split(/[\\/]/).pop() ?? "").trim())
        .filter((n) => n !== "");
      const recordId = this.madeItem(item);
      return names.length === 0
        ? []
        : [
            {
              row: item.row,
              files: [...new Set(names)],
              ...(recordId === undefined ? {} : { recordId }),
            },
          ];
    });
  }

  /** Does the stage's tasks from `after`, as many as one call may, noting each. */
  async run(importId: string, stage: Stage, after: number, limits: BatchLimits) {
    const tasks = await this.tasks(stage);
    if ("ok" in tasks) return tasks;
    const spent = budgetOf(limits);
    const refused: { from: string; row: number; label: string; why: string }[] = [];
    let made = 0;
    let here = 0;
    let at = after;
    let worked = 0;
    for (; at < tasks.length; at++) {
      const task = tasks[at];
      if (task === undefined || this.ids.has(task.key)) continue;
      if (worked >= limits.perCall || spent()) break;
      worked++;
      const done: Done =
        task.problem === undefined ? await task.run() : { ok: false, why: task.problem };
      if (!done.ok) {
        refused.push({ from: task.from, row: task.row, label: task.label, why: done.why });
        continue;
      }
      const noted = await this.service.notePastPerfectStep(this.context, importId, {
        key: task.key,
        thing: task.thing,
        targetId: done.targetId,
        made: done.made,
      });
      if (!noted.ok) return noted;
      this.ids.set(task.key, { targetId: done.targetId, made: done.made });
      if (done.made) {
        made++;
        if (done.targetId !== null) this.mine.add(done.targetId);
      } else here++;
    }
    return {
      ok: true as const,
      value: {
        made,
        here,
        refused,
        done: at,
        total: tasks.length,
        ...(at < tasks.length ? { next: at } : { files: this.fileRows() }),
      },
    };
  }
}

/** The names in a term, place or record-link value. */
function labelsIn(value: unknown): readonly string[] {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v: unknown) =>
      typeof v === "object" && v !== null && "label" in v && typeof v.label === "string"
        ? v.label
        : "",
    )
    .filter((v) => v !== "" && v !== NOT_RECORDED);
}

/** Levels, funds or campaigns by name: the key of the one here with it, or a free one made from it. */
function named(here: readonly { readonly key: string; readonly label: string }[]) {
  const keys = new Map(here.map((h) => [nameKey(h.label), h.key]));
  const taken = new Set(here.map((h) => h.key));
  const listed = new Set<string>();
  return {
    get: (label: string): string | undefined => keys.get(nameKey(label)),
    /** The key, and whether this name was asked for before. */
    keyOf(label: string): { readonly key: string; readonly listed: boolean } {
      const name = nameKey(label);
      let key = keys.get(name);
      if (key === undefined) {
        const plain = keyFrom(label);
        key = plain;
        for (let n = 2; taken.has(key); n++) key = `${plain.slice(0, 36)}_${String(n)}`;
        taken.add(key);
        keys.set(name, key);
      }
      const before = listed.has(name);
      listed.add(name);
      return { key, listed: before };
    },
  };
}

// ---------------------------------------------------------------------------
// Undo

type Undone = { readonly undone: true } | { readonly undone: false; readonly why: string };
const left = (why: string): Undone => ({ undone: false, why });
const leftBy = (result: ServiceRefusal): Undone =>
  left(result.issues.map((i) => i.message).join(" "));

/** Undoes some of an import's steps, the newest first, each through its ordinary operation. */
export async function undoPastPerfect(
  service: RecordService,
  context: ServiceContext,
  importId: string,
  limits: BatchLimits,
) {
  const opened = await service.openPastPerfectUndo(context, importId);
  if (!opened.ok) return opened;
  const steps = opened.value.filter((s) => s.made && s.undone === null).reverse();
  const spent = budgetOf(limits);
  const kept: { thing: string; key: string; targetId: string | null; why: string }[] = [];
  let undone = 0;
  let worked = 0;
  for (const step of steps) {
    if (worked >= limits.perCall || spent()) break;
    worked++;
    const result = await undoStep(service, context, step);
    const noted = await service.notePastPerfectUndone(
      context,
      importId,
      step.key,
      result.undone ? "undone" : "left",
    );
    if (!noted.ok) return noted;
    if (result.undone) undone++;
    else kept.push({ thing: step.thing, key: step.key, targetId: step.targetId, why: result.why });
  }
  return { ok: true as const, value: { undone, left: kept, remaining: steps.length - worked } };
}

/** What a register gave, without what only it sets, to save again. */
const without = <T extends object, K extends PropertyKey>(value: T, ...keys: readonly K[]) =>
  Object.fromEntries(
    Object.entries(value).filter(([key]) => !(keys as readonly PropertyKey[]).includes(key)),
  ) as Omit<T, K>;

const UNDONE_NOTE = "The PastPerfect import that made this was undone.";

async function undoStep(
  service: RecordService,
  context: ServiceContext,
  step: PastPerfectStep,
): Promise<Undone> {
  const id = step.targetId;
  const saved = (result: ServiceResult<unknown>): Undone =>
    result.ok ? { undone: true } : leftBy(result);
  switch (step.thing) {
    case "agent":
    case "record":
      return id === null
        ? left("It can't be found.")
        : undoRecord(service, context, id as RecordId);
    case "contact": {
      const there = await service.readDonorContact(context, id);
      if (!there.ok) return leftBy(there);
      if (there.value.version !== 1) return left("It was changed since, so it was kept.");
      return saved(await service.deleteDonorContact(context, id, { expectedVersion: 1 }));
    }
    case "accession": {
      const there = await service.readAccession(context, id);
      if (!there.ok) return leftBy(there);
      if (there.value.version !== 1) return left("It was changed since, so it was kept.");
      const { note } = there.value.accession;
      const rest = without(there.value.accession, "id", "organizationId", "note");
      const emptied = await service.updateAccession(
        context,
        id,
        {
          ...rest,
          records: [],
          note: `${UNDONE_NOTE}${note === undefined ? "" : `\n${note}`}`.slice(0, 4000),
        },
        { expectedVersion: 1 },
      );
      return emptied.ok
        ? left("Accessions are kept for good: it now lists no records, and its note says why.")
        : leftBy(emptied);
    }
    case "intake": {
      const there = await service.readIntake(context, id);
      if (!there.ok) return leftBy(there);
      if (there.value.version !== 1) return left("It was changed since, so it was kept.");
      const { notes } = there.value.intake;
      const rest = without(
        there.value.intake,
        "id",
        "organizationId",
        "depositor",
        "returnedOn",
        "notes",
      );
      const closed = await service.saveIntake(
        context,
        id,
        {
          ...rest,
          status: "closed",
          notes: `${UNDONE_NOTE}${notes === undefined ? "" : `\n${notes}`}`.slice(0, 2000),
        },
        { expectedVersion: 1 },
      );
      return closed.ok
        ? left("Receipts are kept for good: it is now closed, names nobody, and its notes say why.")
        : leftBy(closed);
    }
    case "level":
      return retire(
        await service.listMembershipLevels(context),
        (v) => v.level.key,
        step.key,
        async (view) => {
          const { key } = view.level;
          const rest = without(view.level, "organizationId", "key");
          return service.saveMembershipLevel(
            context,
            key,
            { ...rest, retired: true },
            { expectedVersion: view.version },
          );
        },
      );
    case "fund":
    case "campaign":
      return retire(
        await service.listGiftDesignations(context, step.thing),
        (v) => v.designation.key,
        step.key,
        async (view) => {
          const { key } = view.designation;
          const rest = without(view.designation, "organizationId", "key");
          return service.saveGiftDesignation(
            context,
            step.thing,
            key,
            { ...rest, retired: true },
            { expectedVersion: view.version },
          );
        },
      );
    case "membership": {
      const versions = await service.membershipHistory(context, id);
      if (!versions.ok) return leftBy(versions);
      const last = versions.value.at(-1);
      if (last?.version !== 1) return left("It was changed since, so it was kept.");
      const rest = without(last.membership, "id", "organizationId");
      return saved(
        await service.saveMembership(
          context,
          id,
          { ...rest, status: "cancelled", note: UNDONE_NOTE },
          { expectedVersion: 1 },
        ),
      );
    }
    case "gift": {
      const versions = await service.giftHistory(context, id);
      if (!versions.ok) return leftBy(versions);
      const last = versions.value.at(-1);
      if (last?.version !== 1) return left("It was changed since, so it was kept.");
      const rest = without(last.gift, "id", "organizationId");
      return saved(
        await service.saveGift(context, id, { ...rest, voided: true }, { expectedVersion: 1 }),
      );
    }
    case "pledge": {
      const versions = await service.pledgeHistory(context, id);
      if (!versions.ok) return leftBy(versions);
      const last = versions.value.at(-1);
      if (last?.version !== 1) return left("It was changed since, so it was kept.");
      const rest = without(last.pledge, "id", "organizationId");
      return saved(
        await service.savePledge(
          context,
          id,
          { ...rest, status: "cancelled" },
          { expectedVersion: 1 },
        ),
      );
    }
    case "exhibition": {
      const there = await service.readExhibition(context, id);
      if (!there.ok) return leftBy(there);
      if (there.value.version !== 1) return left("It was changed since, so it was kept.");
      const rest = without(there.value.exhibition, "id", "organizationId");
      return saved(
        await service.saveExhibition(
          context,
          id,
          { ...rest, status: "cancelled", objects: [] },
          { expectedVersion: 1 },
        ),
      );
    }
    case "loan": {
      const there = await service.readLoan(context, id);
      if (!there.ok) return leftBy(there);
      if (there.value.version !== 1) return left("It was changed since, so it was kept.");
      const rest = without(there.value.loan, "id", "organizationId");
      return saved(
        await service.saveLoan(
          context,
          id,
          { ...rest, status: "cancelled" },
          { expectedVersion: 1 },
        ),
      );
    }
    case "valuation":
      return left("Valuations are kept for good.");
    case "condition":
      return left("Condition checks are kept for good.");
    case "move":
      return left("Where an object has been is kept for good.");
    case "place":
      return left("Storage places are kept: rename it or use it for something else.");
    default:
      return left("The kind of ID number stays: remove it in Settings when nothing uses it.");
  }
}

async function retire<T>(
  list: ServiceResult<readonly T[]>,
  keyOf: (view: T) => string,
  stepKey: string,
  save: (view: T) => Promise<ServiceResult<unknown>>,
): Promise<Undone> {
  if (!list.ok) return leftBy(list);
  const view = list.value.find((v) => stepKey.endsWith(`:${keyOf(v)}`));
  if (view === undefined) return left("It can't be found.");
  const result = await save(view);
  return result.ok ? { undone: true } : leftBy(result);
}

/** Deletes a record the import made (to the Deleted list), unless someone changed it since. */
async function undoRecord(
  service: RecordService,
  context: ServiceContext,
  id: RecordId,
): Promise<Undone> {
  const read = await service.readRecord(context, id);
  if (!read.ok) {
    // Deleted by hand already: nothing is left of it.
    return read.issues.some((i) => i.code === "unknown_record") ? { undone: true } : leftBy(read);
  }
  if (read.value.version !== 1) return left("It was changed since, so it was kept.");
  const deleted = await service.deleteRecord(context, id, {
    expectedVersion: 1,
    // Its numbers are free again, for the same files brought in once more.
    dropNumbers: true,
    reason: UNDONE_NOTE,
  });
  return deleted.ok ? { undone: true } : leftBy(deleted);
}
