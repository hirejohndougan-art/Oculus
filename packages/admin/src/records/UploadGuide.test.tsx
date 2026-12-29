// @vitest-environment jsdom
/** What staff are told before they add a recording (S-3100). Invented files only. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RecordingNote, recordingWarning } from "./UploadGuide";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
function box(type: string, ...parts: readonly Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(bytes(type), 4);
  let at = 8;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** An invented film with one video track of `codec`, and no pictures in it. */
function film(brand: string, codec: string, name: string): File {
  const hdlr = new Uint8Array(24);
  hdlr.set(bytes("vide"), 8);
  const stsd = new Uint8Array(8);
  stsd[7] = 1;
  const moov = box(
    "moov",
    box(
      "trak",
      box(
        "mdia",
        box("hdlr", hdlr),
        box("minf", box("stbl", box("stsd", stsd, box(codec, new Uint8Array(78))))),
      ),
    ),
  );
  const ftyp = box("ftyp", bytes(brand), new Uint8Array(4));
  return new File([ftyp.slice(), moov.slice()] as BlobPart[], name);
}

afterEach(cleanup);

describe("which recordings play (S-3100)", () => {
  it("says nothing of H.264 in MP4, or of a file that isn't a recording", async () => {
    expect(await recordingWarning(film("isom", "avc1", "parade.mp4"))).toBeUndefined();
    expect(await recordingWarning(new File(["x"], "page.jpg"))).toBeUndefined();
  });

  it("warns of H.265, and of a MOV whatever is in it", async () => {
    expect(await recordingWarning(film("isom", "hvc1", "parade.mp4"))).toMatch(/convert it first/);
    expect(await recordingWarning(film("qt  ", "avc1", "parade.mov"))).toMatch(/convert it first/);
  });

  it("says who can't play AV1", async () => {
    render(<RecordingNote file={film("isom", "av01", "parade.mp4")} />);
    expect(await screen.findByText(/This video is AV1\. Older iPhones/)).toBeTruthy();
  });
});
