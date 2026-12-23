/**
 * What a wizard says when a save is refused (S-475): a sentence the wizard
 * wrote itself (`WizardProblem`), the server's own reasons when it gives
 * any (its checks say in words what stops the save), or the plain sentence
 * for the error's code.
 */
import { ApiError, problemText } from "../api";

/** A save stopped by the wizard, with the sentence to show. */
export class WizardProblem extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "WizardProblem";
  }
}

/** The most of the server's reasons shown at once. */
const MAX_REASONS = 5;

/** The server's reasons for refusing, in its words; none when it gave none. */
export function refusalReasons(error: unknown): readonly string[] {
  if (!(error instanceof ApiError) || !Array.isArray(error.body.issues)) return [];
  const reasons = (error.body.issues as { message?: unknown }[]).flatMap((i) =>
    typeof i.message === "string" && i.message !== "" ? [i.message] : [],
  );
  return [...new Set(reasons)].slice(0, MAX_REASONS);
}

/** The sentence a wizard shows for a save that didn't work. */
export function saveProblemText(error: unknown): string {
  if (error instanceof WizardProblem) return error.message;
  const reasons = refusalReasons(error);
  return reasons.length === 0 ? problemText(error) : reasons.join(" ");
}
