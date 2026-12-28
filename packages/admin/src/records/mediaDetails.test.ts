// @vitest-environment jsdom
// A recording's own details (T-141b, D-360): MP4 (its index at the start or
// the end), QuickTime, WebM and Matroska, MP3 (ID3v2, Xing, constant bit
// rate), WAV, FLAC, Ogg and AVI built here byte by byte; the length, codecs,
// frame size and bit rate; the title and recording date, never an encoding
// date; "needs converting" for what a browser can't play; quiet and bounded
// on broken or hostile files; and the plan's words and the template's fields.
// Every title and date is invented.
import { describe, expect, it } from "vitest";
import { parseMediaDetails, readMediaDetails, type ByteReader } from "@oculus/core/media-details";
import {
  NEEDS_CONVERTING,
  detailsText,
  durationText,
  fieldsFromDetails,
  hasDetails,
  mayBeRecording,
  readPhotoDetails,
  technicalText,
} from "./photoMetadata";

const enc = new TextEncoder();
type Part = Uint8Array | number[] | string;
const bytes = (...parts: Part[]): Uint8Array<ArrayBuffer> => {
  const arrays = parts.map((p) =>
    typeof p === "string" ? enc.encode(p) : p instanceof Uint8Array ? p : Uint8Array.from(p),
  );
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const le16 = (n: number) => [n & 255, (n >>> 8) & 255];
const box = (type: string, ...content: Part[]) => {
  const body = bytes(...content);
  return bytes(be32(body.length + 8), latin1(type), body);
};

/** A reader over bytes that counts what it was asked for. */
function reader(data: Uint8Array) {
  const asked: { offset: number; length: number }[] = [];
  const read: ByteReader = (offset, length) => {
    asked.push({ offset, length });
    return Promise.resolve(data.subarray(offset, offset + length));
  };
  return { read, asked };
}
const parse = (data: Uint8Array) => parseMediaDetails(reader(data).read, data.length);

// --- MP4 -------------------------------------------------------------------

const mvhd = (scale: number, duration: number) =>
  box("mvhd", [0, 0, 0, 0], be32(0), be32(0), be32(scale), be32(duration), new Uint8Array(80));
const tkhd = (width: number, height: number) =>
  box("tkhd", [0, 0, 0, 0], new Uint8Array(72), be32(width * 65536), be32(height * 65536));
const trak = (handler: string, format: string, size?: [number, number]) =>
  box(
    "trak",
    size === undefined ? new Uint8Array(0) : tkhd(size[0], size[1]),
    box(
      "mdia",
      box("hdlr", [0, 0, 0, 0], be32(0), latin1(handler), new Uint8Array(12)),
      box(
        "minf",
        box(
          "stbl",
          box("stsd", [0, 0, 0, 0], be32(1), be32(16), latin1(format), new Uint8Array(8)),
        ),
      ),
    ),
  );
const ilstItem = (type: string, text: string) => box(type, box("data", be32(1), be32(0), text));
const moov = (...extra: Uint8Array[]) =>
  box(
    "moov",
    mvhd(1000, 754_000),
    trak("vide", "avc1", [1920, 1080]),
    trak("soun", "mp4a"),
    ...extra,
  );
const udta = box(
  "udta",
  box(
    "meta",
    [0, 0, 0, 0],
    box("hdlr", new Uint8Array(25)),
    box("ilst", ilstItem("©nam", "An invented oral history"), ilstItem("©day", "1974-05-02")),
  ),
);
const ftyp = (brand: string) => box("ftyp", latin1(brand), be32(0), latin1(brand));

describe("MP4, M4A and QuickTime", () => {
  it("reads the length, codecs, frame size, title and date from an index at the start", async () => {
    const file = bytes(ftyp("isom"), moov(udta), box("mdat", new Uint8Array(5000)));
    const d = await parse(file);
    expect(d).toEqual({
      kind: "video",
      container: "MP4",
      durationSeconds: 754,
      bitRate: Math.round((file.length * 8) / 754),
      videoCodec: "H.264",
      audioCodec: "AAC",
      width: 1920,
      height: 1080,
      title: "An invented oral history",
      date: "1974-05-02",
      playable: true,
    });
  });

  it("finds an index at the end of the file by walking the boxes, reading only headers and the index", async () => {
    const big = new Uint8Array(3 * 1024 * 1024);
    const file = bytes(ftyp("mp42"), box("mdat", big), moov());
    const { read, asked } = reader(file);
    const d = await parseMediaDetails(read, file.length);
    expect(d?.durationSeconds).toBe(754);
    expect(d?.videoCodec).toBe("H.264");
    // The first megabyte, the index's header, then the index: never the media.
    expect(asked.reduce((n, a) => n + a.length, 0)).toBeLessThan(1024 * 1024 + 4096);
  });

  it("calls an M4A audio and QuickTime with HEVC something to convert", async () => {
    const m4a = await parse(
      bytes(ftyp("M4A "), box("moov", mvhd(44100, 44100 * 90), trak("soun", "mp4a"))),
    );
    expect(m4a).toMatchObject({
      kind: "audio",
      container: "M4A",
      audioCodec: "AAC",
      playable: true,
    });
    expect(m4a?.durationSeconds).toBe(90);
    const mov = await parse(
      bytes(ftyp("qt  "), box("moov", mvhd(600, 6000), trak("vide", "hvc1", [3840, 2160]))),
    );
    expect(mov).toMatchObject({
      kind: "video",
      container: "QuickTime",
      videoCodec: "H.265 (HEVC)",
      playable: false,
    });
    const hevc = await parse(bytes(ftyp("isom"), box("moov", mvhd(1, 10), trak("vide", "hev1"))));
    expect(hevc?.playable).toBe(false);
    const prores = await parse(bytes(ftyp("isom"), box("moov", trak("vide", "apch"))));
    expect(prores).toMatchObject({ videoCodec: "ProRes", playable: false });
  });

  it("leaves HEIC and AVIF images to the photo reader", async () => {
    expect(await parse(bytes(ftyp("heic"), box("mdat", new Uint8Array(10))))).toBeUndefined();
    expect(await parse(bytes(ftyp("avif"), box("mdat", new Uint8Array(10))))).toBeUndefined();
  });

  it("never reads an index past its cap, and stops on broken or looping boxes", async () => {
    // A moov claiming 100 MiB at the end: not read.
    const huge = bytes(ftyp("isom"), be32(100 * 1024 * 1024 + 8), latin1("moov"));
    const { read, asked } = reader(huge);
    const unread = await parseMediaDetails(read, 200 * 1024 * 1024);
    expect(unread).toMatchObject({ kind: "video", container: "MP4" });
    expect(unread?.durationSeconds).toBeUndefined();
    expect(asked.every((a) => a.length <= 1024 * 1024)).toBe(true);
    for (const broken of [
      bytes(ftyp("isom"), be32(4), latin1("free")), // smaller than its header
      bytes(ftyp("isom"), be32(0xffffff00), latin1("mdat")), // past the end
      bytes(ftyp("isom"), be32(1), latin1("mdat"), be32(0), be32(4)), // 64-bit size under its header
      bytes(ftyp("isom"), box("moov", be32(9), latin1("trak"), [1])), // a child past its parent
      bytes(ftyp("isom"), box("moov", box("mvhd", [1]))), // a short mvhd
    ]) {
      const d = await parse(broken);
      expect(d?.container).toBe("MP4");
      expect(d?.durationSeconds).toBeUndefined();
    }
  });
});

// --- WebM and Matroska -------------------------------------------------------

const ebmlId = (id: number) =>
  id > 0xffffff ? be32(id) : id > 0xffff ? be32(id).slice(1) : id > 0xff ? be32(id).slice(2) : [id];
const el = (id: number, ...content: Part[]) => {
  const body = bytes(...content);
  // An eight-byte size, as muxers write for elements they fill in later.
  return bytes(ebmlId(id), [0x01, 0, 0, 0, ...be32(body.length)], body);
};
const f64 = (n: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, n);
  return b;
};
const webm = (docType: string, video: string, audio: string, segmentSize?: "unknown") => {
  const segmentBody = bytes(
    el(
      0x1549a966,
      el(0x2ad7b1, [0x0f, 0x42, 0x40]),
      el(0x4489, f64(125_500)),
      el(0x7ba9, "An invented film"),
    ),
    el(
      0x1654ae6b,
      el(
        0xae,
        el(0x83, [1]),
        el(0x86, video),
        el(0xe0, el(0xb0, [0x02, 0x80]), el(0xba, [0x01, 0x68])),
      ),
      el(0xae, el(0x83, [2]), el(0x86, audio)),
    ),
    el(0x1f43b675, new Uint8Array(100)),
  );
  return bytes(
    el(0x1a45dfa3, el(0x4282, docType)),
    segmentSize === "unknown"
      ? bytes(be32(0x18538067), [0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], segmentBody)
      : el(0x18538067, segmentBody),
  );
};

