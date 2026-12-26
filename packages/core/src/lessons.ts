/**
 * A page that is a lesson for a class (T-209d, D-1102; John, 2026-12-25):
 * what a teacher needs beside the page's own content: the grades, the
 * subject, the time it takes, its goals, its activities in order, and the
 * records it uses. It is part of the page (`SitePage.lesson`), so a lesson is
 * drafted, published, addressed and put in an exhibit as any page is.
 *
 * Plain text throughout. A record is only named here: the public page shows
 * it while it is public on the site, and says nothing of it otherwise. Pure.
 */
import { isPlainObject, issue, type Issue } from "./issues.js";
import { isRecordId } from "./record-id.js";
import { checkPlainText, onlyKeys } from "./site-menus.js";

/** Kindergarten is 0; grade 12 the last. */
export const LAST_GRADE = 12;
export const MAX_LESSON_SUBJECT = 60;
export const MAX_LESSON_TIME = 60;
export const MAX_LESSON_LINE = 300;
export const MAX_LESSON_GOALS = 20;
export const MAX_LESSON_ACTIVITIES = 20;
export const MAX_ACTIVITY_TEXT = 3000;
export const MAX_LESSON_RECORDS = 12;

export interface LessonActivity {
  readonly title: string;
  readonly text?: string;
}

export interface Lesson {
  readonly grades: { readonly from: number; readonly to: number };
  readonly subject: string;
  /** In the teacher's words: "Two 45-minute classes". */
  readonly time?: string;
  readonly goals: readonly string[];
  readonly activities: readonly LessonActivity[];
  readonly records: readonly string[];
}

type Path = (string | number)[];

/** A list of at most `max`, or undefined with why not; left out: empty. */
function listAt(
  value: unknown,
  max: number,
  path: Path,
  issues: Issue[],
  what: string,
): readonly unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.length <= max) return value;
  issues.push(issue(path, "invalid_list", `${what}: a list of at most ${String(max)}.`));
  return [];
}

/** Several lines of plain text: the line breaks kept, everything else as `checkPlainText`. */
function checkLines(value: unknown, max: number, path: Path, issues: Issue[]): string | undefined {
  if (typeof value !== "string" || Array.from(value).length > max) {
    issues.push(issue(path, "invalid_text", `This is text of at most ${String(max)} characters.`));
    return undefined;
  }
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  const checked = lines.map((line) =>
    line.trim() === "" ? "" : checkPlainText(line, max, path, issues, "A line"),
  );
  return checked.includes(undefined) ? undefined : checked.join("\n").trim();
}

/** A page's lesson, checked, or undefined with its problems added at `path`. */
export function checkLesson(value: unknown, path: Path, issues: Issue[]): Lesson | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A lesson is { grades, subject, … }."));
    return undefined;
  }
  const found: Issue[] = [];
  onlyKeys(value, ["grades", "subject", "time", "goals", "activities", "records"], path, found);
  const grade = (g: unknown): g is number =>
    typeof g === "number" && Number.isInteger(g) && g >= 0 && g <= LAST_GRADE;
  const { grades } = value;
  const from = isPlainObject(grades) ? grades.from : undefined;
  const to = isPlainObject(grades) ? grades.to : undefined;
  if (!grade(from) || !grade(to) || from > to) {
    found.push(
      issue(
        [...path, "grades"],
        "invalid_grades",
        "Give the lowest and highest grade, from 0 (kindergarten) to 12.",
      ),
    );
  }
  const subject = checkPlainText(
    value.subject,
    MAX_LESSON_SUBJECT,
    [...path, "subject"],
    found,
    "A lesson's subject",
  );
  const time =
    value.time === undefined
      ? undefined
      : checkPlainText(value.time, MAX_LESSON_TIME, [...path, "time"], found, "The time needed");
  const goals = listAt(value.goals, MAX_LESSON_GOALS, [...path, "goals"], found, "Goals").flatMap(
    (goal, i) => {
      const text = checkPlainText(goal, MAX_LESSON_LINE, [...path, "goals", i], found, "A goal");
      return text === undefined ? [] : [text];
    },
  );
  const activities = listAt(
    value.activities,
    MAX_LESSON_ACTIVITIES,
    [...path, "activities"],
    found,
    "Activities",
  ).flatMap((activity, i): LessonActivity[] => {
    const at = [...path, "activities", i];
    if (!isPlainObject(activity)) {
      found.push(issue(at, "not_an_object", "An activity is { title, text }."));
      return [];
    }
    onlyKeys(activity, ["title", "text"], at, found);
    const title = checkPlainText(
      activity.title,
      MAX_LESSON_LINE,
      [...at, "title"],
      found,
      "An activity's name",
    );
    const text =
      activity.text === undefined
        ? undefined
        : checkLines(activity.text, MAX_ACTIVITY_TEXT, [...at, "text"], found);
    if (title === undefined) return [];
    return [Object.freeze({ title, ...(text === undefined || text === "" ? {} : { text }) })];
  });
  const records = listAt(
    value.records,
    MAX_LESSON_RECORDS,
    [...path, "records"],
    found,
    "Records",
  ).flatMap((id, i, all) => {
    if (isRecordId(id) && all.indexOf(id) === i) return [id as string];
    found.push(
      issue([...path, "records", i], "invalid_id", "Each record is given once, by its ID."),
    );
    return [];
  });
  if (found.length > 0 || subject === undefined || !grade(from) || !grade(to)) {
    issues.push(...found);
    return undefined;
  }
  return Object.freeze({
    grades: Object.freeze({ from, to }),
    subject,
    ...(time === undefined ? {} : { time }),
    goals: Object.freeze(goals),
    activities: Object.freeze(activities),
    records: Object.freeze(records),
  });
}
