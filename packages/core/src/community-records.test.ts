// Community records (T-174, D-661): what is taken, how each problem is
// named, and the review every one goes through. Every name is invented.
import { describe, expect, it } from "vitest";
import {
  COMMUNITY_RECORD_ACTIONS,
  COMMUNITY_RECORD_STATES,
  communityRecordMove,
  communityStateAfterEdit,
  sameCommunityWords,
  validateCommunityInvitation,
  validateCommunityNote,
  validateCommunityRecord,
} from "./community-records.js";

const WORDS = {
  voice: "community",
  credit: "Invented River People",
  title: "The basket that carried the seeds",
  description: "It carried seeds.",
};

const paths = (r: { ok: boolean; issues?: readonly { path: readonly unknown[] }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.path[0]);

describe("validateCommunityRecord", () => {
  it("takes the words, trimmed and normalized, with the rest empty", () => {
    const r = validateCommunityRecord({ ...WORDS, title: "  A title ", description: "a\r\nb\n" });
    expect(r).toEqual({
      ok: true,
      value: {
        voice: "community",
        credit: "Invented River People",
        author: "",
        title: "A title",
        description: "a\nb",
        dates: "",
        names: [],
        language: null,
        contactEmail: null,
        staffNote: "",
      },
    });
  });

  it("keeps names once each, a language and a contact address", () => {
    const r = validateCommunityRecord({
      ...WORDS,
      names: [" Invented Ada ", "Invented Ada", "", "Invented Creek"],
      language: "haw",
      contactEmail: "Someone@Example.org",
    });
    expect(r.ok && [r.value.names, r.value.language, r.value.contactEmail]).toEqual([
      ["Invented Ada", "Invented Creek"],
      "haw",
      expect.stringMatching(/^someone@example\.org$/iu),
    ]);
  });

  it("names every problem by its field", () => {
    expect(paths(validateCommunityRecord({}))).toEqual(["voice", "credit", "title", "description"]);
    expect(
      paths(
        validateCommunityRecord({
          ...WORDS,
          voice: "museum",
          credit: "two\nlines",
          author: "x".repeat(201),
          title: "x".repeat(301),
          description: "x".repeat(20_001),
          dates: 5,
          names: ["a\nb"],
          language: "not a language",
          contactEmail: "nobody",
          staffNote: "x".repeat(2_001),
          extra: 1,
        }),
      ),
    ).toEqual([
      "extra",
      "voice",
      "credit",
      "author",
      "title",
      "description",
      "dates",
      "names",
      "language",
      "contactEmail",
      "staffNote",
    ]);
    expect(
      paths(
        validateCommunityRecord({
          ...WORDS,
          names: Array.from({ length: 51 }, (_, i) => String(i)),
        }),
      ),
    ).toEqual(["names"]);
    for (const bad of [null, [], "x"]) expect(validateCommunityRecord(bad).ok).toBe(false);
    // A control character never gets in.
    expect(paths(validateCommunityRecord({ ...WORDS, description: "a\u0000b" }))).toEqual([
      "description",
    ]);
  });
});

describe("validateCommunityInvitation and notes", () => {
  it("open for 30 days unless said, at most 90", () => {
    expect(
      validateCommunityInvitation({ voice: "family", invited: "The Invented family" }),
    ).toEqual({
      ok: true,
      value: { voice: "family", invited: "The Invented family", message: "", days: 30 },
    });
    for (const days of [0, 91, 1.5, "3"]) {
      expect(paths(validateCommunityInvitation({ voice: "family", invited: "X", days }))).toEqual([
        "days",
      ]);
    }
    expect(paths(validateCommunityInvitation({ voice: "x", siteId: "y" }))).toEqual([
      "siteId",
      "voice",
      "invited",
    ]);
  });

  it("a note is text of at most 2,000 characters", () => {
    expect(validateCommunityNote(undefined)).toEqual({ ok: true, value: "" });
    expect(validateCommunityNote("x".repeat(2_001)).ok).toBe(false);
    expect(validateCommunityNote(5).ok).toBe(false);
  });
});

describe("the review", () => {
  it("publishes only from review, and new words never stay published", () => {
    const publishable = COMMUNITY_RECORD_STATES.filter((s) =>
      COMMUNITY_RECORD_ACTIONS.some((a) => communityRecordMove(s, a) === "published"),
    );
    expect(publishable).toEqual(["review"]);
    expect(COMMUNITY_RECORD_STATES.map(communityStateAfterEdit)).toEqual([
      "draft",
      "review",
      "review",
      "draft",
    ]);
    expect(communityRecordMove("review", "return")).toBe("draft");
    expect(communityRecordMove("published", "withdraw")).toBe("withdrawn");
    expect(communityRecordMove("withdrawn", "submit")).toBe("review");
    expect(communityRecordMove("draft", "withdraw")).toBeUndefined();
  });

  it("tells whether what the public reads changed", () => {
    const read = validateCommunityRecord(WORDS);
    const noted = validateCommunityRecord({ ...WORDS, staffNote: "Call first." });
    const other = validateCommunityRecord({ ...WORDS, dates: "long ago" });
    if (!read.ok || !noted.ok || !other.ok) throw new Error("not taken");
    expect(sameCommunityWords(read.value, noted.value)).toBe(true);
    expect(sameCommunityWords(read.value, other.value)).toBe(false);
  });
});
