// @vitest-environment jsdom
// Enter while a name is built from its parts takes the name (S-1969): it used
// to save the record around it, without the name.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { NameComposer } from "./NameComposer";

afterEach(cleanup);

it("takes the name on Enter and never saves the record around it", async () => {
  const saved = vi.fn();
  const used = vi.fn();
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        saved();
      }}
    >
      <NameComposer agentType="person" onUse={used} />
      <button type="submit">Save</button>
    </form>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Build the name from its parts" }));
  await userEvent.type(screen.getByLabelText(/^Forenames/), "Ada{Enter}");
  expect(used).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText(/^Surname/), "Invented{Enter}");
  expect(used).toHaveBeenCalledWith("Invented, Ada");
  expect(saved).not.toHaveBeenCalled();
});
