// @vitest-environment jsdom
// NAGPRA summaries and inventories (T-171c2): the list by deadline with its
// reminders, starting one, an entry added with its counts, an extension
// decided, and the drafted notice with the institution's name. Every name,
// place and count here is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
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
    await user.click(screen.getByRole("checkbox", { name: "Invented Nation" }));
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
    const sent = server({
      [`GET /api/nagpra/documents/${DOC}`]: [200, lettered],
      [`DELETE ${files}/${F1}`]: [200, { removed: true }],
    });
    const user = userEvent.setup();
    renderAt(`/nagpra/documents/${DOC}`);
    const link = await screen.findByRole("link", { name: "Download Invented letter.pdf" });
    expect(link.getAttribute("href")).toBe(`${files}/${F1}/content`);
    expect(screen.getByRole("button", { name: "Add a letter or file" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Take off Invented letter.pdf" }));
    await screen.findByText("Took off Invented letter.pdf.");
    expect(sent.some((s) => s.method === "DELETE" && s.path === `${files}/${F1}`)).toBe(true);
  });
});
