/**
 * Chinese, Japanese and Korean on the printed forms (S-127d, D-840): the
 * Noto Sans CJK fonts are an optional download, never in the repository or
 * a release (John, 2026-12-15 10:52 CT: "Optional download"). A system
 * manager starts it from System settings; each file comes only from the
 * fonts' official source (the notofonts/noto-cjk repository, its Sans2.004
 * release tag), is checked against the SHA-256 and size pinned here before
 * it is kept, and is kept in the files folder's `.oculus-fonts/` (never a
 * folder a visitor can reach). A form then uses one only after checking its
 * bytes again. The licence (SIL Open Font License 1.1, D-073) is fetched
 * and checked the same way and kept beside them.
 *
 * Each language's subset font is offered in the regular weight (about 4.5
 * to 8.3 MB each) and, as a second optional download, the bold (S-837:
 * about 4.7 to 8.5 MB); until the bold one is there, bold text in these
 * scripts is drawn in the regular weight. A form carries only the glyphs it
 * draws (cff-keep.ts: fontkit can't subset these CFF fonts).
 *
 * This module is loaded only when a form needs these letters or a system
 * manager opens or starts the download: never at start-up.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";

/** The fonts' official source: the Noto CJK project's own repository, at a release tag. */
export const CJK_FONT_SOURCE = "https://raw.githubusercontent.com/notofonts/noto-cjk/Sans2.004/";

/** The folder in the files folder where downloaded fonts are kept. */
export const FONTS_FOLDER = ".oculus-fonts";

export type CjkFontId = "sc" | "tc" | "jp" | "kr";

export interface CjkFont {
  readonly id: CjkFontId;
  /** The file's name in the fonts folder (as upstream). */
  readonly file: string;
  /** Its path under `CJK_FONT_SOURCE`. */
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** The four fonts, pinned (S-127d): their SHA-256 and size as released in Sans2.004. */
export const CJK_FONTS: readonly CjkFont[] = Object.freeze([
  {
    id: "sc",
    file: "NotoSansSC-Regular.otf",
    path: "Sans/SubsetOTF/SC/NotoSansSC-Regular.otf",
    sha256: "faa6c9df652116dde789d351359f3d7e5d2285a2b2a1f04a2d7244df706d5ea9",
    bytes: 8_331_336,
  },
  {
    id: "tc",
    file: "NotoSansTC-Regular.otf",
    path: "Sans/SubsetOTF/TC/NotoSansTC-Regular.otf",
    sha256: "5bab0cb3c1cf89dde07c4a95a4054b195afbcfe784d69d75c340780712237537",
    bytes: 5_683_368,
  },
  {
    id: "jp",
    file: "NotoSansJP-Regular.otf",
    path: "Sans/SubsetOTF/JP/NotoSansJP-Regular.otf",
    sha256: "dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073",
    bytes: 4_533_028,
  },
  {
    id: "kr",
    file: "NotoSansKR-Regular.otf",
    path: "Sans/SubsetOTF/KR/NotoSansKR-Regular.otf",
    sha256: "69975a0ac8472717870aefeab0a4d52739308d90856b9955313b2ad5e0148d68",
    bytes: 4_644_748,
  },
]);

/** The bold weight of the four (S-837), pinned the same way, from the same release. */
export const CJK_BOLD_FONTS: readonly CjkFont[] = Object.freeze([
  {
    id: "sc",
    file: "NotoSansSC-Bold.otf",
    path: "Sans/SubsetOTF/SC/NotoSansSC-Bold.otf",
    sha256: "c6cb5a93abaa9edc8ee7463b7ebb7f42d618d40e6ed2f7a5371c97b0b64767c0",
    bytes: 8_543_168,
  },
  {
    id: "tc",
    file: "NotoSansTC-Bold.otf",
    path: "Sans/SubsetOTF/TC/NotoSansTC-Bold.otf",
    sha256: "55420b259eb119bf5f2a0aadba10cf9d736c12d64ab93e78546d69ef5f43558b",
    bytes: 5_839_972,
  },
  {
    id: "jp",
    file: "NotoSansJP-Bold.otf",
    path: "Sans/SubsetOTF/JP/NotoSansJP-Bold.otf",
    sha256: "1b0edfb500b73a4fa8a4fcaae1bbbd403994e08e73e3e0da37e70d3853f42c5f",
    bytes: 4_656_448,
  },
  {
    id: "kr",
    file: "NotoSansKR-Bold.otf",
    path: "Sans/SubsetOTF/KR/NotoSansKR-Bold.otf",
    sha256: "5a6ceb287ed2fc6cfc6213144ebea68cbd94b20fc9eb873d8486493bf02d9bda",
    bytes: 4_816_044,
  },
]);

/** A weight of the fonts: the regular one every form needs, or the bold one for headings. */
export type CjkWeight = "regular" | "bold";

/** The pinned font of one language in one weight. */
function pinnedFont(id: CjkFontId, weight: CjkWeight): CjkFont | undefined {
  return (weight === "bold" ? CJK_BOLD_FONTS : CJK_FONTS).find((f) => f.id === id);
}

/** The fonts' licence, kept beside them (OFL-1.1). */
export const CJK_LICENSE: Omit<CjkFont, "id"> = Object.freeze({
  file: "NotoSansCJK-OFL.txt",
  path: "LICENSE",
  sha256: "6a73f9541c2de74158c0e7cf6b0a58ef774f5a780bf191f2d7ec9cc53efe2bf2",
  bytes: 4_301,
});

/** Letters only these fonts draw: Han, kana, Hangul, Bopomofo, CJK punctuation and full-width forms. */
export const CJK_LETTER =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\u3190-\u319f\u31c0-\u31ef\u3200-\u33ff\ufe30-\ufe4f\uff00-\uffef]/u;

