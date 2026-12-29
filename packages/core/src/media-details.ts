/**
 * A recording's own details (T-141b, D-360): its length, the formats inside
 * it, a video's frame size and the bit rate, and the title and recording
 * date someone wrote into it, read in the person's browser before a batch
 * upload (as T-115 reads photos, D-235), to fill a new draft's empty fields
 * and to say plainly when a file must be converted before a browser can
 * play it.
 *
 * **Where it runs.** In the browser, on the file the person chose, loaded
 * only when a batch holds a recording; and in the server's background job,
 * for a stored recording's technical metadata (S-591, D-771), when no
 * ffprobe is set up. Bounded: at most `READ_BYTES` at the start, one
 * box or chunk walk of at most `MAX_STEPS` steps, at most `MAX_INDEX_BYTES`
 * of an MP4's index read from wherever it sits, `MAX_TAIL_BYTES` of an Ogg's
 * end; every length is checked against what was read; anything that doesn't
 * parse gives what was read before it, never an error.
 *
 * **Which formats.** MP4, M4A and QuickTime (`moov`), WebM and Matroska
 * (EBML), MP3 (ID3v2, the first frame, Xing/Info and VBRI), WAV (`fmt`,
 * `data`, `LIST INFO`), FLAC (STREAMINFO, Vorbis comments), Ogg (Vorbis,
 * Opus, Theora) and AVI (named only).
 *
 * **Dates.** Only a date written as the recording's own (ID3 TDRC/TYER, an
 * MP4's `©day`, WAV's ICRD, a Vorbis DATE). Never the time a file was
 * encoded or muxed (an MP4's `mvhd`, a WebM's DateUTC): for a digitized tape
 * that is the day it was digitized, as EXIF's date is a scan's (D-235).
 */
import { edtfDate } from "./date-text.js";

export const READ_BYTES = 1024 * 1024;
export const MAX_INDEX_BYTES = 8 * 1024 * 1024;
export const MAX_TAIL_BYTES = 64 * 1024;
export const MAX_STEPS = 2000;
export const MAX_TEXT = 500;

export interface MediaDetails {
  readonly kind: "audio" | "video";
  /** MP4, M4A, QuickTime, WebM, Matroska, MP3, WAV, FLAC, Ogg or AVI. */
  readonly container: string;
  readonly durationSeconds?: number;
  readonly videoCodec?: string;
  readonly audioCodec?: string;
  readonly width?: number;
  readonly height?: number;
  /** Bits per second, over the whole file. */
  readonly bitRate?: number;
  readonly title?: string;
  /** An EDTF date: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
  readonly date?: string;
  /** Whether Oculus's player (T-141a) and every current browser play it as it is. */
  readonly playable: boolean;
}

/** Reads `length` bytes at `offset` (fewer at the end of the file). */
export type ByteReader = (offset: number, length: number) => Promise<Uint8Array>;

interface Found {
  kind?: "audio" | "video";
  container?: string;
  duration?: number;
  videoCodec?: string;
  audioCodec?: string;
  width?: number;
  height?: number;
  title?: string;
  date?: string;
}

const PLAYABLE_CONTAINERS = new Set(["MP4", "M4A", "WebM", "MP3", "WAV", "FLAC"]);
const PLAYABLE_VIDEO = new Set(["H.264", "VP8", "VP9", "AV1"]);
const PLAYABLE_AUDIO = new Set(["AAC", "MP3", "Opus", "Vorbis", "FLAC", "PCM"]);

