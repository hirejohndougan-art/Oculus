// The built-in OCR engine (T-117c, D-438): Tesseract in WebAssembly, in a
// worker thread, with the release's own models, a time limit and a memory
// cap; and how the engine is chosen when the host has no command. No
// database: the pass's own tests (ocr.test.ts) cover saving.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEDGER } from "./ocr.fixtures.js";
import { findOcrEngine, OcrSettingError, ocrEngineSetting, readPage } from "./ocr.js";
import { findWasmTesseract, readPageImageWasm, WASM_MODEL_DIR, wasmMemoryMb } from "./ocr-wasm.js";

let dir: string;
let page: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-ocr-wasm-"));
  page = join(dir, "page");
  writeFileSync(page, LEDGER, { mode: 0o600 });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the built-in engine (T-117c)", () => {
  it("has the release's English and Spanish models, from its own folder", async () => {
    expect(readdirSync(WASM_MODEL_DIR).sort()).toEqual(
      expect.arrayContaining(["LICENSE", "VENDORED.json", "eng.traineddata", "spa.traineddata"]),
    );
    const found = await findWasmTesseract({});
    expect(found).toMatchObject({ major: 5, languages: ["eng", "spa"], engine: "wasm" });
    expect(found.engineName).toMatch(/^tesseract\.js-core \d+\.\d+\.\d+$/);
    expect(found.version).toMatch(/^5 \(built in/);
  });

  it("refuses when its models are missing", async () => {
    const empty = mkdtempSync(join(tmpdir(), "oculus-ocr-none-"));
    try {
      await expect(findWasmTesseract({}, { modelDir: empty })).rejects.toThrow(/no models/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it("reads an invented typed line in a worker thread", async () => {
    const result = await readPageImageWasm({}, page, "eng");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.page).toBe(1);
    expect(result.pages[0]?.text.toLowerCase()).toContain("ferry ledger");
    expect(result.pages[0]?.confidence).toBeGreaterThan(0);
  }, 60_000);

  it("reads with two languages, as a site may ask", async () => {
    const result = await readPageImageWasm({}, page, "eng+spa");
    expect(result.ok && result.pages[0]?.text.toLowerCase()).toContain("ledger");
  }, 60_000);

  it("stops a page past its time limit", async () => {
    expect(await readPageImageWasm({}, page, "eng", { timeoutMs: 1 })).toEqual({
      ok: false,
      code: "timeout",
    });
  });

  it("stops a page that takes the memory past the cap", async () => {
    let rss = 100 * 1024 * 1024;
    const growing = () => (rss += 200 * 1024 * 1024);
    expect(
      await readPageImageWasm({ OCULUS_OCR_MEMORY_MB: "128" }, page, "eng", {
        rss: growing,
        watchEveryMs: 1,
      }),
    ).toEqual({ ok: false, code: "too_large" });
  }, 60_000);

  it("calls a file that isn't an image unreadable", async () => {
    const junk = join(dir, "junk");
    writeFileSync(junk, "not a picture at all", { mode: 0o600 });
    expect(await readPageImageWasm({}, junk, "eng")).toEqual({ ok: false, code: "unreadable" });
  }, 60_000);

  it("refuses a language with no model, or not a language at all", async () => {
    expect(await readPageImageWasm({}, page, "fra")).toEqual({ ok: false, code: "failed" });
    expect(await readPageImageWasm({}, page, "eng+../x")).toEqual({ ok: false, code: "failed" });
    expect(await readPageImageWasm({}, page, "osd")).toEqual({ ok: false, code: "failed" });
  }, 60_000);

  it("reads its memory setting, 128 to 4096 megabytes", () => {
    expect(wasmMemoryMb({})).toBe(512);
    expect(wasmMemoryMb({ OCULUS_OCR_MEMORY_MB: "768" })).toBe(768);
    for (const bad of ["64", "5000", "1e3", "lots", "-1"]) {
      expect(() => wasmMemoryMb({ OCULUS_OCR_MEMORY_MB: bad })).toThrow(OcrSettingError);
    }
  });
});

describe("choosing the engine (T-117c)", () => {
  const missing = { OCULUS_TESSERACT: "/nonexistent/oculus-test/tesseract" };

  it("uses the built-in engine when the host has no command", async () => {
    expect(await findOcrEngine(missing)).toMatchObject({ engine: "wasm" });
  });

  it("uses the built-in engine when the host says so, and the command when it says so", async () => {
    expect(await findOcrEngine({ OCULUS_OCR_ENGINE: "built-in" })).toMatchObject({
      engine: "wasm",
    });
    await expect(findOcrEngine({ ...missing, OCULUS_OCR_ENGINE: "command" })).rejects.toThrow();
  });

  it("says when neither can read, with the command's reason", async () => {
    const none = () => Promise.reject(new Error("ENOENT: no models"));
    await expect(findOcrEngine(missing, { findWasm: none })).rejects.toThrow();
  });

  it("is off when OCR is off, and refuses a setting it can't use", async () => {
    expect(await findOcrEngine({ OCULUS_OCR: "off", OCULUS_OCR_ENGINE: "built-in" })).toBe(
      undefined,
    );
    expect(() => ocrEngineSetting({ OCULUS_OCR_ENGINE: "gpu" })).toThrow(OcrSettingError);
    await expect(findOcrEngine({ OCULUS_OCR_ENGINE: "gpu" })).rejects.toThrow(OcrSettingError);
    await expect(findOcrEngine({ ...missing, OCULUS_OCR_MEMORY_MB: "9" })).rejects.toThrow(
      OcrSettingError,
    );
  });

  it("reads a page with the engine it was told", async () => {
    const result = await readPage(missing, page, "eng", { engine: "wasm" });
    expect(result.ok && result.pages[0]?.text.toLowerCase()).toContain("ferry");
  }, 60_000);
});
