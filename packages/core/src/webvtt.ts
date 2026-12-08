/**
 * Captions, subtitles, descriptions and chapters for a recording (T-141c,
 * D-363), as WebVTT (W3C "WebVTT: The Web Video Text Tracks Format"). Its
 * own entry point (`@oculus/core/webvtt`), loaded only by what uses it, so
 * one-request start-up stays within its budget (D-273).
 *
 * Nothing a person gives is ever kept or served as it came: it is read into
 * cues here, checked, and written out again by `writeWebVtt` in one plain
 * form (the `WEBVTT` line, then each cue's times, its known settings and
 * its text), so what a browser's `<track>` loads is only ever text and
 * times Oculus wrote. STYLE and REGION blocks, NOTE comments and anything
 * unknown are dropped. A SubRip (`.srt`) file is read too, as people often
 * have one.
 *
 * Cue text keeps WebVTT's own markup (`<i>`, `<b>`, `<u>`, `<c>`, `<v>`,
 * `<lang>`, `<ruby>`, `<rt>` and inner timestamps), which a browser draws
 * as text and styling, never as HTML; SubRip's `<font>` is dropped; any
 * other `<…>` is kept as words (`<laughs>`), and `&`, `<` and `>` that don't
 * make markup are written as `&amp;`, `&lt;` and `&gt;`.
 * `cueText` gives the plain words, for a transcript and for chapter titles.
 */
import { issue, type Issue } from "./issues.js";

/** The kinds of track a recording may have (HTML's `<track kind>`, less `metadata`). */
export const TRACK_KINDS = ["captions", "subtitles", "descriptions", "chapters"] as const;
export type TrackKind = (typeof TRACK_KINDS)[number];

/**
 * The most characters of WebVTT (or SubRip) read: 512 Ki, inside the API's
 * 1 MiB body (an hour's captions are well under 100 KB).
 */
export const MAX_WEBVTT_LENGTH = 512 * 1024;
/** The most cues one track holds. */
export const MAX_CUES = 10_000;
/** The most characters one cue's text holds. */
export const MAX_CUE_TEXT = 2_000;
/** The longest a recording's track may run: 100 hours, in milliseconds. */
export const MAX_CUE_TIME_MS = 100 * 3600 * 1000;
/** The longest label, in characters. */
export const MAX_TRACK_LABEL = 100;

export interface Cue {
  /** From and to, in milliseconds; `end` is after `start`. */
  readonly start: number;
  readonly end: number;
  /** The cue's own identifier line, when it had one (no `-->`, one line). */
  readonly id?: string;
  /** Its settings, only the known ones (`align:start`, `line:0` …). */
  readonly settings?: string;
  /** Its text: one or more lines, WebVTT's own markup only. */
  readonly text: string;
}

export type WebVttResult =
  | { readonly ok: true; readonly cues: readonly Cue[] }
  | { readonly ok: false; readonly issues: readonly Issue[] };

const fail = (code: string, message: string): WebVttResult => ({
  ok: false,
  issues: [issue(["vtt"], code, message)],
});

/** `hh:mm:ss.ttt` or `mm:ss.ttt` (SubRip: a comma before the milliseconds). */
const TIME = /^(?:(\d{1,3}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/;

/** A time in milliseconds, or `undefined`. */
export function parseCueTime(text: string): number | undefined {
  const m = TIME.exec(text);
  if (m === null) return undefined;
  const ms =
    Number(m[1] ?? 0) * 3_600_000 + Number(m[2]) * 60_000 + Number(m[3]) * 1000 + Number(m[4]);
  return ms <= MAX_CUE_TIME_MS ? ms : undefined;
}

/** `hh:mm:ss.ttt`, as WebVTT writes it. */
export function cueTime(ms: number): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
}

/** The cue settings WebVTT defines, each with the values it allows. */
const SETTINGS: readonly RegExp[] = [
  /^vertical:(rl|lr)$/,
  /^line:(-?\d{1,3}|\d{1,3}(\.\d{1,3})?%)(,(start|center|end))?$/,
  /^position:\d{1,3}(\.\d{1,3})?%(,(line-left|center|line-right))?$/,
  /^size:\d{1,3}(\.\d{1,3})?%$/,
  /^align:(start|center|end|left|right)$/,
];

function knownSettings(text: string): string | undefined {
  const kept = text
    .split(/[ \t]+/)
    .filter((s) => s !== "" && SETTINGS.some((r) => r.test(s)))
    .slice(0, 5);
  return kept.length === 0 ? undefined : kept.join(" ");
}

/** Control characters (but tab), lone surrogates and U+FFFE/FFFF out; NUL as U+FFFD. */
function cleanLine(line: string): string {
  let out = "";
  for (const ch of line) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 0 || (c >= 0xd800 && c <= 0xdfff)) out += "\ufffd";
    else if (
      c === 9 ||
      (c >= 32 &&
        c !== 0x7f &&
        !(c >= 0x80 && c <= 0x9f) &&
        c !== 0xfeff &&
        c !== 0xfffe &&
        c !== 0xffff)
    )
      out += ch;
  }
  return out;
}

