/**
 * Updating records from a spreadsheet (T-116, D-646): every row's changes,
 * before and after, each of which the person may leave out; then the save,
 * in calls as big as the server takes, and the undo. The person's earlier
 * updates on the site are listed with an undo each. A record is only ever
 * changed by "Save the changes".
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { recordPath } from "../records/model";
import styles from "../records/Records.module.css";
import { callSizeOf, sendInCalls } from "../sets/batch-calls";
import { sheetProblem, type UpdatePage, type UpdateRow } from "./sheetApi";

export interface UpdateResult {
  readonly row: number;
  readonly recordId?: string;
  readonly outcome: "saved" | "proposed" | "unchanged" | "refused" | "not_reached";
  readonly problems?: readonly string[];
}

interface UndoReply {
  readonly results: readonly {
    readonly row: number;
    readonly recordId: string;
    readonly outcome: "undone" | "refused" | "confirm";
    readonly problems?: readonly string[];
  }[];
  readonly next?: number;
}

interface PastUpdate {
  readonly id: string;
  readonly fileName: string;
  readonly madeAt: string;
  readonly records: number;
  readonly undone: number;
}

const UPDATES = "/api/spreadsheet-imports/updates";
/** How many rows' changes are shown at first, and with each "Show more". */
const SHOWN = 100;

/**
 * Saves these rows' changes in calls as big as the server takes. Never
 * throws: what was saved before a call failed stands, and can be undone.
 */
export async function saveUpdateRows(
  rows: readonly UpdateRow[],
  limit: number,
  /** Sends one call of the save: `rows` and the update's `run`, as the query names them. */
  send: (more: readonly string[]) => Promise<{ readonly results: readonly UpdateResult[] }>,
  onProgress?: (results: readonly UpdateResult[]) => void,
): Promise<{ readonly results: readonly UpdateResult[]; readonly problem?: string }> {
  const run = crypto.randomUUID();
  let all: readonly UpdateResult[] = [];
  try {
    await sendInCalls(
      rows.map((r) => ({ id: String(r.row), version: r.version ?? 0 })),
      callSizeOf(limit),
      async (chunk) => {
        const part = chunk.map((r) => `${r.id}.${String(r.version)}`).join(",");
        const reply = await send([`rows=${part}&run=${run}`]);
        return reply.results.map((r) => ({ ...r, id: String(r.row) }));
      },
      (done) => {
        all = [...all, ...done];
        onProgress?.(all);
      },
    );
    return { results: all };
  } catch (error) {
    return { results: all, problem: sheetProblem(error) };
  }
}

