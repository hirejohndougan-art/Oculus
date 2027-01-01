/**
 * Use of collections (S-616, D-649): a site's research visits, class and
 * group visits, photography and filming, handling for events and
 * reproduction requests. A month at a time: its calendar (Monday first,
 * each day's booked and finished uses, cancelled ones left out, as core's
 * `calendarOf` gives them), then every use of the month in a table with
 * "Change" for people who may record uses, a form to record or change one
 * (people and objects found by words, never typed as IDs), and the yearly
 * counts for grant reports with a CSV download.
 *
 * The server decides who sees what: a site whose uses the person may not
 * read answers 404, and the screen says so. Uses are never deleted: one that
 * didn't happen is cancelled. Contact details stay on the agent records.
 * Every value is rendered as text by React, never as HTML. Loaded when
 * opened (lazy.tsx), outside the admin's first load.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { BookedNoteLazy } from "../bookings/lazy";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import settings from "../settings/Settings.module.css";
import own from "./Uses.module.css";
import { PickedList, problemOf } from "./parts";
import {
  MAX_SUMMARY,
  USE_KINDS,
  USE_STATUSES,
  countsKey,
  emptyForm,
  formOf,
  monthName,
  monthOf,
  shiftMonth,
  bodyOf,
  usesKey,
  weekdayNames,
  weeksOf,
  withPicked,
  wordKey,
  type UseForm,
  type UseList,
  type UseView,
  type YearlyCount,
} from "./use-words";

const kindName = (kind: string) => t(`admin.uses.kind.${wordKey(kind)}`);
const statusName = (status: string) => t(`admin.uses.status.${wordKey(status)}`);

/** `/sites/:siteId/uses`. */
export function CollectionUses() {
  const { siteId = "" } = useParams();
  const [month, setMonth] = useState(() => monthOf(new Date()));
  // The use being changed, or "new", or nothing open.
  const [open, setOpen] = useState<UseView | "new">();
  const [said, setSaid] = useState<string>();
  const list = useQuery({
    queryKey: usesKey(siteId, month),
    queryFn: () =>
      api<UseList>(`/api/collection-uses?month=${encodeURIComponent(month)}`, { site: siteId }),
  });
  const heading = (
    <div>
      <h1 className={styles.pageTitle}>{t("admin.uses.title")}</h1>
      <p className={styles.lead}>{t("admin.uses.lead")}</p>
    </div>
  );
  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("admin.uses.not_here")}</Note>
      </>
    );
  }
  const name = monthName(month);
  const data = list.data;
  return (
    <>
      {heading}
      <div role="group" aria-label={t("admin.uses.month_nav")} className={settings.row}>
        <Button
          variant="secondary"
          onPress={() => {
            setMonth(shiftMonth(month, -1));
          }}
        >
          {t("admin.uses.previous")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setMonth(monthOf(new Date()));
          }}
        >
          {t("admin.uses.this_month")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setMonth(shiftMonth(month, 1));
          }}
        >
          {t("admin.uses.next")}
        </Button>
        {data?.mayEdit === true && open === undefined ? (
          <Button
            onPress={() => {
              setSaid(undefined);
              setOpen("new");
            }}
          >
            {t("admin.uses.record")}
          </Button>
        ) : null}
      </div>
      <div aria-live="polite">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      {open === undefined ? null : (
        <UseEditor
          key={open === "new" ? "new" : `${open.use.id}-${String(open.version)}`}
          siteId={siteId}
          view={open === "new" ? undefined : open}
          firstDay={`${month}-01`}
          onDone={(saved) => {
            setOpen(undefined);
            setSaid(saved ? t("admin.uses.form.saved") : undefined);
          }}
        />
      )}
      {data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.uses.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : (
        <>
          <Calendar month={month} name={name} list={data} />
          <MonthTable
            name={name}
            list={data}
            onChange={(view) => {
              setSaid(undefined);
              setOpen(view);
            }}
          />
        </>
      )}
      <Counts siteId={siteId} />
    </>
  );
}

