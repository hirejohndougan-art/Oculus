// S-177: the forms' seals and the edit bar's passes are keyed from
// OCULUS_SECRET_KEY, so a seal drawn by one process opens in another started
// with the same key (one-request mode starts a process per request), and
// not in one started with another key.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadSecretKeyring, sealKeyFor } from "@oculus/db";
import { FormSeal } from "./deed-form-page.js";
import { EditorPasses } from "./editor-bar.js";
import { FORM_LIMITS, SubmissionSeal } from "./site-form-page.js";

const SECRET = randomBytes(32).toString("base64url");
const SITE = "3f2a1b0c-4d5e-4f60-8a71-92b3c4d5e6f7";
const PAGE = "6a2f4c1e-3b5d-4e7f-8a9b-0c1d2e3f4a5b";
const T0 = 1_800_000_000_000;
const LATER = T0 + FORM_LIMITS.minFillSeconds * 1000;

/** A keyring as a fresh process would load it. */
const process = (secret = SECRET) => loadSecretKeyring({ OCULUS_SECRET_KEY: secret });

describe("seal keys from the secret key", () => {
  it("are the same in every process with the same key, and differ by label", () => {
    const a = process();
    const b = process();
    expect(sealKeyFor(a, "site form").equals(sealKeyFor(b, "site form"))).toBe(true);
    expect(sealKeyFor(a, "site form")).toHaveLength(32);
    const labels = (["site form", "deed form", "editor pass"] as const).map((label) =>
      sealKeyFor(a, label).toString("hex"),
    );
    expect(new Set(labels).size).toBe(3);
    expect(sealKeyFor(process(randomBytes(32).toString("base64url")), "site form")).not.toEqual(
      sealKeyFor(a, "site form"),
    );
  });

  it("let a site form's seal drawn in one process be taken in the next", () => {
    const token = new SubmissionSeal(sealKeyFor(process(), "site form")).seal(SITE, PAGE, T0);
    const next = new SubmissionSeal(sealKeyFor(process(), "site form"));
    expect(next.check(token, SITE, PAGE, LATER)).toBe("ok");
    // Another install's key, or the deed form's key, doesn't open it.
    const other = process(randomBytes(32).toString("base64url"));
    expect(new SubmissionSeal(sealKeyFor(other, "site form")).check(token, SITE, PAGE, LATER)).toBe(
      "broken",
    );
    expect(
      new SubmissionSeal(sealKeyFor(process(), "deed form")).check(token, SITE, PAGE, LATER),
    ).toBe("broken");
  });

  it("let the deed form's seal drawn in one process be checked in the next", () => {
    const form = { siteId: SITE, templateId: PAGE, version: 3 };
    const token = new FormSeal(sealKeyFor(process(), "deed form")).seal(form, T0);
    expect(new FormSeal(sealKeyFor(process(), "deed form")).check(token, form, T0 + 60_000)).toBe(
      "ok",
    );
    expect(new FormSeal(randomBytes(32)).check(token, form, T0 + 60_000)).toBe("broken");
  });

  it("let an editor pass made by one process be taken by the next", () => {
    const make = new EditorPasses({ key: sealKeyFor(process(), "editor pass"), clock: () => T0 });
    const take = new EditorPasses({ key: sealKeyFor(process(), "editor pass"), clock: () => T0 });
    const stranger = new EditorPasses({ key: randomBytes(32), clock: () => T0 });
    // What its holder may do goes with it (S-907b).
    const may = { design: false, records: true };
    const pass = make.issuePass(SITE, may);
    expect(stranger.takePass(pass, SITE)).toBeUndefined();
    expect(take.takePass(pass, SITE)).toEqual(may);
    // The bar's cookie, set by one request, is shown by the next.
    expect(take.barShown(make.barCookie(SITE, may), SITE)).toEqual(may);
    expect(stranger.barShown(make.barCookie(SITE, may), SITE)).toBeUndefined();
  });
});
