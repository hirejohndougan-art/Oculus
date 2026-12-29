/**
 * Museum procedure wizards (T-191): "Object entry" and "Object exit", the
 * Spectrum procedures for anything that arrives before it is accessioned or
 * leaves for any reason, as guided paths on the wizard framework (T-179).
 * Each saves through the ordinary route (`POST /api/intakes`,
 * `POST /api/exits`), so the server's checks and the person's rights apply;
 * the receipt, the move out of the building, the return and the accession
 * are on the intake's or exit's own page. The order follows Spectrum 5.1's
 * object entry and object exit procedures (a reference only; no text is
 * copied). Moving objects and deaccession are the other two procedures of
 * T-191, built as their own wizards (S-475: GuidedMove.tsx and
 * GuidedDeaccession.tsx).
 *
 * A condition check (S-475, as T-184's loan wizard does): entry and exit
 * each ask whether the catalogued items were checked, and record one check
 * per catalogued item through `POST /api/records/:id/condition-checks`
 * after the intake or exit is saved. A check that fails then is said so,
 * never retried by saving the intake or exit again.
 */
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { CONDITION_CHOICES, DayInput, todayText } from "./AddLoan";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import type { WizardStep } from "./model";

export const ADD_OBJECT_ENTRY = "add-object-entry";
export const ADD_OBJECT_EXIT = "add-object-exit";

/** The longest notes (core's `MAX_STORAGE_NOTE_LENGTH`). */
const MAX_NOTES = 2_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface Thing {
  readonly description: string;
  readonly count: string;
  readonly condition: string;
  /** The catalog record, when it is one already. */
  readonly recordId: string;
}

const BLANK: Thing = Object.freeze({ description: "", count: "1", condition: "", recordId: "" });

/** The reasons, in plain words, for an object coming in. */
export const ENTRY_REASONS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "enquiry",
    get label() {
      return t("admin.wizard.object_movement.an_enquiry");
    },
  },
  {
    id: "identification",
    get label() {
      return t("admin.wizard.object_movement.to_be_identified");
    },
  },
  {
    id: "offered_as_gift",
    get label() {
      return t("admin.wizard.object_movement.offered_as_a_gift");
    },
  },
  {
    id: "offered_for_sale",
    get label() {
      return t("admin.wizard.object_movement.offered_for_sale");
    },
  },
  {
    id: "deposit",
    get label() {
      return t("admin.wizard.object_movement.a_deposit_for_a_while");
    },
  },
  {
    id: "loan_in",
    get label() {
      return t("admin.wizard.object_movement.a_loan_in");
    },
  },
  {
    id: "commission",
    get label() {
      return t("admin.wizard.object_movement.a_commission");
    },
  },
  {
    id: "found_in_collection",
    get label() {
      return t("admin.wizard.object_movement.found_in_the_collection");
    },
  },
  {
    id: "other",
    get label() {
      return t("admin.wizard.object_movement.something_else");
    },
  },
];

export const ENTRY_METHODS: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "in_person",
    get label() {
      return t("admin.wizard.object_movement.brought_in_person");
    },
  },
  {
    id: "post",
    get label() {
      return t("admin.wizard.object_movement.by_post");
    },
  },
  {
    id: "courier",
    get label() {
      return t("admin.wizard.object_movement.by_courier");
    },
  },
  {
    id: "collected",
    get label() {
      return t("admin.wizard.object_movement.collected_by_staff");
    },
  },
  {
    id: "found",
    get label() {
      return t("admin.wizard.object_movement.found");
    },
  },
];

