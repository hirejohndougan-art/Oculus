// @vitest-environment jsdom
// "Hide from the public" on an asset's screen (T-132b, D-403): the switch
// as the server allows it, hiding sent as `{ hidden: true }`, showing again
// only for someone who may publish, and no panel for someone who may do
// neither. Every record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { describeCall } from "../assistant/ClaudePanel";
import { HiddenAssetPanel } from "./HiddenAssetPanel";

const ASSET = "00000000-0000-4000-8000-0000000000a5";
const PATH = `/api/records/${ASSET}/hidden`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <HiddenAssetPanel siteId={SITE_1} recordId={ASSET} />
    </QueryClientProvider>,
  );
}

const view = (hidden: boolean, canShow: boolean, canHide = true) => ({
  recordId: ASSET,
  hidden,
  hiddenAt: hidden ? "2026-12-08T12:00:00.000Z" : null,
  canHide,
  canShow,
});

describe("HiddenAssetPanel", () => {
  it("hides an asset with one tick", async () => {
    let hidden = false;
    const sent = fakeServer({
      [`GET ${PATH}`]: () => [200, view(hidden, true)],
      [`PUT ${PATH}`]: () => {
        hidden = true;
        return [200, view(true, true)];
      },
    });
    show();
    const box = await screen.findByRole("checkbox", { name: "Hide from the public" });
    expect((box as HTMLInputElement).checked).toBe(false);
    await userEvent.click(box);
    expect(await screen.findByText(/Hidden from the public\. Its files/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ hidden: true });
    expect(put?.headers["x-oculus-site"] ?? put?.headers["X-Oculus-Site"]).toBe(SITE_1);
    await waitFor(() => {
      expect(
        screen.getByRole<HTMLInputElement>("checkbox", { name: "Hide from the public" }).checked,
      ).toBe(true);
    });
  });

  it("can't be unticked by someone who may only hide, and says why", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view(true, false)] });
    show();
    const box = await screen.findByRole("checkbox", { name: "Hide from the public" });
    expect((box as HTMLInputElement).checked).toBe(true);
    expect((box as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Only someone who may publish it/)).toBeTruthy();
  });

  it("says a refusal in words", async () => {
    fakeServer({
      [`GET ${PATH}`]: [200, view(false, true)],
      [`PUT ${PATH}`]: [
        403,
        { error: "not_permitted", issues: [{ path: [], code: "not_permitted", message: "x" }] },
      ],
    });
    show();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Hide from the public" }));
    expect(await screen.findByText("You don't have permission to do this.")).toBeTruthy();
  });

  it("isn't shown to someone who may neither hide nor show it", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view(false, false, false)] });
    const { container } = show();
    await waitFor(() => {
      expect(container.innerHTML).toBe("");
    });
  });

  it("isn't shown for an asset out of sight", async () => {
    fakeServer({ [`GET ${PATH}`]: [404, { error: "not_found" }] });
    const { container } = show();
    await waitFor(() => {
      expect(container.innerHTML).toBe("");
    });
  });
});

describe("Claude's proposal to hide or show an asset (T-132b)", () => {
  it("says which way it goes", () => {
    const call = (hidden: boolean) =>
      describeCall({
        toolUseId: "x",
        tool: "update_record",
        kind: "risky",
        input: { recordId: ASSET, hidden },
      });
    expect(call(true)).toContain("hide its files from the public");
    expect(call(false)).toContain("show its files to the public again");
  });
});
