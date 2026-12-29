/**
 * Making one copy of one original (S-592, D-772), for the background pass in
 * preservation-copies.ts: a baseline TIFF of an image, a PDF/A of a document,
 * or a smaller JPEG or WebP of a picture. Loaded only by that pass.
 *
 * - **TIFF** by Oculus itself: BMP, ICO and Photoshop as before (T-144b4,
 *   D-546), and JPEG, PNG, GIF and WebP where a rule asks for it, by the
 *   thumbnails' own bounded decoders. One that would lose something a
 *   baseline TIFF can't hold (more than 8 bits a colour, CMYK) is
 *   `unsupported`, never cut down in silence.
 * - **PDF/A-2b** by the operator's Ghostscript (from a PDF) or LibreOffice
 *   (from an office document), by D-113's rules (operator-tool.ts). The
 *   result is kept only if it says it is PDF/A; Oculus doesn't check that it
 *   keeps every rule of PDF/A, and the copy's history says so. LibreOffice
 *   gets a private folder and settings that run no macros, update no links
 *   and reach no network.
 * - **Access copies**, at most `ACCESS_COPY.side` pixels a side: JPEG by
 *   Oculus, WebP by the operator's cwebp.
 *
 * **The right way up** (S-1664). A camera or phone often stores a photo
 * lying on its side and writes in the file how to turn it (EXIF's
 * Orientation), which every viewer does. A copy leaves that writing out, so
 * an access copy is turned, and a TIFF says the same in its own tag.
 *
 * The original is only read. A tool never sees its name.
 */
import { closeSync, read as readFd } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { FORMAT_HEAD_BYTES, FORMAT_TAIL_BYTES, identifyFormat } from "@oculus/core/file-formats";
import {
  OFFICE_TYPES,
  toolFor,
  type ConversionTool,
  type ConversionTools,
  type CopyTarget,
} from "@oculus/core/normalization";
import { readTechnical, type TechnicalMetadata } from "@oculus/core/technical-metadata";
import type { ContentToCopy } from "@oculus/db/on-demand";
import type { FileStore } from "./file-store.js";
import { runOperatorTool, type ToolLimits } from "./operator-tool.js";
import {
  COPYABLE_TYPES,
  COPY_LIMITS,
  PRESERVATION_COPIER,
  baselineTiff,
  decodeForCopy,
  type CopyImage,
  type ImageLimits,
} from "./preservation-images.js";
import {
  ImageRefused,
  THUMBNAIL_TYPES,
  applyPostSteps,
  decodeAny,
  encodeScaledJpeg,
  scaleDown,
  type PostSteps,
  type Rgba,
} from "./thumbnail-worker.js";
import type { ThumbnailRenderer } from "./thumbnails.js";
import { readTiffScaled } from "./tiff-scaled.js";

/** An access copy's size and quality: enough to read a letter on a screen. */
export const ACCESS_COPY = Object.freeze({ side: 2400, pixels: 4_000_000, quality: 85 });
/** The name an access JPEG made by Oculus is recorded under. */
export const ACCESS_COPIER = "oculus-jpeg 1";
/** How long a program may take for one document or picture. */
export const CONVERSION_TIMEOUT_MS = 120_000;
/** The largest document given to a program. */
const MAX_DOCUMENT_BYTES = 256 * 1024 * 1024;

export type CopyProblem =
  | "unsupported"
  | "too_large"
  | "damaged"
  | "unreadable"
  | "no_tool"
  | "tool_failed"
  /** The job is closing: nothing is said of the file. */
  | "stopped";

export type MadeCopy =
  | {
      readonly ok: true;
      readonly bytes: Uint8Array;
      readonly width: number | null;
      readonly height: number | null;
      /** The program and its version. */
      readonly madeWith: string;
      /** For the original's history. */
      readonly note: string;
    }
  | { readonly ok: false; readonly reason: CopyProblem };

export interface NormalizeOptions {
  readonly store: FileStore;
  readonly tools: ConversionTools;
  /** The server's environment (only its `PATH` reaches a program). */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly renderer?: ThumbnailRenderer;
  readonly limits?: ImageLimits;
  readonly signal?: AbortSignal;
  /** Tests only. */
  readonly run?: typeof runOperatorTool;
}

const problem = (reason: CopyProblem): MadeCopy => ({ ok: false, reason });

