/**
 * "Move objects" (S-475, the third of T-191's Spectrum procedures): the
 * guided placement and storage Polybius had, on the wizard framework
 * (T-179). Scan or pick the items and boxes that move, scan or pick the new
 * box or place, say why and when, check, and confirm.
 *
 * Nothing here has rights of its own. Each item moves through
 * `POST /api/storage/moves`, as the scanning screen moves it (T-145d); a box
 * moves by changing its parent place (`PUT /api/storage/locations/:id`), so
 * everything in it moves with it (T-133). The server's storage rules and
 * the person's rights decide, and its words are shown as given. A move that
 * is refused after others went through is listed on the done screen and
 * never retried by saving the wizard again; the wizard only fails as a whole
 * when nothing moved. The order follows Spectrum 5.1's location and movement
 * control procedure (a reference only; no text is copied).
 */
import { useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, problemText } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import type { ListedRecord } from "../records/model";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  findBarcode,
  useStorage,
  type StorageLocation,
  type StorageView,
} from "../storage/queries";
import { DayInput, todayText } from "./AddLoan";
import { Wizard } from "./Wizard";
import type { WizardStep } from "./model";

export const MOVE_OBJECTS = "move-objects";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Something that moves: a catalogued item, or a box with everything in it. */
export type Moving =
  | { readonly kind: "item"; readonly recordId: string; readonly title: string }
  | { readonly kind: "box"; readonly locationId: string; readonly name: string };

export interface MoveAnswers {
  readonly moving: readonly Moving[];
  readonly toId: string;
  /** Where it goes, as the review reads it ("Archive room › Shelf A"). */
  readonly toLabel: string;
  readonly reason: string;
  readonly movedOn: string;
  readonly returnOn: string;
  /** Where in the new place the items sit ("Folder 3"). */
  readonly position: string;
  readonly note: string;
  /** Who authorised the move (S-634). */
  readonly authorisedBy: string;
}

const EMPTY: MoveAnswers = Object.freeze({
  moving: [],
  toId: "",
  toLabel: "",
  reason: "rehousing",
  movedOn: "",
  returnOn: "",
  position: "",
  note: "",
  authorisedBy: "",
});

/** The reasons offered, in plain words; the temporary ones may give a return day. */
export const MOVE_REASON_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  { id: "rehousing", label: "A new permanent home" },
  { id: "placement", label: "Housed for the first time" },
  { id: "return", label: "Back to its usual place" },
  { id: "correction", label: "Found here: correcting where it is" },
  { id: "exhibition", label: "To an exhibition (it comes back)" },
  { id: "conservation", label: "To conservation (it comes back)" },
  { id: "digitization", label: "To be scanned or photographed (it comes back)" },
  { id: "research", label: "For research (it comes back)" },
  { id: "other", label: "Something else (it comes back)" },
];

/** Reasons the server takes a return day with (core's TEMPORARY_MOVE_REASONS). */
const TEMPORARY = new Set(["exhibition", "conservation", "digitization", "research", "other"]);

export function isTemporary(reason: string): boolean {
  return TEMPORARY.has(reason);
}

export const MOVE_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "what",
    question: "What is moving?",
    why: "Scan the barcode of each box or the number of each item, or find them in the catalog. A box moves with everything in it.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "where",
    question: "Where is it going?",
    why: "Scan the barcode of the box, shelf or room it goes to, or pick it from your storage places.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "why",
    question: "Why is it moving?",
    why: "A new home changes where it normally lives; a trip to an exhibition or conservation doesn't, and can say when it comes back.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "when",
    question: "When does it move?",
    why: "The day it moved starts its time in the new place. Leave it as today if it is moving now.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "position",
    question: "Where in the new place does it sit?",
    why: "A folder, a drawer or a slot, so the next person finds it without searching. Not used for boxes: their contents keep their places.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "note",
    question: "Anything to note about the move?",
    why: "Who authorised it, who moved it, how it was packed, or why, kept with each item's move.",
    required: false,
    allowNotSure: true,
  },
]);