/** Whether `code` is one of those letters. */
export function isCjk(code: number): boolean {
  return CJK_LETTER.test(String.fromCodePoint(code));
}

/**
 * The fonts in the order a form in `language` looks for a letter: its own
 * language's first (Traditional Chinese for zh-Hant, Taiwan, Hong Kong and
 * Macao), then the others, so a Japanese form draws a Han character the
 * Japanese way. A finding aid's three-letter codes (jpn, kor, chi, zho)
 * count as the two-letter ones.
 */
export function cjkOrderFor(language: string | undefined): CjkFontId[] {
  const tag = (language ?? "").toLowerCase();
  const first: CjkFontId = /^(ja|jpn)(-|$)/.test(tag)
    ? "jp"
    : /^(ko|kor)(-|$)/.test(tag)
      ? "kr"
      : /^(zh|zho|chi)(-|$)/.test(tag) && /(-hant|-tw|-hk|-mo)(-|$)/.test(tag)
        ? "tc"
        : "sc";
  return [first, ...(["sc", "tc", "jp", "kr"] as const).filter((id) => id !== first)];
}

/** Whether the folder can be used: a real directory, not a link. */
async function realDirectory(path: string): Promise<boolean> {
  const info = await lstat(path).catch(() => undefined);
  return info?.isDirectory() === true && !info.isSymbolicLink();
}

/** The fonts folder under a files folder, made (mode 0700) if `create`. */
async function fontsFolder(filesDir: string, create: boolean): Promise<string | undefined> {
  if (!(await realDirectory(filesDir))) return undefined;
  const folder = join(filesDir, FONTS_FOLDER);
  if (await realDirectory(folder)) return folder;
  if (!create) return undefined;
  await mkdir(folder, { mode: 0o700 }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  });
  return (await realDirectory(folder)) ? folder : undefined;
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A file of the fonts folder whose bytes are the pinned ones (a regular file, not a link). */
async function checkedFile(
  folder: string,
  font: { readonly file: string; readonly sha256: string; readonly bytes: number },
): Promise<Uint8Array | undefined> {
  const path = join(folder, font.file);
  const info = await lstat(path).catch(() => undefined);
  if (info?.isFile() !== true || info.size !== font.bytes) return undefined;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => undefined);
  if (handle === undefined) return undefined;
  try {
    const bytes = new Uint8Array(await handle.readFile());
    return bytes.length === font.bytes && sha256(bytes) === font.sha256 ? bytes : undefined;
  } finally {
    await handle.close();
  }
}

export interface CjkFontState {
  readonly id: CjkFontId;
  readonly bytes: number;
  /** The file is there with the right size (its bytes are checked again when used). */
  readonly installed: boolean;
  /** The bold weight's size, and whether it is there (S-837). */
  readonly boldBytes: number;
  readonly boldInstalled: boolean;
}

/** Which fonts are there, by size only (cheap: no hashing), for System settings. */
export async function cjkFontStates(filesDir: string | undefined): Promise<CjkFontState[]> {
  const folder = filesDir === undefined ? undefined : await fontsFolder(filesDir, false);
  const there = async (font: CjkFont | undefined): Promise<boolean> => {
    if (folder === undefined || font === undefined) return false;
    const info = await lstat(join(folder, font.file)).catch(() => undefined);
    return info?.isFile() === true && info.size === font.bytes;
  };
  return Promise.all(
    CJK_FONTS.map(async (font) => {
      const bold = pinnedFont(font.id, "bold");
      return {
        id: font.id,
        bytes: font.bytes,
        installed: await there(font),
        boldBytes: bold?.bytes ?? 0,
        boldInstalled: await there(bold),
      };
    }),
  );
}

/** Checked font bytes, read once per process and file (keyed by the file's size and time). */
const READ = new Map<string, { stamp: string; bytes: Uint8Array }>();

