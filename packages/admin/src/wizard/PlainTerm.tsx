/**
 * A term chosen from ordinary words (S-543 (3), D-579): the first-time path
 * never asks for a web address or a code. The person types a few everyday
 * words and picks from what Oculus suggests; Oculus fills in the authorized
 * name, its address and its vocabulary itself. Suggestions come from the
 * Library of Congress look-up, only where the site has turned look-ups on
 * (`/api/authority-lookup`, T-138f2). Offered first, before the look-up
 * (S-576, `/api/term-suggestions`): the terms already used in the field on
 * the site, most used first, and the built-in starter list, both narrowed
 * by the words typed; a starter term is kept as "my own words" are (labels
 * only). "Use my own words" is always there: the words
 * are kept as a term with no address, which Data Cleaning's list of Library
 * of Congress terms without an address (T-009a) shows a staff member to
 * match later.
 */
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import { useLookupSources } from "../records/AuthorityLookup";
import type { FieldDefinition, FormValue, PartValue } from "../records/model";
import styles from "../records/Records.module.css";
import { isEnterInBox } from "./DateInWords";

const LC = ["lcsh", "lcgft", "lcnaf"] as const;

/** The look-up source for a term field: its first Library of Congress vocabulary, else subjects. */
export function termSource(field: FieldDefinition): string {
  const own = field.vocabularies?.find((v) => (LC as readonly string[]).includes(v));
  return own ?? "lcsh";
}

/** The terms a value holds that aren't empty. */
export function chosenTerms(value: FormValue): PartValue[] {
  const list = Array.isArray(value) ? (value as readonly PartValue[]) : [value as PartValue];
  return list.filter((p) => typeof p !== "string" && (p.label ?? "").trim() !== "");
}

/** The value with `term` added (a repeatable field) or put in place (a single one). */
export function withTerm(field: FieldDefinition, value: FormValue, term: PartValue): FormValue {
  if (!field.repeatable) return term;
  return [...chosenTerms(value), term];
}

/** "Use my own words": the label alone, in the field's vocabulary so a staff member can match it. */
export function ownWordsTerm(field: FieldDefinition, words: string): PartValue {
  const vocabulary = field.vocabularies?.[0] ?? termSource(field);
  return { label: words.trim().slice(0, 500), uri: "", vocabulary };
}

interface Found {
  readonly label: string;
  readonly uri: string;
}

/** What `/api/term-suggestions` answers (S-576). */
export interface TermSuggestions {
  readonly used: readonly {
    readonly label: string;
    readonly uri: string;
    readonly vocabulary: string;
    readonly uses: number;
  }[];
  readonly starters: readonly string[];
}

/** The most suggestions of each kind shown at once. */
const SHOWN = 8;

/** The suggestions holding the words typed (any case), at most `SHOWN` of each, none already chosen. */
export function narrowSuggestions(
  suggestions: TermSuggestions | undefined,
  words: string,
  chosen: readonly string[],
): TermSuggestions {
  const wanted = words.trim().toLowerCase();
  const taken = new Set(chosen.map((c) => c.toLowerCase()));
  const fits = (label: string) =>
    !taken.has(label.toLowerCase()) && (wanted === "" || label.toLowerCase().includes(wanted));
  return {
    used: (suggestions?.used ?? []).filter((u) => fits(u.label)).slice(0, SHOWN),
    starters: (suggestions?.starters ?? []).filter(fits).slice(0, SHOWN),
  };
}

