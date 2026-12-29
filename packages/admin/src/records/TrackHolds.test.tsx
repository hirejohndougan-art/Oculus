// @vitest-environment jsdom
// Caption changes of a public recording waiting for approval (S-523): the
// queue lists this site's as text, shows the proposed words on request, and
// approves, rejects or takes one back; someone who may not decide is told
// who does; the player says when a change was held. Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../api";
import { SITE_1 } from "../testing.fixtures";
import { RECORD_ID } from "./records.fixtures";
import RecordingPlayer from "./RecordingPlayer";
import { TrackHoldQueue, type TrackHoldEntry } from "./TrackHolds";

const FILE = "44444444-4444-4444-8444-444444444444";
const HOLD: TrackHoldEntry = {
  id: "7f0c4c55-6a62-4b6f-9f5e-1d2a3b4c5d6e",
  recordId: RECORD_ID,
  recordTitle: "An invented interview <img src=x onerror=alert(1)>",
  siteId: SITE_1,
  fileId: FILE,
  fileName: "interview <b>.mp3",
  change: "add",
  kind: "captions",
  language: "en",
  label: "English <i>",
  cueCount: 1,
  proposedAt: "2026-12-20T09:00:00.000Z",
  own: false,
  mayDecide: true,
};
const NAME = "captions “English <i>” (en)";
const VTT = "WEBVTT\n\n00:01:23.000 --> 00:01:25.000\nBorn &lt;img src=y&gt; on the bayou.\n";
const TITLE = "Caption changes waiting for approval";

