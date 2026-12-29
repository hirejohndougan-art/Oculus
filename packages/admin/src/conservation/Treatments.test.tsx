// @vitest-environment jsdom
// A record's treatments (S-1989): cancelling one, which can't be undone,
// asks first; its history, open while something is saved, has the new save.
// Everything is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import { RecordTreatments } from "./Conservation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REC = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const ME = "44444444-4444-4444-8444-444444444444";
const view = (version: number, status: string) => ({
  treatment: {
    id: ID,
    recordId: REC,
    status,
    proposedOn: "2026-12-01",
    proposedBy: ME,
    proposal: "Clean it",
  },
  version,
  costHidden: false,
  savedBy: ME,
  savedAt: "2026-12-01T12:00:00.000Z",
});

describe("cancelling a treatment", () => {
  it("asks first, and adds the save to an open history", async () => {
    let cancelled = false;
    const now = () => (cancelled ? view(2, "cancelled") : view(1, "proposed"));
    const sent = fakeServer({
      [`GET /api/records/${REC}/treatments`]: () => [200, { treatments: [now()] }],
      [`GET /api/treatments/${ID}/history`]: () => [
        200,
        { versions: cancelled ? [view(1, "proposed"), now()] : [now()] },
      ],
      [`PUT /api/treatments/${ID}`]: () => {
        cancelled = true;
        return [200, now()];
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <RecordTreatments recordId={REC} canEdit canPublish userId={ME} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Show its history" }));
    const history = await screen.findByRole("list", { name: "Show its history" });
    expect(history.querySelectorAll("li")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel this treatment" }));
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cancel this treatment" }));
    const [, sure] = screen.getAllByRole("button", { name: "Cancel this treatment" });
    if (sure === undefined) throw new Error("not asked");
    await userEvent.click(sure);
    await waitFor(() => {
      expect(
        screen.getByRole("list", { name: "Show its history" }).querySelectorAll("li"),
      ).toHaveLength(2);
    });
  });
});
