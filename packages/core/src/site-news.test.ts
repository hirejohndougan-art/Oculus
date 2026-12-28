// A site's news posts and events as data (T-088j1, D-176): what core accepts
// and what it refuses, every value plain text. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  isNewsDate,
  isNewsSlug,
  MAX_NEWS_PARAGRAPHS,
  validateNewsPost,
  validateSiteEvent,
} from "./site-news.js";

const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);

const post = (extra: Record<string, unknown> = {}) => ({
  title: "The reading room reopens",
  slug: "reading-room-reopens",
  date: "2026-12-01",
  paragraphs: ["After the invented flood, the room is open again."],
  ...extra,
});

const event = (extra: Record<string, unknown> = {}) => ({
  title: "An invented lantern talk",
  startsAt: "2026-12-10T00:00Z",
  endsAt: "2026-12-10T01:30:00.000Z",
  place: " The reading room ",
  paragraphs: ["Bring your own lantern."],
  ...extra,
});

describe("a news post", () => {
  it("is accepted trimmed and frozen, its address lower-cased", () => {
    const r = validateNewsPost(
      post({ title: "  The reading room reopens ", slug: " Reopens-2026 " }),
    );
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value).toEqual({
      title: "The reading room reopens",
      slug: "reopens-2026",
      date: "2026-12-01",
      paragraphs: ["After the invented flood, the room is open again."],
    });
    expect(Object.isFrozen(r.value)).toBe(true);
    expect(Object.isFrozen(r.value.paragraphs)).toBe(true);
  });

  it("may have one of the site's pictures, by its ID (S-2850)", () => {
    const mediaId = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
    const r = validateNewsPost(post({ mediaId }));
    expect(r.ok && r.value.mediaId).toBe(mediaId);
    expect(codes(validateNewsPost(post({ mediaId: "https://example.org/a.png" })))).toEqual([
      "invalid_media",
    ]);
  });

  it("refuses what isn't plain, real or within its limits", () => {
    expect(codes(validateNewsPost(post({ title: "" })))).toEqual(["empty"]);
    expect(codes(validateNewsPost(post({ slug: "two--hyphens" })))).toEqual(["invalid_slug"]);
    expect(codes(validateNewsPost(post({ slug: "../etc" })))).toEqual(["invalid_slug"]);
    expect(codes(validateNewsPost(post({ slug: "x".repeat(81) })))).toEqual(["invalid_slug"]);
    expect(codes(validateNewsPost(post({ date: "2026-02-30" })))).toEqual(["invalid_date"]);
    expect(codes(validateNewsPost(post({ paragraphs: [] })))).toEqual(["invalid_paragraphs"]);
    expect(
      codes(validateNewsPost(post({ paragraphs: Array(MAX_NEWS_PARAGRAPHS + 1).fill("x") }))),
    ).toEqual(["invalid_paragraphs"]);
    expect(codes(validateNewsPost(post({ paragraphs: ["<b>bold</b>\u0007"] })))).not.toEqual([]);
    expect(codes(validateNewsPost(post({ importedFrom: "elsewhere" })))).toEqual(["unknown_key"]);
    expect(codes(validateNewsPost("A post"))).toEqual(["not_an_object"]);
  });

  it("reads only real days and plain slugs", () => {
    expect(isNewsDate("2026-12-01")).toBe(true);
    for (const bad of ["2026-13-01", "1799-12-31", "2026-1-1", "2026-12-01T00:00Z", 20261201]) {
      expect([bad, isNewsDate(bad)]).toEqual([bad, false]);
    }
    expect(isNewsSlug("opening-hours")).toBe(true);
    for (const bad of ["-start", "end-", "Upper", "with space", "", "a/b"]) {
      expect([bad, isNewsSlug(bad)]).toEqual([bad, false]);
    }
  });
});

describe("an event", () => {
  it("is accepted with UTC times, its place trimmed", () => {
    const r = validateSiteEvent(event());
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    expect(r.value).toEqual({
      title: "An invented lantern talk",
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-10T01:30:00.000Z",
      place: "The reading room",
      paragraphs: ["Bring your own lantern."],
    });
    const bare = validateSiteEvent({
      title: "A bare event",
      startsAt: "2026-12-10T00:00Z",
      endsAt: "2026-12-10T01:00Z",
    });
    expect(bare.ok && bare.value.paragraphs.length === 0 && !("place" in bare.value)).toBe(true);
  });

  it("refuses bad times, an end before the start, a span over a year, and unknown keys", () => {
    expect(codes(validateSiteEvent(event({ startsAt: "10 December" })))).toEqual([
      "invalid_event_time",
    ]);
    expect(codes(validateSiteEvent(event({ endsAt: "2026-12-10T00:00Z" })))).toEqual([
      "ends_before_start",
    ]);
    expect(codes(validateSiteEvent(event({ endsAt: "2028-01-01T00:00Z" })))).toEqual(["too_long"]);
    expect(codes(validateSiteEvent(event({ place: "" })))).toEqual(["empty"]);
    expect(codes(validateSiteEvent(event({ importedFrom: { site: "x" } })))).toEqual([
      "unknown_key",
    ]);
  });
});
