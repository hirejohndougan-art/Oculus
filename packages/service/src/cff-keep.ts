/**
 * Makes the font program a PDF carries for one of the downloaded Chinese,
 * Japanese and Korean fonts (S-127d, D-840), from the font's own CFF table:
 *
 * - **Its glyphs are numbered as the PDF numbers them.** These fonts are
 *   CID-keyed: each glyph has a number of its own (its CID) that isn't its
 *   place in the file. pdf-lib writes places, and a viewer that follows the
 *   PDF rules reads them as CIDs and draws other letters. So the font's list
 *   of CIDs (its charset) is replaced by one where the two are the same.
 * - **Only the outlines used are kept**, every other one an empty glyph, so
 *   a form carries a few hundred kilobytes and not the whole font.
 *
 * Everything else (hints, subroutines, the glyphs' places) is as in the
 * font. Reads Adobe's Compact Font Format (Technical Note 5176) version 1
 * and only CID-keyed fonts; anything else throws. The bytes given are always
 * a font whose hash was checked (cjk-fonts.ts), never an upload.
 */

/** An INDEX: its items, and where it ends. */
interface Index {
  readonly items: Uint8Array[];
  readonly end: number;
}

const number = (bytes: Uint8Array, at: number, size: number): number => {
  if (at < 0 || at + size > bytes.length) throw new Error("The font's CFF table is cut short.");
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + (bytes[at + i] ?? 0);
  return value;
};

function readIndex(bytes: Uint8Array, at: number): Index {
  const count = number(bytes, at, 2);
  if (count === 0) return { items: [], end: at + 2 };
  const size = number(bytes, at + 2, 1);
  const data = at + 3 + (count + 1) * size - 1;
  const items: Uint8Array[] = [];
  let from = number(bytes, at + 3, size);
  for (let i = 1; i <= count; i += 1) {
    const to = number(bytes, at + 3 + i * size, size);
    if (to < from || data + to > bytes.length) throw new Error("The font's CFF table is damaged.");
    items.push(bytes.subarray(data + from, data + to));
    from = to;
  }
  return { items, end: data + from };
}

function writeIndex(items: readonly Uint8Array[]): Buffer {
  if (items.length === 0) return Buffer.from([0, 0]);
  const total = items.reduce((sum, x) => sum + x.length, 1);
  const size = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
  const head = Buffer.alloc(3 + (items.length + 1) * size);
  head.writeUInt16BE(items.length, 0);
  head.writeUInt8(size, 2);
  let offset = 1;
  head.writeUIntBE(offset, 3, size);
  items.forEach((item, i) => {
    offset += item.length;
    head.writeUIntBE(offset, 3 + (i + 1) * size, size);
  });
  return Buffer.concat([head, ...items]);
}

/** One entry of a DICT: its operator (escaped ones as 1200 + the second byte) and operands. */
interface Entry {
  readonly op: number;
  /** The operands as written, kept for the entries that don't change. */
  readonly raw: Uint8Array;
  /** Their values where they are whole numbers (a real number is NaN). */
  readonly values: readonly number[];
}

function readDict(bytes: Uint8Array): Entry[] {
  const entries: Entry[] = [];
  let at = 0;
  let start = 0;
  let values: number[] = [];
  while (at < bytes.length) {
    const b = number(bytes, at, 1);
    if (b <= 21) {
      const raw = bytes.subarray(start, at);
      const op = b === 12 ? 1200 + number(bytes, at + 1, 1) : b;
      at += b === 12 ? 2 : 1;
      entries.push({ op, raw, values });
      start = at;
      values = [];
    } else if (b === 28) {
      values.push((number(bytes, at + 1, 2) << 16) >> 16);
      at += 3;
    } else if (b === 29) {
      values.push(number(bytes, at + 1, 4) | 0);
      at += 5;
    } else if (b === 30) {
      at += 1;
      while ((number(bytes, at, 1) & 0x0f) !== 0x0f && number(bytes, at, 1) >> 4 !== 0x0f) at += 1;
      at += 1;
      values.push(NaN);
    } else if (b >= 32 && b <= 246) {
      values.push(b - 139);
      at += 1;
    } else if (b >= 247 && b <= 250) {
      values.push((b - 247) * 256 + number(bytes, at + 1, 1) + 108);
      at += 2;
    } else if (b >= 251 && b <= 254) {
      values.push(-(b - 251) * 256 - number(bytes, at + 1, 1) - 108);
      at += 2;
    } else throw new Error("The font's CFF table has a number it shouldn't.");
  }
  return entries;
}

/** A DICT written again, `changed` operators with new whole numbers, each always five bytes. */
function writeDict(entries: readonly Entry[], changed: ReadonlyMap<number, readonly number[]>) {
  const parts: Buffer[] = [];
  for (const { op, raw } of entries) {
    const values = changed.get(op);
    if (values === undefined) parts.push(Buffer.from(raw));
    for (const value of values ?? []) {
      const operand = Buffer.alloc(5);
      operand.writeUInt8(29, 0);
      operand.writeInt32BE(value, 1);
      parts.push(operand);
    }
    parts.push(Buffer.from(op >= 1200 ? [12, op - 1200] : [op]));
  }
  return Buffer.concat(parts);
}

const CHARSET = 15;
const CHAR_STRINGS = 17;
const PRIVATE = 18;
const SUBRS = 19;
const ROS = 1230;
const FD_ARRAY = 1236;
const FD_SELECT = 1237;

