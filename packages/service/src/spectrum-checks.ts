/**
 * What is due a second look, and what an object is already booked for
 * (S-634, D-694). Loaded on first use.
 *
 * **Due (`careDue`).** Treatments whose day to look at the object again is
 * near or past, for people who may view the object; and objects whose
 * current valuation says to value them again by then, only for the sites
 * where the person holds Finances (`null` when they hold it nowhere).
 * Amounts are never in the list.
 *
 * **Booked (`recordBookings`).** One check across everything that takes an
 * object away or puts it to use: uses of the collection (asked for or
 * booked), exhibitions (planned or installed), loans out (asked for or
 * agreed, less what is back or never went) and the reading room (asked for
 * or out now). It is a warning, never a refusal: a museum may show one
 * object twice in one building, and staff know best. A loan out still not
 * back after its last day counts until it is back. Loans in aren't
 * bookings: they are why the object is here.
 *
 * Only records the person may view are looked at; another is left out as if
 * it had no bookings. A booking the person may not read is still counted,
 * with its kind and days but not its number, title or ID, so nobody books an
 * object twice unawares; a reading-room request never says who asked.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  displayDays,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  validateExhibition,
  validateLoan,
  type Access,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import { sql, type Queryable } from "@oculus/db";
import {
  MAX_CARE_DUE,
  readCheckoutBookings,
  readExhibitionBookings,
  readLoanBookings,
  readRecordSites,
  readRevaluationsDue,
  readTreatmentRecalls,
  readUseBookings,
  recordTitles,
} from "@oculus/db/on-demand";
import { holdsDonorPermission } from "./accessions.js";
import { RecordAccess, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One treatment due a second look. */
export interface RecallDue {
  readonly treatmentId: string;
  readonly recordId: string;
  /** The record's home site, to open it on. */
  readonly siteId: string | null;
  readonly title: string;
  readonly status: string;
  readonly recallOn: string;
  /** Whether that day has come. */
  readonly past: boolean;
}

/** One object due a new valuation. Never the amount. */
export interface RevaluationDue {
  readonly recordId: string;
  readonly siteId: string | null;
  readonly title: string;
  readonly valuedOn: string;
  readonly revalueOn: string;
  readonly past: boolean;
}

export interface CareDue {
  readonly today: string;
  readonly treatments: readonly RecallDue[];
  /** Null for people who hold Finances nowhere. */
  readonly valuations: readonly RevaluationDue[] | null;
  /** More were due than one list reads. */
  readonly more: boolean;
}

export const BOOKING_KINDS = ["use", "exhibition", "loan", "reading_room"] as const;
export type BookingKind = (typeof BOOKING_KINDS)[number];

/** One thing an object is booked for. */
export interface RecordBooking {
  readonly recordId: string;
  readonly kind: BookingKind;
  /** Null while its first day isn't known: on show until a day, with no opening day yet. */
  readonly from: string | null;
  /** Null while it has no known end: not back yet, or on show with no closing day. */
  readonly until: string | null;
  /** The kind of use, for a use of the collection. */
  readonly useKind?: string;
  /** What it is, for people who may read it. */
  readonly detail: {
    readonly id: string;
    readonly number?: string;
    readonly title?: string;
  } | null;
}

export interface SpectrumCheckOperations {
  /** What is due a second look within `withinDays` (0 to 366) of today, or already past. */
  careDue(context: unknown, withinDays: unknown): Promise<ServiceResult<CareDue>>;
  /**
   * What `recordIds` (1 to 100) are booked for on any day from `from` to
   * `to` (both `YYYY-MM-DD`), leaving out the booking `except` (`{ kind, id }`:
   * the one being changed). By day, then record.
   */
  recordBookings(
    context: unknown,
    query: unknown,
  ): Promise<ServiceResult<readonly RecordBooking[]>>;
}