/** Makes the copies of a pass, remembering each program's version. */
export function normalizer(options: NormalizeOptions) {
  const { store, tools, env, signal } = options;
  const run = options.run ?? runOperatorTool;
  const limits = options.limits ?? COPY_LIMITS;
  const versions = new Map<ConversionTool, string>();

  const toolLimits = (timeoutMs = CONVERSION_TIMEOUT_MS): ToolLimits => ({
    timeoutMs,
    ...(signal === undefined ? {} : { signal }),
  });

  /** How a program names itself: "ghostscript 10.02.1". */
  async function named(tool: ConversionTool, command: string): Promise<string> {
    const known = versions.get(tool);
    if (known !== undefined) return known;
    const said = await run(
      command,
      [tool === "cwebp" ? "-version" : "--version"],
      env,
      {},
      toolLimits(20_000),
    ).catch(() => "");
    const version = /[0-9]+(?:\.[0-9]+){1,3}/.exec(said.slice(0, 200))?.[0];
    const name = version === undefined ? tool : `${tool} ${version}`;
    versions.set(tool, name);
    return name;
  }

  const wholeFile = (content: ContentToCopy): Promise<Uint8Array | undefined> =>
    store
      .readContent(content.organizationId, content.sha256, content.bytes, content.bytes)
      .then((bytes) => (bytes?.length === content.bytes ? bytes : undefined))
      .catch(() => undefined);

  /** Reads parts of the stored copy without holding all of it. */
  async function withParts<T>(
    content: ContentToCopy,
    work: (read: (at: number, length: number) => Promise<Uint8Array>, fd: number) => Promise<T>,
  ): Promise<T | undefined> {
    const fd = await store
      .openContentDescriptor(content.organizationId, content.sha256, content.bytes)
      .catch(() => undefined);
    if (fd === undefined) return undefined;
    try {
      return await work(
        (at, length) =>
          new Promise((resolve, reject) => {
            const buffer = Buffer.alloc(length);
            readFd(fd, buffer, 0, length, at, (error, n) => {
              if (error === null) resolve(buffer.subarray(0, n));
              else reject(error);
            });
          }),
        fd,
      );
    } finally {
      closeSync(fd);
    }
  }

  const facts = (bytes: Uint8Array, mediaType: string): Promise<TechnicalMetadata> =>
    readTechnical(
      (at, length) => Promise.resolve(bytes.subarray(at, at + length)),
      bytes.length,
      mediaType,
    );

  // ---------------------------------------------------------------- masters

  async function tiff(content: ContentToCopy): Promise<MadeCopy> {
    const own = COPYABLE_TYPES.has(content.mediaType);
    if (!own && !THUMBNAIL_TYPES.has(content.mediaType)) return problem("unsupported");
    if (content.bytes > COPY_LIMITS.maxSourceBytes) return problem("too_large");
    const bytes = await wholeFile(content);
    if (bytes === undefined) return problem("unreadable");
    let image: CopyImage;
    let from: string;
    if (own) {
      const decoded = decodeForCopy(bytes, content.mediaType, limits);
      if (!decoded.ok) return problem(decoded.reason);
      ({ image, from } = decoded);
    } else {
      const decoded = await pixels(bytes, content.mediaType);
      if ("reason" in decoded) return problem(decoded.reason);
      image = decoded.image;
      from = content.mediaType.slice("image/".length).toUpperCase();
    }
    const { width, height, channels, leftOut } = image;
    const kind = channels >= 3 ? "colour" : "greyscale";
    const alpha = channels === 2 || channels === 4 ? " with transparency" : "";
    const left =
      leftOut === undefined || leftOut.length === 0
        ? ""
        : ` Not in the copy: ${leftOut.join("; ")}.`;
    return {
      ok: true,
      bytes: baselineTiff(image),
      width,
      height,
      madeWith: PRESERVATION_COPIER,
      note: `Baseline TIFF 6.0, uncompressed, ${String(width)} × ${String(height)}, 8-bit ${kind}${alpha}, from the ${from} original.${left}`,
    };
  }

  /** A JPEG's, PNG's, GIF's or WebP's pixels for a TIFF, or why not. */
  async function pixels(
    bytes: Uint8Array,
    mediaType: string,
  ): Promise<{ readonly image: CopyImage } | { readonly reason: CopyProblem }> {
    const { image: about, embedded } = await facts(bytes, mediaType);
    if (about?.width === undefined || about.height === undefined) return { reason: "damaged" };
    if ((about.bitsPerSample ?? 8) > 8 || about.colorSpace === "CMYK") {
      return { reason: "unsupported" };
    }
    if (
      about.width > limits.maxSide ||
      about.height > limits.maxSide ||
      about.width * about.height > limits.maxPixels
    ) {
      return { reason: "too_large" };
    }
    let decoded: Rgba;
    try {
      decoded = await decodeAny(mediaType, bytes, limits);
    } catch (error) {
      if (error instanceof ImageRefused) {
        return { reason: error.message.includes("too_large") ? "too_large" : "damaged" };
      }
      return { reason: "unreadable" };
    }
    const leftOut: string[] = [];
    if (about.colorProfile !== undefined && about.colorProfile !== "sRGB") {
      leftOut.push(`the colour profile ${about.colorProfile}`);
    }
    const turning = turningOf(embedded);
    if (embedded !== undefined) leftOut.push("what is written inside the file (EXIF, IPTC, XMP)");
    if (mediaType === "image/gif" && frames(bytes) > 1) leftOut.push("the frames after the first");
    const grey = about.colorSpace === "greyscale";
    const [x, y] = [about.xResolution, about.yResolution];
    return {
      image: {
        width: decoded.width,
        height: decoded.height,
        channels: grey ? 2 : 4,
        data: grey ? greyAlpha(decoded.data) : decoded.data,
        leftOut,
        ...(turning === undefined ? {} : { orientation: turning.orientation }),
        ...(x === undefined || y === undefined
          ? {}
          : {
              resolution: {
                unit: "inch" as const,
                x: [Math.round(x * 100), 100] as const,
                y: [Math.round(y * 100), 100] as const,
              },
            }),
      },
    };
  }

  /** A file made in a private folder that is gone when `work` ends. */
  async function inFolder<T>(work: (dir: string) => Promise<T>): Promise<T> {
    // mkdtemp makes the folder 0700: only Oculus's own user reads it.
    const dir = await mkdtemp(join(tmpdir(), "oculus-copy-"));
    try {
      return await work(dir);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async function pdfa(content: ContentToCopy, tool: ConversionTool): Promise<MadeCopy> {
    const command = tools[tool];
    if (command === undefined) return problem("no_tool");
    if (content.bytes > MAX_DOCUMENT_BYTES) return problem("too_large");
    const madeWith = await named(tool, command);
    return inFolder(async (dir) => {
      const made = join(dir, "original.pdf");
      const opened = await withParts(content, async (_read, fd) => {
        if (tool === "ghostscript") {
          const setup = join(dir, "pdfa.ps");
          await writeFile(setup, PDFA_SETUP, { mode: 0o600 });
          await run(
            command,
            ghostscriptArguments(setup, made),
            env,
            { fd, cwd: dir },
            toolLimits(),
          );
          return true;
        }
        const source = join(dir, "original");
        const opener = await store.openContent(
          content.organizationId,
          content.sha256,
          content.bytes,
        );
        if (opener === undefined) return false;
        const handle = await open(source, "wx", 0o600);
        try {
          await pipeline(opener(), handle.createWriteStream());
        } finally {
          await handle.close().catch(() => undefined);
        }
        const profile = join(dir, "profile");
        await mkdir(join(profile, "user"), { recursive: true, mode: 0o700 });
        await writeFile(join(profile, "user", "registrymodifications.xcu"), LIBREOFFICE_SETTINGS, {
          mode: 0o600,
        });
        await run(
          command,
          [
            `-env:UserInstallation=${pathToFileURL(profile).href}`,
            "--headless",
            "--norestore",
            "--nolockcheck",
            "--convert-to",
            "pdf",
            "--outdir",
            dir,
            source,
          ],
          env,
          { cwd: dir, env: { HOME: dir } },
          toolLimits(),
        );
        return true;
      });
      if (opened !== true) return problem("unreadable");
      const size = (await stat(made).catch(() => undefined))?.size ?? 0;
      if (size === 0) return problem("tool_failed");
      if (size > MAX_DOCUMENT_BYTES) return problem("too_large");
      const bytes = await readFile(made);
      const found = identifyFormat(
        bytes.subarray(0, FORMAT_HEAD_BYTES),
        bytes.subarray(Math.max(0, bytes.length - FORMAT_TAIL_BYTES)),
      );
      // Only a file that says it is PDF/A is kept as one.
      if (!found.name.includes("PDF/A")) return problem("tool_failed");
      return {
        ok: true,
        bytes,
        width: null,
        height: null,
        madeWith,
        note: `PDF/A-${found.version ?? "2b"}, as the file says of itself; not checked against PDF/A's rules. The original keeps anything PDF/A doesn't allow.`,
      };
    });
  }

  // ---------------------------------------------------------- access copies

  /** The size an access copy of an image has: never larger than the original. */
  const accessSize = (width: number, height: number) => {
    const scale = Math.min(
      1,
      ACCESS_COPY.side / width,
      ACCESS_COPY.side / height,
      Math.sqrt(ACCESS_COPY.pixels / (width * height)),
    );
    return {
      width: Math.max(1, Math.floor(width * scale)),
      height: Math.max(1, Math.floor(height * scale)),
    };
  };

  /** A picture Oculus reads itself, small enough for an access copy. */
  async function smallPicture(
    content: ContentToCopy,
  ): Promise<Rgba | { readonly reason: CopyProblem }> {
    let image: Rgba;
    let steps: PostSteps | undefined;
    if (content.mediaType === "image/tiff") {
      const read = await withParts(content, async (parts) => {
        const { embedded } = await readTechnical(parts, content.bytes, content.mediaType);
        steps = turningOf(embedded)?.steps;
        return readTiffScaled(parts, content.bytes, accessSize);
      });
      if (read === undefined) return { reason: "unreadable" };
      if (!read.ok) return { reason: read.reason };
      image = read;
    } else {
      if (content.bytes > COPY_LIMITS.maxSourceBytes) return { reason: "too_large" };
      const bytes = await wholeFile(content);
      if (bytes === undefined) return { reason: "unreadable" };
      if (content.mediaType === "image/gif") {
        try {
          image = await decodeAny(content.mediaType, bytes, limits);
        } catch (error) {
          return { reason: error instanceof ImageRefused ? "unsupported" : "unreadable" };
        }
      } else {
        const decoded = decodeForCopy(bytes, content.mediaType, limits);
        if (!decoded.ok) return { reason: decoded.reason };
        image = rgba(decoded.image);
      }
    }
    const { width, height } = accessSize(image.width, image.height);
    return applyPostSteps(scaleDown(image, Math.max(width, height)), steps);
  }

  const accessNote = (kind: string, width: number, height: number): string =>
    `Access copy: ${kind}, ${String(width)} × ${String(height)}, to look at and send. Not a preservation copy.`;

  async function jpegCopy(content: ContentToCopy): Promise<MadeCopy> {
    if (THUMBNAIL_TYPES.has(content.mediaType) && content.mediaType !== "image/gif") {
      const { renderer } = options;
      if (renderer?.renderRegion === undefined) return problem("no_tool");
      const render = renderer.renderRegion.bind(renderer);
      const made = await withParts(content, async (read, fd): Promise<MadeCopy> => {
        const { image, embedded } = await readTechnical(read, content.bytes, content.mediaType);
        if (image?.width === undefined || image.height === undefined) return problem("damaged");
        const [w, h] = [image.width, image.height];
        const size = accessSize(w, h);
        const turning = turningOf(embedded);
        const { width, height } = turning?.onSide === true ? onItsSide(size) : size;
        const job = { x: 0, y: 0, w, h, ...size };
        const result = await render(content.mediaType, { fd }, job, signal, turning?.steps);
        if (!result.ok) {
          return problem(
            result.code === "refused"
              ? "unsupported"
              : result.code === "killed" || result.code === "not_here"
                ? "too_large"
                : "unreadable",
          );
        }
        const madeWith = ACCESS_COPIER;
        const note = accessNote("JPEG", width, height);
        return { ok: true, bytes: result.jpeg, width, height, madeWith, note };
      });
      return made ?? problem("unreadable");
    }
    const small = await smallPicture(content);
    if ("reason" in small) return problem(small.reason);
    const { width, height } = small;
    return {
      ok: true,
      bytes: encodeScaledJpeg(small, Math.max(width, height), ACCESS_COPY.quality),
      width,
      height,
      madeWith: ACCESS_COPIER,
      note: accessNote("JPEG", width, height),
    };
  }

  async function webpCopy(content: ContentToCopy): Promise<MadeCopy> {
    const command = tools.cwebp;
    if (command === undefined) return problem("no_tool");
    const madeWith = await named("cwebp", command);
    return inFolder(async (dir) => {
      const out = join(dir, "access.webp");
      const encode = async (
        fd: number,
        resize: readonly string[],
        how: readonly string[] = ["-q", String(ACCESS_COPY.quality)],
      ) => {
        await run(
          command,
          // The colour profile stays, or a phone's photo looks washed out; nothing else written in it.
          ["-quiet", ...how, "-metadata", "icc", ...resize, "-o", out, "--", "-"],
          env,
          { fd, cwd: dir },
          toolLimits(),
        );
      };
      const encodePicture = async (picture: Rgba): Promise<void> => {
        const png = join(dir, "small.png");
        await writeFile(png, encodePng(picture), { mode: 0o600 });
        const handle = await open(png, "r");
        try {
          await encode(handle.fd, []);
        } finally {
          await handle.close();
        }
      };
      let size: { readonly width: number; readonly height: number } | undefined;
      if (["image/jpeg", "image/png", "image/webp"].includes(content.mediaType)) {
        // cwebp reads these itself, so nothing is encoded twice.
        const done = await withParts(content, async (read, fd) => {
          const { image, embedded } = await readTechnical(read, content.bytes, content.mediaType);
          if (image?.width === undefined || image.height === undefined) return false;
          size = accessSize(image.width, image.height);
          const smaller = size.width < image.width || size.height < image.height;
          const resize = smaller ? ["-resize", String(size.width), String(size.height)] : [];
          const turning = turningOf(embedded);
          if (turning === undefined) {
            await encode(fd, resize);
            return true;
          }
          // cwebp can't turn a picture: made small without loss first, then turned here.
          await encode(fd, resize, ["-lossless", "-z", "1"]);
          const small = await decodeAny("image/webp", await readFile(out), limits);
          await encodePicture(applyPostSteps(small, turning.steps));
          if (turning.onSide) size = onItsSide(size);
          return true;
        });
        if (done === undefined) return problem("unreadable");
        if (!done) return problem("damaged");
      } else {
        const small = await smallPicture(content);
        if ("reason" in small) return problem(small.reason);
        size = { width: small.width, height: small.height };
        await encodePicture(small);
      }
      const bytes = await readFile(out).catch(() => Buffer.alloc(0));
      const isWebp =
        bytes.subarray(0, 4).toString("latin1") === "RIFF" &&
        bytes.subarray(8, 12).toString("latin1") === "WEBP";
      if (!isWebp || size === undefined) return problem("tool_failed");
      const { width, height } = size;
      return { ok: true, bytes, width, height, madeWith, note: accessNote("WebP", width, height) };
    });
  }

  return async function make(content: ContentToCopy, target: CopyTarget): Promise<MadeCopy> {
    try {
      if (target === "tiff") return await tiff(content);
      if (target === "jpeg") return await jpegCopy(content);
      if (target === "webp") return await webpCopy(content);
      const readable =
        content.mediaType === "application/pdf" || OFFICE_TYPES.has(content.mediaType);
      const tool = toolFor(target, content.mediaType);
      if (!readable || tool === undefined) return problem("unsupported");
      return await pdfa(content, tool);
    } catch (error) {
      if (signal?.aborted === true) return problem("stopped");
      // Only a program's failure is thrown on purpose; the rest is unforeseen.
      if (toolFor(target, content.mediaType) !== undefined) return problem("tool_failed");
      throw error;
    }
  };
}

// ------------------------------------------------------------------- helpers

const load = createRequire(import.meta.url);

/** The quarter turns clockwise, and then the mirroring, that each EXIF orientation asks for. */
const TURNS: Readonly<Record<number, readonly [turns: number, flip: boolean]>> = {
  2: [0, true],
  3: [2, false],
  4: [2, true],
  5: [1, true],
  6: [1, false],
  7: [3, true],
  8: [3, false],
};

/** How a picture is turned to be seen upright, or `undefined` for one stored that way. */
function turningOf(embedded: TechnicalMetadata["embedded"]):
  | {
      readonly orientation: number;
      readonly steps: PostSteps;
      /** Its width and height change places. */
      readonly onSide: boolean;
    }
  | undefined {
  const orientation = embedded?.exif?.Orientation;
  const how = typeof orientation === "number" ? TURNS[orientation] : undefined;
  if (typeof orientation !== "number" || how === undefined) return undefined;
  const [turns, flip] = how;
  return { orientation, steps: { turns, flip, greyscale: false }, onSide: turns % 2 === 1 };
}

const onItsSide = (size: { readonly width: number; readonly height: number }) => ({
  width: size.height,
  height: size.width,
});

function encodePng(image: Rgba): Uint8Array {
  const { PNG } = load("pngjs") as {
    PNG: {
      sync: { write(image: { width: number; height: number; data: Buffer }): Buffer };
    };
  };
  const { width, height, data } = image;
  return PNG.sync.write({ width, height, data: Buffer.from(data) });
}

function frames(bytes: Uint8Array): number {
  try {
    const { GifReader } = load("omggif") as {
      GifReader: new (bytes: Uint8Array) => { numFrames(): number };
    };
    return new GifReader(bytes).numFrames();
  } catch {
    return 1;
  }
}

/** Red (as good as green or blue in a grey picture) and alpha of RGBA pixels. */
function greyAlpha(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length / 2);
  for (let i = 0, to = 0; i < data.length; i += 4, to += 2) {
    out[to] = data[i] ?? 0;
    out[to + 1] = data[i + 3] ?? 255;
  }
  return out;
}

function rgba(image: CopyImage): Rgba {
  const { width, height, channels, data } = image;
  if (channels === 4) return { width, height, data };
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const at = i * channels;
    const grey = channels <= 2;
    out[i * 4] = data[at] ?? 0;
    out[i * 4 + 1] = data[grey ? at : at + 1] ?? 0;
    out[i * 4 + 2] = data[grey ? at : at + 2] ?? 0;
    out[i * 4 + 3] = channels === 2 ? (data[at + 1] ?? 255) : 255;
  }
  return { width, height, data: out };
}

