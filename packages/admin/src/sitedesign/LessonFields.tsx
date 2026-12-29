/**
 * Design › Pages › a page that is a lesson for a class (T-209d): its grades,
 * subject, time, goals, activities in order, and the records it uses. Shown
 * once "This page is a lesson" is chosen. The page's own content is made in
 * the page builder, as any page's. The server checks it whole (lessons.ts).
 */
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { newKey } from "./links";
import type { Lesson } from "./types";

interface ActivityRow {
  readonly key: number;
  readonly title: string;
  readonly text: string;
}

/** A lesson as edited: its lists as lines of text. */
export interface LessonRow {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly time: string;
  readonly goals: string;
  readonly activities: readonly ActivityRow[];
  /** Their IDs, in the order they show. */
  readonly records: readonly string[];
}

const EMPTY: LessonRow = {
  from: "3",
  to: "5",
  subject: "",
  time: "",
  goals: "",
  activities: [],
  records: [],
};
const GRADES = Array.from({ length: 13 }, (_, grade) => String(grade));
const MAX_ACTIVITIES = 20;
const MAX_RECORDS = 12;

export function lessonRowOf(lesson: Lesson): LessonRow {
  return {
    from: String(lesson.grades.from),
    to: String(lesson.grades.to),
    subject: lesson.subject,
    time: lesson.time ?? "",
    goals: lesson.goals.join("\n"),
    activities: lesson.activities.map((a) => ({
      key: newKey(),
      title: a.title,
      text: a.text ?? "",
    })),
    records: lesson.records,
  };
}

const linesOf = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

export function lessonOf(row: LessonRow): Lesson {
  return {
    grades: { from: Number(row.from), to: Number(row.to) },
    subject: row.subject,
    ...(row.time.trim() === "" ? {} : { time: row.time }),
    goals: linesOf(row.goals),
    activities: row.activities.map((a) => ({
      title: a.title,
      ...(a.text.trim() === "" ? {} : { text: a.text }),
    })),
    records: row.records,
  };
}