/** The reasons for an object leaving; the first four are for good. */
export const EXIT_REASON_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "return_to_owner",
    get label() {
      return t("admin.wizard.object_movement.going_back_to_its_owner");
    },
  },
  {
    id: "transfer",
    get label() {
      return t("admin.wizard.object_movement.transferred_to_another_place_for_good");
    },
  },
  {
    id: "disposal",
    get label() {
      return t("admin.wizard.object_movement.disposal");
    },
  },
  {
    id: "sale",
    get label() {
      return t("admin.wizard.object_movement.sold");
    },
  },
  {
    id: "conservation",
    get label() {
      return t("admin.wizard.object_movement.to_conservation_off_site_it_comes");
    },
  },
  {
    id: "photography",
    get label() {
      return t("admin.wizard.object_movement.for_photography_it_comes_back");
    },
  },
  {
    id: "research",
    get label() {
      return t("admin.wizard.object_movement.for_research_it_comes_back");
    },
  },
  {
    id: "other",
    get label() {
      return t("admin.wizard.object_movement.something_else_it_comes_back");
    },
  },
];

/** Whether a reason for leaving means it comes back. */
export function comesBack(reason: string): boolean {
  return ["conservation", "photography", "research", "other"].includes(reason);
}

function readThings(raw: unknown): Thing[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Thing[] = [];
  for (const x of raw as unknown[]) {
    if (typeof x !== "object" || x === null) return undefined;
    const o = x as Record<string, unknown>;
    const text = (k: string): string | undefined =>
      o[k] === undefined ? "" : typeof o[k] === "string" ? o[k].slice(0, 500) : undefined;
    const description = text("description");
    const count = text("count");
    const condition = text("condition");
    const recordId = text("recordId");
    if (
      description === undefined ||
      count === undefined ||
      condition === undefined ||
      recordId === undefined
    ) {
      return undefined;
    }
    out.push({ description, count: count || "1", condition, recordId });
  }
  return out.slice(0, 200);
}

/** The things that were described (or picked), as the intake and exit routes take them. */
export function thingsBody(things: readonly Thing[]): Record<string, unknown>[] {
  return things
    .filter((x) => x.description.trim() !== "" || x.recordId !== "")
    .map((x) => {
      const n = Number.parseInt(x.count, 10);
      return {
        description: x.description.trim(),
        ...(Number.isInteger(n) && n > 1 ? { count: n } : {}),
        ...(x.recordId === "" ? {} : { recordId: x.recordId }),
        ...(x.condition.trim() === "" ? {} : { condition: x.condition.trim() }),
      };
    });
}

