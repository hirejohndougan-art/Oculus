// @vitest-environment jsdom
// "Picture size and watermark" (T-158b2, D-436): what applies said in
// words, a cap and a watermark sent as the server takes them, and read-only
// for someone who may not change them. Every record is invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../App";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { ImageRightsPanel, appliesText } from "./ImageRightsPanel";

const RECORD = "00000000-0000-4000-8000-0000000000c7";
const PATH = `/api/records/${RECORD}/image-rights`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <ImageRightsPanel siteId={SITE_1} target={{ recordId: RECORD }} />
    </QueryClientProvider>,
  );
}

const view = (canChange: boolean, applies: unknown = {}) => ({
  target: "record",
  id: RECORD,
  largestSide: null,
  watermark: null,
  setAt: null,
  applies,
  canChange,
});

describe("ImageRightsPanel", () => {
  it("says what applies, and sends a cap and a watermark", async () => {
    const user = userEvent.setup();
    const sent = fakeServer({
      [`GET ${PATH}`]: [200, view(true, { largestSide: 2000 })],
      [`PUT ${PATH}`]: [200, view(true)],
    });
    show();
    expect(
      await screen.findByText(
        "Applies here now: at most 2,000 pixels on the longer side; no watermark.",
      ),
    ).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Size the public sees"), "cap");
    const side = screen.getByLabelText(/Longer side/);
    await user.clear(side);
    await user.type(side, "1200");
    await user.selectOptions(screen.getByLabelText("Watermark"), "name");
    await user.selectOptions(screen.getByLabelText("Where"), "center");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved\. The public sees the pictures/)).toBeTruthy();
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({
      largestSide: 1200,
      watermark: { kind: "name", position: "center", opacity: 40 },
    });
  });

  it("is read-only for someone who may not change it", async () => {
    fakeServer({ [`GET ${PATH}`]: [200, view(false)] });
    show();
    expect(await screen.findByText(/takes the right to publish/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>("Size the public sees").disabled).toBe(true);
  });

  it("keeps what was chosen, and says why, when saving and reading again both fail (S-1731)", async () => {
    let up = true;
    fakeServer({
      [`GET ${PATH}`]: () => (up ? [200, view(true)] : [401, { error: "unauthenticated" }]),
      [`PUT ${PATH}`]: () => {
        up = false;
        return [401, { error: "unauthenticated" }];
      },
    });
    show();
    await userEvent.selectOptions(await screen.findByLabelText("Watermark"), "logo");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/sign-in has ended/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("Watermark").value).toBe("logo");
  });

  it("names a watermark in words", () => {
    expect(appliesText({ watermark: { kind: "logo", position: "top_left", opacity: 25 } })).toBe(
      "Applies here now: full size; the organization's logo at the top left, 25% strong.",
    );
  });
});
