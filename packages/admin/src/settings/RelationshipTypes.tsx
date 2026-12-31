/**
 * System settings › Relationships (T-155b2, D-318): the organization's
 * relationship types, each with a label for both directions and the record
 * kinds allowed at each end. Made and changed by system managers (the server
 * decides: `catalog.definitions`); a type is never deleted, and its kinds
 * can only be widened, since links may already name it.
 */
import { CardTable } from "../components/CardTable";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { useUnsavedChanges } from "../idle/unsaved";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import styles from "./Settings.module.css";
import { t as tr } from "../i18n";
import { tx } from "../tx";

const KEY = ["relationship-types"] as const;
const KINDS = () =>
  [
    ["object", tr("admin.settings.relationship_types.objects")],
    ["archival_unit", tr("admin.settings.relationship_types.archival_units")],
    ["digital_asset", tr("admin.settings.relationship_types.files")],
    ["agent", tr("admin.settings.relationship_types.people_and_organizations")],
    ["place", tr("admin.settings.relationship_types.places")],
    ["event", tr("admin.settings.relationship_types.events")],
  ] as const;

export interface RelationshipType {
  readonly key: string;
  readonly label: string;
  readonly inverseLabel: string;
  readonly fromKinds?: readonly string[];
  readonly toKinds?: readonly string[];
}

interface Listed {
  readonly type: RelationshipType;
  readonly version: number;
}

export function useRelationshipTypes() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await api<{ types: Listed[] }>("/api/relationship-types")).types,
  });
}

function words(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403)
      return tr("admin.settings.relationship_types.only_system_managers_change_relationship_types");
    if (error.status === 412)
      return tr("admin.settings.relationship_types.someone_else_saved_this_since_you");
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const found = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (found.length > 0) return found.join(" ");
    }
  }
  return problemText(error);
}

function kindsText(kinds: readonly string[] | undefined): string {
  if (kinds === undefined) return tr("admin.settings.relationship_types.any_record");
  return kinds.map((k) => KINDS().find(([id]) => id === k)?.[1] ?? k).join(", ");
}

function Kinds(props: {
  readonly legend: string;
  readonly value: readonly string[];
  readonly onChange: (value: readonly string[]) => void;
}) {
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{props.legend}</legend>
      <p className={records.meta}>
        {tr("admin.settings.relationship_types.none_ticked_any_kind_of")}
      </p>
      {KINDS().map(([id, label]) => (
        <CheckboxField
          key={id}
          isSelected={props.value.includes(id)}
          onChange={(on) => {
            props.onChange(on ? [...props.value, id] : props.value.filter((k) => k !== id));
          }}
        >
          <CheckboxButton className={styles.check}>
            <span className={styles.box} aria-hidden="true" />
            {label}
          </CheckboxButton>
        </CheckboxField>
      ))}
    </fieldset>
  );
}

