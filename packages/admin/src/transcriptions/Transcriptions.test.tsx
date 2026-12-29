// @vitest-environment jsdom
// Sites › Transcriptions (T-140d2) and a record's "Volunteer transcription"
// panel: the sidebar link for the site's managers; waiting pages listed with
// the volunteer's text as text (or rows as a table); approve (public or not)
// with a note, or reject; a screen that says who may review; the panel opens
// a record with columns, closes it, and is hidden from someone who can't
// change a closed record. Every name and text is invented.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { columnsFrom, TranscriptionPanel } from "../records/TranscriptionPanel";
import {
  ORG_A,
  SITE_1,
  fakeServer,
  me,
  renderAt,
  type Reply,
  type Sent,
} from "../testing.fixtures";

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
const LIST = `/api/sites/${SITE_1}/transcriptions`;
const PAGE = `/sites/${SITE_1}/transcriptions`;
const RECORD = "00000000-0000-4000-8000-0000000000d1";

const DIARY = {
  id: "11111111-1111-4111-8111-111111111111",
  recordId: RECORD,
  recordTitle: "Invented diary of 1900",
  fileId: "22222222-2222-4222-8222-222222222222",
  page: 3,
  text: "Dear <Mother>,\nThe storm has passed.",
  volunteerName: "Invented Volunteer",
  volunteerEmail: "volunteer@example.org",
  credit: true,
  receivedAt: "2026-12-14T10:05:00.123Z",
  state: "pending",
  reviewNote: null,
  table: null,
};
const LEDGER = {
  ...DIARY,
  id: "33333333-3333-4333-8333-333333333333",
  recordTitle: "Invented mill ledger",
  page: 1,
  volunteerEmail: null,
  text: "Name\tSum\nInvented Miller\t3",
  table: { columns: ["Name", "Sum"], rows: [["Invented Miller", "3"]] },
};

function server(routes: Record<string, Reply | ((s: Sent) => Reply)>) {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false, design: true }],
    [`GET /api/sites/${SITE_1}/theme`]: [200, { settings: null }],
    ...routes,
  });
}

