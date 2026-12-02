// @vitest-environment jsdom
// The rights field is a pick list of the accepted statements and licenses.
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldInput } from "./FieldInput";
import type { FieldDefinition } from "./model";

const RIGHTS: FieldDefinition = {
  key: "rights",
  label: "Rights",
  kind: "rights",
  required: true,
  repeatable: false,
  visibility: "public",
  inherited: false,
};

afterEach(cleanup);

describe("the rights field", () => {
  it("offers the statements and licenses, and stores the chosen one's URI", async () => {
    const onChange = vi.fn();
    render(
      <FieldInput
        field={RIGHTS}
        value={{ uri: "", note: "" }}
        onChange={onChange}
        onBlur={() => undefined}
        errors={undefined}
        inherited={undefined}
        siteId="site-1"
        isReadOnly={false}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /Rights statement or license/ }));
    const listbox = await screen.findByRole("listbox");
    expect(within(listbox).getAllByRole("option")).toHaveLength(21);
    await userEvent.click(
      within(listbox).getByRole("option", { name: "Copyright Not Evaluated (CNE)" }),
    );
    expect(onChange).toHaveBeenLastCalledWith({
      uri: "http://rightsstatements.org/vocab/CNE/1.0/",
      note: "",
    });
    expect(screen.queryByRole("textbox", { name: "Link (URI)" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
  });
});