const ascii = (b: Uint8Array, at: number, n: number): string =>
  String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b: Uint8Array, at: number): number =>
  ((b[at] ?? 0) * 0x1000000 +
    (((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0))) >>>
  0;
const u32le = (b: Uint8Array, at: number): number =>
  ((b[at + 3] ?? 0) * 0x1000000 +
    (((b[at + 2] ?? 0) << 16) | ((b[at + 1] ?? 0) << 8) | (b[at] ?? 0))) >>>
  0;
const u64 = (b: Uint8Array, at: number): number => u32(b, at) * 2 ** 32 + u32(b, at + 4);

/** Text cut to `MAX_TEXT`, control characters out; `undefined` when empty. */
export function cleanText(text: string): string | undefined {
  const t = Array.from(text)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 32 && c !== 127 && !(c >= 0x80 && c < 0xa0) && c !== 0xfeff;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return t === "" ? undefined : Array.from(t).slice(0, MAX_TEXT).join("");
}

const decode = (bytes: Uint8Array, label = "utf-8"): string =>
  new TextDecoder(label, { fatal: false }).decode(bytes);

// ---------------------------------------------------------------------------
// MP4, M4A and QuickTime

const MP4_VIDEO: Readonly<Record<string, string>> = {
  avc1: "H.264",
  avc3: "H.264",
  hvc1: "H.265 (HEVC)",
  hev1: "H.265 (HEVC)",
  av01: "AV1",
  vp09: "VP9",
  vp08: "VP8",
  mp4v: "MPEG-4 Part 2",
  apcn: "ProRes",
  apch: "ProRes",
  apcs: "ProRes",
  apco: "ProRes",
  ap4h: "ProRes",
  "dvc ": "DV",
  dvcp: "DV",
  jpeg: "Motion JPEG",
  mjpa: "Motion JPEG",
};
const MP4_AUDIO: Readonly<Record<string, string>> = {
  mp4a: "AAC",
  "ac-3": "AC-3",
  "ec-3": "E-AC-3",
  Opus: "Opus",
  fLaC: "FLAC",
  ".mp3": "MP3",
  lpcm: "PCM",
  sowt: "PCM",
  twos: "PCM",
  in24: "PCM",
  alac: "Apple Lossless",
};

interface Box {
  readonly type: string;
  /** The content's start and end within the bytes given. */
  readonly start: number;
  readonly end: number;
}

/** The boxes directly inside `bytes[from, to)`. */
function boxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to && out.length < MAX_STEPS) {
    let size = u32(bytes, at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = u64(bytes, at + 8);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) break;
    out.push({ type: ascii(bytes, at + 4, 4), start: at + header, end: at + size });
    at += size;
  }
  return out;
}

const child = (bytes: Uint8Array, box: Box | undefined, type: string): Box | undefined =>
  box === undefined ? undefined : boxes(bytes, box.start, box.end).find((b) => b.type === type);

/** An `ilst` item's text (`data` box: type and locale, then UTF-8). */
function ilstText(bytes: Uint8Array, item: Box | undefined): string | undefined {
  const data = child(bytes, item, "data");
  if (data === undefined || data.end - data.start < 8) return undefined;
  return cleanText(decode(bytes.subarray(data.start + 8, data.end)));
}

function readMoov(moov: Uint8Array, found: Found): void {
  const top = boxes(moov, 0, moov.length);
  const mvhd = top.find((b) => b.type === "mvhd");
  if (mvhd !== undefined && mvhd.end - mvhd.start >= 32) {
    const v1 = moov[mvhd.start] === 1;
    const scale = u32(moov, mvhd.start + (v1 ? 20 : 12));
    const length = v1 ? u64(moov, mvhd.start + 24) : u32(moov, mvhd.start + 16);
    if (scale > 0 && length > 0 && length !== 0xffffffff) found.duration = length / scale;
  }
  for (const trak of top.filter((b) => b.type === "trak")) {
    const mdia = child(moov, trak, "mdia");
    const hdlr = child(moov, mdia, "hdlr");
    const handler = hdlr === undefined ? "" : ascii(moov, hdlr.start + 8, 4);
    const stbl = child(moov, child(moov, mdia, "minf"), "stbl");
    const stsd = child(moov, stbl, "stsd");
    const format =
      stsd === undefined || stsd.end - stsd.start < 16 ? "" : ascii(moov, stsd.start + 12, 4);
    if (handler === "vide" && found.videoCodec === undefined) {
      found.videoCodec = MP4_VIDEO[format] ?? `“${cleanText(format) ?? "unknown"}”`;
      const tkhd = child(moov, trak, "tkhd");
      if (tkhd !== undefined) {
        const at = tkhd.start + (moov[tkhd.start] === 1 ? 88 : 76);
        if (at + 8 <= tkhd.end) {
          const width = Math.round(u32(moov, at) / 65536);
          const height = Math.round(u32(moov, at + 4) / 65536);
          if (width > 0 && height > 0) {
            found.width = width;
            found.height = height;
          }
        }
      }
    } else if (handler === "soun" && found.audioCodec === undefined) {
      found.audioCodec = MP4_AUDIO[format] ?? `“${cleanText(format) ?? "unknown"}”`;
    }
  }
  found.kind = found.videoCodec !== undefined ? "video" : "audio";
  // Embedded title and date: udta › meta › ilst (iTunes-style tags).
  const udta = top.find((b) => b.type === "udta");
  const meta = child(moov, udta, "meta");
  if (meta !== undefined) {
    // A full box in MP4 (version and flags first), a plain one in QuickTime.
    const inner = ascii(moov, meta.start + 4, 4) === "hdlr" ? meta.start : meta.start + 4;
    const ilst = boxes(moov, inner, meta.end).find((b) => b.type === "ilst");
    if (ilst !== undefined) {
      const items = boxes(moov, ilst.start, ilst.end);
      const title = ilstText(
        moov,
        items.find((b) => b.type === "©nam"),
      );
      const day = ilstText(
        moov,
        items.find((b) => b.type === "©day"),
      );
      if (title !== undefined) found.title = title;
      const date = day === undefined ? undefined : edtfDate(day);
      if (date !== undefined) found.date = date;
    }
  }
}

