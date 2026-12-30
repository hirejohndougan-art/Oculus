/**
 * Several exhibits at once in the Exhibits list (S-3230; John, 2026-12-29):
 * ticked, then published (S-3390), moved to Past exhibits, deleted, put back or erased; and the
 * whole Trash emptied. Each move is asked first, as for one, but for "Put
 * back" from the Trash, which nothing public comes of. What can't be done
 * stays where it is, ticked, and says why.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems, refusalText } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { confirmationOf, issueLine, issuesOf, type Confirmation } from "../settings/templateForm";
import { moveExhibit, type Move } from "./ExhibitMoves";
import styles from "./ExhibitsTab.module.css";
import { sitePagesKey, someParts, type ExhibitPlace, type ListedPart } from "./pageLists";

interface Named {
  readonly id: string;
  readonly name: string;
  /** The step of its setup it was left at. */
  readonly setup?: number;
}
interface Outcome {
  readonly done: readonly string[];
  readonly failed: readonly (Named & { readonly lines: readonly string[] })[];
  /** Put back only once what the accessibility check found is confirmed. */
  readonly warned: readonly (Named & { readonly asked: Confirmation })[];
}
/** What is being asked: these exhibits, or the whole Trash as it was then. */
interface Asking {
  readonly move: Move | "empty";
  readonly these: readonly Named[];
}

/** As many as the server erases, or lists, in one request. */
const AT_ONCE = 100;

/** Whether an answer is about this one exhibit, so that the others can still go on. */
const ofOne = (error: unknown): error is ApiError =>
  error instanceof ApiError && [404, 409, 412, 422].includes(error.status);

/** Erases these, and only these, in as few requests as it takes. */
async function eraseThese(
  siteId: string,
  these: readonly Named[],
  on: (n: number) => void,
): Promise<Outcome> {
  const failed: (Named & { lines: readonly string[] })[] = [];
  for (let i = 0; i < these.length; i += AT_ONCE) {
    const some = these.slice(i, i + AT_ONCE);
    const { kept } = await api<{ kept: readonly { readonly id: string }[] }>(
      `/api/sites/${encodeURIComponent(siteId)}/exhibit-trash/erase`,
      { body: { exhibitIds: some.map((p) => p.id) } },
    );
    for (const one of kept) {
      const named = some.find((p) => p.id === one.id);
      const lines = issuesOf(one as Readonly<Record<string, unknown>>).map((x) => issueLine(x, []));
      if (named !== undefined) failed.push({ ...named, lines });
    }
    on(Math.min(i + AT_ONCE, these.length));
  }
  const kept = new Set(failed.map((f) => f.id));
  return { done: these.flatMap((p) => (kept.has(p.id) ? [] : [p.id])), failed, warned: [] };
}

/** Moves each in turn; one that is refused doesn't stop the rest. */
async function moveThese(
  siteId: string,
  these: readonly Named[],
  move: Move,
  confirmed: ReadonlyMap<string, Confirmation["confirm"]>,
  on: (n: number) => void,
): Promise<Outcome> {
  const done: string[] = [];
  const failed: (Named & { lines: readonly string[] })[] = [];
  const warned: (Named & { asked: Confirmation })[] = [];
  for (const [i, one] of these.entries()) {
    try {
      await moveExhibit(siteId, one.id, move, confirmed.get(one.id));
      done.push(one.id);
    } catch (error) {
      const asked =
        error instanceof ApiError && error.code === "confirmation_required"
          ? confirmationOf(issuesOf(error.body))
          : undefined;
      if (asked !== undefined && asked.confirm.length > 0) warned.push({ ...one, asked });
      else {
        // Signed out, offline or too many at once: the rest would meet the same.
        const rest = ofOne(error) ? [one] : these.slice(i);
        failed.push(...rest.map((p) => ({ ...p, lines: refusalText(error) })));
        if (rest.length > 1) break;
      }
    }
    on(i + 1);
  }
  return { done, failed, warned };
}

/** Every exhibit in the Trash, whatever the list is showing. */
async function allInTrash(siteId: string): Promise<readonly Named[]> {
  const all = new Map<string, Named>();
  for (let page = 0; ; page += 1) {
    const { parts, total } = await someParts(
      siteId,
      { kind: "exhibit", place: "trash" },
      AT_ONCE,
      page * AT_ONCE,
    );
    for (const { id, name } of parts) all.set(id, { id, name });
    if (parts.length === 0 || (page + 1) * AT_ONCE >= total) return [...all.values()];
  }
}