describe("WebM and Matroska", () => {
  it("reads the length, codecs, frame size and title of a WebM", async () => {
    const file = webm("webm", "V_VP9", "A_OPUS");
    expect(await parse(file)).toEqual({
      kind: "video",
      container: "WebM",
      durationSeconds: 125.5,
      bitRate: Math.round((file.length * 8) / 125.5),
      videoCodec: "VP9",
      audioCodec: "Opus",
      width: 640,
      height: 360,
      title: "An invented film",
      playable: true,
    });
  });

  it("reads a segment of unknown size, and calls Matroska with H.264 something to convert", async () => {
    const d = await parse(webm("matroska", "V_MPEG4/ISO/AVC", "A_AAC", "unknown"));
    expect(d).toMatchObject({
      container: "Matroska",
      videoCodec: "H.264",
      audioCodec: "AAC",
      durationSeconds: 125.5,
      playable: false,
    });
  });

  it("is quiet on a cut-off or nonsense EBML file", async () => {
    const whole = webm("webm", "V_VP8", "A_VORBIS");
    for (let cut = 4; cut < whole.length; cut += 7) {
      const d = await parse(whole.subarray(0, cut));
      expect(d === undefined || d.container === "WebM" || d.container === "Matroska").toBe(true);
    }
    expect(await parse(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x00, 0x00]))).toMatchObject({
      container: "Matroska",
    });
  });
});

