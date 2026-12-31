/**
 * Loans in and out, and condition checks, through the service (T-018b with
 * T-018a and S-013, D-118; core: loans.ts and condition-checks.ts, D-044).
 *
 * **Loans are settled only inside the service** (D-067's rule for T-018a):
 * every save takes the organization's storage lock, reads the whole move
 * log, every loan and which accessions name which records itself, in its
 * own transaction, and has core check the result (`indexLoans`,
 * `withLoan`). Nothing a caller sends stands in for those reads (T-018a's
 * three failed attempts all came through a register handed in by the
 * caller). The overdue list is worked out on every read from what is
 * stored, so a later move, accession edit or location change can only add
 * problems, never hide a loan (D-118).
 *
 * **A move and its loan link in one save** (`recordLoanMove`): sending an
 * item out, bringing it back, its arrival and its departure are each
 * written with the loan edit naming them, or neither is.
 *
 * **A renewal** (`renewLoan`, T-076b2b): the items of a loan in still here,
 * or of a loan out still away (T-076b3, D-830), go on a new agreed loan with
 * the same lender or borrower that continues the old one, made from the loan
 * as stored, never from a copy the caller sends. The old loan isn't edited:
 * core settles its items by the new loan naming it.
 *
 * **A loan out's extension** (`extendLoan`, T-076b3) gives the same loan a
 * later end. An extension and a renewal of a loan out both record another
 * `loan_out` move for each item away, due back on the new end date, in the
 * same save: the move log and the loan never give two dates.
 *
 * **Who.** Reading loans takes `records.view` from a whole-catalog grant on
 * any site, and shows only loans whose every record (items and the lender
 * or borrower) the person may view on its home site; another loan answers
 * like a missing one. Saving a loan takes `records.edit` on the home site of
 * each of its records, before and after the edit; the lender or borrower
 * must be an agent record. A loan move takes the same. A condition check
 * takes `records.edit` on its record's home site; its history,
 * `records.view`. System managers may do everything. Refusals that come
 * from other loans lose their numbers and paths (the person may not see
 * them).
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  grantPermissions,
  createConditionCheck,
  conditionHistory,
  createStorageMove,
  fitToMove,
  holdsForWholeCatalog,
  indexConditionChecks,
  indexLocations,
  indexLoans,
  indexMoves,
  isLoanId,
  isRecordId,
  issue,
  loanById,
  loanList,
  loanNumberKey,
  loanOutMove,
  loanProblems,
  loanState,
  logLocation,
  moveHistory,
  newLoanId,
  overdueLoans,
  reindexLoans,
  unexplainedDepartures,
  unexplainedArrivals,
  unexplainedLoanMoves,
  validateLoan,
  withConditionCheck,
  withLoan,
  withMove,
  whereabouts,
  DEFAULT_STORAGE_LEVELS,
  type Access,
  type Accession,
  type ConditionCheck,
  type ConditionLog,
  type FitToMove,
  type Issue,
  type Loan,
  type LoanBook,
  type LoanId,
  type LoanIn,
  type LoanOut,
  type LoanState,
  type MoveLog,
  type OrganizationId,
  type RecordId,
  type RolePermission,
  type StorageMove,
} from "@oculus/core";
import {
  insertConditionCheck,
  insertLoan,
  insertStorageMove,
  lockStorage,
  readAccessionRecordsMap,
  readAccessionsNaming,
  readConditionChecks,
  readLoanHistory,
  readLoans,
  readRecordPlace,
  readStorage,
  sql,
  storageNow,
  updateLoan,
  type Queryable,
  type StoredLoan,
  type StoredStorage,
} from "@oculus/db";
import { moveRefusal } from "./storage-sites.js";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/**
 * What a reader who may only view a loan's records is not shown (T-076b1,
 * D-196, Q-16): who lent or borrowed, what it is valued and insured at and
 * the free text that may say so (terms, note), and who authorised it.
 */
export const LOAN_FIELDS_FOR_MANAGERS = [
  "agentId",
  "valuation",
  "insurance",
  "terms",
  "authorisedBy",
  "authorisedOn",
  "venueId",
  "assessment",
  "note",
] as const;
type ManagersOnly = (typeof LOAN_FIELDS_FOR_MANAGERS)[number];

/** A loan without what only its managers read: `restricted: true` says so. */
export type RestrictedLoan = (Omit<LoanIn, ManagersOnly> | Omit<LoanOut, ManagersOnly>) & {
  readonly restricted: true;
};

/** A loan's state with the loan restricted. */
export interface RestrictedLoanState extends Omit<LoanState, "loan"> {
  readonly loan: RestrictedLoan;
}

/** Whether `loan` is the restricted form (a reader who may not edit its records). */
export function isRestrictedLoan(loan: Loan | RestrictedLoan): loan is RestrictedLoan {
  return "restricted" in loan;
}

/** One loan as staff see it. */
export interface LoanView {
  /** Whole for someone who may edit every record it names; otherwise restricted (D-196). */
  readonly loan: Loan | RestrictedLoan;
  /** Pass it as `expectedVersion` when saving the loan. */
  readonly version: number;
  readonly state: LoanState | RestrictedLoanState;
  /** True when `loan` is the restricted form. */
  readonly restricted: boolean;
}

/** A loan with its fit-to-move warnings (T-018a). */
export interface LoanDetail extends LoanView {
  /**
   * Loan out items without a recent check saying they can travel: judged on
   * the day each went out, or today for items not sent yet. A warning, not
   * a refusal.
   */
  readonly fitWarnings: readonly FitToMove[];
}

/** One saved version of a loan, oldest first. */
export interface LoanVersion {
  readonly version: number;
  readonly loan: Loan | RestrictedLoan;
  readonly savedBy: string;
  readonly savedAt: string;
}

/** An accession a borrowed record may be kept by: its number and day, never its donor. */
export interface KeepChoice {
  readonly accessionId: string;
  readonly number: string;
  readonly receivedOn: string;
}

/** Moves no loan explains: borrowed records gone and records sent out with no loan on file. */
export interface UnexplainedLoanMoves {
  readonly departures: readonly StorageMove[];
  readonly loanOutMoves: readonly StorageMove[];
  /** Borrowed records brought into our care in moves no loan in names (D-118). */
  readonly arrivals: readonly StorageMove[];
}

/** The most records `titlesOfRecords` names at once: their IDs fit one address. */
export const MAX_TITLES_ASKED = 50;

