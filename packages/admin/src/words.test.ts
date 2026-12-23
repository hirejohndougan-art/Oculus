// @vitest-environment jsdom
// The admin's words come with their screens (S-553): every key the admin
// shows is in exactly one part, every file gets the parts it shows, and in
// the built admin `t()` finds words as they come, in the person's language.
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { EN_BUILDER } from "@oculus/core/builder-words";
import { loadEnglishAdmin, loadWholeCatalog } from "@oculus/core/all-words";
import { EN_BASE } from "@oculus/core/i18n";
import { EN_READING } from "@oculus/core/reading-words";
import ts from "typescript";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  FIRST,
  keysAskedFor,
  languageGroups,
  partName,
  planWords,
  readFile,
  type Words,
  type WordsPlan,
} from "../words-plugin";

const SRC = dirname(fileURLToPath(import.meta.url));

/**
 * Words of the admin that no screen shows today, found when S-553 was built.
 * Take one off the list when its key is used again or deleted. A key that
 * should show but turns up here is one the build can't see being used: write
 * it whole (`t("care.state.due")`), or as a template that starts with its
 * beginning (`t(`care.state.${s}`)`).
 */
const NOT_SHOWN = [
  "admin.accessions.donor_nav.donor_relations",
  "admin.loans.loan_nav.loans",
  "admin.people.admin_nav.administration",
  "admin.reports.reports.each_row_is",
  "admin.settings.template_editor.money_email_addresses_and_phone",
  "admin.sitedesign.page_editor.*",
  "admin.sitedesign.pages_tab.edit_as_on_the_site",
  "admin.storage.storage_nav.storage",
  "common.*",
  "frame.second_step_alert_last",
  "preservation.formats.col.file",
  "problem.*",
];