// --- MP3 ---------------------------------------------------------------------

const syncsafe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const id3Frame = (id: string, encoding: number, text: Uint8Array) =>
  bytes(latin1(id), syncsafe(text.length + 1), [0, 0], [encoding], text);
const id3 = (...frames: Uint8Array[]) => {
  const body = bytes(...frames);
  return bytes(latin1("ID3"), [4, 0, 0], syncsafe(body.length), body);
};
/** An MPEG-1 Layer III frame header (128 kbit/s, 44.1 kHz, stereo), then a Xing header. */
const mp3Frame = (xingFrames?: number) =>
  bytes(
    [0xff, 0xfb, 0x90, 0x00],
    new Uint8Array(32),
    xingFrames === undefined ? new Uint8Array(8) : bytes(latin1("Xing"), be32(1), be32(xingFrames)),
    new Uint8Array(400),
  );

describe("MP3", () => {
  it("reads ID3v2.4's title and recording date and a Xing header's length", async () => {
    const file = bytes(
      id3(
        id3Frame("TIT2", 3, enc.encode("Ein erfundenes Interview")),
        id3Frame("TDRC", 3, enc.encode("1974-05-02T10:00")),
      ),
      mp3Frame(3828),
    );
    const d = await parse(file);
    expect(d).toMatchObject({
      kind: "audio",
      container: "MP3",
      audioCodec: "MP3",
      title: "Ein erfundenes Interview",
      date: "1974-05-02",
      playable: true,
    });
    expect(d?.durationSeconds).toBeCloseTo((3828 * 1152) / 44100, 6);
  });

  it("reads UTF-16 titles and works out a constant bit rate's length", async () => {
    const utf16 = bytes(
      [0xff, 0xfe],
      Uint8Array.from(Array.from("Grandmother").flatMap((c) => le16(c.charCodeAt(0)))),
    );
    const frame = mp3Frame();
    const file = bytes(
      id3(id3Frame("TIT2", 1, utf16)),
      frame,
      new Uint8Array(160_000 - frame.length),
    );
    const d = await parse(file);
    expect(d?.title).toBe("Grandmother");
    // 160,000 bytes of 128 kbit/s: ten seconds.
    expect(d?.durationSeconds).toBeCloseTo(10, 1);
  });

  it("reads the length of one whose cover picture is larger than the start read (S-1703)", async () => {
    const cover = bytes(latin1("APIC"), syncsafe(1_500_000), [0, 0], new Uint8Array(1_500_000));
    const d = await parse(
      bytes(id3(id3Frame("TIT2", 3, enc.encode("An invented song")), cover), mp3Frame(3828)),
    );
    expect(d?.title).toBe("An invented song");
    expect(d?.durationSeconds).toBeCloseTo((3828 * 1152) / 44100, 6);
  });

  it("reads an MP3 with no tag, and is quiet on frames that run past the tag", async () => {
    expect(await parse(mp3Frame(100))).toMatchObject({ container: "MP3", playable: true });
    const lying = bytes(
      latin1("ID3"),
      [4, 0, 0],
      syncsafe(40),
      latin1("TIT2"),
      syncsafe(5000),
      [0, 0, 3],
      "x",
    );
    expect(await parse(lying)).toMatchObject({ container: "MP3" });
    expect((await parse(lying))?.title).toBeUndefined();
  });
});

