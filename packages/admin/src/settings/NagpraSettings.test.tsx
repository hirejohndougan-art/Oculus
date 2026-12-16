// @vitest-environment jsdom
// Settings › NAGPRA tools (T-171b3): a system manager turns them on; anyone
// else is told only a system manager does.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { fakeServer } from "../testing.fixtures";
import { NagpraSettings } from "./NagpraSettings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <NagpraSettings />
    </QueryClientProvider>,
  );
}

describe("NagpraSettings (T-171b3)", () => {
  it("is turned on by a system manager", async () => {
    const sent = fakeServer({
      "GET /api/nagpra/settings": [200, { enabled: false, canChange: true }],
      "PUT /api/nagpra/settings": [200, { enabled: true, canChange: true }],
    });
    const user = userEvent.setup();
    show();
    expect(await screen.findByText("The NAGPRA tools are off.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Turn the NAGPRA tools on" }));
    expect(await screen.findByText("The NAGPRA tools are on.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ enabled: true });
  });

  it("says only a system manager changes it", async () => {
    fakeServer({ "GET /api/nagpra/settings": [200, { enabled: true, canChange: false }] });
    show();
    expect(
      await screen.findByText("Only a system manager turns the NAGPRA tools on or off."),
    ).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
