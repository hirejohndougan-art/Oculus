// Stored files' technical metadata (S-591, D-771): the size, colour and bit
// depth of every image format Oculus reads, the EXIF, IPTC and XMP in one, a
// recording's length and shape, a PDF's version; what a tool answered laid
// over it; what couldn't be read said; and broken or hostile files never an
// error, whatever is cut or changed. Every name and place is invented.
import { describe, expect, it } from "vitest";
import { TECHNICAL_FIXTURES } from "./technical-metadata.fixtures.js";
import {
  MAX_LIST,
  MAX_TECHNICAL_JSON,
  MAX_TEXT,
  fromExiftool,
  fromFfprobe,
  laidOver,
  readTechnical,
  technicalKind,
  withUnread,
  type TechnicalMetadata,
} from "./technical-metadata.js";

const read = (bytes: Uint8Array, mediaType: string): Promise<TechnicalMetadata> =>
  readTechnical(
    (at, length) => Promise.resolve(bytes.subarray(at, at + length)),
    bytes.length,
    mediaType,
  );
const file = (name: string): { bytes: Uint8Array; mediaType: string } => {
  const found = TECHNICAL_FIXTURES[name];
  if (found === undefined) throw new Error(name);
  return {
    bytes: Uint8Array.from(atob(found.base64), (c) => c.charCodeAt(0)),
    mediaType: found.mediaType,
  };
};
const fixture = (name: string) => read(file(name).bytes, file(name).mediaType);
const latin = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const le = (n: number, bytes: number): number[] =>
  Array.from({ length: bytes }, (_, i) => Math.floor(n / 256 ** i) % 256);
const be = (n: number, bytes: number): number[] => le(n, bytes).reverse();