describe("Transcriptions (T-140d2)", () => {
  it("is linked for the site's managers, and approves a page with a note", async () => {
    let state = "pending";
    const sent = server({
      [`GET ${LIST}?state=pending`]: () => [
        200,
        { transcriptions: state === "pending" ? [DIARY, LEDGER] : [LEDGER] },
      ],
      [`POST /api/transcriptions/${DIARY.id}/approve`]: () => {
        state = "approved";
        return [200, { transcription: { ...DIARY, state: "approved" } }];
      },
    });
    const user = userEvent.setup();
    renderAt(PAGE);
    const nav = await screen.findByRole("navigation", { name: "Public site" });
    expect(await within(nav).findByRole("link", { name: "Transcriptions" })).toBeTruthy();
    const card = await screen.findByRole("listitem", { name: "Invented diary of 1900, page 3" });
    // The volunteer's text as text, markup and line breaks as written.
    const text = within(card).getByText(/Dear <Mother>/);
    expect(text.textContent).toBe("Dear <Mother>,\nThe storm has passed.");
    expect(document.querySelector("mother")).toBeNull();
    expect(within(card).getByText(/volunteer@example\.org/)).toBeTruthy();
    // Rows as a table.
    const ledger = screen.getByRole("listitem", { name: "Invented mill ledger, page 1" });
    expect(within(ledger).getByRole("columnheader", { name: "Sum" })).toBeTruthy();
    expect(within(ledger).getByRole("cell", { name: "Invented Miller" })).toBeTruthy();

    await user.click(within(card).getByRole("checkbox", { name: /Show the text/ }));
    await user.type(within(card).getByRole("textbox", { name: /Note/ }), "Thank you.");
    // As long as the server takes, so a note typed is never refused for its length.
    expect(within(card).getByRole("textbox", { name: /Note/ }).getAttribute("maxlength")).toBe(
      "1000",
    );
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Approved: the page's text is saved.")).toBeTruthy();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toEqual({ public: false, note: "Thank you." });
    expect(
      await screen.findByRole("listitem", { name: "Invented mill ledger, page 1" }),
    ).toBeTruthy();
  });

  it("rejects one, filters by state, and says who may review", async () => {
    const sent = server({
      [`GET ${LIST}?state=pending`]: [200, { transcriptions: [DIARY] }],
      [`GET ${LIST}?state=rejected`]: [200, { transcriptions: [] }],
      [`POST /api/transcriptions/${DIARY.id}/reject`]: [
        200,
        { transcription: { ...DIARY, state: "rejected" } },
      ],
    });
    const user = userEvent.setup();
    renderAt(PAGE);
    const card = await screen.findByRole("listitem", { name: /Invented diary/ });
    await user.click(within(card).getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Rejected.")).toBeTruthy();
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({});
    await user.click(screen.getByRole("button", { name: "Rejected" }));
    expect(await screen.findByText("None here.")).toBeTruthy();
  });

  it("goes on to the older ones waiting (S-1755)", async () => {
    server({
      [`GET ${LIST}?state=pending`]: [200, { transcriptions: [DIARY], next: DIARY.id }],
      [`GET ${LIST}?state=pending&after=${DIARY.id}`]: [
        200,
        { transcriptions: [LEDGER], next: null },
      ],
    });
    renderAt(PAGE);
    await screen.findByRole("listitem", { name: /Invented diary/ });
    await userEvent.click(screen.getByRole("button", { name: "Show more transcriptions" }));
    expect(await screen.findByRole("listitem", { name: /Invented mill ledger/ })).toBeTruthy();
    expect(screen.getByRole("listitem", { name: /Invented diary/ })).toBeTruthy();
  });

  it("says who may review when the list is someone else's", async () => {
    server({ [`GET ${LIST}?state=pending`]: [404, { error: "not_found" }] });
    renderAt(PAGE);
    expect(await screen.findByText(/Only those who may publish on this site/)).toBeTruthy();
  });
});

const SCAN = "00000000-0000-4000-8000-0000000000e2";

describe("The page beside the volunteer's text (T-140d3)", () => {
  it("shows the page image and its current text, read through the scan, and the credits", async () => {
    const onScan = {
      ...DIARY,
      fileRecordId: SCAN,
      fileMediaType: "image/jpeg",
      fileName: "p3.jpg",
    };
    const sent = server({
      [`GET ${LIST}?state=pending`]: [200, { transcriptions: [onScan, LEDGER] }],
      [`GET /api/records/${SCAN}/files/${DIARY.fileId}/text/3`]: [
        200,
        { page: { text: "Dear <Mother>, the storm" } },
      ],
      [`GET /api/sites/${SITE_1}/transcription-credits`]: [
        200,
        { credits: [{ name: "Invented Volunteer", pages: 4 }] },
      ],
    });
    renderAt(PAGE);
    const card = await screen.findByRole("listitem", { name: "Invented diary of 1900, page 3" });
    const image = within(card).getByRole("img", { name: "The page image of p3.jpg" });
    expect(image.getAttribute("src")).toBe(`/api/records/${SCAN}/files/${DIARY.fileId}/view`);
    const now = await within(card).findByText("Dear <Mother>, the storm");
    expect(now.tagName).toBe("P");
    expect(document.querySelector("mother")).toBeNull();
    expect(within(card).getByText("What the volunteer sent")).toBeTruthy();
    // A page with no text yet (the ledger's file text answers 404); a file
    // that isn't an image is a link to open it.
    const ledger = screen.getByRole("listitem", { name: "Invented mill ledger, page 1" });
    expect(await within(ledger).findByText("This page has no text yet.")).toBeTruthy();
    expect(within(ledger).getByRole("link", { name: /to see page 1/ })).toBeTruthy();
    const credits = await screen.findByRole("region", { name: "Credited volunteers" });
    expect(within(credits).getByText("Invented Volunteer: 4 pages")).toBeTruthy();
    expect(sent.some((s) => s.path === `/api/records/${RECORD}/files/${DIARY.fileId}/text/3`)).toBe(
      false,
    );
  });

  it("shows neither on a page already reviewed", async () => {
    server({
      [`GET ${LIST}?state=pending`]: [
        200,
        { transcriptions: [{ ...DIARY, state: "approved", fileRecordId: SCAN }] },
      ],
    });
    renderAt(PAGE);
    const card = await screen.findByRole("listitem", { name: /Invented diary/ });
    expect(within(card).queryByRole("img")).toBeNull();
    expect(within(card).queryByText("Its text now")).toBeNull();
    expect(within(card).getByText(/The storm has passed/)).toBeTruthy();
  });
});

const opening = (open: boolean, canChange: boolean, columns: string[] | null = null) => ({
  recordId: RECORD,
  open,
  siteId: SITE_1,
  pagesNeedingReview: open ? 2 : 0,
  pagesDone: open ? 5 : 0,
  columns,
  canChange,
});

function showPanel() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <TranscriptionPanel siteId={SITE_1} recordId={RECORD} />
    </QueryClientProvider>,
  );
}

