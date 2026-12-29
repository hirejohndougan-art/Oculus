// @vitest-environment jsdom
// Terms and signatures at entry and exit, and what is due back (S-631,
// D-712): signed by drawing or typing, with the terms shown and at the
// version read; a signature for something since changed says so; the receipt
// shows only one still for it; terms written from the starter; returns due
// listed as text with a reminder. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, SITE_2, fakeServer, me } from "../testing.fixtures";
import EntryTerms from "./EntryTerms";
import ReturnsDue from "./ReturnsDue";
import SignaturePanel from "./SignaturePanel";
import { drawnSignature, pathOf, type ReturnDue, type Signatures } from "./signing";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const IN1 = "11111111-1111-4111-8111-111111111111";
const URL = `/api/intakes/${IN1}/signatures`;

const view = (extra: Partial<Signatures> = {}): Signatures => ({
  signatures: [],
  version: 4,
  terms: { text: "Left at <b>your</b> own risk.", version: 2 },
  maySign: true,
  ...extra,
});
const signature = (extra: Partial<Signatures["signatures"][number]> = {}) => ({
  id: "s1",
  signerName: "Pat <i>Invented</i>",
  signature: { kind: "drawn" as const, width: 1000, height: 300, strokes: [[1, 2, 30, 40]] },
  terms: "Old terms.",
  signedAt: "2026-12-20T10:00:00.000Z",
  takenBy: "Ada",
  current: true,
  ...extra,
});

function show(element: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <main>{element}</main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("a drawing", () => {
  it("is kept as strokes, a tap left out, and drawn from numbers alone", () => {
    expect(drawnSignature([[5, 5]])).toBeUndefined();
    expect(
      drawnSignature([
        [5, 5],
        [1, 2, 3, 4],
      ]),
    ).toMatchObject({ strokes: [[1, 2, 3, 4]] });
    expect(
      pathOf([
        [1, 2, 3, 4],
        [9, 9, 8.7, 8],
      ]),
    ).toBe("M1 2 L3 4 M9 9 L8 8");
    expect(pathOf([["1' onload='x" as never, 2, 3, 4]])).toBe("MNaN 2 L3 4");
  });
});

describe("signing", () => {
  it("shows the terms, wants a signature, and sends the drawing at the version read", async () => {
    const sent = fakeServer({ [`GET ${URL}`]: [200, view()], [`POST ${URL}`]: [201, view()] });
    const { container } = show(<SignaturePanel kind="intake" id={IN1} suggested="Pat" />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign for what was left" }));
    expect(screen.getByText("Left at <b>your</b> own risk.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Keep the signature" }));
    expect(await screen.findByText("Sign in the box, or type your name.")).toBeTruthy();
    const pad = container.querySelector('svg[aria-label="Signature box"]');
    if (pad === null) throw new Error("no pad");
    pad.setPointerCapture = () => undefined;
    pad.getBoundingClientRect = () => new DOMRect(0, 0, 500, 150);
    fireEvent.pointerMove(pad, { clientX: 9, clientY: 9, pointerId: 1 });
    fireEvent.pointerDown(pad, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: 100, clientY: 60, pointerId: 1 });
    // A palm resting on the box meanwhile draws nothing (S-1983).
    fireEvent.pointerDown(pad, { clientX: 400, clientY: 140, pointerId: 2 });
    fireEvent.pointerMove(pad, { clientX: 410, clientY: 145, pointerId: 2 });
    fireEvent.pointerUp(pad, { pointerId: 2 });
    fireEvent.pointerMove(pad, { clientX: 900, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(pad, { pointerId: 1 });
    fireEvent.pointerMove(pad, { clientX: 200, clientY: 20, pointerId: 1 });
    await userEvent.click(screen.getByRole("button", { name: "Keep the signature" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        signerName: "Pat",
        signature: {
          kind: "drawn",
          width: 1000,
          height: 300,
          strokes: [[20, 20, 200, 120, 1000, 120]],
        },
        termsVersion: 2,
      });
    });
    expect(sent.find((s) => s.method === "POST")?.headers["if-match"]).toBe('"v4"');
  });

  it("can be typed, and says when it was for something since changed", async () => {
    const sent = fakeServer({
      [`GET ${URL}`]: [200, view({ terms: null, signatures: [signature({ current: false })] })],
      [`POST ${URL}`]: [422, { error: "invalid", issues: [{ message: "Only an open intake." }] }],
    });
    show(<SignaturePanel kind="intake" id={IN1} />);
    expect(await screen.findByText(/It was changed after they signed/)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Signature of Pat <i>Invented</i>" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sign for what was left" }));
    expect(screen.getByText(/This site has no terms yet/)).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: /Name of who signs/ }), "Sam");
    await userEvent.click(screen.getByRole("button", { name: "Type my name instead" }));
    await userEvent.type(
      screen.getByRole("textbox", { name: "Your name, as your signature" }),
      "Sam I.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Keep the signature" }));
    expect(await screen.findByText("Only an open intake.")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      signerName: "Sam",
      signature: { kind: "typed", name: "Sam I." },
      termsVersion: null,
    });
  });

  it("puts on the receipt only a signature still for it, with the terms accepted", async () => {
    fakeServer({
      [`GET ${URL}`]: [
        200,
        view({ signatures: [signature({ id: "s2", current: false }), signature()] }),
      ],
    });
    show(<SignaturePanel kind="intake" id={IN1} receipt />);
    expect(await screen.findByText("Signed by Pat <i>Invented</i> on 2026-12-20")).toBeTruthy();
    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.getByText("Old terms.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("entry terms", () => {
  it("are written from the words offered, at the version read", async () => {
    const sent = fakeServer({
      "GET /api/me": [
        200,
        me([{ siteId: SITE_1, siteName: "One", organizationId: ORG_A } as never]),
      ],
      [`GET /api/entry-terms?siteId=${SITE_1}`]: [
        200,
        { text: "", version: 0, starter: "1. Starter.", mayEdit: true },
      ],
      "PUT /api/entry-terms": [200, {}],
    });
    show(<EntryTerms />);
    await userEvent.click(await screen.findByRole("button", { name: "Write the terms" }));
    await userEvent.type(screen.getByRole("textbox", { name: /^Terms/ }), " Ours.");
    await userEvent.click(screen.getByRole("button", { name: "Save the terms" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
        siteId: SITE_1,
        text: "1. Starter. Ours.",
        expectedVersion: 0,
      });
    });
  });
});