function TypeForm(props: {
  /**
   * The type as it was when the form was opened: its version goes with the
   * save, so a list read again meanwhile never lets this form's older words
   * go over a colleague's newer ones (S-2016).
   */
  readonly existing?: Listed;
  /** The list's newer version of it, if there is one. */
  readonly newer?: Listed | undefined;
  readonly onLoad: (newer: Listed) => void;
  readonly onDone: () => void;
}) {
  const t = props.existing?.type;
  const queries = useQueryClient();
  const [key, setKey] = useState(t?.key ?? "");
  const [label, setLabel] = useState(t?.label ?? "");
  const [inverse, setInverse] = useState(t?.inverseLabel ?? "");
  const [from, setFrom] = useState<readonly string[]>(t?.fromKinds ?? []);
  const [to, setTo] = useState<readonly string[]>(t?.toKinds ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { newer } = props;
  // The idle warning and signing out say these changes will be lost (T-062, S-2013).
  useUnsavedChanges(
    key !== (t?.key ?? "") ||
      label !== (t?.label ?? "") ||
      inverse !== (t?.inverseLabel ?? "") ||
      from.join() !== (t?.fromKinds ?? []).join() ||
      to.join() !== (t?.toKinds ?? []).join(),
  );

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const type = {
        label: label.trim(),
        inverseLabel: inverse.trim(),
        ...(from.length === 0 ? {} : { fromKinds: from }),
        ...(to.length === 0 ? {} : { toKinds: to }),
      };
      await api(`/api/relationship-types/${encodeURIComponent(key.trim())}`, {
        method: "PUT",
        body: { type },
        ...(props.existing === undefined
          ? { ifNoneMatch: true }
          : { ifMatch: props.existing.version }),
      });
      await queries.invalidateQueries({ queryKey: KEY });
      props.onDone();
    } catch (error) {
      const conflict = error instanceof ApiError && error.status === 412;
      setProblem(
        conflict && props.existing === undefined
          ? tr("admin.settings.relationship_types.key_taken")
          : words(error),
      );
      // The newer one is offered below, or is in the list to look at.
      if (conflict) await queries.invalidateQueries({ queryKey: KEY });
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>
        {t === undefined
          ? tr("admin.settings.relationship_types.a_new_relationship_type")
          : tr("admin.settings.relationship_types.change_label", { label: t.label })}
      </legend>
      {t === undefined ? (
        <TextInput
          label={tr("admin.settings.relationship_types.key")}
          value={key}
          onChange={setKey}
          maxLength={64}
          help={tr("admin.settings.relationship_types.lowercase_letters_digits_and_it")}
        />
      ) : null}
      <TextInput
        label={tr("admin.settings.relationship_types.read_from_the_record_that")}
        value={label}
        onChange={setLabel}
        maxLength={100}
        help={tr("admin.settings.relationship_types.for_example_photographed")}
      />
      <TextInput
        label={tr("admin.settings.relationship_types.read_from_the_record_linked")}
        value={inverse}
        onChange={setInverse}
        maxLength={100}
        help={tr("admin.settings.relationship_types.for_example_photographed_by")}
      />
      <Kinds
        legend={tr("admin.settings.relationship_types.records_that_may_hold_such_a")}
        value={from}
        onChange={setFrom}
      />
      <Kinds
        legend={tr("admin.settings.relationship_types.records_such_a_link_may_point")}
        value={to}
        onChange={setTo}
      />
      {t === undefined ? null : (
        <p className={records.meta}>
          {tr("admin.settings.relationship_types.kinds_can_be_added_never")}
        </p>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {newer === undefined || busy ? null : (
        <div role="alert">
          <Note tone="amber">
            {tr("admin.settings.relationship_types.changed_somewhere_else")}{" "}
            <Button
              variant="link"
              onPress={() => {
                props.onLoad(newer);
              }}
            >
              {tr("admin.settings.relationship_types.load_the_latest_version_and")}
            </Button>
          </Note>
        </div>
      )}
      <div className={records.actions}>
        <Button
          variant="primary"
          onPress={() => void save()}
          isDisabled={busy || key.trim() === ""}
        >
          {tr("admin.settings.relationship_types.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone} isDisabled={busy}>
          {tr("admin.settings.relationship_types.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

/** `/settings/relationship-types`. */
export function RelationshipTypes() {
  const types = useRelationshipTypes();
  const [editing, setEditing] = useState<{ readonly existing?: Listed } | null>(null);
  const list = types.data ?? [];
  return (
    <>
      <h2 className={records.sectionTitle}>
        {tr("admin.settings.relationship_types.relationship_types")}
      </h2>
      <p className={records.lead}>
        {tx("admin.settings.relationship_types.kinds_of_link_between_records_read", {
          name: <em>{tr("admin.settings.relationship_types.photographed")}</em>,
          name2: <em>{tr("admin.settings.relationship_types.photographed_by")}</em>,
        })}
      </p>
      {types.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(types.error)}
        </Note>
      )}
      {list.length === 0 ? (
        types.data === undefined ? null : (
          <p className={records.empty}>
            {tr("admin.settings.relationship_types.no_relationship_types_yet")}
          </p>
        )
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <caption className="visually-hidden">
              {tr("admin.settings.relationship_types.relationship_types")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{tr("admin.settings.relationship_types.key")}</th>
                <th scope="col">{tr("admin.settings.relationship_types.one_way")}</th>
                <th scope="col">{tr("admin.settings.relationship_types.the_other_way")}</th>
                <th scope="col">{tr("admin.settings.relationship_types.from")}</th>
                <th scope="col">{tr("admin.settings.relationship_types.to")}</th>
                <th scope="col">
                  <span className="visually-hidden">
                    {tr("admin.settings.relationship_types.change")}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((l) => (
                <tr key={l.type.key}>
                  <td>{l.type.key}</td>
                  <td>{l.type.label}</td>
                  <td>{l.type.inverseLabel}</td>
                  <td>{kindsText(l.type.fromKinds)}</td>
                  <td>{kindsText(l.type.toKinds)}</td>
                  <td>
                    <Button
                      variant="link"
                      onPress={() => {
                        setEditing({ existing: l });
                      }}
                    >
                      {tr("admin.settings.relationship_types.change")}
                      <span className="visually-hidden">{` ${l.type.label}`}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      )}
      {editing === null ? (
        <div className={records.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing({});
            }}
          >
            {tr("admin.settings.relationship_types.add_a_relationship_type")}
          </Button>
        </div>
      ) : (
        <TypeForm
          key={`${editing.existing?.type.key ?? ""} ${String(editing.existing?.version ?? 0)}`}
          {...editing}
          newer={list.find(
            (l) =>
              l.type.key === editing.existing?.type.key && l.version !== editing.existing.version,
          )}
          onLoad={(newer) => {
            setEditing({ existing: newer });
          }}
          onDone={() => {
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
