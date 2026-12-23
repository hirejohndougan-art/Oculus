// Chinese, Japanese and Korean on the printed forms (S-127d, D-840): the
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
  CJK_BOLD_FONTS,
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
import { findingAidPdf } from "./finding-aid-pdf.js";
import { LABEL_STOCKS, labelSheetPdf } from "./label-pdf.js";
import { outlinePdf } from "./outline-pdf.js";
import { reportPdf } from "./report-pdf.js";
import { sharedReportPdf } from "./shared-report-pdf.js";
import { signedDeedPdf } from "./signed-deed-pdf.js";

// With the real fonts (not in the repository): set OCULUS_TEST_CJK_FONTS to a
// folder holding the downloaded files to run the tests that need them.
const real = process.env.OCULUS_TEST_CJK_FONTS;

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

  it("offer each language's bold font from the same release too (S-837)", () => {
    expect(CJK_BOLD_FONTS.map((f) => f.id)).toEqual(["sc", "tc", "jp", "kr"]);
    for (const font of CJK_BOLD_FONTS) {
      expect(font.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(font.file).toBe(`NotoSans${font.id.toUpperCase()}-Bold.otf`);
      expect(font.path).toBe(`Sans/SubsetOTF/${font.id.toUpperCase()}/${font.file}`);
      expect(font.bytes).toBeGreaterThan(4_000_000);
    }
    const files = [...CJK_FONTS, ...CJK_BOLD_FONTS].map((f) => f.file);
    expect(new Set(files).size).toBe(8);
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
    for (const font of [...CJK_FONTS, ...CJK_BOLD_FONTS, CJK_LICENSE]) {
      const entry = list.downloads?.[font.file];
      expect(entry, font.file).toBeDefined();
      expect(entry?.sha256).toBe(font.sha256);
      expect(entry?.bytes).toBe(font.bytes);
      expect(entry?.license).toBe("OFL-1.1");
      expect(entry?.source).toBe(CJK_FONT_SOURCE + font.path);
    }
    // Never in the repository or a release.
    for (const font of [...CJK_FONTS, ...CJK_BOLD_FONTS]) {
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
    // A finding aid's three-letter codes.
    expect(cjkOrderFor("jpn")[0]).toBe("jp");
    expect(cjkOrderFor("kor")[0]).toBe("kr");
    expect(cjkOrderFor("chi-Hant")[0]).toBe("tc");
    expect(cjkOrderFor("kok")[0]).toBe("sc");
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

  it("lists a language's bold font apart, and checks its bytes the same way (S-837)", async () => {
    const bold = CJK_BOLD_FONTS.find((f) => f.id === "jp");
    if (bold === undefined) throw new Error("jp bold");
    expect((await cjkFontStates(files)).map((s) => [s.id, s.boldInstalled])).toEqual([
      ["sc", false],
      ["tc", false],
      ["jp", false],
      ["kr", false],
    ]);
    const folder = join(files, FONTS_FOLDER);
    mkdirSync(folder, { mode: 0o700 });
    writeFileSync(join(folder, bold.file), new Uint8Array(bold.bytes));
    const jp = (await cjkFontStates(files)).find((s) => s.id === "jp");
    expect(jp).toMatchObject({ installed: false, boldInstalled: true, boldBytes: bold.bytes });
    // The right size but the wrong bytes: never used, in either weight.
    expect(await installedCjkFont(folder, "jp", "bold")).toBeUndefined();
    expect(await installedCjkFont(folder, "jp")).toBeUndefined();
    // A bold download starts with the licence, as the regular does, and keeps nothing wrong.
    const { fetcher, calls } = fetcherOf({ [licenseUrl]: new Uint8Array(CJK_LICENSE.bytes) });
    await expect(downloadCjkFont(files, "jp", { fetcher, weight: "bold" })).rejects.toMatchObject({
      reason: "mismatch",
    });
    expect(calls).toEqual([{ url: licenseUrl, redirect: "error" }]);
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

describe("bold Chinese, Japanese and Korean (S-837)", () => {
  it.skipIf(real === undefined || real === "")(
    "prints a heading with the bold font once it is installed, and with the regular before",
    async () => {
      const folder = join(files, FONTS_FOLDER);
      mkdirSync(folder, { mode: 0o700 });
      const jp = CJK_FONTS.find((f) => f.id === "jp");
      const jpBold = CJK_BOLD_FONTS.find((f) => f.id === "jp");
      if (jp === undefined || jpBold === undefined) throw new Error("jp");
      copyFileSync(join(real ?? "", jp.file), join(folder, jp.file));
      setPrintedFontsFilesDir(files);
      const deed = template("ja", "寄贈証書", "私はこの手紙を寄贈します。");
      const before = await blankDeedPdf(deed);
      if (!before.ok) throw new Error("refused");
      expect(before.value.replaced).toBe(0);
      expect(Buffer.from(before.value.pdf).toString("latin1")).not.toContain("NotoSansCJK-jp-Bold");
      const from = join(real ?? "", jpBold.file);
      expect(createHash("sha256").update(readFileSync(from)).digest("hex")).toBe(jpBold.sha256);
      copyFileSync(from, join(folder, jpBold.file));
      const after = await blankDeedPdf(deed);
      if (!after.ok) throw new Error("refused");
      expect(after.value.replaced).toBe(0);
      expect(after.value.cjkFontsMissing).toBeUndefined();
      const bytes = Buffer.from(after.value.pdf).toString("latin1");
      expect(bytes).toContain("NotoSansCJK-jp-Bold");
      expect(bytes).toContain("NotoSansCJK-jp");
    },
    60_000,
  );
});

describe("the other printed forms (S-127d)", () => {
  const JAPANESE = "寄贈された手紙";
  const at = new Date("2026-12-23T12:00:00Z");
  const [labels] = LABEL_STOCKS;
  if (labels === undefined) throw new Error("stock");
  const made: [string, () => Promise<{ pdf: Uint8Array; outside: boolean }>][] = Object.entries({
    "a signed deed": async () => ({
      outside: true,
      pdf: (
        await signedDeedPdf({
          id: "00000000-0000-4000-8000-000000000001",
          templateId: "gift",
          templateVersion: 1,
          template: template("ja", "Deed of gift", "I give these letters.") as never,
          merged: {},
          answers: { name: JAPANESE },
          consentText: "I agree to sign electronically.",
          signedAt: "2026-12-23T12:00:00Z",
          digest: "a".repeat(64),
        })
      ).pdf,
    }),
    "a report": async () => ({
      outside: false,
      pdf: (
        await reportPdf({
          title: JAPANESE,
          madeAt: at,
          result: {
            columns: [{ key: "title", label: "Title" }],
            rows: [[JAPANESE]],
            total: 1,
            rowsCut: false,
          },
        })
      ).pdf,
    }),
    "a finding aid": async () => ({
      outside: true,
      pdf: (
        await findingAidPdf({
          audience: "public",
          madeAt: at,
          findingAid: {
            header: { title: JAPANESE, notes: [], descriptionLanguage: { code: "jpn" } },
            archdesc: {
              level: "collection",
              internal: false,
              title: JAPANESE,
              identifiers: [],
              dates: [],
              extents: [],
              abstracts: [],
              languages: [],
              creators: [],
              physicalLocations: [],
              links: [],
              containers: [],
              accessPoints: [],
              notes: [],
              children: [],
            },
          } as never,
        })
      ).pdf,
    }),
    "a shared report": async () => ({
      outside: true,
      pdf: (
        await sharedReportPdf({
          madeAt: at,
          report: {
            kind: "treatment",
            title: JAPANESE,
            organizationName: "Example Museum",
            facts: [],
            photos: [],
          } as never,
        })
      ).pdf,
    }),
    "an outline (an emergency plan)": async () => ({
      outside: false,
      pdf: await outlinePdf({
        organizationName: "Example Museum",
        title: JAPANESE,
        intro: "Made today.",
        sections: [],
        madeAt: at,
      }),
    }),
    "a sheet of labels": async () => ({
      outside: false,
      pdf: (
        await labelSheetPdf({
          stock: labels,
          start: 1,
          title: "Labels",
          madeAt: at,
          labels: [{ heading: JAPANESE, lines: [], barcode: null }],
        })
      ).pdf,
    }),
  });

  it.each(made)("%s says when the fonts aren't installed", async (_kind, make) => {
    setPrintedFontsFilesDir(files);
    const { pdf, outside } = await make();
    const text = drawnText(pdf);
    expect(text).toContain("Note: the Chinese, Japanese or Korean letters");
    // Someone outside the organization isn't told to change its settings.
    expect(text.replace(/\s+/g, " ").includes("System settings")).toBe(!outside);
  });
  it.skipIf(real === undefined || real === "").each(made)(
    "%s draws the letters once the font is installed",
    async (kind, make) => {
      const folder = join(files, FONTS_FOLDER);
      mkdirSync(folder, { mode: 0o700 });
      copyFileSync(
        join(real ?? "", "NotoSansJP-Regular.otf"),
        join(folder, "NotoSansJP-Regular.otf"),
      );
      setPrintedFontsFilesDir(files);
      const { pdf } = await make();
      expect(Buffer.from(pdf).toString("latin1")).toContain("NotoSansCJK-jp");
      expect(drawnText(pdf)).not.toContain("Note: the Chinese");
      const out = process.env.OCULUS_TEST_CJK_OUT;
      if (out !== undefined) writeFileSync(join(out, `${kind}.pdf`), pdf);
    },
    60_000,
  );
});
