// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CardTable } from "./CardTable";

const table = (rows: readonly string[]) => (
  <CardTable>
    <thead>
      <tr>
        <th scope="col">Box</th>
        <th scope="col">Barcode</th>
        <th scope="col">
          <span className="visually-hidden">Actions</span>
        </th>
      </tr>
    </thead>
    <tbody>
      {rows.map((r) => (
        <tr key={r}>
          <td>{r}</td>
          <td>{`code ${r}`}</td>
          <td>Open</td>
        </tr>
      ))}
      <tr>
        <td colSpan={2}>Two of them</td>
        <td>Close</td>
      </tr>
    </tbody>
  </CardTable>
);

describe("a table that is cards on a phone (S-3650)", () => {
  it("names each cell by its column, rows added later too", () => {
    const view = render(table(["one"]));
    expect(screen.getByText("code one").dataset["column"]).toBe("Barcode");
    expect(screen.getByText("Open").dataset["column"]).toBeUndefined();
    expect(screen.getByText("Two of them").dataset["column"]).toBeUndefined();
    view.rerender(table(["one", "two"]));
    expect(screen.getByText("code two").dataset["column"]).toBe("Barcode");
  });
});
