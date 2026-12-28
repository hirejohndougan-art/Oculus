// The files of a PastPerfect import, read from one upload (S-554): what a
// text file may be written in. Every person here is invented.
import { describe, expect, it } from "vitest";
import { readPastPerfectUpload } from "./pastperfect-files.js";

/** An upload of one file, as the browser sends it. */
function upload(name: string, content: Buffer) {
  const head = Buffer.from(JSON.stringify({ files: [{ name, size: content.length }] }));
  return readPastPerfectUpload(new Uint8Array(Buffer.concat([head, content])), head.length);
}

describe("a PastPerfect export's text files", () => {
  const text = "OBJECTID\tOBJNAME\tTITLE\r\n1990.1.1\tPhotograph\tJosé Peña’s café\r\n";
  const wide = Buffer.from(`\ufeff${text}`, "utf16le");

  it.each([
    ["UTF-8", Buffer.from(text, "utf8")],
    ["UTF-8 with its mark", Buffer.from(`\ufeff${text}`, "utf8")],
    // Excel's "Unicode Text", two bytes a character (S-1726).
    ["UTF-16, as Excel saves it", wide],
    ["UTF-16, the other way round", Buffer.from(wide).swap16()],
  ])("reads %s", (_name, content) => {
    const { files, tables } = upload("OBJECTS.txt", content);
    expect(files).toEqual([{ name: "OBJECTS.txt", kind: "objects", rows: 1 }]);
    expect(tables[0]?.table.header).toEqual(["OBJECTID", "OBJNAME", "TITLE"]);
    expect(tables[0]?.table.rows[0]).toEqual(["1990.1.1", "Photograph", "José Peña’s café"]);
  });
});