export function PlainTerm(props: {
  /** The working site, whose terms are suggested (S-576). */
  readonly siteId?: string;
  readonly field: FieldDefinition;
  readonly value: FormValue;
  readonly onChange: (value: FormValue) => void;
}) {
  const { field } = props;
  const sources = useLookupSources();
  const source = termSource(field);
  const lookups =
    sources.data?.enabled === true && sources.data.sources.some((s) => s.key === source);
  const [words, setWords] = useState("");
  const [found, setFound] = useState<readonly Found[]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  /** The latest look-up asked for: an answer for words since changed isn't shown. */
  const asked = useRef(0);
  const chosen = chosenTerms(props.value);
  const suggestions = useQuery({
    queryKey: ["term-suggestions", props.siteId ?? "", field.key, source],
    queryFn: () =>
      api<TermSuggestions>(
        `/api/term-suggestions?${new URLSearchParams({ field: field.key, vocabulary: source }).toString()}`,
        props.siteId === undefined ? {} : { site: props.siteId },
      ),
    retry: false,
    staleTime: 60_000,
  });
  const offered = narrowSuggestions(
    suggestions.data,
    words,
    chosen.map((c) => (typeof c === "string" ? c : (c.label ?? ""))),
  );

  function add(term: PartValue) {
    props.onChange(withTerm(field, props.value, term));
    asked.current += 1;
    setWords("");
    setFound(undefined);
  }

  async function find() {
    const typed = words.trim();
    if (typed === "" || busy) return;
    setBusy(true);
    setProblem(false);
    asked.current += 1;
    const mine = asked.current;
    try {
      const query = new URLSearchParams({ source, q: typed.slice(0, 200) });
      const reply = await api<{ results: Found[] }>(`/api/authority-lookup?${query.toString()}`);
      if (asked.current === mine) setFound(reply.results.slice(0, 8));
    } catch {
      if (asked.current !== mine) return;
      setFound(undefined);
      setProblem(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.parts}
      onKeyDown={(event) => {
        // Enter in the box looks the words up, or keeps them: it would
        // otherwise go to the next question and lose them (S-2026).
        if (!isEnterInBox(event) || words.trim() === "") return;
        event.preventDefault();
        if (lookups) void find();
        else add(ownWordsTerm(field, words));
      }}
    >
      {chosen.length === 0 ? null : (
        <div>
          <p className={styles.meta}>{t("wizard.term.chosen")}</p>
          <ul>
            {chosen.map((term, i) => {
              const label = typeof term === "string" ? term : (term.label ?? "");
              return (
                <li key={`${label}-${String(i)}`}>
                  {label}{" "}
                  <Button
                    variant="link"
                    aria-label={t("wizard.term.remove", { label })}
                    onPress={() => {
                      const rest = chosen.filter((_, j) => j !== i);
                      props.onChange(
                        field.repeatable ? rest : { label: "", uri: "", vocabulary: "" },
                      );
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
      {offered.used.length === 0 ? null : (
        <div role="group" aria-label={t("wizard.term.used")}>
          <p className={styles.meta}>{t("wizard.term.used")}</p>
          <ul>
            {offered.used.map((u) => (
              <li key={`${u.label}-${u.uri}-${u.vocabulary}`}>
                <Button
                  variant="link"
                  onPress={() => {
                    add({
                      label: u.label,
                      uri: u.uri,
                      vocabulary: u.vocabulary === "" ? source : u.vocabulary,
                    });
                  }}
                >
                  {u.label}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {offered.starters.length === 0 ? null : (
        <div role="group" aria-label={t("wizard.term.starters")}>
          <p className={styles.meta}>{t("wizard.term.starters")}</p>
          <ul>
            {offered.starters.map((label) => (
              <li key={label}>
                <Button
                  variant="link"
                  onPress={() => {
                    add(ownWordsTerm(field, label));
                  }}
                >
                  {label}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <TextInput
        label={t("wizard.term.search")}
        value={words}
        onChange={(v) => {
          asked.current += 1;
          setWords(v);
          setFound(undefined);
        }}
        maxLength={200}
        help={lookups ? t("wizard.term.search_help") : t("wizard.term.no_lookup")}
      />
      <div className={styles.actions}>
        {lookups ? (
          <Button
            variant="secondary"
            isDisabled={busy || words.trim() === ""}
            onPress={() => {
              void find();
            }}
          >
            {busy ? t("wizard.term.finding") : t("wizard.term.find")}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          isDisabled={words.trim() === ""}
          onPress={() => {
            add(ownWordsTerm(field, words));
          }}
        >
          {t("wizard.term.use_own")}
        </Button>
      </div>
      <p className={styles.meta}>{t("wizard.term.own_note")}</p>
      {problem ? <Note tone="amber">{t("wizard.term.problem")}</Note> : null}
      {found === undefined ? null : found.length === 0 ? (
        <p role="status">{t("wizard.term.none")}</p>
      ) : (
        <div role="group" aria-label={t("wizard.term.suggestions")}>
          <p className={styles.meta}>{t("wizard.term.suggestions")}</p>
          <ul>
            {found.map((r) => (
              <li key={r.uri}>
                <Button
                  variant="link"
                  onPress={() => {
                    add({ label: r.label, uri: r.uri, vocabulary: source });
                  }}
                >
                  {r.label}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