describe("what is due back", () => {
  const due = (extra: Partial<ReturnDue> = {}): ReturnDue => ({
    kind: "intake",
    id: IN1,
    siteId: SITE_1,
    number: "E-1",
    party: "Pat <i>Invented</i>",
    things: "A lantern",
    returnBy: "2026-12-01",
    state: "overdue",
    mayEdit: true,
    remindedAt: null,
    ...extra,
  });
  it("is listed as text on its own list, with a reminder", async () => {
    const sent = fakeServer({
      "GET /api/returns-due": [
        200,
        { due: [due(), due({ id: "x", kind: "exit", number: "X-1" })] },
      ],
      "POST /api/return-reminders": [200, { sent: 1, reminded: 1, skipped: [] }],
    });
    show(<ReturnsDue kind="intake" />);
    const list = await screen.findByRole("list", { name: "Due back" });
    expect(list.textContent).toBe("E-1 · A lantern · Pat <i>Invented</i>Due back since 2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Email reminders" }));
    expect(await screen.findByText(/1 person emailed about 1 return/)).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({ itemIds: [IN1] });
  });

  it("is a short note on its site's first page, and nothing elsewhere", async () => {
    fakeServer({ "GET /api/returns-due": [200, { due: [due()] }] });
    show(<ReturnsDue siteId={SITE_1} />);
    expect(await screen.findByText(/1 thing left with you or sent out is due back/)).toBeTruthy();
    cleanup();
    const { container } = show(<ReturnsDue siteId={SITE_2} />);
    await waitFor(() => {
      expect(container.querySelector("main")?.textContent).toBe("");
    });
  });
});

describe("a day signed in the evening (S-1983)", () => {
  it("is the day where the reader is, not the next one", async () => {
    const before = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      fakeServer({
        [`GET ${URL}`]: [
          200,
          view({ signatures: [signature({ signedAt: "2026-12-21T01:30:00.000Z" })] }),
        ],
      });
      show(<SignaturePanel kind="intake" id={IN1} receipt />);
      expect(await screen.findByText(/2026-12-20/)).toBeTruthy();
      expect(screen.queryByText(/2026-12-21/)).toBeNull();
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});
