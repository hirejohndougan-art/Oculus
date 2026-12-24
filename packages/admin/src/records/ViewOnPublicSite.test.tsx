// @vitest-environment jsdom
// "View on public site" at the top of a record (S-907c): the record's public
// page in a new tab, with the edit bar's pass when the server gives one and
// plainly when it doesn't; a record no visitor sees says why and opens
// nothing, also when that changed since the screen was opened; unsaved and
// waiting changes are named. Every name and record is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, SITE_2, fakeServer, me, renderAt, type Reply } from "../testing.fixtures";
import { A1, RECORD_ID, TEMPLATES_REPLY, TYPES_REPLY, recordReply } from "./records.fixtures";
import { forgetLists } from "./listMemory";
import { publicPageAddress } from "./ViewOnPublicSite";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const PATH = `/sites/${SITE_1}/records/${RECORD_ID}`;
const API = `/api/records/${RECORD_ID}`;
const PAGE = `https://oculus.example.org/archives/records/${RECORD_ID}`;
const PASS = `https://oculus.example.org/archives/site/editor?pass=abc&to=%2Frecords%2F${RECORD_ID}`;
const VIEW = /^View on public site/;

function open(
  record: ReturnType<typeof recordReply>,
  page: Reply | (() => Reply),
  more: Record<string, Reply> = {},
) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], edit: true, review: true }],
    "GET /api/record-types": [200, TYPES_REPLY],
    "GET /api/templates": [200, TEMPLATES_REPLY],
    [`GET ${API}`]: [200, record],
    [`GET ${API}/public-page`]: page,
    "POST /api/records/check": [200, { issues: [] }],
    ...more,
  });
  const tab = { opener: {} as unknown, location: { replace: vi.fn() }, close: vi.fn() };
  const opened = vi.fn(() => tab as unknown as Window | null);
  vi.stubGlobal("open", opened);
  renderAt(PATH);
  return { sent, tab, opened };
}

describe("View on public site", () => {
  it("opens the record's public page with the edit bar's pass, by mouse and by keyboard", async () => {
    const { sent, tab, opened } = open(recordReply({ state: "published" }), [200, { url: PAGE }], {
      [`POST /api/sites/${SITE_1}/editor-pass`]: [200, { url: PASS }],
    });
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
    expect(button.textContent).toBe("View on public site (opens in a new tab)");
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    await userEvent.click(button);
    await waitFor(() => {
      expect(tab.location.replace).toHaveBeenCalledWith(PASS);
    });
    expect(opened).toHaveBeenCalledWith("", "_blank");
    expect(tab.opener).toBeNull();
    const pass = sent.find((s) => s.path.endsWith("/editor-pass"));
    expect(pass?.body).toEqual({ path: `/records/${RECORD_ID}` });
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    button.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(tab.location.replace).toHaveBeenCalledTimes(2);
    });
  });

  it("asks for the pass on the record's own site", async () => {
    const { sent, tab } = open(
      recordReply({ state: "published", record: { siteId: SITE_2 } }),
      [200, { url: PAGE }],
      { [`POST /api/sites/${SITE_2}/editor-pass`]: [200, { url: PASS }] },
    );
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    await userEvent.click(button);
    await waitFor(() => {
      expect(tab.location.replace).toHaveBeenCalledWith(PASS);
    });
    expect(sent.some((s) => s.path === `/api/sites/${SITE_1}/editor-pass`)).toBe(false);
  });

  it("opens the plain page for someone with no pass, or a link that isn't one", async () => {
    for (const reply of [
      [404, { error: "not_found" }],
      [200, { url: "javascript:alert(1)" }],
    ] as const) {
      const { tab } = open(recordReply({ state: "published" }), [200, { url: PAGE }], {
        [`POST /api/sites/${SITE_1}/editor-pass`]: reply as unknown as Reply,
      });
      const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
      await waitFor(() => {
        expect(button.disabled).toBe(false);
      });
      await userEvent.click(button);
      await waitFor(() => {
        expect(tab.location.replace).toHaveBeenCalledWith(PAGE);
      });
      cleanup();
    }
  });

  it("says why a record can't be viewed, and opens nothing", async () => {
    for (const [state, reason, words] of [
      ["draft", "draft", "Not on the public site: this record is a draft."],
      ["ready_for_review", "ready_for_review", /waiting for review/],
      ["withdrawn", "withdrawn", "Not on the public site: this record is unpublished."],
      ["published", "not_shown", /keep it off the public site/],
      ["published", "no_mapping", /has no Dublin Core mapping/],
      ["published", "no_public_address", "This record's site has no public address yet."],
      ["draft", "no_site", /belongs to no site/],
    ] as const) {
      const { opened } = open(recordReply({ state }), [200, { reason }]);
      const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
      const said = await screen.findByText(words, { selector: "p[id]" });
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-describedby")).toBe(said.id);
      await userEvent.click(button);
      expect(opened).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("asks again at the press: one unpublished meanwhile opens no missing page", async () => {
    let asked = 0;
    const { tab, sent } = open(recordReply({ state: "published" }), () => {
      asked += 1;
      return [200, asked === 1 ? { url: PAGE } : { reason: "withdrawn" }];
    });
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    await userEvent.click(button);
    expect(await screen.findByText(/this record is unpublished/)).toBeTruthy();
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(sent.some((s) => s.path.endsWith("/editor-pass"))).toBe(false);
  });

  it("says the public page is the last published version while changes are unsaved or waiting", async () => {
    open(recordReply({ state: "published" }), [200, { url: PAGE, pendingChange: true }]);
    expect(await screen.findByText(/A change is waiting for approval/)).toBeTruthy();
    expect(screen.queryByText(/without your unsaved changes/)).toBeNull();
    await userEvent.type(await screen.findByLabelText(/^Title/), " again");
    expect(
      await screen.findByText(/shows the last published version, without your unsaved changes/),
    ).toBeTruthy();
  });

  it("says so when the browser opens no tab, or the server can't answer", async () => {
    const { opened } = open(recordReply({ state: "published" }), [200, { url: PAGE }]);
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    opened.mockReturnValueOnce(null);
    await userEvent.click(button);
    expect(await screen.findByText(/didn't open a new tab/)).toBeTruthy();
    cleanup();
    const failing = open(recordReply({ state: "published" }), [503, { error: "busy" }]);
    const again = await screen.findByRole<HTMLButtonElement>("button", { name: VIEW });
    await waitFor(() => {
      expect(again.disabled).toBe(false);
    });
    await userEvent.click(again);
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
    expect(failing.tab.close).toHaveBeenCalled();
    expect(failing.tab.location.replace).not.toHaveBeenCalled();
  });

  it("takes only the record's own page as its address", () => {
    expect(publicPageAddress(PAGE, RECORD_ID)).toBe(PAGE);
    for (const bad of [
      undefined,
      "",
      "javascript:alert(1)",
      `/records/${RECORD_ID}`,
      `${PAGE}?x=1`,
      `${PAGE}#x`,
      `https://user:pw@oculus.example.org/records/${RECORD_ID}`,
      `https://oculus.example.org/records/${SITE_1}`,
    ]) {
      expect(publicPageAddress(bad, RECORD_ID)).toBeUndefined();
    }
  });
});
