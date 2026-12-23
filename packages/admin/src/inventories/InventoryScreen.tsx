/**
 * One inventory check (T-148a, D-501): while it is open, the person says
 * which place they are standing in, then types or scans an item's ID number
 * (or title) to mark it found there ("found in place" when storage has it in
 * that place or inside it, "found elsewhere" otherwise, with where), or
 * marks a listed item missing; a mark can be taken back. Finishing asks for
 * confirmation, turns what was never found into missing and, if ticked,
 * writes down where items were found as ordinary storage moves. A finished
 * inventory is a report, downloaded as CSV or printed (S-501). Nothing here has rights of its own: the server
 * decides, and its words are shown as given.
 *
 * On a phone (S-624) the place and the scan box come first, with scanning by
 * camera where the browser offers it (CameraScan.tsx), what was just marked
 * said beside them, and the lists folded below. A label's QR code (`/r/<record>`,
 * D-498) finds its record as its ID number does.
 *
 * STAFF ONLY. Every title and note is shown as text.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import type { ListedRecord } from "../records/model";
import styles from "../records/Records.module.css";
import { t } from "../i18n";
import { findBarcode, useStorage } from "../storage/queries";
import { pathOf } from "../storage/boxList";
import {
  finishInventory,
  inventoriesKey,
  inventoryKey,
  markRecord,
  missingKey,
  useInventory,
  type InventoryEntry,
  type InventoryView,
} from "./queries";
import { CameraScan } from "./CameraScan";
import own from "./CameraScan.module.css";
import { usePhone } from "./usePhone";
import { downloadCsv, inventoryCsv, inventoryFileName } from "./report";

const OUTCOME_WORDS = {
  pending: "inventory.outcome_pending",
  in_place: "inventory.outcome_in_place",
  elsewhere: "inventory.outcome_elsewhere",
  missing: "inventory.outcome_missing",
} as const;

/** The record a label's QR code names (`https://…/r/<id>`, D-498), or undefined for any other text. */
export function recordOfAddress(text: string): string | undefined {
  return /^https?:\/\/[^\s/?#]+\/r\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/?$/.exec(
    text,
  )?.[1];
}

/** Whose an item is when it isn't ours (S-633): "" when it is. */
function ownerWords(e: InventoryEntry): string {
  if (e.owner === undefined || e.owner === null) return "";
  const { from, name } = e.owner;
  if (from === "loan") {
    return name === null ? t("inventory.owner.loan_unnamed") : t("inventory.owner.loan", { name });
  }
  return name === null
    ? t("inventory.owner.intake_unnamed")
    : t("inventory.owner.intake", { name });
}

