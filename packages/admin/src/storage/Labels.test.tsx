// @vitest-environment jsdom
// Books' spine and pocket labels (T-149d): offered only where the printer
// is asked to offer them; a spine sheet asks for `book: "spine"` and no QR
// code. Every record is invented.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../testing.fixtures";
import { LabelPrinter } from "./Labels";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BOOK = "11111111-1111-4111-8111-111111111111";

describe("LabelPrinter for books", () => {
  it("asks for spine labels when they are chosen", async () => {
    const sent = fakeServer({ "POST /api/storage/labels": [200, {}] });
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }),
    );
    render(<LabelPrinter title="Invented set" locationIds={[]} recordIds={[BOOK]} books />);
    expect(screen.getByRole("checkbox")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Kind of label/ }));
    await userEvent.click(
      await screen.findByRole("option", { name: "Spine labels: the call number, line by line" }),
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Download the label/ }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.body).toEqual({
      labels: { stock: "avery-5160", start: 1, locationIds: [], recordIds: [BOOK], book: "spine" },
    });
  });

  it("offers no book labels elsewhere", () => {
    render(<LabelPrinter title="Invented box" locationIds={[]} recordIds={[BOOK]} />);
    expect(screen.queryByRole("button", { name: /Kind of label/ })).toBeNull();
  });
});
