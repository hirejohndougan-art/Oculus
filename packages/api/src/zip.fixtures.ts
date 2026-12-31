/**
 * Makes ZIP files for tests of a reader that takes them from outside: as
 * ordinary tools write them, and as someone hostile might (S-525).
 */
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipPart {
  readonly name: string;
  readonly data?: Uint8Array;
  readonly deflate?: boolean;
  /** The Unix mode, file type and all (0o120777 a link). */
  readonly mode?: number;
  /** The unpacked size it claims, when not the true one. */
  readonly claims?: number;
  readonly crc?: number;
  /** General purpose flags (1: encrypted). */
  readonly flags?: number;
  readonly method?: number;
  /** Points at the bytes of the part at this place in the list: overlapping entries. */
  readonly sameAs?: number;
  /** Writes its sizes in a ZIP64 field, and 0 with a data descriptor in its own header. */
  readonly wide?: boolean;
}

export interface ZipShape {
  readonly comment?: string;
  /** Writes the ZIP64 end records. */
  readonly wide?: boolean;
  /** How many entries it claims to have. */
  readonly count?: number;
}

export function makeZip(parts: readonly ZipPart[], shape: ZipShape = {}): Buffer {
  const out: Buffer[] = [];
  const places: { offset: number; packed: number }[] = [];
  const central: Buffer[] = [];
  let at = 0;
  const add = (bytes: Buffer): void => {
    out.push(bytes);
    at += bytes.length;
  };
  for (const part of parts) {
    const data = Buffer.from(part.data ?? new Uint8Array());
    const method = part.method ?? (part.deflate === true ? 8 : 0);
    const body = part.deflate === true ? deflateRawSync(data) : data;
    const name = Buffer.from(part.name, "utf8");
    const size = part.claims ?? data.length;
    const crc = part.crc ?? crc32(data);
    const flags = (part.flags ?? 0) | (part.wide === true ? 8 : 0);
    let place = { offset: at, packed: body.length };
    if (part.sameAs !== undefined) place = places[part.sameAs] ?? place;
    else {
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(flags, 6);
      local.writeUInt16LE(method, 8);
      if (part.wide !== true) {
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(size, 22);
      }
      local.writeUInt16LE(name.length, 26);
      add(Buffer.concat([local, name, body]));
      if (part.wide === true) add(Buffer.alloc(24));
    }
    places.push(place);
    const extra = Buffer.alloc(part.wide === true ? 28 : 0);
    if (part.wide === true) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(size), 4);
      extra.writeBigUInt64LE(BigInt(place.packed), 12);
      extra.writeBigUInt64LE(BigInt(place.offset), 20);
    }
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 45, 4);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(part.wide === true ? 0xffffffff : place.packed, 20);
    entry.writeUInt32LE(part.wide === true ? 0xffffffff : size, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(extra.length, 30);
    entry.writeUInt32LE(((part.mode ?? 0o100644) << 16) >>> 0, 38);
    entry.writeUInt32LE(part.wide === true ? 0xffffffff : place.offset, 42);
    central.push(entry, name, extra);
  }
  const directory = Buffer.concat(central);
  const start = at;
  const count = shape.count ?? parts.length;
  add(directory);
  if (shape.wide === true) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeBigUInt64LE(BigInt(count), 24);
    record.writeBigUInt64LE(BigInt(count), 32);
    record.writeBigUInt64LE(BigInt(directory.length), 40);
    record.writeBigUInt64LE(BigInt(start), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(at), 8);
    locator.writeUInt32LE(1, 16);
    add(Buffer.concat([record, locator]));
  }
  const comment = Buffer.from(shape.comment ?? "", "utf8");
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(shape.wide === true ? 0xffff : count, 8);
  end.writeUInt16LE(shape.wide === true ? 0xffff : count, 10);
  end.writeUInt32LE(shape.wide === true ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(shape.wide === true ? 0xffffffff : start, 16);
  end.writeUInt16LE(comment.length, 20);
  add(Buffer.concat([end, comment]));
  return Buffer.concat(out);
}

/** The files of an archive `writeZip` made, by name: read from its local headers in order. */
export function zipEntries(zip: Buffer): Record<string, Buffer> {
  const found: Record<string, Buffer> = {};
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const size = zip.readUInt32LE(at + 18);
    const nameEnd = at + 30 + zip.readUInt16LE(at + 26);
    const start = nameEnd + zip.readUInt16LE(at + 28);
    const body = zip.subarray(start, start + size);
    found[zip.toString("latin1", at + 30, nameEnd)] =
      zip.readUInt16LE(at + 8) === 8 ? inflateRawSync(body) : Buffer.from(body);
    at = start + size;
  }
  return found;
}
