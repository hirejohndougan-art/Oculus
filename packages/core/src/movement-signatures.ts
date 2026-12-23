/**
 * Terms and signatures when things come in and go out (S-631, D-712; the
 * Collections Trust's Spectrum 5.1 "Object entry" and "Object exit", no text
 * copied): the pure rules. No clock, no outside service.
 *
 * - **Entry terms** (`checkEntryTerms`): a site's own words on its liability,
 *   the owner's risks and what happens at the return date, read by who leaves
 *   things and accepted when they sign. `ENTRY_TERMS_STARTER` is only a place
 *   to start; nothing uses it until a site saves its own.
 * - **A signature** (`checkMovementSignature`): the depositor's on an intake
 *   or the receiver's on an exit, drawn or typed as on the online deed form
 *   (`checkSignature`, D-147, D-150), with their name.
 * - **What was signed** (`signedFacts`): the lines a receipt shows. Their
 *   digest is kept with the signature, so a later change of any of them says
 *   the signature was for something else; a status or a note doesn't.
 *
 * STAFF ONLY. Its own entry point (`@oculus/core/movement-signatures`), so
 * start-up and the admin do not carry it.
 */
import { createHash } from "node:crypto";
import { careText } from "./care-tasks.js";
import { canonicalJson, checkSignature, type DeedSignature } from "./deed-submissions.js";
import type { ObjectExit } from "./exits.js";
import type { Intake, IntakeObject, IntakeParty } from "./intakes.js";
import { issue, type Issue, type Validated } from "./issues.js";
import { IssueList } from "./plain-data.js";

export const MOVEMENT_KINDS = ["intake", "exit"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MAX_ENTRY_TERMS = 10_000;
export const MAX_SIGNER_NAME = 200;

/** Words a site can start its entry terms from; its own adviser should read them. */
export const ENTRY_TERMS_STARTER = [
  "1. You confirm that you own what is listed, or that the owner has asked you to leave it here.",
  "2. We will look after it with reasonable care, as we look after our own collection. It is left at your own risk: we can't accept liability for loss or damage unless it is caused by our negligence. Please ask us if you want it insured.",
  "3. We may handle, photograph and examine it to do what you have asked. We won't treat, repair or change it without your agreement in writing.",
  "4. It is not a gift, a sale or a loan unless we both sign a separate agreement.",
  "5. Please collect it by the return date shown. If you can't, tell us and we will agree another. If we can't reach you after that date, we will write to the address you gave us before we do anything with it.",
  "6. Tell us if your address, phone number or the owner changes.",
].join("\n\n");

/** Checks a site's entry terms as a person sends them. */
export function checkEntryTerms(value: unknown): Validated<string> {
  const issues: Issue[] = [];
  const text = careText(value, "text", "terms", MAX_ENTRY_TERMS, issues);
  if (text === "" && issues.length === 0) {
    issues.push(issue(["text"], "required", "Write the terms people accept."));
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: text };
}

export interface MovementSignature {
  /** Who signed, in words. */
  readonly signerName: string;
  readonly signature: DeedSignature;
}

/** Checks a signature as a person sends it: `{ signerName, signature }`. */
export function checkMovementSignature(
  input: Readonly<Record<string, unknown>>,
): Validated<MovementSignature> {
  const issues: Issue[] = [];
  const signerName = careText(
    input.signerName,
    "signerName",
    "name of who signs",
    MAX_SIGNER_NAME,
    issues,
  );
  if (signerName === "") issues.push(issue(["signerName"], "required", "Give the signer's name."));
  if (signerName.includes("\n")) {
    issues.push(issue(["signerName"], "line_break", "The signer's name is one line."));
  }
  const found = new IssueList();
  checkSignature(input.signature, ["signature"], true, found);
  issues.push(...found.items);
  if (issues.length > 0) return { ok: false, issues };
  // The numbers and name alone, as checked.
  const signature = JSON.parse(canonicalJson(input.signature)) as DeedSignature;
  return { ok: true, value: Object.freeze({ signerName, signature: Object.freeze(signature) }) };
}

const partyName = (p: IntakeParty | undefined): string => p?.name ?? p?.recordId ?? "";
const objectLines = (objects: readonly IntakeObject[]) =>
  objects.map((o) => ({
    description: o.description,
    count: o.count ?? 1,
    condition: o.condition ?? "",
  }));

/** What someone signing for an intake or exit agrees to: what its receipt says. */
export function signedFacts(
  movement:
    | { readonly kind: "intake"; readonly movement: Intake }
    | { readonly kind: "exit"; readonly movement: ObjectExit },
): Readonly<Record<string, unknown>> {
  if (movement.kind === "intake") {
    const m = movement.movement;
    return Object.freeze({
      kind: "intake",
      number: m.number,
      enteredOn: m.enteredOn,
      reason: m.reason,
      owner: partyName(m.owner),
      depositor: partyName(m.depositor),
      returnBy: m.returnBy ?? null,
      objects: objectLines(m.objects),
    });
  }
  const m = movement.movement;
  return Object.freeze({
    kind: "exit",
    number: m.number,
    reason: m.reason,
    recipient: partyName(m.recipient),
    returnBy: m.returnBy ?? null,
    objects: objectLines(m.objects),
  });
}

/** The SHA-256 of what was signed and the terms accepted with it, in hex. */
export function signedDigest(facts: Readonly<Record<string, unknown>>, terms: string): string {
  return createHash("sha256").update(canonicalJson({ facts, terms }), "utf8").digest("hex");
}

/** Whether an intake or exit can be signed now: before it ends, or when it has just left. */
export function maySignStatus(kind: MovementKind, status: string): boolean {
  return kind === "intake" ? status === "open" : status === "planned" || status === "done";
}
