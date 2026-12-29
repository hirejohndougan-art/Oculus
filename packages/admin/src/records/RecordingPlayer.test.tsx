// @vitest-environment jsdom
// The player for a recording (T-141d, D-363): a Play button only for the
// recordings the server plays, the browser's own player with the play
// route and a <track> per caption track, a transcript from the captions
// that seeks and can be searched (cue text shown as text, never markup),
// chapters, a link to a moment, a moment's link opening the player, and
// adding and removing tracks. Every name and caption is invented.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../api";
import { SITE_1 } from "../testing.fixtures";
import { FilesPanel } from "./FilesPanel";
import { clock, momentFromHash } from "./moments";
import { captionText } from "./RecordingPlayer";
import { RECORD_ID } from "./records.fixtures";

const MP3 = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "interview.mp3",
  size: 4096,
  mediaType: "audio/mpeg",
  createdAt: "2026-11-24T12:00:00.000Z",
  scan: "clean",
};
const PDF = {
  ...MP3,
  id: "55555555-5555-4555-8555-555555555555",
  name: "notes.pdf",
  mediaType: "application/pdf",
};
const FILES = `/api/records/${RECORD_ID}/files`;
const TRACKS = `${FILES}/${MP3.id}/tracks`;
const CAPTIONS = {
  id: "66666666-6666-4666-8666-666666666666",
  kind: "captions",
  language: "en",
  label: "English",
  cueCount: 2,
};
const CHAPTERS = {
  ...CAPTIONS,
  id: "77777777-7777-4777-8777-777777777777",
  kind: "chapters",
  language: "",
  label: "Chapters",
};
const CAPTION_VTT =
  "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Ruth>Where were you &lt;img src=x onerror=alert(1)&gt; born?\n\n00:00:04.000 --> 00:00:06.000\nOn the bayou.\n";
const CHAPTER_VTT = "WEBVTT\n\n00:00:00.000 --> 00:02:00.000\nEarly life\n";

interface Sent {
  method: string;
  path: string;
  body: unknown;
}

function server(tracks: unknown[]) {
  const sent: Sent[] = [];
  setCsrfToken("c".repeat(43));
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      sent.push({ method, path, body });
      const json = (status: number, value: unknown) =>
        Promise.resolve(
          new Response(JSON.stringify(value), {
            status,
            headers: { "content-type": "application/json" },
          }),
        );
      if (path === FILES) return json(200, { files: [MP3, PDF] });
      if (path === TRACKS && method === "GET") return json(200, { tracks });
      if (path === TRACKS && method === "POST") return json(201, { track: CAPTIONS });
      if (path === `${TRACKS}/${CAPTIONS.id}` && method === "DELETE") {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (path === `${TRACKS}/${CAPTIONS.id}/vtt`)
        return Promise.resolve(new Response(CAPTION_VTT));
      if (path === `${TRACKS}/${CHAPTERS.id}/vtt`)
        return Promise.resolve(new Response(CHAPTER_VTT));
      return json(404, { error: "not_found" });
    }),
  );
  return sent;
}