function Calendar(props: {
  readonly month: string;
  readonly name: string;
  readonly list: UseList;
}) {
  const byDay = new Map((props.list.calendar ?? []).map((d) => [d.date, d.uses]));
  const days = weekdayNames();
  return (
    <section className={styles.panel} aria-labelledby="uses-calendar">
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${own.month}`}>
          <caption id="uses-calendar">{t("admin.uses.calendar", { month: props.name })}</caption>
          <thead>
            <tr>
              {days.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeksOf(props.month).map((week) => (
              <tr key={week.find((d) => d !== null) ?? "empty"}>
                {week.map((day, i) =>
                  day === null ? (
                    <td key={`blank-${String(i)}`} />
                  ) : (
                    <td key={day}>
                      <span className={styles.meta}>{String(Number(day.slice(8)))}</span>
                      {(byDay.get(day) ?? []).map((u) => (
                        <span key={u.id} className={own.day}>
                          {kindName(u.kind)} · {statusName(u.status)}
                        </span>
                      ))}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MonthTable(props: {
  readonly name: string;
  readonly list: UseList;
  readonly onChange: (view: UseView) => void;
}) {
  const { list } = props;
  const unseen = t("admin.uses.unseen");
  if (list.uses.length === 0) {
    return <p className={styles.meta}>{t("admin.uses.none_this_month", { month: props.name })}</p>;
  }
  return (
    <section className={styles.panel} aria-labelledby="uses-list">
      <h2 id="uses-list" className={styles.sectionTitle}>
        {t("admin.uses.list", { month: props.name })}
      </h2>
      {list.more ? <Note tone="amber">{t("admin.uses.more")}</Note> : null}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("admin.uses.col.day")}</th>
              <th scope="col">{t("admin.uses.col.kind")}</th>
              <th scope="col">{t("admin.uses.col.status")}</th>
              <th scope="col">{t("admin.uses.col.people")}</th>
              <th scope="col">{t("admin.uses.col.objects")}</th>
              <th scope="col">{t("admin.uses.col.summary")}</th>
              <th scope="col">{t("admin.uses.col.visitors")}</th>
              {list.mayEdit ? <td /> : null}
            </tr>
          </thead>
          <tbody>
            {list.uses.map((v) => (
              <tr key={v.use.id}>
                <th scope="row">{v.use.date}</th>
                <td>{kindName(v.use.kind)}</td>
                <td>
                  {statusName(v.use.status)}
                  {v.use.rulesAccepted === true ? ` · ${t("admin.uses.rules_accepted")}` : ""}
                </td>
                <td>{v.use.peopleIds.map((id) => v.titles[id] ?? unseen).join("; ")}</td>
                <td>{v.use.objectIds.map((id) => v.titles[id] ?? unseen).join("; ")}</td>
                <td className={own.text}>{v.use.summary}</td>
                <td>{String(v.use.visitors)}</td>
                {list.mayEdit ? (
                  <td>
                    <Button
                      variant="secondary"
                      aria-label={t("admin.uses.change_one", {
                        kind: kindName(v.use.kind),
                        day: v.use.date,
                      })}
                      onPress={() => {
                        props.onChange(v);
                      }}
                    >
                      {t("admin.uses.change")}
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton>
        <span aria-hidden="true">{props.isSelected ? "☑ " : "☐ "}</span>
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function UseEditor(props: {
  readonly siteId: string;
  readonly view: UseView | undefined;
  readonly firstDay: string;
  readonly onDone: (saved: boolean) => void;
}) {
  const { siteId, view } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState<UseForm>(() =>
    view === undefined ? emptyForm(props.firstDay) : formOf(view, t("admin.uses.unseen")),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<UseForm>) => {
    setForm((now) => ({ ...now, ...patch }));
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      if (view === undefined) {
        await api("/api/collection-uses", {
          method: "POST",
          body: { use: bodyOf(form) },
          site: siteId,
        });
      } else {
        await api(`/api/collection-uses/${encodeURIComponent(view.use.id)}`, {
          method: "PUT",
          body: { use: bodyOf(form), expectedVersion: view.version },
          site: siteId,
        });
      }
      await queries.invalidateQueries({ queryKey: ["collection-uses", siteId] });
      props.onDone(true);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const ready = form.date.trim() !== "" && form.summary.trim() !== "" && form.people.length > 0;
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>
        {view === undefined ? t("admin.uses.form.new") : t("admin.uses.form.change")}
      </legend>
      {view?.use.fromRequestId === undefined ? null : (
        <p className={styles.meta}>{t("admin.uses.form.from_request")}</p>
      )}
      <Choice
        label={t("admin.uses.form.kind")}
        value={form.kind}
        options={USE_KINDS.map((k) => ({ id: k, label: kindName(k) }))}
        onChange={(kind) => {
          set({ kind });
        }}
        isRequired
      />
      <Choice
        label={t("admin.uses.form.status")}
        value={form.status}
        options={USE_STATUSES.map((s) => ({ id: s, label: statusName(s) }))}
        onChange={(status) => {
          set({ status });
        }}
        help={t("admin.uses.form.status_help")}
        isRequired
      />
      <TextInput
        day
        label={t("admin.uses.form.date")}
        value={form.date}
        onChange={(date) => {
          set({ date });
        }}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("admin.uses.form.summary")}
        value={form.summary}
        onChange={(summary) => {
          set({ summary });
        }}
        maxLength={MAX_SUMMARY}
        multiline
        isRequired
      />
      <div role="group" aria-label={t("admin.uses.form.people")}>
        <p className={styles.meta}>{t("admin.uses.form.people_help")}</p>
        <PickedList
          items={form.people}
          none={t("admin.uses.form.none_people")}
          onRemove={(id) => {
            set({ people: form.people.filter((p) => p.id !== id) });
          }}
        />
        <RecordPicker
          label={t("admin.uses.form.find_person")}
          siteId={siteId}
          source="agents"
          value={undefined}
          onChange={(picked) => {
            set({ people: withPicked(form.people, picked) });
          }}
        />
      </div>
      <div role="group" aria-label={t("admin.uses.form.objects")}>
        <PickedList
          items={form.objects}
          none={t("admin.uses.form.none_objects")}
          onRemove={(id) => {
            set({ objects: form.objects.filter((p) => p.id !== id) });
          }}
        />
        <RecordPicker
          label={t("admin.uses.form.find_object")}
          siteId={siteId}
          kinds={["object", "archival_unit", "digital_asset"]}
          value={undefined}
          onChange={(picked) => {
            set({ objects: withPicked(form.objects, picked) });
          }}
        />
      </div>
      <BookedNoteLazy
        recordIds={["done", "cancelled"].includes(form.status) ? [] : form.objects.map((o) => o.id)}
        from={form.date}
        to={form.date}
        except={view === undefined ? undefined : { kind: "use", id: view.use.id }}
        nameOf={(id) => form.objects.find((o) => o.id === id)?.title ?? t("admin.uses.unseen")}
      />
      <TextInput
        label={t("admin.uses.form.visitors")}
        value={form.visitors}
        onChange={(visitors) => {
          set({ visitors });
        }}
        maxLength={6}
        isRequired
      />
      {form.kind === "research-visit" ? (
        <Check
          label={t("admin.uses.form.rules")}
          isSelected={form.rulesAccepted}
          onChange={(rulesAccepted) => {
            set({ rulesAccepted });
          }}
        />
      ) : null}
      <div aria-live="polite">
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>
      <div className={settings.row}>
        <Button
          isDisabled={busy || !ready}
          onPress={() => {
            void save();
          }}
        >
          {t("admin.uses.form.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
        >
          {t("admin.uses.form.close")}
        </Button>
      </div>
    </fieldset>
  );
}

function Counts(props: { readonly siteId: string }) {
  const [problem, setProblem] = useState<string>();
  const counts = useQuery({
    queryKey: countsKey(props.siteId),
    queryFn: async () =>
      (await api<{ counts: YearlyCount[] }>("/api/collection-uses/counts", { site: props.siteId }))
        .counts,
  });

  async function download() {
    setProblem(undefined);
    try {
      const blob = await apiFile("/api/collection-uses/counts?format=csv", {
        type: "text/csv",
        site: props.siteId,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "use-of-collections.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  if (counts.error instanceof ApiError && counts.error.status === 404) return null;
  const rows = counts.data;
  return (
    <section className={styles.panel} aria-labelledby="uses-counts">
      <h2 id="uses-counts" className={styles.sectionTitle}>
        {t("admin.uses.counts")}
      </h2>
      <p className={styles.meta}>{t("admin.uses.counts_lead")}</p>
      {rows === undefined ? (
        counts.error === null ? (
          <p role="status">{t("admin.uses.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(counts.error)}
          </Note>
        )
      ) : rows.length === 0 ? (
        <p className={styles.meta}>{t("admin.uses.counts.none")}</p>
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("admin.uses.counts.year")}</th>
                  <th scope="col">{t("admin.uses.col.kind")}</th>
                  <th scope="col">{t("admin.uses.counts.uses")}</th>
                  <th scope="col">{t("admin.uses.counts.people")}</th>
                  <th scope="col">{t("admin.uses.counts.objects")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${String(r.year)}-${r.kind}`}>
                    <th scope="row">{String(r.year)}</th>
                    <td>{kindName(r.kind)}</td>
                    <td>{String(r.uses)}</td>
                    <td>{String(r.visitors)}</td>
                    <td>{String(r.objects)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={settings.row}>
            <Button
              variant="secondary"
              onPress={() => {
                void download();
              }}
            >
              {t("admin.uses.download")}
            </Button>
          </div>
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
