/**
 * What the loan move wizards know (S-472, S-474): which loans have an item
 * to move at a stage, the answers and how they read back, and the save
 * itself: one move per item through `POST /api/loans/:id/moves`, each saved
 * with the loan's own link to it, then one condition check per item moved.
 * No React here, so the rules are tested on their own.
 */
import { api, serverWords } from "../api";
import { saveLocation, type StorageView } from "../storage/queries";
import type { FilledAgreement, LoanItemState, LoanView } from "../loans/model";
import { CONDITION_CHOICES } from "./AddLoan";
import { WizardProblem, type WizardStep } from "./model";
import { t } from "../i18n";

/**
 * `send`: our items leave for the borrower. `receive`: borrowed items arrive
 * (S-474). `return`: a loan's items go back where they came from.
 */
export type LoanStage = "send" | "receive" | "return";

export interface MovingItem {
  readonly recordId: string;
  readonly title: string;
  /** "yes" when it moves now. */
  readonly going: string;
  /** "", good, fair or needs_conservation: what the check found. */
  readonly condition: string;
  readonly note: string;
}

export interface LoanMoveAnswers {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly direction: string;
  /** The borrower or lender, by record and name. */
  readonly agentId: string;
  readonly otherParty: string;
  readonly items: readonly MovingItem[];
  readonly checkedBy: string;
  /** An existing place, or "" with `newPlace` naming one to add for the other party. */
  readonly placeId: string;
  readonly placeLabel: string;
  readonly newPlace: string;
  readonly movedOn: string;
  readonly note: string;
  /** Receiving: the entry number of the intake it makes, "" for none, and how it came. */
  readonly entryNumber: string;
  readonly method: string;
}

export const EMPTY_MOVE: LoanMoveAnswers = Object.freeze({
  loanId: "",
  loanNumber: "",
  direction: "",
  agentId: "",
  otherParty: "",
  items: [],
  checkedBy: "",
  placeId: "",
  placeLabel: "",
  newPlace: "",
  movedOn: "",
  note: "",
  entryNumber: "",
  method: "",
});

/** The items of a loan that can move at `stage`: never sent yet, or out and owed. */
export function movableItems(view: LoanView, stage: LoanStage): readonly LoanItemState[] {
  if (view.restricted || view.loan.status !== "agreed") return [];
  if (stage !== "return") {
    // An item continued from an earlier loan is here already.
    return view.loan.direction !== (stage === "send" ? "out" : "in")
      ? []
      : view.state.items.filter(
          (i) => i.started === null && i.settledBy === null && i.continues === null,
        );
  }
  return view.state.items.filter((i) => i.out && i.settledBy === null);
}

/** Whether the items go to the other party (sent out, or a borrowed thing going back). */
export function goesToOther(stage: LoanStage, direction: string): boolean {
  return stage === "send" || (stage === "return" && direction === "in");
}

/** The answers a chosen loan starts with: every item that can move, going. */
export function answersFor(
  view: LoanView,
  paper: FilledAgreement,
  stage: LoanStage,
  today: string,
): LoanMoveAnswers {
  const titles = new Map(
    paper.items.map((i) => [
      i.recordId,
      i.lenderNumber === undefined ? i.title : `${i.title} (${i.lenderNumber})`,
    ]),
  );
  return {
    ...EMPTY_MOVE,
    loanId: view.loan.id,
    loanNumber: view.loan.number,
    direction: view.loan.direction,
    agentId: view.loan.agentId ?? "",
    otherParty: paper.otherParty,
    movedOn: today,
    items: movableItems(view, stage).map((i) => ({
      recordId: i.recordId,
      title: titles.get(i.recordId) ?? "",
      going: "yes",
      condition: "",
      note: "",
    })),
  };
}

