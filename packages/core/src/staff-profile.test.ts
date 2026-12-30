// A person's profile for the people they work with (S-3170, D-1500): checked
// whole, what others see of it, and which bytes are a photo. Invented people.
import { describe, expect, it } from "vitest";
import {
  EMPTY_STAFF_PROFILE,
  MAX_STAFF_PHOTO_BYTES,
  checkStaffProfile,
  isStaffPhoto,
  staffProfileFor,
} from "./staff-profile.js";

const full = {
  title: "Cataloger",
  about: "I describe photographs.\n\nAsk me anything.",
  subjects: ["Trains", "Maps"],
  email: "Ada@Example.org",
  phone: "555-0100",
  mobile: "555-0101",
  address: "1 Invented Street",
  private: ["address", "mobile"],
  reach: "email",
  days: ["fri", "mon"],
};
const codes = (input: unknown) => {
  const r = checkStaffProfile(input);
  return r.ok ? [] : r.issues.map((i) => `${i.path.join(".")}:${i.code}`);
};

describe("a staff profile", () => {
  it("keeps what was written, with lists in one order and line breaks as spaces", () => {
    const r = checkStaffProfile(full);
    expect(r.ok && r.value).toEqual({
      ...full,
      about: "I describe photographs. Ask me anything.",
      email: "ada@example.org",
      private: ["mobile", "address"],
      days: ["mon", "fri"],
    });
  });

  it("needs nothing, and starts with a mobile and an address private", () => {
    const r = checkStaffProfile({});
    expect(r.ok && r.value).toEqual(EMPTY_STAFF_PROFILE);
    expect(EMPTY_STAFF_PROFILE.private).toEqual(["mobile", "address"]);
  });

  it("finds every problem, and refuses what it doesn't know", () => {
    expect(
      codes({ ...full, email: "nope", reach: "pigeon", days: ["someday"], private: ["title"] }),
    ).toEqual([
      "email:invalid_email",
      "private:invalid_choice",
      "days:invalid_choice",
      "reach:invalid_choice",
    ]);
    expect(codes({ ...full, systemAdmin: true })).toHaveLength(1);
    expect(codes("Ada")).toEqual([":not_an_object"]);
    expect(codes({ ...full, subjects: Array.from({ length: 21 }, () => "x") })).toEqual([
      "subjects:invalid_list",
    ]);
  });

  it("shows others the open contacts only, and doesn't say something was kept back", () => {
    const r = checkStaffProfile(full);
    if (!r.ok) throw new Error("not a profile");
    expect(staffProfileFor(r.value, "anyone")).toMatchObject({
      email: "ada@example.org",
      phone: "555-0100",
      mobile: "",
      address: "",
      private: [],
    });
    expect(staffProfileFor(r.value, "manager")).toBe(r.value);
    // "Best reached by phone" would say that a number is kept back (S-2046).
    const best = (reach: string, kept: readonly string[]) => {
      const p = checkStaffProfile({ ...full, reach, private: kept });
      if (!p.ok) throw new Error("not a profile");
      return staffProfileFor(p.value, "anyone").reach;
    };
    expect(best("phone", ["phone", "mobile"])).toBeNull();
    expect(best("phone", ["phone"])).toBe("phone");
    expect(best("email", ["email"])).toBeNull();
    expect(best("message", ["email", "phone", "mobile"])).toBe("message");
  });
});

describe("a photo", () => {
  const jpeg = (length: number) => {
    const bytes = new Uint8Array(length);
    bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    bytes.set([0xff, 0xd9], length - 2);
    return bytes;
  };
  it("is a whole JPEG, not too large", () => {
    expect(isStaffPhoto(jpeg(5_000))).toBe(true);
    expect(isStaffPhoto(jpeg(MAX_STAFF_PHOTO_BYTES + 1))).toBe(false);
    expect(isStaffPhoto(jpeg(5_000).subarray(0, 4_000))).toBe(false);
    expect(isStaffPhoto(new TextEncoder().encode(`<svg>${"x".repeat(500)}</svg>`))).toBe(false);
  });
});
