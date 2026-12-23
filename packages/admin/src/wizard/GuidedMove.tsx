/**
 * "Move objects" (S-475, the third procedure of T-191): the Spectrum
 * location and movement control procedure as a guided path on the wizard
 * framework (T-179). Scan or find the items and boxes, scan or find where
 * they go, say why and when, check, and move them all at once.
 *
 * Nothing here has rights of its own: an item moves through
 * `POST /api/storage/moves` and boxes by changing the place they are in
 * (`POST /api/storage/location-changes`, all or none, from the versions
 * just read), so the server's storage rules and the person's permission
 * checks decide. **A box's contents move with it** (T-133): what is linked
 * to a box reads its place through the box, so an item picked together with
 * the box it is in isn't moved on its own. The order follows Spectrum 5.1's
 * location and movement control (a reference only; no text is copied).
 *
 * If some items are refused, those that moved are remembered, so saving
 * again moves only the rest.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import type { ListedRecord } from "../records/model";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  STORAGE_KEY,
  STORAGE_NOT_PERMITTED,
  saveLocations,
  useContents,
  useStorage,
  type ContainerContents,
  type StorageLocation,
  type StorageView,
} from "../storage/queries";
import { DayInput, todayText } from "./AddLoan";
import { Wizard } from "./Wizard";
import { WizardProblem, saveProblemText } from "./problems";
import type { WizardStep } from "./model";

export const MOVE_OBJECTS = "move-objects";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The most things moved in one go. */
export const MAX_MOVED = 200;
/** The most matches shown for one scan or search. */
const MAX_MATCHES = 10;

/** Something to move: a box (or any container), or an item. */
export interface Moving {
  readonly kind: "box" | "item";
  readonly id: string;
  readonly title: string;
}

export interface MoveAnswers {
  readonly things: readonly Moving[];
  readonly placeId: string;
  readonly placeLabel: string;
  /** Where in the place an item sits ("Folder 3"). */
  readonly position: string;
  readonly reason: string;
  readonly movedOn: string;
  /** For a move for a while: when it is due back. */
  readonly returnOn: string;
  readonly note: string;
}

const EMPTY: MoveAnswers = Object.freeze({
  things: [],
  placeId: "",
  placeLabel: "",
  position: "",
  reason: "",
  movedOn: "",
  returnOn: "",
  note: "",
});

/**
 * Why an item moves, in plain words. Loans and departures aren't here: a
 * loan sends its items itself, and leaving is an object exit.
 */
export const MOVE_REASON_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  { id: "rehousing", label: "This is its new home" },
  { id: "placement", label: "It is being put away for the first time" },
  { id: "return", label: "It is going back where it belongs" },
  { id: "correction", label: "It was here already: the record was wrong" },
  { id: "exhibition", label: "For an exhibition (for a while)" },
  { id: "conservation", label: "For conservation (for a while)" },
  { id: "digitization", label: "To be scanned (for a while)" },
  { id: "photography", label: "For photography (for a while)" },
  { id: "research", label: "For a researcher (for a while)" },
  { id: "other", label: "Something else (for a while)" },
];

/** Whether a reason is a move for a while, which may say when it is due back. */
export function forAWhile(reason: string): boolean {
  return [
    "exhibition",
    "conservation",
    "digitization",
    "photography",
    "research",
    "other",
  ].includes(reason);
}

export const MOVE_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "things",
    question: "What is moving?",
    why: "Scan the barcode of a box or the number of an item, or search for them. Everything in a box moves with the box.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "place",
    question: "Where is it going?",
    why: "Scan the barcode of the shelf or box it goes in, or find it by name. The next person looks for it here.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "reason",
    question: "Why is it moving?",
    why: "A new home changes where it belongs. A move for a while keeps its home, so it can be put back.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "when",
    question: "When does it move?",
    why: "The day it moved is kept in its history. For a move for a while, the day it is due back is what the reminders use.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 location and movement control",
  },
  {
    key: "note",
    question: "Anything to note?",
    why: "Who carried it, how it was packed, or anything the next person should know.",
    required: false,
    allowNotSure: true,
  },
]);

