// @vitest-environment jsdom
// "Use on the sign-in screens" on an asset's screen (T-124k2, D-409):
// system managers add the asset with a credit line and take it away; anyone
// else sees no panel. Every record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { SignInPicturePanel } from "./SignInPicturePanel";

const ASSET = "00000000-0000-4000-8000-0000000000a5";
const LIST = "GET /api/organization/sign-in-pictures";
const PATH = `/api/records/${ASSET}/sign-in-picture`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <SignInPicturePanel siteId={SITE_1} recordId={ASSET} />
    </QueryClientProvider>,
  );

describe("SignInPicturePanel", () => {
  it("adds the asset with its credit line, then takes it away", async () => {
    let chosen = false;
    const entry = {
      recordId: ASSET,
      credit: "Invented Studio",
      chosenAt: "2026-12-08T12:00:00.000Z",
      title: "An invented harbour",
    };
    const sent = fakeServer({
      [LIST]: () => [200, { max: 12, pictures: chosen ? [entry] : [] }],
      [`PUT ${PATH}`]: () => {
        chosen = true;
        return [200, { max: 12, pictures: [entry] }];
      },
      [`DELETE ${PATH}`]: () => {
        chosen = false;
        return [200, { max: 12, pictures: [] }];
      },
    });
    show();
    await userEvent.type(
      await screen.findByRole("textbox", { name: /Credit line/ }),
      "Invented Studio",
    );
    await userEvent.click(screen.getByRole("button", { name: "Use on the sign-in screens" }));
    expect(await screen.findByText("Added to the sign-in screens.")).toBeTruthy();
    expect(sent.find((s) => s.method === "PUT")?.body).toEqual({ credit: "Invented Studio" });
    await userEvent.click(
      await screen.findByRole("button", { name: "Take off the sign-in screens" }),
    );
    expect(await screen.findByText("Taken off the sign-in screens.")).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE" && s.path === PATH)).toBe(true);
  });

  it("isn't shown to someone who isn't a system manager", async () => {
    fakeServer({ [LIST]: [403, { error: "not_permitted" }] });
    const { container } = show();
    await waitFor(() => {
      expect(container.innerHTML).toBe("");
    });
  });

  it("says when the twelve places are taken", async () => {
    fakeServer({
      [LIST]: [200, { max: 12, pictures: [] }],
      [`PUT ${PATH}`]: [
        422,
        {
          error: "invalid",
          issues: [{ path: ["recordId"], code: "too_many_pictures", message: "x" }],
        },
      ],
    });
    show();
    await userEvent.type(await screen.findByRole("textbox", { name: /Credit line/ }), "Invented");
    await userEvent.click(screen.getByRole("button", { name: "Use on the sign-in screens" }));
    expect(await screen.findByText(/at most 12 pictures/)).toBeTruthy();
  });

  it("links each picture to its own site, not the one being looked at (S-1532)", async () => {
    const OTHER_SITE = "00000000-0000-4000-8000-0000000000b2";
    const OTHER = "00000000-0000-4000-8000-0000000000a6";
    const base = { credit: "Invented Studio", chosenAt: "2026-12-08T12:00:00.000Z" };
    fakeServer({
      [LIST]: [
        200,
        {
          max: 12,
          pictures: [
            { ...base, recordId: OTHER, title: "Elsewhere", siteId: OTHER_SITE },
            { ...base, recordId: ASSET, title: "On no site", siteId: null },
          ],
        },
      ],
    });
    show();
    expect((await screen.findByRole("link", { name: "Elsewhere" })).getAttribute("href")).toBe(
      `/sites/${OTHER_SITE}/records/${OTHER}`,
    );
    expect(screen.getByText(/On no site/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "On no site" })).toBeNull();
  });
});
