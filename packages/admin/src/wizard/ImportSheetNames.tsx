/**
 * The guided import's names (T-186): every different name in the
 * spreadsheet's term, place and record-link columns, what it was matched
 * to, and for the rest a choice: a close term already used here, a term
 * from the look-up, a record found in the catalog, or leaving it out.
 * Suggestions are only ever suggestions: nothing is used until it is chosen.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import {
  recordPath,
  type FieldDefinition,
  type FieldTemplate,
  type PartValue,
} from "../records/model";
import styles from "../records/Records.module.css";
import { sheetProblem, type Mapping, type NameChoices } from "../sheets/sheetApi";
import {
  PlainTerm,
  chosenTerms,
  ownWordsTerm,
  termSource,
  type TermSuggestions,
} from "./PlainTerm";
import { choiceOf, choose, closeLabels, rowsText, type NameUse } from "./sheetAnswers";

export interface NamesReply {
  readonly names: readonly NameUse[];
  /** True when the file has more names than are looked up. */
  readonly cut: boolean;
}

type Value = Readonly<Record<string, string>>;

/** The most names of one field listed at first, and with each "Show more". */
const SHOWN = 25;

export const namesKey = (source: string, columns: Mapping) =>
  ["names", source, JSON.stringify(columns)] as const;

/** Names still refused as they stand: nothing matched and nothing chosen. */
const isOpen = (n: NameUse, choices: NameChoices): boolean =>
  (n.state === "none" || n.state === "several") && choiceOf(choices, n.field, n.name) === undefined;

/** The step's answer for the review. */
export function namesText(reply: NamesReply | undefined, choices: NameChoices): string {
  if (reply === undefined) return "";
  const open = reply.names.filter((n) => isOpen(n, choices)).length;
  return t("admin.sheet_wizard.names.answer", { total: reply.names.length, open });
}

/** A term's parts as a value, without the empty ones. */
const filled = (part: PartValue): Value =>
  Object.fromEntries(
    Object.entries(part).filter(
      (e): e is [string, string] => typeof e[1] === "string" && e[1] !== "",
    ),
  );

function useTerms(siteId: string, field: FieldDefinition) {
  const source = termSource(field);
  // The same question PlainTerm asks, so it is asked once.
  return useQuery({
    queryKey: ["term-suggestions", siteId, field.key, source],
    queryFn: () =>
      api<TermSuggestions>(
        `/api/term-suggestions?${new URLSearchParams({ field: field.key, vocabulary: source }).toString()}`,
        { site: siteId },
      ),
    retry: false,
    staleTime: 60_000,
    enabled: field.kind === "controlled_term",
  }).data;
}

/** Terms like the name, already used here or on the starter list. */
function closeTerms(
  field: FieldDefinition,
  name: string,
  terms: TermSuggestions | undefined,
): readonly Value[] {
  const known = new Map<string, Value>();
  for (const label of terms?.starters ?? []) known.set(label, filled(ownWordsTerm(field, label)));
  for (const u of [...(terms?.used ?? [])].reverse()) {
    const { label, uri, vocabulary } = u;
    known.set(label, filled({ label, uri, vocabulary: vocabulary || termSource(field) }));
  }
  return closeLabels(name, [...known.keys()])
    .map((label) => known.get(label))
    .filter((term) => term !== undefined);
}

function NameRow(props: {
  readonly siteId: string;
  readonly field: FieldDefinition;
  readonly use: NameUse;
  readonly terms: TermSuggestions | undefined;
  readonly choice: Value | null | undefined;
  readonly onChoose: (value: Value | null | undefined) => void;
}) {
  const { siteId, field, use, choice } = props;
  const [open, setOpen] = useState(false);
  const isTerm = field.kind === "controlled_term";
  const pick = (value: Value | null) => {
    props.onChoose(value);
    setOpen(false);
  };
  const matched = typeof use.value?.label === "string" ? use.value.label : "";
  const now =
    choice === null
      ? t("admin.sheet_wizard.names.left_out")
      : choice !== undefined
        ? t("admin.sheet_wizard.names.means", { label: choice.label ?? "" })
        : use.state === "matched"
          ? t("admin.sheet_wizard.names.means", { label: matched })
          : t(`admin.sheet_wizard.names.${use.state}.${field.kind}`);
  return (
    <li>
      <strong>{use.name}</strong> ({rowsText(use.rows, use.count)}): {now}{" "}
      {choice === undefined ? (
        <>
          {use.state === "matched" || !isTerm
            ? null
            : closeTerms(field, use.name, props.terms).map((term) => (
                <span key={term.label}>
                  <Button
                    variant="link"
                    aria-label={t("admin.sheet_wizard.names.use_for", {
                      label: term.label ?? "",
                      name: use.name,
                    })}
                    onPress={() => {
                      pick(term);
                    }}
                  >
                    {t("admin.sheet_wizard.names.use", { label: term.label ?? "" })}
                  </Button>{" "}
                </span>
              ))}
          <Button
            variant="link"
            aria-expanded={open}
            aria-label={
              isTerm
                ? t("admin.sheet_wizard.names.find_term_named", { name: use.name })
                : t("admin.sheet_wizard.names.find_named", { name: use.name })
            }
            onPress={() => {
              setOpen((o) => !o);
            }}
          >
            {isTerm ? t("admin.sheet_wizard.names.find_term") : t("admin.sheet_wizard.names.find")}
          </Button>{" "}
          <Button
            variant="link"
            aria-label={t("admin.sheet_wizard.names.leave_out_named", { name: use.name })}
            onPress={() => {
              pick(null);
            }}
          >
            {t("admin.sheet_wizard.names.leave_out")}
          </Button>
        </>
      ) : (
        <Button
          variant="link"
          aria-label={t("admin.sheet_wizard.names.take_back_named", { name: use.name })}
          onPress={() => {
            props.onChoose(undefined);
          }}
        >
          {t("admin.sheet_wizard.names.take_back")}
        </Button>
      )}
      {!open || choice !== undefined ? null : isTerm ? (
        <PlainTerm
          siteId={siteId}
          field={{ ...field, repeatable: false }}
          value={{ label: "", uri: "", vocabulary: "" }}
          onChange={(value) => {
            const [term] = chosenTerms(value);
            if (term !== undefined) pick(filled(term));
          }}
        />
      ) : (
        <CatalogPicker
          label={t("admin.sheet_wizard.names.search", { name: use.name })}
          want="record"
          kinds={field.kind === "place" ? ["place"] : field.recordKinds}
          start={use.name}
          verb={t("admin.sheet_wizard.names.verb")}
          openAt={(hit) => recordPath(siteId, hit.recordId)}
          onChoose={(hit) => {
            pick({ recordId: hit.recordId, label: hit.title });
          }}
        />
      )}
    </li>
  );
}