/** The steps for what is moving: a box on its own has no reason, day or note to keep. */
export function moveSteps(a: MoveAnswers): readonly WizardStep[] {
  const boxesOnly = a.things.length > 0 && a.things.every((x) => x.kind === "box");
  return boxesOnly ? MOVE_STEPS.filter((s) => s.key === "things" || s.key === "place") : MOVE_STEPS;
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeMove(raw: unknown): MoveAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    if (k === "things" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (a.things !== undefined) {
    if (!Array.isArray(a.things)) return undefined;
    const things: Moving[] = [];
    for (const x of a.things as unknown[]) {
      if (typeof x !== "object" || x === null) return undefined;
      const { kind, id, title } = x as Record<string, unknown>;
      if ((kind !== "box" && kind !== "item") || typeof id !== "string") return undefined;
      if (typeof title !== "string") return undefined;
      things.push({ kind, id, title: title.slice(0, 500) });
    }
    out.things = things.slice(0, MAX_MOVED);
  }
  return out as unknown as MoveAnswers;
}

/** A place with the places it is in, outermost first: "Room › Shelf 2 › Box 12". */
export function placeLabel(view: StorageView, id: string): string {
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const names: string[] = [];
  const seen = new Set<string>();
  let at = byId.get(id);
  while (at !== undefined && !seen.has(at.id)) {
    seen.add(at.id);
    names.unshift(at.name);
    at = at.parentId === undefined ? undefined : byId.get(at.parentId);
  }
  return names.join(" › ");
}

/** The places that are inside any of `ids`, and those themselves: a box can't go into itself. */
export function insideOf(view: StorageView, ids: readonly string[]): ReadonlySet<string> {
  const inside = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const { location: l } of view.locations) {
      if (l.parentId !== undefined && inside.has(l.parentId) && !inside.has(l.id)) {
        inside.add(l.id);
        grew = true;
      }
    }
  }
  return inside;
}

/** What a scan or search finds among the places: the one with that barcode, or those whose name has the words. */
export function findPlaces(
  view: StorageView,
  text: string,
  accept: (l: StorageLocation) => boolean,
): { readonly exact: boolean; readonly found: readonly StorageLocation[] } {
  const q = text.trim().toLowerCase();
  if (q === "") return { exact: false, found: [] };
  const places = view.locations.map((l) => l.location).filter(accept);
  const scanned = places.filter((l) => l.barcode?.trim().toLowerCase() === q);
  if (scanned.length > 0) return { exact: true, found: scanned };
  return {
    exact: false,
    found: places.filter((l) => placeLabel(view, l.id).toLowerCase().includes(q)),
  };
}

/** One item's move, as `POST /api/storage/moves` takes it. */
export function itemMove(
  recordId: string,
  a: MoveAnswers,
  notSure: readonly string[],
): Record<string, unknown> {
  return {
    recordId,
    locationId: a.placeId,
    movedOn: a.movedOn,
    reason: a.reason,
    ...(a.position.trim() === "" ? {} : { position: a.position.trim() }),
    ...(forAWhile(a.reason) && DAY.test(a.returnOn) ? { expectedReturnOn: a.returnOn } : {}),
    ...(notSure.includes("note") || a.note.trim() === "" ? {} : { note: a.note.trim() }),
  };
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function moveAnswerText(step: WizardStep, a: MoveAnswers): string {
  switch (step.key) {
    case "things":
      return a.things
        .map((x) =>
          x.kind === "box" ? t("admin.wizard.move.box_and_contents", { name: x.title }) : x.title,
        )
        .join("; ");
    case "place":
      return a.placeId === ""
        ? ""
        : `${a.placeLabel || a.placeId}${a.position.trim() === "" ? "" : `, ${a.position.trim()}`}`;
    case "reason":
      return MOVE_REASON_CHOICES.find((r) => r.id === a.reason)?.label ?? "";
    case "when":
      return DAY.test(a.movedOn)
        ? `${a.movedOn}${
            forAWhile(a.reason) && DAY.test(a.returnOn)
              ? `; ${t("admin.wizard.move.back_by", { day: a.returnOn })}`
              : ""
          }`
        : "";
    case "note":
      return a.note.trim();
    default:
      return "";
  }
}

/**
 * One box to scan into or type in. Enter (which a scanner sends) finds, and
 * never moves the wizard on; the box is emptied and keeps the cursor when
 * something was found, so scan after scan works without the mouse.
 */
function ScanBox(props: {
  readonly label: string;
  readonly help: string;
  /** Finds what was scanned or typed; true when it was taken (the box empties). */
  readonly onFind: (text: string) => boolean | Promise<boolean>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const find = async () => {
    if (busy || text.trim() === "") return;
    setBusy(true);
    try {
      if (await props.onFind(text.trim())) setText("");
    } finally {
      setBusy(false);
      field.current?.querySelector("input")?.focus();
    }
  };
  return (
    <div
      ref={field}
      onKeyDownCapture={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          event.stopPropagation();
          void find();
        }
      }}
    >
      <TextInput
        label={props.label}
        help={props.help}
        value={text}
        maxLength={200}
        onChange={setText}
      />
      <Button variant="secondary" isDisabled={busy} onPress={() => void find()}>
        {t("admin.wizard.move.find")}
      </Button>
    </div>
  );
}

