/**
 * System settings › Relationships (T-155b2, D-318): the organization's
 * relationship types, each with a label for both directions and the record
 * kinds allowed at each end. Made and changed by system managers (the server
 * decides: `catalog.definitions`); a type is never deleted, and its kinds
 * can only be widened, since links may already name it.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import styles from "./Settings.module.css";

const KEY = ["relationship-types"] as const;
const KINDS = [
  ["object", "Objects"],
  ["archival_unit", "Archival units"],
  ["digital_asset", "Files"],
  ["agent", "People and organizations"],
  ["place", "Places"],
  ["event", "Events"],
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
    if (error.status === 403) return "Only system managers change relationship types.";
    if (error.status === 412) return "Someone else saved this since you opened it. Reload it.";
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
  if (kinds === undefined) return "any record";
  return kinds.map((k) => KINDS.find(([id]) => id === k)?.[1] ?? k).join(", ");
}

function Kinds(props: {
  readonly legend: string;
  readonly value: readonly string[];
  readonly onChange: (value: readonly string[]) => void;
}) {
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{props.legend}</legend>
      <p className={records.meta}>None ticked: any kind of record.</p>
      {KINDS.map(([id, label]) => (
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

function TypeForm(props: { readonly existing?: Listed; readonly onDone: () => void }) {
  const t = props.existing?.type;
  const queries = useQueryClient();
  const [key, setKey] = useState(t?.key ?? "");
  const [label, setLabel] = useState(t?.label ?? "");
  const [inverse, setInverse] = useState(t?.inverseLabel ?? "");
  const [from, setFrom] = useState<readonly string[]>(t?.fromKinds ?? []);
  const [to, setTo] = useState<readonly string[]>(t?.toKinds ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      setProblem(words(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>
        {t === undefined ? "A new relationship type" : `Change ${t.label}`}
      </legend>
      {t === undefined ? (
        <TextInput
          label="Key"
          value={key}
          onChange={setKey}
          maxLength={64}
          help="Lowercase letters, digits and _; it never changes. For example photographed."
        />
      ) : null}
      <TextInput
        label="Read from the record that holds the link"
        value={label}
        onChange={setLabel}
        maxLength={100}
        help="For example photographed."
      />
      <TextInput
        label="Read from the record linked to"
        value={inverse}
        onChange={setInverse}
        maxLength={100}
        help="For example photographed by."
      />
      <Kinds legend="Records that may hold such a link" value={from} onChange={setFrom} />
      <Kinds legend="Records such a link may point to" value={to} onChange={setTo} />
      {t === undefined ? null : (
        <p className={records.meta}>
          Kinds can be added, never taken away: links already made with this type must stay valid.
        </p>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={records.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          Save
        </Button>
        <Button variant="secondary" onPress={props.onDone} isDisabled={busy}>
          Cancel
        </Button>
      </div>
    </fieldset>
  );
}

/** `/settings/relationship-types`. */
export function RelationshipTypes() {
  const types = useRelationshipTypes();
  const [editing, setEditing] = useState<string | null>(null);
  const list = types.data ?? [];
  return (
    <>
      <h2 className={records.sectionTitle}>Relationship types</h2>
      <p className={records.lead}>
        Kinds of link between records, read both ways: a photographer <em>photographed</em> a print,
        and the print was <em>photographed by</em> the photographer. A record link can name one by
        its key.
      </p>
      {types.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(types.error)}
        </Note>
      )}
      {list.length === 0 ? (
        types.data === undefined ? null : (
          <p className={records.empty}>No relationship types yet.</p>
        )
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption className="visually-hidden">Relationship types</caption>
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">One way</th>
                <th scope="col">The other way</th>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col">
                  <span className="visually-hidden">Change</span>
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
                        setEditing(l.type.key);
                      }}
                    >
                      Change<span className="visually-hidden">{` ${l.type.label}`}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing === null ? (
        <div className={records.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing("");
            }}
          >
            Add a relationship type
          </Button>
        </div>
      ) : (
        <TypeForm
          key={editing}
          {...(() => {
            const found = list.find((l) => l.type.key === editing);
            return found === undefined ? {} : { existing: found };
          })()}
          onDone={() => {
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