/** Ghostscript's arguments: PDF/A-2, what it can't hold left out, only this file read. */
function ghostscriptArguments(setup: string, out: string): string[] {
  return [
    "-q",
    "-dBATCH",
    "-dNOPAUSE",
    "-dSAFER",
    "-dPDFA=2",
    "-dPDFACompatibilityPolicy=1",
    "-sColorConversionStrategy=RGB",
    "-sDEVICE=pdfwrite",
    "--permit-file-read=/dev/stdin",
    `-sOutputFile=${out.replaceAll("%", "%%")}`,
    setup,
    "/dev/stdin",
  ];
}

/** What a PDF/A needs besides its pages: an output intent with an sRGB profile (Ghostscript's own). */
const PDFA_SETUP = `%!
[/_objdef {OculusProfile} /type /stream /OBJ pdfmark
[{OculusProfile} << /N 3 >> /PUT pdfmark
[{OculusProfile} (%rom%iccprofiles/default_rgb.icc) (r) file /PUT pdfmark
[/_objdef {OculusIntent} /type /dict /OBJ pdfmark
[{OculusIntent} << /Type /OutputIntent /S /GTS_PDFA1 /DestOutputProfile {OculusProfile} /OutputConditionIdentifier (sRGB) >> /PUT pdfmark
[{Catalog} << /OutputIntents [ {OculusIntent} ] >> /PUT pdfmark
`;