async function readMp4(read: ByteReader, size: number, head: Uint8Array, found: Found) {
  const brand = ascii(head, 8, 4);
  found.container =
    brand === "qt  "
      ? "QuickTime"
      : brand.startsWith("M4A") || brand.startsWith("M4B")
        ? "M4A"
        : "MP4";
  // The index (`moov`) is at the start of a file made for the web, often at
  // its end otherwise: walk the top-level boxes' headers to find it.
  let at = 0;
  for (let step = 0; step < MAX_STEPS && at + 8 <= size; step++) {
    const header = at + 16 <= head.length ? head.subarray(at, at + 16) : await read(at, 16);
    if (header.length < 8) return;
    let boxSize = u32(header, 0);
    let headerSize = 8;
    if (boxSize === 1) {
      if (header.length < 16) return;
      boxSize = u64(header, 8);
      headerSize = 16;
    } else if (boxSize === 0) {
      boxSize = size - at;
    }
    if (boxSize < headerSize || at + boxSize > size) return;
    if (ascii(header, 4, 4) === "moov") {
      const length = boxSize - headerSize;
      if (length > MAX_INDEX_BYTES) return;
      const start = at + headerSize;
      const moov =
        start + length <= head.length
          ? head.subarray(start, start + length)
          : await read(start, length);
      if (moov.length === length) readMoov(moov, found);
      return;
    }
    at += boxSize;
  }
}

// ---------------------------------------------------------------------------
// WebM and Matroska (EBML)

const MATROSKA_CODECS: readonly (readonly [string, string])[] = [
  ["V_VP8", "VP8"],
  ["V_VP9", "VP9"],
  ["V_AV1", "AV1"],
  ["V_MPEG4/ISO/AVC", "H.264"],
  ["V_MPEGH/ISO/HEVC", "H.265 (HEVC)"],
  ["V_THEORA", "Theora"],
  ["V_MPEG4/ISO", "MPEG-4 Part 2"],
  ["A_OPUS", "Opus"],
  ["A_VORBIS", "Vorbis"],
  ["A_AAC", "AAC"],
  ["A_FLAC", "FLAC"],
  ["A_MPEG/L3", "MP3"],
  ["A_PCM", "PCM"],
  ["A_AC3", "AC-3"],
  ["A_EAC3", "E-AC-3"],
];

/** An EBML variable-length number at `at`: its value and length (the ID keeps its marker). */
function vint(
  b: Uint8Array,
  at: number,
  keepMarker: boolean,
): { value: number; length: number } | undefined {
  const first = b[at];
  if (first === undefined || first === 0) return undefined;
  let length = 1;
  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length++;
  if (length > 8 || at + length > b.length) return undefined;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let i = 1; i < length; i++) {
    const byte = b[at + i] ?? 0;
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  // An unknown size (all ones) is -1.
  return { value: !keepMarker && allOnes ? -1 : value, length };
}

const uint = (b: Uint8Array, start: number, end: number): number => {
  let v = 0;
  for (let i = start; i < end && i < start + 7; i++) v = v * 256 + (b[i] ?? 0);
  return v;
};

