/**
 * Care tasks listed with what staff do to them (S-555, D-670): mark one done
 * (with a condition check or a finished treatment on a record), change it,
 * stop or start it, and read every time it was done. Used by the care
 * schedule, a record's page and a storage place's page.
 *
 * The server decides who may do what: buttons show only where it says the
 * person may edit. Every value is rendered as text by React. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import {
  CARE_KEY,
  ENTRIES,
  MAX_TEXT,
  MAX_WHAT,
  doneBody,
  emptyTask,
  formOfTask,
  taskBody,
  type CareDone,
  type CareTarget,
  type CareTask,
  type TaskForm,
} from "./care-words";
import { Problem, problemOf } from "./parts";

const enc = encodeURIComponent;

/** What a task's fields ask, for a new one or a changed one. */
function TaskFields(props: {
  readonly siteId: string;
  readonly form: TaskForm;
  readonly set: (patch: Partial<TaskForm>) => void;
  /** Someone the task names now, kept in the list even if they may no longer do it. */
  readonly named?: { readonly id: string; readonly name: string } | undefined;
}) {
  const { form, set, named } = props;
  const staff = useQuery({
    queryKey: ["care-staff", props.siteId],
    queryFn: async () =>
      (
        await api<{ people: { userId: string; name: string }[] }>(
          `/api/care-staff?siteId=${enc(props.siteId)}`,
        )
      ).people,
  });
  const people = (staff.data ?? []).map((p) => ({ id: p.userId, label: p.name }));
  if (named !== undefined && !people.some((p) => p.id === named.id)) {
    people.push({ id: named.id, label: named.name });
  }
  return (
    <>
      <TextInput
        label={t("care.form.what")}
        help={t("care.form.what_help")}
        value={form.what}
        onChange={(what) => {
          set({ what });
        }}
        maxLength={MAX_WHAT}
        isRequired
      />
      <TextInput
        label={t("care.form.instructions")}
        value={form.instructions}
        onChange={(instructions) => {
          set({ instructions });
        }}
        maxLength={MAX_TEXT}
        multiline
      />
      <TextInput
        label={t("care.form.every")}
        value={form.everyMonths}
        onChange={(everyMonths) => {
          set({ everyMonths });
        }}
        maxLength={3}
        isRequired
      />
      <TextInput
        day
        label={t("care.form.next_due")}
        value={form.nextDue}
        onChange={(nextDue) => {
          set({ nextDue });
        }}
        maxLength={10}
        isRequired
      />
      <Choice
        label={t("care.form.who")}
        value={form.assigneeId}
        options={[{ id: "", label: t("care.anyone") }, ...people]}
        onChange={(assigneeId) => {
          set({ assigneeId });
        }}
      />
    </>
  );
}

