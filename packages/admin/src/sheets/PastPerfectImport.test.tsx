// @vitest-environment jsdom
// Moving from PastPerfect (S-554): linked only for system managers; checks
// the files and says what would come in, what won't and where columns go;
// brings it in a stage at a time, call after call; and undoes it when asked
// twice. Invented data only.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeServer,
  me,
  openAddMenu,
  renderAt,
  SITE_1,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { A1, TEMPLATES_REPLY } from "../records/records.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ID = "11111111-1111-4111-8111-111111111111";
const RECORD = "22222222-2222-4222-8222-222222222222";
const CHECKED = {
  importId: ID,
  begun: null,
  files: [
    { name: "OBJECTS.DBF", kind: "objects", rows: 2, memoMissing: true },
    { name: "MYSTERY.csv", kind: null, rows: 1 },
  ],
  plan: {
    templates: { objects: "t-object" },
    catalogs: [
      {
        catalog: "objects",
        template: "t-object",
        make: 1,
        here: 0,
        refused: [{ row: 3, title: "Bell", problems: ["No. <img src=x onerror=alert(1)>"] }],
        filled: { Description: 1 },
      },
    ],
    people: {
      make: 1,
      matched: [{ row: 2, name: "Ada Madeup", recordId: RECORD, title: "Ada M.", by: "email" }],
      alike: [{ rows: [4, 5], by: "name" }],
    },
    counts: { number_type: 1, agent: 2, record: 1, gift: 3 },
    refused: [{ from: "donations", row: 9, label: "Bob", why: "It has no amount." }],
    columns: [
      { kind: "objects", column: "UDF1", rows: 1, goes: "notes" },
      { kind: "contacts", column: "SPOUSE", rows: 1, goes: "notes" },
      { kind: "contacts", column: "TOTALGIVEN", rows: 1, goes: "left" },
      { kind: "contacts", column: "SSN", rows: 1, goes: "never" },
    ],
    files: [],
  },
};

type Routes = Record<string, Reply | ((s: Sent) => Reply)>;
/** Answers with the `head` length left out of the address, which the files decide. */
function server(routes: Routes = {}, systemAdmin = true, imports: readonly object[] = []) {
  const heads = new Proxy(routes, {
    get: (all, key) =>
      typeof key === "string" ? all[key.replace(/([?&])head=\d+/, "$1head=N")] : undefined,
    has: (all, key) => typeof key === "string" && key.replace(/([?&])head=\d+/, "$1head=N") in all,
  });
  const fixed: Routes = {
    "GET /api/me": [200, { ...me([A1]), systemAdmin }],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    "GET /api/people": [403, { error: "not_permitted" }],
    "GET /api/audit?limit=1": [403, { error: "not_permitted" }],
    "GET /api/pastperfect-imports": [200, { imports }],
  };
  return fakeServer(
    new Proxy(heads, {
      get: (all, key) => (typeof key === "string" ? (fixed[key] ?? all[key]) : undefined),
      has: (all, key) => typeof key === "string" && (key in fixed || key in all),
    }),
  );
}

async function chooseFiles() {
  const input = await screen.findByLabelText<HTMLInputElement>("PastPerfect files");
  await userEvent.upload(input, [
    new File(["x"], "OBJECTS.DBF"),
    new File(["A\n1"], "MYSTERY.csv"),
  ]);
  await userEvent.click(screen.getByRole("button", { name: "Check the files" }));
  await screen.findByRole("heading", { name: "What each file holds" });
}

