/**
 * System settings › Working stages (T-193b; D-470): the organization's own
 * stage sets, each for one record kind (and optionally one record type of
 * it), with its stages in order: a name, a key kept while the name changes,
 * the roles that may move a record on, the fields that must be filled and
 * whether an image must be attached before it moves on, and a note for the
 * people doing the work. Made, changed and deleted by system managers (the
 * server decides); a save names the version it started from, so two people
 * never overwrite each other.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import {
  EMPTY_STAGE,
  STAGE_KINDS,
  definitionOf,
  draftOf,
  kindLabel,
  moveStage,
  newStageSetId,
  stageErrorText,
  stageSetsKey,
  useStageSets,
  type StageDraft,
  type StageSetDraft,
  type StageSetView,
} from "./model";

function StageFields(props: {
  readonly index: number;
  readonly count: number;
  readonly stage: StageDraft;
  readonly isNew: boolean;
  readonly onChange: (stage: StageDraft) => void;
  readonly onMove: (by: -1 | 1) => void;
  readonly onRemove: () => void;
}) {
  const s = props.stage;
  const n = props.index + 1;
  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>{t("stages.edit.stage_n", { n })}</legend>
      <TextInput
        label={t("stages.edit.stage_label")}
        value={s.label}
        onChange={(label) => {
          props.onChange({ ...s, label });
        }}
        maxLength={100}
        isRequired
      />
      {props.isNew ? (
        <TextInput
          label={t("stages.edit.stage_key")}
          value={s.key}
          onChange={(key) => {
            props.onChange({ ...s, key });
          }}
          maxLength={40}
          help={t("stages.edit.stage_key_help")}
        />
      ) : (
        <p className={records.meta}>{t("stages.edit.key_kept", { key: s.key })}</p>
      )}
      <TextInput
        label={t("stages.edit.movers")}
        value={s.movers}
        onChange={(movers) => {
          props.onChange({ ...s, movers });
        }}
        help={t("stages.edit.movers_help")}
      />
      <TextInput
        label={t("stages.edit.required")}
        value={s.requiredFields}
        onChange={(requiredFields) => {
          props.onChange({ ...s, requiredFields });
        }}
        help={t("stages.edit.required_help")}
      />
      <CheckboxField
        isSelected={s.needsImage}
        onChange={(needsImage) => {
          props.onChange({ ...s, needsImage });
        }}
      >
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("stages.edit.needs_image")}
        </CheckboxButton>
      </CheckboxField>
      <TextInput
        label={t("stages.edit.note")}
        value={s.note}
        onChange={(note) => {
          props.onChange({ ...s, note });
        }}
        multiline
        maxLength={1000}
      />
      <div className={records.actions}>
        <Button
          variant="link"
          isDisabled={props.index === 0}
          onPress={() => {
            props.onMove(-1);
          }}
          aria-label={t("stages.edit.up_named", { n })}
        >
          {t("stages.edit.up")}
        </Button>
        <Button
          variant="link"
          isDisabled={props.index === props.count - 1}
          onPress={() => {
            props.onMove(1);
          }}
          aria-label={t("stages.edit.down_named", { n })}
        >
          {t("stages.edit.down")}
        </Button>
        <Button
          variant="link"
          isDisabled={props.count === 1}
          onPress={props.onRemove}
          aria-label={t("stages.edit.remove_named", { n })}
        >
          {t("stages.edit.remove")}
        </Button>
      </div>
    </fieldset>
  );
}

function SetForm(props: { readonly existing?: StageSetView; readonly onDone: () => void }) {
  const queries = useQueryClient();
  // As it was when the form was opened: read again meanwhile, a newer
  // version is someone else's change, never to be saved over (S-1980).
  const [existing] = useState(props.existing);
  // One ID for a new set, however often its save is tried.
  const [id] = useState(() => existing?.id ?? newStageSetId());
  const [draft, setDraft] = useState<StageSetDraft>(() => draftOf(existing?.definition));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/stage-sets/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: { definition: definitionOf(draft), expectedVersion: existing?.version ?? 0 },
      });
      await queries.invalidateQueries({ queryKey: stageSetsKey });
      props.onDone();
    } catch (error) {
      setProblem(stageErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (existing === undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await api(
        `/api/stage-sets/${encodeURIComponent(existing.id)}?version=${String(existing.version)}`,
        { method: "DELETE" },
      );
      await queries.invalidateQueries({ queryKey: stageSetsKey });
      props.onDone();
    } catch (error) {
      setAsking(false);
      setProblem(stageErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  const setStage = (index: number, stage: StageDraft) => {
    setDraft((d) => ({ ...d, stages: d.stages.map((s, i) => (i === index ? stage : s)) }));
  };

  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>
        {existing === undefined
          ? t("stages.edit.new_title")
          : t("stages.edit.change_title", { set: existing.definition.label })}
      </legend>
      <TextInput
        label={t("stages.edit.label")}
        value={draft.label}
        onChange={(label) => {
          setDraft((d) => ({ ...d, label }));
        }}
        maxLength={100}
        isRequired
      />
      <Choice
        label={t("stages.edit.kind")}
        value={draft.kind}
        options={STAGE_KINDS.map((k) => ({ id: k, label: kindLabel(k) }))}
        onChange={(kind) => {
          setDraft((d) => ({ ...d, kind }));
        }}
      />
      <TextInput
        label={t("stages.edit.record_type")}
        value={draft.recordType}
        onChange={(recordType) => {
          setDraft((d) => ({ ...d, recordType }));
        }}
        maxLength={64}
        help={t("stages.edit.record_type_help")}
      />
      {draft.stages.map((s, i) => (
        <StageFields
          // The position is the stage's identity while the form is open.
          key={i}
          index={i}
          count={draft.stages.length}
          stage={s}
          isNew={s.kept !== true}
          onChange={(stage) => {
            setStage(i, stage);
          }}
          onMove={(by) => {
            setDraft((d) => ({ ...d, stages: moveStage(d.stages, i, by) }));
          }}
          onRemove={() => {
            setDraft((d) => ({ ...d, stages: d.stages.filter((_, j) => j !== i) }));
          }}
        />
      ))}
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={draft.stages.length >= 20}
          onPress={() => {
            setDraft((d) => ({ ...d, stages: [...d.stages, EMPTY_STAGE] }));
          }}
        >
          {t("stages.edit.add_stage")}
        </Button>
      </div>
      {existing === undefined ? null : (
        <p className={records.meta}>{t("stages.edit.removed_note")}</p>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={records.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          {t("common.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone} isDisabled={busy}>
          {t("common.cancel")}
        </Button>
        {existing === undefined ? null : (
          <Button
            variant="link"
            onPress={() => {
              setAsking(true);
            }}
            isDisabled={busy}
          >
            {t("stages.edit.delete")}
          </Button>
        )}
      </div>
      <ConfirmPanel
        isOpen={asking}
        title={t("stages.edit.delete_title")}
        confirmLabel={t("stages.edit.delete")}
        danger
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => {
          setAsking(false);
        }}
      >
        {t("stages.edit.delete_text")}
      </ConfirmPanel>
    </fieldset>
  );
}

/** `/settings/work-stages`. */
export function StageSets() {
  const sets = useStageSets();
  const [editing, setEditing] = useState<string | null>(null);
  const list = sets.data ?? [];
  return (
    <>
      <h2 className={records.sectionTitle}>{t("stages.settings_title")}</h2>
      <p className={records.lead}>{t("stages.settings_lead")}</p>
      {sets.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(sets.error)}
        </Note>
      )}
      {list.length === 0 ? (
        sets.data === undefined ? null : (
          <p className={records.empty}>{t("stages.settings_none")}</p>
        )
      ) : (
        <ul aria-label={t("stages.settings_title")}>
          {list.map((s) => (
            <li key={s.id}>
              <strong>{s.definition.label}</strong>{" "}
              {s.definition.appliesTo.recordType === undefined
                ? t("stages.applies_to_kind", { kind: kindLabel(s.definition.appliesTo.kind) })
                : t("stages.applies_to_type", {
                    kind: kindLabel(s.definition.appliesTo.kind),
                    type: s.definition.appliesTo.recordType,
                  })}
              {": "}
              {s.definition.stages.map((x) => x.label).join(" → ")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  setEditing(s.id);
                }}
                aria-label={t("stages.edit.change_named", { set: s.definition.label })}
              >
                {t("common.edit")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing === null ? (
        <div className={records.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing("");
            }}
          >
            {t("stages.edit.add_set")}
          </Button>
        </div>
      ) : (
        <SetForm
          key={editing}
          {...(() => {
            const found = list.find((s) => s.id === editing);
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