export function InventoryScreen(props: { readonly siteId: string; readonly inventoryId: string }) {
  const { siteId, inventoryId } = props;
  const inventory = useInventory(siteId, inventoryId);
  const storage = useStorage();
  const queries = useQueryClient();
  const [here, setHere] = useState("");
  const [code, setCode] = useState("");
  const [choices, setChoices] = useState<readonly { recordId: string; title: string }[]>([]);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [applyMoves, setApplyMoves] = useState(true);
  // What the last scan did, said beside the scan box: on a phone the lists are folded.
  const [said, setSaid] = useState<string | undefined>();
  const field = useRef<HTMLDivElement>(null);
  const phone = usePhone();

  const view = inventory.data;
  const places =
    storage.data === undefined
      ? []
      : storage.data.locations
          .filter((l) => l.location.kind !== "external")
          .map((l) => ({ id: l.location.id, label: pathOf(storage.data, l.location.id) }))
          .sort((a, b) => a.label.localeCompare(b.label));
  const standing =
    here !== "" ? here : view?.scope.kind === "location" ? view.scope.locationId : "";

  /** `keepFocus`: the scan box isn't focused after, so a phone's keyboard stays shut (S-624). */
  async function guard(work: () => Promise<InventoryView | undefined>, keepFocus = false) {
    setBusy(true);
    setProblem(undefined);
    setSaid(undefined);
    try {
      const next = await work();
      if (next !== undefined) {
        queries.setQueryData(inventoryKey(siteId, inventoryId), next);
        await queries.invalidateQueries({ queryKey: inventoriesKey(siteId) });
        await queries.invalidateQueries({ queryKey: missingKey(siteId) });
      }
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
      if (!keepFocus) field.current?.querySelector("input")?.focus();
    }
  }

  /** Marks a record found where the person stands, and says how that went. */
  async function markFound(recordId: string, title?: string): Promise<InventoryView> {
    const next = await markRecord(siteId, inventoryId, {
      recordId,
      action: "found",
      locationId: standing,
    });
    const now = next.entries.find((e) => e.recordId === recordId);
    setSaid(
      t(now?.outcome === "elsewhere" ? "inventory.said_elsewhere" : "inventory.said_found", {
        what: now?.title ?? title ?? t("inventory.deleted_record"),
        expected: now?.expectedLabel ?? t("inventory.no_place"),
      }),
    );
    setCode("");
    setChoices([]);
    return next;
  }

  const found = (recordId: string, title: string) => guard(() => markFound(recordId, title), phone);

  /** A code or words, scanned or typed: a place to stand in, or an item found here. */
  async function lookUp(text: string): Promise<InventoryView | undefined> {
    // A label's QR code names its record outright.
    const named = recordOfAddress(text);
    if (named !== undefined) {
      if (standing === "") {
        setProblem(t("inventory.place_first"));
        return undefined;
      }
      return markFound(named);
    }
    // A place's barcode says where the person is now.
    try {
      const place = await findBarcode(text);
      setHere(place.location.id);
      setSaid(t("inventory.said_place", { place: place.label }));
      setCode("");
      return undefined;
    } catch {
      // Not a place: an item.
    }
    if (standing === "") {
      setProblem(t("inventory.place_first"));
      return undefined;
    }
    const query = new URLSearchParams({ q: text, limit: "5" });
    const reply = await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
      site: siteId,
    });
    const matches = reply.records.map((r) => ({ recordId: r.recordId, title: r.title }));
    if (matches.length === 0) {
      setProblem(t("inventory.nothing_found", { code: text }));
    } else if (matches.length === 1 && matches[0] !== undefined) {
      return markFound(matches[0].recordId, matches[0].title);
    } else {
      setChoices(matches);
    }
    return undefined;
  }

  const scan = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const text = code.trim();
    if (text === "" || view === undefined) return;
    void guard(() => lookUp(text));
  };

  const finish = () => {
    if (view === undefined) return;
    void guard(async () => {
      const next = await finishInventory(siteId, inventoryId, {
        expectedVersion: view.version,
        applyMoves,
      });
      setFinishing(false);
      return next;
    });
  };

  if (view === undefined) {
    return inventory.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber">{problemText(inventory.error)}</Note>
    );
  }

  const open = view.state === "open";
  const rows = (outcome: InventoryEntry["outcome"]) =>
    view.entries.filter((e) => e.outcome === outcome);
  const name = (e: InventoryEntry) => e.title ?? t("inventory.deleted_record");
  const counts = (
    <p role="status">
      {t("inventory.counts", {
        found: view.counts.in_place,
        elsewhere: view.counts.elsewhere,
        missing: view.counts.missing,
        waiting: view.counts.pending,
      })}
    </p>
  );

  /** One outcome's items, each with its mark or its undoing. */
  const list = (outcome: InventoryEntry["outcome"]) => (
    <ul className={phone ? own.items : undefined}>
      {rows(outcome).map((e) => (
        <li key={e.recordId}>
          <TextLink href={`/sites/${siteId}/records/${e.recordId}`}>{name(e)}</TextLink>
          {" — "}
          {outcome === "elsewhere"
            ? t("inventory.line_elsewhere", {
                expected: e.expectedLabel ?? t("inventory.no_place"),
                found: e.foundLabel ?? "",
              })
            : t("inventory.line_expected", {
                expected: e.expectedLabel ?? t("inventory.no_place"),
              })}
          {ownerWords(e) === "" ? null : `, ${ownerWords(e)}`}
          {e.note === null ? null : ` (${e.note})`}
          {e.applied ? ` ${t("inventory.written_down")}` : ""}
          {open ? (
            <>
              {outcome === "pending" ? (
                <>
                  {" "}
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() =>
                      void guard(
                        () =>
                          markRecord(siteId, inventoryId, {
                            recordId: e.recordId,
                            action: "missing",
                          }),
                        phone,
                      )
                    }
                  >
                    {t("inventory.mark_missing", { what: name(e) })}
                  </Button>
                </>
              ) : (
                <>
                  {" "}
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() =>
                      void guard(
                        () =>
                          markRecord(siteId, inventoryId, { recordId: e.recordId, action: "undo" }),
                        phone,
                      )
                    }
                  >
                    {t("inventory.undo", { what: name(e) })}
                  </Button>
                </>
              )}
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{view.name}</h1>
          <p className={styles.lead}>
            {t(open ? "inventory.open_lead" : "inventory.finished_lead", {
              day: (view.finishedAt ?? view.startedAt).slice(0, 10),
            })}
            {view.scopeLabel === null
              ? null
              : ` ${t("inventory.of_place", { place: view.scopeLabel })}`}
          </p>
        </div>
        <TextLink href={`/sites/${siteId}/inventories`}>{t("inventory.back")}</TextLink>
      </div>
      {phone && open ? null : counts}
      {open ? null : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              downloadCsv(
                inventoryCsv(view, {
                  columns: [
                    t("inventory.csv_title"),
                    t("inventory.csv_record"),
                    t("inventory.csv_outcome"),
                    t("inventory.csv_expected"),
                    t("inventory.csv_found"),
                    t("inventory.csv_note"),
                    t("inventory.csv_written"),
                    t("inventory.csv_owner"),
                  ],
                  outcome: {
                    pending: t(OUTCOME_WORDS.pending),
                    in_place: t(OUTCOME_WORDS.in_place),
                    elsewhere: t(OUTCOME_WORDS.elsewhere),
                    missing: t(OUTCOME_WORDS.missing),
                  },
                  deleted: t("inventory.deleted_record"),
                  yes: t("inventory.csv_yes"),
                  owner: ownerWords,
                }),
                inventoryFileName(view),
              );
            }}
          >
            {t("inventory.download_csv")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              window.print();
            }}
          >
            {t("inventory.print")}
          </Button>
        </div>
      )}
      {view.skipped > 0 ? (
        <Note tone="blue">{t("inventory.skipped", { count: view.skipped })}</Note>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {open ? (
        <section className={styles.panel} aria-labelledby="inventory-scan">
          <h2 id="inventory-scan" className={styles.sectionTitle}>
            {t("inventory.mark_found")}
          </h2>
          <Choice
            label={t("inventory.where_are_you")}
            value={standing}
            onChange={setHere}
            options={places.map((p) => ({ id: p.id, label: p.label }))}
          />
          <CameraScan isDisabled={busy} onCode={(text) => guard(() => lookUp(text), true)} />
          <form onSubmit={scan} aria-label={t("inventory.scan_form")}>
            <div ref={field}>
              <TextInput
                label={t("inventory.scan_label")}
                value={code}
                onChange={setCode}
                maxLength={200}
                name="scan"
              />
            </div>
            <div className={styles.actions}>
              <Button type="submit" variant="dark" isDisabled={busy || code.trim() === ""}>
                {t("inventory.scan_button")}
              </Button>
            </div>
          </form>
          <div aria-live="polite">
            {said === undefined ? null : <Note tone="green">{said}</Note>}
          </div>
          {phone ? counts : null}
          {choices.length === 0 ? null : (
            <ul aria-label={t("inventory.choices")}>
              {choices.map((c) => (
                <li key={c.recordId}>
                  <Button
                    variant="secondary"
                    onPress={() => void found(c.recordId, c.title)}
                    isDisabled={busy}
                  >
                    {c.title}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {(["pending", "elsewhere", "missing", "in_place"] as const).map((outcome) => {
        if (rows(outcome).length === 0) return null;
        const heading = `${t(OUTCOME_WORDS[outcome])} (${String(rows(outcome).length)})`;
        // Folded on a phone, so what is being scanned stays in view (S-624).
        return phone && open ? (
          <details key={outcome} className={`${styles.panel} ${own.fold}`}>
            <summary>{heading}</summary>
            {list(outcome)}
          </details>
        ) : (
          <section key={outcome} className={styles.panel} aria-labelledby={`inventory-${outcome}`}>
            <h2 id={`inventory-${outcome}`} className={styles.sectionTitle}>
              {heading}
            </h2>
            {list(outcome)}
          </section>
        );
      })}
      {open ? (
        <section className={styles.panel} aria-labelledby="inventory-finish">
          <h2 id="inventory-finish" className={styles.sectionTitle}>
            {t("inventory.finish")}
          </h2>
          <p>{t("inventory.finish_help")}</p>
          <CheckboxField isSelected={applyMoves} onChange={setApplyMoves}>
            <CheckboxButton>
              <span aria-hidden="true">{applyMoves ? "☑ " : "☐ "}</span>
              {t("inventory.apply_moves")}
            </CheckboxButton>
          </CheckboxField>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => {
                setFinishing(true);
              }}
            >
              {t("inventory.finish_button")}
            </Button>
          </div>
          <ConfirmPanel
            isOpen={finishing}
            title={t("inventory.finish_confirm_title")}
            confirmLabel={t("inventory.finish_confirm")}
            busy={busy}
            onConfirm={finish}
            onCancel={() => {
              setFinishing(false);
            }}
          >
            <p>
              {t("inventory.finish_confirm_text", {
                waiting: view.counts.pending,
                elsewhere: view.counts.elsewhere,
              })}
            </p>
          </ConfirmPanel>
        </section>
      ) : null}
    </>
  );
}

export default InventoryScreen;
