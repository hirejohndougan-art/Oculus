/**
 * Records copied from Omeka S by hand before the import (S-1005, D-992).
 *
 * The import knows its own records by their `omeka_id`. A record copied by
 * hand has only a line in its staff notes ("Copied from Omeka S item #979"),
 * so a full import would add the item again. This reads that line. It only
 * ever makes a **likely** match: a note can also name the item something was
 * once filed with, so a person confirms each one, and nothing is matched by
 * itself.
 *
 * Pure. Never throws.
 */

/** What an Omeka resource named in a note is. */
export type OmekaCopyKind = "item" | "item_set" | "media";

export interface OmekaCopyMention {
  readonly kind: OmekaCopyKind;
  readonly omekaId: number;
}

/** The most mentions read of one record's notes. */
const MAX_MENTIONS = 20;

// "from Omeka S item #979", "from Omeka (item 979)", "from Omeka S media number 12".
// Bounded gaps, so a long note is read once.
const MENTION =
  /\bfrom\s{1,4}(?:the\s{1,4}|our\s{1,4})?(?:old\s{1,4})?omeka(?:[\s-]?s)?[\s(,:]{1,4}(item[\s-]set|item|media)s?\s{0,4}(?:(?:id|number|no\.?)\s{0,4})?[:#]{0,2}\s{0,4}(\d{1,10})(?![\d.]*\d)/giu;

/** The Omeka resources these notes say the record was copied from, each once. */
export function omekaCopyMentions(notes: readonly string[]): readonly OmekaCopyMention[] {
  const out = new Map<string, OmekaCopyMention>();
  for (const text of notes) {
    for (const [, word = "", digits = ""] of text.matchAll(MENTION)) {
      const omekaId = Number(digits);
      if (!Number.isSafeInteger(omekaId) || omekaId < 1) continue;
      const kind: OmekaCopyKind = /set/iu.test(word)
        ? "item_set"
        : /media/iu.test(word)
          ? "media"
          : "item";
      out.set(`${kind}:${String(omekaId)}`, Object.freeze({ kind, omekaId }));
      if (out.size === MAX_MENTIONS) return [...out.values()];
    }
  }
  return [...out.values()];
}

/** A person's answer: this record is that Omeka item (or item set), or it isn't. */
export interface OmekaCopyAnswer {
  readonly omekaId: number;
  readonly recordId: string;
  readonly same: boolean;
}

/** The most answers kept (an item may have a few likely records). */
export const MAX_OMEKA_COPY_ANSWERS = 100_000;

const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Answers as sent or kept, checked; undefined when any of them isn't one. */
export function readOmekaCopyAnswers(value: unknown): readonly OmekaCopyAnswer[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_OMEKA_COPY_ANSWERS) return undefined;
  const out: OmekaCopyAnswer[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== "object" || entry === null) return undefined;
    const { omekaId, recordId, same } = entry as Readonly<Record<string, unknown>>;
    if (
      typeof omekaId !== "number" ||
      !Number.isSafeInteger(omekaId) ||
      omekaId < 1 ||
      typeof recordId !== "string" ||
      !RECORD_ID.test(recordId) ||
      typeof same !== "boolean"
    ) {
      return undefined;
    }
    out.push(Object.freeze({ omekaId, recordId, same }));
  }
  return out;
}

/**
 * `kept` with `given` in place of the answers on the same item and record.
 * `twice` when an item would then be two records, or a record two items.
 */
export function withOmekaCopyAnswers(
  kept: readonly OmekaCopyAnswer[],
  given: readonly OmekaCopyAnswer[],
):
  | { readonly ok: true; readonly answers: readonly OmekaCopyAnswer[] }
  | { readonly ok: false; readonly code: "twice" | "too_many" } {
  const all = new Map<string, OmekaCopyAnswer>();
  for (const a of [...kept, ...given]) all.set(`${String(a.omekaId)}:${a.recordId}`, a);
  if (all.size > MAX_OMEKA_COPY_ANSWERS) return { ok: false, code: "too_many" };
  const items = new Set<number>();
  const records = new Set<string>();
  for (const a of all.values()) {
    if (!a.same) continue;
    if (items.has(a.omekaId) || records.has(a.recordId)) return { ok: false, code: "twice" };
    items.add(a.omekaId);
    records.add(a.recordId);
  }
  return { ok: true, answers: [...all.values()] };
}

