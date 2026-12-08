// WebVTT captions, subtitles, descriptions and chapters (T-141c, D-363):
// read from WebVTT or SubRip, checked, and written out again in one plain
// form; hostile input (script tags, HTML, header tricks, huge and broken
// files) never comes back as it went in. Every caption is invented.
import { describe, expect, it } from "vitest";
import {
  MAX_CUES,
  MAX_CUE_TEXT,
  MAX_WEBVTT_LENGTH,
  cleanCueText,
  cueText,
  cueTime,
  isTrackLanguage,
  parseCueTime,
  readWebVtt,
  validateTrack,
  writeWebVtt,
} from "./webvtt.js";

const VTT = `WEBVTT - an invented interview
Kind: captions

NOTE a comment that is dropped

STYLE
::cue { color: red; background: url(https://example.invalid/x) }

intro
00:00:01.000 --> 00:00:04.500 align:start line:0 bogus:1 position:10%,line-left
<v Interviewer>Where were you born?

00:04.500 --> 00:00:09.000
<v.loud Ruth>In Dickinson, <i>on the bayou</i>,
in 1921 &amp; raised there.
`;

describe("reading WebVTT", () => {
  it("reads cues, keeps known settings and markup, and writes one plain form", () => {
    const read = readWebVtt(VTT);
    if (!read.ok) throw new Error(JSON.stringify(read.issues));
    expect(read.cues).toEqual([
      {
        start: 1000,
        end: 4500,
        id: "intro",
        settings: "align:start line:0 position:10%,line-left",
        text: "<v Interviewer>Where were you born?",
      },
      {
        start: 4500,
        end: 9000,
        text: "<v.loud Ruth>In Dickinson, <i>on the bayou</i>,\nin 1921 &amp; raised there.",
      },
    ]);
    expect(writeWebVtt(read.cues)).toBe(
      "WEBVTT\n\nintro\n00:00:01.000 --> 00:00:04.500 align:start line:0 position:10%,line-left\n<v Interviewer>Where were you born?\n\n00:00:04.500 --> 00:00:09.000\n<v.loud Ruth>In Dickinson, <i>on the bayou</i>,\nin 1921 &amp; raised there.\n",
    );
    // What Oculus writes reads back the same.
    const again = readWebVtt(writeWebVtt(read.cues));
    expect(again.ok && again.cues).toEqual(read.cues);
  });

  it("reads SubRip, dropping its numbers and font tags", () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:02,000\r\n<font color="red">Hello</font> <b>there</b>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,250\r\nSecond line\r\n';
    const read = readWebVtt(srt);
    expect(read.ok && read.cues).toEqual([
      { start: 1000, end: 2000, text: "Hello <b>there</b>" },
      { start: 3000, end: 4250, text: "Second line" },
    ]);
  });

  it("sorts cues by start, and reads times up to 100 hours", () => {
    const read = readWebVtt(
      "WEBVTT\n\n99:00:00.000 --> 99:00:01.000\nlate\n\n00:00:00.000 --> 00:00:01.000\nearly\n",
    );
    expect(read.ok && read.cues.map((c) => c.text)).toEqual(["early", "late"]);
    expect(parseCueTime("100:00:00.000")).toBe(100 * 3600 * 1000);
    expect(parseCueTime("100:00:00.001")).toBeUndefined();
    expect(parseCueTime("00:60:00.000")).toBeUndefined();
    expect(parseCueTime("0:00:00.00")).toBeUndefined();
    expect(cueTime(3_723_004)).toBe("01:02:03.004");
  });

  it("refuses what isn't captions, broken times, and files past the limits", () => {
    const code = (input: unknown) => {
      const r = readWebVtt(input);
      return r.ok ? "ok" : r.issues[0]?.code;
    };
    expect(code(42)).toBe("invalid_vtt");
    expect(code("<html><script>alert(1)</script></html>")).toBe("not_vtt");
    expect(code("WEBVTT\n\nNOTE only a note\n")).toBe("no_cues");
    expect(code("WEBVTT\n\n00:00:02.000 --> 00:00:01.000\nbackwards\n")).toBe("invalid_cue_time");
    expect(code("WEBVTT\n\n00:00:01.000 --> soon\nx\n")).toBe("invalid_cue_time");
    expect(code(`WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n${"x".repeat(MAX_CUE_TEXT + 1)}\n`)).toBe(
      "cue_too_long",
    );
    expect(code("x".repeat(MAX_WEBVTT_LENGTH + 1))).toBe("vtt_too_long");
    const many = Array.from(
      { length: MAX_CUES + 1 },
      (_, i) => `${cueTime(i * 10)} --> ${cueTime(i * 10 + 5)}\nx`,
    ).join("\n\n");
    expect(code(`WEBVTT\n\n${many}\n`)).toBe("too_many_cues");
  });
});