describe("the parts of the words (S-553)", () => {
  let english: Words;
  let plan: WordsPlan;
  beforeAll(async () => {
    english = { ...(await loadEnglishAdmin()), ...EN_BASE };
    plan = planWords(SRC, english);
  });

  it("puts every key in exactly one part, or says that nothing shows it", () => {
    const placed = [...plan.parts.values()].flat();
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed, ...plan.unused].sort()).toEqual(Object.keys(english).sort());
  });

  it("finds every key the admin should show", () => {
    const listed = (key: string) =>
      NOT_SHOWN.some((n) => (n.endsWith("*") ? key.startsWith(n.slice(0, -1)) : key === n));
    // The public sites' words and the emails' are in the same catalog and never the admin's.
    expect(plan.unused.filter((k) => !/^(?:public|mail)\./.test(k) && !listed(k))).toEqual([]);
  });

  it("has words for every key a screen asks for", () => {
    const known = { ...english, ...EN_BUILDER, ...EN_READING };
    const lost = [...plan.partsOf.keys()].flatMap((file) =>
      keysAskedFor(file, readFileSync(file, "utf8"))
        .filter((key) => !Object.hasOwn(known, key))
        .map((key) => `${relative(SRC, file)}: ${key}`),
    );
    // EadSettings.tsx has a `t` of its own inside one function: a field's text, by its name.
    const own = /^settings\/EadSettings\.tsx: (?:agency|country|descriptionLanguage)/;
    expect(lost.filter((l) => !own.test(l))).toEqual([]);
  });

  it("asks for no words while a file loads, before the person's language is there (S-465)", () => {
    const early: string[] = [];
    for (const file of plan.partsOf.keys()) {
      const source = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      const visit = (node: ts.Node): void => {
        // What a function, a getter or a class does happens later.
        if (ts.isFunctionLike(node)) return;
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ["t", "tr", "tx"].includes(node.expression.text) &&
          node.arguments[0] !== undefined &&
          ts.isStringLiteralLike(node.arguments[0]) &&
          Object.hasOwn(english, node.arguments[0].text)
        ) {
          early.push(`${relative(SRC, file)}: ${node.arguments[0].text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect(early).toEqual([]);
  });

  it("gives each file the parts it shows, and the first load only its own", () => {
    const partOf = new Map([...plan.parts].flatMap(([part, keys]) => keys.map((k) => [k, part])));
    expect(plan.partsOf.get(join(SRC, "frame/Frame.tsx"))).toEqual([FIRST]);
    for (const file of plan.firstLoad) {
      expect(plan.partsOf.get(file)?.filter((p) => p !== FIRST)).toEqual([]);
    }
    expect(partOf.get("frame.back_to_authenticator")).toBe(FIRST);
    expect(partOf.get("wizard.team.title")).toBe("wizard.team");
    expect(plan.partsOf.get(join(SRC, "wizard/AddTeamMember.tsx"))).toContain("wizard.team");
    // A few hundred of nearly eight thousand.
    expect(plan.parts.get(FIRST)?.length).toBeLessThan(600);
  });

  it("keeps another language's words in a few files, each part in one (S-467)", async () => {
    const spanish = (await loadWholeCatalog("es")) ?? {};
    const groups = languageGroups(plan, spanish);
    expect([...groups.keys()].sort()).toEqual([...plan.parts.keys()].sort());
    expect(groups.get(FIRST)).toBe(FIRST);
    expect([...groups].filter(([, group]) => group === FIRST)).toHaveLength(1);
    expect(new Set(groups.values()).size).toBeLessThan(15);
  });

  it("reads keys written whole, in tables and in templates, not in types' files", () => {
    const some: Words = { "a.one": "1", "a.two": "2", "b.x.y": "3", "b.x.z": "4", "c.d": "5" };
    const { keys } = readFile(
      join(SRC, "x.tsx"),
      'const L = { k: "a.one" }; t(`b.x.${s}`); const p = "c." + d; const no = "a.three";',
      some,
    );
    expect([...keys].sort()).toEqual(["a.one", "b.x.y", "b.x.z", "c.d"]);
    expect(readFile(join(SRC, "x.tsx"), "t(`${s}.x`); t(s);", some).keys.size).toBe(0);
    expect(partName("admin.loans.loan_screen.title")).toBe("admin.loans.loan_screen");
    expect(partName("wizard.team.title")).toBe("wizard.team");
    expect(partName("nagpra.title")).toBe("nagpra");
  });
});

describe("t() in the built admin, where words come by screen (S-553)", () => {
  /** i18n.ts as the build has it. */
  async function built(): Promise<typeof import("./i18n")> {
    vi.stubGlobal("__OCULUS_WORDS_BY_SCREEN__", true);
    vi.resetModules();
    return import("./i18n");
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
    document.documentElement.lang = "";
  });

  it("starts with none, and has each part's as it comes, the first text for a key kept", async () => {
    const { addScreenWords, loadAdminEnglish, t } = await built();
    await loadAdminEnglish();
    addScreenWords({ "common.save": "Save" });
    expect(t("common.save")).toBe("Save");
    addScreenWords({ "common.save": "Changed", "loan.title": "Loan {n}" });
    expect(t("common.save")).toBe("Save");
    expect(t("loan.title", { n: 4 })).toBe("Loan 4");
  });

  it("shows a missing key as itself, says so, and has it after the whole catalog has come", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { t } = await built();
    expect(t("common.save")).toBe("common.save");
    expect(t("no.such.key")).toBe("no.such.key");
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.calls[0]?.[0]).toContain("common.save");
    await vi.waitFor(() => {
      expect(t("common.save")).toBe("Save");
    });
  });

  it("fetches another language's words part by part, only once it is chosen", async () => {
    const spanish = (await loadWholeCatalog("es")) ?? {};
    const { addScreenWords, applyAdminLanguage, loadAdminCatalog, screenWordsReady, t } =
      await built();
    const first = vi.fn(() => Promise.resolve({ "common.save": spanish["common.save"] ?? "" }));
    const later = vi.fn(() => Promise.resolve({ "common.loading": "Cargando…" }));
    addScreenWords({ "common.save": "Save" }, { es: first });
    expect(first).not.toHaveBeenCalled();
    await loadAdminCatalog("es-MX");
    applyAdminLanguage("es-MX");
    expect(t("common.save")).toBe("Guardar");
    // A screen opened later brings its own, and is not drawn before they are there.
    addScreenWords({ "common.loading": "Loading…", "common.no": "No way" }, { es: later });
    await screenWordsReady();
    expect(t("common.loading")).toBe("Cargando…");
    expect(t("common.no")).toBe("No way");
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("shows English when another language's words can't be fetched", async () => {
    const { addScreenWords, applyAdminLanguage, loadAdminCatalog, t } = await built();
    addScreenWords({ "common.save": "Save" }, { es: () => Promise.reject(new Error("gone")) });
    await loadAdminCatalog("es");
    applyAdminLanguage("es");
    expect(t("common.save")).toBe("Save");
  });
});
