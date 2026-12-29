// @vitest-environment jsdom
// The shared wizard screen (T-179, D-385): one question per step with why it
// is asked and the progress; answers saved to the server after each step;
// "Not sure" moves on; the review lists every answer with Edit; a possible
// duplicate must be confirmed; the record is saved by the wizard's own save,
// and the unfinished draft deleted after; the full form gets every answer.
// Names are invented and shown as text.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextInput } from "../records/controls";
import { SITE_1, fakeServer, type Sent } from "../testing.fixtures";
import { Wizard, type WizardProps } from "./Wizard";
import type { WizardStep } from "./model";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Answers = Readonly<Record<string, string>>;

const STEPS: WizardStep[] = [
  {
    key: "name",
    question: "What is the name?",
    why: "So people find it.",
    required: true,
    allowNotSure: false,
  },
  { key: "dates", question: "When?", why: "Dates help.", required: false, allowNotSure: true },
];

function props(extra: Partial<WizardProps<Answers>> = {}): WizardProps<Answers> {
  return {
    siteId: SITE_1,
    wizard: "test-wizard",
    title: "Add a thing",
    lead: "One question at a time.",
    steps: STEPS,
    initial: {},
    decode: (a) => (typeof a === "object" && a !== null ? (a as Answers) : undefined),
    encode: (a) => a,
    label: (a) => a.name ?? "",
    renderStep: (step, answers, set) => (
      <TextInput
        label="Answer"
        value={answers[step.key] ?? ""}
        onChange={(v) => {
          set({ ...answers, [step.key]: v });
        }}
      />
    ),
    answerText: (step, a) => a[step.key] ?? "",
    fullForm: vi.fn(),
    save: vi.fn(() => Promise.resolve({ title: "Invented <b>Ada</b>", href: "/x" })),
    ...extra,
  };
}

const draftReply = (s: Sent) => {
  const body = s.body as { expectedVersion: number };
  return [
    body.expectedVersion === 0 ? 201 : 200,
    { draft: { version: body.expectedVersion + 1 } },
  ] as const;
};

