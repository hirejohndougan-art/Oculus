// Chinese, Japanese and Korean on the printed forms (S-127d, D-541): the
// fonts are an optional download from the pinned official source, checked
// against the pinned hashes before they are kept in the files folder (a
// temporary folder here, never a real OCULUS_FILES_DIR); a form uses one
// only once its bytes match again, and a form whose letters have no font
// says so plainly. Every name is invented.
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CJK_FONTS,
  CJK_FONT_SOURCE,
  CJK_LICENSE,
  CjkDownloadError,
  FONTS_FOLDER,
  cjkFontStates,
  cjkOrderFor,
  downloadCjkFont,
  installedCjkFont,
  isCjk,
  type Fetcher,
} from "./cjk-fonts.js";
import { CJK_FONTS_MISSING, blankDeedPdf } from "./deed-pdf.js";
import { setPrintedFontsFilesDir } from "./deed-pdf-load.js";

let files: string;
beforeEach(() => {
  files = mkdtempSync(join(tmpdir(), "oculus-cjk-"));
});
afterEach(() => {
  setPrintedFontsFilesDir(undefined);
  rmSync(files, { recursive: true, force: true });
});

function template(language: string, title: string, text: string) {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title,
    language,
    sections: [
      {
        id: "you",
        title: "Gift",
        blocks: [
          { id: "gift", type: "text", text },
          { id: "name", type: "name", label: "Name", required: true },
        ],
      },
    ],
  };
}

/** The text the PDF's (deflated) content streams draw in hex strings, decoded as Latin-1. */
function drawnText(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  let out = "";
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let body: string;
    try {
      body = inflateSync(Buffer.from(m[1] ?? "", "latin1")).toString("latin1");
    } catch {
      body = m[1] ?? "";
    }
    for (const hex of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out += Buffer.from(hex[1] ?? "", "hex").toString("latin1") + " ";
    }
  }
  return out;
}

/** A fetcher answering from a table of bodies by URL; counts its calls. */
function fetcherOf(bodies: Record<string, Uint8Array | number>) {
  const calls: { url: string; redirect: string }[] = [];
  const fetcher: Fetcher = (url, init) => {
    calls.push({ url, redirect: init.redirect });
    const body = bodies[url];
    if (body === undefined) return Promise.reject(new Error("offline"));
    if (typeof body === "number") return Promise.resolve({ ok: false, status: body, body: null });
    return Promise.resolve({
      ok: true,
      status: 200,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          // In two pieces, as a network would.
          controller.enqueue(body.subarray(0, Math.floor(body.length / 2)));
          controller.enqueue(body.subarray(Math.floor(body.length / 2)));
          controller.close();
        },
      }),
    });
  };
  return { fetcher, calls };
}

