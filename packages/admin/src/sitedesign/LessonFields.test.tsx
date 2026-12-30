// @vitest-environment jsdom
// The fields that make a page a lesson (T-209d): switched on and off, its
// activities put in order, its records found by words and named, and what is
// sent read back the same. Every value is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer, SITE_1 } from "../testing.fixtures";
import { LessonFields, lessonOf, lessonRowOf, type LessonRow } from "./LessonFields";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "0b0e0c4a-1111-4222-8333-444455556666";
const LESSON = {
  grades: { from: 0, to: 5 },
  subject: "History",
  time: "Two classes",
  goals: ["Read a photograph", "Ask a question"],
  activities: [{ title: "Look", text: "In pairs." }, { title: "Write" }],
  records: [ID],
};

function show(start?: LessonRow, errors: Record<string, string[]> = {}) {
  let row = start;
  function Page() {
    const [value, setValue] = useState(start);
    row = value;
    return (
      <LessonFields
        siteId={SITE_1}
        row={value}
        errors={(...key) => errors[key.join("/")] ?? []}
        onChange={setValue}
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
  return () => row;
}

describe("a lesson's fields", () => {
  it("send a lesson back as it was read", () => {
    expect(lessonOf(lessonRowOf(LESSON))).toEqual(LESSON);
  });

  it("show once the page is a lesson, and are gone when it isn't", async () => {
    const user = userEvent.setup();
    const now = show();
    expect(screen.queryByRole("textbox", { name: /Subject/ })).toBeNull();
    const box = screen.getByRole("checkbox", { name: "This page is a lesson for a class" });
    await user.click(box);
    await user.type(screen.getByRole("textbox", { name: /Subject/ }), "Art");
    const row = now();
    expect(row === undefined ? undefined : lessonOf(row)).toEqual({
      grades: { from: 3, to: 5 },
      subject: "Art",
      goals: [],
      activities: [],
      records: [],
    });
    await user.click(box);
    expect(now()).toBeUndefined();
    // Switched on again, nothing typed is lost (F44).
    await user.click(box);
    expect(now()?.subject).toBe("Art");
  });

  it("put activities in order, and say the server's reasons where they are", async () => {
    fakeServer({ [`GET /api/records/${ID}`]: [200, { record: { title: "An invented depot" } }] });
    const user = userEvent.setup();
    const now = show(lessonRowOf(LESSON), { "activities/1/title": ["Too long."] });
    const second = screen.getByRole("group", { name: "Activity 2" });
    expect(within(second).getByText("Too long.")).toBeTruthy();
    await user.click(within(second).getByRole("button", { name: "Move activity 2 up" }));
    expect(now()?.activities.map((a) => a.title)).toEqual(["Write", "Look"]);
    await user.click(screen.getByRole("button", { name: "Remove activity 1" }));
    await user.click(screen.getByRole("button", { name: "Add an activity" }));
    expect(now()?.activities.map((a) => a.title)).toEqual(["Look", ""]);
  });

  it("find a record by words, name the ones chosen, and take one off", async () => {
    const other = ID.replace("0b0e", "1c1f");
    fakeServer({
      [`GET /api/records/${ID}`]: [200, { record: { title: "An invented depot" } }],
      "GET /api/records?q=lamp&limit=10": [
        200,
        { records: [{ recordId: other, title: "An invented lamp" }] },
      ],
      [`GET /api/records/${other}`]: [200, { record: { title: "An invented lamp" } }],
    });
    const user = userEvent.setup();
    const now = show(lessonRowOf(LESSON));
    expect(await screen.findByText("An invented depot")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Find a record by words" }), "lamp");
    await user.click(screen.getByRole("button", { name: "Find" }));
    await user.click(await screen.findByRole("button", { name: /Use .*lamp/ }));
    expect(now()?.records).toEqual([ID, other]);
    await user.click(await screen.findByRole("button", { name: "Remove An invented depot" }));
    expect(now()?.records).toEqual([other]);
  });
});