describe("TranscriptionPanel (T-140d2)", () => {
  const PATH = `/api/records/${RECORD}/transcription`;

  it("opens a record with columns, then closes it", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, opening(false, true)],
      [`PUT ${PATH}`]: (s) =>
        (s.body as { open: boolean }).open
          ? [200, opening(true, true, ["Name", "Sum"])]
          : [200, opening(false, true)],
    });
    const user = userEvent.setup();
    showPanel();
    expect(await screen.findByText("Not open for transcription.")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: /Columns for rows/ }), "Name\n\n Sum ");
    await user.click(screen.getByRole("button", { name: "Open for transcription" }));
    expect(await screen.findByText(/5 pages done, 2 waiting/)).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      open: true,
      columns: ["Name", "Sum"],
    });
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByText("Not open for transcription.")).toBeTruthy();
    expect(sent.filter((s) => s.method === "PUT")[1]?.body).toEqual({ open: false });
  });

  it("is hidden from someone who can't change a closed record, and read-only when open", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, opening(false, false)] });
    const { container } = showPanel();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container.textContent).toBe("");
    cleanup();
    fakeServer({ [`GET ${PATH}`]: [200, opening(true, false)] });
    showPanel();
    expect(await screen.findByText(/5 pages done/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("reads columns one per line", () => {
    expect(columnsFrom(" \n")).toBeNull();
    expect(columnsFrom("Name\r\n Sum \n\nDate")).toEqual(["Name", "Sum", "Date"]);
  });
});

describe("Erasing a volunteer's address (S-563)", () => {
  it("erases a typed address after a confirmation, and says how many pages", async () => {
    const user = userEvent.setup();
    const sent = server({
      [`GET ${LIST}?state=pending`]: [200, { transcriptions: [DIARY] }],
      [`GET /api/sites/${SITE_1}/transcription-credits`]: [200, { credits: [] }],
      [`POST ${LIST}/erase-email`]: [200, { erased: 2 }],
    });
    renderAt(PAGE);
    await user.click(await screen.findByText("Erase a volunteer's email address"));
    await user.type(
      screen.getByLabelText("The volunteer's email address"),
      "volunteer@example.org",
    );
    await user.click(screen.getByRole("button", { name: "Erase this address" }));
    expect(
      screen.getByText(
        "Erase volunteer@example.org from every page sent to this site? This can't be undone.",
      ),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Yes, erase it" }));
    expect(await screen.findByText("Erased from 2 pages.")).toBeTruthy();
    expect(sent.find((s) => s.path === `${LIST}/erase-email`)?.body).toEqual({
      email: "volunteer@example.org",
    });
  });

  it("says only managers may when the server refuses", async () => {
    const user = userEvent.setup();
    server({
      [`GET ${LIST}?state=pending`]: [200, { transcriptions: [] }],
      [`GET /api/sites/${SITE_1}/transcription-credits`]: [200, { credits: [] }],
      [`POST ${LIST}/erase-email`]: [403, { error: "not_permitted" }],
    });
    renderAt(PAGE);
    await user.click(await screen.findByText("Erase a volunteer's email address"));
    await user.type(screen.getByLabelText("The volunteer's email address"), "x@example.org");
    await user.click(screen.getByRole("button", { name: "Erase this address" }));
    await user.click(screen.getByRole("button", { name: "Yes, erase it" }));
    expect(
      await screen.findByText("Only the site's managers can erase a volunteer's address."),
    ).toBeTruthy();
  });
});
