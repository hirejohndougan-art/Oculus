/**
 * A use of records marked possibly NAGPRA-related, refused until a consent in
 * force allows it (T-171b2, D-603), for the use-of-collections log and
 * requests for copies (S-614). As with exhibitions and loans, the check is on
 * naming a record and on each step that uses it, so one saved before the mark
 * can still be read, changed and cancelled; and the refusal says a consent is
 * needed, no more, even to someone who may not see the mark.
 */
import { isRecordId, issue, type OrganizationId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import { nagpraConsentMissing } from "@oculus/db/on-demand";
import type { ServiceRefusal } from "./service.js";

const WORDS = {
  photography: "photography",
  research: "research",
} as const;

/**
 * The first of `named` that needs a consent allowing `use` on `day` and has
 * none (a scan: the record it shows), as a refusal at its place; undefined
 * when all may be used.
 */
export async function nagpraUseRefusal(
  tx: Queryable,
  org: OrganizationId,
  use: keyof typeof WORDS,
  day: string,
  named: readonly { readonly id: string; readonly path: readonly (string | number)[] }[],
): Promise<ServiceRefusal | undefined> {
  const missing = new Set<string>(
    await nagpraConsentMissing(
      tx,
      org,
      named.map((n) => n.id).filter((id) => isRecordId(id)),
      use,
      day,
    ),
  );
  const first = named.find((n) => missing.has(n.id));
  if (first === undefined) return undefined;
  return {
    ok: false,
    issues: [
      issue(
        [...first.path],
        "nagpra_consent_needed",
        `This record needs a NAGPRA consent for ${WORDS[use]} first: someone with NAGPRA access records it.`,
      ),
    ],
  };
}
