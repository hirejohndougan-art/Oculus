// Which copies a format may have, and which program makes them (S-592, D-772).
import { describe, expect, it } from "vitest";
import { FORMAT_REGISTRY } from "./format-registry.js";
import {
  COPY_TARGETS,
  accessFor,
  conversionTools,
  isAccessKind,
  isMasterKind,
  mastersFor,
  toolFor,
} from "./normalization.js";

describe("normalization rules (S-592)", () => {
  it("offers a TIFF of pictures, a PDF/A of documents, and nothing of what is already one", () => {
    expect(mastersFor("fmt/44", "image/jpeg")).toEqual(["none", "tiff"]);
    expect(mastersFor("fmt/353", "image/tiff")).toEqual(["none"]);
    expect(mastersFor("fmt/18", "application/pdf")).toEqual(["none", "pdfa"]);
    expect(mastersFor("fmt/354", "application/pdf")).toEqual(["none"]);
    expect(mastersFor("application/rtf", "application/rtf")).toEqual(["none", "pdfa"]);
    expect(mastersFor("fmt/134", "audio/mpeg")).toEqual(["none"]);
    expect(accessFor("image/tiff")).toEqual(["none", "jpeg", "webp"]);
    expect(accessFor("image/svg+xml")).toEqual(["none"]);
    expect(accessFor("application/pdf")).toEqual(["none"]);
  });

  it("never offers a PDF/A of a format the registry calls PDF/A", () => {
    for (const f of FORMAT_REGISTRY.filter((r) => r.reason === "pdf_a")) {
      expect(mastersFor(f.key, f.mediaType)).toEqual(["none"]);
    }
  });

  it("knows which program a copy needs, and takes each only by its full path", () => {
    expect(toolFor("tiff", "image/bmp")).toBeUndefined();
    expect(toolFor("jpeg", "image/tiff")).toBeUndefined();
    expect(toolFor("webp", "image/tiff")).toBe("cwebp");
    expect(toolFor("pdfa", "application/pdf")).toBe("ghostscript");
    expect(toolFor("pdfa", "application/rtf")).toBe("libreoffice");
    expect(
      conversionTools({
        OCULUS_GHOSTSCRIPT: " /usr/bin/gs ",
        OCULUS_LIBREOFFICE: "soffice",
        OCULUS_CWEBP: "off",
      }),
    ).toEqual({ ghostscript: "/usr/bin/gs" });
    expect(conversionTools({ OCULUS_CWEBP: "C:\\tools\\cwebp.exe" })).toEqual({
      cwebp: "C:\\tools\\cwebp.exe",
    });
  });

  it("names each kind and nothing else", () => {
    expect(isMasterKind("pdfa")).toBe(true);
    expect(isMasterKind("jpeg")).toBe(false);
    expect(isAccessKind("none")).toBe(true);
    expect(isAccessKind(null)).toBe(false);
    expect(Object.keys(COPY_TARGETS).sort()).toEqual(["jpeg", "pdfa", "tiff", "webp"]);
  });
});