const YES = {
  publish: "exhibits.several.publish_yes",
  past: "exhibits.several.past_yes",
  trash: "exhibits.several.trash_yes",
  "put-back": "exhibits.several.back_yes",
  erase: "exhibits.several.erase_yes",
  empty: "exhibits.several.empty_yes",
} as const;
const ASK = {
  publish: "exhibits.several.publish_sure",
  past: "exhibits.several.past_sure",
  trash: "exhibits.several.trash_sure",
  "put-back": "exhibits.several.back_sure",
  erase: "exhibits.several.erase_sure",
  empty: "exhibits.several.empty_sure",
} as const;
const WHAT = {
  publish: "exhibits.several.publish_what",
  past: "exhibits.several.past_what",
  trash: "exhibits.several.trash_what",
  "put-back": "exhibits.several.back_what",
  erase: "exhibits.several.erase_what",
  empty: "exhibits.several.erase_what",
} as const;

function saidOf(move: Move | "empty", place: ExhibitPlace, count: number): string {
  if (move === "publish") return t("exhibits.several.said_published", { count });
  if (move === "past") return t("exhibits.several.said_past", { count });
  if (move === "trash") return t("exhibits.several.said_trash", { count });
  if (move === "put-back")
    return t(place === "trash" ? "exhibits.several.said_out" : "exhibits.several.said_back", {
      count,
    });
  return t("exhibits.several.said_erased", { count });
}

/** The box beside one exhibit in the list. */
export function PickOne(props: {
  readonly name: string;
  readonly picked: boolean;
  readonly onChange: (picked: boolean) => void;
}) {
  return (
    <CheckboxField
      aria-label={t("exhibits.several.select", { name: props.name })}
      isSelected={props.picked}
      onChange={props.onChange}
    >
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
      </CheckboxButton>
    </CheckboxField>
  );
}