/** Every change of an update, each row with a tick to leave it out. */
export function ChangeList(props: {
  readonly rows: readonly UpdateRow[];
  readonly leftOut: ReadonlySet<number>;
  readonly onLeftOut: (rows: ReadonlySet<number>) => void;
  readonly isDisabled?: boolean;
}) {
  const [shown, setShown] = useState(SHOWN);
  const { rows, leftOut } = props;
  if (rows.length === 0) return null;
  return (
    <>
      <ul aria-label={t("admin.sheets.update.changes")}>
        {rows.slice(0, shown).map((r) => (
          <li key={r.row}>
            <label>
              <input
                type="checkbox"
                checked={!leftOut.has(r.row)}
                disabled={props.isDisabled === true}
                onChange={(event) => {
                  const next = new Set(leftOut);
                  if (event.currentTarget.checked) next.delete(r.row);
                  else next.add(r.row);
                  props.onLeftOut(next);
                }}
              />{" "}
              {t("sheet.row", { row: r.row })}: {r.title}
            </label>
            <ul>
              {r.changes.map((c) => (
                <li key={c.field}>
                  <strong>{c.label}</strong>:{" "}
                  <del>{c.before === "" ? t("admin.sheets.update.empty") : c.before}</del>{" "}
                  {t("admin.sheets.update.becomes")} <ins>{c.after}</ins>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {rows.length > shown ? (
        <Button
          variant="link"
          onPress={() => {
            setShown((n) => n + SHOWN);
          }}
        >
          {t("admin.sheets.update.more", { left: rows.length - shown })}
        </Button>
      ) : null}
    </>
  );
}

/** What a finished save did, and the records to look at. */
export function UpdateOutcome(props: {
  readonly siteId: string;
  readonly results: readonly UpdateResult[];
}) {
  const { siteId, results } = props;
  if (results.length === 0) return null;
  const count = (outcome: UpdateResult["outcome"]) =>
    results.filter((r) => r.outcome === outcome).length;
  const troubled = results.filter((r) => (r.problems ?? []).length > 0);
  return (
    <>
      <Note tone="green">
        {t("admin.sheets.update.saved", {
          saved: count("saved"),
          proposed: count("proposed"),
          refused: count("refused"),
        })}
      </Note>
      {troubled.length === 0 ? null : (
        <ul aria-label={t("admin.sheets.update.troubled")}>
          {troubled.map((r) => (
            <li key={r.row}>
              {t("sheet.row", { row: r.row })}: {(r.problems ?? []).join(" ")}{" "}
              <RecordLink siteId={siteId} recordId={r.recordId} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** How many rows would change a record, would change nothing, or can't be used. */
export function UpdateSummary(props: { readonly page: UpdatePage }) {
  const { rows, rowCount } = props.page;
  const count = (status: UpdateRow["status"]) => rows.filter((r) => r.status === status).length;
  return (
    <p role="status">
      {t("admin.sheets.update.summary", {
        total: rowCount,
        update: count("update"),
        same: count("unchanged"),
        refused: count("refused"),
      })}
    </p>
  );
}

/** The rows of a plan with every change, a tick to leave each out, and the save. */
export function UpdateChanges(props: {
  readonly siteId: string;
  readonly page: UpdatePage;
  /** Sends one call of the save, with what it adds to the query. */
  readonly send: (
    more: readonly string[],
  ) => Promise<{ readonly results: readonly UpdateResult[] }>;
  readonly isDisabled: boolean;
  /** Told when a save starts and ends: what it saves may not change meanwhile. */
  readonly onBusy: (busy: boolean) => void;
  readonly onSaved: (results: readonly UpdateResult[]) => void;
}) {
  const { siteId, page } = props;
  const queries = useQueryClient();
  const [leftOut, setLeftOut] = useState<ReadonlySet<number>>(new Set());
  const [results, setResults] = useState<readonly UpdateResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [finished, setFinished] = useState(false);
  const changed = page.rows.filter((r) => r.status === "update");
  const refused = page.rows.filter((r) => r.status === "refused");
  const saving = changed.filter((r) => !leftOut.has(r.row));

  async function save() {
    setBusy(true);
    props.onBusy(true);
    setProblem(undefined);
    const done = await saveUpdateRows(saving, page.limit, props.send, setResults);
    setProblem(done.problem);
    setFinished(true);
    setBusy(false);
    props.onBusy(false);
    props.onSaved(done.results);
    await queries.invalidateQueries({ queryKey: ["sheet-updates", siteId] });
  }

  return (
    <>
      <UpdateSummary page={page} />
      {refused.length === 0 ? null : (
        <ul aria-label={t("admin.sheets.update.refused")}>
          {refused.slice(0, SHOWN).map((r) => (
            <li key={r.row}>
              {t("sheet.row", { row: r.row })}: {r.problems.join(" ")}
            </li>
          ))}
        </ul>
      )}
      <ChangeList
        rows={changed}
        leftOut={leftOut}
        onLeftOut={setLeftOut}
        isDisabled={busy || finished}
      />
      {finished || changed.length === 0 ? null : (
        <p>
          <Button
            variant="primary"
            isDisabled={props.isDisabled || busy || saving.length === 0}
            onPress={() => {
              void save();
            }}
          >
            {t("admin.sheets.update.save", { count: saving.length })}
          </Button>
        </p>
      )}
      {busy ? (
        <p role="status">
          {t("admin.sheets.update.saving", { done: results.length, total: saving.length })}
        </p>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {finished ? <UpdateOutcome siteId={siteId} results={results} /> : null}
    </>
  );
}

function RecordLink(props: { readonly siteId: string; readonly recordId: string | undefined }) {
  const path = props.recordId === undefined ? undefined : recordPath(props.siteId, props.recordId);
  return path === undefined ? null : (
    <TextLink href={path}>{t("admin.sheets.update.open")}</TextLink>
  );
}

/** One earlier update with its undo. */
function PastUpdateRow(props: { readonly siteId: string; readonly update: PastUpdate }) {
  const { siteId, update } = props;
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<readonly { row: number; text: string }[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function undo(confirmPublic: boolean) {
    setBusy(true);
    setProblem(undefined);
    const said: { row: number; text: string }[] = [];
    let ask = false;
    let after = 0;
    try {
      for (;;) {
        const reply = await api<UndoReply>(`${UPDATES}/${update.id}/undo`, {
          method: "POST",
          site: siteId,
          body: { movedOn: localToday(), after, ...(confirmPublic ? { confirmPublic } : {}) },
        });
        for (const r of reply.results) {
          if (r.outcome === "confirm") ask = true;
          else if ((r.problems ?? []).length > 0) {
            said.push({ row: r.row, text: (r.problems ?? []).join(" ") });
          }
        }
        if (reply.next === undefined || reply.next <= after) break;
        after = reply.next;
      }
      setAsking(false);
    } catch (error) {
      setProblem(sheetProblem(error));
    } finally {
      setNotes(said);
      setConfirm(ask);
      setBusy(false);
      await queries.invalidateQueries({ queryKey: ["sheet-updates", siteId] });
    }
  }

  return (
    <li>
      {t("admin.sheets.past.one", {
        day: update.madeAt.slice(0, 10),
        name: update.fileName,
        records: update.records,
        undone: update.undone,
      })}{" "}
      {update.undone >= update.records ? null : asking ? (
        <>
          <span>{t("admin.sheets.past.sure")}</span>{" "}
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void undo(false);
            }}
          >
            {t("admin.sheets.past.yes")}
          </Button>{" "}
          <Button
            variant="link"
            isDisabled={busy}
            onPress={() => {
              setAsking(false);
            }}
          >
            {t("admin.sheets.past.no")}
          </Button>
        </>
      ) : (
        <Button
          variant="link"
          isDisabled={busy}
          onPress={() => {
            setAsking(true);
            setConfirm(false);
          }}
          aria-label={t("admin.sheets.past.undo_named", { name: update.fileName })}
        >
          {t("admin.sheets.past.undo")}
        </Button>
      )}
      {confirm ? (
        <Note tone="amber" alert>
          {t("admin.sheets.past.public")}{" "}
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void undo(true);
            }}
          >
            {t("admin.sheets.past.public_yes")}
          </Button>
        </Note>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {notes.length === 0 ? null : (
        <ul aria-label={t("admin.sheets.past.left")}>
          {notes.map((n) => (
            <li key={n.row}>
              {t("sheet.row", { row: n.row })}: {n.text}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The person's own updates from spreadsheets on this site (the newest 20 are kept). */
export function PastUpdates(props: { readonly siteId: string }) {
  const { siteId } = props;
  const list = useQuery({
    queryKey: ["sheet-updates", siteId],
    queryFn: async () => (await api<{ updates: PastUpdate[] }>(UPDATES, { site: siteId })).updates,
  });
  if ((list.data ?? []).length === 0) return null;
  return (
    <section aria-labelledby="sheet-past">
      <h2 id="sheet-past" className={styles.sectionTitle}>
        {t("admin.sheets.past.title")}
      </h2>
      <ul>
        {(list.data ?? []).map((u) => (
          <PastUpdateRow key={u.id} siteId={siteId} update={u} />
        ))}
      </ul>
    </section>
  );
}
