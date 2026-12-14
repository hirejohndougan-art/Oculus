/**
 * A WOFF 1.0 font file as the plain TrueType (sfnt) file it was made from
 * (S-127b, D-537): the tables inflated and laid out again. pdf-lib embeds a
 * font it doesn't subset byte for byte, and a PDF can carry TrueType but
 * not WOFF, so the Arabic font (embedded whole) is turned back first.
 * Only the bundled font files are given here, each checked against
 * FONTS.json first; anything else that isn't a well-formed WOFF is refused.
 */
import { inflateSync } from "node:zlib";

const WOFF_SIGNATURE = 0x774f4646; // "wOFF"
const HEADER = 44;
const DIRECTORY_ENTRY = 20;

/** The sfnt bytes of a WOFF 1.0 file, or an error for anything that isn't one. */
export function woffToSfnt(woff: Uint8Array): Uint8Array {
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (woff.byteLength < HEADER || view.getUint32(0) !== WOFF_SIGNATURE) {
    throw new Error("Not a WOFF font file.");
  }
  const flavor = view.getUint32(4);
  const count = view.getUint16(12);
  if (count === 0 || HEADER + count * DIRECTORY_ENTRY > woff.byteLength) {
    throw new Error("The WOFF font file's table directory is damaged.");
  }
  const tables: { tag: number; offset: number; length: number; original: number; sum: number }[] =
    [];
  for (let i = 0; i < count; i += 1) {
    const at = HEADER + i * DIRECTORY_ENTRY;
    const table = {
      tag: view.getUint32(at),
      offset: view.getUint32(at + 4),
      length: view.getUint32(at + 8),
      original: view.getUint32(at + 12),
      sum: view.getUint32(at + 16),
    };
    if (table.offset + table.length > woff.byteLength || table.length > table.original) {
      throw new Error("A table in the WOFF font file is damaged.");
    }
    tables.push(table);
  }
  let size = 12 + 16 * count;
  for (const table of tables) size += (table.original + 3) & ~3;
  const out = new Uint8Array(size);
  const write = new DataView(out.buffer);
  let selector = 0;
  while (1 << (selector + 1) <= count) selector += 1;
  write.setUint32(0, flavor);
  write.setUint16(4, count);
  write.setUint16(6, 16 << selector);
  write.setUint16(8, selector);
  write.setUint16(10, count * 16 - (16 << selector));
  let at = 12 + 16 * count;
  tables.forEach((table, i) => {
    const stored = woff.subarray(table.offset, table.offset + table.length);
    const data =
      table.length < table.original
        ? inflateSync(stored, { maxOutputLength: table.original })
        : stored;
    if (data.byteLength !== table.original) {
      throw new Error("A table in the WOFF font file is damaged.");
    }
    const entry = 12 + i * 16;
    write.setUint32(entry, table.tag);
    write.setUint32(entry + 4, table.sum);
    write.setUint32(entry + 8, at);
    write.setUint32(entry + 12, table.original);
    out.set(data, at);
    at += (table.original + 3) & ~3;
  });
  return out;
}
