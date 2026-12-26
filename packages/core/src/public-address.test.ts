// The address a printed QR code holds, and reading it back (T-166, T-207r, S-1110).
import { describe, expect, it } from "vitest";
import { idOfCodeAddress, publicCodeAddress } from "./public-address.js";

const ID = "b1111111-1111-4111-8111-111111111111";

describe("a QR code's address", () => {
  it("is /r/<id> under the site's address, and reads back as the ID", () => {
    for (const origin of [
      "https://archive.example.org",
      "http://localhost:4781",
      "https://oculus.example.org/cemetery-walk",
    ]) {
      expect(publicCodeAddress(origin, ID)).toBe(`${origin}/r/${ID}`);
      expect(publicCodeAddress(`${origin}/`, ID)).toBe(`${origin}/r/${ID}`);
      expect(idOfCodeAddress(`${origin}/r/${ID}`)).toBe(ID);
    }
  });

  it("is none for a site with no address", () => {
    for (const origin of [
      null,
      undefined,
      "",
      "archive.example.org",
      "javascript:alert(1)",
      "https://a.example/x?y",
      "https://a.example/x#y",
      "https://user:pw@a.example/x",
    ]) {
      expect(publicCodeAddress(origin, ID)).toBeUndefined();
    }
  });

  it("reads no ID from any other text", () => {
    for (const text of [
      "",
      ID,
      `/r/${ID}`,
      `https://a.example/r/${ID}/edit`,
      `https://a.example/r/${ID}?x=1`,
      `https://a.example/?next=/r/${ID}`,
      `https://a.example/x#/r/${ID}`,
      `https://a.example/Upper/r/${ID}`,
      `javascript:alert(1)//r/${ID}`,
    ]) {
      expect([text, idOfCodeAddress(text)]).toEqual([text, undefined]);
    }
  });
});
