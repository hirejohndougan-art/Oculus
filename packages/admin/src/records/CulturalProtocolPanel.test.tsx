// @vitest-environment jsdom
// A record's "Cultural protocol" panel (T-172d, D-507): an editor puts a
// record under one of its site's protocols, the choice sent as
// `{ protocolId }`; only a publisher takes it off; no panel for someone who
// may do neither, or for a record out of sight. Every record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { CulturalProtocolPanel } from "./CulturalProtocolPanel";

const RECORD = "00000000-0000-4000-8000-0000000000c7";
const PATH = `/api/records/${RECORD}/cultural-protocol`;
const LIST = `/api/sites/${SITE_1}/cultural-protocols`;
const ELDERS = "00000000-0000-4000-8000-0000000000e1";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <CulturalProtocolPanel siteId={SITE_1} recordId={RECORD} />
    </QueryClientProvider>,
  );
}

const protocols = {
  protocols: [
    {
      id: ELDERS,
      name: "Invented elders",
      description: "",
      access: "group",
      groupIds: [],
      season: null,
      recordCount: 0,
    },
  ],
};

const view = (under: boolean, canSet: boolean, canChange: boolean) => ({
  recordId: RECORD,
  protocol: under ? { id: ELDERS, name: "Invented elders", access: "group" } : null,
  setAt: under ? "2026-12-14T12:00:00.000Z" : null,
  canSet,
  canChange,
});

describe("CulturalProtocolPanel", () => {
  it("puts a record under a chosen protocol", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view(false, true, false)],
      [`GET ${LIST}`]: [200, protocols],
      [`PUT ${PATH}`]: [200, view(true, true, false)],
    });
    show();
    expect(await screen.findByText("Not under a cultural protocol.")).toBeTruthy();
    await userEvent.selectOptions(
      await screen.findByRole("combobox", { name: "Protocol" }),
      ELDERS,
    );
    await userEvent.click(screen.getByRole("button", { name: "Put under this protocol" }));
    expect(await screen.findByText("Saved. The public site follows at once.")).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ protocolId: ELDERS });
    await waitFor(() => {
      expect(screen.getByText(/Under "Invented elders"/)).toBeTruthy();
    });
    // An editor who may not publish: no taking it off.
    expect(screen.queryByRole("button", { name: "Take off the protocol" })).toBeNull();
    expect(screen.getAllByText(/Only someone who may publish it/).length).toBeGreaterThan(0);
  });

  it("lets a publisher take it off", async () => {
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view(true, true, true)],
      [`GET ${LIST}`]: [200, protocols],
      [`PUT ${PATH}`]: [200, view(false, true, true)],
    });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Take off the protocol" }));
    expect(await screen.findByText("Not under a cultural protocol.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ protocolId: null });
  });

  it("isn't shown to someone who may do neither, or for a record out of sight", async () => {
    fakeServer({
      [`GET ${PATH}`]: [200, view(false, false, false)],
      [`GET ${LIST}`]: [200, protocols],
    });
    const first = show();
    await waitFor(() => {
      expect(first.container.innerHTML).toBe("");
    });
    cleanup();
    fakeServer({ [`GET ${PATH}`]: [404, { error: "not_found" }], [`GET ${LIST}`]: [404, {}] });
    const second = show();
    await waitFor(() => {
      expect(second.container.innerHTML).toBe("");
    });
  });
});
