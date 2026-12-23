/**
 * After a save that holds published records back (D-114, D-156): which
 * records, and an offer to withdraw (unpublish) them, one at a time or all
 * together. Nothing is withdrawn unless the person presses a button: the
 * public sites already stop showing them; withdrawing also marks them
 * unpublished. Each record is read first for its version and state.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText } from "../api";
import { Button, Note } from "../components/ui";
import styles from "../records/Records.module.css";
import type { AccessionLink } from "./model";
import { withdrawRecord } from "./queries";
import { t } from "../i18n";

type Outcome =
  | { readonly state: "busy" }
  | { readonly state: "done"; readonly text: string }
  | { readonly state: "failed"; readonly text: string };

function failure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return t("admin.accessions.held_back.you_may_not_unpublish_records_ask");
    }
    if (error.status === 404) return t("admin.accessions.held_back.it_can_t_be_found_or");
    if (error.status === 412) return t("admin.accessions.held_back.it_changed_just_now_try_again");
  }
  return problemText(error);
}

export function HeldBack(props: {
  readonly recordIds: readonly string[];
  /** The accession's own links, for the records' names. */
  readonly links: readonly AccessionLink[];
}) {
  const queries = useQueryClient();
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, Outcome>>>({});
  useEffect(() => {
    // Said and focused when it appears, after the save.
    ref.current?.focus();
  }, []);
  const name = (id: string) => {
    const label = props.links.find((l) => l.recordId === id)?.label.trim() ?? "";
    return label === "" ? t("admin.accessions.held_back.record_id", { id }) : label;
  };
  const set = (id: string, outcome: Outcome) => {
    setOutcomes((now) => ({ ...now, [id]: outcome }));
  };

  async function withdraw(id: string) {
    set(id, { state: "busy" });
    try {
      const result = await withdrawRecord(id);
      set(
        id,
        result === "withdrawn"
          ? { state: "done", text: t("admin.accessions.held_back.withdrawn_it_is_unpublished_now") }
          : { state: "done", text: t("admin.accessions.held_back.it_isn_t_published_any_more") },
      );
      await queries.invalidateQueries({ queryKey: ["record", id] });
      await queries.invalidateQueries({ queryKey: ["items"] });
    } catch (error) {
      set(id, { state: "failed", text: failure(error) });
    }
  }

  async function withdrawAll() {
    for (const id of props.recordIds) {
      if (outcomes[id]?.state === "done") continue;
      await withdraw(id);
    }
  }

  const left = props.recordIds.filter((id) => outcomes[id]?.state !== "done");
  const busy = props.recordIds.some((id) => outcomes[id]?.state === "busy");
  const count = props.recordIds.length;
  return (
    <section ref={ref} tabIndex={-1} className={styles.confirm} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.sectionTitle}>
        {t("admin.accessions.held_back.n_published_records_are_held_back", { count })}
      </h2>
      <p>{t("admin.accessions.held_back.this_accession_now_holds_these_records", { count })}</p>
      <ul aria-label={t("admin.accessions.held_back.records_held_back")}>
        {props.recordIds.map((id) => {
          const outcome = outcomes[id];
          return (
            <li key={id}>
              <span>{name(id)}</span>{" "}
              {outcome?.state === "done" ? (
                <span className={styles.meta}>{outcome.text}</span>
              ) : (
                <Button
                  variant="link"
                  isDisabled={busy}
                  onPress={() => {
                    void withdraw(id);
                  }}
                >
                  {t("admin.accessions.held_back.withdraw_id", { id: name(id) })}
                </Button>
              )}
              {outcome?.state === "failed" ? (
                <Note tone="amber" alert>
                  {t("admin.accessions.held_back.id_wasn_t_withdrawn_outcome", {
                    id: name(id),
                    outcome: outcome.text,
                  })}
                </Note>
              ) : null}
            </li>
          );
        })}
      </ul>
      {count > 1 && left.length > 0 ? (
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={busy} onPress={() => void withdrawAll()}>
            {t("admin.accessions.held_back.withdraw_all_left_number", { left: left.length })}
          </Button>
        </div>
      ) : null}
      <p role="status" className={styles.meta}>
        {busy ? t("admin.accessions.held_back.withdrawing") : ""}
      </p>
    </section>
  );
}