function readEbml(b: Uint8Array, found: Found): void {
  let scale = 1_000_000;
  let rawDuration: number | undefined;
  let docType = "matroska";
  const tracks: { type: number; codec: string; width: number; height: number }[] = [];
  let steps = 0;
  // Containers whose children are read; everything else is skipped by size.
  const MASTER = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0]);
  const walk = (from: number, to: number, track?: (typeof tracks)[number]): void => {
    let at = from;
    while (at < to && steps++ < MAX_STEPS) {
      const id = vint(b, at, true);
      if (id === undefined) return;
      const size = vint(b, at + id.length, false);
      if (size === undefined) return;
      const start = at + id.length + size.length;
      const end = size.value < 0 ? to : Math.min(to, start + size.value);
      if (start > b.length) return;
      const e = id.value;
      if (e === 0x1f43b675) return; // the first Cluster: the media itself
      if (e === 0xae) {
        const entry = { type: 0, codec: "", width: 0, height: 0 };
        tracks.push(entry);
        walk(start, end, entry);
      } else if (MASTER.has(e)) {
        walk(start, end, track);
      } else if (e === 0x4282) docType = ascii(b, start, end - start);
      else if (e === 0x2ad7b1) scale = uint(b, start, end) || 1_000_000;
      else if (e === 0x4489 && end - start === 4)
        rawDuration = new DataView(b.buffer, b.byteOffset + start, 4).getFloat32(0);
      else if (e === 0x4489 && end - start === 8)
        rawDuration = new DataView(b.buffer, b.byteOffset + start, 8).getFloat64(0);
      else if (e === 0x7ba9) {
        const title = cleanText(decode(b.subarray(start, end)));
        if (title !== undefined) found.title = title;
      } else if (track !== undefined && e === 0x83) track.type = uint(b, start, end);
      else if (track !== undefined && e === 0x86)
        track.codec = ascii(b, start, Math.min(end - start, 64));
      else if (track !== undefined && e === 0xb0) track.width = uint(b, start, end);
      else if (track !== undefined && e === 0xba) track.height = uint(b, start, end);
      if (size.value < 0) return;
      at = end;
    }
  };
  walk(0, b.length);
  found.container = docType === "webm" ? "WebM" : "Matroska";
  if (rawDuration !== undefined && Number.isFinite(rawDuration) && rawDuration > 0) {
    found.duration = (rawDuration * scale) / 1e9;
  }
  const name = (codec: string) =>
    MATROSKA_CODECS.find(([id]) => codec.startsWith(id))?.[1] ?? cleanText(codec);
  const video = tracks.find((t) => t.type === 1);
  const audio = tracks.find((t) => t.type === 2);
  if (video !== undefined) {
    const codec = name(video.codec);
    if (codec !== undefined) found.videoCodec = codec;
    if (video.width > 0 && video.height > 0) {
      found.width = video.width;
      found.height = video.height;
    }
  }
  if (audio !== undefined) {
    const codec = name(audio.codec);
    if (codec !== undefined) found.audioCodec = codec;
  }
  found.kind = video === undefined && audio !== undefined ? "audio" : "video";
}

// ---------------------------------------------------------------------------
// MP3