describe("Wizard (T-179)", () => {
  it("asks one question per step, saves after each, and ends with a review and the save", async () => {
    const user = userEvent.setup();
    const routes: Record<string, (s: Sent) => readonly [number, unknown]> = {};
    const sent = fakeServer(routes);
    const p = props({
      checkDuplicates: () => Promise.resolve([{ id: "d1", title: "Invented Ada (older)" }]),
    });
    render(<Wizard {...p} />);
    expect(
      screen.getByRole("heading", { level: 2, name: "What is the name? (required)" }),
    ).toBeTruthy();
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Not sure" })).toBeNull();
    await user.type(screen.getByLabelText("Answer"), "Invented Ada");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("heading", { level: 2, name: "When?" })).toBeTruthy();
    const firstSave = sent.find((s) => s.method === "PUT");
    expect(firstSave?.path).toMatch(/^\/api\/wizard-drafts\/[0-9a-f-]{36}$/);
    expect(firstSave?.headers["x-oculus-site"]).toBe(SITE_1);
    // The first save was answered 404 here; the next one starts again from version 0.
    routes[`PUT ${firstSave?.path ?? ""}`] = draftReply;
    routes[`DELETE ${firstSave?.path ?? ""}?version=1`] = () => [204, undefined];
    expect(firstSave?.body).toMatchObject({
      wizard: "test-wizard",
      label: "Invented Ada",
      contents: { step: "dates", notSure: [], answers: { name: "Invented Ada" } },
      expectedVersion: 0,
    });
    // Not sure moves on to the review.
    await user.click(screen.getByRole("button", { name: "Not sure" }));
    expect(await screen.findByRole("heading", { name: "Check your answers" })).toBeTruthy();
    expect(screen.getByText("Not sure")).toBeTruthy();
    // A possible duplicate must be confirmed before saving.
    expect(await screen.findByText("Invented Ada (older)")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Save as a draft record" });
    expect(save.hasAttribute("disabled") || save.getAttribute("aria-disabled") === "true").toBe(
      true,
    );
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Save as a draft record" }));
    expect(p.save).toHaveBeenCalledWith({ name: "Invented Ada" }, ["dates"]);
    expect(await screen.findByText(/Saved Invented <b>Ada<\/b> as a draft record/)).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    // The unfinished draft is deleted once the record is saved.
    expect(
      sent.some((s) => s.method === "DELETE" && s.path === `${firstSave?.path ?? ""}?version=1`),
    ).toBe(true);
  });

  it("goes back to the review after Edit, and hands every answer to the full form", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({});
    const p = props();
    render(<Wizard {...p} />);
    await user.type(screen.getByLabelText("Answer"), "Invented Bo");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "When?" });
    await user.type(screen.getByLabelText("Answer"), "1901");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "Check your answers" });
    await user.click(screen.getByRole("button", { name: "Edit: What is the name?" }));
    await user.type(screen.getByLabelText("Answer"), "b");
    await user.click(screen.getByRole("button", { name: "Back to the review" }));
    expect(await screen.findByText("Invented Bob")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use the full form" }));
    expect(p.fullForm).toHaveBeenCalledWith({ name: "Invented Bob", dates: "1901" }, []);
    // A save that fails says so, keeping the answers on screen.
    expect(sent.some((s) => s.method === "PUT")).toBe(true);
    expect(await screen.findByText(/couldn.t be saved for later/)).toBeTruthy();
  });

  it("picks up an unfinished wizard where it was left", async () => {
    const id = "33333333-3333-4333-8333-333333333333";
    fakeServer({
      [`GET /api/wizard-drafts/${id}`]: [
        200,
        {
          draft: {
            id,
            wizard: "test-wizard",
            label: "Invented Cy",
            version: 4,
            createdAt: "",
            updatedAt: "",
            contents: { step: "dates", notSure: [], answers: { name: "Invented Cy" } },
          },
        },
      ],
    });
    render(<Wizard {...props({ draftId: id })} />);
    expect(await screen.findByRole("heading", { level: 2, name: "When?" })).toBeTruthy();
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
  });

  it("refuses to open another wizard's draft", async () => {
    const id = "44444444-4444-4444-8444-444444444444";
    fakeServer({
      [`GET /api/wizard-drafts/${id}`]: [
        200,
        {
          draft: {
            id,
            wizard: "other",
            label: "x",
            version: 1,
            createdAt: "",
            updatedAt: "",
            contents: { step: "a", notSure: [], answers: {} },
          },
        },
      ],
    });
    render(<Wizard {...props({ draftId: id })} />);
    expect(await screen.findByText(/belongs to another wizard/)).toBeTruthy();
  });

  it("says so when an unfinished wizard's answers can't be read back, never loading for good (S-2024)", async () => {
    const id = "44444444-4444-4444-8444-444444444445";
    fakeServer({
      [`GET /api/wizard-drafts/${id}`]: [
        200,
        {
          draft: {
            id,
            wizard: "test-wizard",
            label: "x",
            version: 1,
            createdAt: "",
            updatedAt: "",
            contents: { step: "dates", notSure: [], answers: {} },
          },
        },
      ],
    });
    render(
      <Wizard
        {...props({
          draftId: id,
          decode: () => {
            throw new TypeError("not text");
          },
        })}
      />,
    );
    expect(await screen.findByText(/couldn't be opened|Something went wrong/)).toBeTruthy();
  });

  it("starts each question with its own controls (S-2026)", async () => {
    function Box() {
      const [typed, setTyped] = useState("");
      return <TextInput label="Look for" value={typed} onChange={setTyped} />;
    }
    fakeServer({ "PUT /api/wizard-drafts/*": draftReply });
    const user = userEvent.setup();
    render(<Wizard {...props({ renderStep: () => <Box /> })} />);
    await user.type(screen.getByRole("textbox", { name: "Look for" }), "church");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { level: 2, name: "When?" });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Look for" }).value).toBe("");
  });
});