describe("the CJK fonts' pins", () => {
  it("are the four languages' regular fonts from the official source, with the licence", () => {
    expect(CJK_FONT_SOURCE).toBe("https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/");
    expect(CJK_FONTS.map((f) => f.id)).toEqual(["sc", "tc", "jp", "kr"]);
    for (const font of CJK_FONTS) {
      expect(font.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(font.path).toBe(`Sans/SubsetOTF/${font.id.toUpperCase()}/${font.file}`);
      expect(font.bytes).toBeGreaterThan(4_000_000);
    }
    expect(CJK_LICENSE.path).toBe("LICENSE");
  });

  it("match FONTS.json's list of downloads (each with its licence, D-073)", () => {
    const list = JSON.parse(
      readFileSync(new URL("../fonts/FONTS.json", import.meta.url), "utf8"),
    ) as {
      downloads?: Record<
        string,
        { sha256: string; bytes: number; license: string; source: string }
      >;
    };
    for (const font of [...CJK_FONTS, CJK_LICENSE]) {
      const entry = list.downloads?.[font.file];
      expect(entry, font.file).toBeDefined();
      expect(entry?.sha256).toBe(font.sha256);
      expect(entry?.bytes).toBe(font.bytes);
      expect(entry?.license).toBe("OFL-1.1");
      expect(entry?.source).toBe(CJK_FONT_SOURCE + font.path);
    }
    // Never in the repository or a release.
    for (const font of CJK_FONTS) {
      expect(existsSync(new URL(`../fonts/${font.file}`, import.meta.url))).toBe(false);
    }
  });

  it("tell CJK letters apart, and order the fonts by the form's language", () => {
    for (const c of "寄贈かなカナ한국ㄅ、。！") expect(isCjk(c.codePointAt(0) ?? 0), c).toBe(true);
    for (const c of "Aé Ωж א ก अ") expect(isCjk(c.codePointAt(0) ?? 0), c).toBe(false);
    expect(cjkOrderFor("ja")).toEqual(["jp", "sc", "tc", "kr"]);
    expect(cjkOrderFor("ko-KR")).toEqual(["kr", "sc", "tc", "jp"]);
    expect(cjkOrderFor("zh-Hant")[0]).toBe("tc");
    expect(cjkOrderFor("zh-TW")[0]).toBe("tc");
    expect(cjkOrderFor("zh-HK")[0]).toBe("tc");
    expect(cjkOrderFor("zh-Hans-CN")[0]).toBe("sc");
    expect(cjkOrderFor("zh")[0]).toBe("sc");
    expect(cjkOrderFor("en")).toEqual(["sc", "tc", "jp", "kr"]);
    expect(cjkOrderFor(undefined)[0]).toBe("sc");
  });
});

describe("downloading a CJK font", () => {
  const japanese = CJK_FONTS.find((f) => f.id === "jp");
  if (japanese === undefined) throw new Error("jp");
  const licenseUrl = CJK_FONT_SOURCE + CJK_LICENSE.path;
  const fontUrl = CJK_FONT_SOURCE + japanese.path;

  it("refuses a file that isn't the pinned one, keeping nothing", async () => {
    const wrong = new Uint8Array(japanese.bytes).fill(7);
    const { fetcher, calls } = fetcherOf({
      [licenseUrl]: new Uint8Array(CJK_LICENSE.bytes),
      [fontUrl]: wrong,
    });
    await expect(downloadCjkFont(files, "jp", { fetcher })).rejects.toMatchObject({
      reason: "mismatch",
    });
    // Only the pinned address, never following a redirect elsewhere.
    expect(calls).toEqual([{ url: licenseUrl, redirect: "error" }]);
    expect(readdirSync(join(files, FONTS_FOLDER))).toEqual([]);
  });

  it("stops a file larger than the pinned one, and says when the source can't be reached", async () => {
    const tooBig = fetcherOf({ [licenseUrl]: new Uint8Array(CJK_LICENSE.bytes + 10) });
    await expect(downloadCjkFont(files, "jp", { fetcher: tooBig.fetcher })).rejects.toMatchObject({
      reason: "too_large",
    });
    const offline = fetcherOf({});
    await expect(downloadCjkFont(files, "jp", { fetcher: offline.fetcher })).rejects.toBeInstanceOf(
      CjkDownloadError,
    );
    const refused = fetcherOf({ [licenseUrl]: 404 });
    await expect(downloadCjkFont(files, "jp", { fetcher: refused.fetcher })).rejects.toMatchObject({
      reason: "unreachable",
    });
    expect(readdirSync(join(files, FONTS_FOLDER))).toEqual([]);
  });

  it("needs a files folder, and never follows a link for its fonts folder", async () => {
    const { fetcher } = fetcherOf({});
    await expect(downloadCjkFont(undefined, "jp", { fetcher })).rejects.toMatchObject({
      reason: "no_files_folder",
    });
    const elsewhere = mkdtempSync(join(tmpdir(), "oculus-cjk-elsewhere-"));
    try {
      symlinkSync(elsewhere, join(files, FONTS_FOLDER));
      await expect(downloadCjkFont(files, "jp", { fetcher })).rejects.toMatchObject({
        reason: "no_files_folder",
      });
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("shows none installed, and uses a kept file only if its bytes match the pin", async () => {
    expect((await cjkFontStates(files)).map((s) => s.installed)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect((await cjkFontStates(undefined)).every((s) => !s.installed)).toBe(true);
    const folder = join(files, FONTS_FOLDER);
    mkdirSync(folder, { mode: 0o700 });
    // The right size but the wrong bytes: listed by size, refused when used.
    writeFileSync(join(folder, japanese.file), new Uint8Array(japanese.bytes));
    expect((await cjkFontStates(files)).find((s) => s.id === "jp")?.installed).toBe(true);
    expect(await installedCjkFont(folder, "jp")).toBeUndefined();
    expect(await installedCjkFont(undefined, "jp")).toBeUndefined();
  });
});

describe("a form in Chinese, Japanese or Korean", () => {
  it("says plainly when the fonts aren't installed, and counts the letters", async () => {
    setPrintedFontsFilesDir(files);
    const made = await blankDeedPdf(
      template("ja", "Deed of gift 寄贈証書", "私はこの手紙を寄贈します。"),
    );
    if (!made.ok) throw new Error("refused");
    expect(made.value.cjkFontsMissing).toBe(true);
    expect(made.value.replaced).toBeGreaterThan(10);
    expect(made.value.unprintable).toContain("寄");
    expect(drawnText(made.value.pdf)).toContain("Note: the Chinese, Japanese or Korean letters");
    expect(CJK_FONTS_MISSING).toContain("Fonts for printed forms");
  });

  it("says nothing of the kind on a form without those letters", async () => {
    const made = await blankDeedPdf(template("en", "Deed of gift", "I give these letters."));
    if (!made.ok) throw new Error("refused");
    expect(made.value.cjkFontsMissing).toBeUndefined();
    expect(drawnText(made.value.pdf)).not.toContain("Note: the Chinese");
  });

  // With the real fonts (not in the repository): set OCULUS_TEST_CJK_FONTS to
  // a folder holding the downloaded files to run this.
  const real = process.env.OCULUS_TEST_CJK_FONTS;
  it.skipIf(real === undefined || real === "")(
    "draws the letters with the installed fonts, the form's language first",
    async () => {
      const folder = join(files, FONTS_FOLDER);
      mkdirSync(folder, { mode: 0o700 });
      for (const font of CJK_FONTS) {
        const from = join(real ?? "", font.file);
        expect(createHash("sha256").update(readFileSync(from)).digest("hex"), font.file).toBe(
          font.sha256,
        );
        copyFileSync(from, join(folder, font.file));
      }
      setPrintedFontsFilesDir(files);
      const made = await blankDeedPdf(
        template("ja", "Deed of gift 寄贈証書", "私はこの手紙を寄贈します。한국어도 있습니다."),
      );
      if (!made.ok) throw new Error("refused");
      expect(made.value.replaced).toBe(0);
      expect(made.value.cjkFontsMissing).toBeUndefined();
      const bytes = Buffer.from(made.value.pdf).toString("latin1");
      // Japanese first; Korean only for the Hangul; no Chinese font embedded unused.
      expect(bytes).toContain("NotoSansCJK-jp");
      expect(bytes).toContain("NotoSansCJK-kr");
      expect(bytes).not.toContain("NotoSansCJK-sc");
      expect(drawnText(made.value.pdf)).not.toContain("Note: the Chinese");
    },
    60_000,
  );
});
