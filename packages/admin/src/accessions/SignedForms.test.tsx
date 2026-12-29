// @vitest-environment jsdom
// Signed deed forms (T-067f3): the list puts forms waiting for review
// first; one form shows its answers under their questions as text and its
// proof; a review sends only the state and the chosen accession, and says
// whether the signed PDF was filed on it (offering to file it again when it
// wasn't); a form that no longer matches its digest offers no download.
// Every name is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";
import { answerText, answeredSections } from "./signed-forms";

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
const FORM_1 = "00000000-0000-4000-8000-0000000000f1";
const FORM_2 = "00000000-0000-4000-8000-0000000000f2";
const ACC_1 = "00000000-0000-4000-8000-0000000000c1";
const AGENT = "00000000-0000-4000-8000-0000000000d1";
const FILE = "00000000-0000-4000-8000-0000000000a1";

const summary = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  siteId: SITE_1,
  templateId: "00000000-0000-4000-8000-0000000000b1",
  templateVersion: 2,
  signedAt: "2026-11-29T15:04:00.000Z",
  state: "waiting_review",
  accessionId: null,
  donorName: id === FORM_1 ? "<b>Invented</b> Ada" : "Invented Bo",
  ...extra,
});

const TEMPLATE = {
  title: "Invented deed of gift",
  language: "en",
  sections: [
    {
      id: "donor",
      title: "About you",
      blocks: [
        { id: "donor-name", type: "name", label: "Your name" },
        { id: "intro", type: "text", text: "Some wording." },
        {
          id: "restriction",
          type: "singleChoice",
          label: "Restrictions",
          options: [{ id: "none", label: "No restrictions" }],
        },
        { id: "items", type: "itemList", label: "What you are giving" },
        { id: "ownership", type: "agreement", label: "I own these" },
        { id: "donor-signature", type: "signature", label: "Your signature" },
      ],
    },
    {
      id: "office",
      title: "For the office",
      staffOnly: true,
      blocks: [{ id: "received-by", type: "shortAnswer", label: "Received by" }],
    },
  ],
};

const view = (id: string, extra: Record<string, unknown> = {}) => ({
  ...summary(id),
  template: TEMPLATE,
  merged: {},
  answers: {
    "donor-name": "<b>Invented</b> Ada",
    restriction: "none",
    items: [{ description: "Invented letters" }, { description: "Invented photographs" }],
    ownership: true,
    "donor-signature": { kind: "typed", name: "Invented Ada" },
  },
  consentText: "I agree to sign this form electronically.",
  clientAddress: "198.51.100.7",
  userAgent: "Invented browser",
  digest: "a".repeat(64),
  digestMatches: true,
  linked: {},
  ...extra,
});

const REGISTER = {
  accessions: [
    {
      accession: {
        id: ACC_1,
        organizationId: ORG_A,
        number: { type: "accession_number", value: "2026.014" },
        sourceAgent: { recordId: AGENT, label: "Invented family" },
        receivedOn: "2026-11-02",
        method: "gift",
        deedStatus: "missing",
        records: [],
      },
      version: 1,
      createdAt: "2026-11-02T10:00:00.000Z",
      updatedAt: "2026-11-02T10:00:00.000Z",
    },
  ],
  next: null,
};

function server(more: Record<string, Reply | ((s: Sent) => Reply)> = {}): Sent[] {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/accessions": [200, REGISTER],
    "GET /api/identifier-types": [403, { error: "not_permitted" }],
    "GET /api/deed-submissions": [
      200,
      {
        submissions: [summary(FORM_2, { state: "reviewed", accessionId: ACC_1 }), summary(FORM_1)],
      },
    ],
    [`GET /api/deed-submissions/${FORM_1}`]: [200, { submission: view(FORM_1) }],
    ...more,
  });
}

describe("the model", () => {
  it("words each answer and leaves staff-only sections out", () => {
    const sections = answeredSections(view(FORM_1));
    expect(sections.map((s) => s.title)).toEqual(["About you"]);
    expect(sections[0]?.rows).toEqual([
      { label: "Your name", answer: "<b>Invented</b> Ada" },
      { label: "Restrictions", answer: "No restrictions" },
      { label: "What you are giving", answer: "1. Invented letters\n2. Invented photographs" },
      { label: "I own these", answer: "Agreed" },
      { label: "Your signature", answer: "/s/ Invented Ada (typed)" },
    ]);
    expect(answerText({ id: "f", type: "file" }, ["x", "y"])).toBe("2 files");
    expect(answerText({ id: "s", type: "signature" }, { kind: "drawn", strokes: [] })).toBe(
      "Drawn signature (in the PDF)",
    );
    expect(answeredSections({ template: null, answers: {} })).toEqual([]);
  });
});