const TAG_NAMES = new Set(["c", "i", "b", "u", "ruby", "rt", "v", "lang"]);
/** SubRip's own colour tags, dropped with no trace (their words kept). */
const DROPPED_TAGS = new Set(["font"]);
/** The longest `<…>` read as markup: a tag, four classes and an annotation. */
const MAX_TAG_LENGTH = 240;

/**
 * Cue text with only WebVTT's own markup: known tags kept (their classes
 * and a voice's or language's annotation cleaned), inner timestamps kept,
 * every other `<…>` taken out, and a stray `&` or `<` escaped.
 */
export function cleanCueText(text: string): string {
  let out = "";
  let at = 0;
  while (at < text.length) {
    const ch = text[at] ?? "";
    if (ch === "<") {
      // Looked for within a tag's longest possible length only, so a line
      // of many `<` costs a bounded amount each (review: quadratic time).
      const found = text.slice(at, at + MAX_TAG_LENGTH).indexOf(">");
      const close = found < 0 ? -1 : at + found;
      const inside = close < 0 ? "" : text.slice(at + 1, close);
      // Only `<` before a letter, `/` or a digit can start WebVTT markup.
      if (close < 0 || inside.includes("<") || !/^[/a-z0-9]/.test(inside)) {
        out += "&lt;";
        at++;
        continue;
      }
      const time = /^\d{1,3}:[0-5]\d:[0-5]\d\.\d{3}$|^[0-5]\d:[0-5]\d\.\d{3}$/.test(inside);
      const tag = /^(\/?)([a-z]+)((?:\.[A-Za-z0-9_-]{1,32}){0,4})(?:[ \t]+([^<>&]{0,100}))?$/.exec(
        inside,
      );
      if (time) out += `<${inside}>`;
      else if (
        tag !== null &&
        TAG_NAMES.has(tag[2] ?? "") &&
        // Only a voice or a language takes words after its name.
        (tag[4] === undefined || tag[2] === "v" || tag[2] === "lang")
      ) {
        const [, slash, name, classes, annotation] = tag;
        const note =
          slash === "" && (name === "v" || name === "lang") && annotation !== undefined
            ? ` ${annotation.trim().replace(/[\t ]+/g, " ")}`
            : "";
        out += `<${slash ?? ""}${name ?? ""}${slash === "" ? (classes ?? "") : ""}${note}>`;
      } else if (tag === null || !DROPPED_TAGS.has(tag[2] ?? "")) {
        // Anything else (`<laughs>`, `<script>`, `a<b and c>d`) is words:
        // kept, written as text (review).
        out += "&lt;";
        at++;
        continue;
      }
      at = close + 1;
      continue;
    }
    if (ch === "&") {
      const entity = /^&(amp|lt|gt|lrm|rlm|nbsp|#\d{1,7}|#x[0-9a-fA-F]{1,6});/.exec(
        text.slice(at, at + 12),
      );
      out += entity === null ? "&amp;" : entity[0];
      at += entity === null ? 1 : entity[0].length;
      continue;
    }
    out += ch === ">" ? "&gt;" : ch;
    at++;
  }
  return out;
}

