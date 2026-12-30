// @vitest-environment jsdom
// The button that shows the records a settings change touches says how to
// hide them again, in the admin's own language. Every value is invented.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyAdminLanguage, loadAdminCatalog, t } from "../i18n";
import { fakeServer } from "../testing.fixtures";
import { RecordLinks } from "./RecordLinks";

const ID = "0b0e0c4a-1111-4222-8333-444455556666";

afterEach(() => {
  applyAdminLanguage("en");
  cleanup();
  vi.unstubAllGlobals();
});

describe("the records a change touches", () => {
  it.each([
    ["en", "Show these records", "Hide these records"],
    ["es", "Mostrar estos registros", "Ocultar estos registros"],
  ])("are shown and hidden in the words of %s (F44)", async (language, show, hide) => {
    await loadAdminCatalog(language);
    applyAdminLanguage(language);
    fakeServer({ [`GET /api/records/${ID}`]: [200, { record: { title: "An invented lamp" } }] });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordLinks ids={[ID]} label={t("admin.settings.identifier_types.show_these_records")} />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: show }));
    expect(screen.getByRole("button", { name: hide })).toBeTruthy();
  });
});