function readMoving(raw: unknown): Moving[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Moving[] = [];
  for (const x of raw as unknown[]) {
    if (typeof x !== "object" || x === null) return undefined;
    const o = x as Record<string, unknown>;
    const text = (k: string) => (typeof o[k] === "string" ? o[k].slice(0, 500) : undefined);
    if (o.kind === "item") {
      const recordId = text("recordId");
      const title = text("title");
      if (recordId === undefined || title === undefined) return undefined;
      out.push({ kind: "item", recordId, title });
    } else if (o.kind === "box") {
      const locationId = text("locationId");
      const name = text("name");
      if (locationId === undefined || name === undefined) return undefined;
      out.push({ kind: "box", locationId, name });
    } else {
      return undefined;
    }
  }
  return out.slice(0, 200);
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeMove(raw: unknown): MoveAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    if (k === "moving" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 2000);
  }
  if (a.moving !== undefined) {
    const moving = readMoving(a.moving);
    if (moving === undefined) return undefined;
    out.moving = moving;
  }
  return out as unknown as MoveAnswers;
}

/** The moves the items make, as `POST /api/storage/moves` takes each. */
export function itemMoves(
  a: MoveAnswers,
  notSure: readonly string[],
  today: string,
): Record<string, unknown>[] {
  const movedOn = DAY.test(a.movedOn) ? a.movedOn : today;
  return a.moving.flatMap((m) => {
    if (m.kind !== "item") return [];
    const move: Record<string, unknown> = {
      recordId: m.recordId,
      locationId: a.toId,
      movedOn,
      reason: a.reason,
    };
    if (isTemporary(a.reason) && DAY.test(a.returnOn)) move.expectedReturnOn = a.returnOn;
    if (!notSure.includes("position") && a.position.trim() !== "") {
      move.position = a.position.trim().slice(0, 200);
    }
    if (!notSure.includes("note")) {
      if (a.note.trim() !== "") move.note = a.note.trim().slice(0, 2000);
      if (a.authorisedBy.trim() !== "") move.authorisedBy = a.authorisedBy.trim().slice(0, 200);
    }
    return [move];
  });
}

/** A place's path, "Archive room › Shelf A › Box 001", from the storage list. */
export function placeLabel(view: StorageView | undefined, id: string): string {
  if (view === undefined) return "";
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const names: string[] = [];
  const seen = new Set<string>();
  let at = byId.get(id);
  while (at !== undefined && !seen.has(at.id) && names.length < 20) {
    seen.add(at.id);
    names.unshift(at.name);
    at = at.parentId === undefined ? undefined : byId.get(at.parentId);
  }
  return names.join(" › ");
}

/**
 * Whether `toId` is the box `boxId` or somewhere inside it: a box can't go
 * into itself. The server checks too; this says so before anything moves.
 */
export function insideOf(view: StorageView | undefined, boxId: string, toId: string): boolean {
  if (view === undefined) return boxId === toId;
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const seen = new Set<string>();
  let at: string | undefined = toId;
  while (at !== undefined && !seen.has(at)) {
    if (at === boxId) return true;
    seen.add(at);
    at = byId.get(at)?.parentId;
  }
  return false;
}

export function moveAnswerText(step: WizardStep, a: MoveAnswers): string {
  switch (step.key) {
    case "what":
      return a.moving
        .map((m) => (m.kind === "box" ? `${m.name} (a box, with everything in it)` : m.title))
        .join("; ");
    case "where":
      return a.toId === "" ? "" : a.toLabel || a.toId;
    case "why": {
      const label = MOVE_REASON_CHOICES.find((r) => r.id === a.reason)?.label ?? "";
      return label === ""
        ? ""
        : `${label}${isTemporary(a.reason) && DAY.test(a.returnOn) ? `; back by ${a.returnOn}` : ""}`;
    }
    case "when":
      return DAY.test(a.movedOn) ? a.movedOn : "Today";
    case "position":
      return a.position.trim();
    case "note":
      return [
        a.note.trim(),
        a.authorisedBy.trim() === "" ? "" : `authorised by ${a.authorisedBy.trim()}`,
      ]
        .filter((x) => x !== "")
        .join("; ");
    default:
      return "";
  }
}

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

