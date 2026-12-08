/**
 * An organization's own pictures on the sign-in screens (T-124k, D-409;
 * storage: migration 0437). A system manager chooses up to 12 published
 * digital assets of the collection, each with a credit line; the sign-in
 * screens show them in turn in place of the falling icons (still the
 * default). Only what the public may see of an asset is ever shown there:
 * the admin's signed-out route reads each through the public reader's rules.
 *
 * **Who.** Listing, choosing and taking away take being a system manager
 * (the sign-in screens are the whole install's). Anyone else is
 * `not_permitted`. An asset the person can't see, or of another
 * organization, is `unknown_record`; another kind of record `not_an_asset`.
 * Each change is logged with who and when.
 */
import { isRecordId, issue, type OrganizationId, type RecordId } from "@oculus/core";
import {
  MAX_SIGN_IN_PICTURES,
  SIGN_IN_CREDIT_MAX,
  SIGN_IN_PICTURE_LIMIT,
  SIGN_IN_PICTURE_NOT_ASSET,
  deleteSignInPicture,
  listSignInPictures,
  lockRecord,
  readRecordPlace,
  writeSignInPicture,
  type Queryable,
  type StoredSignInPicture,
} from "@oculus/db";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An organization's sign-in pictures as its system managers see them. */
export interface SignInPicturesView {
  readonly pictures: readonly StoredSignInPicture[];
  /** The most it may keep. */
  readonly max: number;
}

export interface SignInPictureOperations {
  /** The organization's sign-in pictures (system managers). */
  listSignInPictures(context: unknown): Promise<ServiceResult<SignInPicturesView>>;
  /** Chooses a digital asset as a sign-in picture `{ credit }`, or changes its credit line. */
  setSignInPicture(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<SignInPicturesView>>;
  /** Takes an asset off the sign-in screens. */
  removeSignInPicture(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<SignInPicturesView>>;
}

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "Only a system manager chooses the sign-in pictures.");
const UNKNOWN = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such record here.");
const NOT_AN_ASSET = (): ServiceRefusal =>
  refusal(["recordId"], "not_an_asset", "Only a digital asset's picture is shown when signing in.");

/**
 * Controls, format characters (the bidirectional and zero-width ones), lone
 * surrogates and the line and paragraph separators: a credit line is one
 * plain line of text, shown to everyone who opens the sign-in screen.
 */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u;

export function isSignInCredit(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= SIGN_IN_CREDIT_MAX &&
    !UNSAFE.test(value)
  );
}

export function signInPictureOperations(run: Runner): SignInPictureOperations {
  async function manager(tx: Queryable, who: Who) {
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    if (!access.value.systemManager) return NOT_PERMITTED();
    return { ok: true as const, userId: access.userId };
  }

  async function view(tx: Queryable, who: Who): Promise<SignInPicturesView> {
    return Object.freeze({
      pictures: await listSignInPictures(tx, who.organizationId),
      max: MAX_SIGN_IN_PICTURES,
    });
  }

  /** The asset under its row lock: a digital asset of this organization. */
  async function asset(
    tx: Queryable,
    who: Who,
    recordId: unknown,
  ): Promise<{ ok: true; recordId: RecordId } | ServiceRefusal> {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    if ((await lockRecord(tx, who.organizationId, recordId, "share")) === undefined) {
      return UNKNOWN();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return UNKNOWN();
    if (place.kind !== "digital_asset") return NOT_AN_ASSET();
    return { ok: true, recordId };
  }

  return {
    listSignInPictures(context) {
      return run("listSignInPictures", context, async (tx, who) => {
        const ok = await manager(tx, who);
        if (!ok.ok) return ok;
        return { ok: true, value: await view(tx, who) };
      });
    },

    setSignInPicture(context, recordId, request) {
      return run("setSignInPicture", context, async (tx, who) => {
        if (!hasOnly(request, ["credit"]) || !isSignInCredit(own(request, "credit"))) {
          return refusal(
            ["credit"],
            "invalid_credit",
            `A credit line is one line of 1 to ${String(SIGN_IN_CREDIT_MAX)} characters.`,
          );
        }
        const credit = (own(request, "credit") as string).trim();
        const ok = await manager(tx, who);
        if (!ok.ok) return ok;
        const found = await asset(tx, who, recordId);
        if (!found.ok) return found;
        try {
          await writeSignInPicture(tx, who.organizationId, found.recordId, ok.userId, credit);
        } catch (error) {
          const constraint = (error as { constraint?: unknown } | null)?.constraint;
          if (constraint === SIGN_IN_PICTURE_NOT_ASSET) return NOT_AN_ASSET();
          if (constraint === SIGN_IN_PICTURE_LIMIT) {
            return refusal(
              ["recordId"],
              "too_many_pictures",
              `The sign-in screens take at most ${String(MAX_SIGN_IN_PICTURES)} pictures. Take one away first.`,
            );
          }
          throw error;
        }
        return { ok: true, value: await view(tx, who) };
      });
    },

    removeSignInPicture(context, recordId) {
      return run("removeSignInPicture", context, async (tx, who) => {
        const ok = await manager(tx, who);
        if (!ok.ok) return ok;
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        await deleteSignInPicture(tx, who.organizationId, recordId, ok.userId);
        return { ok: true, value: await view(tx, who) };
      });
    },
  };
}