export function LessonFields(props: {
  readonly siteId: string;
  /** Undefined: the page isn't a lesson. */
  readonly row: LessonRow | undefined;
  /** The server's reasons about one of its parts. */
  readonly errors: (...key: readonly (string | number)[]) => readonly string[];
  readonly onChange: (row: LessonRow | undefined) => void;
}) {
  const { row, errors, onChange } = props;
  /** The lesson as it was when it was switched off: switched on again, nothing typed is lost. */
  const before = useRef<LessonRow>(EMPTY);
  const change = (part: Partial<LessonRow>) => {
    if (row !== undefined) onChange({ ...row, ...part });
  };
  const changeActivity = (key: number, part: Partial<ActivityRow>) => {
    change({
      activities: row?.activities.map((a) => (a.key === key ? { ...a, ...part } : a)) ?? [],
    });
  };
  const moveActivity = (index: number, by: -1 | 1) => {
    const list = [...(row?.activities ?? [])];
    const [moved] = list.splice(index, 1);
    if (moved !== undefined) list.splice(index + by, 0, moved);
    change({ activities: list });
  };
  const grade = (key: "from" | "to") => (
    <Choice
      label={t(`lesson.${key}`)}
      value={row?.[key] ?? "0"}
      options={GRADES.map((id) => ({
        id,
        label: id === "0" ? t("lesson.kindergarten") : t("lesson.grade", { grade: id }),
      }))}
      onChange={(value) => {
        change({ [key]: value });
      }}
    />
  );
  return (
    <fieldset className={styles.menu}>
      <legend className={records.sectionTitle}>{t("lesson.legend")}</legend>
      <CheckboxField
        isSelected={row !== undefined}
        onChange={(isLesson) => {
          if (row !== undefined) before.current = row;
          onChange(isLesson ? before.current : undefined);
        }}
      >
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("lesson.is")}
        </CheckboxButton>
      </CheckboxField>
      {row === undefined ? null : (
        <>
          <p className={records.meta}>{t("lesson.lead")}</p>
          <div className={settings.row}>
            {grade("from")} {grade("to")}
          </div>
          {errors("grades").length === 0 ? null : (
            <Note tone="amber">{errors("grades").join(" ")}</Note>
          )}
          <TextInput
            label={t("lesson.subject")}
            help={t("lesson.subject_help")}
            value={row.subject}
            maxLength={60}
            isRequired
            errors={errors("subject")}
            onChange={(subject) => {
              change({ subject });
            }}
          />
          <TextInput
            label={t("lesson.time")}
            help={t("lesson.time_help")}
            value={row.time}
            maxLength={60}
            errors={errors("time")}
            onChange={(time) => {
              change({ time });
            }}
          />
          <TextInput
            label={t("lesson.goals")}
            help={t("lesson.goals_help")}
            multiline
            value={row.goals}
            errors={errors("goals")}
            onChange={(goals) => {
              change({ goals });
            }}
          />
          <h3 className={records.sectionTitle}>{t("lesson.activities")}</h3>
          <ol className={styles.menuList}>
            {row.activities.map((activity, i) => {
              const n = i + 1;
              return (
                <li key={activity.key}>
                  <div
                    className={styles.previewBlock}
                    role="group"
                    aria-label={t("lesson.activity", { n })}
                  >
                    <TextInput
                      label={t("lesson.activity_title")}
                      value={activity.title}
                      maxLength={300}
                      isRequired
                      errors={errors("activities", i, "title")}
                      onChange={(title) => {
                        changeActivity(activity.key, { title });
                      }}
                    />
                    <TextInput
                      label={t("lesson.activity_text")}
                      multiline
                      value={activity.text}
                      errors={errors("activities", i, "text")}
                      onChange={(text) => {
                        changeActivity(activity.key, { text });
                      }}
                    />
                    <div className={settings.row}>
                      <Button
                        variant="secondary"
                        isDisabled={i === 0}
                        onPress={() => {
                          moveActivity(i, -1);
                        }}
                      >
                        {t("lesson.up", { n })}
                      </Button>
                      <Button
                        variant="secondary"
                        isDisabled={n === row.activities.length}
                        onPress={() => {
                          moveActivity(i, 1);
                        }}
                      >
                        {t("lesson.down", { n })}
                      </Button>
                      <Button
                        variant="secondary"
                        onPress={() => {
                          change({
                            activities: row.activities.filter((a) => a.key !== activity.key),
                          });
                        }}
                      >
                        {t("lesson.remove_activity", { n })}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          <Button
            variant="secondary"
            isDisabled={row.activities.length >= MAX_ACTIVITIES}
            onPress={() => {
              change({ activities: [...row.activities, { key: newKey(), title: "", text: "" }] });
            }}
          >
            {t("lesson.add_activity")}
          </Button>
          <LessonRecords
            siteId={props.siteId}
            ids={row.records}
            errors={errors("records")}
            onChange={(ids) => {
              change({ records: ids });
            }}
          />
        </>
      )}
    </fieldset>
  );
}

/** The records a lesson uses: found by words in them, listed by name, each with a way off. */
function LessonRecords(props: {
  readonly siteId: string;
  readonly ids: readonly string[];
  readonly errors: readonly string[];
  readonly onChange: (ids: readonly string[]) => void;
}) {
  const { siteId, ids, onChange } = props;
  const [words, setWords] = useState("");
  const find = useMutation({
    mutationFn: async (q: string) =>
      (
        await api<{ records: { recordId: string; title: string }[] }>(
          `/api/records?${new URLSearchParams({ q, limit: "10" }).toString()}`,
          { site: siteId },
        )
      ).records,
  });
  return (
    <>
      <h3 className={records.sectionTitle}>{t("lesson.records")}</h3>
      <p className={records.meta}>{t("lesson.records_help")}</p>
      {ids.length === 0 ? null : (
        <ul className={styles.menuList}>
          {ids.map((id) => (
            <LessonRecord
              key={id}
              siteId={siteId}
              id={id}
              onRemove={() => {
                onChange(ids.filter((x) => x !== id));
              }}
            />
          ))}
        </ul>
      )}
      {props.errors.length === 0 ? null : <Note tone="amber">{props.errors.join(" ")}</Note>}
      <div className={settings.row}>
        <TextInput
          label={t("admin.sitedesign.pages_tab.find_a_record_by_words")}
          value={words}
          onChange={setWords}
        />
        <Button
          variant="secondary"
          isDisabled={words.trim() === "" || find.isPending}
          onPress={() => {
            find.mutate(words.trim());
          }}
        >
          {t("admin.sitedesign.pages_tab.find")}
        </Button>
      </div>
      {find.error === null ? null : <Note tone="amber">{problemText(find.error)}</Note>}
      {find.data === undefined ? null : find.data.length === 0 ? (
        <p className={records.meta} role="status">
          {t("admin.sitedesign.pages_tab.no_records_match")}
        </p>
      ) : (
        <ul className={styles.menuList} aria-label={t("admin.sitedesign.pages_tab.records_found")}>
          {find.data.map((r) => (
            <li key={r.recordId} className={settings.row}>
              <span>{r.title}</span>
              <Button
                variant="secondary"
                isDisabled={ids.includes(r.recordId) || ids.length >= MAX_RECORDS}
                onPress={() => {
                  onChange([...ids, r.recordId]);
                }}
              >
                {ids.includes(r.recordId)
                  ? t("admin.sitedesign.pages_tab.chosen")
                  : t("admin.sitedesign.pages_tab.use_title", { title: r.title })}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LessonRecord(props: {
  readonly siteId: string;
  readonly id: string;
  readonly onRemove: () => void;
}) {
  const { siteId, id } = props;
  const read = useQuery({
    queryKey: ["site", siteId, "lesson-record", id],
    queryFn: () =>
      api<{ record: { title: string } }>(`/api/records/${encodeURIComponent(id)}`, {
        site: siteId,
      }),
  });
  // One that is gone, or that this person may not see, is known by its ID alone.
  const name = read.data?.record.title ?? id;
  return (
    <li className={styles.pageRow}>
      <span className={styles.pageName}>{name}</span>
      <Button variant="secondary" onPress={props.onRemove}>
        {t("lesson.remove_record", { name })}
      </Button>
    </li>
  );
}