// --- WAV, AVI, FLAC, Ogg -------------------------------------------------------

const chunk = (id: string, ...content: Part[]) => {
  const body = bytes(...content);
  return bytes(latin1(id), le32(body.length), body, body.length % 2 === 1 ? [0] : []);
};
const info = (id: string, text: string) => chunk(id, latin1(`${text}\u0000`));

describe("WAV, AVI, FLAC and Ogg", () => {
  it("reads a WAV's length from its data chunk and the title and date from LIST INFO after it", async () => {
    const fmt = chunk("fmt ", le16(1), le16(2), le32(48000), le32(48000 * 4), le16(4), le16(16));
    const data = chunk("data", new Uint8Array(48000 * 4 * 3));
    const list = chunk(
      "LIST",
      latin1("INFO"),
      info("INAM", "Invented church bells"),
      info("ICRD", "1961-12"),
    );
    const body = bytes(latin1("WAVE"), fmt, data, list);
    const file = bytes(latin1("RIFF"), le32(body.length), body);
    expect(await parse(file)).toMatchObject({
      kind: "audio",
      container: "WAV",
      audioCodec: "PCM",
      durationSeconds: 3,
      title: "Invented church bells",
      date: "1961-12",
      playable: true,
    });
  });

  it("names an AVI and says to convert it", async () => {
    const file = bytes(latin1("RIFF"), le32(100), latin1("AVI "), new Uint8Array(96));
    expect(await parse(file)).toEqual({ kind: "video", container: "AVI", playable: false });
  });

  it("reads FLAC's STREAMINFO and Vorbis comments", async () => {
    const rate = 44100;
    const total = rate * 61;
    const streaminfo = new Uint8Array(34);
    streaminfo[10] = (rate >> 12) & 0xff;
    streaminfo[11] = (rate >> 4) & 0xff;
    streaminfo[12] = ((rate & 0x0f) << 4) | (1 << 1);
    streaminfo[13] = 0x70;
    streaminfo.set(be32(total), 14);
    const comment = (text: string) => bytes(le32(enc.encode(text).length), text);
    const comments = bytes(
      le32(6),
      "vendor",
      le32(2),
      comment("TITLE=Invented hymn"),
      comment("date=1950"),
    );
    const file = bytes("fLaC", [0, 0, 0, 34], streaminfo, [0x84, 0, 0, comments.length], comments);
    expect(await parse(file)).toMatchObject({
      container: "FLAC",
      audioCodec: "FLAC",
      durationSeconds: 61,
      title: "Invented hymn",
      date: "1950",
      playable: true,
    });
  });

  it("reads an Ogg Opus file's length from its last page, and keeps Ogg to convert for now", async () => {
    const page = (granule: number, packet: Uint8Array) =>
      bytes("OggS", [0, 0], le32(granule), le32(0), new Uint8Array(12), [1, packet.length], packet);
    const head = bytes("OpusHead", [1, 2], le16(312), le32(48000), new Uint8Array(3));
    const file = bytes(
      page(0, head),
      new Uint8Array(2000),
      page(48000 * 20 + 312, new Uint8Array(10)),
    );
    expect(await parse(file)).toMatchObject({
      kind: "audio",
      container: "Ogg",
      audioCodec: "Opus",
      durationSeconds: 20,
      playable: false,
    });
    const theora = bytes(page(0, bytes([0x80], "theora", new Uint8Array(20))));
    expect(await parse(theora)).toMatchObject({ kind: "video", videoCodec: "Theora" });
  });

  it("gives nothing for files that aren't recordings", async () => {
    for (const other of [
      bytes([0xff, 0xd8, 0xff, 0xe0], new Uint8Array(20)),
      bytes("%PDF-1.4\n"),
      bytes("<html>"),
      new Uint8Array(0),
    ]) {
      expect(await parse(other)).toBeUndefined();
    }
  });
});

