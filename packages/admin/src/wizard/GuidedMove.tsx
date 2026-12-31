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
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { api, ApiError, problemText, serverWords } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import type { ListedRecord } from "../records/model";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  findBarcode,
  readStorage,
  useStorage,
  type StorageLocation,
  type StorageView,
} from "../storage/queries";
import { DayInput, todayText } from "./AddLoan";
import { Wizard } from "./Wizard";
import type { WizardStep } from "./model";
import { useStartItem } from "./startItem";

export const MOVE_OBJECTS = "move-objects";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The longest place within a place (core's `MAX_POSITION_LENGTH`). */
const MAX_POSITION = 100;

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
  {
    id: "rehousing",
    get label() {
      return t("admin.wizard.guided_move.a_new_permanent_home");
    },
  },
  {
    id: "placement",
    get label() {
      return t("admin.wizard.guided_move.housed_for_the_first_time");
    },
  },
  {
    id: "return",
    get label() {
      return t("admin.wizard.guided_move.back_to_its_usual_place");
    },
  },
  {
    id: "correction",
    get label() {
      return t("admin.wizard.guided_move.found_here_correcting_where_it_is");
    },
  },
  {
    id: "exhibition",
    get label() {
      return t("admin.wizard.guided_move.to_an_exhibition_it_comes_back");
    },
  },
  {
    id: "conservation",
    get label() {
      return t("admin.wizard.guided_move.to_conservation_it_comes_back");
    },
  },
  {
    id: "digitization",
    get label() {
      return t("admin.wizard.guided_move.to_be_scanned_or_photographed_it");
    },
  },
  {
    id: "research",
    get label() {
      return t("admin.wizard.guided_move.for_research_it_comes_back");
    },
  },
  {
    id: "other",
    get label() {
      return t("admin.wizard.guided_move.something_else_it_comes_back");
    },
  },
];

/** Reasons the server takes a return day with (core's TEMPORARY_MOVE_REASONS). */
const TEMPORARY = new Set(["exhibition", "conservation", "digitization", "research", "other"]);

export function isTemporary(reason: string): boolean {
  return TEMPORARY.has(reason);
}