/** A cue's plain words: markup out, entities read, lines joined with spaces. */
export function cueText(text: string): string {
  const named: Readonly<Record<string, string>> = {
    amp: "&",
    lt: "<",
    gt: ">",
    nbsp: "\u00A0",
    lrm: "\u200E",
    rlm: "\u200F",
  };
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (_, e: string) => {
      if (e.startsWith("#x")) return safeCodePoint(Number.parseInt(e.slice(2), 16));
      if (e.startsWith("#")) return safeCodePoint(Number(e.slice(1)));
      return named[e] ?? "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function safeCodePoint(n: number): string {
  return Number.isInteger(n) && n > 31 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff)
    ? String.fromCodePoint(n)
    : "\uFFFD";
}

/**
 * Reads WebVTT, or SubRip when the text doesn't start with `WEBVTT`, into
 * cues sorted by their start (then end). Refuses text past
 * `MAX_WEBVTT_LENGTH`, a file that is neither, a cue whose end isn't after
 * its start or past `MAX_CUE_TIME_MS`, more than `MAX_CUES` cues and a
 * cue's text past `MAX_CUE_TEXT`. A file with no cues is refused too.
 */
export function readWebVtt(input: unknown): WebVttResult {
  if (typeof input !== "string") return fail("invalid_vtt", "Captions are given as text.");
  if (input.length > MAX_WEBVTT_LENGTH) {
    return fail("vtt_too_long", "Captions are at most 512 KiB of text.");
  }
  const lines = input.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const webvtt = /^WEBVTT(?:[ \t].*)?$/.test(lines[0] ?? "");
  const cues: Cue[] = [];
  let at = webvtt ? 1 : 0;
  // WebVTT: header lines up to the first blank line.
  if (webvtt) while (at < lines.length && (lines[at] ?? "").trim() !== "") at++;
  while (at < lines.length) {
    // Skip blank lines between blocks.
    while (at < lines.length && (lines[at] ?? "").trim() === "") at++;
    if (at >= lines.length) break;
    const block: string[] = [];
    while (at < lines.length && (lines[at] ?? "").trim() !== "") block.push(lines[at++] ?? "");
    const timingAt = block.findIndex((l) => l.includes("-->"));
    // NOTE, STYLE, REGION and anything without times: dropped.
    if (timingAt < 0 || timingAt > 1) {
      if (!webvtt && cues.length === 0 && timingAt < 0) {
        return fail(
          "not_vtt",
          "This isn't WebVTT or SubRip: it starts with neither WEBVTT nor a cue.",
        );
      }
      continue;
    }
    if (webvtt && timingAt === 1 && /^(NOTE|STYLE|REGION)\b/.test(block[0] ?? "")) continue;
    const timing = /^[ \t]*(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t]+(.*))?$/.exec(block[timingAt] ?? "");
    const start = timing === null ? undefined : parseCueTime(timing[1] ?? "");
    const end = timing === null ? undefined : parseCueTime(timing[2] ?? "");
    const line = cues.length + 1;
    if (start === undefined || end === undefined) {
      return fail("invalid_cue_time", `Cue ${String(line)}'s times aren't hh:mm:ss.ttt.`);
    }
    if (end <= start) {
      return fail("invalid_cue_time", `Cue ${String(line)} ends before it starts.`);
    }
    if (block.slice(timingAt + 1).some((l) => l.length > MAX_CUE_TEXT)) {
      return fail(
        "cue_too_long",
        `Cue ${String(line)} is longer than ${String(MAX_CUE_TEXT)} characters.`,
      );
    }
    const id =
      timingAt === 1
        ? cleanLine(block[0] ?? "")
            .trim()
            .slice(0, 100)
        : undefined;
    const settings = webvtt ? knownSettings(timing?.[3] ?? "") : undefined;
    const text = block
      .slice(timingAt + 1)
      .map((l) => cleanCueText(cleanLine(l)).replace(/-->/g, "--&gt;").trimEnd())
      .filter((l) => l.trim() !== "")
      .join("\n");
    if (text.length > MAX_CUE_TEXT) {
      return fail(
        "cue_too_long",
        `Cue ${String(line)} is longer than ${String(MAX_CUE_TEXT)} characters.`,
      );
    }
    if (cues.length >= MAX_CUES) {
      return fail("too_many_cues", `A track holds at most ${String(MAX_CUES)} cues.`);
    }
    // SubRip numbers its cues: that number isn't an identifier worth keeping.
    // Nor one a parser could take for a block of its own (review: a SubRip
    // block named STYLE), nor a header-looking one.
    const keptId =
      id === undefined ||
      id === "" ||
      (!webvtt && /^\d+$/.test(id)) ||
      /^(NOTE|STYLE|REGION|WEBVTT)\b/i.test(id)
        ? undefined
        : id;
    cues.push(
      Object.freeze({
        start,
        end,
        ...(keptId === undefined || keptId.includes("-->") ? {} : { id: keptId }),
        ...(settings === undefined ? {} : { settings }),
        text,
      }),
    );
  }
  if (cues.length === 0) return fail("no_cues", "The captions hold no cue with times.");
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return { ok: true, cues: Object.freeze(cues) };
}

