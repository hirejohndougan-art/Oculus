// @vitest-environment jsdom
// The files a spreadsheet's rows name (T-116), sent to their records once the
// rows are saved: never a file twice (S-1733), never a scan record left
// without its file, and a try after a lost reply goes on from it. Every name
// and record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setPauseForTests } from "../records/addFile";
import { A1, RECORD_ID, TEMPLATE } from "../records/records.fixtures";
import { SITE_1, fakeServer, me, type Reply, type Sent } from "../testing.fixtures";
import { SheetFiles } from "./SheetFiles";

const SCAN = "44444444-4444-4444-8444-444444444444";
const SCANS = `GET /api/records/${RECORD_ID}/scans`;

/** XMLHttpRequest answering each upload with `answer(n)`: a status, or 0 for no signal. */
function fakeXhr(answer: (n: number) => number = () => 201) {
  const sent: string[] = [];
  class FakeXhr {
    upload = { onprogress: null };
    status = 0;
    responseText = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {
      return undefined;
    }
    send() {
      sent.push(this.url);
      const status = answer(sent.length);
      setTimeout(() => {
        if (status === 0) {
          this.onerror?.();
          return;
        }
        this.status = status;
        this.responseText = JSON.stringify(
          status < 300 ? { created: true } : { error: "version_conflict" },
        );
        this.onload?.();
      }, 0);
    }
    abort() {
      return undefined;
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

beforeEach(() => {
  setPauseForTests(() => Promise.resolve());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show(
  routes: Record<string, Reply | ((s: Sent) => Reply)>,
  options: { existing?: boolean; names?: string[]; size?: number } = {},
) {
  const sent = fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/templates": [
      200,
      {
        templates: [
          {
            key: "t-scan",
            version: 1,
            template: { ...TEMPLATE, key: "t-scan", appliesTo: ["digital_asset"] },
          },
        ],
      },
    ],
    "POST /api/records": [201, { record: { id: SCAN }, version: 1 }],
    [`POST /api/records/${RECORD_ID}/events`]: [201, {}],
    ...routes,
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SheetFiles
        siteId={SITE_1}
        rows={[{ row: 2, recordId: RECORD_ID, files: options.names ?? ["front.jpg"] }]}
        saved
        existing={options.existing ?? true}
        templateKey="t-scan"
      />
    </QueryClientProvider>,
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  await userEvent.upload(
    input,
    new File([new Uint8Array(options.size ?? 10)], "front.jpg", { type: "image/jpeg" }),
  );
  const send = await screen.findByRole("button", { name: /^Add 1 file/ });
  await waitFor(() => {
    expect((send as HTMLButtonElement).disabled).toBe(false);
  });
  await userEvent.click(send);
  return sent;
}
const made = (sent: readonly Sent[]) =>
  sent.filter((s) => s.method === "POST" && s.path === "/api/records").length;

describe("a spreadsheet's files", () => {
  it("adds nothing when it can't be told which files a record has (S-1733)", async () => {
    const uploads = fakeXhr();
    const sent = await show({ [SCANS]: [503, { error: "unavailable" }] });
    expect((await screen.findByRole("alert")).textContent).toContain("front.jpg");
    expect(made(sent)).toBe(0);
    expect(uploads).toEqual([]);
  });

  it("sends a file named twice for one record once (S-1733)", async () => {
    const uploads = fakeXhr();
    const sent = await show(
      { [SCANS]: [200, { scans: [], maxFileBytes: 4096 }] },
      { names: ["front.jpg", "Front.JPG"] },
    );
    await waitFor(() => {
      expect(uploads).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /^Add 1 file/ })).toBeNull();
    });
    expect(made(sent)).toBe(1);
  });

  it("makes no scan record for a file too large for the server, new records included (S-1733)", async () => {
    for (const existing of [true, false]) {
      const uploads = fakeXhr();
      const sent = await show(
        { [SCANS]: [200, { scans: [], maxFileBytes: 1024 }] },
        { existing, size: 2000 },
      );
      expect((await screen.findByRole("alert")).textContent).toContain("larger than this server");
      expect(made(sent)).toBe(0);
      expect(uploads).toEqual([]);
      cleanup();
    }
  });

  it("counts a file that arrived though its reply was lost as done (S-1733)", async () => {
    const uploads = fakeXhr((n) => (n === 1 ? 0 : 412));
    const sent = await show({
      [SCANS]: [200, { scans: [], maxFileBytes: 4096 }],
      [`GET /api/records/${SCAN}/files`]: [200, { files: [{ id: "f" }], maxFileBytes: 4096 }],
    });
    await screen.findByRole("alert");
    await userEvent.click(await screen.findByRole("button", { name: /^Add 1 file/ }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /^Add 1 file/ })).toBeNull();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(uploads).toHaveLength(2);
    expect(made(sent)).toBe(1);
  });
});
