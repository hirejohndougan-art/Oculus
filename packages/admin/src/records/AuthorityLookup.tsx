/**
 * "Look up" beside a term or link field (T-138f2, D-299): finds names,
 * subjects and genres in the Library of Congress's authority files and
 * Wikidata through the server (`/api/authority-lookup`), and copies the
 * chosen result's authorized form and URI into the field. Shown only when
 * the server says look-ups are on; otherwise nothing, and staff paste the
 * URI as before.
 *
 * Results are shown as text by React, never as HTML; their URIs were
 * checked by the server (core's `lookupResults`) to be in the source's own
 * namespace, and are shown, never followed by Oculus.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button } from "../components/ui";
import { Choice, TextInput } from "./controls";
import { onEnter } from "./lookup-enter";
import styles from "./Records.module.css";
import { t } from "../i18n";

interface SourcesReply {
  readonly enabled: boolean;
  readonly sources: readonly { readonly key: string; readonly label: string }[];
}

export interface LookupPick {
  readonly label: string;
  readonly uri: string;
  /** The source's key (`lcnaf`, `lcsh`, `lcgft`, `wikidata`). */
  readonly source: string;
}

interface Result {
  readonly label: string;
  readonly uri: string;
  readonly description?: string;
}

/** The look-up sources and whether look-ups are on (asked once per page load). */
export function useLookupSources() {
  return useQuery({
    queryKey: ["authority-lookup-sources"],
    queryFn: () => api<SourcesReply>("/api/authority-lookup/sources"),
    staleTime: Infinity,
    retry: false,
  });
}

export function AuthorityLookup(props: {
  /** The field's label, for the button's accessible name. */
  readonly fieldLabel: string;
  /** Sources to offer, in order; the first is chosen at first. */
  readonly sources: readonly string[];
  /** Words to start from (the field's current name). */
  readonly words: string;
  readonly onPick: (pick: LookupPick) => void;
  readonly isReadOnly: boolean;
}) {
  const offered = useLookupSources();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(props.sources[0] ?? "");
  const [words, setWords] = useState("");
  const [results, setResults] = useState<readonly Result[]>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const available = (offered.data?.sources ?? []).filter((s) => props.sources.includes(s.key));
  if (offered.data?.enabled !== true || available.length === 0 || props.isReadOnly) return null;

  async function search() {
    const typed = words.trim();
    if (typed === "" || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const query = new URLSearchParams({ source, q: typed });
      const reply = await api<{ results: Result[] }>(`/api/authority-lookup?${query.toString()}`);
      setResults(reply.results);
    } catch (error) {
      setResults(undefined);
      setProblem(
        error instanceof ApiError && error.status === 422
          ? t("admin.records.authority_lookup.type_up_to_200_characters_of")
          : error instanceof ApiError && error.status === 429
            ? t("admin.records.authority_lookup.too_many_look_ups_in_a")
            : t("admin.records.authority_lookup.the_look_up_didn_t_answer"),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div>
        <Button
          variant="link"
          onPress={() => {
            setWords(props.words);
            setOpen(true);
          }}
        >
          {t("admin.records.authority_lookup.look_up_field_label", {
            fieldLabel: props.fieldLabel,
          })}
        </Button>
      </div>
    );
  }
  return (
    <div
      className={styles.parts}
      role="group"
      aria-label={t("admin.records.authority_lookup.look_up_field_label", {
        fieldLabel: props.fieldLabel,
      })}
    >
      <Choice
        label={t("admin.records.authority_lookup.look_up_in")}
        value={source}
        // A result is kept as the source's it came from, so it stays put meanwhile.
        isDisabled={busy}
        options={available.map((s) => ({ id: s.key, label: s.label }))}
        onChange={(v) => {
          setSource(v);
          setResults(undefined);
        }}
      />
      <div onKeyDown={onEnter(() => void search())}>
        <TextInput
          label={t("admin.records.authority_lookup.words_to_look_up")}
          value={words}
          onChange={setWords}
          maxLength={200}
        />
      </div>
      <div>
        <Button
          variant="secondary"
          isDisabled={busy || words.trim() === ""}
          onPress={() => {
            void search();
          }}
        >
          {busy
            ? t("admin.records.authority_lookup.looking_up")
            : t("admin.records.authority_lookup.look_up")}
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            setOpen(false);
            setResults(undefined);
          }}
        >
          {t("admin.records.authority_lookup.close")}
        </Button>
      </div>
      <p className={styles.meta}>{t("admin.records.authority_lookup.only_the_words_above_are")}</p>
      {problem === undefined ? null : (
        <p className={styles.issues} role="alert">
          {problem}
        </p>
      )}
      {results === undefined ? null : results.length === 0 ? (
        <p role="status">{t("admin.records.authority_lookup.nothing_found")}</p>
      ) : (
        <ul aria-label={t("admin.records.authority_lookup.look_up_results")}>
          {results.map((r) => (
            <li key={r.uri}>
              <Button
                variant="link"
                onPress={() => {
                  props.onPick({ label: r.label, uri: r.uri, source });
                  setOpen(false);
                  setResults(undefined);
                }}
              >
                {t("admin.records.authority_lookup.use_label", { label: r.label })}
              </Button>
              {r.description === undefined ? null : (
                <span className={styles.meta}> — {r.description}</span>
              )}{" "}
              <span className={styles.meta}>{r.uri}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