describe("signed forms (T-067f3)", () => {
  it("are listed with the ones waiting for review first, and linked from the sidebar", async () => {
    server();
    renderAt("/signed-forms");
    expect(await screen.findByRole("heading", { name: "Signed forms" })).toBeTruthy();
    expect(screen.getByText("1 signed form is waiting for review.")).toBeTruthy();
    const [waiting, done] = screen.getAllByRole("table");
    if (waiting === undefined || done === undefined) throw new Error("two tables");
    expect(within(waiting).getByText("<b>Invented</b> Ada")).toBeTruthy();
    expect(within(done).getByText("Invented Bo")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Signed forms" })).toBeTruthy();
  });

  it("show one form's answers and proof, and are reviewed with an accession", async () => {
    const sent = server({
      [`POST /api/deed-submissions/${FORM_1}/review`]: [
        200,
        {
          submission: view(FORM_1, {
            state: "reviewed",
            accessionId: ACC_1,
            filing: { ok: true, fileId: FILE, created: true },
          }),
        },
      ],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    expect(
      await screen.findByText("1. Invented letters\n2. Invented photographs", {
        normalizer: (t) => t,
      }),
    ).toBeTruthy();
    expect(screen.queryByText("Received by")).toBeNull();
    expect(screen.getByText("198.51.100.7")).toBeTruthy();
    const download = screen.getByRole("link", { name: "Download the signed PDF" });
    expect(download.getAttribute("href")).toBe(`/api/deed-submissions/${FORM_1}/pdf`);
    const user = userEvent.setup();
    const button = screen.getByRole("button", { name: "Mark reviewed" });
    expect(
      button.getAttribute("disabled") !== null || button.getAttribute("data-disabled") !== null,
    ).toBe(true);
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "2026.014: Invented family" })).toBeTruthy();
    });
    await user.selectOptions(screen.getByRole("combobox", { name: "Accession" }), ACC_1);
    await user.click(screen.getByRole("button", { name: "Mark reviewed" }));
    expect(
      await screen.findByText("The signed PDF is now kept with the accession.", { exact: false }),
    ).toBeTruthy();
    const review = sent.find((s) => s.method === "POST");
    expect(review?.path).toBe(`/api/deed-submissions/${FORM_1}/review`);
    expect(review?.body).toEqual({ state: "reviewed", accessionId: ACC_1 });
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
  });

  it("say when the PDF wasn't filed, and file it again", async () => {
    const sent = server({
      [`POST /api/deed-submissions/${FORM_1}/review`]: [
        200,
        {
          submission: view(FORM_1, {
            state: "reviewed",
            accessionId: ACC_1,
            filing: { ok: false, code: "quota_exceeded" },
          }),
        },
      ],
      [`POST /api/deed-submissions/${FORM_1}/file`]: [
        201,
        { filing: { fileId: FILE, created: true, accessionId: ACC_1 } },
      ],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    const user = userEvent.setup();
    await waitFor(() => {
      expect(screen.getByRole("option", { name: "2026.014: Invented family" })).toBeTruthy();
    });
    await user.selectOptions(screen.getByRole("combobox", { name: "Accession" }), ACC_1);
    await user.click(screen.getByRole("button", { name: "Mark reviewed" }));
    expect(await screen.findByText(/file space is full/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "File the PDF on the accession" }));
    expect(
      await screen.findByText("The signed PDF is now kept with the accession.", { exact: false }),
    ).toBeTruthy();
    expect(sent.filter((s) => s.method === "POST").map((s) => s.path)).toEqual([
      `/api/deed-submissions/${FORM_1}/review`,
      `/api/deed-submissions/${FORM_1}/file`,
    ]);
  });

  it("start with the accession the donor's link was made for (S-617)", async () => {
    const sent = server({
      [`GET /api/deed-submissions/${FORM_1}`]: [
        200,
        { submission: view(FORM_1, { linkAccessionId: ACC_1 }) },
      ],
      [`POST /api/deed-submissions/${FORM_1}/review`]: [
        200,
        { submission: view(FORM_1, { state: "reviewed", accessionId: ACC_1 }) },
      ],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    expect(await screen.findByText(/the donor's link was made for it/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        state: "reviewed",
        accessionId: ACC_1,
      });
    });
  });

  it("are filed on the link's accession when it is older than those listed (S-1794)", async () => {
    const OLD = "00000000-0000-4000-8000-0000000000c9";
    const old = { ...REGISTER.accessions[0], accession: { ...REGISTER.accessions[0]?.accession } };
    const sent = server({
      "GET /api/accessions": [200, { ...REGISTER, next: ACC_1 }],
      [`GET /api/accessions/${OLD}`]: [
        200,
        {
          ...old,
          accession: {
            ...old.accession,
            id: OLD,
            number: { type: "accession_number", value: "1988.003" },
          },
        },
      ],
      [`GET /api/deed-submissions/${FORM_1}`]: [
        200,
        { submission: view(FORM_1, { linkAccessionId: OLD }) },
      ],
      [`POST /api/deed-submissions/${FORM_1}/review`]: [
        200,
        { submission: view(FORM_1, { state: "reviewed", accessionId: OLD }) },
      ],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    expect(await screen.findByText(/the donor's link was made for it/)).toBeTruthy();
    // Any other older one can be reached too.
    expect(screen.getByRole("button", { name: "Show more accessions" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Mark reviewed" }));
    await waitFor(() => {
      expect(sent.find((s) => s.method === "POST")?.body).toEqual({
        state: "reviewed",
        accessionId: OLD,
      });
    });
  });

  it("are rejected, and a review someone else made first is explained", async () => {
    server({
      [`POST /api/deed-submissions/${FORM_1}/review`]: [409, { error: "already_reviewed" }],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    expect(await screen.findByText(/reviewed this form already/)).toBeTruthy();
  });

  it("offer no download of a record that no longer matches what was signed", async () => {
    server({
      [`GET /api/deed-submissions/${FORM_1}`]: [
        200,
        { submission: view(FORM_1, { digestMatches: false }) },
      ],
    });
    renderAt(`/signed-forms/${FORM_1}`);
    expect(await screen.findByText(/no longer matches what the donor signed/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Download the signed PDF" })).toBeNull();
  });

  it("are refused plainly to someone without the Donor relations role", async () => {
    server({ "GET /api/deed-submissions": [403, { error: "not_permitted" }] });
    renderAt("/signed-forms");
    expect(await screen.findByText(/Only people with the Donor relations role/)).toBeTruthy();
  });
});