/**
 * Enter in a code box (a scanner ends with Enter) looks the code up, and
 * never submits the wizard's own form around the step.
 */
function onEnter(run: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    run();
  };
}

/** The "what is moving" step: scan or type a code, or find an item in the catalog. */
function WhatStep(props: {
  readonly siteId: string;
  readonly answers: MoveAnswers;
  readonly set: (a: MoveAnswers) => void;
}) {
  const { answers: a, set } = props;
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [choices, setChoices] = useState<readonly { recordId: string; title: string }[]>([]);
  const add = (m: Moving) => {
    const same = (x: Moving) =>
      x.kind === m.kind &&
      (x.kind === "box" && m.kind === "box"
        ? x.locationId === m.locationId
        : x.kind === "item" && m.kind === "item" && x.recordId === m.recordId);
    if (!a.moving.some(same)) set({ ...a, moving: [...a.moving, m] });
  };
  const scan = () => {
    const text = code.trim();
    if (text === "" || busy) return;
    setBusy(true);
    setProblem("");
    setChoices([]);
    void (async () => {
      try {
        try {
          const box = await findBarcode(text);
          add({ kind: "box", locationId: box.location.id, name: box.label || box.location.name });
          setCode("");
          return;
        } catch (error) {
          if (!isNotFound(error)) throw error;
        }
        const query = new URLSearchParams({ q: text, limit: "5" });
        const reply = await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
          site: props.siteId,
        });
        const found = reply.records
          .filter((r) => r.kind !== "agent")
          .map((r) => ({ recordId: r.recordId, title: r.title }));
        if (found.length === 0) {
          setProblem(t("admin.wizard.move.nothing_found", { code: text }));
        } else if (found.length === 1 && found[0] !== undefined) {
          add({ kind: "item", ...found[0] });
          setCode("");
        } else {
          setChoices(found);
        }
      } catch (error) {
        setProblem(problemText(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  return (
    <>
      <div role="group" aria-label={t("admin.wizard.move.scan_form")} onKeyDown={onEnter(scan)}>
        <TextInput
          label={t("admin.wizard.move.scan_what")}
          value={code}
          maxLength={64}
          onChange={setCode}
        />
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={busy || code.trim() === ""} onPress={scan}>
            {t("admin.wizard.move.add_code")}
          </Button>
        </div>
      </div>
      {choices.length === 0 ? null : (
        <ul aria-label={t("admin.wizard.move.choices")}>
          {choices.map((c) => (
            <li key={c.recordId}>
              <Button
                variant="secondary"
                onPress={() => {
                  add({ kind: "item", ...c });
                  setChoices([]);
                  setCode("");
                }}
              >
                {c.title}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem === "" ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <CatalogPicker
        label={t("admin.wizard.move.find_item")}
        want="record"
        verb="Add"
        onChoose={(hit) => {
          add({ kind: "item", recordId: hit.recordId, title: hit.title });
        }}
      />
      {a.moving.length === 0 ? null : (
        <div>
          <p className={styles.meta}>{t("admin.wizard.move.moving")}</p>
          <ul>
            {a.moving.map((m, i) => {
              const name = m.kind === "box" ? m.name : m.title;
              return (
                <li key={m.kind === "box" ? `box-${m.locationId}` : `item-${m.recordId}`}>
                  {m.kind === "box" ? t("admin.wizard.move.box_line", { name }) : name}{" "}
                  <Button
                    variant="link"
                    aria-label={t("admin.wizard.move.remove", { name })}
                    onPress={() => {
                      set({ ...a, moving: a.moving.filter((_, j) => j !== i) });
                    }}
                  >
                    {t("wizard.term.remove_button")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

/** The "where is it going" step: scan a barcode, or pick from the storage places. */
function WhereStep(props: {
  readonly answers: MoveAnswers;
  readonly set: (a: MoveAnswers) => void;
  readonly view: StorageView | undefined;
}) {
  const { answers: a, set, view } = props;
  const [code, setCode] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const choose = (location: StorageLocation, label: string) => {
    set({ ...a, toId: location.id, toLabel: label || location.name });
  };
  const scan = () => {
    const text = code.trim();
    if (text === "" || busy) return;
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        const place = await findBarcode(text);
        choose(place.location, place.label);
        setCode("");
      } catch (error) {
        setProblem(
          isNotFound(error)
            ? t("admin.wizard.move.no_such_place", { code: text })
            : problemText(error),
        );
      } finally {
        setBusy(false);
      }
    })();
  };
  const q = filter.trim().toLowerCase();
  const places = (view?.locations ?? [])
    .map((l) => ({ location: l.location, label: placeLabel(view, l.location.id) }))
    .filter((p) => q !== "" && p.label.toLowerCase().includes(q))
    .slice(0, 15);
  const intoItself = a.moving.filter(
    (m) => m.kind === "box" && a.toId !== "" && insideOf(view, m.locationId, a.toId),
  );
  return (
    <>
      {a.toId === "" ? null : (
        <p role="status">
          {t("admin.wizard.move.going_to")} <strong>{a.toLabel || a.toId}</strong>
        </p>
      )}
      {intoItself.length === 0 ? null : (
        <Note tone="amber" alert>
          {t("admin.wizard.move.into_itself", {
            names: intoItself.map((m) => (m.kind === "box" ? m.name : "")).join(", "),
          })}
        </Note>
      )}
      <div
        role="group"
        aria-label={t("admin.wizard.move.scan_where_form")}
        onKeyDown={onEnter(scan)}
      >
        <TextInput
          label={t("admin.wizard.move.scan_where")}
          value={code}
          maxLength={64}
          onChange={setCode}
        />
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={busy || code.trim() === ""} onPress={scan}>
            {t("admin.wizard.move.use_code")}
          </Button>
        </div>
      </div>
      {problem === "" ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <TextInput
        label={t("admin.wizard.move.find_place")}
        value={filter}
        maxLength={100}
        onChange={setFilter}
      />
      {q === "" ? null : places.length === 0 ? (
        <p>{t("admin.wizard.move.no_places")}</p>
      ) : (
        <ul aria-label={t("admin.wizard.move.places")}>
          {places.map((p) => (
            <li key={p.location.id}>
              <Button
                variant="secondary"
                onPress={() => {
                  choose(p.location, p.label);
                }}
              >
                {p.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** What the save did: what moved, and what was refused with the server's words. */
export interface MoveOutcome {
  readonly moved: readonly string[];
  readonly refused: readonly { readonly name: string; readonly problem: string }[];
}

/**
 * Moves each item and box, one at a time, through the ordinary routes. A
 * box is read again first, for its current version and fields, so only its
 * parent place changes.
 */
export async function carryOut(
  a: MoveAnswers,
  notSure: readonly string[],
  today: string,
  view: StorageView | undefined,
): Promise<MoveOutcome> {
  const moved: string[] = [];
  const refused: { name: string; problem: string }[] = [];
  const moves = itemMoves(a, notSure, today);
  let i = 0;
  for (const m of a.moving) {
    if (m.kind === "item") {
      const move = moves[i];
      i += 1;
      try {
        await api("/api/storage/moves", { method: "POST", body: { move } });
        moved.push(m.title);
      } catch (error) {
        refused.push({ name: m.title, problem: problemText(error) });
      }
      continue;
    }
    if (insideOf(view, m.locationId, a.toId)) {
      refused.push({ name: m.name, problem: t("admin.wizard.move.box_into_itself") });
      continue;
    }
    try {
      const fresh = await api<StorageView>("/api/storage");
      const stored = fresh.locations.find((l) => l.location.id === m.locationId);
      if (stored === undefined) throw new Error(t("admin.wizard.move.box_gone"));
      const { id, ...fields } = stored.location;
      await api(`/api/storage/locations/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: { location: { ...fields, parentId: a.toId } },
        ifMatch: stored.version,
      });
      moved.push(m.name);
    } catch (error) {
      refused.push({ name: m.name, problem: problemText(error) });
    }
  }
  return { moved, refused };
}

function Refused(props: { readonly outcome: MoveOutcome }) {
  if (props.outcome.refused.length === 0) return null;
  return (
    <div>
      <Note tone="amber">{t("admin.wizard.move.some_refused")}</Note>
      <ul aria-label={t("admin.wizard.move.refused_list")}>
        {props.outcome.refused.map((r, i) => (
          <li key={`${String(i)}-${r.name}`}>
            {r.name}: {r.problem}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GuidedMove(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const storage = useStorage();
  if (me.isPending || storage.isPending) return <p role="status">{t("common.loading")}</p>;
  if (me.data?.organizationId === undefined || storage.isError) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.move.title")}</h1>
        <Note tone="blue">{t("admin.wizard.move.no_rights")}</Note>
      </>
    );
  }
  const view = storage.data;
  return (
    <Wizard<MoveAnswers>
      siteId={siteId}
      wizard={MOVE_OBJECTS}
      title={t("admin.wizard.move.title")}
      lead={t("admin.wizard.move.lead")}
      steps={MOVE_STEPS}
      initial={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeMove}
      encode={(a) => ({ ...a, moving: a.moving.map((m) => ({ ...m })) })}
      label={(a) =>
        a.toLabel === "" ? "A move" : `${String(a.moving.length)} to ${a.toLabel}`.slice(0, 200)
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "what":
            return <WhatStep siteId={siteId} answers={a} set={set} />;
          case "where":
            return <WhereStep answers={a} set={set} view={view} />;
          case "why":
            return (
              <>
                <Choice
                  label={t("admin.wizard.move.reason")}
                  value={a.reason}
                  options={MOVE_REASON_CHOICES}
                  onChange={(v) => {
                    set({ ...a, reason: v });
                  }}
                />
                {isTemporary(a.reason) ? (
                  <DayInput
                    label={t("admin.wizard.move.back_by")}
                    value={a.returnOn}
                    onChange={(v) => {
                      set({ ...a, returnOn: v });
                    }}
                  />
                ) : null}
              </>
            );
          case "when":
            return (
              <DayInput
                label={t("admin.wizard.move.moved_on")}
                value={a.movedOn === "" ? todayText() : a.movedOn}
                onChange={(v) => {
                  set({ ...a, movedOn: v });
                }}
              />
            );
          case "position":
            return (
              <TextInput
                label={t("admin.wizard.move.position")}
                value={a.position}
                maxLength={200}
                onChange={(v) => {
                  set({ ...a, position: v });
                }}
              />
            );
          default:
            return (
              <>
                <TextInput
                  label={t("admin.wizard.move.authorised_by")}
                  help={t("admin.wizard.move.authorised_help")}
                  value={a.authorisedBy}
                  maxLength={200}
                  onChange={(v) => {
                    set({ ...a, authorisedBy: v });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.move.note")}
                  value={a.note}
                  multiline
                  maxLength={2000}
                  onChange={(v) => {
                    set({ ...a, note: v });
                  }}
                />
              </>
            );
        }
      }}
      answerText={moveAnswerText}
      fullForm={() => {
        void navigate(`/sites/${siteId}/move-by-scanning`);
      }}
      save={async (a, notSure) => {
        if (a.moving.length === 0 || a.toId === "") {
          throw new Error(t("admin.wizard.move.nothing_to_move"));
        }
        const outcome = await carryOut(a, notSure, todayText(), view);
        if (outcome.moved.length === 0) {
          // Nothing moved: the person can fix the answers and try again.
          throw new Error(outcome.refused[0]?.problem ?? t("admin.wizard.move.nothing_to_move"));
        }
        const n = outcome.moved.length;
        return {
          title: `${String(n)} thing${n === 1 ? "" : "s"} to ${a.toLabel || a.toId}`,
          madeWhat: `a move${outcome.refused.length === 0 ? "" : `, though ${String(outcome.refused.length)} couldn't be moved`}`,
          after: <Refused outcome={outcome} />,
        };
      }}
      madeWhat="a move"
      saveLabel="Move them"
    />
  );
}