export interface LoanOperations {
  listLoans(context: unknown): Promise<ServiceResult<readonly LoanView[]>>;
  readLoan(context: unknown, loanId: unknown): Promise<ServiceResult<LoanDetail>>;
  loanHistory(context: unknown, loanId: unknown): Promise<ServiceResult<readonly LoanVersion[]>>;
  /** A new loan when `loanId` is null (expected version 0). */
  saveLoan(
    context: unknown,
    loanId: unknown,
    loan: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<LoanView>>;
  /**
   * The next move of one item of an agreed loan, and the loan's link to it,
   * in one save: a loan out item goes to the borrower (`loan_out`, due back
   * on the loan's end date) or comes home (`return`); a loan in item arrives
   * (`placement`) or goes back to the lender (`departure`).
   */
  recordLoanMove(
    context: unknown,
    loanId: unknown,
    move: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<
    ServiceResult<{
      readonly move: StorageMove;
      readonly loan: LoanView;
      /** For a `loan_out`: the item had no recent check saying it can travel. A warning only. */
      readonly fitWarning: FitToMove | null;
    }>
  >;
  /**
   * Gives an agreed loan out a later end date (T-076b3): `extension` is
   * `{ endOn, agreedOn, note? }`. Each item still with the borrower gets
   * another `loan_out` move on `agreedOn`, where it is now, due back on the
   * new end date; items not sent yet are simply covered by it. The same end
   * date is taken when only the move log's dates are behind.
   */
  extendLoan(
    context: unknown,
    loanId: unknown,
    extension: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly loan: LoanView; readonly moves: readonly StorageMove[] }>>;
  /**
   * Renews an agreed loan as a new loan that continues it (T-076b2b, loans
   * out T-076b3): the same lender or borrower, and the chosen items still
   * here (or still away; all of them when `recordIds` is left out). `renewal` is `{ number, beginOn, endOn,
   * agreedOn }` with, optionally, `authorisedBy`, `note` and `recordIds`, and
   * `purpose`, `terms`, `valuation` and `insurance`, each carried over from
   * the loan when left out and dropped when null.
   */
  renewLoan(
    context: unknown,
    loanId: unknown,
    renewal: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<LoanView>>;
  /**
   * The accessions naming one item of a loan in, for marking it kept
   * (`keptByAccessionId`): for someone who may edit the loan and holds Donor
   * relations, only the accessions connected to their donor sites (D-148).
   */
  loanKeepChoices(
    context: unknown,
    loanId: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly KeepChoice[]>>;
  overdueLoans(
    context: unknown,
  ): Promise<ServiceResult<readonly (LoanState | RestrictedLoanState)[]>>;
  unexplainedLoanMoves(context: unknown): Promise<ServiceResult<UnexplainedLoanMoves>>;
  /**
   * What records are called (S-1802): the titles, by ID, of those of `recordIds`
   * (1 to `MAX_TITLES_ASKED`) the person may view. One they may not view, one
   * of another organization and a missing one are all left out alike.
   */
  titlesOfRecords(
    context: unknown,
    recordIds: unknown,
  ): Promise<ServiceResult<Readonly<Record<string, string>>>>;
  /** `newId`: the check's ID, kept beforehand by the server for a save it may try again (S-1463). */
  recordConditionCheck(
    context: unknown,
    check: unknown,
    newId?: string,
  ): Promise<ServiceResult<ConditionCheck>>;
  conditionHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<
    ServiceResult<{ readonly checks: readonly ConditionCheck[]; readonly fitToday: FitToMove }>
  >;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_LOAN = (): Refusal => refusal(["loanId"], "unknown_loan", "There is no such loan.");
const UNKNOWN_RECORD = (path: (string | number)[] = ["recordId"]): Refusal =>
  refusal(path, "unknown_record", "There is no such record here.");
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );
const CONFLICT = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was saved by someone else since you opened it. Read it again.",
  );
const UNREADABLE = (): Refusal =>
  refusal(["loans"], "unreadable_loans", "The stored loans can't be read now.");

const LOAN_INPUT_KEYS = [
  "direction",
  "number",
  "agentId",
  "beginOn",
  "endOn",
  "status",
  "statusOn",
  "purpose",
  "terms",
  "valuation",
  "insurance",
  "authorisedBy",
  "authorisedOn",
  "venueId",
  "assessment",
  "note",
  "items",
];
const EXTENSION_KEYS = ["endOn", "agreedOn", "note"];
/** What a renewal carries over from the loan it continues unless given (null drops it). */
const CARRIED_KEYS = ["purpose", "terms", "valuation", "insurance"] as const;
const RENEWAL_KEYS = [
  "number",
  "beginOn",
  "endOn",
  "agreedOn",
  "authorisedBy",
  "note",
  "recordIds",
  ...CARRIED_KEYS,
];
const LOAN_MOVE_KEYS = ["recordId", "locationId", "movedOn", "note"];
const CHECK_KEYS = [
  "recordId",
  "checkedOn",
  "checkedBy",
  "checkerId",
  "condition",
  "reason",
  "fitToMove",
  "loanId",
  "note",
];

function expectedOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** A whole-catalog grant, on any site, of a role holding `permission` (or a system manager). */
function holdsSomewhere(access: Access, permission: RolePermission): boolean {
  if (access.systemManager) return true;
  return access.grants.some((g) => g.scope === null && grantPermissions(g).includes(permission));
}

/**
 * Issues about other loans lose their numbers and paths: the person may
 * not see those loans. A core refusal of the edited loan keeps its own.
 */
function ownIssues(issues: readonly Issue[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) =>
      i.path[0] === "otherLoans"
        ? issue(
            ["otherLoans"],
            "affects_other_loan",
            "This edit would give another loan a problem.",
          )
        : i,
    ),
  };
}

/** The records a loan names: its items and its lender or borrower. */
function recordsOf(loan: Loan): RecordId[] {
  return [loan.agentId, ...loan.items.map((i) => i.recordId)];
}

/** A check without the loan it names. */
function withoutLoan(check: ConditionCheck): ConditionCheck {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(check)) if (key !== "loanId") kept[key] = value;
  return Object.freeze(kept) as unknown as ConditionCheck;
}

/**
 * `loan` without what only its managers read, nor any earlier loan of
 * `unseen` it continues (T-076b2b).
 */
function restrictLoan(loan: Loan, unseen: ReadonlySet<string>): RestrictedLoan {
  const hidden: ReadonlySet<string> = new Set(LOAN_FIELDS_FOR_MANAGERS);
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(loan)) {
    if (!hidden.has(key)) kept[key] = value;
  }
  // The lender's own numbers may say who lent (S-474). An old version is read
  // straight from storage, so its items are looked at, never trusted.
  if (Array.isArray(kept.items)) {
    kept.items = Object.freeze(
      (kept.items as readonly unknown[]).map((item) =>
        typeof item === "object" && item !== null
          ? Object.freeze(
              Object.fromEntries(
                Object.entries(item).filter(
                  ([key, value]) =>
                    key !== "lenderNumber" &&
                    !(key === "continuesLoanId" && unseen.has(String(value))),
                ),
              ),
            )
          : item,
      ),
    );
  }
  return Object.freeze({ ...kept, restricted: true }) as unknown as RestrictedLoan;
}

/** A loan's state with the loan restricted. */
function restrictState(state: LoanState, unseen: ReadonlySet<string>): RestrictedLoanState {
  return Object.freeze({
    ...state,
    loan: restrictLoan(state.loan, unseen),
    items: Object.freeze(
      state.items.map((i) =>
        i.continues !== null && unseen.has(i.continues)
          ? Object.freeze({ ...i, continues: null })
          : i,
      ),
    ),
  });
}

function restrictView(
  view: LoanView & { readonly loan: Loan },
  unseen: ReadonlySet<string>,
): LoanView {
  return Object.freeze({
    loan: restrictLoan(view.loan, unseen),
    version: view.version,
    state: restrictState(view.state as LoanState, unseen),
    restricted: true,
  });
}

function logOf(org: OrganizationId, stored: StoredStorage): MoveLog | undefined {
  const levels = stored.levels?.definition ?? {
    organizationId: org,
    levels: [...DEFAULT_STORAGE_LEVELS],
  };
  const index = indexLocations(
    levels,
    stored.locations.map((l) => l.definition),
  );
  if (!index.ok) return undefined;
  const log = indexMoves(index.value, stored.moves);
  return log.ok ? log.value : undefined;
}

/**
 * A refusal when the book after a move gives any loan but `loanId` a problem
 * it didn't have before it (second review).
 */
function otherLoanTrouble(before: LoanBook, after: LoanBook, loanId: LoanId): Refusal | undefined {
  const was = loanProblems(before);
  const is = loanProblems(after);
  if (!was.ok || !is.ok) return UNREADABLE();
  const key = (id: LoanId, i: Issue): string => `${id} ${i.code} ${JSON.stringify(i.path)}`;
  const had = new Set(was.value.flatMap((p) => p.problems.map((i) => key(p.loanId, i))));
  return is.value.some(
    (p) => p.loanId !== loanId && p.problems.some((i) => !had.has(key(p.loanId, i))),
  )
    ? refusal(["otherLoans"], "affects_other_loan", "This move would give another loan a problem.")
    : undefined;
}

