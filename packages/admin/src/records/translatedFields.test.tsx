// @vitest-environment jsdom
// A field with a value per language in the admin (S-468, D-792): the record
// form asks for each translation right under its original and says what it
// is, a rule that hides the original hides it too, and the template form
// sends what follows the original. Every record here is invented.
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hiddenFields, newOrganizationId, validateTemplate } from "@oculus/core";
import { withTranslations } from "../languageNames";
import { templateDraft, templateFromDraft } from "../settings/templateForm";
import { SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { forgetLists } from "./listMemory";
import type { FieldDefinition, FieldTemplate } from "./model";
import { A1, RECORD_ID, TEMPLATE, TYPES_REPLY, recordReply } from "./records.fixtures";
import { hiddenKeys } from "./smartFields";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetLists();
});

const plain = (
  key: string,
  label: string,
  extra: Partial<FieldDefinition> = {},
): FieldDefinition => ({
  key,
  label,
  kind: "text",
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});
const inSpanish = (field: string) => ({ translationOf: { field, language: "es" } });
const TRANSLATED: FieldTemplate = {
  ...TEMPLATE,
  fields: [
    ...TEMPLATE.fields,
    plain("maker", "Maker"),
    plain("place", "Place made", { showWhen: { field: "maker", test: "filled" } }),
    plain("place_es", "Place made (Spanish)", inSpanish("place")),
    plain("maker_es", "Maker (Spanish)", { ...inSpanish("maker"), help: "As signed." }),
    plain("title_es", "Title (Spanish)", inSpanish("@title")),
  ],
};

describe("fields that translate another (S-468)", () => {
  it("come right after their originals, the title's first", () => {
    const keys = withTranslations(TRANSLATED.fields).map((f) => f.key);
    expect(keys.slice(-4)).toEqual(["maker", "maker_es", "place", "place_es"]);
    expect(keys[0]).toBe("title_es");
    expect(keys).toHaveLength(TRANSLATED.fields.length);
    // On a simpler form without its original, one stays where it was.
    const some = TRANSLATED.fields.filter((f) => ["place", "maker_es"].includes(f.key));
    expect(withTranslations(some)).toEqual(some);
    expect(withTranslations(TEMPLATE.fields)).toBe(TEMPLATE.fields);
  });

  it("hide with their originals, as core has it", () => {
    const core = validateTemplate({ ...TRANSLATED, organizationId: newOrganizationId() });
    if (!core.ok) throw new Error(JSON.stringify(core.issues));
    for (const values of [{}, { maker: "Ada" }]) {
      expect([...hiddenKeys(TRANSLATED, values)]).toEqual([...hiddenFields(core.value, values)]);
    }
    expect([...hiddenKeys(TRANSLATED, {})]).toEqual(["place", "place_es"]);
  });

  it("are sent with their originals' kind, audience and passing down", () => {
    const draft = templateDraft({
      key: "t",
      label: "T",
      appliesTo: ["object"],
      fields: [
        plain("about", "About", { kind: "long_text", visibility: "staff", inherited: true }),
        plain("about_es", "About (Spanish)", { ...inSpanish("about"), required: true }),
      ],
    });
    const back = templateFromDraft(draft).fields as Record<string, unknown>[];
    expect(back[1]).toEqual({
      key: "about_es",
      label: "About (Spanish)",
      kind: "long_text",
      required: false,
      repeatable: false,
      visibility: "staff",
      inherited: true,
      translationOf: { field: "about", language: "es" },
    });
    expect(back[0]).not.toHaveProperty("translationOf");
  });

  it("are asked for in the record's form under their originals, saying what they are", async () => {
    const API = `/api/records/${RECORD_ID}`;
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/working-site": [200, { createKinds: ["object"], review: true }],
      "GET /api/record-types": [200, TYPES_REPLY],
      "GET /api/templates": [
        200,
        { templates: [{ key: "t-object", version: 1, template: TRANSLATED }] },
      ],
      "GET /api/records?limit=25": [200, { records: [], next: null }],
      [`GET ${API}`]: [
        200,
        recordReply({
          record: { fields: { place_es: "Tejas", title_es: "Un farol", maker_es: "Ada" } },
        }),
      ],
      [`GET ${API}/shares`]: [200, { shares: [] }],
    });
    renderAt(`/sites/${SITE_1}/records/${RECORD_ID}`);
    const title = await screen.findByLabelText<HTMLInputElement>(/^Title \(Spanish\)/);
    expect(title.value).toBe("Un farol");
    expect(screen.getByText("The title in Spanish.")).toBeTruthy();
    expect(screen.getByText("Maker, in Spanish. As signed.")).toBeTruthy();
    // Its original is hidden (no maker), so it is too, with why.
    expect(screen.queryByLabelText(/^Place made \(Spanish\)/)).toBeNull();
    expect(screen.getByText(/Place made \(Spanish\) is hidden/)).toBeTruthy();
  });
});