const MP3_RATES: Readonly<Record<string, readonly number[]>> = {
  "1": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

/** An ID3 text frame's text: its encoding byte, then the text. */
function id3Text(frame: Uint8Array): string | undefined {
  const encoding = frame[0];
  const body = frame.subarray(1);
  const text =
    encoding === 0
      ? decode(body, "latin1")
      : encoding === 1
        ? decode(body, "utf-16")
        : encoding === 2
          ? decode(body, "utf-16be")
          : decode(body);
  // Several values are separated by a NUL: the first is kept.
  return cleanText(text.split("\u0000")[0] ?? "");
}

const syncsafe = (b: Uint8Array, at: number): number =>
  (((b[at] ?? 0) & 0x7f) << 21) |
  (((b[at + 1] ?? 0) & 0x7f) << 14) |
  (((b[at + 2] ?? 0) & 0x7f) << 7) |
  ((b[at + 3] ?? 0) & 0x7f);

/** How far past an MP3's tag its first frame is looked for. */
const MP3_FRAME_BYTES = 64 * 1024;

async function readMp3(read: ByteReader, b: Uint8Array, size: number, found: Found) {
  found.container = "MP3";
  found.kind = "audio";
  found.audioCodec = "MP3";
  let audioStart = 0;
  if (ascii(b, 0, 3) === "ID3") {
    const major = b[3] ?? 0;
    const flags = b[5] ?? 0;
    const tagSize = syncsafe(b, 6);
    audioStart = 10 + tagSize + (flags & 0x10 ? 10 : 0);
    // Unsynchronised tags (flag 0x80) and v2.2's short frames are left alone.
    if ((major === 3 || major === 4) && (flags & 0x80) === 0) {
      let at = 10;
      if (flags & 0x40) at += major === 4 ? syncsafe(b, 10) : 4 + u32(b, 10);
      const end = Math.min(b.length, 10 + tagSize);
      for (let step = 0; step < MAX_STEPS && at + 10 <= end; step++) {
        const id = ascii(b, at, 4);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const length = major === 4 ? syncsafe(b, at + 4) : u32(b, at + 4);
        const start = at + 10;
        if (length <= 0 || start + length > end) break;
        const frame = b.subarray(start, start + length);
        if (id === "TIT2") {
          const title = id3Text(frame);
          if (title !== undefined) found.title = title;
        } else if (id === "TDRC" || (id === "TYER" && found.date === undefined)) {
          const date = edtfDate(id3Text(frame) ?? "");
          if (date !== undefined) found.date = date;
        }
        at = start + length;
      }
    }
  }
  // The first frame: its header, then a Xing/Info or VBRI header for the count of frames.
  // Read from where the tag ends: a cover picture in it may be larger than the start read.
  const near = MP3_FRAME_BYTES + 64;
  const sound =
    audioStart + near <= b.length || b.length >= size
      ? b.subarray(audioStart, audioStart + near)
      : await read(audioStart, near);
  readMp3Frame(sound, size - audioStart, found);
}

/** The length, from the first frame in `b` of the `size` bytes of sound. */
function readMp3Frame(b: Uint8Array, size: number, found: Found): void {
  for (let at = 0; at + 4 <= Math.min(b.length, MP3_FRAME_BYTES); at++) {
    const h1 = b[at + 1] ?? 0;
    if (b[at] !== 0xff || (h1 & 0xe0) !== 0xe0) continue;
    const version = (h1 >> 3) & 3; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5
    const layer = (h1 >> 1) & 3; // 1: Layer III
    const h2 = b[at + 2] ?? 0;
    const rateIndex = h2 >> 4;
    const sampleIndex = (h2 >> 2) & 3;
    if (version === 1 || layer !== 1 || rateIndex === 0 || rateIndex === 15 || sampleIndex === 3)
      continue;
    const mpeg1 = version === 3;
    const sampleRate =
      ([44100, 48000, 32000][sampleIndex] ?? 44100) / (mpeg1 ? 1 : version === 2 ? 2 : 4);
    const bitRate = (MP3_RATES[mpeg1 ? "1" : "2"]?.[rateIndex] ?? 0) * 1000;
    const perFrame = mpeg1 ? 1152 : 576;
    const mono = (b[at + 3] ?? 0) >> 6 === 3;
    const xingAt = at + 4 + (mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17);
    const tag = ascii(b, xingAt, 4);
    let frames: number | undefined;
    if ((tag === "Xing" || tag === "Info") && (u32(b, xingAt + 4) & 1) === 1)
      frames = u32(b, xingAt + 8);
    else if (ascii(b, at + 36, 4) === "VBRI") frames = u32(b, at + 36 + 14);
    if (frames !== undefined && frames > 0) found.duration = (frames * perFrame) / sampleRate;
    else if (bitRate > 0) found.duration = ((size - at) * 8) / bitRate;
    return;
  }
}

// ---------------------------------------------------------------------------
// WAV and AVI (RIFF), FLAC, Ogg

async function readRiff(read: ByteReader, size: number, head: Uint8Array, found: Found) {
  if (ascii(head, 8, 4) === "AVI ") {
    found.container = "AVI";
    found.kind = "video";
    return;
  }
  found.container = "WAV";
  found.kind = "audio";
  let byteRate = 0;
  let dataSize: number | undefined;
  let at = 12;
  for (let step = 0; step < MAX_STEPS && at + 8 <= size; step++) {
    const header = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, 8);
    if (header.length < 8) break;
    const id = ascii(header, 0, 4);
    const length = u32le(header, 4);
    const start = at + 8;
    if (id === "fmt " && start + 16 <= head.length) {
      const format = (head[start] ?? 0) | ((head[start + 1] ?? 0) << 8);
      found.audioCodec =
        format === 1 || format === 3 || format === 0xfffe ? "PCM" : `format ${String(format)}`;
      byteRate = u32le(head, start + 8);
    } else if (id === "data") {
      dataSize = Math.min(length, size - start);
    } else if (id === "LIST" && length <= 64 * 1024) {
      const list =
        start + length <= head.length
          ? head.subarray(start, start + length)
          : await read(start, length);
      if (ascii(list, 0, 4) === "INFO") {
        let p = 4;
        while (p + 8 <= list.length) {
          const tag = ascii(list, p, 4);
          const n = u32le(list, p + 4);
          if (p + 8 + n > list.length) break;
          const text = cleanText(
            decode(list.subarray(p + 8, p + 8 + n), "latin1").split("\u0000")[0] ?? "",
          );
          if (tag === "INAM" && text !== undefined) found.title = text;
          if (tag === "ICRD" && text !== undefined) {
            const date = edtfDate(text);
            if (date !== undefined) found.date = date;
          }
          p += 8 + n + (n & 1);
        }
      }
    }
    at = start + length + (length & 1);
  }
  if (byteRate > 0 && dataSize !== undefined) found.duration = dataSize / byteRate;
}

