// @vitest-environment jsdom
// NAGPRA summaries and inventories (T-171c2): the list by deadline with its
// reminders, starting one, an entry added with its counts, an extension
// decided, and the drafted notice with the institution's name. Every name,
// place and count here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented museum site",
  organizationName: "Invented Museum",
};
const DOC = "d1111111-1111-4111-8111-111111111111";
const EXT = "e1111111-1111-4111-8111-111111111111";
const R1 = "b1111111-1111-4111-8111-111111111111";

const summary = (extra = {}) => ({
  id: DOC,
  siteId: SITE_1,
  kind: "inventory",
  version: 2,
  title: "Invented river survey",
  situation: "acquired",
  situationOn: "2025-01-15",
  description: "",
  location: "Invented County",
  acquisition: "Given in 1971.",
  hazards: "",
  other: "",
  dueOn: "2027-01-15",
  dueSource: "worked_out",
  completedOn: null,
  items: 1,
  extensionsWaiting: 0,
  workedOutDue: "2027-01-15",
  overdue: false,
  noticeDue: null,
  reminder: "within_30_days",
  noticeReminder: null,
  noticeSubmittedOn: null,
  noticeReturnedOn: null,
  noticePublishedOn: null,
  requestsOpen: 0,
  requestDueOn: null,
  requestReminder: null,
  ...extra,
});

const view = (extra = {}) => ({
  ...summary(),
  today: "2026-12-21",
  entries: [
    {
      recordId: R1,
      title: "Invented burial 1",
      category: "human_remains",
      individuals: 1,
      objects: 2,
      determination: "reasonably_identified",
      note: "",
    },
  ],
  totals: { individuals: 1, objects: 2 },
  extensions: [],
  parties: [],
  consultations: [],
  requests: [],
  canChange: true,
  ...extra,
});

function server(extra = {}) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/nagpra/documents": [
      200,
      { today: "2026-12-21", documents: [summary()], canCreateOn: [SITE_1] },
    ],
    [`GET /api/nagpra/documents/${DOC}`]: [200, view()],
    ...extra,
  });
}

