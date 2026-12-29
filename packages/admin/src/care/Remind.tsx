/**
 * Emails staff about dates that are due (S-555, S-629): an optional note, a
 * button, and how many people were emailed about how much. The server says
 * who is emailed; the same thing is reminded of again only a week later. At
 * most a hundred go at a time, those not reminded of yet first, so sending
 * again reaches the rest (S-1982).
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import { MAX_REMIND } from "./care-words";
import { problemOf } from "./parts";

export interface Remindable {
  readonly id: string;
  readonly remindedAt?: string | null | undefined;
}

/** The IDs one sending names: never reminded of first, then the longest ago (S-1982). */
export function nextToRemind(items: readonly Remindable[]): readonly string[] {
  return [...items]
    .sort((a, b) => (a.remindedAt ?? "").localeCompare(b.remindedAt ?? ""))
    .slice(0, MAX_REMIND)
    .map((i) => i.id);
}

export function Remind(props: {
  readonly items: readonly Remindable[];
  /** Where the reminders are asked for. */
  readonly path: string;
  /** Who is emailed, in a sentence. */
  readonly lead: string;
  /** What was sent, in a sentence. */
  readonly sent: (counts: { sent: number; reminded: number; skipped: number }) => string;
  /** What is read again afterwards. */
  readonly queryKey: readonly string[];
}) {
  const queries = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  const itemIds = nextToRemind(props.items);

  async function send() {
    setBusy(true);
    setOutcome(undefined);
    try {
      const r = await api<{ sent: number; reminded: number; skipped: readonly unknown[] }>(
        props.path,
        { method: "POST", body: { itemIds, ...(note.trim() === "" ? {} : { note }) } },
      );
      setOutcome({
        ok: r.sent > 0,
        text: props.sent({ sent: r.sent, reminded: r.reminded, skipped: r.skipped.length }),
      });
      await queries.invalidateQueries({ queryKey: props.queryKey });
    } catch (error) {
      setOutcome({
        ok: false,
        text:
          error instanceof ApiError && error.status === 409
            ? t("care.remind.no_mail")
            : problemOf(error),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="group" aria-label={t("care.remind.title")}>
      <p className={styles.meta}>{props.lead}</p>
      {props.items.length <= MAX_REMIND ? null : (
        <p className={styles.meta}>
          {t("care.remind.at_once", { most: MAX_REMIND, count: props.items.length })}
        </p>
      )}
      <TextInput
        label={t("care.remind.note")}
        value={note}
        onChange={setNote}
        maxLength={1_000}
        multiline
      />
      <Button variant="secondary" isDisabled={busy} onPress={() => void send()}>
        {t("care.remind.send")}
      </Button>
      <div role="status">
        {outcome === undefined ? null : (
          <Note tone={outcome.ok ? "green" : "amber"}>{outcome.text}</Note>
        )}
      </div>
    </div>
  );
}