describe("readTechnical (S-591): images", () => {
  it("reads a photo's size, resolution and what was written in it", async () => {
    expect(await fixture("photo.jpg")).toEqual({
      image: {
        width: 24,
        height: 16,
        bitsPerSample: 8,
        samplesPerPixel: 3,
        colorSpace: "YCbCr",
        compression: "JPEG",
        xResolution: 300,
        yResolution: 300,
      },
      embedded: {
        exif: {
          Make: "Inventa",
          Artist: "A. Invented",
          ExposureTime: 0.01,
          ExifVersion: "0232",
          ColorSpace: 65535,
          GPSLatitude: 29.5,
          GPSLongitude: -95.25,
        },
        iptc: { Keywords: ["depot", "picnic"], City: "Inventedville" },
        xmp: {
          "dc:creator": ["Ann Invented"],
          "dc:title": "An invented title",
          "photoshop:DateCreated": "1928-06",
        },
      },
      unread: [],
    });
  });

  it("reads every image format's size, depth and colour", async () => {
    const shape = async (name: string) => {
      const { image } = await fixture(name);
      return [
        image?.width,
        image?.height,
        image?.bitsPerSample,
        image?.samplesPerPixel,
        image?.colorSpace,
      ];
    };
    expect(await shape("cmyk.jpg")).toEqual([24, 16, 8, 4, "CMYK"]);
    expect(await shape("deep.png")).toEqual([24, 16, 16, 3, "RGB"]);
    expect(await shape("pic.webp")).toEqual([24, 16, 8, 3, "RGB"]);
    expect(await shape("lossless.webp")).toEqual([24, 16, 8, 3, "RGB"]);
    expect(await shape("pic.jp2")).toEqual([24, 16, 2, 3, "RGB"]);
    expect((await shape("pic.gif")).slice(0, 2)).toEqual([24, 16]);
    expect((await shape("pic.bmp")).slice(0, 2)).toEqual([24, 16]);
    expect((await shape("pic.ico")).slice(0, 2)).toEqual([24, 16]);
    expect(await shape("pic.psd")).toEqual([24, 16, 8, 1, "indexed colour"]);
    for (const name of Object.keys(TECHNICAL_FIXTURES)) {
      expect((await fixture(name)).unread).toEqual([]);
    }
  });

  it("counts a TIFF's pages, once each when its directories loop", async () => {
    const { image } = await fixture("three.tif");
    expect(image).toMatchObject({
      pages: 3,
      width: 24,
      height: 16,
      compression: "LZW",
      xResolution: 300,
    });
    // One directory, whose "next" is itself.
    const loop = Uint8Array.from([
      ...latin("II*\0"),
      ...le(8, 4),
      ...le(2, 2),
      ...[...le(256, 2), ...le(4, 2), ...le(1, 4), ...le(640, 4)],
      ...[...le(257, 2), ...le(4, 2), ...le(1, 4), ...le(480, 4)],
      ...le(8, 4),
    ]);
    expect((await read(loop, "image/tiff")).image).toMatchObject({
      width: 640,
      height: 480,
      pages: 1,
      bitsPerSample: 1,
    });
  });

  it("reads HEIF's largest image and its bit depth", async () => {
    const box = (type: string, ...content: number[][]): number[] => {
      const body = content.flat();
      return [...be(body.length + 8, 4), ...latin(type), ...body];
    };
    const size = (w: number, h: number) => box("ispe", be(0, 4), be(w, 4), be(h, 4));
    const heif = Uint8Array.from([
      ...box("ftyp", latin("heic"), be(0, 4)),
      ...box(
        "meta",
        be(0, 4),
        box(
          "iprp",
          box("ipco", size(512, 512), size(4032, 3024), box("pixi", be(0, 4), [3, 8, 8, 8])),
        ),
      ),
    ]);
    expect((await read(heif, "image/heic")).image).toEqual({
      width: 4032,
      height: 3024,
      samplesPerPixel: 3,
      bitsPerSample: 8,
    });
  });

  it("says what it couldn't read, and never fails, whatever is cut or changed", async () => {
    expect(await read(Uint8Array.from([1, 2, 3, 4]), "image/x-invented")).toEqual({
      unread: [{ part: "image", why: "unsupported" }],
    });
    expect((await read(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg")).unread).toEqual([
      { part: "image", why: "damaged" },
    ]);
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (const name of Object.keys(TECHNICAL_FIXTURES)) {
      const { bytes, mediaType } = file(name);
      for (let n = 0; n < 40; n++) {
        const broken = bytes.slice(0, 1 + Math.floor(random() * bytes.length));
        for (let k = 0; k < 4; k++) {
          broken[Math.floor(random() * broken.length)] = Math.floor(random() * 256);
        }
        const found = await read(broken, mediaType);
        expect(Array.isArray(found.unread)).toBe(true);
        expect(JSON.stringify(found).length).toBeLessThanOrEqual(MAX_TECHNICAL_JSON);
      }
    }
  });

  it("keeps what is written in a file short, and leaves it out when it is too much", async () => {
    const iptc = (set: number, value: string) => [
      0x1c,
      2,
      set,
      ...be(value.length, 2),
      ...latin(value),
    ];
    const jpeg = (data: number[]) => {
      const resource = [
        ...latin("Photoshop 3.0\0"),
        ...latin("8BIM"),
        4,
        4,
        0,
        0,
        ...be(data.length, 4),
        ...data,
      ];
      return Uint8Array.from([
        ...[0xff, 0xd8, 0xff, 0xed, ...be(resource.length + 2, 2), ...resource],
        ...[0xff, 0xc0, ...be(11, 2), 8, ...be(5, 2), ...be(9, 2), 1, 1, 17, 0],
        ...[0xff, 0xd9],
      ]);
    };
    const words = Array.from({ length: 80 }, (_, i) => iptc(25, `word ${String(i)}`)).flat();
    const found = await read(
      jpeg([...iptc(120, `a\u0007b ${"x".repeat(900)}`), ...words]),
      "image/jpeg",
    );
    expect(found.embedded?.iptc?.Keywords).toHaveLength(MAX_LIST);
    const caption = found.embedded?.iptc?.["Caption-Abstract"];
    expect(caption).toMatch(/^a b x+$/);
    expect(caption).toHaveLength(MAX_TEXT);
    const huge = Array.from({ length: 50 }, () => "y".repeat(500));
    const over = laidOver(found, { embedded: { xmp: { a: huge, b: huge, c: huge } } });
    expect(over.embedded).toBeUndefined();
    expect(over.unread).toEqual([{ part: "embedded", why: "too_large" }]);
    expect(over.image).toMatchObject({ width: 9, height: 5, colorSpace: "greyscale" });
  });
});

describe("readTechnical (S-591): documents and recordings", () => {
  it("reads a PDF's version, and leaves its pages to a counter", async () => {
    expect(await read(Uint8Array.from(latin("%PDF-1.5\n%x")), "application/pdf")).toEqual({
      document: { version: "1.5" },
      unread: [],
    });
    expect((await read(Uint8Array.from(latin("hello")), "application/pdf")).unread).toEqual([
      { part: "document", why: "damaged" },
    ]);
  });

  it("reads a WAVE's length, sample rate, channels and bits a sample", async () => {
    const wave = Uint8Array.from([
      ...latin("RIFF"),
      ...le(36 + 28800, 4),
      ...latin("WAVEfmt "),
      ...le(16, 4),
      ...[...le(1, 2), ...le(2, 2), ...le(48000, 4), ...le(288000, 4), ...le(6, 2), ...le(24, 2)],
      ...latin("data"),
      ...le(28800, 4),
      ...new Array<number>(28800).fill(0),
    ]);
    expect((await read(wave, "audio/wav")).recording).toEqual({
      container: "WAV",
      durationSeconds: 0.1,
      bitRate: 2307520,
      audio: { codec: "PCM", sampleRate: 48000, channels: 2, bitsPerSample: 24 },
    });
  });

  it("reads nothing in text and packages, and says a sound file it doesn't know", async () => {
    expect(technicalKind("text/plain")).toBeUndefined();
    expect(technicalKind("image/svg+xml")).toBeUndefined();
    expect(await read(Uint8Array.from(latin("hello")), "text/plain")).toEqual({ unread: [] });
    expect((await read(Uint8Array.from(latin("hello")), "audio/midi")).unread).toEqual([
      { part: "recording", why: "unsupported" },
    ]);
  });
});

describe("what a tool answered (S-591)", () => {
  it("takes exiftool's sizes and what is written in the file, never the file's own path or layout", () => {
    const answer = fromExiftool([
      {
        SourceFile: "-",
        "ExifTool:ExifToolVersion": 12.76,
        "System:FileInodeChangeDate": "2026:12:23",
        "File:MIMEType": "image/tiff",
        "IFD0:ImageWidth": 6000,
        "IFD0:ImageHeight": 4000,
        "IFD0:BitsPerSample": "16 16 16",
        "IFD0:SamplesPerPixel": 3,
        "IFD0:StripOffsets": "(Binary data 48000 bytes, use -b option to extract)",
        "IFD0:Artist": "A. Invented",
        "GPS:GPSLatitude": 29.5,
        "GPS:GPSLatitudeRef": "N",
        "IPTC:Keywords": ["one", "two"],
        "XMP-dc:Title": "An invented title",
        "ICC_Profile:ProfileDescription": "Invented RGB",
      },
    ]);
    expect(answer).toEqual({
      reader: "exiftool 12.76",
      found: {
        image: {
          width: 6000,
          height: 4000,
          bitsPerSample: 16,
          samplesPerPixel: 3,
          colorProfile: "Invented RGB",
        },
        embedded: {
          exif: { Artist: "A. Invented", GPSLatitude: 29.5 },
          iptc: { Keywords: ["one", "two"] },
          xmp: { "dc:Title": "An invented title" },
        },
      },
    });
    for (const bad of [undefined, null, [], {}, "x", [{ "ExifTool:Error": "File format error" }]]) {
      expect(fromExiftool(bad)).toBeUndefined();
    }
  });

  it("keeps a place west or south of the line where it is (S-1702)", () => {
    // With -n exiftool gives EXIF's own numbers, which have no sign: the side is in its Ref.
    const at = (tags: Record<string, unknown>) => fromExiftool([tags])?.found.embedded?.exif;
    expect(
      at({
        "GPS:GPSLatitude": 29.46,
        "GPS:GPSLatitudeRef": "N",
        "GPS:GPSLongitude": 95.05,
        "GPS:GPSLongitudeRef": "W",
        "GPS:GPSAltitude": 2,
        "GPS:GPSAltitudeRef": 1,
      }),
    ).toEqual({ GPSLatitude: 29.46, GPSLongitude: -95.05, GPSAltitude: -2 });
    expect(at({ "GPS:GPSLatitudeRef": "S", "GPS:GPSLatitude": 33.9 })).toEqual({
      GPSLatitude: -33.9,
    });
    // One that has its sign already keeps it.
    expect(at({ "GPS:GPSLongitudeRef": "W", "GPS:GPSLongitude": -95.05 })).toEqual({
      GPSLongitude: -95.05,
    });
  });

  it("takes ffprobe's length, codecs and frame size, never a cover picture as a film", () => {
    const sound = {
      codec_type: "audio",
      codec_name: "mp3",
      sample_rate: "44100",
      channels: 2,
      bits_per_sample: 0,
    };
    const cover = {
      codec_type: "video",
      codec_name: "mjpeg",
      width: 500,
      height: 500,
      disposition: { attached_pic: 1 },
    };
    const top = {
      program_version: { version: "6.1.1-3ubuntu5" },
      format: { format_long_name: "MP2/3", duration: "61.5", bit_rate: "128000" },
    };
    expect(fromFfprobe({ ...top, streams: [cover, sound] })).toEqual({
      reader: "ffprobe 6.1.1-3ubuntu5",
      found: {
        recording: {
          container: "MP2/3",
          durationSeconds: 61.5,
          bitRate: 128000,
          audio: { codec: "mp3", sampleRate: 44100, channels: 2 },
        },
      },
    });
    const film = { codec_type: "video", codec_name: "h264", width: 640, height: 480 };
    expect(
      fromFfprobe({ ...top, streams: [{ ...film, avg_frame_rate: "30000/1001" }] })?.found.recording
        ?.video,
    ).toEqual({ codec: "h264", width: 640, height: 480, frameRate: 29.97 });
    expect(fromFfprobe({ streams: [] })).toBeUndefined();
    expect(fromFfprobe("x")).toBeUndefined();
  });

  it("lays an answer over what Oculus read, keeping what the tool left out", () => {
    const base = withUnread(
      { recording: { container: "MP4", audio: { codec: "AAC" } }, unread: [] },
      { part: "recording", why: "tool_failed" },
    );
    expect(laidOver(base, { recording: { durationSeconds: 5, audio: { channels: 2 } } })).toEqual({
      recording: { container: "MP4", durationSeconds: 5, audio: { codec: "AAC", channels: 2 } },
      unread: [],
    });
  });
});
