// @vitest-environment jsdom
// The Object name field's Nomenclature picker (S-558b, D-588): offered on the
// Spectrum Object name (and fields naming Nomenclature), not elsewhere; a
// search lists terms with their hierarchy; picking one puts its label, URI
// and vocabulary in the field and its category, class and sub-class in the
// record's fields; Enter searches without saving the record; with nothing
// loaded it says how to load the terms. Every term here is invented.
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldInput, offersNomenclature } from "./FieldInput";
import type { FieldDefinition, FormValue } from "./model";
import { fakeServer } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const OBJECT_NAME: FieldDefinition = {
  key: "object_name",
  label: "Object name",
  kind: "controlled_term",
  required: true,
  repeatable: false,
  visibility: "public",
  inherited: false,
};
const JAR = {
  id: 9001,
  uri: "https://nomenclature.info/nom/9001",
  label: "Jar, Invented Water",
  level: "primary",
  category: "Invented Furnishings",
  className: "Invented Household Accessory",
  subClass: null,
};

function show(value: FormValue, onChange = vi.fn(), onFill = vi.fn(), onSubmit = vi.fn()) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <FieldInput
          field={OBJECT_NAME}
          value={value}
          onChange={onChange}
          onFill={onFill}
          onBlur={() => undefined}
          errors={undefined}
          inherited={undefined}
          siteId="site-1"
          isReadOnly={false}
        />
      </form>
    </QueryClientProvider>,
  );
  return { onChange, onFill, onSubmit };
}

describe("the Nomenclature picker", () => {
  it("is offered on the Object name and on fields naming Nomenclature only", () => {
    expect(offersNomenclature(OBJECT_NAME)).toBe(true);
    expect(offersNomenclature({ ...OBJECT_NAME, key: "materials" })).toBe(false);
    expect(offersNomenclature({ ...OBJECT_NAME, key: "x", vocabularies: ["nomenclature"] })).toBe(
      true,
    );
    expect(offersNomenclature({ ...OBJECT_NAME, vocabularies: ["aat"] })).toBe(false);
    expect(offersNomenclature({ ...OBJECT_NAME, kind: "text" })).toBe(false);
  });

  it("searches, and a pick fills the field and the hierarchy fields", async () => {
    const sent = fakeServer({
      "GET /api/nomenclature?q=water+jar": [200, { termCount: 12, loadedAt: null, matches: [JAR] }],
    });
    const user = userEvent.setup();
    const { onChange, onFill, onSubmit } = show({ label: "", uri: "", vocabulary: "" });
    await user.click(
      await screen.findByRole("button", { name: "Find Object name in Nomenclature" }),
    );
    await user.type(screen.getByRole("textbox", { name: "Words in the object name" }), "water jar");
    await user.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
    // The attribution CC BY 4.0 asks for, beside the results.
    expect(await screen.findByText(/CC BY 4\.0/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Use Jar, Invented Water" }));
    expect(sent.map((s) => s.path).filter((p) => p.startsWith("/api/nomenclature"))).toEqual([
      "/api/nomenclature?q=water+jar",
    ]);
    expect(onChange).toHaveBeenCalledWith({
      label: "Jar, Invented Water",
      uri: "https://nomenclature.info/nom/9001",
      vocabulary: "nomenclature",
    });
    expect(onFill).toHaveBeenCalledWith({
      object_category: "Invented Furnishings",
      object_class: "Invented Household Accessory",
      object_sub_class: "",
    });
  });

  it("says how to load the terms when none are", async () => {
    fakeServer({
      "POST /api/nomenclature/match": [
        200,
        { termCount: 0, names: [{ name: "Jar", matches: [] }] },
      ],
    });
    const user = userEvent.setup();
    show({ label: "Jar", uri: "", vocabulary: "" });
    await user.click(
      await screen.findByRole("button", { name: "Find Object name in Nomenclature" }),
    );
    expect(await screen.findByText(/No Nomenclature terms are loaded/)).toBeTruthy();
  });

  it("offers the terms a name already in the field most likely is (S-558c)", async () => {
    const sent = fakeServer({
      "POST /api/nomenclature/match": [
        200,
        {
          termCount: 12,
          names: [{ name: "Jars, water", matches: [{ ...JAR, fit: "same_name" }] }],
        },
      ],
    });
    const user = userEvent.setup();
    const { onChange } = show({ label: "Jars, water", uri: "", vocabulary: "" });
    await user.click(
      await screen.findByRole("button", { name: "Find Object name in Nomenclature" }),
    );
    const likely = await screen.findByRole("list", {
      name: "Nomenclature terms the name in the field most likely is",
    });
    expect(likely.textContent).toContain("Invented Furnishings › Invented Household Accessory");
    expect(sent.find((r) => r.path === "/api/nomenclature/match")?.body).toEqual({
      names: ["Jars, water"],
    });
    await user.click(screen.getByRole("button", { name: "Use Jar, Invented Water" }));
    expect(onChange).toHaveBeenCalledWith({
      label: "Jar, Invented Water",
      uri: "https://nomenclature.info/nom/9001",
      vocabulary: "nomenclature",
    });
  });
});
