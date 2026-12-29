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
import { ApiError, problemText } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note, TextLink } from "../components/ui";
import { TextInput } from "../records/controls";
import { KIND_LABELS, recordPath, whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { PrintRecordsLazy } from "../printing/lazy";
import { BatchPanels } from "./BatchPanels";
import { deleteSet, saveSet, setKey, setsKey, useSet, useSets, type SetView } from "./queries";
import { t } from "../i18n";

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
          <h1 className={styles.pageTitle}>{t("admin.sets.sets.sets")}</h1>
          <p className={styles.lead}>
            {t("admin.sets.sets.named_lists_of_site_name_s", { siteName: props.siteName })}
          </p>
        </div>
      </div>
      <section className={styles.panel} aria-labelledby="sets-title">
        <h2 id="sets-title" className={styles.sectionTitle}>
          {t("admin.sets.sets.your_sets_and_those_shared")}
        </h2>
        {sets.data === undefined ? (
          sets.error === null ? (
            <p role="status">{t("admin.sets.sets.loading")}</p>
          ) : (
            <Note tone="amber">{problemText(sets.error)}</Note>
          )
        ) : sets.data.length === 0 ? (
          <p>{t("admin.sets.sets.no_sets_yet_make_one")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>{t("admin.sets.sets.sets")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.sets.sets.name")}</th>
                  <th scope="col">{t("admin.sets.sets.records")}</th>
                  <th scope="col">{t("admin.sets.sets.who_sees_it")}</th>
                  <th scope="col">{t("admin.sets.sets.last_changed")}</th>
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
                          ? t(
                              s.sharedElsewhere === true
                                ? "admin.sets.sets.yours_shared_elsewhere"
                                : "admin.sets.sets.yours_shared_with_this_site",
                            )
                          : t("admin.sets.sets.yours_only")
                        : t("admin.sets.sets.shared_with_you")}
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
          {t("admin.sets.sets.make_a_set")}
        </h2>
        <TextInput
          label={t("admin.sets.sets.name")}
          value={name}
          onChange={setName}
          maxLength={200}
        />
        <Button
          variant="primary"
          isDisabled={busy || name.trim() === ""}
          onPress={() => void make()}
        >
          {t("admin.sets.sets.make_the_set")}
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
      <p role="status">{t("admin.sets.sets.loading")}</p>
    ) : (
      <>
        <h1 className={styles.pageTitle}>
          {t(
            set.error instanceof ApiError && set.error.status === 404
              ? "admin.sets.sets.set_not_found"
              : "admin.sets.sets.sets",
          )}
        </h1>
        <Note tone="amber">{problemText(set.error)}</Note>
        <TextLink href={`/sites/${props.siteId}/sets`}>
          {t("admin.sets.sets.back_to_sets")}
        </TextLink>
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
  // Saving puts the saved set in this one's place: nothing typed meanwhile may be lost (S-2003).
  const fixed = !editable || busy;
  // Deleted since: a save goes without them, so there is one to make (S-1436).
  const deleted = set.deleted ?? 0;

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
        name: t("admin.sets.sets.name_copy", { name: name.trim() }).slice(0, 200),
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
            {`${t("admin.sets.sets.n_records", { set: set.size })} · `}
            {set.mine
              ? set.shared
                ? set.sharedElsewhere === true
                  ? t("admin.sets.sets.yours_shared_elsewhere_2")
                  : t("admin.sets.sets.yours_shared_with_site_name_s", { siteName: props.siteName })
                : t("admin.sets.sets.yours_only_2")
              : t("admin.sets.sets.shared_with_you_2")}
            {set.query === undefined
              ? null
              : ` · ${t("admin.sets.sets.kept_from_the_search_query", { query: set.query })}`}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/sets`}>{t("admin.sets.sets.back_to_sets")}</TextLink>
        </div>
      </div>
      {set.hidden > 0 ? (
        <Note tone="amber">
          {`${t("admin.sets.sets.this_set_also_holds_n_records", { hidden: set.hidden })} `}
          {set.mine ? t("admin.sets.sets.to_change_it_open_it") : null}
        </Note>
      ) : null}
      {deleted > 0 ? (
        <Note tone="amber">
          {t("admin.sets.sets.n_records_were_deleted", { count: deleted })}{" "}
          {editable ? t("admin.sets.sets.saving_leaves_them_out") : null}
        </Note>
      ) : null}
      {note === undefined ? null : <Note tone={note.tone}>{note.text}</Note>}

      {set.mine ? (
        <section className={styles.panel} aria-labelledby="set-about">
          <h2 id="set-about" className={styles.sectionTitle}>
            {t("admin.sets.sets.about_this_set")}
          </h2>
          <TextInput
            label={t("admin.sets.sets.name")}
            value={name}
            onChange={setName}
            maxLength={200}
            isReadOnly={fixed}
          />
          <TextInput
            label={t("admin.sets.sets.description")}
            value={description}
            onChange={setDescription}
            multiline
            isReadOnly={fixed}
          />
          <Check
            label={t("admin.sets.sets.share_with_site_name_s_staff", { siteName: props.siteName })}
            isSelected={shared}
            onChange={setShared}
            isDisabled={fixed}
          />
          {set.sharedElsewhere === true && shared ? (
            <Note tone="blue">
              {t("admin.sets.sets.shared_elsewhere_moves", { siteName: props.siteName })}
            </Note>
          ) : null}
          <p className={styles.meta}>{t("admin.sets.sets.those_it_is_shared_with")}</p>
        </section>
      ) : set.description === undefined ? null : (
        <p>{set.description}</p>
      )}

      <section className={styles.panel} aria-labelledby="set-records">
        <h2 id="set-records" className={styles.sectionTitle}>
          {t("admin.sets.sets.records")}
        </h2>
        {records.length === 0 ? <p>{t("admin.sets.sets.none_you_can_see_here")}</p> : null}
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
                    isDisabled={busy}
                    onPress={() => {
                      setRecords(records.filter((x) => x.id !== r.id));
                    }}
                  >
                    {t("admin.sets.sets.take_title_out", { title: r.title })}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {editable ? (
          <CatalogPicker
            label={t("admin.sets.sets.find_a_record_to_add")}
            want="record"
            verb={t("admin.sets.sets.add")}
            onChoose={(hit) => {
              if (busy || records.some((r) => r.id === hit.recordId)) return;
              setRecords([...records, { id: hit.recordId, kind: hit.kind, title: hit.title }]);
            }}
          />
        ) : null}
      </section>

      <div className={styles.actions}>
        {editable ? (
          <Button
            variant="primary"
            isDisabled={busy || (!changed && deleted === 0) || name.trim() === ""}
            onPress={() => void save()}
          >
            {t("admin.sets.sets.save_the_set")}
          </Button>
        ) : null}
        <Button variant="secondary" isDisabled={busy} onPress={() => void copy()}>
          {t("admin.sets.sets.save_a_copy_for_yourself")}
        </Button>
        {set.mine ? (
          confirmDelete ? (
            <>
              <Button variant="primary" isDisabled={busy} onPress={() => void remove()}>
                {t("admin.sets.sets.yes_delete_the_set")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConfirmDelete(false);
                }}
              >
                {t("admin.sets.sets.keep_it")}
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
              {t("admin.sets.sets.delete_the_set")}
            </Button>
          )
        ) : null}
      </div>
      {confirmDelete ? <p role="status">{t("admin.sets.sets.deleting_a_set_leaves_its")}</p> : null}

      {/* Printed as sheets, cards or a list (S-557). */}
      {changed || set.size === 0 ? null : (
        <PrintRecordsLazy
          target={{ setId: set.id, size: set.size }}
          name={set.name}
          siteId={siteId}
        />
      )}
      {changed ? null : <BatchPanels siteId={siteId} set={set} />}
    </>
  );
}
