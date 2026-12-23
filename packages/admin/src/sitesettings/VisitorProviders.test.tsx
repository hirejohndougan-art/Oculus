// @vitest-environment jsdom
// Site settings › Google and Microsoft accounts (S-655, D-801): a system
// manager enters the organization's details, typed once and never shown
// again; a site's manager only turns one on or off. Every value is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { VisitorProvidersPanel } from "./VisitorProviders";

const PROVIDERS = `/api/sites/${SITE_1}/visitor-providers`;
const DETAILS = "/api/system/visitor-providers";
const callback = (p: string) => `https://archive.example/site/account/provider/${p}/callback`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = () =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <VisitorProvidersPanel siteId={SITE_1} />
    </QueryClientProvider>,
  );

describe("VisitorProvidersPanel", () => {
  it("lets a system manager enter the details, then the site turn it on", async () => {
    const state = { ready: false, on: false };
    const list = () => ({
      canEdit: true,
      providers: [
        { provider: "google", ready: false, on: false, callback: callback("google") },
        {
          provider: "microsoft",
          ...state,
          callback: callback("microsoft"),
          ...(state.ready
            ? { details: { clientId: "invented-client", secretHint: "QRST", version: 1 } }
            : {}),
        },
      ],
    });
    const sent = fakeServer({
      [`GET ${PROVIDERS}`]: () => [200, list()],
      [`PUT ${DETAILS}/microsoft`]: () => {
        state.ready = true;
        return [200, null];
      },
      [`PUT ${PROVIDERS}/microsoft`]: () => {
        state.on = true;
        return [200, list()];
      },
    });
    show();
    expect(await screen.findByText(/^Microsoft: not set up/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on Microsoft" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Enter the details for Microsoft" }));
    // What John types into Microsoft's own page, and what it must send back.
    expect(screen.getByText(new RegExp(callback("microsoft")))).toBeTruthy();
    expect(screen.getByText(/xms_edov/)).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: /^Client ID/ }), "invented-client");
    await userEvent.type(
      screen.getByRole("textbox", { name: /^Client secret/ }),
      "an-invented-secret-QRST",
    );
    await userEvent.click(screen.getByRole("button", { name: "Save the details" }));
    expect(await screen.findByText("Microsoft: off.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({
      clientId: "invented-client",
      clientSecret: "an-invented-secret-QRST",
      version: 0,
    });
    await userEvent.click(screen.getByRole("button", { name: "Turn on Microsoft" }));
    expect(await screen.findByText("Microsoft: visitors can sign in with it.")).toBeTruthy();
    // The secret isn't shown again, only how it ends.
    await userEvent.click(screen.getByRole("button", { name: "Change the details for Microsoft" }));
    expect(screen.getByText(/ends in QRST/)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("an-invented-secret");
  });

  it("asks before removing the details, and gives a site's manager only the switch", async () => {
    let canEdit = true;
    const sent = fakeServer({
      [`GET ${PROVIDERS}`]: () => [
        200,
        {
          canEdit,
          providers: [{ provider: "google", ready: true, on: true, callback: null }],
        },
      ],
      [`DELETE ${DETAILS}/google`]: [200, null],
    });
    show();
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove the details for Google" }),
    );
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: /^Remove Google for every site/ }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "DELETE")).toBe(true);
    });
    cleanup();
    canEdit = false;
    show();
    expect(await screen.findByRole("button", { name: "Turn off Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /details/ })).toBeNull();
  });
});
