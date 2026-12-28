// @vitest-environment jsdom
// "Old map over today's" on a scan's screen (T-215): no panel where there are
// no pictures; a refused annotation said in plain words, the pasted text kept;
// saved at the version read; shown to visitors only by its own button; removed
// only once confirmed; nothing to press for someone who may only look. Every
// record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { OldMapPanel } from "./OldMapPanel";

const ASSET = "00000000-0000-4000-8000-0000000000a6";
const FILE = "00000000-0000-4000-8000-0000000000f1";
const LIST = `GET /api/records/${ASSET}/old-maps`;
const PUT = `PUT /api/old-maps/${FILE}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <OldMapPanel siteId={SITE_1} recordId={ASSET} />
    </QueryClientProvider>,
  );
const picture = (over: object = {}) => ({
  fileId: FILE,
  assetId: ASSET,
  assetTitle: "Invented townsite map",
  name: "invented.jpg",
  canEdit: true,
  version: 0,
  ...over,
});
const map = { shown: false, sheets: 1, points: 6, across: 3862, down: 3862, fit: 3 };

describe("OldMapPanel", () => {
  it("isn't there without pictures", async () => {
    const sent = fakeServer({ [LIST]: () => [200, { pictures: [] }] });
    const { container } = show();
    await waitFor(() => {
      expect(sent.some((r) => r.path.endsWith("/old-maps"))).toBe(true);
    });
    expect(container.textContent).toBe("");
  });

  it("says why an annotation is refused and keeps what was pasted", async () => {
    fakeServer({
      [LIST]: () => [200, { pictures: [picture()] }],
      [PUT]: () => [
        422,
        {
          error: "invalid",
          issues: [{ path: ["annotation"], code: "points_in_line", message: "x" }],
        },
      ],
    });
    show();
    const paste = await screen.findByRole("textbox", { name: "Georeference Annotation" });
    await userEvent.type(paste, "pasted");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/The matched points are in one line/)).toBeTruthy();
    expect((paste as HTMLTextAreaElement).value).toBe("pasted");
  });

  it("saves at the version read, and shows it only when asked to", async () => {
    let now = picture();
    const sent = fakeServer({
      [LIST]: () => [200, { pictures: [now] }],
      [PUT]: () => {
        now = picture({ version: now.version + 1, map: { ...map, shown: now.version > 0 } });
        return [200, { picture: now }];
      },
    });
    show();
    await userEvent.type(
      await screen.findByRole("textbox", { name: "Georeference Annotation" }),
      "pasted",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/It covers about 2.4 by 2.4 miles/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show to visitors" }));
    expect(await screen.findByRole("button", { name: "Hide from visitors" })).toBeTruthy();
    expect(sent.filter((r) => r.method === "PUT").map((r) => r.body)).toEqual([
      { annotation: "pasted", expectedVersion: 0 },
      { shown: true, expectedVersion: 1 },
    ]);
  });

  it("removes it only once confirmed", async () => {
    const sent = fakeServer({
      [LIST]: () => [200, { pictures: [picture({ version: 4, map })] }],
      [`DELETE /api/old-maps/${FILE}?version=4`]: () => [200, {}],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Remove the matching" }));
    expect(sent.some((r) => r.method === "DELETE")).toBe(false);
    const confirm = screen.getAllByRole("button", { name: "Remove the matching" }).at(-1);
    if (confirm === undefined) throw new Error("No button.");
    await userEvent.click(confirm);
    expect(await screen.findByText("Removed. The picture is as it was.")).toBeTruthy();
  });

  it("only tells someone who may not change it", async () => {
    fakeServer({
      [LIST]: () => [
        200,
        { pictures: [picture({ version: 1, canEdit: false, map: { ...map, outOfDate: true } })] },
      ],
    });
    show();
    expect(await screen.findByText(/was turned or cropped after/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
