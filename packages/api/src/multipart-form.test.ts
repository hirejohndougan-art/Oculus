// The small multipart reader of the item message form (T-196c2b, D-610):
// fields and one file read from a browser's body; anything unusual refused.
import { describe, expect, it } from "vitest";
import { readMultipart } from "./multipart-form.js";

const B = "----InventedBoundary7MA4YWxkTrZu0gW";
const LIMITS = { maxParts: 20, maxFieldBytes: 100, maxFiles: 1 };

function body(parts: string[], close = `--${B}--\r\n`): Buffer {
  return Buffer.from(parts.map((p) => `--${B}\r\n${p}\r\n`).join("") + close, "latin1");
}
const field = (name: string, value: string) =>
  `Content-Disposition: form-data; name="${name}"\r\n\r\n${value}`;
const file = (name: string, fileName: string, bytes: string, type = "application/pdf") =>
  `Content-Disposition: form-data; name="${name}"; filename="${fileName}"\r\nContent-Type: ${type}\r\n\r\n${bytes}`;

describe("readMultipart (T-196c2b)", () => {
  it("reads text fields and one file, bytes as sent", () => {
    const got = readMultipart(
      body([
        field("kind", "know_more"),
        field("message", Buffer.from("Edna – left", "utf8").toString("latin1")),
        file("file", "letter.pdf", "%PDF-1.7\r\n--not a boundary\r\n"),
      ]),
      B,
      LIMITS,
    );
    expect(got.ok).toBe(true);
    if (!got.ok) return;
    expect(got.fields).toEqual({ kind: "know_more", message: "Edna – left" });
    expect(got.files).toHaveLength(1);
    expect(got.files[0]?.fileName).toBe("letter.pdf");
    expect(got.files[0]?.bytes.toString("latin1")).toBe("%PDF-1.7\r\n--not a boundary\r\n");
  });

  it("reads an empty file input as no file", () => {
    const got = readMultipart(
      body([field("t", "x"), file("file", "", "", "application/octet-stream")]),
      B,
      LIMITS,
    );
    expect(got.ok && got.files.length).toBe(0);
  });

  it("refuses what a browser doesn't send", () => {
    const code = (b: Buffer, limits = LIMITS) => {
      const got = readMultipart(b, B, limits);
      return got.ok ? "ok" : got.code;
    };
    expect(code(body([field("a", "1"), field("a", "2")]))).toBe("repeated_field");
    expect(code(body([field("__proto__", "1")]))).toBe("bad_field_name");
    expect(code(body([field("a b", "1")]))).toBe("bad_field_name");
    expect(code(body([`X-Other: 1\r\nContent-Disposition: form-data; name="a"\r\n\r\n1`]))).toBe(
      "bad_headers",
    );
    expect(code(body([`Content-Disposition: attachment; name="a"\r\n\r\n1`]))).toBe(
      "bad_disposition",
    );
    expect(code(body([field("a", "x".repeat(101))]))).toBe("field_too_long");
    expect(code(body([field("a", "\xff\xfe")]))).toBe("bad_text");
    expect(code(body([file("file", "a.pdf", "1"), file("other", "b.pdf", "2")]))).toBe(
      "too_many_files",
    );
    expect(code(body([field("a", "1"), field("b", "2")]), { ...LIMITS, maxParts: 1 })).toBe(
      "too_many_parts",
    );
    expect(code(Buffer.from(`--${B}xx`))).toBe("bad_boundary_line");
    expect(code(Buffer.concat([body([field("a", "1")]), Buffer.from("trailing")]))).toBe(
      "data_after_end",
    );
    expect(code(Buffer.from(`--other\r\n${field("a", "1")}\r\n--other--`))).toBe(
      "no_first_boundary",
    );
    expect(code(Buffer.from(`--${B}\r\n${field("a", "1")}`))).toBe("no_closing_boundary");
  });
});
