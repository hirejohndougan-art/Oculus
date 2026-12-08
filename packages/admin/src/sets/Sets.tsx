/**
 * Saved sets (T-147d, D-353): the working site's sets (the person's own and
 * those shared with its staff), and one set's page: its records as the
 * reader may see them here, and, for its owner, its name, description,
 * sharing and records. A set made from a search comes from the item list
 * ("Keep these as a set", `ItemList`).
 *
 * A set may hold records the reader can't see here (another site's, ones
 * out of reach, ones deleted since): they are only counted. A save sends
 * the whole list, so while a set holds any, its owner changes it from the
 * site that sees them all, or saves a copy of what they see; nothing is
 * dropped without being asked.
 *
 * STAFF ONLY. Every title and name is shown as text.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { problemText } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note, TextLink } from "../components/ui";
import { TextInput } from "../records/controls";
import { KIND_LABELS, recordPath, whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { BatchPanels } from "./BatchPanels";
import { deleteSet, saveSet, setKey, setsKey, useSet, useSets, type SetView } from "./queries";

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly isDisabled?: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      onChange={props.onChange}
      isDisabled={props.isDisabled === true}
    >
      <CheckboxButton>
        <span aria-hidden="true">{props.isSelected ? "☑ " : "☐ "}</span>
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

/** `/sites/:siteId/sets`: the sets this person sees here, and a new empty one. */
export function SetList(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const sets = useSets(siteId);
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const made = await saveSet(siteId, crypto.randomUUID(), 0, {
        name,
        shared: false,
        recordIds: [],
      });
      await queries.invalidateQueries({ queryKey: setsKey(siteId) });
      void navigate(`/sites/${siteId}/sets/${made.id}`);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Sets</h1>
          <p className={styles.lead}>
            Named lists of {props.siteName}&apos;s records, picked by hand or kept from a search, to
            work on together: edit a field across them, or publish or withdraw them.
          </p>
        </div>
      </div>
      <section className={styles.panel} aria-labelledby="sets-title">
        <h2 id="sets-title" className={styles.sectionTitle}>
          Your sets and those shared with you
        </h2>
        {sets.data === undefined ? (
          sets.error === null ? (
            <p role="status">Loading…</p>
          ) : (
            <Note tone="amber">{problemText(sets.error)}</Note>
          )
        ) : sets.data.length === 0 ? (
          <p>No sets yet. Make one below, or search the item list and keep the results as a set.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>Sets</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Records</th>
                  <th scope="col">Who sees it</th>
                  <th scope="col">Last changed</th>
                </tr>
              </thead>
              <tbody>
                {sets.data.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <TextLink href={`/sites/${siteId}/sets/${s.id}`}>{s.name}</TextLink>
                    </td>
                    <td>{String(s.size)}</td>
                    <td>
                      {s.mine
                        ? s.shared
                          ? "Yours, shared with this site's staff"
                          : "Yours only"
                        : "Shared with you"}
                    </td>
                    <td>{whenText(s.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className={styles.panel} aria-labelledby="new-set-title">
        <h2 id="new-set-title" className={styles.sectionTitle}>
          Make a set
        </h2>
        <TextInput label="Name" value={name} onChange={setName} maxLength={200} />
        <Button
          variant="primary"
          isDisabled={busy || name.trim() === ""}
          onPress={() => void make()}
        >
          Make the set
        </Button>
        {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
      </section>
    </>
  );
}

/** `/sites/:siteId/sets/:setId`. */
export function SetScreen(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly setId: string;
}) {
  const set = useSet(props.siteId, props.setId);
  if (set.data === undefined) {
    return set.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <>
        <h1 className={styles.pageTitle}>Set not found</h1>
        <Note tone="amber">{problemText(set.error)}</Note>
        <TextLink href={`/sites/${props.siteId}/sets`}>Back to sets</TextLink>
      </>
    );
  }
  return (
    <SetEditor
      key={`${set.data.id}:${String(set.data.version)}`}
      siteId={props.siteId}
      siteName={props.siteName}
      set={set.data}
    />
  );
}

function SetEditor(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly set: SetView;
}) {
  const { siteId, set } = props;
  const queries = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(set.name);
  const [description, setDescription] = useState(set.description ?? "");
  const [shared, setShared] = useState(set.shared);
  const [records, setRecords] = useState(set.records);
  const [note, setNote] = useState<{ tone: "green" | "amber"; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A save sends the whole list: while the set holds records this person
  // can't see here, only a copy of what they see may be saved.
  const editable = set.mine && set.hidden === 0;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(undefined);
    try {
      await work();
    } catch (error) {
      setNote({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  };

  const input = () => ({
    name,
    shared,
    description,
    ...(set.query === undefined ? {} : { query: set.query }),
    recordIds: records.map((r) => r.id),
  });

  const save = () =>
    attempt(async () => {
      const saved = await saveSet(siteId, set.id, set.version, input());
      queries.setQueryData(setKey(siteId, set.id), saved);
      await queries.invalidateQueries({ queryKey: setsKey(siteId) });
    });

  const copy = () =>
    attempt(async () => {
      const made = await saveSet(siteId, crypto.randomUUID(), 0, {
        ...input(),
        name: `${name.trim()} (copy)`.slice(0, 200),
        shared: false,
      });
      await queries.invalidateQueries({ queryKey: setsKey(siteId) });
      void navigate(`/sites/${siteId}/sets/${made.id}`);
    });

  const remove = () =>
    attempt(async () => {
      await deleteSet(siteId, set.id, set.version);
      queries.removeQueries({ queryKey: setKey(siteId, set.id) });
      await queries.invalidateQueries({ queryKey: setsKey(siteId) });
      void navigate(`/sites/${siteId}/sets`);
    });

  const changed =
    name !== set.name ||
    description !== (set.description ?? "") ||
    shared !== set.shared ||
    records.map((r) => r.id).join() !== set.records.map((r) => r.id).join();

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{set.name}</h1>
          <p className={styles.lead}>
            {`${String(set.size)} record${set.size === 1 ? "" : "s"} · `}
            {set.mine
              ? set.shared
                ? `yours, shared with ${props.siteName}'s staff`
                : "yours only"
              : "shared with you"}
            {set.query === undefined ? null : ` · kept from the search “${set.query}”`}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/sets`}>Back to sets</TextLink>
        </div>
      </div>
      {set.hidden > 0 ? (
        <Note tone="amber">
          {`This set also holds ${String(set.hidden)} record${set.hidden === 1 ? "" : "s"} you can't see here (on another site, out of your reach, or deleted). `}
          {set.mine
            ? "To change it, open it from the site where you see them all, or save a copy of what you see."
            : null}
        </Note>
      ) : null}
      {note === undefined ? null : <Note tone={note.tone}>{note.text}</Note>}

      {set.mine ? (
        <section className={styles.panel} aria-labelledby="set-about">
          <h2 id="set-about" className={styles.sectionTitle}>
            About this set
          </h2>
          <TextInput
            label="Name"
            value={name}
            onChange={setName}
            maxLength={200}
            isReadOnly={!editable}
          />
          <TextInput
            label="Description"
            value={description}
            onChange={setDescription}
            multiline
            isReadOnly={!editable}
          />
          <Check
            label={`Share with ${props.siteName}'s staff`}
            isSelected={shared}
            onChange={setShared}
            isDisabled={!editable}
          />
          <p className={styles.meta}>
            Those it is shared with see its name, description and search as written, and each sees
            only the records they may see.
          </p>
        </section>
      ) : set.description === undefined ? null : (
        <p>{set.description}</p>
      )}

      <section className={styles.panel} aria-labelledby="set-records">
        <h2 id="set-records" className={styles.sectionTitle}>
          Records
        </h2>
        {records.length === 0 ? <p>None you can see here yet.</p> : null}
        <ul>
          {records.map((r) => {
            const href = recordPath(siteId, r.id);
            return (
              <li key={r.id}>
                {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
                {` (${KIND_LABELS[r.kind] ?? r.kind})`}{" "}
                {editable ? (
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setRecords(records.filter((x) => x.id !== r.id));
                    }}
                  >
                    Take {r.title} out
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {editable ? (
          <CatalogPicker
            label="Find a record to add"
            want="record"
            verb="Add"
            onChoose={(hit) => {
              if (records.some((r) => r.id === hit.recordId)) return;
              setRecords([...records, { id: hit.recordId, kind: hit.kind, title: hit.title }]);
            }}
          />
        ) : null}
      </section>

      <div className={styles.actions}>
        {editable ? (
          <Button
            variant="primary"
            isDisabled={busy || !changed || name.trim() === ""}
            onPress={() => void save()}
          >
            Save the set
          </Button>
        ) : null}
        <Button variant="secondary" isDisabled={busy} onPress={() => void copy()}>
          Save a copy for yourself
        </Button>
        {set.mine ? (
          confirmDelete ? (
            <>
              <Button variant="primary" isDisabled={busy} onPress={() => void remove()}>
                Yes, delete the set
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmDelete(false);
                }}
              >
                Keep it
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setConfirmDelete(true);
              }}
            >
              Delete the set
            </Button>
          )
        ) : null}
      </div>
      {confirmDelete ? (
        <p role="status">Deleting a set leaves its records as they are; only the list goes.</p>
      ) : null}

      {changed ? null : <BatchPanels siteId={siteId} set={set} />}
    </>
  );
}
