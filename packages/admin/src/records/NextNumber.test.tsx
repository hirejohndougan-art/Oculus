// @vitest-environment jsdom
// The next ID number filled in (S-3090): whole for a plain series, added to a
// typed start for a built-up one, never over what a person typed.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldInput } from "./FieldInput";
import type { FieldDefinition, FormValue } from "./model";
import { holdsItemNumber, type Numbering } from "./NextNumber";

const api = vi.hoisted(() => vi.fn());
vi.mock("../api", async (original) => ({
  ...(await original<typeof import("../api")>()),
  api,
}));

const FIELD: FieldDefinition = {
  key: "identifier",
  label: "Identifier",
  kind: "text",
  required: false,
  repeatable: true,
  visibility: "public",
  inherited: false,
};

afterEach(() => {
  cleanup();
  api.mockReset();
});

/** Answers as the server does: `whole` with no start, `added` after a typed one. */
function answers(whole: object, added: (start: string) => object = () => ({})) {
  api.mockImplementation((url: string) => {
    const start = new URL(url, "http://x").searchParams.get("start");
    return Promise.resolve(start === null ? whole : added(start));
  });
}

function show(numbering: Numbering | undefined, first: FormValue = [""]) {
  function Form() {
    const [value, setValue] = useState<FormValue>(first);
    return (
      <>
        <FieldInput
          field={FIELD}
          value={value}
          onChange={setValue}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId="site-1"
          isReadOnly={false}
          numbering={numbering}
        />
        <button type="button">Elsewhere</button>
      </>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Form />
    </QueryClientProvider>,
  );
}
const box = () => screen.getAllByRole<HTMLInputElement>("textbox")[0];

describe("the next ID number", () => {
  it("is filled in on a new record, and can be typed over", async () => {
    answers({ value: "LIB-425" });
    show("fill");
    await waitFor(() => {
      expect(box()?.value).toBe("LIB-425");
    });
    expect(screen.getByRole("status").textContent).toMatch(/filled in the next number/);
    await userEvent.clear(box() as HTMLElement);
    await userEvent.type(box() as HTMLElement, "LIB-900");
    expect(box()?.value).toBe("LIB-900");
  });

  it("is added to a start once the person leaves the box", async () => {
    answers({ example: "AB20C75N" }, (start) => ({ value: `${start}2695` }));
    show("fill");
    expect(await screen.findByText(/such as AB20C75N/)).toBeTruthy();
    await userEvent.type(box() as HTMLElement, "AB1C26N");
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    await waitFor(() => {
      expect(box()?.value).toBe("AB1C26N2695");
    });
  });

  it("leaves a whole number and words alone", async () => {
    answers({}, () => ({}));
    show("fill");
    await userEvent.type(box() as HTMLElement, "AB1C26N0007");
    api.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(api).not.toHaveBeenCalled();
    await userEvent.clear(box() as HTMLElement);
    await userEvent.type(box() as HTMLElement, "in the attic");
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(box()?.value).toBe("in the attic");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("waits for its button on a record that is already saved", async () => {
    answers({ value: "LIB-425" });
    show(undefined);
    expect(api).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Fill in the next number" }));
    await waitFor(() => {
      expect(box()?.value).toBe("LIB-425");
    });
    expect(screen.queryByRole("button", { name: "Fill in the next number" })).toBeNull();
  });

  it("says so when there is nothing to go by", async () => {
    answers({});
    show("offer");
    await userEvent.click(screen.getByRole("button", { name: "Fill in the next number" }));
    expect(await screen.findByText(/couldn't work out the next number/)).toBeTruthy();
  });

  it("is offered for the item's own number only", () => {
    expect(holdsItemNumber(FIELD)).toBe(true);
    const mapped = {
      ...FIELD,
      key: "no",
      standards: [{ standard: "dcterms", element: "identifier" }],
    };
    expect(holdsItemNumber(mapped)).toBe(true);
    expect(holdsItemNumber({ ...FIELD, key: "corporate_identifiers" })).toBe(false);
    expect(holdsItemNumber({ ...FIELD, kind: "identifier" })).toBe(false);
  });
});