// --- In the batch upload's plan ---------------------------------------------

describe("in the plan and the fields", () => {
  it("reads only files that may be recordings, through readPhotoDetails, from a real Blob", async () => {
    const mp3 = bytes(id3(id3Frame("TIT2", 3, enc.encode("An invented interview"))), mp3Frame(38));
    expect(mayBeRecording(new File([mp3], "interview.MP3"))).toBe(true);
    expect(mayBeRecording(new File([mp3], "x", { type: "audio/mpeg" }))).toBe(true);
    expect(mayBeRecording(new File([mp3], "photo.jpg", { type: "image/jpeg" }))).toBe(false);
    const details = await readPhotoDetails(new File([mp3], "interview.mp3"));
    expect(details.title).toBe("An invented interview");
    expect(details.media?.container).toBe("MP3");
    expect(hasDetails(details)).toBe(true);
    // A file named like a recording that isn't one is read as any other file.
    const fake = await readPhotoDetails(new File(["not a recording"], "fake.mp3"));
    expect(fake.media).toBeUndefined();
    expect(await readMediaDetails(new File(["x"], "y"))).toBeUndefined();
  });

  it("says what a recording is, and when it must be converted", async () => {
    expect(durationText(0)).toBe("0 s");
    expect(durationText(45.4)).toBe("45 s");
    expect(durationText(754)).toBe("12 min 34 s");
    expect(durationText(3723)).toBe("1 h 2 min 3 s");
    expect(durationText(3600)).toBe("1 h");
    const mp4 = await parse(bytes(ftyp("isom"), moov(udta), box("mdat", new Uint8Array(5000))));
    if (mp4 === undefined) throw new Error("not read");
    expect(technicalText(mp4)).toMatch(
      /^MP4 video: H\.264 and AAC, 1920 × 1080, 12 min 34 s, \d+ kbit\/s$/,
    );
    const text = detailsText({ keywords: [], creators: [], title: "A", media: mp4 });
    expect(text).toContain("From the file: title “A” · MP4 video");
    expect(text).not.toContain(NEEDS_CONVERTING());
    const avi = await parse(bytes(latin1("RIFF"), le32(100), latin1("AVI "), new Uint8Array(96)));
    if (avi === undefined) throw new Error("not read");
    // Said apart, for every planned row (BatchUpload), not only new drafts.
    expect(detailsText({ keywords: [], creators: [], media: avi })).toBe(
      "From the file: AVI video.",
    );
    expect(avi.playable).toBe(false);
  });

  it("puts the length into an extent field and the technical line into a format field", async () => {
    const mp4 = await parse(bytes(ftyp("isom"), moov(udta), box("mdat", new Uint8Array(5000))));
    if (mp4 === undefined) throw new Error("not read");
    const dc = (element: string) => [{ standard: "dcterms", element }];
    const fields = [
      { key: "when", kind: "date", repeatable: false, standards: dc("date") },
      { key: "length", kind: "text", repeatable: false, standards: dc("extent") },
      { key: "tech", kind: "long_text", repeatable: false, maxLength: 20, standards: dc("format") },
    ];
    expect(
      fieldsFromDetails(fields, {
        keywords: [],
        creators: [],
        ...(mp4.date === undefined ? {} : { date: mp4.date }),
        media: mp4,
      }),
    ).toEqual({ when: "1974-05-02", length: "12 min 34 s", tech: "MP4 video: H.264 and" });
    // A template with no such fields gets nothing from the recording.
    expect(fieldsFromDetails([], { keywords: [], creators: [], media: mp4 })).toEqual({});
  });
});
