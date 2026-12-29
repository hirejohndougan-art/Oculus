/**
 * The next ID number, filled in for an item's own number (S-3090,
 * `/api/next-number`). A plain series (`LIB-424`) is filled in whole. A number
 * built up of a place and a running number (`AB20C75N2694`) needs its start
 * from the person: once they leave the box with `AB1C26N` in it, the number is
 * added. It is only a suggestion: it can be typed over until the record is
 * saved, and nothing typed is ever replaced.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { t } from "../i18n";
import type { FieldDefinition } from "./model";
import styles from "./Records.module.css";

/** `fill`: by itself, on a new record. `offer`: with the button only. */
export type Numbering = "fill" | "offer";

const NUMBER_KEYS = new Set(["identifier", "item_number", "object_number", "id_number"]);

/** Whether a field is plain text holding the item's own number: Dublin Core's identifier, or named as one. */
export function holdsItemNumber(field: FieldDefinition): boolean {
  if (field.kind !== "text") return false;
  return (
    NUMBER_KEYS.has(field.key) ||
    (field.standards ?? []).some((s) => s.standard === "dcterms" && s.element === "identifier")
  );
}

interface Answer {
  readonly value?: string;
  readonly example?: string;
}

/** Whether a number could still be added: an empty box, or a start with no digits after it. */
const unfinished = (value: string): boolean => !/[0-9]\s*$/.test(value);

export function useNextNumber(props: {
  readonly field: FieldDefinition;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly siteId: string;
  readonly numbering: Numbering;
}) {
  const { field, value, siteId, numbering, onChange } = props;
  const [said, setSaid] = useState<"filled" | "none" | undefined>(undefined);
  const filledOnce = useRef(false);
  // The box as it is when an answer comes: what was typed meanwhile is kept.
  const now = useRef(value);
  const change = useRef(onChange);
  useEffect(() => {
    now.current = value;
    change.current = onChange;
  }, [value, onChange]);

  const ask = (start: string) =>
    api<Answer>(
      `/api/next-number?${new URLSearchParams({ field: field.key, ...(start === "" ? {} : { start }) }).toString()}`,
      { site: siteId },
    );
  const whole = useQuery({
    queryKey: ["next-number", siteId, field.key],
    queryFn: () => ask(""),
    enabled: numbering === "fill" && value === "",
    retry: false,
    // Never an old answer: someone else may have used it since.
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  }).data;

  const put = (number: string) => {
    filledOnce.current = true;
    change.current(number);
    setSaid("filled");
  };
  const suggested = whole?.value;
  useEffect(() => {
    if (numbering !== "fill" || suggested === undefined || filledOnce.current) return;
    if (now.current === "") put(suggested);
  }, [numbering, suggested]);

  const [example, setExample] = useState<string | undefined>(undefined);
  const add = async (asked: boolean) => {
    const start = now.current;
    if (!unfinished(start)) return;
    let answer: Answer;
    try {
      answer = await ask(start.trim());
    } catch {
      answer = {};
    }
    if (now.current !== start) return;
    if (answer.value !== undefined) put(answer.value);
    else if (answer.example !== undefined) setExample(answer.example);
    else if (asked) setSaid("none");
  };
  return {
    said: value === "" && said === "filled" ? undefined : said,
    example: example ?? whole?.example,
    fill: () => void add(true),
    /** The person left the box: on a new record, a start gets its number. */
    left: () => {
      if (numbering === "fill" && now.current.trim() !== "") void add(false);
    },
  };
}

export function NextNumber(props: {
  readonly next: ReturnType<typeof useNextNumber>;
  readonly value: string;
}) {
  const { next, value } = props;
  const open = unfinished(value);
  const words =
    open && next.said === "none"
      ? t("records.next_number.none")
      : !open && next.said === "filled"
        ? t("records.next_number.filled")
        : value === "" && next.example !== undefined
          ? t("records.next_number.how_it_starts", { example: next.example })
          : "";
  return (
    <div>
      <p className={styles.meta} role="status">
        {words}
      </p>
      {open ? (
        <Button variant="link" onPress={next.fill}>
          {t("records.next_number.fill")}
        </Button>
      ) : null}
    </div>
  );
}
