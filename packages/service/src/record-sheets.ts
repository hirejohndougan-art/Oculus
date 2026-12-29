/**
 * Printing records (S-557): a sheet, a catalogue card or a summary list of
 * one record, some records or a saved set, as a PDF (record-sheet-pdf.ts).
 * Loaded on first use.
 *
 * **Who.** Every record is read by `readRecord` as the person, and its
 * pictures by the files' own reads, so nothing prints that the person can't
 * see on the screen. A record named by its ID that they can't see refuses
 * the whole print, as a missing one does; one in a set is left out, as the
 * set's own screen leaves it out (D-353). An accession's number needs
 * `donors.view` at the record's home site.
 *
 * **Staff details** (`staffDetails`, true unless refused): the fields marked
 * staff only, where the record is kept, its accessions, an ID number of a
 * type that isn't public (D-022), and a link to a record that isn't
 * published (D-045, S-1826). False prints a copy that can be handed to a
 * visitor.
 *
 * **Bounded for shared hosting** (S-188): `MAX_SHEET_RECORDS` records, one
 * picture each, a thumbnail the server already makes. New thumbnails are
 * made for at most `PICTURE_TIME_MS`; after that only ones already made
 * print, and a sheet says its picture wasn't ready.
 *
 * STAFF ONLY.
 */
import {
  DEFAULT_STORAGE_LEVELS,
  holdsForWholeCatalog,
  indexLocations,
  indexMoves,
  isRecordId,
  issue,
  reportCellText,
  whereabouts,
  type RecordId,
} from "@oculus/core";
import { publishedAmong, readStorage, readTemplate, sql } from "@oculus/db";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import {
  MAX_SHEET_RECORDS,
  SHEET_LAYOUTS,
  recordSheetsPdf,
  type SheetFact,
  type SheetLayout,
  type SheetRecord,
} from "./record-sheet-pdf.js";
import type { RecordSetView } from "./record-sets.js";
import type { ReadRecord, ScanSummary, ServiceRefusal, ServiceResult } from "./service.js";

/** How long new thumbnails are made for one PDF. */
export const PICTURE_TIME_MS = 15_000;
/** How many of a record's images are tried for its picture. */
const MAX_TRIED = 5;

/** The screens' reads a print uses: the composed service's own. */
export interface RecordSheetReads {
  readRecord(context: never, recordId: RecordId): Promise<ServiceResult<ReadRecord>>;
  readRecordSet(context: unknown, id: unknown): Promise<ServiceResult<RecordSetView>>;
  listScansOf(
    context: never,
    recordId: RecordId,
  ): Promise<ServiceResult<{ readonly scans: readonly ScanSummary[] }>>;
  listFiles(
    context: never,
    recordId: RecordId,
  ): Promise<ServiceResult<readonly { readonly id: string; readonly mediaType: string }[]>>;
  fileThumbnail(
    context: never,
    recordId: RecordId,
    fileId: string,
    size: "medium",
    options: { readonly cacheOnly: boolean },
  ): Promise<ServiceResult<{ readonly jpeg: Uint8Array }>>;
}

export interface PrintedRecords {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Records printed. */
  readonly records: number;
  /** Records of the set left out: ones the person can't see, or past the limit. */
  readonly leftOut: number;
}