/** Above the list: select all, what to do with those ticked, and "Empty the Trash". */
export function Together(props: {
  readonly siteId: string;
  readonly place: ExhibitPlace;
  /** How many are in this place, on the screen or not. */
  readonly count: number;
  /** Those on the screen: only what is seen is ever ticked. */
  readonly shown: readonly ListedPart[];
  readonly picked: ReadonlySet<string>;
  readonly onPick: (picked: ReadonlySet<string>) => void;
  /** Something is asked or done here, so what was said or asked of one goes. */
  readonly onStart: () => void;
}) {
  const { siteId, place, shown, picked, onPick } = props;
  const queries = useQueryClient();
  const [asking, setAsking] = useState<Asking>();
  const [at, setAt] = useState<{ readonly done: number; readonly of: number }>();
  const [came, setCame] = useState<{ readonly move: Asking["move"]; readonly outcome: Outcome }>();
  const [error, setError] = useState<unknown>(null);
  const chosen = shown.filter((p) => picked.has(p.id));
  const busy = at !== undefined;
  const trash = place === "trash" && props.count > 0;

  const start = () => {
    props.onStart();
    setCame(undefined);
    setError(null);
  };
  const run = async (
    { move, these }: Asking,
    confirmed: ReadonlyMap<string, Confirmation["confirm"]> = new Map(),
  ) => {
    start();
    setAsking(undefined);
    const on = (done: number) => {
      setAt({ done, of: these.length });
    };
    on(0);
    try {
      const outcome =
        move === "erase" || move === "empty"
          ? await eraseThese(siteId, these, on)
          : await moveThese(siteId, these, move, confirmed, on);
      setCame({ move, outcome });
      onPick(new Set([...outcome.failed, ...outcome.warned].map((p) => p.id)));
    } catch (failed) {
      setError(failed);
    } finally {
      // Read again even after a failure: some may have gone.
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      setAt(undefined);
    }
  };
  const ask = (move: Move, words: string) => (
    <Button
      variant="secondary"
      isDisabled={busy}
      expanded={asking?.move === move}
      onPress={() => {
        start();
        setAsking({ move, these: chosen });
      }}
    >
      {words}
    </Button>
  );
  const empty = async () => {
    start();
    try {
      // Those there now, by name: one deleted while this is asked isn't erased with them.
      setAsking({ move: "empty", these: await allInTrash(siteId) });
    } catch (failed) {
      setError(failed);
    }
  };
  const said = came === undefined ? undefined : came.outcome;
  return (
    <>
      <div aria-live="polite">
        {came !== undefined && came.outcome.done.length > 0 ? (
          <Note tone="green">{saidOf(came.move, place, came.outcome.done.length)}</Note>
        ) : null}
        {at === undefined ? null : (
          <p className={records.meta}>{t("exhibits.several.working", { ...at })}</p>
        )}
      </div>
      {shown.length === 0 && !trash ? null : (
        <div className={styles.together} role="group" aria-label={t("exhibits.several.group")}>
          {shown.length === 0 ? null : (
            <CheckboxField
              isSelected={chosen.length === shown.length}
              isIndeterminate={chosen.length > 0 && chosen.length < shown.length}
              isDisabled={busy}
              onChange={(on) => {
                setAsking(undefined);
                onPick(new Set(on ? shown.map((p) => p.id) : []));
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("exhibits.several.select_all", { count: shown.length })}
              </CheckboxButton>
            </CheckboxField>
          )}
          {chosen.length === 0 ? null : (
            <>
              <span className={records.meta}>
                {t("exhibits.several.selected", { count: chosen.length })}
              </span>
              {place === "drafts" ? ask("publish", t("exhibits.publish")) : null}
              {place === "site" ? ask("past", t("exhibits.to_past")) : null}
              {place === "past" ? ask("put-back", t("exhibits.back")) : null}
              {place === "trash" ? (
                <>
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => void run({ move: "put-back", these: chosen })}
                  >
                    {t("exhibits.out_of_trash")}
                  </Button>
                  {ask("erase", t("exhibits.erase"))}
                </>
              ) : (
                ask("trash", t("exhibits.delete"))
              )}
            </>
          )}
          {trash ? (
            <div className={styles.empty}>
              <Button
                variant="secondary"
                isDisabled={busy}
                expanded={asking?.move === "empty"}
                onPress={() => void empty()}
              >
                {t("exhibits.several.empty")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {asking === undefined ? null : (
        <div
          className={`${styles.asking} ${styles.askingAll}`}
          role="group"
          aria-label={t(ASK[asking.move], { count: asking.these.length })}
        >
          <p role="status">
            <strong>{t(ASK[asking.move], { count: asking.these.length })}</strong>
          </p>
          <ul className={styles.names}>
            {asking.these.map((p) => (
              <li key={p.id}>
                {asking.move === "publish" && p.setup !== undefined
                  ? t("exhibits.several.setup_left", { name: p.name })
                  : p.name}
              </li>
            ))}
          </ul>
          <p>{t(WHAT[asking.move])}</p>
          <div className={settings.row}>
            <Button variant="primary" onPress={() => void run(asking)}>
              {t(YES[asking.move])}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setAsking(undefined);
              }}
            >
              {t("exhibits.several.leave")}
            </Button>
          </div>
        </div>
      )}
      {said === undefined || said.failed.length === 0 ? null : (
        <div role="alert">
          <Note tone="amber">
            {t("exhibits.several.failed", { count: said.failed.length })}
            <ul className={records.issues}>
              {said.failed.map((f) => (
                <li key={f.id}>
                  <strong>{f.name}</strong>: {f.lines.join(" ")}
                </li>
              ))}
            </ul>
          </Note>
        </div>
      )}
      {said === undefined || said.warned.length === 0 ? null : (
        <div role="alert">
          <Note tone="amber">
            {t(
              came?.move === "publish"
                ? "exhibits.several.publish_warned"
                : "exhibits.several.warned",
              { count: said.warned.length },
            )}
            <ul className={records.issues}>
              {said.warned.map((w) => (
                <li key={w.id}>
                  <strong>{w.name}</strong>: {w.asked.messages.join(" ")}
                </li>
              ))}
            </ul>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() =>
                void run(
                  {
                    move: came?.move ?? "put-back",
                    these: said.warned.map(({ id, name }) => ({ id, name })),
                  },
                  new Map(said.warned.map((w) => [w.id, w.asked.confirm])),
                )
              }
            >
              {t(
                came?.move === "publish"
                  ? "exhibits.several.publish_anyway"
                  : "exhibits.several.back_anyway",
              )}
            </Button>
          </Note>
        </div>
      )}
      <Problems error={error} />
    </>
  );
}
