/**
 * A loan's papers and reminders through the service (S-472, D-690): the loan
 * agreement printed from the organization's own wording, the loans due back
 * soon, and the emails that remind staff of them. Loaded on first use.
 *
 * **Who.** The wording is read by anyone who may edit records of a whole
 * site (they lend and borrow) and changed by anyone who may publish them:
 * it is what the organization agrees to. A filled agreement names the lender
 * or borrower and the value, so it takes `records.edit` on every record the
 * loan names, like the loan itself (D-196); a loan the person may only view
 * is `not_permitted`, any other answers like a missing one. The list of
 * loans due shows each loan the person may view, never who lent or borrowed.
 * A reminder goes to the staff who may edit every record a loan names, and
 * says only its number, which way it went, its end day and how many items
 * are still owed.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isLoanId,
  issue,
  loanById,
  loanList,
  loanState,
  newRecordId,
  type Access,
  type Loan,
  type OrganizationId,
  type RecordId,
  type RolePermission,
} from "@oculus/core";
import {
  LOAN_AGREEMENT_BLANKS,
  LOAN_AGREEMENT_STARTERS,
  fillLoanAgreement,
  isAgreementDirection,
  validateLoanAgreementWording,
  type AgreementDirection,
} from "@oculus/core/loan-agreements";
import { listMembers, loadAccess, sql, type Queryable } from "@oculus/db";
import {
  MAX_REMINDER_LOANS,
  insertAgreementWording,
  insertLoanReminderBatch,
  lastLoanReminders,
  readAgreementWordings,
  recordTitles,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import { own, type Runner } from "./admin.js";
import { readLoanBook, type StoredLoanBook } from "./loans.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The organization's wording for one direction, or the starter (version 0). */
export interface AgreementWording {
  readonly direction: AgreementDirection;
  /** Pass it as `expectedVersion` when saving; 0 while the starter is used. */
  readonly version: number;
  readonly body: string;
  readonly savedBy?: string;
  readonly savedAt?: string;
}

export interface AgreementWordings {
  readonly wordings: readonly AgreementWording[];
  readonly blanks: readonly { readonly key: string; readonly means: string }[];
  readonly mayChange: boolean;
}

/** One loan's agreement, filled in, ready to print. */
export interface FilledAgreement {
  readonly loanId: string;
  readonly number: string;
  readonly direction: AgreementDirection;
  readonly organizationName: string;
  readonly otherParty: string;
  /** The wording's version it was filled from; 0 for the starter. */
  readonly wordingVersion: number;
  readonly paragraphs: readonly string[];
  readonly items: readonly {
    readonly recordId: string;
    readonly title: string;
    /** Loan in: the lender's own number for it (S-474). */
    readonly lenderNumber?: string;
  }[];
}

/** An agreed loan with something still owed, ending soon or already past its end. */
export interface LoanDue {
  readonly loanId: string;
  readonly number: string;
  readonly direction: AgreementDirection;
  readonly purpose?: string;
  readonly endOn: string;
  readonly overdue: boolean;
  /** How many of its items aren't settled. */
  readonly owed: number;
  /** When staff were last reminded of it. */
  readonly remindedAt?: string;
}

/** One loan in a reminder: never who lent or borrowed, its value or its items' names. */
export interface LoanReminderLine {
  readonly loanId: string;
  readonly number: string;
  readonly direction: AgreementDirection;
  readonly endOn: string;
  readonly owed: number;
}

export type LoanReminderSkip = "not_found" | "not_due" | "recently_reminded" | "no_recipient";

export interface LoanReminderPlan {
  readonly organizationName: string;
  readonly recipients: readonly {
    readonly email: string;
    readonly loans: readonly LoanReminderLine[];
  }[];
  readonly skipped: readonly { readonly loanId: string; readonly why: LoanReminderSkip }[];
}

