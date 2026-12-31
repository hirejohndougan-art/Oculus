// The list of the admin's actions Claude is offered (S-3410): every staff
// route is either on it or in NOT_OFFERED, so a new one is decided on.
// `OCULUS_WRITE_ACTIONS=1 npx vitest run packages/api/src/staff-action-list.test.ts`
// writes it again from the code: what each does from the modules' own
// headers, what its body takes from the checks.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { STAFF_ACTIONS } from "./staff-action-list.js";
import {
  actionKey,
  actionKind,
  notOffered,
  passwordWaived,
  type StaffAction,
} from "./staff-actions.js";
import { staffApiRoutes } from "./staff-api.js";

const HERE = fileURLToPath(new URL(".", import.meta.url));

/** Every staff route, made with each part that can be set up switched on. */
function everyRoute() {
  const nothing = {} as never;
  return staffApiRoutes({
    db: { rows: () => Promise.resolve([]), transaction: () => undefined },
    service: {},
    files: { maxFileBytes: 1 },
    people: nothing,
    updates: nothing,
    backups: nothing,
    editor: nothing,
    setup: nothing,
    connector: {},
    mailAvailable: true,
  } as never).filter((r) => r.machine !== true);
}

/** What the modules' headers say of each route, and the fields its body check names. */
function fromTheCode(): Map<string, StaffAction> {
  const found = new Map<string, { about?: string; body?: string[] }>();
  const at = (key: string) => {
    const one = found.get(key) ?? {};
    found.set(key, one);
    return one;
  };
  for (const file of readdirSync(HERE)) {
    if (!file.endsWith(".ts") || /\.(test|fixtures)\.ts$|^staff-action/.test(file)) continue;
    const code = readFileSync(join(HERE, file), "utf8");
    for (const [, comment = ""] of code.matchAll(/\/\*\*([\s\S]*?)\*\//g)) {
      const text = comment.replace(/^\s*\* ?/gm, "");
      for (const item of text.split(/\n(?=- |\s*\n)/)) {
        const line = item.replace(/\s+/g, " ").trim();
        for (const [, method = "", path = ""] of line
          .slice(0, 260)
          .matchAll(/(GET|POST|PUT|PATCH|DELETE) (\/api\/[^\s`?,;)]+)/g)) {
          const about = line
            .replace(/^- /, "")
            // Task and decision numbers tell Claude nothing.
            .replace(/ ?\((?:[^()]*\b(?:[TSD]-\d+)[^()]*)\)/g, "")
            .replaceAll("`", "")
            .slice(0, 420);
          at(`${method} ${path}`).about ??= about;
        }
      }
    }
    const routes = [...code.matchAll(/method: "(GET|POST|PUT|PATCH|DELETE)",\s*path: "([^"]+)"/g)];
    routes.forEach((m, i) => {
      const block = code.slice(m.index, routes[i + 1]?.index ?? m.index + 3000);
      const keys = /onlyKeys\(\s*[^[\]]*\[([^\]]*)\]/.exec(block)?.[1];
      const names = [...(keys ?? "").matchAll(/"([^"]+)"/g)].map((k) => k[1] ?? "");
      if (names.length > 0) at(`${m[1] ?? ""} ${m[2] ?? ""}`).body ??= names;
    });
  }
  return found;
}

const offered = () =>
  everyRoute()
    .filter((r) => notOffered(r) === undefined)
    .map(actionKey)
    .sort();

if (process.env.OCULUS_WRITE_ACTIONS === "1") {
  const known = fromTheCode();
  const list = Object.fromEntries(offered().map((key) => [key, known.get(key) ?? {}]));
  const path = join(HERE, "staff-action-list.ts");
  writeFileSync(
    path,
    `/**
 * The admin's actions Claude is offered through the connector (S-3410,
 * D-1507), with what each does and takes. Made from the code by
 * staff-action-list.test.ts, which says how to write it again.
 */
import type { StaffAction } from "./staff-actions.js";

export const STAFF_ACTIONS: Readonly<Record<string, StaffAction>> = Object.freeze(${JSON.stringify(list, null, 2)});
`,
  );
  execFileSync("npx", ["prettier", "--write", path]);
}

describe("the actions offered", () => {
  it.skipIf(process.env.OCULUS_WRITE_ACTIONS === "1")(
    "are every staff route but the ones kept for people, each listed",
    () => {
      expect(Object.keys(STAFF_ACTIONS).sort()).toEqual(offered());
    },
  );

  it("never include sign-ins, accounts, keys, updates, backups or Claude's own settings", () => {
    const kept = everyRoute().filter((r) => notOffered(r) !== undefined);
    expect(kept.map(actionKey)).toEqual(
      expect.arrayContaining([
        "PUT /api/system/assistant",
        "PUT /api/system/assistant/levels/:userId",
        "POST /api/connector/requests/:requestId/allow",
        "POST /api/people/:id/password-reset",
        "POST /api/people/:id/reset-two-step",
        "POST /api/people/:id/roles",
        "POST /api/invitations",
        "DELETE /api/role-assignments/:id",
        "PUT /api/custom-roles/:key",
        "POST /api/system/api-keys",
        "POST /api/system/sync-keys",
        "POST /api/system/sign-in-providers",
        "PUT /api/sites/:id/visitor-providers/:provider",
        "POST /api/system/update/install",
        "POST /api/system/backups/run",
        "POST /api/system/files/cleanup",
        "POST /api/sites/:id/editor-pass",
      ]),
    );
    for (const key of Object.keys(STAFF_ACTIONS)) {
      expect(key).not.toMatch(/password|two-step|secret|api-key|backup|\/update\/|\/assistant/);
    }
  });

  it("ask first for anything that deletes, publishes, shares or reaches beyond cataloging", () => {
    const kinds = new Map(everyRoute().map((r) => [actionKey(r), actionKind(r)]));
    for (const [key, kind] of kinds) {
      if (key.startsWith("GET ")) expect(kind, key).toBe("read");
      else expect(kind, key).not.toBe("read");
      if (key.startsWith("DELETE ")) expect(kind, key).toBe("risky");
      if (/publish|\/system|\/themes|\/templates|reminders|staff-messages|imports$/.test(key)) {
        if (!key.startsWith("GET ")) expect(kind, key).toBe("risky");
      }
    }
    expect(kinds.get("POST /api/loans")).toBe("change");
    expect(kinds.get("PUT /api/accessions/:id")).toBe("change");
    expect(kinds.get("POST /api/spreadsheet-imports/plan")).toBe("change");
    expect(kinds.get("POST /api/records/:id/publish")).toBe("risky");
    expect(kinds.get("PUT /api/records/:id/hidden")).toBe("risky");
    expect(kinds.get("POST /api/sets/:id/batch-edit/apply")).toBe("risky");
  });

  it("waive the password again for imports and templates only, each asked about first", () => {
    const waived = everyRoute().filter((r) => passwordWaived(r));
    expect(waived.every((r) => actionKind(r) === "risky")).toBe(true);
    expect(waived.map(actionKey).sort()).toEqual([
      "POST /api/book-imports",
      "POST /api/newspaper-import/run",
      "POST /api/omeka-import/run",
      "POST /api/omeka-import/upload",
      "POST /api/pastperfect-imports/:id/run",
      "POST /api/pastperfect-imports/:id/undo",
      "POST /api/spreadsheet-imports",
      "POST /api/spreadsheet-imports/updates",
      "POST /api/spreadsheet-imports/updates/:id/undo",
      "POST /api/template-presets/:preset",
      "POST /api/templates/:key/omeka-details",
      "POST /api/templates/:key/starter-links",
      "PUT /api/templates/:key",
      "PUT /api/templates/:key/dublin-core",
    ]);
  });
});