/** Vorbis comments (FLAC, Ogg Vorbis): TITLE and DATE. */
function vorbisComments(b: Uint8Array, at: number, end: number, found: Found): void {
  const vendor = u32le(b, at);
  let p = at + 4 + vendor;
  if (p + 4 > end) return;
  const count = u32le(b, p);
  p += 4;
  for (let i = 0; i < count && i < MAX_STEPS && p + 4 <= end; i++) {
    const n = u32le(b, p);
    if (p + 4 + n > end) return;
    const text = decode(b.subarray(p + 4, p + 4 + n));
    const eq = text.indexOf("=");
    const key = text.slice(0, eq).toUpperCase();
    const value = cleanText(text.slice(eq + 1));
    if (eq > 0 && value !== undefined) {
      if (key === "TITLE" && found.title === undefined) found.title = value;
      if (key === "DATE" && found.date === undefined) {
        const date = edtfDate(value);
        if (date !== undefined) found.date = date;
      }
    }
    p += 4 + n;
  }
}

function readFlac(b: Uint8Array, found: Found): void {
  found.container = "FLAC";
  found.kind = "audio";
  found.audioCodec = "FLAC";
  let at = 4;
  for (let step = 0; step < MAX_STEPS && at + 4 <= b.length; step++) {
    const header = b[at] ?? 0;
    const type = header & 0x7f;
    const length = ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0);
    const start = at + 4;
    if (start + length > b.length) return;
    if (type === 0 && length >= 18) {
      const rate =
        ((b[start + 10] ?? 0) << 12) | ((b[start + 11] ?? 0) << 4) | ((b[start + 12] ?? 0) >> 4);
      const total = ((b[start + 13] ?? 0) & 0x0f) * 2 ** 32 + u32(b, start + 14);
      if (rate > 0 && total > 0) found.duration = total / rate;
    } else if (type === 4) {
      vorbisComments(b, start, start + length, found);
    }
    if (header & 0x80) return;
    at = start + length;
  }
}

async function readOgg(read: ByteReader, size: number, head: Uint8Array, found: Found) {
  found.container = "Ogg";
  // The first page's packet: after the header (27 bytes) and its segment table.
  const packet = 27 + (head[26] ?? 0);
  let sampleRate: number;
  let preSkip = 0;
  if (ascii(head, packet, 7) === "\u0001vorbis") {
    found.kind = "audio";
    found.audioCodec = "Vorbis";
    sampleRate = u32le(head, packet + 12);
  } else if (ascii(head, packet, 8) === "OpusHead") {
    found.kind = "audio";
    found.audioCodec = "Opus";
    sampleRate = 48000;
    preSkip = (head[packet + 10] ?? 0) | ((head[packet + 11] ?? 0) << 8);
  } else if (ascii(head, packet, 7) === "\u0080theora") {
    found.kind = "video";
    found.videoCodec = "Theora";
    return;
  } else {
    return;
  }
  // The length: the last page's granule position, in samples.
  const from = Math.max(0, size - MAX_TAIL_BYTES);
  const tail = await read(from, size - from);
  for (let at = tail.length - 27; at >= 0; at--) {
    if (tail[at] === 0x4f && ascii(tail, at, 4) === "OggS") {
      const granule = u32le(tail, at + 6) + u32le(tail, at + 10) * 2 ** 32;
      if (sampleRate > 0 && granule > preSkip) found.duration = (granule - preSkip) / sampleRate;
      return;
    }
  }
}