/** A font's bytes if it is installed and matches its pinned hash; otherwise nothing. */
export async function installedCjkFont(
  folder: string | undefined,
  id: CjkFontId,
  weight: CjkWeight = "regular",
): Promise<Uint8Array | undefined> {
  if (folder === undefined) return undefined;
  const font = pinnedFont(id, weight);
  if (font === undefined) return undefined;
  const info = await lstat(join(folder, font.file)).catch(() => undefined);
  if (info?.isFile() !== true) return undefined;
  const key = join(folder, font.file);
  const stamp = `${String(info.size)}:${String(info.mtimeMs)}:${String(info.ino)}`;
  const kept = READ.get(key);
  if (kept?.stamp === stamp) return kept.bytes;
  const bytes = await checkedFile(folder, font);
  if (bytes === undefined) {
    READ.delete(key);
    return undefined;
  }
  READ.set(key, { stamp, bytes });
  return bytes;
}

/** The fonts folder a form reads, if there is one (never created by reading). */
export async function cjkFontsFolderOf(filesDir: string | undefined): Promise<string | undefined> {
  return filesDir === undefined ? undefined : fontsFolder(filesDir, false);
}

export type Fetcher = (
  url: string,
  init: { readonly signal: AbortSignal; readonly redirect: "error" },
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  readonly body: ReadableStream<Uint8Array> | null;
}>;

export class CjkDownloadError extends Error {
  constructor(
    readonly reason: "no_files_folder" | "unreachable" | "mismatch" | "too_large",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Fetches one pinned file from the official source into the fonts folder:
 * streamed to a new temporary file (O_EXCL, O_NOFOLLOW, 0600), stopped past
 * the pinned size, its SHA-256 checked, then renamed into place. Anything
 * else is removed and refused; nothing half-written is ever used.
 */
async function fetchPinned(
  folder: string,
  font: {
    readonly file: string;
    readonly path: string;
    readonly sha256: string;
    readonly bytes: number;
  },
  fetcher: Fetcher,
  timeoutMs: number,
): Promise<void> {
  const temporary = join(folder, `.${randomBytes(8).toString("hex")}.part`);
  const handle = await open(
    temporary,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600,
  );
  let closed = false;
  try {
    let response: Awaited<ReturnType<Fetcher>>;
    try {
      response = await fetcher(CJK_FONT_SOURCE + font.path, {
        signal: AbortSignal.timeout(timeoutMs),
        // The pinned address answers itself; a redirect elsewhere is refused.
        redirect: "error",
      });
    } catch {
      throw new CjkDownloadError("unreachable", `Couldn't reach ${CJK_FONT_SOURCE}.`);
    }
    if (!response.ok || response.body === null) {
      throw new CjkDownloadError(
        "unreachable",
        `The font source answered ${String(response.status)}.`,
      );
    }
    const hash = createHash("sha256");
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch {
        throw new CjkDownloadError("unreachable", "The download stopped part way.");
      }
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > font.bytes) {
        await reader.cancel().catch(() => undefined);
        throw new CjkDownloadError("too_large", `${font.file} is larger than the pinned file.`);
      }
      hash.update(chunk.value);
      await handle.write(chunk.value);
    }
    if (size !== font.bytes || hash.digest("hex") !== font.sha256) {
      throw new CjkDownloadError("mismatch", `${font.file} isn't the pinned file.`);
    }
    await handle.sync();
    await handle.close();
    closed = true;
    await rename(temporary, join(folder, font.file));
  } finally {
    if (!closed) await handle.close().catch(() => undefined);
    await rm(temporary, { force: true });
  }
}

/**
 * Downloads one language's font in one weight (the regular unless asked for
 * the bold, S-837), and the licence if it isn't there yet, into the files
 * folder's fonts folder. Does nothing for a font already there and matching
 * its hash.
 */
export async function downloadCjkFont(
  filesDir: string | undefined,
  id: CjkFontId,
  options: {
    readonly fetcher?: Fetcher;
    readonly timeoutMs?: number;
    readonly weight?: CjkWeight;
  } = {},
): Promise<CjkFontState[]> {
  const font = pinnedFont(id, options.weight ?? "regular");
  if (font === undefined) throw new Error(`unknown CJK font ${id}`);
  const folder = filesDir === undefined ? undefined : await fontsFolder(filesDir, true);
  if (folder === undefined) {
    throw new CjkDownloadError("no_files_folder", "There is no files folder to keep the fonts in.");
  }
  const fetcher: Fetcher = options.fetcher ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 120_000;
  if ((await checkedFile(folder, CJK_LICENSE)) === undefined) {
    await fetchPinned(folder, CJK_LICENSE, fetcher, timeoutMs);
  }
  if ((await checkedFile(folder, font)) === undefined) {
    await fetchPinned(folder, font, fetcher, timeoutMs);
  }
  return cjkFontStates(filesDir);
}