function FieldNames(props: {
  readonly siteId: string;
  readonly field: FieldDefinition;
  readonly names: readonly NameUse[];
  readonly choices: NameChoices;
  readonly onChoose: (name: string, value: Value | null | undefined) => void;
}) {
  const { field, names, choices } = props;
  const [shown, setShown] = useState(SHOWN);
  const terms = useTerms(props.siteId, field);
  const matched = names.filter((n) => n.state === "matched");
  // The ones refused as they stand first.
  const rest = names
    .filter((n) => n.state !== "matched")
    .sort((a, b) => Number(a.state === "new") - Number(b.state === "new"));
  const row = (use: NameUse) => (
    <NameRow
      key={use.name}
      siteId={props.siteId}
      field={field}
      use={use}
      terms={terms}
      choice={choiceOf(choices, use.field, use.name)}
      onChoose={(value) => {
        props.onChoose(use.name, value);
      }}
    />
  );
  return (
    <section aria-label={field.label}>
      <h3 className={styles.sectionTitle}>{field.label}</h3>
      {rest.length === 0 ? null : <ul>{rest.slice(0, shown).map(row)}</ul>}
      {rest.length > shown ? (
        <Button
          variant="link"
          onPress={() => {
            setShown((n) => n + SHOWN);
          }}
        >
          {t("admin.sheets.update.more", { left: rest.length - shown })}
        </Button>
      ) : null}
      {matched.length === 0 ? null : (
        <details>
          <summary>{t("admin.sheet_wizard.names.matched", { count: matched.length })}</summary>
          <ul>{matched.map(row)}</ul>
        </details>
      )}
    </section>
  );
}

export function NamesStep(props: {
  readonly siteId: string;
  readonly template: FieldTemplate | undefined;
  readonly queryKey: readonly string[];
  readonly read: () => Promise<NamesReply>;
  readonly choices: NameChoices;
  /** Called before the names are looked up afresh: earlier checks no longer hold. */
  readonly onAgain: () => void;
  readonly onChoices: (change: (now: NameChoices) => NameChoices) => void;
}) {
  const { siteId, choices } = props;
  const reply = useQuery({
    queryKey: props.queryKey,
    queryFn: props.read,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const again = (
    <Button
      variant="secondary"
      isDisabled={reply.isFetching}
      onPress={() => {
        props.onAgain();
        void reply.refetch();
      }}
    >
      {t("admin.sheet_wizard.names.look_again")}
    </Button>
  );
  if (reply.data === undefined) {
    return reply.isError ? (
      <>
        <Note tone="amber" alert>
          {sheetProblem(reply.error)}
        </Note>
        {again}
      </>
    ) : (
      <p role="status">{t("admin.sheet_wizard.names.looking")}</p>
    );
  }
  const { names, cut } = reply.data;
  const fields = (props.template?.fields ?? []).filter((f) => names.some((n) => n.field === f.key));
  const open = names.filter((n) => isOpen(n, choices)).length;
  const people = fields.some((f) => f.recordKinds?.includes("agent") === true);
  return (
    <>
      <p role="status">{namesText(reply.data, choices)}</p>
      {open === 0 ? null : <Note tone="amber">{t("admin.sheet_wizard.names.open_note")}</Note>}
      {cut ? <Note tone="amber">{t("admin.sheet_wizard.names.cut")}</Note> : null}
      {fields.map((f) => (
        <FieldNames
          key={f.key}
          siteId={siteId}
          field={f}
          names={names.filter((n) => n.field === f.key)}
          choices={choices}
          onChoose={(name, value) => {
            props.onChoices((now) => choose(now, f.key, name, value));
          }}
        />
      ))}
      <p>
        {people ? (
          <a href={`/sites/${siteId}/wizards/add-person`} target="_blank" rel="noreferrer">
            {t("admin.sheet_wizard.names.add_person")}
          </a>
        ) : null}
      </p>
      {again}
    </>
  );
}