export interface LoanPaperOperations {
  loanAgreementWordings(context: unknown): Promise<ServiceResult<AgreementWordings>>;
  /** A new version of the wording for loans `direction`. */
  saveLoanAgreementWording(
    context: unknown,
    direction: unknown,
    body: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<AgreementWording>>;
  loanAgreement(context: unknown, loanId: unknown): Promise<ServiceResult<FilledAgreement>>;
  /** Agreed loans with something owed that end within `withinDays` (0 to 366), or have ended. */
  loansDue(context: unknown, withinDays: unknown): Promise<ServiceResult<readonly LoanDue[]>>;
  /**
   * Who reminders for `loanIds` (1 to 100, each once) go to now, and which
   * are left out and why. Only loans the person may change, due within 366
   * days or overdue, and not reminded in the last 7 days.
   */
  loanReminderPlan(context: unknown, loanIds: unknown): Promise<ServiceResult<LoanReminderPlan>>;
  /** Records that reminders for `loanIds` went to `recipients` people. */
  recordLoanReminders(
    context: unknown,
    loanIds: unknown,
    recipients: unknown,
  ): Promise<ServiceResult<true>>;
}

/** A loan is reminded again only this many days after its last reminder (as D-469). */
const REMIND_AGAIN_DAYS = 7;
const MAX_DAYS_AHEAD = 366;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_LOAN = (): ServiceRefusal =>
  refusal(["loanId"], "unknown_loan", "There is no such loan.");
const UNREADABLE = (): ServiceRefusal =>
  refusal(["loans"], "unreadable_loans", "The stored loans can't be read now.");
const BAD_LIST = (): ServiceRefusal =>
  refusal(
    ["loanIds"],
    "invalid_loans",
    `Give 1 to ${String(MAX_REMINDER_LOANS)} different loan IDs.`,
  );

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

/** `day` moved on by `days`, as a day. */
function daysAfter(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "June 1, 2026". */
function longDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function loanIdsOf(input: unknown): string[] | undefined {
  if (
    !Array.isArray(input) ||
    input.length < 1 ||
    input.length > MAX_REMINDER_LOANS ||
    !input.every((l) => isLoanId(l)) ||
    new Set(input).size !== input.length
  ) {
    return undefined;
  }
  return [...(input as string[])];
}

export function loanPaperOperations(run: Runner): LoanPaperOperations {
  /** Each transaction's record places, read once (S-1790). */
  const places = recordPlaces();
  const recordsOf = (loan: Loan): readonly RecordId[] => [
    loan.agentId,
    ...loan.items.map((i) => i.recordId),
  ];

  /** The home sites of every record the loan names; null for one with none. */
  async function sitesOf(
    tx: Queryable,
    org: OrganizationId,
    loan: Loan,
  ): Promise<ReadonlySet<string | null>> {
    const named = recordsOf(loan);
    await places.load(tx, org, named);
    const sites = new Set<string | null>();
    for (const id of named) sites.add((await places.of(tx, org, id))?.siteId ?? null);
    return sites;
  }

  function holdsOn(
    access: Access,
    sites: ReadonlySet<string | null>,
    permission: "records.view" | "records.edit",
  ): boolean {
    if (access.systemManager) return true;
    return [...sites].every(
      (s) => s !== null && holdsForWholeCatalog(access, permission, s as never),
    );
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  async function organizationName(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ name: string }>(
      sql`SELECT name FROM public.organizations WHERE id = ${org}::uuid`,
    );
    return row?.name ?? "";
  }

  async function wordings(
    tx: Queryable,
    org: OrganizationId,
  ): Promise<Record<AgreementDirection, AgreementWording>> {
    const stored = await readAgreementWordings(tx, org);
    const of = (direction: AgreementDirection): AgreementWording =>
      stored.find((w) => w.direction === direction) ??
      Object.freeze({ direction, version: 0, body: LOAN_AGREEMENT_STARTERS[direction] });
    return { out: of("out"), in: of("in") };
  }

  /** The book's agreed loans with something owed ending on or before `until`, soonest first. */
  function owedBy(
    b: StoredLoanBook | undefined,
    until: string,
  ): readonly { readonly loan: Loan; readonly owed: number }[] | undefined {
    const loans = b === undefined ? undefined : loanList(b.book);
    if (b === undefined || loans?.ok !== true) return undefined;
    const out: { loan: Loan; owed: number }[] = [];
    for (const loan of loans.value) {
      if (loan.status !== "agreed" || loan.endOn > until) continue;
      const state = loanState(b.book, loan.id);
      if (!state.ok) return undefined;
      if (state.value.unsettled.length > 0) out.push({ loan, owed: state.value.unsettled.length });
    }
    return out.sort((x, y) =>
      x.loan.endOn === y.loan.endOn
        ? x.loan.number.localeCompare(y.loan.number)
        : x.loan.endOn < y.loan.endOn
          ? -1
          : 1,
    );
  }

  return {
    loanAgreementWordings(context) {
      return run("loanAgreementWordings", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsSomewhere(access.value, "records.edit")) return NOT_PERMITTED();
        const w = await wordings(tx, who.organizationId);
        return {
          ok: true,
          value: Object.freeze({
            wordings: Object.freeze([w.out, w.in]),
            blanks: LOAN_AGREEMENT_BLANKS,
            mayChange: holdsSomewhere(access.value, "records.publish"),
          }),
        };
      });
    },

    saveLoanAgreementWording(context, direction, body, options) {
      return run("saveLoanAgreementWording", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsSomewhere(access.value, "records.publish")) return NOT_PERMITTED();
        if (!isAgreementDirection(direction)) {
          return refusal(["direction"], "invalid_direction", "A loan goes out or comes in.");
        }
        const expected = own(options, "expectedVersion");
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Give the version you edited (a whole number; 0 for the starter) as expectedVersion.",
          );
        }
        const checked = validateLoanAgreementWording(body);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const conflict = (): ServiceRefusal =>
          refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            "It was saved by someone else since you opened it. Read it again.",
          );
        if ((await wordings(tx, who.organizationId))[direction].version !== expected) {
          return conflict();
        }
        const saved = await insertAgreementWording(
          tx,
          who.organizationId,
          direction,
          checked.value,
          expected,
          access.userId,
        );
        if (!saved) return conflict();
        return { ok: true, value: (await wordings(tx, who.organizationId))[direction] };
      });
    },

    loanAgreement(context, loanId) {
      return run("loanAgreement", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const b = await readLoanBook(tx, org, false);
        if (b === undefined) return UNREADABLE();
        const loan = isLoanId(loanId) ? loanById(b.book, loanId) : undefined;
        if (loan === undefined) return UNKNOWN_LOAN();
        const sites = await sitesOf(tx, org, loan);
        if (!holdsOn(access.value, sites, "records.view")) return UNKNOWN_LOAN();
        if (!holdsOn(access.value, sites, "records.edit")) return NOT_PERMITTED();
        const titles = await recordTitles(tx, org, [
          loan.agentId,
          ...loan.items.map((i) => i.recordId),
        ]);
        const organization = await organizationName(tx, org);
        const otherParty = titles.get(loan.agentId) ?? "";
        const wording = (await wordings(tx, org))[loan.direction];
        return {
          ok: true,
          value: Object.freeze({
            loanId: loan.id,
            number: loan.number,
            direction: loan.direction,
            organizationName: organization,
            otherParty,
            wordingVersion: wording.version,
            paragraphs: fillLoanAgreement(wording.body, {
              organization,
              other_party: otherParty,
              number: loan.number,
              purpose: loan.purpose,
              begins: longDay(loan.beginOn),
              ends: longDay(loan.endOn),
              value:
                loan.valuation === undefined
                  ? undefined
                  : `${loan.valuation.amount} ${loan.valuation.currency}`,
              insurance: loan.insurance,
              terms: loan.terms,
              authorised_by: loan.authorisedBy,
            }),
            items: Object.freeze(
              loan.items.map((i) =>
                Object.freeze({
                  recordId: i.recordId,
                  title: titles.get(i.recordId) ?? "",
                  ...("lenderNumber" in i ? { lenderNumber: i.lenderNumber } : {}),
                }),
              ),
            ),
          }),
        };
      });
    },

    loansDue(context, withinDays) {
      return run("loansDue", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsSomewhere(access.value, "records.view")) return NOT_PERMITTED();
        if (
          typeof withinDays !== "number" ||
          !Number.isInteger(withinDays) ||
          withinDays < 0 ||
          withinDays > MAX_DAYS_AHEAD
        ) {
          return refusal(["withinDays"], "invalid_days", "Give a number of days, 0 to 366.");
        }
        const day = await today(tx, org);
        const owed = owedBy(await readLoanBook(tx, org, false), daysAfter(day, withinDays));
        if (owed === undefined) return UNREADABLE();
        // One read for every loan's records, never one for each (S-1790).
        await places.load(
          tx,
          org,
          owed.flatMap((o) => recordsOf(o.loan)),
        );
        const seen: (typeof owed)[number][] = [];
        for (const o of owed) {
          if (holdsOn(access.value, await sitesOf(tx, org, o.loan), "records.view")) {
            seen.push(o);
          }
        }
        const reminded = await lastLoanReminders(
          tx,
          org,
          seen.map((o) => o.loan.id),
        );
        return {
          ok: true,
          value: Object.freeze(
            seen.map(({ loan, owed: count }) => {
              const at = reminded.get(loan.id);
              return Object.freeze({
                loanId: loan.id,
                number: loan.number,
                direction: loan.direction,
                ...(loan.purpose === undefined ? {} : { purpose: loan.purpose }),
                endOn: loan.endOn,
                overdue: loan.endOn < day,
                owed: count,
                ...(at === undefined ? {} : { remindedAt: at }),
              });
            }),
          ),
        };
      });
    },

    loanReminderPlan(context, loanIds) {
      return run("loanReminderPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = loanIdsOf(loanIds);
        if (ids === undefined) return BAD_LIST();
        const b = await readLoanBook(tx, org, false);
        const owed = owedBy(b, daysAfter(await today(tx, org), MAX_DAYS_AHEAD));
        if (b === undefined || owed === undefined) return UNREADABLE();
        const reminded = await lastLoanReminders(tx, org, ids);
        const [{ since } = { since: "" }] = await tx.rows<{ since: string }>(sql`
          SELECT to_char((clock_timestamp() - make_interval(days => ${REMIND_AGAIN_DAYS}::integer))
                         AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since`);
        const skipped: { loanId: string; why: LoanReminderSkip }[] = [];
        const due: { line: LoanReminderLine; sites: ReadonlySet<string | null> }[] = [];
        for (const loanId of ids) {
          const loan = isLoanId(loanId) ? loanById(b.book, loanId) : undefined;
          const sites = loan === undefined ? undefined : await sitesOf(tx, org, loan);
          if (
            loan === undefined ||
            sites === undefined ||
            !holdsOn(access.value, sites, "records.edit")
          ) {
            skipped.push({ loanId, why: "not_found" });
            continue;
          }
          const count = owed.find((o) => o.loan.id === loan.id)?.owed;
          if (count === undefined) {
            skipped.push({ loanId, why: "not_due" });
            continue;
          }
          const at = reminded.get(loanId);
          if (at !== undefined && at > since) {
            skipped.push({ loanId, why: "recently_reminded" });
            continue;
          }
          due.push({
            line: Object.freeze({
              loanId,
              number: loan.number,
              direction: loan.direction,
              endOn: loan.endOn,
              owed: count,
            }),
            sites,
          });
        }
        const byEmail = new Map<string, LoanReminderLine[]>();
        const reached = new Set<string>();
        if (due.length > 0) {
          const { members } = await listMembers(tx, org);
          for (const member of members) {
            if (member.disabled || member.email === "") continue;
            const held = await loadAccess(tx, org, member.userId, { lock: false });
            if (held === undefined || (!held.systemManager && held.grants.length === 0)) continue;
            const lines = due
              .filter((d) => holdsOn(held, d.sites, "records.edit"))
              .map((d) => d.line);
            if (lines.length === 0) continue;
            byEmail.set(member.email.toLowerCase(), lines);
            for (const line of lines) reached.add(line.loanId);
          }
        }
        for (const d of due) {
          if (!reached.has(d.line.loanId)) {
            skipped.push({ loanId: d.line.loanId, why: "no_recipient" });
          }
        }
        return {
          ok: true,
          value: Object.freeze({
            organizationName: (await organizationName(tx, org)) || "Your historical society",
            recipients: Object.freeze(
              [...byEmail].map(([email, loans]) =>
                Object.freeze({ email, loans: Object.freeze(loans) }),
              ),
            ),
            skipped: Object.freeze(skipped),
          }),
        };
      });
    },

    recordLoanReminders(context, loanIds, recipients) {
      return run("recordLoanReminders", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = loanIdsOf(loanIds);
        if (ids === undefined) return BAD_LIST();
        if (
          typeof recipients !== "number" ||
          !Number.isInteger(recipients) ||
          recipients < 1 ||
          recipients > 2_000
        ) {
          return refusal(["recipients"], "invalid_count", "Give how many people, 1 to 2,000.");
        }
        const b = await readLoanBook(tx, org, false);
        if (b === undefined) return UNREADABLE();
        for (const id of ids) {
          const loan = isLoanId(id) ? loanById(b.book, id) : undefined;
          if (
            loan === undefined ||
            !holdsOn(access.value, await sitesOf(tx, org, loan), "records.edit")
          ) {
            return UNKNOWN_LOAN();
          }
        }
        const batch = newRecordId();
        await insertLoanReminderBatch(tx, org, batch, access.userId, ids, recipients);
        return { ok: true, value: true as const };
      });
    },
  };
}