function ThingsEditor(props: {
  readonly things: readonly Thing[];
  readonly onChange: (things: readonly Thing[]) => void;
  readonly pick: boolean;
}) {
  const { things, onChange } = props;
  const change = (i: number, patch: Partial<Thing>) => {
    onChange(things.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  };
  return (
    <>
      {things.map((x, i) => (
        <div key={i}>
          <TextInput
            label={t("admin.wizard.movement.thing", { n: String(i + 1) })}
            value={x.description}
            maxLength={200}
            onChange={(v) => {
              change(i, { description: v });
            }}
          />
          <TextInput
            label={t("admin.wizard.movement.how_many", { n: String(i + 1) })}
            value={x.count}
            maxLength={6}
            onChange={(v) => {
              change(i, { count: v });
            }}
          />
          <TextInput
            label={t("admin.wizard.movement.condition", { n: String(i + 1) })}
            help={t("admin.wizard.movement.condition_help")}
            value={x.condition}
            maxLength={200}
            onChange={(v) => {
              change(i, { condition: v });
            }}
          />
          {things.length > 1 ? (
            <Button
              variant="link"
              onPress={() => {
                onChange(things.filter((_, j) => j !== i));
              }}
            >
              {t("admin.wizard.movement.remove_line", { n: String(i + 1) })}
            </Button>
          ) : null}
        </div>
      ))}
      <Button
        variant="secondary"
        onPress={() => {
          onChange([...things, BLANK]);
        }}
      >
        {t("admin.wizard.movement.add_line")}
      </Button>
      {props.pick ? (
        <CatalogPicker
          label={t("admin.wizard.movement.find_item")}
          want="record"
          verb={t("admin.wizard.object_movement.add")}
          onChoose={(hit) => {
            if (things.some((x) => x.recordId === hit.recordId)) return;
            const blank = things.length === 1 && things[0]?.description.trim() === "" ? [] : things;
            onChange([...blank, { ...BLANK, description: hit.title, recordId: hit.recordId }]);
          }}
        />
      ) : null}
    </>
  );
}

function thingsText(things: readonly Thing[]): string {
  return thingsBody(things)
    .map(
      (x) =>
        `${typeof x.count === "number" ? `${String(x.count)} × ` : ""}${String(x.description)}`,
    )
    .join("; ");
}

/** The condition check asked on entry and exit: what was found, by whom, and a note. */
export interface CheckAnswers {
  /** "", good, fair or needs_conservation. */
  readonly condition: string;
  readonly checkedBy: string;
  readonly conditionNote: string;
}

/**
 * The condition checks the answers make, one for each catalogued item, as
 * `POST /api/records/:id/condition-checks` takes them; none when the step
 * was answered "not sure", or no condition or checker was given. Lines
 * that aren't catalogued keep their condition on the intake or exit itself.
 */
export function movementChecks(
  a: CheckAnswers & { readonly things: readonly Thing[] },
  notSure: readonly string[],
  reason: "entry" | "move",
  context: string,
  today: string,
): { readonly recordId: string; readonly check: Record<string, unknown> }[] {
  if (notSure.includes("condition") || a.condition === "" || a.checkedBy.trim() === "") return [];
  const note = [context.trim(), a.conditionNote.trim()].filter((x) => x !== "").join(": ");
  const ids = [...new Set(a.things.map((x) => x.recordId).filter((id) => id !== ""))];
  return ids.map((recordId) => ({
    recordId,
    check: {
      checkedOn: today,
      checkedBy: a.checkedBy.trim().slice(0, 200),
      condition: a.condition,
      reason,
      ...(note === "" ? {} : { note: note.slice(0, 2000) }),
    },
  }));
}

/** The condition step's answer, as the review reads it. */
export function checkAnswerText(a: CheckAnswers & { readonly things: readonly Thing[] }): string {
  if (a.condition === "" || a.checkedBy.trim() === "") return "";
  const n = new Set(a.things.map((x) => x.recordId).filter((id) => id !== "")).size;
  const found = CONDITION_CHOICES.find((c) => c.id === a.condition)?.label ?? a.condition;
  return t("admin.wizard.object_movement.found_checked_by_checked_by_n", {
    found,
    checkedBy: a.checkedBy.trim(),
    n,
  });
}

/** Records each check; how many failed. The intake or exit is already saved. */
async function recordChecks(
  checks: readonly { readonly recordId: string; readonly check: Record<string, unknown> }[],
): Promise<number> {
  let failed = 0;
  for (const c of checks) {
    try {
      await api(`/api/records/${encodeURIComponent(c.recordId)}/condition-checks`, {
        method: "POST",
        body: { check: c.check },
      });
    } catch {
      failed += 1;
    }
  }
  return failed;
}

function checksFailed(failed: number): string {
  return failed === 0
    ? ""
    : `. ${t("admin.wizard.object_movement.n_condition_checks_weren_t_saved", { failed })}`;
}

function CheckStep<A extends CheckAnswers & { readonly things: readonly Thing[] }>(props: {
  readonly answers: A;
  readonly set: (a: A) => void;
}) {
  const { answers: a, set } = props;
  const catalogued = a.things.filter((x) => x.recordId !== "").length;
  return (
    <>
      <p>
        {catalogued === 0
          ? t("admin.wizard.movement.check_none")
          : t("admin.wizard.movement.check_count", { count: catalogued })}
      </p>
      <Choice
        label={t("admin.wizard.movement.check_found")}
        value={a.condition}
        options={CONDITION_CHOICES}
        onChange={(v) => {
          set({ ...a, condition: v });
        }}
      />
      <TextInput
        label={t("admin.wizard.movement.check_by")}
        value={a.checkedBy}
        maxLength={200}
        onChange={(v) => {
          set({ ...a, checkedBy: v });
        }}
      />
      <TextInput
        label={t("admin.wizard.movement.check_note")}
        value={a.conditionNote}
        multiline
        maxLength={2000}
        onChange={(v) => {
          set({ ...a, conditionNote: v });
        }}
      />
    </>
  );
}

const CHECK_EMPTY: CheckAnswers = Object.freeze({
  condition: "",
  checkedBy: "",
  conditionNote: "",
});

function PartyPicker(props: {
  readonly label: string;
  readonly id: string;
  readonly name: string;
  readonly onChoose: (id: string, name: string) => void;
  readonly siteId: string;
}) {
  return (
    <>
      {props.id === "" ? null : (
        <p>
          {t("admin.wizard.movement.chosen")} <strong>{props.name || props.id}</strong>
        </p>
      )}
      <CatalogPicker
        label={props.label}
        want="agent"
        verb={t("admin.wizard.object_movement.choose")}
        onChoose={(hit) => {
          props.onChoose(hit.recordId, hit.title);
        }}
      />
      <p>
        <TextLink href={`/sites/${props.siteId}/wizards/add-person`}>
          {t("admin.wizard.movement.new_person")}
        </TextLink>
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Object entry

export interface EntryAnswers extends CheckAnswers {
  readonly ownerId: string;
  readonly ownerName: string;
  readonly reason: string;
  readonly method: string;
  readonly enteredOn: string;
  readonly returnBy: string;
  readonly things: readonly Thing[];
  readonly receiptOn: string;
  readonly notes: string;
  readonly number: string;
}

const ENTRY_EMPTY: EntryAnswers = Object.freeze({
  ownerId: "",
  ownerName: "",
  reason: "",
  method: "in_person",
  enteredOn: "",
  returnBy: "",
  things: [BLANK],
  receiptOn: "",
  notes: "",
  number: "",
  ...CHECK_EMPTY,
});

export const ENTRY_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "owner",
    get question() {
      return t("admin.wizard.object_movement.whose_is_it");
    },
    get why() {
      return t("admin.wizard.object_movement.the_owner_gets_the_receipt_and");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_entry");
    },
  },
  {
    key: "reason",
    get question() {
      return t("admin.wizard.object_movement.why_has_it_come_in");
    },
    get why() {
      return t("admin.wizard.object_movement.an_enquiry_a_possible_gift_a");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_entry");
    },
  },
  {
    key: "arrival",
    get question() {
      return t("admin.wizard.object_movement.when_and_how_did_it_arrive");
    },
    get why() {
      return t("admin.wizard.object_movement.the_day_it_came_starts_its");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "things",
    get question() {
      return t("admin.wizard.object_movement.what_came_in");
    },
    get why() {
      return t("admin.wizard.object_movement.a_line_for_each_thing_or");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_entry");
    },
  },
  {
    key: "condition",
    get question() {
      return t("admin.wizard.object_movement.was_its_condition_checked_as_it");
    },
    get why() {
      return t("admin.wizard.object_movement.a_condition_check_now_is_what");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "receipt",
    get question() {
      return t("admin.wizard.object_movement.has_the_owner_accepted_the_receipt");
    },
    get why() {
      return t("admin.wizard.object_movement.the_day_they_accepted_it_when");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "notes",
    get question() {
      return t("admin.wizard.object_movement.anything_the_owner_said_about_it");
    },
    get why() {
      return t("admin.wizard.object_movement.what_they_told_you_about_where");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    get question() {
      return t("admin.wizard.object_movement.what_is_the_entry_number");
    },
    get why() {
      return t("admin.wizard.object_movement.your_own_number_like_2026_e");
    },
    required: true,
    allowNotSure: false,
  },
]);

export function decodeEntry(raw: unknown): EntryAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...ENTRY_EMPTY };
  for (const k of Object.keys(ENTRY_EMPTY)) {
    if (k === "things" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (a.things !== undefined) {
    const things = readThings(a.things);
    if (things === undefined) return undefined;
    out.things = things;
  }
  return out as unknown as EntryAnswers;
}

/** The intake the answers make, as `POST /api/intakes` takes it. */
export function entryBody(
  a: EntryAnswers,
  notSure: readonly string[],
  siteId: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    siteId,
    number: a.number.trim(),
    status: "open",
    enteredOn: a.enteredOn,
    reason: a.reason,
    owner: { recordId: a.ownerId, name: a.ownerName },
    objects: thingsBody(a.things),
  };
  if (a.method !== "") out.method = a.method;
  if (DAY.test(a.returnBy)) out.returnBy = a.returnBy;
  if (!notSure.includes("receipt") && DAY.test(a.receiptOn)) out.receiptAcceptedOn = a.receiptOn;
  if (!notSure.includes("notes") && a.notes.trim() !== "") out.notes = a.notes.trim();
  return out;
}

export function entryAnswerText(step: WizardStep, a: EntryAnswers): string {
  switch (step.key) {
    case "owner":
      return a.ownerId === "" ? "" : a.ownerName || a.ownerId;
    case "reason":
      return ENTRY_REASONS.find((r) => r.id === a.reason)?.label ?? "";
    case "arrival":
      return DAY.test(a.enteredOn)
        ? `${a.enteredOn}${DAY.test(a.returnBy) ? `; ${t("admin.wizard.object_movement.due_back_return_by", { returnBy: a.returnBy })}` : ""}`
        : "";
    case "things":
      return thingsText(a.things);
    case "condition":
      return checkAnswerText(a);
    case "receipt":
      return DAY.test(a.receiptOn)
        ? t("admin.wizard.object_movement.accepted_receipt_on", { receiptOn: a.receiptOn })
        : "";
    case "notes":
      return a.notes.trim();
    case "number":
      return a.number.trim();
    default:
      return "";
  }
}

/** The printable receipt, from the wizard's done screen (S-475). */
export function ReceiptLink(props: { readonly href: string }) {
  return (
    <p>
      <TextLink href={props.href}>{t("admin.wizard.movement.print_receipt")}</TextLink>
    </p>
  );
}

function useMovementSetup(siteId: string) {
  const me = useMe();
  return {
    pending: me.isPending,
    allowed: me.data?.organizationId !== undefined,
    siteId,
  };
}

export function AddObjectEntry(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
}) {
  const { siteId } = props;
  const navigate = useNavigate();
  const setup = useMovementSetup(siteId);
  if (setup.pending) return <p role="status">{t("common.loading")}</p>;
  if (!setup.allowed) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.entry.title")}</h1>
        <Note tone="blue">{t("admin.wizard.movement.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<EntryAnswers>
      siteId={siteId}
      wizard={ADD_OBJECT_ENTRY}
      title={t("admin.wizard.entry.title")}
      lead={t("admin.wizard.entry.lead")}
      steps={ENTRY_STEPS}
      initial={ENTRY_EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeEntry}
      encode={(a) => ({ ...a, things: a.things.map((x) => ({ ...x })) })}
      label={(a) => a.number.trim() || a.ownerName || t("admin.wizard.object_movement.a_new_entry")}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "owner":
            return (
              <PartyPicker
                label={t("admin.wizard.entry.find_owner")}
                id={a.ownerId}
                name={a.ownerName}
                siteId={siteId}
                onChoose={(id, name) => {
                  set({ ...a, ownerId: id, ownerName: name });
                }}
              />
            );
          case "reason":
            return (
              <Choice
                label={t("admin.wizard.entry.reason")}
                value={a.reason}
                options={ENTRY_REASONS}
                onChange={(v) => {
                  set({ ...a, reason: v });
                }}
              />
            );
          case "arrival":
            return (
              <>
                <DayInput
                  label={t("admin.wizard.entry.arrived")}
                  value={a.enteredOn}
                  onChange={(v) => {
                    set({ ...a, enteredOn: v });
                  }}
                />
                <Choice
                  label={t("admin.wizard.entry.how")}
                  value={a.method}
                  options={ENTRY_METHODS}
                  onChange={(v) => {
                    set({ ...a, method: v });
                  }}
                />
                <DayInput
                  label={t("admin.wizard.entry.due_back")}
                  value={a.returnBy}
                  onChange={(v) => {
                    set({ ...a, returnBy: v });
                  }}
                />
              </>
            );
          case "things":
            return (
              <ThingsEditor
                things={a.things}
                pick
                onChange={(things) => {
                  set({ ...a, things });
                }}
              />
            );
          case "condition":
            return <CheckStep answers={a} set={set} />;
          case "receipt":
            return (
              <DayInput
                label={t("admin.wizard.entry.accepted")}
                value={a.receiptOn}
                onChange={(v) => {
                  set({ ...a, receiptOn: v });
                }}
              />
            );
          case "notes":
            return (
              <TextInput
                label={t("admin.wizard.entry.said")}
                value={a.notes}
                multiline
                maxLength={MAX_NOTES}
                onChange={(v) => {
                  set({ ...a, notes: v });
                }}
              />
            );
          default:
            return (
              <TextInput
                label={t("admin.wizard.entry.number")}
                value={a.number}
                maxLength={100}
                isRequired
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
              />
            );
        }
      }}
      answerText={entryAnswerText}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        const reply = await api<{ intakes: readonly { intake: { id: string; number: string } }[] }>(
          "/api/intakes",
        );
        return reply.intakes
          .filter((v) => v.intake.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.intake.id,
            title: t("admin.wizard.object_movement.intake_number", { number: v.intake.number }),
            href: `/intakes/${v.intake.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/intakes/new");
      }}
      save={async (a, notSure) => {
        const saved = await api<{ intake: { id: string; number: string } }>("/api/intakes", {
          method: "POST",
          body: { intake: entryBody(a, notSure, siteId) },
        });
        const failed = await recordChecks(
          movementChecks(
            a,
            notSure,
            "entry",
            t("admin.wizard.object_movement.object_entry_number", { number: saved.intake.number }),
            todayText(),
          ),
        );
        return {
          title: t("admin.wizard.object_movement.entry_number", { number: saved.intake.number }),
          href: `/intakes/${saved.intake.id}`,
          madeWhat: t("admin.wizard.object_movement.an_intake_its_receipt_is_on", {
            failed: checksFailed(failed),
          }),
          after: <ReceiptLink href={`/intakes/${saved.intake.id}/receipt`} />,
        };
      }}
      madeWhat={t("admin.wizard.object_movement.an_intake")}
      saveLabel={t("admin.wizard.object_movement.save_the_entry")}
    />
  );
}

// ---------------------------------------------------------------------------
// Object exit

export interface ExitAnswers extends CheckAnswers {
  readonly reason: string;
  readonly recipientId: string;
  readonly recipientName: string;
  readonly things: readonly Thing[];
  readonly plannedOn: string;
  readonly returnBy: string;
  readonly authorisedName: string;
  readonly authorisedOn: string;
  readonly notes: string;
  readonly number: string;
}

const EXIT_EMPTY: ExitAnswers = Object.freeze({
  reason: "",
  recipientId: "",
  recipientName: "",
  things: [BLANK],
  plannedOn: "",
  returnBy: "",
  authorisedName: "",
  authorisedOn: "",
  notes: "",
  number: "",
  ...CHECK_EMPTY,
});

export const EXIT_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "reason",
    get question() {
      return t("admin.wizard.object_movement.why_is_it_leaving");
    },
    get why() {
      return t("admin.wizard.object_movement.for_good_back_to_its_owner");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_exit");
    },
  },
  {
    key: "recipient",
    get question() {
      return t("admin.wizard.object_movement.who_is_taking_it");
    },
    get why() {
      return t("admin.wizard.object_movement.the_person_or_organization_that_receives");
    },
    required: false,
    allowNotSure: true,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_exit");
    },
  },
  {
    key: "things",
    get question() {
      return t("admin.wizard.object_movement.what_is_leaving");
    },
    get why() {
      return t("admin.wizard.object_movement.pick_each_item_from_the_catalog");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_exit");
    },
  },
  {
    key: "condition",
    get question() {
      return t("admin.wizard.object_movement.was_its_condition_checked_before_it");
    },
    get why() {
      return t("admin.wizard.object_movement.a_condition_check_made_now_is");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "dates",
    get question() {
      return t("admin.wizard.object_movement.when_does_it_leave_and_when");
    },
    get why() {
      return t("admin.wizard.object_movement.the_day_it_is_planned_to");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "authority",
    get question() {
      return t("admin.wizard.object_movement.who_has_authorised_it");
    },
    get why() {
      return t("admin.wizard.object_movement.someone_with_the_authority_to_let");
    },
    required: false,
    allowNotSure: true,
    get standard() {
      return t("admin.wizard.object_movement.spectrum_5_1_object_exit");
    },
  },
  {
    key: "notes",
    get question() {
      return t("admin.wizard.object_movement.anything_to_note");
    },
    get why() {
      return t("admin.wizard.object_movement.how_it_is_being_packed_or");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    get question() {
      return t("admin.wizard.object_movement.what_is_the_exit_number");
    },
    get why() {
      return t("admin.wizard.object_movement.your_own_number_like_2026_x");
    },
    required: true,
    allowNotSure: false,
  },
]);

export function decodeExit(raw: unknown): ExitAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EXIT_EMPTY };
  for (const k of Object.keys(EXIT_EMPTY)) {
    if (k === "things" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (a.things !== undefined) {
    const things = readThings(a.things);
    if (things === undefined) return undefined;
    out.things = things;
  }
  return out as unknown as ExitAnswers;
}

/** The exit the answers make (planned), as `POST /api/exits` takes it. */
export function exitBody(
  a: ExitAnswers,
  notSure: readonly string[],
  siteId: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    siteId,
    number: a.number.trim(),
    status: "planned",
    reason: a.reason,
    objects: thingsBody(a.things),
  };
  if (DAY.test(a.plannedOn)) out.plannedOn = a.plannedOn;
  if (!notSure.includes("recipient") && a.recipientId !== "") {
    out.recipient = { recordId: a.recipientId, name: a.recipientName };
  }
  if (comesBack(a.reason) && DAY.test(a.returnBy)) out.returnBy = a.returnBy;
  if (!notSure.includes("authority") && a.authorisedName.trim() !== "") {
    out.authorisedBy = { name: a.authorisedName.trim() };
    if (DAY.test(a.authorisedOn)) out.authorisedOn = a.authorisedOn;
  }
  if (!notSure.includes("notes") && a.notes.trim() !== "") out.notes = a.notes.trim();
  return out;
}

export function exitAnswerText(step: WizardStep, a: ExitAnswers): string {
  switch (step.key) {
    case "reason":
      return EXIT_REASON_CHOICES.find((r) => r.id === a.reason)?.label ?? "";
    case "recipient":
      return a.recipientId === "" ? "" : a.recipientName || a.recipientId;
    case "things":
      return thingsText(a.things);
    case "condition":
      return checkAnswerText(a);
    case "dates":
      return DAY.test(a.plannedOn)
        ? `${a.plannedOn}${comesBack(a.reason) && DAY.test(a.returnBy) ? `; ${t("admin.wizard.object_movement.due_back_return_by", { returnBy: a.returnBy })}` : ""}`
        : "";
    case "authority":
      return a.authorisedName.trim() === ""
        ? ""
        : `${a.authorisedName.trim()}${DAY.test(a.authorisedOn) ? ` ${t("admin.wizard.object_movement.on_authorised_on", { authorisedOn: a.authorisedOn })}` : ""}`;
    case "notes":
      return a.notes.trim();
    case "number":
      return a.number.trim();
    default:
      return "";
  }
}

export function AddObjectExit(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
}) {
  const { siteId } = props;
  const navigate = useNavigate();
  const setup = useMovementSetup(siteId);
  if (setup.pending) return <p role="status">{t("common.loading")}</p>;
  if (!setup.allowed) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.exit.title")}</h1>
        <Note tone="blue">{t("admin.wizard.movement.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<ExitAnswers>
      siteId={siteId}
      wizard={ADD_OBJECT_EXIT}
      title={t("admin.wizard.exit.title")}
      lead={t("admin.wizard.exit.lead")}
      steps={EXIT_STEPS}
      initial={EXIT_EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeExit}
      encode={(a) => ({ ...a, things: a.things.map((x) => ({ ...x })) })}
      label={(a) =>
        a.number.trim() || a.recipientName || t("admin.wizard.object_movement.a_new_exit")
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "reason":
            return (
              <Choice
                label={t("admin.wizard.exit.reason")}
                value={a.reason}
                options={EXIT_REASON_CHOICES}
                onChange={(v) => {
                  set({ ...a, reason: v });
                }}
              />
            );
          case "recipient":
            return (
              <PartyPicker
                label={t("admin.wizard.exit.find_recipient")}
                id={a.recipientId}
                name={a.recipientName}
                siteId={siteId}
                onChoose={(id, name) => {
                  set({ ...a, recipientId: id, recipientName: name });
                }}
              />
            );
          case "things":
            return (
              <ThingsEditor
                things={a.things}
                pick
                onChange={(things) => {
                  set({ ...a, things });
                }}
              />
            );
          case "condition":
            return <CheckStep answers={a} set={set} />;
          case "dates":
            return (
              <>
                <DayInput
                  label={t("admin.wizard.exit.leaves")}
                  value={a.plannedOn}
                  onChange={(v) => {
                    set({ ...a, plannedOn: v });
                  }}
                />
                {comesBack(a.reason) ? (
                  <DayInput
                    label={t("admin.wizard.exit.due_back")}
                    value={a.returnBy}
                    onChange={(v) => {
                      set({ ...a, returnBy: v });
                    }}
                  />
                ) : null}
              </>
            );
          case "authority":
            return (
              <>
                <TextInput
                  label={t("admin.wizard.exit.authorised_by")}
                  value={a.authorisedName}
                  maxLength={200}
                  onChange={(v) => {
                    set({ ...a, authorisedName: v });
                  }}
                />
                <DayInput
                  label={t("admin.wizard.exit.authorised_on")}
                  value={a.authorisedOn}
                  onChange={(v) => {
                    set({ ...a, authorisedOn: v });
                  }}
                />
              </>
            );
          case "notes":
            return (
              <TextInput
                label={t("admin.wizard.exit.notes")}
                value={a.notes}
                multiline
                maxLength={MAX_NOTES}
                onChange={(v) => {
                  set({ ...a, notes: v });
                }}
              />
            );
          default:
            return (
              <TextInput
                label={t("admin.wizard.exit.number")}
                value={a.number}
                maxLength={100}
                isRequired
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
              />
            );
        }
      }}
      answerText={exitAnswerText}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        const reply = await api<{ exits: readonly { exit: { id: string; number: string } }[] }>(
          "/api/exits",
        );
        return reply.exits
          .filter((v) => v.exit.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.exit.id,
            title: t("admin.wizard.object_movement.exit_number", { number: v.exit.number }),
            href: `/exits/${v.exit.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/exits/new");
      }}
      save={async (a, notSure) => {
        const saved = await api<{ exit: { id: string; number: string } }>("/api/exits", {
          method: "POST",
          body: { exit: exitBody(a, notSure, siteId) },
        });
        const failed = await recordChecks(
          movementChecks(
            a,
            notSure,
            "move",
            t("admin.wizard.object_movement.object_exit_number", { number: saved.exit.number }),
            todayText(),
          ),
        );
        return {
          title: t("admin.wizard.object_movement.exit_number_2", { number: saved.exit.number }),
          href: `/exits/${saved.exit.id}`,
          madeWhat: t("admin.wizard.object_movement.a_planned_exit_mark_it_done", {
            failed: checksFailed(failed),
          }),
          after: <ReceiptLink href={`/exits/${saved.exit.id}/receipt`} />,
        };
      }}
      madeWhat={t("admin.wizard.object_movement.a_planned_exit")}
      saveLabel={t("admin.wizard.object_movement.save_the_exit")}
    />
  );
}
