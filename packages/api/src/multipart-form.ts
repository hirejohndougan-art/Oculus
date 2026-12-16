/**
 * A small `multipart/form-data` reader for the one public form that takes a
 * file (T-196c2b, D-610: "Do you know more about this item?"). Loaded with
 * `import()` by that form's module only, never at start-up.
 *
 * It reads a whole body already limited by the route (the server refuses
 * one past the route's `upload.maxBytes` as it streams) and gives back the
 * text fields and at most `maxFiles` files. Strict, so nothing unusual gets
 * through: the boundary as the request's Content-Type gives it; every part
 * a `Content-Disposition: form-data` with a `name`; at most `maxParts`
 * parts and 8 header lines of at most 1,000 bytes each; field names of
 * letters, digits, `_` and `-`, each given once, never `__proto__`,
 * `constructor` or `prototype`; text fields valid UTF-8 of at most
 * `maxFieldBytes`; a file part is one with a `filename` (an empty name and
 * no bytes is a file input left empty, and reads as no file). Anything else
 * is `{ ok: false }`, with a code; the caller answers as for a broken post.
 */

/** A file part, its bytes as received; its type is sniffed by the caller, never trusted. */
export interface MultipartFile {
  readonly field: string;
  /** The name the browser gave it, as sent (the caller cleans it). */
  readonly fileName: string;
  readonly bytes: Buffer;
}

export interface MultipartLimits {
  readonly maxParts: number;
  readonly maxFieldBytes: number;
  readonly maxFiles: number;
}

export type MultipartResult =
  | {
      readonly ok: true;
      readonly fields: Readonly<Record<string, string>>;
      readonly files: readonly MultipartFile[];
    }
  | { readonly ok: false; readonly code: string };

const CRLF = Buffer.from("\r\n");
const HEADER_END = Buffer.from("\r\n\r\n");
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);
const FIELD_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const MAX_HEADER_LINES = 8;
const MAX_HEADER_BYTES = 1000;

/** `name="value"` parameters of a Content-Disposition header, quoted strings only, each once. */
function dispositionOf(value: string): Map<string, string> | undefined {
  const m = /^form-data((?:[ \t]*;[ \t]*[A-Za-z*]+="[^"\r\n]*")*)[ \t]*$/i.exec(value);
  if (m === null) return undefined;
  const params = new Map<string, string>();
  const each = /;[ \t]*([A-Za-z*]+)="([^"\r\n]*)"/g;
  for (const p of (m[1] ?? "").matchAll(each)) {
    const key = (p[1] ?? "").toLowerCase();
    if (params.has(key)) return undefined;
    params.set(key, p[2] ?? "");
  }
  return params;
}

function text(bytes: Buffer): string | undefined {
  try {
    return UTF8.decode(bytes);
  } catch {
    return undefined;
  }
}

export function readMultipart(
  body: Buffer,
  boundary: string,
  limits: MultipartLimits,
): MultipartResult {
  const fail = (code: string): MultipartResult => ({ ok: false, code });
  if (boundary.length < 1 || boundary.length > 70) return fail("bad_boundary");
  const dash = Buffer.from(`--${boundary}`);
  const between = Buffer.concat([CRLF, dash]);
  if (!body.subarray(0, dash.length).equals(dash)) return fail("no_first_boundary");
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  const files: MultipartFile[] = [];
  const seen = new Set<string>();
  let at = dash.length;
  let parts = 0;
  for (;;) {
    // After a boundary: "--" ends the body, CRLF starts a part.
    if (body.subarray(at, at + 2).toString("latin1") === "--") {
      const rest = body.subarray(at + 2);
      // Only an optional CRLF after the closing boundary.
      if (rest.length > 0 && !rest.equals(CRLF)) return fail("data_after_end");
      break;
    }
    if (!body.subarray(at, at + 2).equals(CRLF)) return fail("bad_boundary_line");
    at += 2;
    parts += 1;
    if (parts > limits.maxParts) return fail("too_many_parts");
    const headEnd = body.indexOf(HEADER_END, at);
    if (headEnd < 0 || headEnd - at > MAX_HEADER_LINES * (MAX_HEADER_BYTES + 2)) {
      return fail("bad_headers");
    }
    const head = text(body.subarray(at, headEnd));
    if (head === undefined) return fail("bad_headers");
    const lines = head.split("\r\n");
    if (lines.length > MAX_HEADER_LINES) return fail("bad_headers");
    let disposition: Map<string, string> | undefined;
    for (const line of lines) {
      if (Buffer.byteLength(line) > MAX_HEADER_BYTES) return fail("bad_headers");
      const colon = line.indexOf(":");
      if (colon < 1) return fail("bad_headers");
      const name = line.slice(0, colon).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      if (name === "content-disposition") {
        if (disposition !== undefined) return fail("bad_headers");
        disposition = dispositionOf(value);
        if (disposition === undefined) return fail("bad_disposition");
      } else if (name !== "content-type") {
        return fail("bad_headers");
      }
    }
    const field = disposition?.get("name");
    if (field === undefined || !FIELD_NAME.test(field) || FORBIDDEN.has(field)) {
      return fail("bad_field_name");
    }
    if (seen.has(field)) return fail("repeated_field");
    seen.add(field);
    const dataStart = headEnd + HEADER_END.length;
    const dataEnd = body.indexOf(between, dataStart);
    if (dataEnd < 0) return fail("no_closing_boundary");
    const data = body.subarray(dataStart, dataEnd);
    const fileName = disposition?.get("filename");
    if (fileName !== undefined) {
      // A file input left empty sends an empty name and no bytes.
      if (fileName !== "" || data.length > 0) {
        if (files.length >= limits.maxFiles) return fail("too_many_files");
        // A view of the body, not a copy: the body is held anyway (R1, 2026-12-16).
        files.push(Object.freeze({ field, fileName, bytes: data }));
      }
    } else {
      if (data.length > limits.maxFieldBytes) return fail("field_too_long");
      const value = text(data);
      if (value === undefined) return fail("bad_text");
      fields[field] = value;
    }
    at = dataEnd + between.length;
  }
  return {
    ok: true,
    fields: Object.freeze({ ...fields }),
    files: Object.freeze(files),
  };
}