/** The most records one check looks at. */
export const MAX_BOOKING_RECORDS = 100;
const MAX_DAYS_AHEAD = 366;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY.test(value) || value < "1000") return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function daysAfter(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function holdsAt(
  access: Access,
  permission: "records.view" | "finances.view",
  siteId: string | null,
): boolean {
  return (
    access.systemManager ||
    (siteId !== null && holdsForWholeCatalog(access, permission, siteId as SiteId))
  );
}

export function spectrumCheckOperations(run: SiteRunner): SpectrumCheckOperations {
  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  /**
   * Whether the person may read something that names all of `ids`, as loans
   * and exhibitions are read (D-118): `records.view` for the whole catalog of
   * every one's site. The records of all of `named` are asked about at once,
   * as an exhibition alone may name a thousand (S-1974).
   */
  async function readsWhole(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    named: readonly (readonly string[])[],
  ): Promise<readonly boolean[]> {
    if (access.systemManager) return named.map(() => true);
    const sites = await readRecordSites(tx, org, [...new Set(named.flat())]);
    return named.map((ids) =>
      ids.every((id) => holdsAt(access, "records.view", sites.get(id)?.siteId ?? null)),
    );
  }

  return {
    careDue(context, withinDays) {
      return run("careDue", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (
          typeof withinDays !== "number" ||
          !Number.isInteger(withinDays) ||
          withinDays < 0 ||
          withinDays > MAX_DAYS_AHEAD
        ) {
          return refusal(["withinDays"], "invalid_days", "Give a number of days, 0 to 366.");
        }
        const checker = new RecordAccess(tx, org, access.value, "read");
        const day = await today(tx, org);
        const by = daysAfter(day, withinDays);
        const recalls = await readTreatmentRecalls(tx, org, by);
        const near = recalls.slice(0, MAX_CARE_DUE);
        const visible = await checker.allowedAmongUnlocked(
          [...new Set(near.map((r) => r.recordId as RecordId))],
          [],
        );
        const homes = await readRecordSites(tx, org, [...visible]);
        const seen = near
          .filter((r) => visible.has(r.recordId as RecordId))
          .map((r) => ({ ...r, siteId: homes.get(r.recordId)?.siteId ?? null }));
        const mayMoney = holdsDonorPermission(access.value, "finances.view");
        const values = mayMoney ? await readRevaluationsDue(tx, org, by) : [];
        const valued = values
          .slice(0, MAX_CARE_DUE)
          .filter((v) => holdsAt(access.value, "finances.view", v.siteId));
        const titles = await recordTitles(
          tx,
          org,
          [...seen, ...valued].map((x) => x.recordId as RecordId),
        );
        return {
          ok: true,
          value: Object.freeze({
            today: day,
            treatments: Object.freeze(
              seen.map((r) =>
                Object.freeze({
                  treatmentId: r.treatmentId,
                  recordId: r.recordId,
                  siteId: r.siteId,
                  title: titles.get(r.recordId) ?? "",
                  status: r.status,
                  recallOn: r.recallOn,
                  past: r.recallOn <= day,
                }),
              ),
            ),
            valuations: mayMoney
              ? Object.freeze(
                  valued.map((v) =>
                    Object.freeze({
                      recordId: v.recordId,
                      siteId: v.siteId,
                      title: titles.get(v.recordId) ?? "",
                      valuedOn: v.valuedOn,
                      revalueOn: v.revalueOn,
                      past: v.revalueOn <= day,
                    }),
                  ),
                )
              : null,
            more: recalls.length > MAX_CARE_DUE || values.length > MAX_CARE_DUE,
          }),
        };
      });
    },

    recordBookings(context, query) {
      return run("recordBookings", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!hasOnly(query, ["recordIds", "from", "to", "except"])) {
          return refusal(
            ["query"],
            "invalid_query",
            "Give recordIds, from and to, and except for the booking being changed.",
          );
        }
        const asked = own(query, "recordIds");
        const from = own(query, "from");
        const to = own(query, "to");
        const except = own(query, "except");
        if (
          !Array.isArray(asked) ||
          asked.length < 1 ||
          asked.length > MAX_BOOKING_RECORDS ||
          !asked.every((id) => isRecordId(id))
        ) {
          return refusal(
            ["recordIds"],
            "invalid_ids",
            `Give 1 to ${String(MAX_BOOKING_RECORDS)} record IDs.`,
          );
        }
        if (!isDay(from) || !isDay(to) || to < from) {
          return refusal(["from"], "invalid_dates", "Give a first and a last day, YYYY-MM-DD.");
        }
        const exceptKind = except === undefined ? undefined : own(except, "kind");
        const exceptId = except === undefined ? undefined : own(except, "id");
        if (
          except !== undefined &&
          (!hasOnly(except, ["kind", "id"]) ||
            !(BOOKING_KINDS as readonly unknown[]).includes(exceptKind) ||
            !isRecordId(exceptId))
        ) {
          return refusal(["except"], "invalid_except", "The booking to leave out is { kind, id }.");
        }
        const left = (kind: BookingKind, id: string): boolean =>
          exceptKind === kind && exceptId === id;

        const checker = new RecordAccess(tx, org, access.value, "read");
        const visible = await checker.allowedAmongUnlocked([...new Set(asked)], []);
        const ids = [...visible];
        if (ids.length === 0) return { ok: true, value: Object.freeze([]) };
        const wanted = new Set<string>(ids);
        const day = await today(tx, org);
        const out: RecordBooking[] = [];
        /** Adds a booking when its days meet the days asked about. */
        const add = (b: RecordBooking): void => {
          if ((b.from === null || b.from <= to) && (b.until === null || b.until >= from))
            out.push(Object.freeze(b));
        };

        for (const u of await readUseBookings(tx, org, ids, from, to)) {
          if (left("use", u.id)) continue;
          const reads = holdsAt(access.value, "records.view", u.siteId);
          for (const recordId of u.objects) {
            if (!wanted.has(recordId)) continue;
            add({
              recordId,
              kind: "use",
              from: u.usedOn,
              until: u.usedOn,
              ...(reads ? { useKind: u.kind } : {}),
              detail: reads ? { id: u.id } : null,
            });
          }
        }
        const shows = (await readExhibitionBookings(tx, org, ids)).flatMap((definition) => {
          const valid = validateExhibition(definition);
          return valid.ok && !left("exhibition", valid.value.id) ? [valid.value] : [];
        });
        const readsShow = await readsWhole(
          tx,
          org,
          access.value,
          shows.map((e) => [...e.objects.map((o) => o.recordId), ...e.curatorIds]),
        );
        for (const [i, e] of shows.entries()) {
          const reads = readsShow[i] === true;
          for (const o of e.objects) {
            if (!wanted.has(o.recordId)) continue;
            const dated =
              o.onDisplayFrom ?? o.onDisplayUntil ?? e.opensOn ?? e.closesOn ?? undefined;
            // With no day at all there is nothing to compare (as exhibitions' own warning).
            if (dated === undefined) continue;
            const days = displayDays(e, o);
            add({
              recordId: o.recordId,
              kind: "exhibition",
              from: days.from === "0000-01-01" ? null : days.from,
              until: days.until === "9999-12-31" ? null : days.until,
              detail: reads ? { id: e.id, number: e.number, title: e.title } : null,
            });
          }
        }
        const loans = (await readLoanBookings(tx, org, ids)).flatMap((definition) => {
          // Read back as stored: a far-future "now" only skips the date checks.
          const valid = validateLoan(definition, new Date("9999-01-01T00:00:00Z"));
          return valid.ok && valid.value.direction === "out" && !left("loan", valid.value.id)
            ? [valid.value]
            : [];
        });
        const readsLoan = await readsWhole(
          tx,
          org,
          access.value,
          loans.map((l) => [l.agentId, ...l.items.map((i) => i.recordId)]),
        );
        for (const [i, loan] of loans.entries()) {
          const reads = readsLoan[i] === true;
          for (const item of loan.items) {
            if (!wanted.has(item.recordId)) continue;
            if (item.notSent === true || item.returnMoveId !== undefined) continue;
            const late = item.loanOutMoveId !== undefined && loan.endOn < day;
            add({
              recordId: item.recordId,
              kind: "loan",
              from: loan.beginOn,
              until: late ? null : loan.endOn,
              detail: reads ? { id: loan.id, number: loan.number } : null,
            });
          }
        }
        // A reading-room request is for now: it meets only days that reach today.
        for (const c of await readCheckoutBookings(tx, org, ids)) {
          if (left("reading_room", c.id)) continue;
          add({
            recordId: c.recordId,
            kind: "reading_room",
            from: c.since,
            until: c.since > day ? c.since : day,
            detail: null,
          });
        }
        // One with no known first day comes before the rest.
        const since = (b: RecordBooking) => b.from ?? "";
        out.sort((a, b) =>
          since(a) === since(b)
            ? a.recordId < b.recordId
              ? -1
              : a.recordId > b.recordId
                ? 1
                : 0
            : since(a) < since(b)
              ? -1
              : 1,
        );
        return { ok: true, value: Object.freeze(out) };
      });
    },
  };
}