/** One setting of LibreOffice's own configuration. */
const setting = (path: string, name: string, value: string): string =>
  `<item oor:path="/org.openoffice.${path}"><prop oor:name="${name}" oor:op="fuse"><value>${value}</value></prop></item>`;

/**
 * LibreOffice's settings in its private folder: PDF/A-2b; no macros or other
 * active content; links and linked pictures never updated or fetched; and a
 * proxy that leads nowhere, so nothing in a document reaches the network.
 */
const LIBREOFFICE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${[
  setting("Office.Common/Filter/PDF/Export", "SelectPdfVersion", "2"),
  setting("Office.Common/Security/Scripting", "MacroSecurityLevel", "3"),
  setting("Office.Common/Security/Scripting", "DisableMacrosExecution", "true"),
  setting("Office.Common/Security/Scripting", "DisableActiveContent", "true"),
  setting("Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "true"),
  setting("Office.Writer/Content/Update", "Link", "0"),
  setting("Office.Calc/Content/Update", "Link", "2"),
  setting("Inet/Settings", "ooInetProxyType", "1"),
  setting("Inet/Settings", "ooInetHTTPProxyName", "127.0.0.1"),
  setting("Inet/Settings", "ooInetHTTPProxyPort", "9"),
  setting("Inet/Settings", "ooInetHTTPSProxyName", "127.0.0.1"),
  setting("Inet/Settings", "ooInetHTTPSProxyPort", "9"),
].join("\n")}
</oor:items>
`;