/** Cues written as WebVTT, in the one form Oculus serves. */
export function writeWebVtt(cues: readonly Cue[]): string {
  const blocks = cues.map((cue) =>
    [
      ...(cue.id === undefined ? [] : [cue.id]),
      `${cueTime(cue.start)} --> ${cueTime(cue.end)}${cue.settings === undefined ? "" : ` ${cue.settings}`}`,
      cue.text,
    ].join("\n"),
  );
  return `WEBVTT\n\n${blocks.join("\n\n")}\n`;
}

/** A BCP 47 language tag in its simple shape (`en`, `es-MX`, `zh-Hant-TW`). */
export function isTrackLanguage(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 35 &&
    /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|\d{3}))?(?:-(?:[A-Za-z0-9]{5,8}|\d[A-Za-z0-9]{3}))*$/.test(
      value,
    )
  );
}

export interface TrackInput {
  readonly kind: TrackKind;
  /** A BCP 47 tag; captions, subtitles and descriptions need one. */
  readonly language?: string;
  readonly label: string;
  /** The WebVTT as Oculus writes it. */
  readonly vtt: string;
  readonly cueCount: number;
}

/**
 * A track to save: its kind, language and label checked, its text read and
 * written out again. Chapters' text is their plain titles.
 */
export function validateTrack(
  input: unknown,
): { ok: true; value: TrackInput } | { ok: false; issues: readonly Issue[] } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, issues: [issue([], "invalid_track", "A track is an object.")] };
  }
  const o = input as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !["kind", "language", "label", "vtt"].includes(k));
  if (extra.length > 0) {
    return {
      ok: false,
      issues: [
        issue([extra[0] ?? ""], "unknown_key", "A track is its kind, language, label and vtt."),
      ],
    };
  }
  const issues: Issue[] = [];
  const kind = o.kind;
  if (!(TRACK_KINDS as readonly unknown[]).includes(kind)) {
    issues.push(
      issue(["kind"], "invalid_kind", "A track is captions, subtitles, descriptions or chapters."),
    );
  }
  const language = o.language === "" || o.language === null ? undefined : o.language;
  if (language !== undefined && !isTrackLanguage(language)) {
    issues.push(
      issue(["language"], "invalid_language", "A language is a tag such as en or es-MX."),
    );
  }
  if (language === undefined && kind !== "chapters") {
    issues.push(issue(["language"], "missing_language", "Say which language these are in."));
  }
  const label = typeof o.label === "string" ? cleanLine(o.label).replace(/\s+/g, " ").trim() : "";
  if (label === "" || Array.from(label).length > MAX_TRACK_LABEL) {
    issues.push(
      issue(["label"], "invalid_label", `A label is 1 to ${String(MAX_TRACK_LABEL)} characters.`),
    );
  }
  const read = readWebVtt(o.vtt);
  if (!read.ok) issues.push(...read.issues);
  if (issues.length > 0 || !read.ok) return { ok: false, issues };
  const cues =
    kind === "chapters"
      ? read.cues.map((c) =>
          Object.freeze({ ...c, text: cleanCueText(cleanLine(cueText(c.text))) }),
        )
      : read.cues;
  return {
    ok: true,
    value: Object.freeze({
      kind: kind as TrackKind,
      ...(language === undefined ? {} : { language: language as string }),
      label,
      vtt: writeWebVtt(cues),
      cueCount: cues.length,
    }),
  };
}
