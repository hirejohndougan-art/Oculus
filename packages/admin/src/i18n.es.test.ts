// @vitest-environment jsdom
/**
 * The admin's Spanish draft (T-139b): it loads on request, shows where it
 * has words and falls back to English; people cannot pick it yet, because
 * it awaits a fluent speaker's review.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  ADMIN_LANGUAGES,
  applyAdminLanguage,
  chooseAdminLanguage,
  loadAdminCatalog,
  t,
} from "./i18n";

afterEach(() => {
  applyAdminLanguage("en");
});

describe("the admin in Spanish (draft)", () => {
  it("shows English until the catalog is loaded, then Spanish where it has the words", async () => {
    applyAdminLanguage("es");
    expect(t("auth.signin.submit")).toBe("Sign in");
    await loadAdminCatalog("es");
    expect(t("auth.signin.submit")).toBe("Iniciar sesión");
    expect(t("frame.second_step_alert", { recent: 1, last: "" })).toContain("una vez");
    expect(t("frame.second_step_alert", { recent: 3, last: "" })).toContain("3 veces");
    // The wizards too, since S-467; a key nothing has shows as itself.
    expect(t("wizard.team.title")).toBe("Agregar un miembro del equipo");
    expect(t("no.such.key")).toBe("no.such.key");
  });

  it("is not offered to people while it awaits review", () => {
    expect(ADMIN_LANGUAGES).not.toContain("es");
    expect(chooseAdminLanguage("es", ["es-MX"])).toBe("en");
  });
});