/** How much moves with a box. */
function BoxHolds(props: { readonly id: string }) {
  const contents = useContents(props.id, true);
  if (contents.data === undefined) return null;
  const records = contents.data.records.length;
  const boxes = contents.data.inside.length;
  return (
    <span className={styles.meta}>
      {records === 0 && boxes === 0
        ? t("admin.wizard.move.box_empty")
        : t("admin.wizard.move.box_holds", { records, boxes })}
    </span>
  );
}

function PickThings(props: {
  readonly siteId: string;
  readonly view: StorageView;
  readonly answers: MoveAnswers;
  readonly set: (a: MoveAnswers) => void;
}) {
  const { answers: a, set, view } = props;
  const [matches, setMatches] = useState<readonly Moving[]>([]);
  const [message, setMessage] = useState("");

  const add = (x: Moving) => {
    setMatches([]);
    if (a.things.some((y) => y.id === x.id)) {
      setMessage(t("admin.wizard.move.already", { name: x.title }));
      return;
    }
    if (a.things.length >= MAX_MOVED) {
      setMessage(t("admin.wizard.move.too_many", { max: MAX_MOVED }));
      return;
    }
    setMessage(t("admin.wizard.move.added", { name: x.title }));
    set({ ...a, things: [...a.things, x] });
  };

  async function find(text: string): Promise<boolean> {
    setMatches([]);
    const places = findPlaces(view, text, (l) => l.container === true);
    const boxes = places.found.map((l): Moving => ({
      kind: "box",
      id: l.id,
      title: placeLabel(view, l.id),
    }));
    if (places.exact && boxes[0] !== undefined) {
      add(boxes[0]);
      return true;
    }
    let records: readonly ListedRecord[];
    try {
      const query = new URLSearchParams({ q: text, limit: String(MAX_MATCHES) });
      records = (
        await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
          site: props.siteId,
        })
      ).records;
    } catch (error) {
      setMessage(problemText(error));
      return false;
    }
    const found = [
      ...boxes.slice(0, MAX_MATCHES),
      ...records
        .filter((r) => r.kind !== "agent")
        .map((r): Moving => ({ kind: "item", id: r.recordId, title: r.title })),
    ];
    if (found.length === 0) {
      setMessage(t("admin.wizard.move.nothing_found", { text }));
      return false;
    }
    if (found.length === 1 && found[0] !== undefined) {
      add(found[0]);
      return true;
    }
    setMatches(found);
    setMessage(t("admin.wizard.move.choose_one"));
    return true;
  }

  return (
    <>
      {a.things.length === 0 ? null : (
        <ul aria-label={t("admin.wizard.move.moving")}>
          {a.things.map((x) => (
            <li key={x.id}>
              <strong>{x.title}</strong> {x.kind === "box" ? <BoxHolds id={x.id} /> : null}{" "}
              <Button
                variant="link"
                aria-label={t("admin.wizard.move.take_off_named", { name: x.title })}
                onPress={() => {
                  set({ ...a, things: a.things.filter((y) => y.id !== x.id) });
                }}
              >
                {t("admin.wizard.move.take_off")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ScanBox
        label={t("admin.wizard.move.scan_what")}
        help={t("admin.wizard.move.scan_what_help")}
        onFind={find}
      />
      <p role="status" className={styles.meta}>
        {message}
      </p>
      {matches.length === 0 ? null : (
        <ul aria-label={t("admin.wizard.move.matches")}>
          {matches.map((m) => (
            <li key={m.id}>
              <Button
                variant="secondary"
                onPress={() => {
                  add(m);
                }}
              >
                {m.kind === "box" ? t("admin.wizard.move.box", { name: m.title }) : m.title}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function PickPlace(props: {
  readonly view: StorageView;
  readonly answers: MoveAnswers;
  readonly set: (a: MoveAnswers) => void;
}) {
  const { answers: a, set, view } = props;
  const [matches, setMatches] = useState<readonly StorageLocation[]>([]);
  const [message, setMessage] = useState("");
  const moving = insideOf(
    view,
    a.things.filter((x) => x.kind === "box").map((x) => x.id),
  );
  const choose = (l: StorageLocation) => {
    setMatches([]);
    setMessage("");
    set({ ...a, placeId: l.id, placeLabel: placeLabel(view, l.id) });
  };
  const find = (text: string): boolean => {
    setMatches([]);
    const { found } = findPlaces(view, text, () => true);
    const free = found.filter((l) => !moving.has(l.id));
    if (free.length === 0) {
      setMessage(
        found.length === 0
          ? t("admin.wizard.move.no_place", { text })
          : t("admin.wizard.move.into_itself"),
      );
      return false;
    }
    if (free.length === 1 && free[0] !== undefined) {
      choose(free[0]);
      return true;
    }
    setMatches(free.slice(0, MAX_MATCHES));
    setMessage(
      free.length > MAX_MATCHES
        ? t("admin.wizard.move.many_places", { shown: MAX_MATCHES, count: free.length })
        : t("admin.wizard.move.choose_one"),
    );
    return true;
  };
  return (
    <>
      {a.placeId === "" ? null : (
        <p>
          {t("admin.wizard.move.going_to")} <strong>{a.placeLabel || a.placeId}</strong>
        </p>
      )}
      <ScanBox
        label={t("admin.wizard.move.scan_where")}
        help={t("admin.wizard.move.scan_where_help")}
        onFind={find}
      />
      <p role="status" className={styles.meta}>
        {message}
      </p>
      {matches.length === 0 ? null : (
        <ul aria-label={t("admin.wizard.move.places")}>
          {matches.map((l) => (
            <li key={l.id}>
              <Button
                variant="secondary"
                onPress={() => {
                  choose(l);
                }}
              >
                {placeLabel(view, l.id)}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {a.things.some((x) => x.kind === "item") ? (
        <TextInput
          label={t("admin.wizard.move.position")}
          help={t("admin.wizard.move.position_help")}
          value={a.position}
          maxLength={200}
          onChange={(v) => {
            set({ ...a, position: v });
          }}
        />
      ) : null}
      <p>
        <TextLink href="/storage">{t("admin.wizard.move.add_place")}</TextLink>
      </p>
    </>
  );
}

/** What one save moved, kept between tries so nothing is moved twice. */
interface Done {
  /** The answers these were moved for: a changed place, day or reason starts afresh. */
  readonly plan: string;
  readonly ids: Set<string>;
}

export function GuidedMove(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const storage = useStorage();
  const done = useRef<Done | undefined>(undefined);
  if (storage.isPending) return <p role="status">{t("common.loading")}</p>;
  if (storage.isError) {
    const refused = storage.error instanceof ApiError && storage.error.status === 403;
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.move.title")}</h1>
        <Note tone={refused ? "blue" : "amber"}>
          {refused ? STORAGE_NOT_PERMITTED : problemText(storage.error)}
        </Note>
      </>
    );
  }
  const view = storage.data;

  async function moveBoxes(a: MoveAnswers, boxes: readonly Moving[]) {
    // From the versions as they are now, not when the wizard was opened.
    const now = await api<StorageView>("/api/storage");
    if (
      insideOf(
        now,
        boxes.map((b) => b.id),
      ).has(a.placeId)
    ) {
      throw new WizardProblem(t("admin.wizard.move.into_itself"));
    }
    const changes = boxes.map((b) => {
      const stored = now.locations.find((l) => l.location.id === b.id);
      if (stored === undefined) {
        throw new WizardProblem(t("admin.wizard.move.box_gone", { name: b.title }));
      }
      const { id, ...fields } = stored.location;
      return {
        locationId: id,
        expectedVersion: stored.version,
        location: { ...fields, parentId: a.placeId },
      };
    });
    await saveLocations(changes);
  }

  return (
    <Wizard<MoveAnswers>
      siteId={siteId}
      wizard={MOVE_OBJECTS}
      title={t("admin.wizard.move.title")}
      lead={t("admin.wizard.move.lead")}
      steps={MOVE_STEPS}
      stepsFor={moveSteps}
      initial={{ ...EMPTY, movedOn: todayText() }}
      draftId={props.draftId ?? undefined}
      decode={decodeMove}
      encode={(a) => ({ ...a, things: a.things.map((x) => ({ ...x })) })}
      label={(a) =>
        a.things.length === 0
          ? t("admin.wizard.move.title")
          : a.things.length === 1
            ? (a.things[0]?.title ?? "")
            : t("admin.wizard.move.several", { count: a.things.length })
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "things":
            return <PickThings siteId={siteId} view={view} answers={a} set={set} />;
          case "place":
            return <PickPlace view={view} answers={a} set={set} />;
          case "reason":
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
                {a.things.some((x) => x.kind === "box") ? (
                  <p className={styles.meta}>{t("admin.wizard.move.reason_items_only")}</p>
                ) : null}
              </>
            );
          case "when":
            return (
              <>
                <DayInput
                  label={t("admin.wizard.move.moved_on")}
                  value={a.movedOn}
                  onChange={(v) => {
                    set({ ...a, movedOn: v });
                  }}
                />
                {forAWhile(a.reason) ? (
                  <DayInput
                    label={t("admin.wizard.move.due_back")}
                    value={a.returnOn}
                    onChange={(v) => {
                      set({ ...a, returnOn: v });
                    }}
                  />
                ) : null}
              </>
            );
          default:
            return (
              <TextInput
                label={t("admin.wizard.move.note")}
                value={a.note}
                multiline
                onChange={(v) => {
                  set({ ...a, note: v });
                }}
              />
            );
        }
      }}
      answerText={(step, a) => {
        // Due back before it leaves: the step counts as unanswered, so the review says so.
        if (step.key === "when" && forAWhile(a.reason) && DAY.test(a.returnOn)) {
          if (a.returnOn < a.movedOn) return "";
        }
        return moveAnswerText(step, a);
      }}
      fullForm={() => {
        void navigate(`/sites/${siteId}/move-by-scanning`);
      }}
      save={async (a, notSure) => {
        const plan = JSON.stringify([
          a.placeId,
          a.position,
          a.reason,
          a.movedOn,
          a.returnOn,
          a.note,
          notSure,
        ]);
        if (done.current?.plan !== plan) done.current = { plan, ids: new Set() };
        const moved = done.current.ids;
        const boxes = a.things.filter((x) => x.kind === "box");
        const items = a.things.filter((x) => x.kind === "item");

        // An item in a box that is moving goes with the box.
        const inBoxes = new Set<string>();
        if (items.length > 0) {
          for (const b of boxes) {
            const holds = await api<ContainerContents>(
              `/api/storage/locations/${encodeURIComponent(b.id)}/contents?within=true`,
            );
            for (const r of holds.records) inBoxes.add(r.recordId);
          }
        }
        const boxesLeft = boxes.filter((b) => !moved.has(b.id));
        if (boxesLeft.length > 0) {
          await moveBoxes(a, boxesLeft);
          for (const b of boxesLeft) moved.add(b.id);
        }
        const refused: string[] = [];
        for (const x of items) {
          if (moved.has(x.id) || inBoxes.has(x.id)) continue;
          try {
            await api("/api/storage/moves", {
              method: "POST",
              body: { move: itemMove(x.id, a, notSure) },
            });
            moved.add(x.id);
          } catch (error) {
            refused.push(`${x.title}: ${saveProblemText(error)}`);
          }
        }
        await queries.invalidateQueries({ queryKey: STORAGE_KEY });
        if (refused.length > 0) {
          throw new WizardProblem(
            `${t("admin.wizard.move.partly", { moved: moved.size, left: refused.length })} ${refused
              .slice(0, 5)
              .join(" ")}`,
          );
        }
        done.current = undefined;
        const together = items.filter((x) => inBoxes.has(x.id));
        return {
          title: t("admin.wizard.move.saved", {
            what:
              a.things.length === 1
                ? (a.things[0]?.title ?? "")
                : t("admin.wizard.move.several", { count: a.things.length }),
            place: a.placeLabel || a.placeId,
          }),
          href: `/storage/locations/${a.placeId}`,
          madeWhat: "",
          ...(together.length === 0
            ? {}
            : {
                after: (
                  <Note tone="blue">
                    {t("admin.wizard.move.went_with_box", {
                      names: together.map((x) => x.title).join("; "),
                    })}
                  </Note>
                ),
              }),
        };
      }}
      madeWhat=""
      saveLabel={t("admin.wizard.move.save")}
    />
  );
}