/** The CFF table of an OpenType font. */
export function cffTableOf(font: Uint8Array): Uint8Array {
  const tables = number(font, 4, 2);
  for (let i = 0; i < tables; i += 1) {
    const at = 12 + i * 16;
    if (Buffer.from(font.subarray(at, at + 4)).toString("latin1") !== "CFF ") continue;
    const offset = number(font, at + 8, 4);
    const length = number(font, at + 12, 4);
    if (offset + length > font.length) throw new Error("The font is cut short.");
    return font.subarray(offset, offset + length);
  }
  throw new Error("The font has no CFF table.");
}

/**
 * The font program to put in a PDF: `cff` with only the outlines of `glyphs`
 * (and the first, which stands for a missing letter), each glyph's CID the
 * same as its place.
 */
export function cffKeeping(cff: Uint8Array, glyphs: ReadonlySet<number>): Uint8Array {
  const headerSize = number(cff, 2, 1);
  if (number(cff, 0, 1) !== 1) throw new Error("The font's CFF table isn't version 1.");
  const names = readIndex(cff, headerSize);
  const tops = readIndex(cff, names.end);
  const strings = readIndex(cff, tops.end);
  const globals = readIndex(cff, strings.end);
  const top = readDict(tops.items[0] ?? new Uint8Array());
  const topValue = (op: number): number => {
    const value = top.find((e) => e.op === op)?.values[0];
    if (value === undefined || !Number.isSafeInteger(value)) {
      throw new Error("The font isn't a CID-keyed one.");
    }
    return value;
  };
  if (tops.items.length !== 1 || !top.some((e) => e.op === ROS)) {
    throw new Error("The font isn't a CID-keyed one.");
  }

  // The outlines: an unused one is "endchar" alone, so every glyph keeps its place.
  const empty = Uint8Array.of(14);
  const outlines = readIndex(cff, topValue(CHAR_STRINGS)).items;
  const count = outlines.length;
  const charStrings = writeIndex(
    outlines.map((outline, id) => (id === 0 || glyphs.has(id) ? outline : empty)),
  );

  // CID 1 to the last, in order: one range of format 2.
  const charset = Buffer.alloc(5);
  charset.writeUInt8(2, 0);
  charset.writeUInt16BE(1, 1);
  charset.writeUInt16BE(Math.max(0, count - 2), 3);

  // Which private dictionary each glyph uses: as it was.
  const selectAt = topValue(FD_SELECT);
  const format = number(cff, selectAt, 1);
  if (format !== 0 && format !== 3) throw new Error("The font's CFF table is damaged.");
  const selectLength = format === 0 ? 1 + count : 5 + number(cff, selectAt + 1, 2) * 3;
  const select = Buffer.from(cff.subarray(selectAt, selectAt + selectLength));

  // Each private dictionary, with its subroutines straight after it.
  const fonts = readIndex(cff, topValue(FD_ARRAY)).items.map((bytes) => {
    const dict = readDict(bytes);
    const [size = 0, offset = 0] = dict.find((e) => e.op === PRIVATE)?.values ?? [];
    const own = readDict(cff.subarray(offset, offset + size));
    const subrs = own.find((e) => e.op === SUBRS)?.values[0];
    if (subrs === undefined) return { dict, size, bytes: Buffer.from(cff.subarray(offset, offset + size)) }; // prettier-ignore
    const length = writeDict(own, new Map([[SUBRS, [0]]])).length;
    return {
      dict,
      size: length,
      bytes: Buffer.concat([
        writeDict(own, new Map([[SUBRS, [length]]])),
        writeIndex(readIndex(cff, offset + subrs).items),
      ]),
    };
  });

  // Numbers that say where a part is always take five bytes, so the sizes
  // are known before the places are.
  const topWith = (at: { charset: number; select: number; outlines: number; fonts: number }) =>
    writeIndex([
      writeDict(
        top,
        new Map([
          [CHARSET, [at.charset]],
          [FD_SELECT, [at.select]],
          [CHAR_STRINGS, [at.outlines]],
          [FD_ARRAY, [at.fonts]],
        ]),
      ),
    ]);
  const fontsWith = (offsets: readonly number[]) =>
    writeIndex(
      fonts.map((f, i) => writeDict(f.dict, new Map([[PRIVATE, [f.size, offsets[i] ?? 0]]]))),
    );
  const before = Buffer.from(cff.subarray(0, headerSize));
  const nameIndex = writeIndex(names.items);
  const after = Buffer.concat([writeIndex(strings.items), writeIndex(globals.items)]);
  const topSize = topWith({ charset: 0, select: 0, outlines: 0, fonts: 0 }).length;
  const charsetAt = before.length + nameIndex.length + topSize + after.length;
  const newSelectAt = charsetAt + charset.length;
  const outlinesAt = newSelectAt + select.length;
  const fontsAt = outlinesAt + charStrings.length;
  let next = fontsAt + fontsWith([]).length;
  const offsets = fonts.map((f) => {
    const here = next;
    next += f.bytes.length;
    return here;
  });
  return new Uint8Array(
    Buffer.concat([
      before,
      nameIndex,
      topWith({ charset: charsetAt, select: newSelectAt, outlines: outlinesAt, fonts: fontsAt }),
      after,
      charset,
      select,
      charStrings,
      fontsWith(offsets),
      ...fonts.map((f) => f.bytes),
    ]),
  );
}