// ---------------------------------------------------------------------------

/** Whether the start of a file is one of the recordings read here. */
export function isRecording(head: Uint8Array): boolean {
  return (
    ascii(head, 4, 4) === "ftyp" ||
    (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) ||
    ascii(head, 0, 3) === "ID3" ||
    (head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2) ||
    (ascii(head, 0, 4) === "RIFF" && ["WAVE", "AVI "].includes(ascii(head, 8, 4))) ||
    ascii(head, 0, 4) === "fLaC" ||
    ascii(head, 0, 4) === "OggS"
  );
}

const IMAGE_BRANDS = /^(heic|heix|heim|heis|mif1|msf1|avif|avis)$/;

/** A recording's details, or `undefined` when it isn't one this reads. */
export async function parseMediaDetails(
  read: ByteReader,
  size: number,
): Promise<MediaDetails | undefined> {
  const head = await read(0, Math.min(size, READ_BYTES));
  if (!isRecording(head)) return undefined;
  if (ascii(head, 4, 4) === "ftyp" && IMAGE_BRANDS.test(ascii(head, 8, 4))) return undefined;
  const found: Found = {};
  try {
    if (ascii(head, 4, 4) === "ftyp") await readMp4(read, size, head, found);
    else if (head[0] === 0x1a) readEbml(head, found);
    else if (ascii(head, 0, 4) === "RIFF") await readRiff(read, size, head, found);
    else if (ascii(head, 0, 4) === "fLaC") readFlac(head, found);
    else if (ascii(head, 0, 4) === "OggS") await readOgg(read, size, head, found);
    else await readMp3(read, head, size, found);
  } catch {
    // A broken file gives what was read before the break.
  }
  if (found.container === undefined) return undefined;
  // Nothing read of the tracks: the container says (an M4A is sound, an MP4 film).
  const kind =
    found.kind ??
    (found.videoCodec !== undefined
      ? "video"
      : found.audioCodec !== undefined || found.container === "M4A"
        ? "audio"
        : "video");
  const duration =
    found.duration !== undefined &&
    Number.isFinite(found.duration) &&
    found.duration > 0 &&
    found.duration < 1e7
      ? found.duration
      : undefined;
  // A codec not read (an index past its cap) is no reason to ask for a conversion.
  const playable =
    PLAYABLE_CONTAINERS.has(found.container) &&
    (found.videoCodec === undefined ||
      (kind === "video" && PLAYABLE_VIDEO.has(found.videoCodec))) &&
    (found.audioCodec === undefined || PLAYABLE_AUDIO.has(found.audioCodec));
  return Object.freeze({
    kind,
    container: found.container,
    ...(duration === undefined
      ? {}
      : { durationSeconds: duration, bitRate: Math.round((size * 8) / duration) }),
    ...(found.videoCodec === undefined ? {} : { videoCodec: found.videoCodec }),
    ...(found.audioCodec === undefined ? {} : { audioCodec: found.audioCodec }),
    ...(found.width === undefined || found.height === undefined
      ? {}
      : { width: found.width, height: found.height }),
    ...(found.title === undefined ? {} : { title: found.title }),
    ...(found.date === undefined ? {} : { date: found.date }),
    playable,
  });
}

/** A file's recording details, read in this browser; `undefined` for anything else or an unreadable file. */
export async function readMediaDetails(file: Blob): Promise<MediaDetails | undefined> {
  const read: ByteReader = async (offset, length) => {
    const part = file.slice(offset, offset + length);
    const buffer =
      typeof part.arrayBuffer === "function"
        ? await part.arrayBuffer()
        : await new Response(part).arrayBuffer();
    return new Uint8Array(buffer);
  };
  try {
    return await parseMediaDetails(read, file.size);
  } catch {
    return undefined;
  }
}