/** A new care task for a record or a place. */
export function AddCareTask(props: {
  readonly target: CareTarget;
  /** The site whose people may do it. */
  readonly siteId: string;
  readonly today: string;
  readonly onDone: (saved: boolean) => void;
}) {
  const queries = useQueryClient();
  const [form, setForm] = useState<TaskForm>(() => emptyTask(props.today));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Another site has other people: only who does it is asked again (S-1989).
  const [siteId, setSiteId] = useState(props.siteId);
  if (siteId !== props.siteId) {
    setSiteId(props.siteId);
    setForm({ ...form, assigneeId: "" });
  }

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api("/api/care-tasks", {
        method: "POST",
        body: { task: { ...taskBody(form, false), ...props.target } },
      });
      await queries.invalidateQueries({ queryKey: CARE_KEY });
      props.onDone(true);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("care.add")}</legend>
      <TaskFields
        siteId={props.siteId}
        form={form}
        set={(patch) => {
          setForm({ ...form, ...patch });
        }}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy || form.what.trim() === ""} onPress={() => void save()}>
          {t("care.form.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

function History(props: { readonly task: CareTask }) {
  const read = useQuery({
    queryKey: [...CARE_KEY, "one", props.task.id, props.task.version],
    queryFn: async () =>
      (await api<{ done: CareDone[] }>(`/api/care-tasks/${enc(props.task.id)}`)).done,
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Problem>{problemOf(read.error)}</Problem>
    );
  }
  if (read.data.length === 0) return <p className={styles.meta}>{t("care.never_done")}</p>;
  return (
    <ul aria-label={t("care.history")}>
      {read.data.map((d) => (
        <li key={d.id}>
          {t("care.done_line", { when: d.doneOn, who: d.recordedBy })}
          {d.conditionCheckId === null ? "" : ` · ${t("care.wrote_check")}`}
          {d.treatmentId === null ? "" : ` · ${t("care.wrote_treatment")}`}
          {d.note === "" ? "" : ` · ${d.note}`}
        </li>
      ))}
    </ul>
  );
}

type Opened = "done" | "change" | "history" | undefined;

function TaskRow(props: {
  readonly task: CareTask;
  readonly today: string;
  readonly showTarget: boolean;
}) {
  const { task } = props;
  const queries = useQueryClient();
  const [opened, setOpened] = useState<Opened>();
  const [form, setForm] = useState<TaskForm>(() => formOfTask(task));
  const [done, setDone] = useState({ doneOn: props.today, note: "", entry: "none" });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const open = (what: Opened) => {
    setProblem(undefined);
    setForm(formOfTask(task));
    setOpened(opened === what ? undefined : what);
  };

  async function send(path: string, method: "POST" | "PUT", body: Record<string, unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/care-tasks/${enc(task.id)}${path}`, {
        method,
        body: { ...body, expectedVersion: task.version },
      });
      setOpened(undefined);
      await queries.invalidateQueries({ queryKey: CARE_KEY });
      if (path === "/done" && task.recordId !== null) {
        // What was written on the record shows there at once.
        await queries.invalidateQueries({ queryKey: ["treatments", task.recordId] });
        await queries.invalidateQueries({ queryKey: ["condition-checks", task.recordId] });
      }
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const href =
    task.recordId === null
      ? `/storage/locations/${enc(task.locationId ?? "")}`
      : recordPath(task.siteId, task.recordId);
  return (
    <li>
      <p>
        <strong>{task.what}</strong>
        {props.showTarget ? (
          <>
            {" · "}
            {href === undefined ? (
              task.targetLabel
            ) : (
              <TextLink href={href}>{task.targetLabel}</TextLink>
            )}
          </>
        ) : null}
        <br />
        <span className={styles.meta}>
          {task.state === null
            ? t("care.stopped")
            : t(`care.state.${task.state}`, { when: task.nextDue })}
          {" · "}
          {t("care.every", { count: task.everyMonths })}
          {" · "}
          {task.mine ? t("care.yours") : (task.assigneeName ?? t("care.anyone"))}
          {task.lastDone === null ? "" : ` · ${t("care.last_done", { when: task.lastDone })}`}
          {task.remindedAt === null
            ? ""
            : ` · ${t("care.reminded", { when: localDayOf(task.remindedAt) })}`}
        </span>
      </p>
      {task.instructions === "" ? null : <p>{task.instructions}</p>}
      <div className={styles.actions}>
        {task.mayEdit && !task.stopped ? (
          <Button
            variant="secondary"
            aria-label={t("care.mark_done_one", { what: task.what })}
            aria-expanded={opened === "done"}
            onPress={() => {
              open("done");
            }}
          >
            {t("care.mark_done")}
          </Button>
        ) : null}
        {task.mayEdit ? (
          <Button
            variant="link"
            aria-label={t("care.change_one", { what: task.what })}
            aria-expanded={opened === "change"}
            onPress={() => {
              open("change");
            }}
          >
            {t("care.change")}
          </Button>
        ) : null}
        <Button
          variant="link"
          aria-label={t("care.history_one", { what: task.what })}
          aria-expanded={opened === "history"}
          onPress={() => {
            open("history");
          }}
        >
          {t("care.history")}
        </Button>
      </div>
      {opened === "history" ? <History task={task} /> : null}
      {opened === "done" ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t("care.mark_done_one", { what: task.what })}</legend>
          <TextInput
            day
            label={t("care.done.on")}
            value={done.doneOn}
            onChange={(doneOn) => {
              setDone({ ...done, doneOn });
            }}
            maxLength={10}
            isRequired
          />
          <TextInput
            label={t("care.done.note")}
            value={done.note}
            onChange={(note) => {
              setDone({ ...done, note });
            }}
            maxLength={MAX_TEXT}
            multiline
          />
          {task.recordId === null ? null : (
            <Choice
              label={t("care.done.entry")}
              help={t("care.done.entry_help")}
              value={done.entry}
              options={ENTRIES.map((e) => ({ id: e, label: t(`care.entry.${e}`) }))}
              onChange={(entry) => {
                setDone({ ...done, entry });
              }}
            />
          )}
          <Button
            isDisabled={busy}
            onPress={() => void send("/done", "POST", { done: doneBody(done) })}
          >
            {t("care.done.save")}
          </Button>
        </fieldset>
      ) : null}
      {opened === "change" ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t("care.change_one", { what: task.what })}</legend>
          <TaskFields
            siteId={task.siteId}
            form={form}
            set={(patch) => {
              setForm({ ...form, ...patch });
            }}
            named={
              task.assigneeId === null
                ? undefined
                : { id: task.assigneeId, name: task.assigneeName ?? "" }
            }
          />
          <div className={styles.actions}>
            <Button
              isDisabled={busy || form.what.trim() === ""}
              onPress={() => void send("", "PUT", { task: taskBody(form, task.stopped) })}
            >
              {t("care.form.save")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => void send("", "PUT", { task: taskBody(form, !task.stopped) })}
            >
              {task.stopped ? t("care.start_again") : t("care.stop")}
            </Button>
          </div>
        </fieldset>
      ) : null}
      <Problem>{problem}</Problem>
    </li>
  );
}

/** A list of tasks, or `none` when there are none. */
export function CareTasks(props: {
  readonly label: string;
  readonly tasks: readonly CareTask[];
  readonly today: string;
  readonly none: string;
  /** Whether each says what it is for (false on that record's or place's own page). */
  readonly showTarget: boolean;
}) {
  if (props.tasks.length === 0) return <p className={styles.meta}>{props.none}</p>;
  return (
    <ul className={styles.parts} aria-label={props.label}>
      {props.tasks.map((task) => (
        <TaskRow
          key={`${task.id}-${String(task.version)}`}
          task={task}
          today={props.today}
          showTarget={props.showTarget}
        />
      ))}
    </ul>
  );
}

/** More tasks than one list shows. */
export function MoreNote(props: { readonly more: boolean }) {
  return props.more ? <Note tone="amber">{t("care.more")}</Note> : null;
}
