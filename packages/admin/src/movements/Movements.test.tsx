// @vitest-environment jsdom
// Intake and exit in the admin (T-168c): the lists, a new intake sent without
// the service's own keys, a saved one sent whole with its version, "Accession
// this" with the intake's version, and the printable receipt. Every name here
// is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { movementBody } from "./Movements";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const IN1 = "a1111111-1111-4111-8111-111111111111";
const EX1 = "b1111111-1111-4111-8111-111111111111";
const intake = {
  id: IN1,
  organizationId: ORG_A,
  siteId: SITE_1,
  number: "E-2026-1 <b>",
  status: "open",
  enteredOn: "2026-12-01",
  reason: "deposit",
  owner: { name: "Pat Invented" },
  objects: [{ description: "A tin lantern", condition: "Dented" }],
  returnBy: "2027-01-01",
};
const intakeView = { intake, version: 2, updatedAt: "2026-12-01T00:00:00.000Z", overdue: false };

describe("intake and exit (T-168c)", () => {
  it("saves a stored movement whole, without the keys the service sets", () => {
    const body = movementBody(
      "intake",
      {
        firstId: "",
        secondId: "",
        intakeId: "",
        siteId: SITE_1,
        number: "E-1",
        status: "open",
        day: "2026-12-01",
        exitedOn: "",
        reason: "deposit",
        method: "",
        first: "Pat",
        second: "",
        returnBy: "",
        returnedOn: "",
        receiptAcceptedOn: "",
        authorisedOn: "",
        notes: "",
        objects: [{ description: "Lantern" }, { description: "  " }],
      },
      { ...intake, accessionId: "d1111111-1111-4111-8111-111111111111" },
      "2026-12-08",
    );
    expect(body).toEqual({
      siteId: SITE_1,
      number: "E-1",
      status: "open",
      enteredOn: "2026-12-01",
      reason: "deposit",
      owner: { name: "Pat" },
      objects: [{ description: "Lantern" }],
    });
  });

  it("lists intakes as text and enters a new one", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [intakeView] }],
      "POST /api/intakes": [201, intakeView],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
    });
    const { container } = renderAt("/intakes");
    expect(await screen.findByRole("link", { name: "E-2026-1 <b>" })).toBeTruthy();
    expect(container.querySelector("tbody b")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "+ New intake" }));
    await userEvent.type(await screen.findByLabelText("Entry number"), "E-9");
    await userEvent.type(screen.getByLabelText("Object 1"), "A brass bell");
    await userEvent.click(screen.getByRole("button", { name: "Enter intake" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path === "/api/intakes")).toBe(true);
    });
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toMatchObject({
      intake: {
        siteId: SITE_1,
        number: "E-9",
        status: "open",
        objects: [{ description: "A brass bell" }],
      },
    });
  });

  it("accessions an open intake at the version read", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
      [`POST /api/intakes/${IN1}/accession`]: [201, { accession: { id: "x" }, intakeVersion: 3 }],
    });
    renderAt(`/intakes/${IN1}`);
    await userEvent.click(await screen.findByRole("button", { name: "Accession this" }));
    await userEvent.type(screen.getByLabelText("Accession number"), "2026.1");
    await userEvent.click(screen.getByRole("button", { name: "Make the accession" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === `/api/intakes/${IN1}/accession`)).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      accession: { number: { value: "2026.1" } },
      intakeVersion: 2,
    });
  });

  it("draws the receipt for the owner, and one for an exit's recipient", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
      [`GET /api/exits/${EX1}`]: [
        200,
        {
          exit: {
            id: EX1,
            siteId: SITE_1,
            number: "X-1",
            status: "done",
            reason: "return_to_owner",
            exitedOn: "2026-12-05",
            recipient: { name: "Sam Invented" },
            objects: [{ description: "A tin lantern", count: 2 }],
          },
          version: 1,
          overdue: false,
        },
      ],
    });
    renderAt(`/intakes/${IN1}/receipt`);
    expect(await screen.findByText("Receipt for objects received")).toBeTruthy();
    expect(screen.getByText("Pat Invented")).toBeTruthy();
    expect(screen.getByText("Dented")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print the receipt" })).toBeTruthy();
    cleanup();
    renderAt(`/exits/${EX1}/receipt`);
    expect(await screen.findByText("Receipt for objects released")).toBeTruthy();
    expect(screen.getByText("Sam Invented")).toBeTruthy();
  });

  it("says so when the person may not see intakes", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [403, { error: "not_permitted" }],
    });
    renderAt("/intakes");
    expect(await screen.findByText(/it needs Donor relations/)).toBeTruthy();
  });

  it("links an exit to its intake and to picked records, sent in the whole exit", async () => {
    const AG = "c1111111-1111-4111-8111-111111111111";
    const OBJ = "d1111111-1111-4111-8111-111111111111";
    const exitView = {
      exit: {
        id: EX1,
        siteId: SITE_1,
        number: "X-1",
        status: "planned",
        reason: "return_to_owner",
        recipient: { name: "Sam Invented" },
        objects: [{ description: "A tin lantern" }],
      },
      version: 4,
      overdue: false,
    };
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [intakeView] }],
      [`GET /api/exits/${EX1}`]: [200, exitView],
      [`PUT /api/exits/${EX1}`]: [200, exitView],
      "GET /api/authorities?kind=agent&q=sam&limit=10": [
        200,
        { authorities: [{ recordId: AG, title: "Sam <i>Invented</i>" }] },
      ],
      "GET /api/records?q=lantern&*": [
        200,
        { records: [{ recordId: OBJ, title: "Tin lantern", kind: "object" }], next: null },
      ],
    });
    const { container } = renderAt(`/exits/${EX1}`);
    await userEvent.click(
      await screen.findByRole("button", { name: /The intake this exit returns/ }),
    );
    await userEvent.click(await screen.findByRole("option", { name: "E-2026-1 <b>" }));
    const recipient = screen.getByRole("group", { name: /Recipient: a person/ });
    await userEvent.type(within(recipient).getByLabelText(/words to search/), "sam");
    await userEvent.click(within(recipient).getByRole("button", { name: "Search" }));
    expect(container.querySelector("li i")).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: /Choose: Sam/ }));
    const objectPicker = screen.getByRole("group", { name: /Record of object 1/ });
    await userEvent.type(within(objectPicker).getByLabelText(/words to search/), "lantern");
    await userEvent.click(within(objectPicker).getByRole("button", { name: "Search" }));
    await userEvent.click(await screen.findByRole("button", { name: "Choose: Tin lantern" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT")).toBe(true);
    });
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
      exit: {
        intakeId: IN1,
        recipient: { recordId: AG, name: "Sam Invented" },
        objects: [{ description: "A tin lantern", recordId: OBJ }],
      },
    });
  });

  it("records an object's move out of a done exit at the version read, once", async () => {
    const OBJ = "d1111111-1111-4111-8111-111111111111";
    const LOC = "e1111111-1111-4111-8111-111111111111";
    const done = (moves: unknown[]) => ({
      exit: {
        id: EX1,
        siteId: SITE_1,
        number: "X-2",
        status: "done",
        reason: "return_to_owner",
        exitedOn: "2026-12-05",
        recipient: { name: "Sam Invented" },
        objects: [{ description: "A tin lantern", recordId: OBJ }],
        ...(moves.length === 0 ? {} : { moves }),
      },
      version: 5,
      overdue: false,
    });
    let moves: unknown[] = [];
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [] }],
      [`GET /api/exits/${EX1}`]: () => [200, done(moves)],
      "GET /api/storage": [
        200,
        {
          levels: { levels: [] },
          levelsVersion: 1,
          locations: [
            { location: { id: LOC, kind: "external", name: "Back with the owner" }, version: 1 },
          ],
          profiles: [],
        },
      ],
      [`POST /api/exits/${EX1}/moves`]: () => {
        moves = [{ recordId: OBJ, moveId: "f1111111-1111-4111-8111-111111111111" }];
        return [201, { move: {}, exit: done(moves) }];
      },
    });
    renderAt(`/exits/${EX1}`);
    await userEvent.click(await screen.findByRole("button", { name: "Record the move out" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === `/api/exits/${EX1}/moves`)).toBe(true);
    });
    const post = sent.find((s) => s.path === `/api/exits/${EX1}/moves`);
    expect(post?.body).toEqual({ move: { recordId: OBJ, locationId: LOC } });
    expect(post?.headers["if-match"]).toBe('"v5"');
    expect(await screen.findByText("Object 1: its move out is recorded.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record the move out" })).toBeNull();
  });
});