export const MOVE_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "what",
    get question() {
      return t("admin.wizard.guided_move.what_is_moving");
    },
    get why() {
      return t("admin.wizard.guided_move.scan_the_barcode_of_each_box");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.guided_move.spectrum_5_1_location_and_movement");
    },
  },
  {
    key: "where",
    get question() {
      return t("admin.wizard.guided_move.where_is_it_going");
    },
    get why() {
      return t("admin.wizard.guided_move.scan_the_barcode_of_the_box");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.guided_move.spectrum_5_1_location_and_movement");
    },
  },
  {
    key: "why",
    get question() {
      return t("admin.wizard.guided_move.why_is_it_moving");
    },
    get why() {
      return t("admin.wizard.guided_move.a_new_home_changes_where_it");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.guided_move.spectrum_5_1_location_and_movement");
    },
  },
  {
    key: "when",
    get question() {
      return t("admin.wizard.guided_move.when_does_it_move");
    },
    get why() {
      return t("admin.wizard.guided_move.the_day_it_moved_starts_its");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "position",
    get question() {
      return t("admin.wizard.guided_move.where_in_the_new_place_does");
    },
    get why() {
      return t("admin.wizard.guided_move.a_folder_a_drawer_or_a");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "note",
    get question() {
      return t("admin.wizard.guided_move.anything_to_note_about_the_move");
    },
    get why() {
      return t("admin.wizard.guided_move.who_moved_it_how_it_was");
    },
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
      move.position = a.position.trim().slice(0, MAX_POSITION);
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
        .map((m) =>
          m.kind === "box"
            ? t("admin.wizard.guided_move.name_a_box_with_everything_in", { name: m.name })
            : m.title,
        )
        .join("; ");
    case "where":
      return a.toId === "" ? "" : a.toLabel || a.toId;
    case "why": {
      const label = MOVE_REASON_CHOICES.find((r) => r.id === a.reason)?.label ?? "";
      return label === ""
        ? ""
        : `${label}${isTemporary(a.reason) && DAY.test(a.returnOn) ? `; ${t("admin.wizard.guided_move.back_by_return_on", { returnOn: a.returnOn })}` : ""}`;
    }
    case "when":
      return DAY.test(a.movedOn) ? a.movedOn : t("admin.wizard.guided_move.today");
    case "position":
      return a.position.trim();
    case "note":
      return [
        a.note.trim(),
        a.authorisedBy.trim() === ""
          ? ""
          : t("admin.wizard.guided_move.authorised_by_name", { name: a.authorisedBy.trim() }),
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
  // The answers as they are when a code's answer arrives, not as they were
  // when it was asked: something may have been picked meanwhile (S-1988).
  const latest = useRef(a);
  useEffect(() => {
    latest.current = a;
  }, [a]);
  const add = (m: Moving) => {
    const now = latest.current;
    const same = (x: Moving) =>
      x.kind === m.kind &&
      (x.kind === "box" && m.kind === "box"
        ? x.locationId === m.locationId
        : x.kind === "item" && m.kind === "item" && x.recordId === m.recordId);
    if (!now.moving.some(same)) set({ ...now, moving: [...now.moving, m] });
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
          const box = await findBarcode(text, props.siteId);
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
      <div
        role="group"
        aria-label={t("admin.wizard.move.scan_form")}
        onKeyDown={(event) => {
          onEnter(scan)(event);
        }}
      >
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
        verb={t("admin.wizard.guided_move.add")}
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
  readonly siteId: string;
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
        const place = await findBarcode(text, props.siteId);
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
 * Moves each item and box, one at a time, through the ordinary routes. The
 * places are read again once first, for each box's current version and
 * fields, so only its parent place changes: all of storage, so never once a
 * box (S-1988).
 */
export async function carryOut(
  a: MoveAnswers,
  notSure: readonly string[],
  today: string,
  view: StorageView | undefined,
  siteId: string,
): Promise<MoveOutcome> {
  const moved: string[] = [];
  const refused: { name: string; problem: string }[] = [];
  const moves = itemMoves(a, notSure, today);
  let i = 0;
  let fresh: StorageView | undefined;
  for (const m of a.moving) {
    if (m.kind === "item") {
      const move = moves[i];
      i += 1;
      try {
        await api("/api/storage/moves", { method: "POST", body: { move } });
        moved.push(m.title);
      } catch (error) {
        refused.push({ name: m.title, problem: serverWords(error) });
      }
      continue;
    }
    if (insideOf(view, m.locationId, a.toId)) {
      refused.push({ name: m.name, problem: t("admin.wizard.move.box_into_itself") });
      continue;
    }
    try {
      fresh ??= await readStorage(siteId);
      const stored = fresh.locations.find((l) => l.location.id === m.locationId);
      if (stored === undefined) {
        refused.push({ name: m.name, problem: t("admin.wizard.move.box_gone") });
        continue;
      }
      const { id, ...fields } = stored.location;
      await api(`/api/storage/locations/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: { location: { ...fields, parentId: a.toId } },
        ifMatch: stored.version,
        site: siteId,
      });
      moved.push(m.name);
    } catch (error) {
      refused.push({ name: m.name, problem: serverWords(error) });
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
  const start = useStartItem(siteId, props.draftId);
  if (me.isPending || storage.isPending || start.pending)
    return <p role="status">{t("common.loading")}</p>;
  // Only when nothing was read: a later miss never takes the answers away (S-1988).
  if (me.data?.organizationId === undefined || storage.data === undefined) {
    const refused = !(storage.error instanceof ApiError) || storage.error.status === 403;
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.move.title")}</h1>
        <Note tone="blue">
          {refused ? t("admin.wizard.move.no_rights") : problemText(storage.error)}
        </Note>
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
      initial={
        start.item === undefined ? EMPTY : { ...EMPTY, moving: [{ kind: "item", ...start.item }] }
      }
      again={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeMove}
      encode={(a) => ({ ...a, moving: a.moving.map((m) => ({ ...m })) })}
      label={(a) =>
        a.toLabel === ""
          ? t("admin.wizard.guided_move.a_move")
          : t("admin.wizard.guided_move.moving_number_to_to_label", {
              moving: a.moving.length,
              toLabel: a.toLabel,
            }).slice(0, 200)
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "what":
            return <WhatStep siteId={siteId} answers={a} set={set} />;
          case "where":
            return <WhereStep siteId={siteId} answers={a} set={set} view={view} />;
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
                maxLength={MAX_POSITION}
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
        const outcome = await carryOut(a, notSure, todayText(), view, siteId);
        if (outcome.moved.length === 0) {
          // Nothing moved: the person can fix the answers and try again.
          throw new Error(outcome.refused[0]?.problem ?? t("admin.wizard.move.nothing_to_move"));
        }
        const n = outcome.moved.length;
        return {
          title: t("admin.wizard.guided_move.n_things_to_to_label", {
            n,
            toLabel: a.toLabel || a.toId,
          }),
          madeWhat: t("admin.wizard.guided_move.a_move_what", {
            what:
              outcome.refused.length === 0
                ? ""
                : `, ${t("admin.wizard.guided_move.though_refused_number_couldn_t_be", { refused: outcome.refused.length })}`,
          }),
          after: <Refused outcome={outcome} />,
        };
      }}
      madeWhat={t("admin.wizard.guided_move.a_move_2")}
      saveLabel={t("admin.wizard.guided_move.move_them")}
    />
  );
}