function show(canUpload = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FilesPanel siteId={SITE_1} recordId={RECORD_ID} version={4} canUpload={canUpload} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

describe("the recording player", () => {
  it("offers Play only for recordings, and plays one with its tracks and transcript", async () => {
    server([CAPTIONS, CHAPTERS]);
    show();
    const play = await screen.findByRole("button", { name: "Play interview.mp3" });
    expect(screen.queryByRole("button", { name: "Play notes.pdf" })).toBeNull();
    await userEvent.click(play);
    await screen.findByRole("heading", { name: "Playing interview.mp3" });
    const audio = document.querySelector("audio");
    expect(audio?.getAttribute("src")).toBe(`${FILES}/${MP3.id}/play`);
    expect(audio?.hasAttribute("controls")).toBe(true);
    const transcript = await screen.findByRole("region", { name: "Transcript" });
    const tracks = [...(audio?.querySelectorAll("track") ?? [])];
    // Chapters aren't a <track> to show: they are the list below.
    expect(
      tracks.map((t) => [t.getAttribute("kind"), t.getAttribute("srclang"), t.getAttribute("src")]),
    ).toEqual([["captions", "en", `${TRACKS}/${CAPTIONS.id}/vtt`]]);
    // Cue text is words, never markup.
    expect(
      await within(transcript).findByText(/Where were you <img src=x onerror=alert\(1\)> born\?/),
    ).toBeTruthy();
    expect(document.querySelector("img[src='x']")).toBeNull();
    const chapters = await screen.findByRole("navigation", { name: "Chapters" });
    expect(within(chapters).getByRole("button", { name: "0:00 Early life" })).toBeTruthy();
    // Searching keeps the matching lines.
    await userEvent.type(within(transcript).getByLabelText("Search the transcript"), "bayou");
    await waitFor(() => {
      expect(within(transcript).queryByText(/Where were you/)).toBeNull();
    });
    expect(within(transcript).getByText(/On the bayou/)).toBeTruthy();
    expect(within(transcript).getByText("1 of 2 lines.")).toBeTruthy();
  });

  it("adds and removes tracks for people who may change the record", async () => {
    const sent = server([CAPTIONS]);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Play interview.mp3" }));
    await screen.findByText("Captions: English (en), 2 lines");
    await userEvent.type(screen.getByLabelText("Or type or paste them"), "WEBVTT");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Added English.");
    expect(sent.find((s) => s.method === "POST" && s.path === TRACKS)?.body).toEqual({
      track: { kind: "captions", language: "en", label: "English", vtt: "WEBVTT" },
    });
    // Asked first: what was typed isn't kept anywhere (S-1738).
    await userEvent.click(screen.getByRole("button", { name: "Remove English" }));
    expect(await screen.findByText(/can't be brought back/)).toBeTruthy();
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Remove it" }));
    await screen.findByText("Removed English.");
    expect(sent.some((s) => s.method === "DELETE" && s.path === `${TRACKS}/${CAPTIONS.id}`)).toBe(
      true,
    );
  });

  it("offers no changes to people who may only look, and says when there are no captions", async () => {
    server([]);
    show(false);
    await userEvent.click(await screen.findByRole("button", { name: "Play interview.mp3" }));
    await screen.findByText(/No captions yet/);
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
  });

  it("opens the player from a moment's link, and reads moments and times", async () => {
    window.location.hash = `#play=${MP3.id}&t=83`;
    server([]);
    show();
    await screen.findByRole("heading", { name: "Playing interview.mp3" });
    expect(momentFromHash(`#play=${MP3.id}&t=83`)).toEqual({ fileId: MP3.id, t: 83 });
    expect(momentFromHash("#play=../etc&t=1")).toBeUndefined();
    expect(momentFromHash(`#play=${MP3.id}&t=-1`)).toBeUndefined();
    expect(clock(83)).toBe("1:23");
    expect(clock(3723)).toBe("1:02:03");
  });

  it("tells lines with the same times apart when searching (S-1738)", async () => {
    const twoAtOnce =
      "WEBVTT\n\n" +
      ["The ferry", "No, the train", "The ferry again"]
        .map((line) => `00:00:01.000 --> 00:00:03.000\n${line}\n`)
        .join("\n");
    server([CAPTIONS]);
    const answer = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((path, init) =>
      path === `${TRACKS}/${CAPTIONS.id}/vtt`
        ? Promise.resolve(new Response(twoAtOnce))
        : (answer?.(path, init) ?? Promise.reject(new Error("no answer"))),
    );
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Play interview.mp3" }));
    const transcript = await screen.findByRole("region", { name: "Transcript" });
    await within(transcript).findByText(/No, the train/);
    await userEvent.type(within(transcript).getByLabelText("Search the transcript"), "train");
    await waitFor(() => {
      expect(within(transcript).getAllByRole("listitem")).toHaveLength(1);
    });
    expect(errors.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
    errors.mockRestore();
  });

  it("reads caption files older Windows programs wrote (S-1738)", () => {
    const words = "Se\u00f1ora Pe\u00f1a";
    expect(captionText(new TextEncoder().encode(words))).toBe(words);
    expect(captionText(Uint8Array.from(words, (c) => c.charCodeAt(0)))).toBe(words);
    const wide = [0xff, 0xfe, ...Array.from(words).flatMap((c) => [c.charCodeAt(0), 0])];
    expect(captionText(Uint8Array.from(wide)).replace("\ufeff", "")).toBe(words);
  });
});
