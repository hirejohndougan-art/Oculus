/**
 * A site's care schedule (S-555, D-670; `/sites/:siteId/care`): what is
 * overdue or due soon, with a reminder to the staff who do it, then every
 * other task, stopped ones last, and a new task for a record or a storage
 * place. Loaded when opened (lazy.tsx). STAFF ONLY: the server decides who
 * reads and who changes.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { useStorage } from "../storage/queries";
import { AddCareTask, CareTasks, MoreNote } from "./CareTasks";
import {
  CARE_KEY,
  MAX_REMIND,
  carePath,
  plannedPath,
  type CareList,
  type PlannedCheck,
} from "./care-words";
import { placeChoices } from "./places";
import { problemOf } from "./parts";

/** Emails the people who do what is due. */
function Remind(props: { readonly itemIds: readonly string[] }) {
  const queries = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  const itemIds = props.itemIds.slice(0, MAX_REMIND);

  async function send() {
    setBusy(true);
    setOutcome(undefined);
    try {
      const r = await api<{ sent: number; reminded: number; skipped: readonly unknown[] }>(
        "/api/care-reminders",
        { method: "POST", body: { itemIds, ...(note.trim() === "" ? {} : { note }) } },
      );
      setOutcome({
        ok: r.sent > 0,
        text: t("care.remind.sent", {
          sent: r.sent,
          reminded: r.reminded,
          skipped: r.skipped.length,
        }),
      });
      await queries.invalidateQueries({ queryKey: CARE_KEY });
    } catch (error) {
      setOutcome({
        ok: false,
        text:
          error instanceof ApiError && error.status === 409
            ? t("care.remind.no_mail")
            : problemOf(error),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="group" aria-label={t("care.remind.title")}>
      <p className={styles.meta}>{t("care.remind.lead")}</p>
      <TextInput
        label={t("care.remind.note")}
        value={note}
        onChange={setNote}
        maxLength={1_000}
        multiline
      />
      <Button variant="secondary" isDisabled={busy} onPress={() => void send()}>
        {t("care.remind.send")}
      </Button>
      <div role="status">
        {outcome === undefined ? null : (
          <Note tone={outcome.ok ? "green" : "amber"}>{outcome.text}</Note>
        )}
      </div>
    </div>
  );
}

/** Records whose planned condition check hasn't been made (S-632). */
function PlannedChecks(props: {
  readonly checks: readonly PlannedCheck[];
  readonly label: string;
}) {
  if (props.checks.length === 0) return null;
  return (
    <>
      <h3 className={styles.sectionTitle}>{props.label}</h3>
      <ul aria-label={props.label}>
        {props.checks.map((c) => {
          const href = recordPath(c.siteId, c.recordId);
          return (
            <li key={c.recordId}>
              {href === undefined ? c.title : <TextLink href={href}>{c.title}</TextLink>}
              {" · "}
              {t(`care.state.${c.state}`, { when: c.nextCheckOn })}
              {c.lastCheckOn === null
                ? ""
                : ` · ${t("condition.last_check", { when: c.lastCheckOn })}`}
              {c.remindedAt === null
                ? ""
                : ` · ${t("care.reminded", { when: c.remindedAt.slice(0, 10) })}`}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Chooses what a new task is for, then asks for the task. */
function NewTask(props: {
  readonly siteId: string;
  readonly today: string;
  readonly onDone: (saved: boolean) => void;
}) {
  const [kind, setKind] = useState("record");
  const [record, setRecord] = useState<Picked>();
  const [place, setPlace] = useState("");
  const storage = useStorage();
  const target =
    kind === "record"
      ? record === undefined
        ? undefined
        : { recordId: record.id }
      : place === ""
        ? undefined
        : { locationId: place, siteId: props.siteId };
  return (
    <section className={styles.panel} aria-label={t("care.add")}>
      <Choice
        label={t("care.for")}
        value={kind}
        options={[
          { id: "record", label: t("care.for.record") },
          { id: "place", label: t("care.for.place") },
        ]}
        onChange={setKind}
      />
      {kind === "record" ? (
        <RecordPicker
          label={t("care.for.record")}
          siteId={props.siteId}
          kinds={["object", "archival_unit"]}
          value={record}
          onChange={setRecord}
        />
      ) : (
        <Choice
          label={t("care.for.place")}
          value={place}
          options={storage.data === undefined ? [] : placeChoices(storage.data)}
          onChange={setPlace}
        />
      )}
      {target === undefined ? (
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
        >
          {t("common.cancel")}
        </Button>
      ) : (
        <AddCareTask
          target={target}
          siteId={props.siteId}
          today={props.today}
          onDone={props.onDone}
        />
      )}
    </section>
  );
}

export default function CareSchedule() {
  const { siteId = "" } = useParams();
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const query = { siteId };
  const list = useQuery({
    queryKey: [...CARE_KEY, query],
    queryFn: () => api<CareList>(carePath(query)),
  });
  const planned = useQuery({
    queryKey: [...CARE_KEY, "checks", query],
    queryFn: async () => (await api<{ checks: PlannedCheck[] }>(plannedPath(query))).checks,
  });
  const heading = (
    <div>
      <h1 className={styles.pageTitle}>{t("care.title")}</h1>
      <p className={styles.lead}>{t("care.lead")}</p>
    </div>
  );
  const data = list.data;
  if (data === undefined) {
    return (
      <>
        {heading}
        {list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : list.error instanceof ApiError && list.error.status === 404 ? (
          <Note tone="blue">{t("care.not_here")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )}
      </>
    );
  }
  const due = data.tasks.filter((task) => task.state === "overdue" || task.state === "soon");
  const checks = planned.data ?? [];
  const checksDue = checks.filter((c) => c.state !== "later");
  const remind = [
    ...due.filter((task) => task.mayEdit).map((task) => task.id),
    ...checksDue.filter((c) => c.mayEdit).map((c) => c.recordId),
  ];
  const others = data.tasks.filter((task) => !due.includes(task));
  return (
    <>
      {heading}
      <div aria-live="polite">{saved ? <Note tone="green">{t("care.saved")}</Note> : null}</div>
      <MoreNote more={data.more} />
      {!data.mayAdd ? null : adding ? (
        <NewTask
          siteId={siteId}
          today={data.today}
          onDone={(kept) => {
            setAdding(false);
            setSaved(kept);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            onPress={() => {
              setSaved(false);
              setAdding(true);
            }}
          >
            {t("care.add")}
          </Button>
        </div>
      )}
      <section className={styles.panel} aria-labelledby="care-due">
        <h2 id="care-due" className={styles.sectionTitle}>
          {t("care.due_now")}
        </h2>
        <CareTasks
          label={t("care.due_now")}
          tasks={due}
          today={data.today}
          none={t("care.nothing_due")}
          showTarget
        />
        <PlannedChecks checks={checksDue} label={t("condition.checks_due")} />
        {remind.length === 0 ? null : <Remind itemIds={remind} />}
      </section>
      <section className={styles.panel} aria-labelledby="care-later">
        <h2 id="care-later" className={styles.sectionTitle}>
          {t("care.later")}
        </h2>
        <CareTasks
          label={t("care.later")}
          tasks={others}
          today={data.today}
          none={t("care.none_later")}
          showTarget
        />
        <PlannedChecks
          checks={checks.filter((c) => c.state === "later")}
          label={t("condition.checks_later")}
        />
      </section>
    </>
  );
}