describe("cue text is only WebVTT's own markup", () => {
  it("drops HTML and script, escapes stray characters, keeps the words", () => {
    expect(cleanCueText('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert("x")&lt;/script&gt;',
    );
    expect(cleanCueText('<img src=x onerror="alert(1)">hi')).toBe(
      '&lt;img src=x onerror="alert(1)"&gt;hi',
    );
    expect(cleanCueText("<a href='javascript:alert(1)'>link</a>")).toBe(
      "&lt;a href='javascript:alert(1)'&gt;link&lt;/a&gt;",
    );
    // Words in brackets are kept (review).
    expect(cleanCueText("<laughs> yes")).toBe("&lt;laughs&gt; yes");
    expect(cleanCueText("if a<b and c>d")).toBe("if a&lt;b and c&gt;d");
    expect(cleanCueText("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d");
    expect(cleanCueText("<i onclick=x>t</i>")).toBe("&lt;i onclick=x&gt;t</i>");
    expect(cleanCueText("<c.one.two>x</c> <00:00:01.500>y")).toBe(
      "<c.one.two>x</c> <00:00:01.500>y",
    );
    expect(cleanCueText("<lang es-MX>hola</lang>")).toBe("<lang es-MX>hola</lang>");
    expect(cleanCueText("<v Ruth <b>x")).toBe("&lt;v Ruth <b>x");
    expect(cleanCueText("&#x3c;&unknown;")).toBe("&#x3c;&amp;unknown;");
  });

  it("never lets a cue's text end the cue or start another", () => {
    const read = readWebVtt(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nline --> 00:00:05.000 --> 00:00:09.000\n",
    );
    if (!read.ok) throw new Error("refused");
    expect(read.cues).toHaveLength(1);
    expect(writeWebVtt(read.cues)).not.toMatch(/line -->/);
    // Control characters and a NUL never reach the output.
    const nul = readWebVtt("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\na\u0000b\u0007c\u001b[31m\n");
    expect(nul.ok && nul.cues[0]?.text).toBe("a\uFFFDbc[31m");
  });

  it("gives plain words for a transcript", () => {
    expect(cueText("<v Ruth>In <i>1921</i> &amp; after\nthat &#65;&#x42;")).toBe(
      "In 1921 & after that AB",
    );
    expect(cueText("&#0;&#xD800;")).toBe("\uFFFD\uFFFD");
  });
});

describe("review fixes (T-141c)", () => {
  it("reads a line of many < in linear time, and refuses an over-long line before cleaning it", () => {
    const line = "<".repeat(MAX_CUE_TEXT);
    const started = Date.now();
    const read = readWebVtt(`WEBVTT\n\n00:00.000 --> 00:01.000\n${line}\n`);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(read.ok).toBe(false); // escaped, it is longer than a cue may be
    const huge = readWebVtt(`WEBVTT\n\n00:00.000 --> 00:01.000\n${"<".repeat(500_000)}\n`);
    expect(!huge.ok && huge.issues[0]?.code).toBe("cue_too_long");
  });

  it("never keeps an identifier that reads as a STYLE, REGION or NOTE block", () => {
    const srt =
      "STYLE\n00:00:00,000 --> 00:00:01,000\n{} ::cue { background:url(https://example.invalid/x) }\n";
    const read = readWebVtt(srt);
    if (!read.ok) throw new Error("refused");
    expect(read.cues[0]?.id).toBeUndefined();
    expect(writeWebVtt(read.cues)).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n{} ::cue { background:url(https://example.invalid/x) }\n",
    );
    for (const id of ["WEBVTT", "style", "Note to self", "region 2"]) {
      const r = readWebVtt(`WEBVTT\n\n${id}\n00:00.000 --> 00:01.000\nx\n`);
      expect(r.ok && r.cues[0]?.id, id).toBeUndefined();
    }
  });

  it("ends the header at a line of spaces, so the first cue isn't lost", () => {
    const read = readWebVtt("WEBVTT\n \n00:00.000 --> 00:01.000\nfirst\n");
    expect(read.ok && read.cues.map((c) => c.text)).toEqual(["first"]);
  });

  it("keeps control characters out of chapter titles made from entities", () => {
    const track = validateTrack({
      kind: "chapters",
      label: "Chapters",
      vtt: "WEBVTT\n\n00:00.000 --> 00:01.000\nA&#127;B&#x85;C&#xFEFF;D\n",
    });
    expect(track.ok && track.value.vtt).toBe("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nABC D\n");
  });
});

describe("a track to save", () => {
  it("checks the kind, language and label, and writes the text out again", () => {
    const ok = validateTrack({ kind: "captions", language: "en", label: "English", vtt: VTT });
    expect(ok.ok && ok.value.cueCount).toBe(2);
    expect(ok.ok && ok.value.vtt.startsWith("WEBVTT\n\nintro\n")).toBe(true);
    expect(ok.ok && ok.value.vtt).not.toContain("STYLE");
    const chapters = validateTrack({
      kind: "chapters",
      label: "Chapters",
      vtt: "WEBVTT\n\n00:00:00.000 --> 00:05:00.000\n<b>Early life</b> & school\n",
    });
    expect(chapters.ok && chapters.value.vtt).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:05:00.000\nEarly life &amp; school\n",
    );
    expect(chapters.ok && chapters.value.language).toBeUndefined();
    const codes = (input: unknown) => {
      const r = validateTrack(input);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    expect(codes({ kind: "metadata", language: "en", label: "x", vtt: VTT })).toEqual([
      "invalid_kind",
    ]);
    expect(codes({ kind: "captions", label: "x", vtt: VTT })).toEqual(["missing_language"]);
    expect(codes({ kind: "captions", language: "english!", label: "x", vtt: VTT })).toEqual([
      "invalid_language",
    ]);
    expect(codes({ kind: "captions", language: "en", label: " ", vtt: VTT })).toEqual([
      "invalid_label",
    ]);
    expect(codes({ kind: "captions", language: "en", label: "x".repeat(101), vtt: VTT })).toEqual([
      "invalid_label",
    ]);
    expect(
      codes({ kind: "captions", language: "en", label: "x", vtt: VTT, __proto__x: 1 }),
    ).toEqual(["unknown_key"]);
    expect(codes(null)).toEqual(["invalid_track"]);
    expect(codes({ kind: "subtitles", language: "es", label: "Español", vtt: "nope" })).toEqual([
      "not_vtt",
    ]);
  });

  it("knows simple language tags", () => {
    for (const tag of ["en", "es-MX", "zh-Hant-TW", "nv", "es-419", "de-CH-1996"]) {
      expect(isTrackLanguage(tag), tag).toBe(true);
    }
    for (const tag of ["", "e", "english", "en_US", "en-", "-en", 7, "en-US\n", "x".repeat(40)]) {
      expect(isTrackLanguage(tag), String(tag)).toBe(false);
    }
  });
});
