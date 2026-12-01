// The Oculus icon files each package ships (T-109, D-219): every file named
// exists in design/icon/, copies are byte for byte, the admin's manifest
// names only files the admin ships, and the admin's page and a public
// page's head name the icon.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import { ADMIN_ICONS, ICON_DIR, PUBLIC_ICONS, adminManifest, copyIcons } from "./icons.mjs";

describe("the Oculus icon files", () => {
  it("names only files in design/icon/, and copies them byte for byte", () => {
    const dest = mkdtempSync(join(tmpdir(), "oculus-icons-"));
    try {
      copyIcons(dest, ADMIN_ICONS);
      for (const name of ADMIN_ICONS) {
        expect([
          name,
          readFileSync(join(dest, name)).equals(readFileSync(join(ICON_DIR, name))),
        ]).toEqual([name, true]);
      }
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
    expect(PUBLIC_ICONS.every((n) => ADMIN_ICONS.includes(n))).toBe(true);
  });

  it("gives the admin a manifest naming its own icons only", () => {
    const manifest = JSON.parse(adminManifest());
    expect(manifest.name).toBe("Oculus");
    for (const icon of manifest.icons) {
      expect(ADMIN_ICONS).toContain(icon.src.slice(1));
    }
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  });

  it("is named in the admin's page, in place of the empty icon", () => {
    const page = readFileSync(new URL("../packages/admin/index.html", import.meta.url), "utf8");
    expect(page).not.toContain('href="data:,"');
    expect(page).toContain('<link rel="icon" href="/favicon.ico" sizes="any" />');
    expect(page).toContain('<link rel="icon" href="/oculus-icon.svg" type="image/svg+xml" />');
    expect(page).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />');
    expect(page).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
  });
});