describe("an exit's form and an intake's receipt (S-1983, S-1984)", () => {
  const OBJ = "d1111111-1111-4111-8111-111111111111";
  const AG = "c1111111-1111-4111-8111-111111111111";
  const exit = (extra: Record<string, unknown> = {}) => ({
    exit: {
      id: EX1,
      siteId: SITE_1,
      number: "X-1",
      status: "planned",
      reason: "return_to_owner",
      recipient: { name: "Sam Invented" },
      notes: "First line\nSecond line",
      objects: [{ description: "A tin lantern", recordId: OBJ }],
      ...extra,
    },
    version: 4,
    overdue: false,
  });
  const place = (id: string, kind: string, name: string, parentId?: string) => ({
    location: { id, kind, name, ...(parentId === undefined ? {} : { parentId }) },
    version: 1,
  });

  it("asks for the day it left only once it has, and keeps notes of several lines", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [] }],
      [`GET /api/exits/${EX1}`]: [200, exit()],
    });
    renderAt(`/exits/${EX1}`);
    const notes = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Notes" });
    expect(notes.value).toBe("First line\nSecond line");
    expect(notes.maxLength).toBe(2_000);
    expect(screen.queryByRole("textbox", { name: "Day it left" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Status/ }));
    await userEvent.click(await screen.findByRole("option", { name: /Done/ }));
    expect(screen.getByRole("textbox", { name: "Day it left" })).toBeTruthy();
  });

  it("fills in no place an object went to when there are several, and waits for unsaved changes", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [] }],
      [`GET /api/exits/${EX1}`]: [200, exit({ status: "done", exitedOn: "2026-12-05" })],
      "GET /api/storage": [
        200,
        {
          levels: { levels: [] },
          levelsVersion: 1,
          locations: [
            place("e1111111-1111-4111-8111-111111111111", "storage", "Room A"),
            place(
              "e2222222-2222-4222-8222-222222222222",
              "storage",
              "Shelf 1",
              "e1111111-1111-4111-8111-111111111111",
            ),
            place("e3333333-3333-4333-8333-333333333333", "external", "The owner"),
            place("e4444444-4444-4444-8444-444444444444", "external", "A conservator"),
          ],
          profiles: [],
        },
      ],
      [`POST /api/exits/${EX1}/moves`]: [201, { move: {}, exit: exit() }],
    });
    renderAt(`/exits/${EX1}`);
    const record = await screen.findByRole<HTMLButtonElement>("button", { name: /^Record/ });
    expect(record.disabled).toBe(true);
    await userEvent.click(await screen.findByRole("button", { name: /Where object 1 went/ }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual([
      "A conservator",
      "The owner",
      "Room A",
      "Room A › Shelf 1",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "The owner" }));
    expect(record.disabled).toBe(false);
    await userEvent.type(screen.getByRole("textbox", { name: "Notes" }), " more");
    expect(screen.getByText(/Save your changes above first/)).toBeTruthy();
    expect(record.disabled).toBe(true);
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("names someone linked by their record alone, on the form and the receipt", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [
        200,
        { ...intakeView, intake: { ...intake, owner: { recordId: AG } } },
      ],
      [`GET /api/record-titles?ids=${AG}`]: [200, { titles: { [AG]: "Invented Family" } }],
      [`GET /api/intakes/${IN1}/signatures`]: [
        200,
        { signatures: [], version: 2, terms: null, maySign: false },
      ],
    });
    renderAt(`/intakes/${IN1}`);
    expect(await screen.findByText(/Invented Family/)).toBeTruthy();
    cleanup();
    renderAt(`/intakes/${IN1}/receipt`);
    expect(await screen.findByRole("cell", { name: "Invented Family" })).toBeTruthy();
  });

  it("offers the receipt to print only with its terms and signature, or says they are missing", async () => {
    let asked = 0;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
      [`GET /api/intakes/${IN1}/signatures`]: () => {
        asked += 1;
        return [500, { error: "server_error" }];
      },
    });
    renderAt(`/intakes/${IN1}/receipt`);
    expect(await screen.findByText(/signature couldn't be read/)).toBeTruthy();
    await new Promise((done) => setTimeout(done, 300));
    // And it doesn't go on asking.
    expect(asked).toBeLessThan(4);
  });
});