/** A record found by its notes, as `omekaCopiesOf` needs it. */
export interface OmekaCopyRecord {
  readonly recordId: string;
  readonly title: string;
  readonly kind: string;
  readonly siteId: string | null;
  readonly mentions: readonly OmekaCopyMention[];
  /** Its own files and its scans', with each file's scan and the media its notes name. */
  readonly files: readonly {
    readonly assetId: string;
    readonly fileId: string;
    readonly sha256: string;
    readonly mediaIds: readonly number[];
  }[];
}

/** What the plan would make of an Omeka item or item set. */
export interface OmekaCopyPlanned {
  readonly omekaId: number;
  readonly kind: "item" | "item_set";
  readonly title: string;
  readonly media: readonly { readonly omekaId: number; readonly sha256: string }[];
}

/** One likely match, for a person to confirm. */
export interface OmekaLikelyCopy {
  readonly omekaId: number;
  readonly kind: "item" | "item_set";
  readonly title: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly siteId: string | null;
  /** The person's answer; null when nobody has said. */
  readonly same: boolean | null;
  /** The item's files the record has already, and those it doesn't: they would be added to it. */
  readonly filesHere: number;
  readonly filesNew: number;
}

/** A record the import leaves as it is, by Omeka ID: the confirmed ones and their files' scans. */
export type OmekaKnownRecords = ReadonlyMap<
  number,
  { readonly recordId: string; readonly fileId?: string }
>;

const KINDS: Readonly<Record<OmekaCopyPlanned["kind"], ReadonlySet<string>>> = {
  item: new Set(["object", "archival_unit"]),
  item_set: new Set(["archival_unit"]),
};

/**
 * The likely matches between what the plan would make and the records whose
 * notes name an Omeka item, with the answers so far, and what the answers
 * make known. An item the import already made itself (`imported`) has none.
 * A confirmed record counts while it exists, whatever its notes say now.
 */
export function omekaCopiesOf(
  planned: readonly OmekaCopyPlanned[],
  records: readonly OmekaCopyRecord[],
  imported: ReadonlySet<number>,
  answers: readonly OmekaCopyAnswer[],
): { readonly likely: readonly OmekaLikelyCopy[]; readonly known: OmekaKnownRecords } {
  const byId = new Map(records.map((r) => [r.recordId, r] as const));
  const named = new Map<string, OmekaCopyRecord[]>();
  for (const r of records) {
    for (const m of r.mentions) {
      const key = `${m.kind}:${String(m.omekaId)}`;
      named.set(key, [...(named.get(key) ?? []), r]);
    }
  }
  const answered = new Map<number, OmekaCopyAnswer[]>();
  for (const a of answers) answered.set(a.omekaId, [...(answered.get(a.omekaId) ?? []), a]);

  const likely: OmekaLikelyCopy[] = [];
  const known = new Map<number, { recordId: string; fileId?: string }>();
  for (const p of planned) {
    if (imported.has(p.omekaId)) continue;
    const said = answered.get(p.omekaId) ?? [];
    const yes = said.find((a) => a.same && byId.has(a.recordId));
    const found = new Map<string, OmekaCopyRecord>();
    for (const r of named.get(`${p.kind}:${String(p.omekaId)}`) ?? []) {
      if (KINDS[p.kind].has(r.kind)) found.set(r.recordId, r);
    }
    const chosen = yes === undefined ? undefined : byId.get(yes.recordId);
    if (chosen !== undefined) found.set(chosen.recordId, chosen);
    for (const r of found.values()) {
      const same = said.find((a) => a.recordId === r.recordId)?.same;
      let here = 0;
      for (const m of p.media) {
        const file = r.files.find((f) => f.sha256 === m.sha256 || f.mediaIds.includes(m.omekaId));
        if (file === undefined) continue;
        here += 1;
        if (r === chosen) known.set(m.omekaId, { recordId: file.assetId, fileId: file.fileId });
      }
      likely.push(
        Object.freeze({
          omekaId: p.omekaId,
          kind: p.kind,
          title: p.title,
          recordId: r.recordId,
          recordTitle: r.title,
          siteId: r.siteId,
          // Once one record is the item, the others aren't.
          same: same ?? (chosen === undefined ? null : false),
          filesHere: here,
          filesNew: p.media.length - here,
        }),
      );
    }
    if (chosen !== undefined) known.set(p.omekaId, { recordId: chosen.recordId });
  }
  return { likely: Object.freeze(likely), known };
}
