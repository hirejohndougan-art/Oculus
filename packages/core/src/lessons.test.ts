// A page that is a lesson (T-209d): what it holds, checked, and kept as part
// of its page. Every value is invented.
import { describe, expect, it } from "vitest";
import type { Issue } from "./issues.js";
import { MAX_LESSON_RECORDS, checkLesson } from "./lessons.js";
import { pageRecordIds, validateSitePages } from "./site-pages.js";

const ID = "0b0e0c4a-1111-4222-8333-444455556666";
const LESSON = {
  grades: { from: 3, to: 5 },
  subject: "History",
  time: "Two 45-minute classes",
  goals: ["Read an old photograph"],
  activities: [{ title: "Look closely", text: "In pairs.\n\nThen together." }, { title: "Write" }],
  records: [ID],
};
const codes = (value: unknown): string[] => {
  const issues: Issue[] = [];
  const read = checkLesson(value, ["lesson"], issues);
  expect(read === undefined).toBe(issues.length > 0);
  return issues.map((i) => `${i.code} ${i.path.join("/")}`);
};

describe("a lesson", () => {
  it("is kept as it is given, its lists empty when left out", () => {
    const issues: Issue[] = [];
    expect(checkLesson(LESSON, [], issues)).toEqual(LESSON);
    expect(checkLesson({ grades: { from: 0, to: 0 }, subject: "Art" }, [], issues)).toEqual({
      grades: { from: 0, to: 0 },
      subject: "Art",
      goals: [],
      activities: [],
      records: [],
    });
    expect(issues).toEqual([]);
  });

  it("refuses grades that aren't, and what isn't plain text", () => {
    for (const grades of [
      undefined,
      { from: 5, to: 3 },
      { from: -1, to: 2 },
      { from: 1, to: 13 },
    ]) {
      expect(codes({ ...LESSON, grades })).toEqual(["invalid_grades lesson/grades"]);
    }
    expect(codes({ ...LESSON, subject: " " })).toEqual(["empty lesson/subject"]);
    expect(codes({ ...LESSON, goals: ["ok", "a\u202eb"] })[0]).toContain("lesson/goals/1");
    expect(codes({ ...LESSON, activities: [{ title: "x", text: "a\u0000b" }] })[0]).toContain(
      "lesson/activities/0/text",
    );
    expect(codes({ ...LESSON, html: "<b>" })).toHaveLength(1);
    expect(codes("a lesson")).toEqual(["not_an_object lesson"]);
  });

  it("takes each record once, and no more than a page can show", () => {
    expect(codes({ ...LESSON, records: [ID, ID] })).toEqual(["invalid_id lesson/records/1"]);
    expect(codes({ ...LESSON, records: ["the depot"] })).toEqual(["invalid_id lesson/records/0"]);
    const many = Array.from({ length: MAX_LESSON_RECORDS + 1 }, () => ID);
    expect(codes({ ...LESSON, records: many })).toEqual(["invalid_list lesson/records"]);
  });

  it("is part of its page, and its records are among those the page is checked for", () => {
    const page = { id: ID, title: "Trains", address: "/trains", blocks: [], lesson: LESSON };
    const read = validateSitePages({ pages: [page] });
    expect(read.ok && read.value.pages[0]).toEqual(page);
    expect(read.ok && pageRecordIds(read.value)).toEqual([ID]);
    const bad = validateSitePages({ pages: [{ ...page, lesson: { subject: "x" } }] });
    expect(bad.ok ? [] : bad.issues.map((i) => i.path.join("/"))).toEqual([
      "pages/0/lesson/grades",
    ]);
  });
});