/** The organization's loans as stored, checked together against its move log. */
export interface StoredLoanBook {
  readonly log: MoveLog;
  readonly book: LoanBook;
  readonly stored: readonly StoredLoan[];
  readonly now: Date;
}

/**
 * The organization's whole loan book, from what is stored: the move log,
 * every loan and which accessions name which records, all read here.
 * With `exclusive`, under the storage lock held exclusive (a save).
 */
export async function readLoanBook(
  tx: Queryable,
  org: OrganizationId,
  exclusive: boolean,
): Promise<StoredLoanBook | undefined> {
  await lockStorage(tx, org, exclusive ? "exclusive" : "shared");
  const now = new Date(await storageNow(tx));
  const log = logOf(org, await readStorage(tx, org));
  if (log === undefined) return undefined;
  const stored = await readLoans(tx, org);
  const accessions = await readAccessionRecordsMap(tx, org);
  const book = indexLoans(
    log,
    stored.map((l) => l.definition),
    now,
    { accessions },
  );
  return book.ok ? { log, book: book.value, stored, now } : undefined;
}

export function loanOperations(run: Runner): LoanOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  /** Whether the person may `permission` every record of `ids` on its home site. */
  /** Each transaction's record places, read once (third review: lists read them per loan). */
  const places = recordPlaces();
  const placeOf = (tx: Queryable, org: OrganizationId, id: RecordId) => places.of(tx, org, id);

  /**
   * Whether the person may `permission` every record of `ids` on its home
   * site. With `skipMissing`, records deleted since (only old history names
   * them) are left out (third review).
   */
  async function mayAll(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly RecordId[],
    permission: "records.view" | "records.edit",
    skipMissing = false,
  ): Promise<boolean> {
    if (access.systemManager) return true;
    await places.load(tx, org, ids);
    for (const id of new Set(ids)) {
      const place = await placeOf(tx, org, id);
      if (place === undefined && skipMissing) continue;
      if (place?.siteId == null || !holdsForWholeCatalog(access, permission, place.siteId)) {
        return false;
      }
    }
    return true;
  }

  /** A list's records' places, in one read; none is needed for a system manager. */
  async function loadPlaces(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly RecordId[],
  ): Promise<void> {
    if (!access.systemManager) await places.load(tx, org, ids);
  }

  /** The home sites of the records a loan names. */
  async function sitesOf(tx: Queryable, org: OrganizationId, loan: Loan): Promise<Set<string>> {
    const sites = new Set<string>();
    for (const recordId of recordsOf(loan)) {
      const place = await placeOf(tx, org, recordId);
      if (place?.siteId != null) sites.add(place.siteId);
    }
    return sites;
  }

  function versionOf(b: StoredLoanBook, id: LoanId): number | undefined {
    return b.stored.find((l) => (l.definition as { id?: unknown }).id === id)?.version;
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? "";
  }

  /**
   * T-171b2 (D-603): the first of `recordIds` marked possibly NAGPRA-related
   * with no consent in force on `day` allowing a loan, as a refusal at
   * `path(j)`. Loaded on use: loans load at start-up, the NAGPRA reads don't.
   */
  async function nagpraRefusal(
    tx: Queryable,
    org: OrganizationId,
    recordIds: readonly RecordId[],
    day: string,
    path: (recordId: RecordId) => (string | number)[],
  ): Promise<Refusal | undefined> {
    if (recordIds.length === 0) return undefined;
    const { nagpraConsentMissing } = await import("@oculus/db/on-demand");
    const missing = new Set<string>(await nagpraConsentMissing(tx, org, recordIds, "loan", day));
    const first = recordIds.find((id) => missing.has(id));
    if (first === undefined) return undefined;
    return refusal(
      path(first),
      "nagpra_consent_needed",
      "This object needs a NAGPRA consent for a loan first: someone with NAGPRA access records it.",
    );
  }

  /** The condition checks of `recordIds` only: never the organization's every check (S-1791). */
  async function conditionLogOf(
    tx: Queryable,
    org: OrganizationId,
    recordIds: readonly RecordId[],
  ): Promise<ConditionLog | undefined> {
    const checks = indexConditionChecks(org, await readConditionChecks(tx, org, recordIds));
    return checks.ok ? checks.value : undefined;
  }

  /**
   * Another `loan_out` for each of `recordIds`, away with the borrower of
   * `loan` (T-076b3), on `day`, where the item is now and due back on
   * `loan`'s end date: the moves an extension or a renewal makes, and the
   * book with them. An item the log already has due that day needs none. All
   * or none: one that can't be dated refuses them all.
   */
  async function dueAgain(
    tx: Queryable,
    b: StoredLoanBook,
    loan: Loan,
    recordIds: readonly RecordId[],
    day: unknown,
    note: string,
  ): Promise<{ ok: true; moves: readonly StorageMove[]; book: LoanBook; now: Date } | Refusal> {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) {
      return refusal(["agreedOn"], "invalid_date", "agreedOn must be a day written YYYY-MM-DD.");
    }
    // As for going out (T-171b2, D-603): staying away longer needs a consent too.
    const nagpra = await nagpraRefusal(tx, loan.organizationId, recordIds, day, (r) => [
      "items",
      loan.items.findIndex((i) => i.recordId === r),
      "recordId",
    ]);
    if (nagpra !== undefined) return nagpra;
    const now = new Date(await storageNow(tx));
    let log = b.log;
    const moves: StorageMove[] = [];
    for (const recordId of recordIds) {
      const j = loan.items.findIndex((i) => i.recordId === recordId);
      const refused = (code: string, message: string): Refusal =>
        refusal(["items", j, "recordId"], code, `Item ${String(j + 1)} on this loan: ${message}`);
      const at = whereabouts(log, recordId);
      const history = moveHistory(log, recordId);
      const last = history.ok ? history.value.at(-1) : undefined;
      if (!at.ok || at.value === null || last === undefined) return UNREADABLE();
      if (at.value.expectedReturnOn === loan.endOn) continue;
      const place = logLocation(log, last.locationId);
      if (place?.kind !== "external" || place.agentId !== loan.agentId) {
        return refused(
          "not_with_borrower",
          "the move log doesn't have it with the borrower now. Record where it is first.",
        );
      }
      if (day < last.movedOn) {
        return refused("before_last_move", `it moved on ${last.movedOn}, after that day.`);
      }
      const made = createStorageMove(
        {
          organizationId: loan.organizationId,
          recordId,
          locationId: last.locationId,
          movedOn: day,
          reason: "loan_out",
          expectedReturnOn: loan.endOn,
          note,
        },
        now,
      );
      if (!made.ok) return { ok: false, issues: made.issues };
      const next = withMove(log, made.value, now);
      if (!next.ok) {
        return {
          ok: false,
          issues: next.issues.map((i) => issue(["items", j], i.code, i.message)),
        };
      }
      // The log keeps the first date for an item that went on to a second
      // place of the borrower's (storage.ts): never saved half extended.
      const dated = whereabouts(next.value, recordId);
      if (!dated.ok || dated.value?.expectedReturnOn !== loan.endOn) {
        return refused(
          "due_unchanged",
          "it went on to a second place, so the move log keeps its first due date. Record its return, then lend it again.",
        );
      }
      log = next.value;
      moves.push(made.value);
    }
    const book = reindexLoans(b.book, log);
    if (!book.ok) return UNREADABLE();
    return { ok: true, moves, book: book.value, now };
  }

  /** Writes `moves` as `userId`, in the save's own transaction. */
  async function writeMoves(
    tx: Queryable,
    org: OrganizationId,
    moves: readonly StorageMove[],
    userId: string,
  ): Promise<Refusal | undefined> {
    for (const m of moves) {
      const written = await insertStorageMove(tx, org, m.id, m, userId, m.recordedAt);
      if (!written.ok) return moveRefusal(written.code, ["items"], UNKNOWN_RECORD(["items"]));
    }
    return undefined;
  }

  /** Checks a candidate loan's records exist here, and the person may edit them all. */
  async function checkRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    loan: Loan,
  ): Promise<Refusal | undefined> {
    // One read for them all, never one for each item (S-1790).
    await places.load(tx, org, recordsOf(loan));
    const agent = await placeOf(tx, org, loan.agentId);
    const mayAgent =
      agent !== undefined &&
      (access.systemManager ||
        (agent.siteId !== null && holdsForWholeCatalog(access, "records.edit", agent.siteId)));
    if (agent?.kind !== "agent" || !mayAgent) {
      return refusal(
        ["agentId"],
        "unknown_agent",
        "The lender or borrower is an agent record you may edit.",
      );
    }
    for (const [j, item] of loan.items.entries()) {
      const place = await placeOf(tx, org, item.recordId);
      if (place === undefined) return UNKNOWN_RECORD(["items", j, "recordId"]);
      if (
        !access.systemManager &&
        (place.siteId === null || !holdsForWholeCatalog(access, "records.edit", place.siteId))
      ) {
        return place.siteId !== null && holdsForWholeCatalog(access, "records.view", place.siteId)
          ? NOT_PERMITTED()
          : UNKNOWN_RECORD(["items", j, "recordId"]);
      }
    }
    return undefined;
  }

  /** A loan the person may see, from the book, or a refusal like a missing one. */
  async function visibleLoan(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    b: StoredLoanBook,
    loanId: unknown,
    permission: "records.view" | "records.edit",
  ): Promise<{ ok: true; loan: Loan } | Refusal> {
    if (!isLoanId(loanId)) return UNKNOWN_LOAN();
    const loan = loanById(b.book, loanId);
    if (loan === undefined) return UNKNOWN_LOAN();
    if (!(await mayAll(tx, org, access, recordsOf(loan), "records.view"))) return UNKNOWN_LOAN();
    if (
      permission === "records.edit" &&
      !(await mayAll(tx, org, access, recordsOf(loan), "records.edit"))
    ) {
      return NOT_PERMITTED();
    }
    return { ok: true, loan };
  }

  /**
   * The earlier loans `loan`'s items continue that the person may not see
   * (one may also name another site's records): a reader isn't told their
   * IDs, as for a condition check's loan (D-196).
   */
  async function unseenEarlier(
    tx: Queryable,
    who: { readonly organizationId: OrganizationId },
    access: Access,
    b: StoredLoanBook,
    loan: Loan,
  ): Promise<ReadonlySet<string>> {
    const unseen = new Set<string>();
    const named = new Set(
      loan.items.map((i) => (i as { readonly continuesLoanId?: unknown }).continuesLoanId),
    );
    for (const id of named) {
      if (typeof id !== "string") continue;
      const earlier = isLoanId(id) ? loanById(b.book, id) : undefined;
      if (
        earlier === undefined ||
        !(await mayAll(tx, who.organizationId, access, recordsOf(earlier), "records.view"))
      ) {
        unseen.add(id);
      }
    }
    return unseen;
  }

  /** A warning without the loan its check names, when the person may not see that loan (D-196). */
  async function shownFit(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    b: StoredLoanBook,
    fit: FitToMove,
  ): Promise<FitToMove> {
    const basis = fit.check;
    if (basis?.loanId === undefined) return fit;
    const named = loanById(b.book, basis.loanId);
    return named !== undefined && (await mayAll(tx, org, access, recordsOf(named), "records.view"))
      ? fit
      : Object.freeze({ ...fit, check: withoutLoan(basis) });
  }

  function viewOf(book: LoanBook, loan: Loan, version: number): LoanView | undefined {
    const state = loanState(book, loan.id);
    return state.ok
      ? Object.freeze({ loan, version, state: state.value, restricted: false })
      : undefined;
  }

  /** Saves `next` (checked by `withLoan` against `b`) as `expected` → the new view. */
  async function save(
    tx: Queryable,
    book: LoanBook,
    next: Loan,
    userId: string,
    expected: number,
  ): Promise<ServiceResult<LoanView>> {
    const key = loanNumberKey(next.number);
    const saved =
      expected === 0
        ? await insertLoan(tx, next, key, userId)
        : await updateLoan(tx, next, key, userId, expected);
    if (!saved.ok) {
      if (saved.code === "duplicate_number") {
        return refusal(
          ["loan", "number"],
          "duplicate_number",
          `Another loan ${next.direction} has this number.`,
        );
      }
      return saved.code === "missing_record" ? UNKNOWN_RECORD(["loan"]) : CONFLICT();
    }
    const view = viewOf(book, next, saved.value.version);
    return view === undefined ? UNREADABLE() : { ok: true, value: view };
  }

  return {
    listLoans(context) {
      return run("listLoans", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, who.organizationId, false);
        if (b === undefined) return UNREADABLE();
        const loans = loanList(b.book);
        if (!loans.ok) return UNREADABLE();
        await loadPlaces(tx, who.organizationId, may.access, loans.value.flatMap(recordsOf));
        const out: LoanView[] = [];
        for (const loan of loans.value) {
          if (
            !(await mayAll(tx, who.organizationId, may.access, recordsOf(loan), "records.view"))
          ) {
            continue;
          }
          const view = viewOf(b.book, loan, versionOf(b, loan.id) ?? 0);
          if (view === undefined) return UNREADABLE();
          out.push(
            (await mayAll(tx, who.organizationId, may.access, recordsOf(loan), "records.edit"))
              ? view
              : restrictView({ ...view, loan }, await unseenEarlier(tx, who, may.access, b, loan)),
          );
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    readLoan(context, loanId) {
      return run("readLoan", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, who.organizationId, false);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(
          tx,
          who.organizationId,
          may.access,
          b,
          loanId,
          "records.view",
        );
        if (!found.ok) return found;
        const whole = viewOf(b.book, found.loan, versionOf(b, found.loan.id) ?? 0);
        if (whole === undefined) return UNREADABLE();
        // Who lent or borrowed, the valuation, the insurance and the free
        // text only for someone who may edit every record the loan names (D-196).
        const view = (await mayAll(
          tx,
          who.organizationId,
          may.access,
          recordsOf(found.loan),
          "records.edit",
        ))
          ? whole
          : restrictView(
              { ...whole, loan: found.loan },
              await unseenEarlier(tx, who, may.access, b, found.loan),
            );
        const warnings: FitToMove[] = [];
        if (found.loan.direction === "out") {
          const checks = await conditionLogOf(
            tx,
            who.organizationId,
            found.loan.items.map((i) => i.recordId),
          );
          if (checks === undefined) {
            return refusal(["checks"], "unreadable_checks", "The stored checks can't be read now.");
          }
          const day = await today(tx, who.organizationId);
          for (const item of view.state.items) {
            if (item.settledBy !== null && item.started === null) continue;
            // Renewed: it was judged on the loan it went out on (T-076b3).
            if (item.continues !== null) continue;
            const on = item.started?.movedOn ?? day;
            const fit = fitToMove(checks, item.recordId, { on });
            if (!fit.ok || fit.value.fit) continue;
            warnings.push(await shownFit(tx, who.organizationId, may.access, b, fit.value));
          }
        }
        return {
          ok: true,
          value: Object.freeze({ ...view, fitWarnings: Object.freeze(warnings) }),
        };
      });
    },

    loanHistory(context, loanId) {
      return run("loanHistory", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, who.organizationId, false);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(
          tx,
          who.organizationId,
          may.access,
          b,
          loanId,
          "records.view",
        );
        if (!found.ok) return found;
        const versions = await readLoanHistory(tx, who.organizationId, found.loan.id);
        // Every version's records, not only today's (review fix): an earlier
        // version may name a record or lender the person may not see.
        // Read straight from the stored JSON, so a version that no longer
        // validates still has its records checked (second review).
        const named: RecordId[] = [];
        for (const v of versions) {
          const d = v.definition as { agentId?: unknown; items?: unknown };
          if (isRecordId(d.agentId)) named.push(d.agentId);
          if (Array.isArray(d.items)) {
            for (const item of d.items as { recordId?: unknown }[]) {
              if (isRecordId(item.recordId)) named.push(item.recordId);
              else return UNKNOWN_LOAN();
            }
          } else {
            return UNKNOWN_LOAN();
          }
        }
        if (!(await mayAll(tx, who.organizationId, may.access, named, "records.view", true))) {
          return UNKNOWN_LOAN();
        }
        const manages = await mayAll(
          tx,
          who.organizationId,
          may.access,
          [...named, ...recordsOf(found.loan)],
          "records.edit",
          true,
        );
        const unseen = new Set<string>();
        if (!manages) {
          for (const v of versions) {
            for (const id of await unseenEarlier(tx, who, may.access, b, v.definition as Loan)) {
              unseen.add(id);
            }
          }
        }
        return {
          ok: true,
          value: Object.freeze(
            versions.map((v) =>
              Object.freeze({
                version: v.version,
                loan: manages ? (v.definition as Loan) : restrictLoan(v.definition as Loan, unseen),
                savedBy: v.savedBy,
                savedAt: v.savedAt,
              }),
            ),
          ),
        };
      });
    },

    saveLoan(context, loanId, input, options) {
      return run("saveLoan", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined) return BAD_VERSION();
        if (loanId !== null && !isLoanId(loanId)) return UNKNOWN_LOAN();
        if ((loanId === null) !== (expected === 0)) return BAD_VERSION();
        if (!hasOnly(input, LOAN_INPUT_KEYS)) {
          return refusal(
            ["loan"],
            "invalid_request",
            `A loan is given as ${LOAN_INPUT_KEYS.join(", ")}.`,
          );
        }
        const id = loanId ?? newLoanId();
        const candidate: Record<string, unknown> = { id, organizationId: who.organizationId };
        for (const key of LOAN_INPUT_KEYS) {
          const value = own(input, key);
          if (value !== undefined) candidate[key] = value;
        }
        const now = new Date(await storageNow(tx));
        const checked = validateLoan(candidate, now);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const next = checked.value;
        const records = await checkRecords(tx, who.organizationId, may.access, next);
        if (records !== undefined) return records;
        const b = await readLoanBook(tx, who.organizationId, true);
        if (b === undefined) return UNREADABLE();
        if (loanId !== null) {
          // The saved loan: one the person can see, editing every record it names now.
          const found = await visibleLoan(
            tx,
            who.organizationId,
            may.access,
            b,
            loanId,
            "records.edit",
          );
          if (!found.ok) return found;
          if (versionOf(b, found.loan.id) !== expected) return CONFLICT();
        } else if (loanById(b.book, id) !== undefined) {
          return CONFLICT();
        }
        const before = loanById(b.book, id);
        // The venue (S-634): a place record the person may see, when it changes.
        const venueId = next.direction === "out" ? next.venueId : undefined;
        if (
          venueId !== undefined &&
          !(before?.direction === "out" && before.venueId === venueId) &&
          ((await readRecordPlace(tx, who.organizationId, venueId))?.kind !== "place" ||
            !(await mayAll(tx, who.organizationId, may.access, [venueId], "records.view")))
        ) {
          return refusal(["venueId"], "unknown_place", "The venue is a place record you may view.");
        }
        if (before !== undefined && (before.status === "agreed" || before.status === "closed")) {
          // An agreed or closed loan reaches no new site (Stage 2 review): a
          // loan is shown only to people who may view every record it names,
          // and an agreed loan keeps its items for good, so one item (or a
          // lender) from another site would take it off its own site's lists,
          // the overdue list too, with no way back.
          const sites = await sitesOf(tx, who.organizationId, before);
          const had = new Set<string>(recordsOf(before));
          const added: [RecordId, (string | number)[]][] = [];
          if (!had.has(next.agentId)) added.push([next.agentId, ["loan", "agentId"]]);
          next.items.forEach((item, j) => {
            if (!had.has(item.recordId))
              added.push([item.recordId, ["loan", "items", j, "recordId"]]);
          });
          for (const [recordId, path] of added) {
            const place = await placeOf(tx, who.organizationId, recordId);
            if (place?.siteId == null || !sites.has(place.siteId)) {
              return refusal(
                path,
                "site_added",
                `This loan is ${before.status}, so it takes only records of the sites it already covers. Record a new loan for another site's records.`,
              );
            }
          }
        }
        // An item new to a loan out, marked possibly NAGPRA-related, needs a
        // consent allowing a loan (T-171b2, D-603).
        if (next.direction === "out") {
          const had = new Set<string>(before?.items.map((i) => i.recordId) ?? []);
          // New items, and items newly linked to a move out made by hand.
          const linkOf = (loan: Loan | undefined, r: RecordId): unknown =>
            (loan?.items.find((i) => i.recordId === r) as Record<string, unknown> | undefined)
              ?.loanOutMoveId;
          const added = next.items
            .map((i) => i.recordId)
            .filter(
              (r) =>
                !had.has(r) ||
                (linkOf(next, r) !== undefined && linkOf(next, r) !== linkOf(before, r)),
            );
          const day = (await today(tx, who.organizationId)) || now.toISOString().slice(0, 10);
          const nagpra = await nagpraRefusal(tx, who.organizationId, added, day, (r) => [
            "loan",
            "items",
            next.items.findIndex((i) => i.recordId === r),
            "recordId",
          ]);
          if (nagpra !== undefined) return nagpra;
        }
        const markerOf = (loan: Loan | undefined, recordId: RecordId, key: string): unknown =>
          (
            loan?.items.find((i) => i.recordId === recordId) as Record<string, unknown> | undefined
          )?.[key];
        for (const item of next.items) {
          // Naming an accession reads the donor register (D-036): only when
          // the marker is set or changed (third review).
          const kept = markerOf(next, item.recordId, "keptByAccessionId");
          if (
            kept !== undefined &&
            kept !== markerOf(before, item.recordId, "keptByAccessionId") &&
            !holdsSomewhere(may.access, "donors.view")
          ) {
            return refusal(
              ["loan", "items"],
              "not_permitted",
              "Marking an item kept names an accession; that takes Donor relations.",
            );
          }
          // A renewal settles the loan it continues: the person must be able
          // to edit that loan too (third review).
          const continues = markerOf(next, item.recordId, "continuesLoanId");
          if (
            continues !== undefined &&
            continues !== markerOf(before, item.recordId, "continuesLoanId")
          ) {
            const earlier = isLoanId(continues) ? loanById(b.book, continues) : undefined;
            if (
              earlier !== undefined &&
              !(await mayAll(
                tx,
                who.organizationId,
                may.access,
                recordsOf(earlier),
                "records.edit",
              ))
            ) {
              // Exactly core's answer for a loan that isn't there, other
              // problems included (Stage 2 review: a different path, or a
              // lone issue, told the two apart): core checks the candidate
              // with a loan ID no loan has in its place.
              const nowhere = newLoanId();
              const probe = withLoan(
                b.book,
                {
                  ...next,
                  items: next.items.map((i) =>
                    i === item ? { ...i, continuesLoanId: nowhere } : i,
                  ),
                },
                b.now,
              );
              return probe.ok
                ? refusal(
                    ["items", next.items.indexOf(item), "continuesLoanId"],
                    "renewal_mismatch",
                    "This item continues no open item of that loan.",
                  )
                : ownIssues(probe.issues);
            }
            // Nor does a renewal carry an item to a loan reaching another
            // site (Stage 2 review): the earlier loan's item is settled by
            // it, so the loan that owes the record now must be one the
            // earlier loan's readers can see.
            if (earlier !== undefined) {
              const sites = await sitesOf(tx, who.organizationId, earlier);
              for (const recordId of recordsOf(next)) {
                const place = await placeOf(tx, who.organizationId, recordId);
                if (place?.siteId == null || !sites.has(place.siteId)) {
                  return refusal(
                    ["loan", "items", next.items.indexOf(item), "continuesLoanId"],
                    "site_added",
                    "A renewal names only records of the sites the loan it continues covers. Record the other site's records on a loan of their own.",
                  );
                }
              }
            }
          }
        }
        const book = withLoan(b.book, next, b.now);
        if (!book.ok) return ownIssues(book.issues);
        return save(tx, book.value, next, may.userId, expected);
      });
    },

    recordLoanMove(context, loanId, input, options) {
      return run("recordLoanMove", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined || expected === 0) return BAD_VERSION();
        if (!hasOnly(input, LOAN_MOVE_KEYS)) {
          return refusal(
            ["move"],
            "invalid_request",
            `A loan move is given as ${LOAN_MOVE_KEYS.join(", ")}.`,
          );
        }
        const b = await readLoanBook(tx, who.organizationId, true);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(
          tx,
          who.organizationId,
          may.access,
          b,
          loanId,
          "records.edit",
        );
        if (!found.ok) return found;
        if (versionOf(b, found.loan.id) !== expected) return CONFLICT();
        const loan = found.loan;
        const recordId = own(input, "recordId");
        const j = loan.items.findIndex((i) => i.recordId === recordId);
        const state = loanState(b.book, loan.id);
        const item = loan.items[j];
        const itemState = state.ok ? state.value.items[j] : undefined;
        if (!isRecordId(recordId) || item === undefined || itemState === undefined) {
          return refusal(
            ["move", "recordId"],
            "not_on_loan",
            "This record isn't one of the loan's items.",
          );
        }
        if (loan.status !== "agreed") {
          return refusal(["loanId"], "not_agreed", `A ${loan.status} loan moves nothing.`);
        }
        if (itemState.settledBy !== null) {
          return refusal(
            ["move", "recordId"],
            "item_settled",
            "This item is settled on this loan; record a new loan for it.",
          );
        }
        const begun = itemState.started !== null || itemState.continues !== null;
        const out = loan.direction === "out";
        const reason = out ? (begun ? "return" : "loan_out") : begun ? "departure" : "placement";
        let fields: Record<string, unknown>;
        if (reason === "loan_out") {
          // Going out needs a consent in force on the day it goes (T-171b2, D-603).
          const movedOn = own(input, "movedOn");
          const day =
            typeof movedOn === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(movedOn)
              ? movedOn
              : (await today(tx, who.organizationId)) || new Date().toISOString().slice(0, 10);
          const nagpra = await nagpraRefusal(tx, who.organizationId, [item.recordId], day, () => [
            "move",
            "recordId",
          ]);
          if (nagpra !== undefined) return nagpra;
          const planned = loanOutMove(
            loan,
            recordId,
            own(input, "locationId"),
            own(input, "movedOn"),
          );
          if (!planned.ok) return { ok: false, issues: planned.issues };
          fields = { ...planned.value };
        } else {
          fields = {
            organizationId: who.organizationId,
            recordId,
            locationId: own(input, "locationId"),
            movedOn: own(input, "movedOn"),
            reason,
          };
        }
        const note = own(input, "note");
        if (note !== undefined) fields.note = note;
        const now = await storageNow(tx);
        const made = createStorageMove(fields as never, new Date(now));
        if (!made.ok) return { ok: false, issues: made.issues };
        const log = withMove(b.log, made.value, new Date(now));
        if (!log.ok) {
          return {
            ok: false,
            issues: log.issues.map((i) => issue(["move"], i.code, i.message)),
          };
        }
        const key = out
          ? begun
            ? "returnMoveId"
            : "loanOutMoveId"
          : begun
            ? "departureMoveId"
            : "arrivalMoveId";
        const items = loan.items.map((i, k) => (k === j ? { ...i, [key]: made.value.id } : i));
        const next = { ...loan, items } as Loan;
        const moved = reindexLoans(b.book, log.value);
        if (!moved.ok) return UNREADABLE();
        const trouble = otherLoanTrouble(b.book, moved.value, loan.id);
        if (trouble !== undefined) return trouble;
        const book = withLoan(moved.value, next, new Date(now));
        if (!book.ok) return ownIssues(book.issues);
        const written = await insertStorageMove(
          tx,
          who.organizationId,
          made.value.id,
          made.value,
          may.userId,
          made.value.recordedAt,
        );
        if (!written.ok) {
          return moveRefusal(
            written.code,
            ["move", "locationId"],
            UNKNOWN_RECORD(["move", "recordId"]),
          );
        }
        const saved = await save(tx, book.value, next, may.userId, expected);
        if (!saved.ok) return saved;
        let fitWarning: FitToMove | null = null;
        if (reason === "loan_out") {
          const checks = await conditionLogOf(tx, who.organizationId, [recordId]);
          const fit =
            checks === undefined
              ? undefined
              : fitToMove(checks, recordId, { on: made.value.movedOn });
          if (fit?.ok && !fit.value.fit) {
            fitWarning = await shownFit(tx, who.organizationId, may.access, b, fit.value);
          }
        }
        return {
          ok: true,
          value: Object.freeze({ move: made.value, loan: saved.value, fitWarning }),
        };
      });
    },

    renewLoan(context, loanId, input, options) {
      return run("renewLoan", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined || expected === 0) return BAD_VERSION();
        if (!hasOnly(input, RENEWAL_KEYS)) {
          return refusal(
            ["renewal"],
            "invalid_request",
            `A renewal is given as ${RENEWAL_KEYS.join(", ")}.`,
          );
        }
        const b = await readLoanBook(tx, who.organizationId, true);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(
          tx,
          who.organizationId,
          may.access,
          b,
          loanId,
          "records.edit",
        );
        if (!found.ok) return found;
        const earlier = found.loan;
        if (versionOf(b, earlier.id) !== expected) return CONFLICT();
        if (earlier.status !== "agreed") {
          return refusal(["loanId"], "not_agreed", `A ${earlier.status} loan isn't renewed.`);
        }
        const state = loanState(b.book, earlier.id);
        if (!state.ok) return UNREADABLE();
        const open = new Set<string>(state.value.items.filter((i) => i.out).map((i) => i.recordId));
        const asked = own(input, "recordIds");
        let chosen = open;
        if (asked !== undefined) {
          if (!Array.isArray(asked) || asked.length === 0) {
            return refusal(
              ["renewal", "recordIds"],
              "required",
              "Choose at least one item to renew.",
            );
          }
          const at = (asked as unknown[]).findIndex((r) => typeof r !== "string" || !open.has(r));
          if (at !== -1) {
            return refusal(
              ["renewal", "recordIds", at],
              "not_open",
              earlier.direction === "out"
                ? "Only an item that is away on this loan and not settled is renewed."
                : "Only an item that is here on this loan and not settled is renewed.",
            );
          }
          chosen = new Set(asked as string[]);
        }
        if (chosen.size === 0) {
          return refusal(
            ["loanId"],
            "nothing_to_renew",
            earlier.direction === "out"
              ? "Nothing on this loan is still away."
              : "Nothing on this loan is still here.",
          );
        }
        const endOn = own(input, "endOn");
        if (typeof endOn === "string" && endOn <= earlier.endOn) {
          return refusal(
            ["renewal", "endOn"],
            "not_later",
            "A renewal ends later than the loan it continues.",
          );
        }
        // The rest of the agreement goes on as it was, whatever else a loan
        // holds, unless the renewal says otherwise (null drops it). What it
        // must give and doesn't is missing, never the earlier loan's.
        const agreedOn = own(input, "agreedOn");
        const authorisedBy = own(input, "authorisedBy");
        const fields: Record<string, unknown> = {
          ...earlier,
          id: newLoanId(),
          number: own(input, "number"),
          beginOn: own(input, "beginOn"),
          endOn,
          status: "agreed",
          statusOn: agreedOn,
          authorisedBy,
          authorisedOn: authorisedBy === undefined ? undefined : agreedOn,
          note: own(input, "note"),
          items: earlier.items
            .filter((i) => chosen.has(i.recordId))
            .map((i) => ({
              recordId: i.recordId,
              continuesLoanId: earlier.id,
              ...("lenderNumber" in i ? { lenderNumber: i.lenderNumber } : {}),
            })),
        };
        for (const key of CARRIED_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value ?? undefined;
        }
        const candidate = Object.fromEntries(
          Object.entries(fields).filter(([, value]) => value !== undefined),
        );
        const checked = validateLoan(candidate, b.now);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const renewed = checked.value;
        let base = b.book;
        let moves: readonly StorageMove[] = [];
        if (renewed.direction === "out") {
          const dated = await dueAgain(
            tx,
            b,
            renewed,
            renewed.items.map((i) => i.recordId),
            agreedOn,
            `Loan ${renewed.number}, renewing loan ${earlier.number}`,
          );
          if (!dated.ok) return dated;
          const trouble = otherLoanTrouble(b.book, dated.book, earlier.id);
          if (trouble !== undefined) return trouble;
          base = dated.book;
          moves = dated.moves;
        }
        const book = withLoan(base, renewed, b.now);
        if (!book.ok) return ownIssues(book.issues);
        const wrong = await writeMoves(tx, who.organizationId, moves, may.userId);
        if (wrong !== undefined) return wrong;
        return save(tx, book.value, renewed, may.userId, 0);
      });
    },

    extendLoan(context, loanId, input, options) {
      return run("extendLoan", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const expected = expectedOf(own(options, "expectedVersion"));
        if (expected === undefined || expected === 0) return BAD_VERSION();
        if (!hasOnly(input, EXTENSION_KEYS)) {
          return refusal(
            ["extension"],
            "invalid_request",
            `An extension is given as ${EXTENSION_KEYS.join(", ")}.`,
          );
        }
        const b = await readLoanBook(tx, who.organizationId, true);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(
          tx,
          who.organizationId,
          may.access,
          b,
          loanId,
          "records.edit",
        );
        if (!found.ok) return found;
        const loan = found.loan;
        if (versionOf(b, loan.id) !== expected) return CONFLICT();
        if (loan.direction !== "out") {
          return refusal(["loanId"], "not_a_loan_out", "Only a loan out is extended here.");
        }
        if (loan.status !== "agreed") {
          return refusal(["loanId"], "not_agreed", `A ${loan.status} loan isn't extended.`);
        }
        const state = loanState(b.book, loan.id);
        if (!state.ok) return UNREADABLE();
        if (state.value.unsettled.length === 0) {
          return refusal(["loanId"], "nothing_to_extend", "Everything on this loan is settled.");
        }
        const endOn = own(input, "endOn");
        const away = state.value.items.filter((i) => i.out);
        if (
          typeof endOn === "string" &&
          (endOn < loan.endOn || (endOn === loan.endOn && away.every((i) => i.dueMatchesLoan)))
        ) {
          return refusal(
            ["extension", "endOn"],
            "not_later",
            "An extension ends later than the loan does now.",
          );
        }
        const checked = validateLoan({ ...loan, endOn: endOn ?? null }, b.now);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const next = checked.value;
        const said = own(input, "note");
        const dated = await dueAgain(
          tx,
          b,
          next,
          away.map((i) => i.recordId),
          own(input, "agreedOn"),
          typeof said === "string" && said.trim() !== ""
            ? said.trim()
            : `Loan ${loan.number} extended to ${next.endOn}`,
        );
        if (!dated.ok) return dated;
        const trouble = otherLoanTrouble(b.book, dated.book, loan.id);
        if (trouble !== undefined) return trouble;
        const book = withLoan(dated.book, next, dated.now);
        if (!book.ok) return ownIssues(book.issues);
        const wrong = await writeMoves(tx, who.organizationId, dated.moves, may.userId);
        if (wrong !== undefined) return wrong;
        const saved = await save(tx, book.value, next, may.userId, expected);
        return saved.ok
          ? {
              ok: true,
              value: Object.freeze({ loan: saved.value, moves: Object.freeze(dated.moves) }),
            }
          : saved;
      });
    },

    loanKeepChoices(context, loanId, recordId) {
      return run("loanKeepChoices", context, async (tx, who) => {
        const org = who.organizationId;
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.edit")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, org, false);
        if (b === undefined) return UNREADABLE();
        const found = await visibleLoan(tx, org, may.access, b, loanId, "records.edit");
        if (!found.ok) return found;
        // Which accessions name a record is the donor register's (D-036).
        if (!holdsSomewhere(may.access, "donors.view")) return NOT_PERMITTED();
        if (
          found.loan.direction !== "in" ||
          !isRecordId(recordId) ||
          !found.loan.items.some((i) => i.recordId === recordId)
        ) {
          return UNKNOWN_RECORD();
        }
        const { accessionConnected, donorSites } = await import("./accessions.js");
        const sites = donorSites(may.access, "donors.view");
        const out: KeepChoice[] = [];
        for (const definition of await readAccessionsNaming(tx, org, recordId)) {
          if (!(await accessionConnected(tx, org, sites, definition))) continue;
          const a = definition as Accession;
          out.push(
            Object.freeze({
              accessionId: a.id,
              number: a.number.value,
              receivedOn: a.receivedOn,
            }),
          );
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    overdueLoans(context) {
      return run("overdueLoans", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, who.organizationId, false);
        if (b === undefined) return UNREADABLE();
        const late = overdueLoans(b.book, await today(tx, who.organizationId));
        if (!late.ok) {
          return refusal(["today"], "unreadable_loans", "Today's date can't be worked out now.");
        }
        const out: (LoanState | RestrictedLoanState)[] = [];
        await loadPlaces(
          tx,
          who.organizationId,
          may.access,
          late.value.flatMap((s) => recordsOf(s.loan)),
        );
        for (const state of late.value) {
          if (
            await mayAll(tx, who.organizationId, may.access, recordsOf(state.loan), "records.view")
          ) {
            out.push(
              (await mayAll(
                tx,
                who.organizationId,
                may.access,
                recordsOf(state.loan),
                "records.edit",
              ))
                ? state
                : restrictState(state, await unseenEarlier(tx, who, may.access, b, state.loan)),
            );
          }
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    unexplainedLoanMoves(context) {
      return run("unexplainedLoanMoves", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        const b = await readLoanBook(tx, who.organizationId, false);
        if (b === undefined) return UNREADABLE();
        const gone = unexplainedDepartures(b.book);
        const sent = unexplainedLoanMoves(b.book);
        const came = unexplainedArrivals(b.book);
        if (!gone.ok || !sent.ok || !came.ok) return UNREADABLE();
        // A departure an object exit links is explained by that exit (T-168b2, D-354).
        const byExit = new Set(
          (
            await tx.rows<{ move_id: string | null }>(sql`
              SELECT m.value ->> 'moveId' AS move_id
              FROM public.exits AS e,
                   jsonb_array_elements(COALESCE(e.definition -> 'moves', '[]'::jsonb)) AS m(value)
              WHERE e.organization_id = ${who.organizationId}::uuid`)
          ).map((r) => r.move_id),
        );
        const visible = async (moves: readonly StorageMove[]): Promise<StorageMove[]> => {
          const kept: StorageMove[] = [];
          await loadPlaces(
            tx,
            who.organizationId,
            may.access,
            moves.map((m) => m.recordId),
          );
          for (const m of moves) {
            if (byExit.has(m.id)) continue;
            if (await mayAll(tx, who.organizationId, may.access, [m.recordId], "records.view")) {
              kept.push(m);
            }
          }
          return kept;
        };
        return {
          ok: true,
          value: Object.freeze({
            departures: Object.freeze(await visible(gone.value)),
            loanOutMoves: Object.freeze(await visible(sent.value)),
            arrivals: Object.freeze(await visible(came.value)),
          }),
        };
      });
    },

    titlesOfRecords(context, recordIds) {
      return run("titlesOfRecords", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!holdsSomewhere(may.access, "records.view")) return NOT_PERMITTED();
        if (
          !Array.isArray(recordIds) ||
          recordIds.length < 1 ||
          recordIds.length > MAX_TITLES_ASKED ||
          !recordIds.every((id): id is RecordId => isRecordId(id))
        ) {
          return refusal(
            ["recordIds"],
            "invalid_list",
            `Give 1 to ${String(MAX_TITLES_ASKED)} record IDs.`,
          );
        }
        // Loaded when asked: the loan book itself never needs it.
        const { visibleTitles } = await import("./date-reminders.js");
        const titles = await visibleTitles(tx, who.organizationId, may.access, recordIds);
        return { ok: true, value: Object.freeze(Object.fromEntries(titles)) };
      });
    },

    recordConditionCheck(context, input, newId) {
      return run("recordConditionCheck", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!hasOnly(input, CHECK_KEYS)) {
          return refusal(
            ["check"],
            "invalid_request",
            `A condition check is given as ${CHECK_KEYS.join(", ")}.`,
          );
        }
        const recordId = own(input, "recordId");
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        const place = await readRecordPlace(tx, who.organizationId, recordId);
        if (place === undefined) return UNKNOWN_RECORD();
        if (!(await mayAll(tx, who.organizationId, may.access, [recordId], "records.edit"))) {
          return (await mayAll(tx, who.organizationId, may.access, [recordId], "records.view"))
            ? NOT_PERMITTED()
            : UNKNOWN_RECORD();
        }
        const checkerId = own(input, "checkerId");
        if (checkerId !== undefined) {
          const checker = isRecordId(checkerId)
            ? await readRecordPlace(tx, who.organizationId, checkerId)
            : undefined;
          if (
            checker?.kind !== "agent" ||
            !(await mayAll(
              tx,
              who.organizationId,
              may.access,
              [checkerId as RecordId],
              "records.view",
            ))
          ) {
            return refusal(["checkerId"], "unknown_agent", "The checker is an agent record.");
          }
        }
        const loanId = own(input, "loanId");
        if (loanId !== undefined) {
          // Under the storage lock: a check naming a loan is checked against
          // the stored loans. One naming none reads no loans or moves (S-1791).
          const b = await readLoanBook(tx, who.organizationId, true);
          if (b === undefined) return UNREADABLE();
          const loan = isLoanId(loanId) ? loanById(b.book, loanId) : undefined;
          // Only a loan the person may see (review fix: no yes/no oracle).
          const seen =
            loan !== undefined &&
            (await mayAll(tx, who.organizationId, may.access, recordsOf(loan), "records.view"));
          if (!seen || !loan.items.some((i) => i.recordId === recordId)) {
            return refusal(
              ["loanId"],
              "unknown_loan",
              "The loan a check is made for is one of ours listing this record.",
            );
          }
        }
        const fields: Record<string, unknown> = { organizationId: who.organizationId };
        for (const key of CHECK_KEYS) {
          const value = own(input, key);
          if (value !== undefined) fields[key] = value;
        }
        const now = new Date(await storageNow(tx));
        const created = createConditionCheck(fields as never, now);
        if (!created.ok) return { ok: false, issues: created.issues };
        const made = {
          value:
            newId === undefined
              ? created.value
              : Object.freeze({ ...created.value, id: newId as ConditionCheck["id"] }),
        };
        const checks = await conditionLogOf(tx, who.organizationId, [recordId]);
        if (checks === undefined) {
          return refusal(["checks"], "unreadable_checks", "The stored checks can't be read now.");
        }
        const next = withConditionCheck(checks, made.value, now);
        if (!next.ok) return { ok: false, issues: next.issues };
        const saved = await insertConditionCheck(
          tx,
          who.organizationId,
          made.value.id,
          made.value,
          may.userId,
          made.value.recordedAt,
        );
        if (!saved.ok) return UNKNOWN_RECORD();
        return { ok: true, value: made.value };
      });
    },

    conditionHistory(context, recordId) {
      return run("conditionHistory", context, async (tx, who) => {
        const may = await accessOf(tx, who);
        if (!may.ok) return may;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD();
        const place = await readRecordPlace(tx, who.organizationId, recordId);
        if (place === undefined) return UNKNOWN_RECORD();
        if (!(await mayAll(tx, who.organizationId, may.access, [recordId], "records.view"))) {
          return UNKNOWN_RECORD();
        }
        const checks = await conditionLogOf(tx, who.organizationId, [recordId]);
        if (checks === undefined) {
          return refusal(["checks"], "unreadable_checks", "The stored checks can't be read now.");
        }
        const history = conditionHistory(checks, recordId);
        const fit = fitToMove(checks, recordId, { on: await today(tx, who.organizationId) });
        if (!history.ok || !fit.ok) {
          return refusal(["checks"], "unreadable_checks", "The stored checks can't be read now.");
        }
        // A check names the loan it was made for; a reader who may not see
        // that loan (another site's records on it, or no longer there) is
        // not told it exists (D-196, T-018b's review).
        let shown: readonly ConditionCheck[] = history.value;
        let fitShown: FitToMove = fit.value;
        if (history.value.some((c) => c.loanId !== undefined)) {
          const b = await readLoanBook(tx, who.organizationId, false);
          if (b === undefined) return UNREADABLE();
          const seen = new Map<string, boolean>();
          const kept: ConditionCheck[] = [];
          for (const check of history.value) {
            if (check.loanId === undefined) {
              kept.push(check);
              continue;
            }
            let ok = seen.get(check.loanId);
            if (ok === undefined) {
              const loan = loanById(b.book, check.loanId);
              ok =
                loan !== undefined &&
                (await mayAll(tx, who.organizationId, may.access, recordsOf(loan), "records.view"));
              seen.set(check.loanId, ok);
            }
            if (ok) kept.push(check);
            else kept.push(withoutLoan(check));
          }
          shown = kept;
          // The check the answer is based on is one of them (or an older
          // one with the same loan): the same rule.
          const basis = fit.value.check;
          if (basis?.loanId !== undefined && seen.get(basis.loanId) !== true) {
            fitShown = Object.freeze({ ...fit.value, check: withoutLoan(basis) });
          }
        }
        return {
          ok: true,
          value: Object.freeze({ checks: Object.freeze(shown), fitToday: fitShown }),
        };
      });
    },
  };
}