/** The answers with only `recordId` going, when it is one of the items; else as given. */
export function onlyItem(a: LoanMoveAnswers, recordId: string | null): LoanMoveAnswers {
  return !a.items.some((i) => i.recordId === recordId)
    ? a
    : {
        ...a,
        items: a.items.map((i) => ({ ...i, going: i.recordId === recordId ? "yes" : "" })),
      };
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeLoanMove(raw: unknown): LoanMoveAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY_MOVE };
  for (const k of Object.keys(EMPTY_MOVE)) {
    if (k === "items" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 2000);
  }
  if (a.items !== undefined) {
    if (!Array.isArray(a.items)) return undefined;
    const items: MovingItem[] = [];
    for (const i of a.items as unknown[]) {
      if (typeof i !== "object" || i === null) return undefined;
      const item: Record<string, string> = {};
      for (const k of ["recordId", "title", "going", "condition", "note"]) {
        const v = (i as Record<string, unknown>)[k] ?? "";
        if (typeof v !== "string") return undefined;
        item[k] = v.slice(0, 2000);
      }
      items.push(item as unknown as MovingItem);
    }
    out.items = items.slice(0, 500);
  }
  return out as unknown as LoanMoveAnswers;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function conditionLabel(condition: string): string {
  return CONDITION_CHOICES.find((c) => c.id === condition)?.label ?? condition;
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function loanMoveAnswerText(step: WizardStep, a: LoanMoveAnswers): string {
  const going = a.items.filter((i) => i.going === "yes");
  switch (step.key) {
    case "loan":
      return a.loanId === ""
        ? ""
        : t("admin.wizard.loan_move_rules.loan_loan_number_what", {
            loanNumber: a.loanNumber,
            what: a.otherParty === "" ? "" : `, ${a.otherParty}`,
          });
    case "items":
      return going.map((i) => i.title || i.recordId).join("; ");
    case "condition": {
      const checked = going.filter((i) => i.condition !== "");
      return checked.length === 0 || a.checkedBy.trim() === ""
        ? ""
        : t("admin.wizard.loan_move_rules.checked_checked_by_checked_by", {
            checked: checked
              .map((i) => `${i.title || i.recordId}: ${conditionLabel(i.condition)}`)
              .join("; "),
            checkedBy: a.checkedBy.trim(),
          });
    }
    case "place":
      return a.placeId === "" ? a.newPlace.trim() : a.placeLabel || a.placeId;
    case "day":
      return DAY.test(a.movedOn) ? a.movedOn : "";
    case "how":
      return a.note.trim();
    case "entry":
      return a.entryNumber.trim();
    default:
      return "";
  }
}

/** The check made on one item moving, as `POST /api/records/:id/condition-checks` takes it. */
export function moveChecks(
  a: LoanMoveAnswers,
  notSure: readonly string[],
  stage: LoanStage,
): { readonly recordId: string; readonly check: Record<string, unknown> }[] {
  if (notSure.includes("condition") || a.checkedBy.trim() === "") return [];
  return a.items
    .filter((i) => i.going === "yes" && i.condition !== "")
    .map((i) => ({
      recordId: i.recordId,
      check: {
        checkedOn: a.movedOn,
        checkedBy: a.checkedBy.trim(),
        condition: i.condition,
        reason: stage === "send" ? "loan_out" : stage === "receive" ? "loan_in" : "loan_return",
        loanId: a.loanId,
        ...(i.note.trim() === "" ? {} : { note: i.note.trim() }),
      },
    }));
}

const RANK: Readonly<Record<string, number>> = { good: 0, fair: 1, needs_conservation: 2 };

/** Whether `now` is a worse condition than `before`. */
export function isWorse(before: string | undefined, now: string): boolean {
  const a = before === undefined ? undefined : RANK[before];
  const b = RANK[now];
  return a !== undefined && b !== undefined && b > a;
}

/** One saved condition check, as `GET /api/records/:id/condition-checks` gives it. */
export interface SavedCheck {
  readonly checkedOn: string;
  readonly checkedBy: string;
  readonly condition: string;
  readonly reason: string;
  readonly loanId?: string;
  readonly note?: string;
  readonly recordedAt: string;
}

/** The newest check for `loanId` made for one of `reasons`. */
export function checkForLoan(
  checks: readonly SavedCheck[],
  loanId: string,
  reasons: readonly string[],
): SavedCheck | undefined {
  return checks
    .filter((c) => c.loanId === loanId && reasons.includes(c.reason))
    .sort((x, y) =>
      `${x.checkedOn} ${x.recordedAt}` < `${y.checkedOn} ${y.recordedAt}` ? 1 : -1,
    )[0];
}

export interface LoanMoveOutcome {
  readonly moved: readonly MovingItem[];
  readonly refused: readonly { readonly title: string; readonly problem: string }[];
  /** Items whose condition check wasn't saved. */
  readonly unchecked: readonly string[];
  /** Returning to a lender: intakes that couldn't be marked returned, by number. */
  readonly openIntakes: readonly string[];
  /** Receiving: the intake made, or why it wasn't. */
  readonly intake?: { readonly id: string; readonly number: string } | { readonly problem: string };
  /** Where the loan stands after the last move (`returned` when everything is back). */
  readonly phase: string;
}

/** The intake for what arrived, as `POST /api/intakes` takes it (S-474). */
export function arrivalIntake(
  a: LoanMoveAnswers,
  arrived: readonly MovingItem[],
  view: LoanView,
  siteId: string,
): Record<string, unknown> {
  return {
    siteId,
    number: a.entryNumber.trim(),
    status: "open",
    enteredOn: a.movedOn,
    reason: "loan_in",
    ...(a.method === "" ? {} : { method: a.method }),
    owner: { recordId: a.agentId, ...(a.otherParty === "" ? {} : { name: a.otherParty }) },
    objects: arrived.map((i) => ({
      description: (i.title || i.recordId).slice(0, 200),
      recordId: i.recordId,
      ...(i.condition === "" ? {} : { condition: conditionLabel(i.condition) }),
    })),
    returnBy: view.loan.endOn,
    loanId: a.loanId,
  };
}

/** An intake as this wizard reads it. */
interface IntakeView {
  readonly intake: {
    readonly id: string;
    readonly number: string;
    readonly status: string;
    readonly loanId?: string;
    readonly objects: readonly { readonly recordId?: string }[];
    readonly [key: string]: unknown;
  };
  readonly version: number;
}

/**
 * The open intakes a loan's things came in on, marked returned once every
 * thing on them has gone back to the lender (S-474). Someone without Donor
 * relations can't see intakes: nothing is marked, and nothing is said.
 */
async function closeIntakes(loan: LoanView, movedOn: string): Promise<readonly string[]> {
  let open: readonly IntakeView[];
  try {
    open = (await api<{ intakes: readonly IntakeView[] }>("/api/intakes")).intakes.filter(
      (v) => v.intake.loanId === loan.loan.id && v.intake.status === "open",
    );
  } catch {
    return [];
  }
  const gone = new Set(
    loan.state.items.filter((i) => i.settledBy === "departed").map((i) => i.recordId),
  );
  const unmarked: string[] = [];
  for (const v of open) {
    if (!v.intake.objects.every((o) => o.recordId !== undefined && gone.has(o.recordId))) continue;
    const rest = Object.fromEntries(
      Object.entries(v.intake).filter(([k]) => k !== "id" && k !== "organizationId"),
    );
    try {
      await api(`/api/intakes/${encodeURIComponent(v.intake.id)}`, {
        method: "PUT",
        body: { intake: { ...rest, status: "returned", returnedOn: movedOn } },
        ifMatch: v.version,
      });
    } catch {
      unmarked.push(v.intake.number);
    }
  }
  return unmarked;
}

/**
 * Carries the answers out: the other party's new place first, when one is
 * named, then each item's move, then its check. A move that is refused is
 * said and the others go on; when none could be made nothing was saved, and
 * the wizard stays open with the server's words. A check that fails is said,
 * never retried by moving the item again.
 */
export async function carryOutLoanMove(
  a: LoanMoveAnswers,
  notSure: readonly string[],
  stage: LoanStage,
  siteId: string,
): Promise<LoanMoveOutcome> {
  const enc = encodeURIComponent;
  let placeId = a.placeId;
  if (placeId === "") {
    // Saved on an earlier try, or added by someone meanwhile: used, not made twice.
    const name = a.newPlace.trim().toLowerCase();
    const known = (await api<StorageView>("/api/storage")).locations.find(
      (l) =>
        l.location.kind === "external" &&
        l.location.agentId === a.agentId &&
        l.location.name.trim().toLowerCase() === name,
    );
    placeId = known?.location.id ?? "";
  }
  if (placeId === "") {
    const made = await saveLocation(
      null,
      { kind: "external", name: a.newPlace.trim(), agentId: a.agentId },
      0,
    );
    placeId = made.location.id;
  }
  let loan = await api<LoanView>(`/api/loans/${enc(a.loanId)}`);
  const moved: MovingItem[] = [];
  const refused: { title: string; problem: string }[] = [];
  for (const item of a.items) {
    if (item.going !== "yes") continue;
    try {
      const reply = await api<{ loan: LoanView }>(`/api/loans/${enc(a.loanId)}/moves`, {
        method: "POST",
        body: {
          move: {
            recordId: item.recordId,
            locationId: placeId,
            movedOn: a.movedOn,
            ...(notSure.includes("how") || a.note.trim() === "" ? {} : { note: a.note.trim() }),
          },
        },
        ifMatch: loan.version,
      });
      loan = reply.loan;
      moved.push(item);
    } catch (error) {
      refused.push({ title: item.title || item.recordId, problem: serverWords(error) });
    }
  }
  if (moved.length === 0) {
    throw new WizardProblem(
      refused.length === 0
        ? t("admin.wizard.loan_move_rules.choose_at_least_one_item_to")
        : t("admin.wizard.loan_move_rules.nothing_was_moved_problem", {
            problem: refused.map((r) => `${r.title}: ${r.problem}`).join(" "),
          }),
    );
  }
  const unchecked: string[] = [];
  for (const c of moveChecks(a, notSure, stage)) {
    const item = moved.find((m) => m.recordId === c.recordId);
    if (item === undefined) continue;
    try {
      await api(`/api/records/${enc(c.recordId)}/condition-checks`, {
        method: "POST",
        body: { check: c.check },
      });
    } catch {
      unchecked.push(item.title || item.recordId);
    }
  }
  let intake: LoanMoveOutcome["intake"];
  if (stage === "receive" && !notSure.includes("entry") && a.entryNumber.trim() !== "") {
    try {
      const made = await api<{ intake: { id: string; number: string } }>("/api/intakes", {
        method: "POST",
        body: { intake: arrivalIntake(a, moved, loan, siteId) },
      });
      intake = { id: made.intake.id, number: made.intake.number };
    } catch (error) {
      intake = { problem: serverWords(error) };
    }
  }
  const openIntakes =
    stage === "return" && loan.loan.direction === "in" ? await closeIntakes(loan, a.movedOn) : [];
  return {
    moved,
    refused,
    unchecked,
    openIntakes,
    ...(intake === undefined ? {} : { intake }),
    phase: loan.state.phase,
  };
}