describe("NAGPRA summaries and inventories", () => {
  it("lists each by deadline with its reminder", async () => {
    server();
    renderAt("/nagpra/documents");
    await screen.findByRole("link", { name: "Invented river survey" });
    expect(screen.getByText("Due within 30 days, on 2027-01-15.")).toBeTruthy();
    expect(
      screen.getByText(/Inventory · Invented museum site · due 2027-01-15 · 1 entry/),
    ).toBeTruthy();
  });

  it("starts one on the one site allowed, with the clock's day", async () => {
    const sent = server({ "POST /api/nagpra/documents": [201, view()] });
    const user = userEvent.setup();
    renderAt("/nagpra/documents");
    await user.type(
      await screen.findByRole("textbox", { name: /^Title/ }),
      "Invented river survey",
    );
    await user.type(screen.getByRole("textbox", { name: /Day the clock started/ }), "2025-01-15");
    await user.click(screen.getByRole("button", { name: "Start it" }));
    await screen.findByRole("heading", { name: "Invented river survey" });
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/nagpra/documents");
    expect(post?.body).toEqual({
      siteId: SITE_1,
      kind: "inventory",
      document: {
        title: "Invented river survey",
        situation: "acquired",
        situationOn: "2025-01-15",
      },
    });
  });

  it("adds an entry with its counts and determination", async () => {
    const R2 = "b2222222-2222-4222-8222-222222222222";
    const sent = server({ [`PUT /api/nagpra/documents/${DOC}/items/${R2}`]: [200, view()] });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await screen.findByRole("link", { name: "Invented burial 1" });
    expect(screen.getByText("In all: 1 individuals, 2 associated funerary objects.")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Record ID" }), R2);
    await user.type(screen.getByRole("textbox", { name: "Individuals" }), "2");
    await user.type(screen.getByRole("textbox", { name: "Objects" }), "5");
    await user.click(screen.getByRole("button", { name: "Save the entry" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "PUT" && s.path.endsWith(R2))).toBe(true);
    });
    const put = sent.find((s) => s.method === "PUT" && s.path.endsWith(R2));
    expect(put?.body).toEqual({
      item: { objects: 5, note: "", individuals: 2, determination: null },
    });
  });

  it("decides a waiting extension, granted with a new deadline", async () => {
    const waiting = {
      id: EXT,
      requestedOn: "2026-12-01",
      agreedBy: ["Invented Nation"],
      plan: "Finish the count.",
      funding: "",
      dueBefore: "2027-01-15",
      outcome: "requested",
      decidedOn: null,
      newDueOn: null,
    };
    const sent = server({
      [`GET /api/nagpra/documents/${DOC}`]: [200, view({ extensions: [waiting] })],
      [`POST /api/nagpra/documents/${DOC}/extensions/${EXT}/decide`]: [200, view()],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await screen.findByText("Agreed in writing by: Invented Nation");
    await user.type(screen.getByRole("textbox", { name: /Day it was decided/ }), "2026-12-20");
    await user.type(screen.getByRole("textbox", { name: /New deadline/ }), "2027-07-15");
    await user.click(screen.getByRole("button", { name: "Granted" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path.endsWith("/decide"))).toBe(true);
    });
    expect(sent.find((s) => s.path.endsWith("/decide"))?.body).toEqual({
      outcome: "granted",
      decidedOn: "2026-12-20",
      newDueOn: "2027-07-15",
    });
  });

  it("drafts the notice of inventory completion with the museum's name and the determinations", async () => {
    server();
    renderAt(`/nagpra/documents/${DOC}`);
    const draft = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "The draft" });
    expect(draft.value.split("\n")[0]).toBe("Notice of Inventory Completion: Invented Museum");
    expect(draft.value).toContain(
      "- Invented burial 1 (1 individual, 2 associated funerary objects): cultural affiliation is reasonably identified.",
    );
  });

  it("shows a refusal as given, and no forms to someone who may only look", async () => {
    server({ [`GET /api/nagpra/documents/${DOC}`]: [200, view({ canChange: false })] });
    renderAt(`/nagpra/documents/${DOC}`);
    await screen.findByRole("link", { name: "Invented burial 1" });
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save the entry" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Take it off" })).toBeNull();
  });

  it("adds a consulting party and records a consultation with it (T-171d1)", async () => {
    const P1 = "c1111111-1111-4111-8111-111111111111";
    const party = {
      recordId: P1,
      title: "Invented Nation",
      agentType: "organization",
      kind: "indian_tribe",
    };
    const withParty = view({ parties: [party] });
    const sent = server({
      [`PUT /api/nagpra/documents/${DOC}/parties/${P1}`]: [200, withParty],
      [`POST /api/nagpra/documents/${DOC}/consultations`]: [
        201,
        view({
          parties: [party],
          consultations: [
            {
              id: "f1111111-1111-4111-8111-111111111111",
              version: 1,
              heldOn: "2026-12-01",
              method: "certified_mail",
              subject: "Invitation to consult",
              parties: [P1],
              present: "",
              proof: "",
              receivedOn: null,
              responseDays: 24,
              responseDueOn: "2026-12-28",
              responseOverdue: false,
              outcome: "pending",
              notes: "",
              files: [],
            },
          ],
        }),
      ],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await screen.findByText("No consulting parties yet.");
    await user.type(screen.getByRole("textbox", { name: "Authority's record ID" }), P1);
    await user.click(screen.getByRole("button", { name: "Add the party" }));
    await screen.findByRole("link", { name: "Invented Nation" });
    expect(sent.find((s) => s.path.endsWith(`/parties/${P1}`))?.body).toEqual({
      kind: "indian_tribe",
    });
    await user.type(screen.getByRole("textbox", { name: /Day sent or held/ }), "2026-12-01");
    await user.type(
      screen.getByRole("textbox", { name: /What it was about/ }),
      "Invitation to consult",
    );
    // The request form names the parties too (T-171e): this is the consultation's.
    const withWhom = screen.getByRole("group", { name: "With which parties" });
    await user.click(within(withWhom).getByRole("checkbox", { name: "Invented Nation" }));
    await user.type(screen.getByRole("textbox", { name: /Days given for an answer/ }), "24");
    await user.click(screen.getByRole("button", { name: "Record the consultation" }));
    await screen.findByText("Answer due by 2026-12-28.");
    expect(sent.find((s) => s.path.endsWith("/consultations"))?.body).toEqual({
      consultation: {
        heldOn: "2026-12-01",
        method: "email",
        subject: "Invitation to consult",
        parties: [P1],
        present: "",
        proof: "",
        receivedOn: null,
        responseDays: 24,
        notes: "",
      },
    });
  });

  it("lists a consultation's letters to download and takes one off (T-171d2)", async () => {
    const P1 = "c1111111-1111-4111-8111-111111111111";
    const C1 = "f1111111-1111-4111-8111-111111111111";
    const F1 = "e1111111-1111-4111-8111-111111111111";
    const lettered = view({
      parties: [
        { recordId: P1, title: "Invented Nation", agentType: "organization", kind: "indian_tribe" },
      ],
      consultations: [
        {
          id: C1,
          version: 1,
          heldOn: "2026-12-01",
          method: "certified_mail",
          subject: "Invitation to consult",
          parties: [P1],
          present: "",
          proof: "",
          receivedOn: null,
          responseDays: null,
          responseDueOn: null,
          responseOverdue: false,
          outcome: "pending",
          notes: "",
          files: [
            {
              id: F1,
              name: "Invented letter.pdf",
              size: 120,
              mediaType: "application/pdf",
              createdAt: "2026-12-01T10:00:00.000Z",
            },
          ],
        },
      ],
    });
    const files = `/api/nagpra/documents/${DOC}/consultations/${C1}/files`;
    let refuse = true;
    const sent = server({
      [`GET /api/nagpra/documents/${DOC}`]: [200, lettered],
      [`DELETE ${files}/${F1}`]: () =>
        refuse ? [503, { error: "unavailable" }] : [200, { removed: true }],
      [`PUT /api/nagpra/documents/${DOC}/consultations/${C1}`]: [200, lettered],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    const link = await screen.findByRole("link", { name: "Download Invented letter.pdf" });
    expect(link.getAttribute("href")).toBe(`${files}/${F1}/content`);
    expect(screen.getByRole("button", { name: "Add a letter or file" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Take off Invented letter.pdf" }));
    await screen.findByText(/^Invented letter\.pdf wasn't taken off: Oculus is busy/);
    refuse = false;
    await user.click(screen.getByRole("button", { name: "Take off Invented letter.pdf" }));
    await screen.findByText("Took off Invented letter.pdf.");
    expect(sent.some((s) => s.method === "DELETE" && s.path === `${files}/${F1}`)).toBe(true);
    // The day it was received and its proof come back later (S-1775).
    const save = screen.getByRole("button", { name: "Save the outcome" });
    expect(save).toHaveProperty("disabled", true);
    const [received] = screen.getAllByRole("textbox", { name: /^Day received/ });
    const [proof] = screen.getAllByRole("textbox", { name: "Proof of receipt" });
    if (received === undefined || proof === undefined) throw new Error("no receipt fields");
    await user.type(received, "2026-12-05");
    await user.type(proof, "Invented green card");
    await user.click(save);
    await waitFor(() => {
      expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
        expectedVersion: 1,
        consultation: {
          subject: "Invitation to consult",
          receivedOn: "2026-12-05",
          proof: "Invented green card",
          outcome: "pending",
        },
      });
    });
  });

  it("shows the history with who did what, in words (S-1774)", async () => {
    server({
      [`GET /api/nagpra/documents/${DOC}/history`]: [
        200,
        {
          changes: [
            {
              id: EXT,
              at: "2026-12-20T12:00:00.000Z",
              actor: "u",
              actorName: "Ada <b>",
              action: "request_step_taken_back",
            },
          ],
        },
      ],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await user.click(await screen.findByRole("button", { name: "Show the history" }));
    await screen.findByText(/2026-12-20 · Ada <b> · Step of a request taken back/);
  });

  it("keeps what is typed in the details when an entry is saved below them (S-1773)", async () => {
    const sent = server({
      [`PUT /api/nagpra/documents/${DOC}/items/${R1}`]: [200, view({ version: 3 })],
      [`PUT /api/nagpra/documents/${DOC}`]: [200, view({ version: 4 })],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await user.type(
      await screen.findByRole("textbox", { name: /^Description/ }),
      "A long invented description",
    );
    await user.type(screen.getByRole("textbox", { name: "Record ID" }), R1);
    await user.click(screen.getByRole("button", { name: "Save the entry" }));
    await waitFor(() => {
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Record ID" }).value).toBe("");
    });
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Description/ }).value).toBe(
      "A long invented description",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(
        sent.find((s) => s.method === "PUT" && s.path === `/api/nagpra/documents/${DOC}`)?.body,
      ).toMatchObject({
        expectedVersion: 3,
        document: { description: "A long invented description" },
      });
    });
  });

  it("shows an extension's funding and starts the next one empty (S-1774)", async () => {
    const extension = {
      id: EXT,
      requestedOn: "2026-12-01",
      agreedBy: ["Invented Nation"],
      plan: "Invented plan",
      funding: "Invented grant",
      dueBefore: "2027-01-15",
      outcome: "requested",
      decidedOn: null,
      newDueOn: null,
    };
    server({
      [`POST /api/nagpra/documents/${DOC}/extensions`]: [201, view({ extensions: [extension] })],
      [`POST /api/nagpra/documents/${DOC}/extensions/${EXT}/decide`]: [
        200,
        view({ extensions: [{ ...extension, outcome: "denied", decidedOn: "2026-12-10" }] }),
      ],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    const asked = () => screen.findByRole("textbox", { name: /^Day it was asked for/ });
    await user.type(await asked(), "2026-12-01");
    await user.type(screen.getByRole("textbox", { name: "Plan to finish" }), "Invented plan");
    await user.click(screen.getByRole("button", { name: "Record the request" }));
    await screen.findByText("Funding proposal: Invented grant");
    await user.type(screen.getByRole("textbox", { name: /^Day it was decided/ }), "2026-12-10");
    await user.click(screen.getByRole("button", { name: "Denied" }));
    expect(((await asked()) as HTMLInputElement).value).toBe("");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Plan to finish" }).value).toBe(
      "",
    );
  });

  it("says a draft is copied only while it is the text copied (S-1774)", async () => {
    server();
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    await user.click(await screen.findByRole("button", { name: "Copy the draft" }));
    await screen.findByText("Copied.");
    await user.type(screen.getByRole("textbox", { name: /^Contact/ }), "A");
    expect(screen.queryByText("Copied.")).toBeNull();
  });

  describe("repatriation requests (T-171e)", () => {
    const P1 = "f1111111-1111-4111-8111-111111111111";
    const Q1 = "f2222222-2222-4222-8222-222222222222";
    const S1 = "f3333333-3333-4333-8333-333333333333";
    const EX = "f4444444-4444-4444-8444-444444444444";
    const party = {
      recordId: P1,
      title: "Invented Tribe of the River",
      agentType: "organization",
      kind: "indian_tribe",
    };
    const request = (extra = {}) => ({
      id: Q1,
      version: 1,
      receivedOn: "2026-03-02",
      parties: [P1],
      records: [R1],
      support: "",
      sensitive: "",
      notes: "",
      steps: [],
      status: "answer_due",
      countedOn: "2026-03-02",
      due: { step: "answer", earliest: "2026-03-04", latest: "2026-06-01", rule: "10.10(g)" },
      reminder: "overdue",
      allowed: ["answer", "stay", "withdrawn"],
      competing: [],
      open: true,
      ...extra,
    });
    const answered = {
      id: S1,
      kind: "answer",
      outcome: "meets",
      doneOn: "2026-06-02",
      resolvedOn: null,
      text: "",
      lateReason: "Invented delay.",
      exitId: null,
      takenBackAt: null,
      takenBackReason: null,
      late: true,
    };

    it("records one for the entries and parties ticked", async () => {
      const sent = server({
        [`GET /api/nagpra/documents/${DOC}`]: [200, view({ parties: [party] })],
        [`POST /api/nagpra/documents/${DOC}/requests`]: [
          201,
          view({ parties: [party], requests: [request()] }),
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      await user.type(
        await screen.findByRole("textbox", { name: /Day the request was received/ }),
        "2026-03-02",
      );
      const who = screen.getByRole("group", { name: /Who asks/ });
      await user.click(within(who).getByRole("checkbox", { name: "Invented Tribe of the River" }));
      const what = screen.getByRole("group", { name: "What they ask for" });
      await user.click(within(what).getByRole("checkbox", { name: "Invented burial 1" }));
      await user.click(screen.getByRole("button", { name: "Save the request" }));
      await screen.findByText(/Next: Written answer, between 2026-03-04 and 2026-06-01/);
      expect(screen.getByText(/43 CFR 10.10\(g\)/)).toBeTruthy();
      expect(sent.find((s) => s.path.endsWith("/requests"))?.body).toEqual({
        request: {
          receivedOn: "2026-03-02",
          parties: [P1],
          records: [R1],
          support: "",
          sensitive: "",
          notes: "",
        },
      });
    });

    it("records the next step at the version shown, and shows a refusal as given", async () => {
      const sent = server({
        [`GET /api/nagpra/documents/${DOC}`]: [
          200,
          view({ parties: [party], requests: [request()] }),
        ],
        [`POST /api/nagpra/documents/${DOC}/requests/${Q1}/steps`]: [
          422,
          {
            error: "invalid",
            issues: [
              {
                path: ["step", "lateReason"],
                code: "late_reason_needed",
                message: "It was due by 2026-06-01 (43 CFR 10.10(g)): say why it was late.",
              },
            ],
          },
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      await user.type(
        await screen.findByRole("textbox", { name: /Day it was sent or done/ }),
        "2026-06-02",
      );
      await user.click(screen.getByRole("button", { name: "Record this step" }));
      await screen.findByText(/say why it was late/);
      expect(sent.find((s) => s.path.endsWith("/steps"))?.body).toEqual({
        expectedVersion: 1,
        step: {
          kind: "answer",
          outcome: "meets",
          doneOn: "2026-06-02",
          text: "",
          lateReason: "",
        },
      });
    });

    it("lets a record that has left the document be unticked from a request (S-1775)", async () => {
      const GONE = "b2222222-2222-4222-8222-222222222222";
      const sent = server({
        [`GET /api/nagpra/documents/${DOC}`]: [
          200,
          view({ parties: [party], requests: [request({ records: [R1, GONE] })] }),
        ],
        [`PUT /api/nagpra/documents/${DOC}/requests/${Q1}`]: [
          200,
          view({ parties: [party], requests: [request({ version: 2 })] }),
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      await user.click(await screen.findByRole("button", { name: "Change this request" }));
      await user.click(screen.getByRole("checkbox", { name: "A record not shown on this site" }));
      const [save] = screen.getAllByRole("button", { name: "Save the request" });
      if (save === undefined) throw new Error("no form");
      await user.click(save);
      await waitFor(() => {
        expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({
          request: { records: [R1] },
        });
      });
    });

    it("offers the step now due when the notice's days change what may come next (S-1775)", async () => {
      const waiting = request({ status: "waiting_notice", due: null, allowed: ["withdrawn"] });
      const done = { completedOn: "2026-01-05", parties: [party] };
      server({
        [`GET /api/nagpra/documents/${DOC}`]: [200, view({ ...done, requests: [waiting] })],
        [`PUT /api/nagpra/documents/${DOC}/notice`]: [
          200,
          view({ ...done, version: 3, noticePublishedOn: "2026-02-02", requests: [request()] }),
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      const what = () => screen.findByRole("button", { name: /What happened/ });
      expect((await what()).textContent).toContain("Request withdrawn");
      await user.click(screen.getByRole("button", { name: "Save the notice's days" }));
      await screen.findByText(/^Published on 2026-02-02/);
      expect((await what()).textContent).toContain("Written answer");
    });

    it("records the transfer, links its exit, and takes a step back with a reason", async () => {
      const statement = { ...answered, id: S1, kind: "statement", outcome: null };
      const due = request({
        version: 3,
        status: "transfer_due",
        due: null,
        reminder: null,
        allowed: ["transfer"],
        steps: [{ ...answered, id: EX }, statement],
      });
      const moved = request({
        version: 4,
        status: "repatriated",
        due: null,
        reminder: null,
        allowed: [],
        open: false,
        steps: [
          statement,
          { ...statement, id: EX, kind: "transfer", late: false, lateReason: "", exitId: EX },
        ],
      });
      const sent = server({
        [`GET /api/nagpra/documents/${DOC}`]: [200, view({ parties: [party], requests: [due] })],
        [`POST /api/nagpra/documents/${DOC}/requests/${Q1}/transfer`]: [
          201,
          view({ parties: [party], requests: [moved] }),
        ],
        [`POST /api/nagpra/documents/${DOC}/requests/${Q1}/steps/${EX}/take-back`]: [
          200,
          view({ parties: [party], requests: [due] }),
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      await user.type(
        await screen.findByRole("textbox", { name: /Day it was transferred/ }),
        "2026-06-20",
      );
      await user.type(screen.getByRole("textbox", { name: "Exit number" }), "EX-1");
      await user.type(screen.getByRole("textbox", { name: "Authorised by" }), "Invented Director");
      await user.click(screen.getByRole("button", { name: "Record the transfer" }));
      const link = await screen.findByRole("link", { name: "Open the object exit" });
      expect(link.getAttribute("href")).toBe(`/exits/${EX}`);
      expect(sent.find((s) => s.path.endsWith("/transfer"))?.body).toEqual({
        expectedVersion: 3,
        transfer: {
          doneOn: "2026-06-20",
          number: "EX-1",
          authorisedBy: "Invented Director",
          text: "",
        },
      });
      await user.click(screen.getByRole("button", { name: "Take the last step back" }));
      await user.type(
        screen.getByRole("textbox", { name: /Why it is taken back/ }),
        "Invented mistake",
      );
      await user.click(screen.getByRole("button", { name: "Take it back" }));
      await waitFor(() => {
        expect(sent.find((s) => s.path.endsWith("/take-back"))?.body).toEqual({
          expectedVersion: 4,
          reason: "Invented mistake",
        });
      });
    });

    it("keeps the notice of inventory completion's days, and only shows them to someone who may look", async () => {
      const done = { completedOn: "2026-01-05", noticeDue: "2026-07-06" };
      const sent = server({
        [`GET /api/nagpra/documents/${DOC}`]: [200, view(done)],
        [`PUT /api/nagpra/documents/${DOC}/notice`]: [
          200,
          view({
            ...done,
            version: 3,
            noticeDue: null,
            noticeSubmittedOn: "2026-01-12",
            noticePublishedOn: "2026-02-02",
            canChange: false,
          }),
        ],
      });
      const user = userEvent.setup();
      renderAt(`/nagpra/documents/${DOC}`);
      await user.type(
        await screen.findByRole("textbox", { name: /Day the notice was submitted/ }),
        "2026-01-12",
      );
      await user.type(
        screen.getByRole("textbox", { name: /Day it was published in the Federal Register/ }),
        "2026-02-02",
      );
      await user.click(screen.getByRole("button", { name: "Save the notice's days" }));
      await screen.findByText(/^Published on 2026-02-02/);
      expect(sent.find((s) => s.path.endsWith("/notice"))?.body).toEqual({
        expectedVersion: 2,
        notice: { submittedOn: "2026-01-12", returnedOn: null, publishedOn: "2026-02-02" },
      });
      expect(screen.queryByRole("button", { name: "Save the notice's days" })).toBeNull();
    });
  });
});