type Answer = [number, unknown];
function server(routes: Record<string, Answer | (() => Answer)>) {
  const sent: { method: string; path: string; site: string | null }[] = [];
  setCsrfToken("c".repeat(43));
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      sent.push({ method, path, site: new Headers(init.headers).get("x-oculus-site") });
      if (path.endsWith("/vtt")) return Promise.resolve(new Response(VTT));
      const route = routes[`${method} ${path}`] ?? [404, { error: "not_found" }];
      const [status, value] = typeof route === "function" ? route() : route;
      return Promise.resolve(
        new Response(status === 204 ? null : JSON.stringify(value), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return sent;
}

function show(element: React.ReactElement) {
  const router = createMemoryRouter([{ path: "/", element }]);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("caption changes on the review queue (S-523)", () => {
  it("lists this site's as text, shows the proposed words, and approves one", async () => {
    let decided = false;
    const sent = server({
      "GET /api/track-holds": () => [
        200,
        {
          holds: decided ? [] : [HOLD, { ...HOLD, id: "other", siteId: "elsewhere" }],
          next: null,
        },
      ],
      [`POST /api/track-holds/${HOLD.id}/approve`]: () => {
        decided = true;
        return [200, { hold: {} }];
      },
    });
    const { container } = show(<TrackHoldQueue siteId={SITE_1} />);
    const section = await screen.findByRole("region", { name: TITLE });
    expect(within(section).getByRole("link", { name: HOLD.recordTitle }).getAttribute("href")).toBe(
      `/sites/${SITE_1}/records/${RECORD_ID}`,
    );
    expect(within(section).getAllByRole("listitem")).toHaveLength(1);
    expect(
      within(section).getByText(
        /^Add captions “English <i>” \(en\) to interview <b>\.mp3\. Asked /,
      ),
    ).toBeTruthy();
    await userEvent.click(within(section).getByRole("button", { name: "Show the proposed words" }));
    expect(await within(section).findByText("1:23 Born <img src=y> on the bayou.")).toBeTruthy();
    expect(container.querySelector("img, b, i")).toBeNull();
    // Not the asker's own: nothing to take back.
    expect(within(section).queryByRole("button", { name: `Take back ${NAME}` })).toBeNull();
    await userEvent.click(within(section).getByRole("button", { name: `Approve ${NAME}` }));
    await waitFor(() => {
      expect(within(section).getByRole("status").textContent).toBe(
        `Approved: ${NAME}. The public site shows the change now.`,
      );
    });
    expect(document.activeElement).toBe(within(section).getByRole("heading", { name: TITLE }));
    const post = sent.find((s) => s.method === "POST");
    expect([post?.path, post?.site]).toEqual([`/api/track-holds/${HOLD.id}/approve`, SITE_1]);
    await waitFor(() => {
      expect(within(section).queryByRole("listitem")).toBeNull();
    });
  });

  it("offers only taking back to whoever asked and may not publish, and has no section with nothing waiting", async () => {
    server({
      "GET /api/track-holds": [
        200,
        { holds: [{ ...HOLD, change: "remove", own: true, mayDecide: false }], next: HOLD.id },
      ],
    });
    show(<TrackHoldQueue siteId={SITE_1} />);
    const section = await screen.findByRole("region", { name: TITLE });
    expect(within(section).getByText(/^Remove captions/)).toBeTruthy();
    expect(
      within(section)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual([`Take back ${NAME}`]);
    expect(within(section).getByText(/Someone who may publish this record/)).toBeTruthy();
    expect(within(section).getByText(/More changes are waiting/)).toBeTruthy();
    cleanup();
    const sent = server({ "GET /api/track-holds": [200, { holds: [], next: null }] });
    show(<TrackHoldQueue siteId={SITE_1} />);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(screen.queryByRole("region", { name: TITLE })).toBeNull();
  });

  it("finds this site's behind a page of other sites' (S-1777)", async () => {
    server({
      "GET /api/track-holds": [
        200,
        { holds: [{ ...HOLD, id: "other", siteId: "elsewhere" }], next: "other" },
      ],
      "GET /api/track-holds?after=other": [200, { holds: [HOLD], next: null }],
    });
    show(<TrackHoldQueue siteId={SITE_1} />);
    const section = await screen.findByRole("region", { name: TITLE });
    expect(within(section).getByRole("link", { name: HOLD.recordTitle })).toBeTruthy();
  });

  it("says when someone else decided first", async () => {
    server({
      "GET /api/track-holds": [200, { holds: [HOLD], next: null }],
      [`POST /api/track-holds/${HOLD.id}/reject`]: [409, { error: "not_pending" }],
    });
    show(<TrackHoldQueue siteId={SITE_1} />);
    await userEvent.click(await screen.findByRole("button", { name: `Reject ${NAME}` }));
    expect((await screen.findByRole("alert")).textContent).toContain("This is no longer waiting");
  });
});

describe("a held caption change in the player (S-523)", () => {
  it("says a new track and a removal are waiting, and lists them beside the tracks", async () => {
    const tracks = `/api/records/${RECORD_ID}/files/${FILE}/tracks`;
    const track = { id: "t1", kind: "captions", language: "fr", label: "French", cueCount: 1 };
    let holds: TrackHoldEntry[] = [];
    server({
      [`GET ${tracks}`]: [200, { tracks: [track] }],
      [`GET /api/track-holds?file=${FILE}`]: () => [200, { holds, next: null }],
      [`POST ${tracks}`]: () => {
        holds = [{ ...HOLD, own: true, mayDecide: false }];
        return [202, { held: { id: HOLD.id } }];
      },
      [`DELETE ${tracks}/t1`]: [202, { held: { id: "h2" } }],
    });
    show(
      <RecordingPlayer
        recordId={RECORD_ID}
        file={{
          id: FILE,
          name: "interview.mp3",
          size: 10,
          mediaType: "audio/mpeg",
          createdAt: "2026-12-01T00:00:00.000Z",
        }}
        canChange
        onClose={() => undefined}
      />,
    );
    await screen.findByText("Captions: French (fr), 1 line");
    expect(screen.queryByRole("region", { name: TITLE })).toBeNull();
    await userEvent.type(screen.getByLabelText("Or type or paste them"), "WEBVTT");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText(/^English is waiting for approval\./)).toBeTruthy();
    const waiting = await screen.findByRole("region", { name: TITLE });
    expect(within(waiting).getByRole("button", { name: `Take back ${NAME}` })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove French" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove it" }));
    expect(await screen.findByText(/^Removing French is waiting for approval\./)).toBeTruthy();
    // The track itself is still there.
    expect(screen.getByText("Captions: French (fr), 1 line")).toBeTruthy();
  });
});