export interface RecordSheetOperations {
  /** `{ layout: "sheet" | "card" | "list", recordIds | setId, staffDetails? }`. */
  printRecords(context: unknown, input: unknown): Promise<ServiceResult<PrintedRecords>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** What the database alone knows of each record: its number, place and accessions. */
interface Around {
  readonly organizationName: string;
  readonly numbers: ReadonlyMap<string, string>;
  readonly places: ReadonlyMap<string, string>;
  readonly accessions: ReadonlyMap<string, string>;
  readonly templates: ReadonlyMap<string, readonly TemplateField[]>;
  /** The linked records a visitor may be told of. */
  readonly published: ReadonlySet<string>;
}
interface TemplateField {
  readonly key: string;
  readonly label: string;
  readonly kind: string;
  readonly visibility: string;
}

/** The record a link names, if it names one. */
function linkedId(value: unknown): RecordId | undefined {
  const id =
    typeof value === "object" && value !== null
      ? (value as { readonly recordId?: unknown }).recordId
      : undefined;
  return isRecordId(id) ? id : undefined;
}

/** A field's own value, else the one it has from the record above. */
function valueOf(read: ReadRecord, key: string): unknown {
  const values = read.record.fields as Readonly<Record<string, unknown>>;
  return Object.hasOwn(values, key)
    ? values[key]
    : read.inherited.find((i) => i.key === key)?.value;
}

export function recordSheetOperations(
  run: Runner,
  reads: () => RecordSheetReads,
  clock: () => Date = () => new Date(),
): RecordSheetOperations {
  /** Read only for records `readRecord` already gave this person. */
  function around(context: unknown, found: readonly ReadRecord[], staff: boolean) {
    const records = found.map((f) => f.record);
    return run("printRecords", context, async (tx, who): Promise<ServiceResult<Around>> => {
      const org = who.organizationId;
      const access = await readAccess(tx, org, who.actor);
      if (!access.ok) return access;
      const ids = records.map((r) => r.id);
      const [name] = await tx.rows<{ name: string }>(
        sql`SELECT name FROM public.organizations WHERE id = ${org}::uuid`,
      );
      const numbers = await tx.rows<{ id: string; value: string }>(sql`
        SELECT i.record_id::text AS id, i.value
        FROM public.record_identifiers i
        JOIN public.identifier_types t
          ON t.organization_id = i.organization_id AND t.key = i.type_key
        WHERE i.organization_id = ${org}::uuid AND i.record_id = ANY (${ids}::uuid[])
          AND i.is_primary
          AND (${staff}::boolean OR t.definition ->> 'public' = 'true')`);
      const templates = new Map<string, readonly TemplateField[]>();
      for (const key of new Set(records.map((r) => r.templateKey))) {
        const template = await readTemplate(tx, org, key);
        templates.set(key, template?.ok === true ? template.value.template.fields : []);
      }
      const linked = new Set<RecordId>();
      for (const read of staff ? [] : found) {
        for (const f of templates.get(read.record.templateKey) ?? []) {
          if (f.kind !== "record_link" || f.visibility !== "public") continue;
          for (const v of [valueOf(read, f.key)].flat()) {
            const id = linkedId(v);
            if (id !== undefined) linked.add(id);
          }
        }
      }
      const published = new Set<string>(await publishedAmong(tx, org, [...linked]));
      const places = new Map<string, string>();
      const accessions = new Map<string, string>();
      if (staff) {
        const stored = await readStorage(tx, org);
        const index = indexLocations(
          stored.levels?.definition ?? { organizationId: org, levels: [...DEFAULT_STORAGE_LEVELS] },
          stored.locations.map((l) => l.definition),
          stored.profiles.map((p) => p.definition),
        );
        const log = index.ok ? indexMoves(index.value, stored.moves) : undefined;
        if (log?.ok === true) {
          for (const id of ids) {
            const where = whereabouts(log.value, id);
            if (!where.ok || where.value === null) continue;
            const now = where.value;
            // Where it is now; outside is only said to be so: that address is a person's.
            const place =
              now.current.kind === "external"
                ? "Away from the building"
                : [now.currentLabel, now.position ?? ""].filter((x) => x !== "").join(" · ");
            places.set(id, place);
          }
        }
        const mayName = records
          .filter(
            (r) =>
              access.value.systemManager ||
              (r.siteId !== undefined &&
                holdsForWholeCatalog(access.value, "donors.view", r.siteId)),
          )
          .map((r) => r.id);
        for (const row of await tx.rows<{ id: string; numbers: string }>(sql`
          SELECT ar.record_id::text AS id,
            string_agg(a.definition -> 'number' ->> 'value', '; '
                       ORDER BY a.definition ->> 'receivedOn', a.id) AS numbers
          FROM public.accession_records ar
          JOIN public.accessions a
            ON a.organization_id = ar.organization_id AND a.id = ar.accession_id
          WHERE ar.organization_id = ${org}::uuid AND ar.record_id = ANY (${mayName}::uuid[])
          GROUP BY ar.record_id`)) {
          accessions.set(row.id, row.numbers);
        }
      }
      return {
        ok: true,
        value: {
          organizationName: name?.name ?? "",
          numbers: new Map(numbers.map((n) => [n.id, n.value])),
          places,
          accessions,
          templates,
          published,
        },
      };
    });
  }

  function factsOf(
    read: ReadRecord,
    fields: readonly TemplateField[],
    staff: boolean,
    published: ReadonlySet<string>,
  ): readonly SheetFact[] {
    const out: SheetFact[] = [];
    for (const f of fields) {
      if (f.visibility !== "public" && !staff) continue;
      const value = valueOf(read, f.key);
      const text = reportCellText(
        f as Parameters<typeof reportCellText>[0],
        staff || f.kind !== "record_link"
          ? value
          : [value].flat().filter((v) => published.has(linkedId(v) ?? "")),
      );
      if (text !== "") out.push({ label: f.label, text });
    }
    return out;
  }

  /** The record's main picture: its own file, or the first scan of it that has one. */
  async function pictureOf(
    context: unknown,
    record: ReadRecord["record"],
    cacheOnly: () => boolean,
  ): Promise<{ readonly jpeg?: Uint8Array; readonly late: boolean }> {
    const from = reads();
    const ctx = context as never;
    let assets: readonly RecordId[] = [record.id];
    if (record.kind !== "digital_asset") {
      const scans = await from.listScansOf(ctx, record.id);
      if (!scans.ok) return { late: false };
      assets = scans.value.scans
        .filter((s) => s.mediaType?.startsWith("image/") === true)
        .slice(0, MAX_TRIED)
        .map((s) => s.id);
    }
    let late = false;
    for (const asset of assets) {
      const files = await from.listFiles(ctx, asset);
      if (!files.ok) continue;
      const file = files.value.find((f) => f.mediaType.startsWith("image/"));
      if (file === undefined) continue;
      const made = await from.fileThumbnail(ctx, asset, file.id, "medium", {
        cacheOnly: cacheOnly(),
      });
      if (made.ok) return { jpeg: made.value.jpeg, late: false };
      if (made.issues.some((i) => i.code === "not_cached" || i.code === "busy")) late = true;
    }
    return { late };
  }

  return {
    async printRecords(context, input) {
      if (!hasOnly(input, ["layout", "recordIds", "setId", "staffDetails"])) {
        return refusal(
          [],
          "invalid_request",
          "Printing is given as layout, recordIds or setId, and staffDetails.",
        );
      }
      const layout = own(input, "layout");
      if (!(SHEET_LAYOUTS as readonly unknown[]).includes(layout)) {
        return refusal(["layout"], "invalid_choice", "Print a sheet, a card or a list.");
      }
      const staff = own(input, "staffDetails") ?? true;
      if (typeof staff !== "boolean") {
        return refusal(["staffDetails"], "invalid_choice", "staffDetails is true or false.");
      }
      const recordIds = own(input, "recordIds");
      const setId = own(input, "setId");
      let ids: readonly string[];
      let title: string | undefined;
      let leftOut = 0;
      if (setId !== undefined && recordIds === undefined) {
        const set = await reads().readRecordSet(context, setId);
        if (!set.ok) return set;
        const all = set.value.records.map((r) => r.id);
        ids = all.slice(0, MAX_SHEET_RECORDS);
        leftOut = set.value.hidden + (all.length - ids.length);
        title = set.value.name;
      } else if (
        setId === undefined &&
        Array.isArray(recordIds) &&
        recordIds.length >= 1 &&
        recordIds.length <= MAX_SHEET_RECORDS &&
        new Set(recordIds).size === recordIds.length &&
        recordIds.every((id) => isRecordId(id))
      ) {
        ids = recordIds;
      } else {
        return refusal(
          ["recordIds"],
          "invalid_list",
          `Give a set, or 1 to ${String(MAX_SHEET_RECORDS)} different records.`,
        );
      }
      const found: ReadRecord[] = [];
      for (const id of ids) {
        const read = await reads().readRecord(context as never, id as RecordId);
        if (read.ok) found.push(read.value);
        else if (setId === undefined) return read;
        else leftOut += 1;
      }
      if (found.length === 0) {
        return refusal(["setId"], "nothing_to_print", "This set has no records you can print.");
      }
      const known = await around(context, found, staff);
      if (!known.ok) return known;
      const until = clock().getTime() + PICTURE_TIME_MS;
      const records: SheetRecord[] = [];
      for (const read of found) {
        const { record } = read;
        const picture = await pictureOf(context, record, () => clock().getTime() >= until);
        records.push({
          title: record.title,
          number: known.value.numbers.get(record.id) ?? "",
          place: known.value.places.get(record.id) ?? "",
          accession: known.value.accessions.get(record.id) ?? "",
          facts: factsOf(
            read,
            known.value.templates.get(record.templateKey) ?? [],
            staff,
            known.value.published,
          ),
          ...(picture.jpeg === undefined
            ? { pictureLate: picture.late }
            : { picture: picture.jpeg }),
        });
      }
      const made = await recordSheetsPdf({
        layout: layout as SheetLayout,
        organizationName: known.value.organizationName,
        title: title ?? records[0]?.title ?? "",
        records,
        leftOut,
        madeAt: clock(),
      });
      return {
        ok: true,
        value: Object.freeze({
          pdf: made.pdf,
          pages: made.pages,
          records: records.length,
          leftOut,
        }),
      };
    },
  };
}