describe("Move from PastPerfect", () => {
  it("is linked only for system managers", async () => {
    server();
    renderAt(`/sites/${SITE_1}`);
    await openAddMenu();
    expect(await screen.findByRole("menuitem", { name: "Move from PastPerfect" })).toBeTruthy();
    cleanup();
    server({}, false);
    renderAt(`/sites/${SITE_1}`);
    await openAddMenu();
    expect(screen.queryByRole("menuitem", { name: "Move from PastPerfect" })).toBeNull();
  });

  it("checks the files, then brings them in a stage at a time", async () => {
    let calls = 0;
    const sent = server({
      "POST /api/pastperfect-imports/plan?head=N": [200, CHECKED],
      [`POST /api/pastperfect-imports/${ID}/run?stage=records&head=N`]: () => {
        calls++;
        return [200, { made: 2, here: 0, refused: [], done: 2, total: 4, next: 2 }];
      },
      [`POST /api/pastperfect-imports/${ID}/run?stage=records&after=2&head=N`]: [
        200,
        {
          made: 1,
          here: 1,
          refused: [{ from: "objects", row: 3, label: "Bell", why: "No number." }],
          done: 4,
          total: 4,
          files: [{ row: 1, files: ["lantern.jpg"], recordId: RECORD }],
        },
      ],
    });
    const { container } = renderAt(`/sites/${SITE_1}/import-pastperfect`);
    await chooseFiles();
    const made = screen.getByRole("list", { name: "What would be made" });
    expect(
      within(made)
        .getAllByRole("listitem")
        .map((x) => x.textContent),
    ).toEqual(["2 people and organizations", "1 record", "3 gifts"]);
    expect(
      screen.getByText(/its long texts in a file of the same name ending in \.fpt/),
    ).toBeTruthy();
    expect(screen.getByText(/Donations, row 9, Bob: It has no amount\./)).toBeTruthy();
    expect(screen.getByText(/never reads them: SSN \(Contacts\)/)).toBeTruthy();
    expect(screen.getByText(/not brought in: TOTALGIVEN \(Contacts\)/)).toBeTruthy();
    expect(screen.getByText("Rows 4, 5: the same name")).toBeTruthy();
    // Every word of a file is text.
    expect(container.querySelector("img")).toBeNull();
    const rest = screen.getByRole("button", { name: "Bring in the rest" });
    expect(rest.hasAttribute("disabled")).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Bring in the people and records" }));
    expect(await screen.findByText("3 made, 1 already here, 1 not brought in.")).toBeTruthy();
    expect(calls).toBe(1);
    expect(screen.getByText(/Objects, row 3, Bell: No number\./)).toBeTruthy();
    // Then its pictures can be added, and the registers brought in.
    expect(
      await screen.findByRole("heading", { name: "Files named in the spreadsheet" }),
    ).toBeTruthy();
    expect(rest.hasAttribute("disabled")).toBe(false);
    expect(sent.filter((s) => s.path.includes("stage=registers"))).toEqual([]);
  });

  it("waits for another check once a choice changed", async () => {
    server({ "POST /api/pastperfect-imports/plan?head=N": [200, CHECKED] });
    renderAt(`/sites/${SITE_1}/import-pastperfect`);
    await chooseFiles();
    const go = screen.getByRole("button", { name: "Bring in the people and records" });
    expect(go.hasAttribute("disabled")).toBe(false);
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada Madeup/ }));
    expect(go.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByText("Something changed. Check again before bringing anything in."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => {
      expect(go.hasAttribute("disabled")).toBe(false);
    });
  });

  it("undoes an import when asked twice, call after call, and names what stays", async () => {
    let calls = 0;
    server(
      {
        [`POST /api/pastperfect-imports/${ID}/undo`]: () => {
          calls++;
          return calls === 1
            ? [200, { undone: 2, remaining: 1, left: [] }]
            : [
                200,
                {
                  undone: 0,
                  remaining: 0,
                  left: [
                    {
                      thing: "record",
                      key: "objects:1",
                      targetId: RECORD,
                      why: "It was changed since.",
                    },
                  ],
                },
              ];
        },
      },
      true,
      [
        {
          id: ID,
          startedAt: "2026-12-20T10:00:00.000Z",
          undoneAt: null,
          made: 3,
          undone: 0,
          left: 0,
        },
      ],
    );
    renderAt(`/sites/${SITE_1}/import-pastperfect`);
    await userEvent.click(await screen.findByRole("button", { name: "Undo this import" }));
    expect(calls).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "Yes, undo it" }));
    expect(await screen.findByText("2 things undone.")).toBeTruthy();
    expect(screen.getByText(/1 record: It was changed since\./)).toBeTruthy();
    expect(calls).toBe(2);
  });

  it("says who may when the server refuses", async () => {
    fakeServer({
      "GET /api/me": [200, { ...me([A1]), systemAdmin: false }],
      "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
      "GET /api/templates": [200, TEMPLATES_REPLY],
      "GET /api/pastperfect-imports": [403, { error: "not_permitted" }],
    });
    renderAt(`/sites/${SITE_1}/import-pastperfect`);
    expect(await screen.findByText(/Only system managers can move a PastPerfect/)).toBeTruthy();
  });
});

describe("choices changed on the way", () => {
  it("drops an import waiting for the password (S-1843)", async () => {
    const run = `/api/pastperfect-imports/${ID}/run?stage=records`;
    const sent = server({
      "POST /api/pastperfect-imports/plan?head=N": [200, CHECKED],
      [`POST ${run}&head=N`]: [403, { error: "reauthentication_required" }],
    });
    renderAt(`/sites/${SITE_1}/import-pastperfect`);
    await chooseFiles();
    await userEvent.click(screen.getByRole("button", { name: "Bring in the people and records" }));
    expect(await screen.findByLabelText("Your password")).toBeTruthy();
    // Kept apart after all: what waited would have linked them.
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada Madeup/ }));
    expect(screen.queryByLabelText("Your password")).toBeNull();
    expect(sent.filter((s) => s.path.startsWith(run))).toHaveLength(1);
  });

  it("lets a person kept apart be linked again after another check (S-1844)", async () => {
    let checks = 0;
    server({
      "POST /api/pastperfect-imports/plan?head=N": () => {
        checks++;
        // The server matches nobody kept apart.
        return checks === 1
          ? [200, CHECKED]
          : [
              200,
              {
                ...CHECKED,
                plan: { ...CHECKED.plan, people: { ...CHECKED.plan.people, matched: [] } },
              },
            ];
      },
    });
    renderAt(`/sites/${SITE_1}/import-pastperfect`);
    await chooseFiles();
    await userEvent.click(screen.getByRole("checkbox", { name: /Ada Madeup/ }));
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => {
      expect(screen.queryByText(/Something changed\. Check again/)).toBeNull();
    });
    const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /Ada Madeup/ });
    expect(box().checked).toBe(true);
    await userEvent.click(box());
    expect(screen.getByText(/Something changed\. Check again/)).toBeTruthy();
  });
});
