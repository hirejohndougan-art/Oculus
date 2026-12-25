// @vitest-environment jsdom
// A record's panels as lines (T-204d): the status on the line, a warning kept
// in sight, opened and shut with what was typed kept, never shut when what is
// in it must be seen, whole outside a record's tabs, opened by a link to it;
// and a repeatable field's values as tags.
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmPanel } from "./controls";
import { FieldTags, lineText } from "./FieldLines";
import type { FieldDefinition } from "./model";
import { PanelLines, RecordPanel } from "./RecordPanel";

beforeEach(() => {
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const panel = (props: { warn?: boolean; alwaysOpen?: boolean } = {}) => (
  <RecordPanel titleId="care-x" title="Condition" status="Never checked" {...props}>
    <label>
      Note <input />
    </label>
  </RecordPanel>
);

describe("a panel on a record's tabs", () => {
  it("is one line with its status, and keeps what was typed when shut", async () => {
    render(<PanelLines value>{panel()}</PanelLines>);
    expect(screen.getByRole("region", { name: "Condition" })).toBeTruthy();
    expect(screen.getByText("Never checked")).toBeTruthy();
    expect(screen.queryByLabelText("Note")).toBeNull();
    const open = screen.getByRole("button", { name: "Open Condition" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(open);
    await userEvent.type(screen.getByRole("textbox", { name: "Note" }), "Foxing");
    await userEvent.click(screen.getByRole("button", { name: "Close Condition" }));
    expect(screen.queryByRole("textbox", { name: "Note" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open Condition" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Note" }).value).toBe("Foxing");
  });

  it("opens at the side, holds the Tab key, and gives the focus back when shut", async () => {
    render(<PanelLines value>{panel()}</PanelLines>);
    const open = screen.getByRole("button", { name: "Open Condition" });
    await userEvent.click(open);
    const side = screen.getByRole("dialog", { name: "Condition" });
    expect(document.activeElement).toBe(side);
    const shut = within(side).getByRole("button", { name: "Close Condition" });
    const note = within(side).getByRole("textbox", { name: "Note" });
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(note);
    await userEvent.tab();
    expect(document.activeElement).toBe(shut);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(open);
  });

  it("stays open when a question asked inside it is cancelled with Escape", async () => {
    const cancelled = vi.fn();
    render(
      <PanelLines value>
        <RecordPanel titleId="care-y" title="Care">
          <ConfirmPanel
            isOpen
            title="Remove it?"
            confirmLabel="Remove"
            onConfirm={vi.fn()}
            onCancel={cancelled}
          >
            Sure?
          </ConfirmPanel>
          {panel()}
        </RecordPanel>
      </PanelLines>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open Care" }));
    // A panel inside is whole, not another line.
    expect(screen.queryByRole("button", { name: "Open Condition" })).toBeNull();
    act(() => {
      screen.getByRole("button", { name: "Remove" }).focus();
    });
    await userEvent.keyboard("{Escape}");
    expect(cancelled).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog", { name: "Care" })).toBeTruthy();
  });

  it("is whole elsewhere, and where it must never be shut", () => {
    const first = render(panel());
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    first.unmount();
    render(<PanelLines value>{panel({ alwaysOpen: true })}</PanelLines>);
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens when the address names it", () => {
    window.location.hash = "#care-x";
    render(<PanelLines value>{panel()}</PanelLines>);
    expect(screen.getByRole("textbox", { name: "Note" })).toBeTruthy();
  });
});

describe("a repeatable field's values as tags", () => {
  const field = {
    key: "subjects",
    label: "Subjects",
    kind: "controlled_term",
    required: false,
    repeatable: true,
  } as FieldDefinition;
  const RECORD = "11111111-1111-4111-8111-111111111111";
  const value = [
    { label: "Railroads", uri: "http://id.loc.gov/x", vocabulary: "lcsh" },
    { label: "Depots", uri: "", vocabulary: "" },
  ];

  it("says each by its name, not its address, and takes one off", async () => {
    expect(lineText(field, value)).toBe("Railroads; Depots");
    const changed = vi.fn();
    render(
      <MemoryRouter>
        <FieldTags field={field} value={value} siteId="s" onChange={changed} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText(/id\.loc\.gov/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Take Railroads off Subjects" }));
    expect(changed).toHaveBeenCalledWith([value[1]]);
  });

  it("links one that names a record, and gives a reader nothing to take off", () => {
    const place = { ...field, kind: "place" } as FieldDefinition;
    render(
      <MemoryRouter>
        <FieldTags
          field={place}
          value={[{ label: "Dickinson", uri: "", recordId: RECORD }]}
          siteId="22222222-2222-4222-8222-222222222222"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Dickinson" }).getAttribute("href")).toContain(RECORD);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
