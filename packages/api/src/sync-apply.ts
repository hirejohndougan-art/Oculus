/**
 * Applying one copied version here (T-162c2b2, D-365; S-369, D-399), shared
 * by the sync key's PUT route (another install pushes) and the background
 * run (this install pulls, T-162c3, D-488), so both apply a copy the same
 * way: the service's checked save; a deletion that arrives for a published
 * record is the ordinary withdrawal, after which the record leaves the
 * key's set here, so the other side agrees on the deletion.
 */
import type { OrganizationId, RecordId } from "@oculus/core";
import type { RecordService, ServiceResult, SyncApplied } from "@oculus/service";

/** What applying answers: `withdraw` becomes `withdrawn` once done. */
export interface AppliedHere {
  readonly id: RecordId;
  readonly applied: SyncApplied["applied"] | "withdrawn";
  readonly version: number;
  readonly hash: string;
}

export async function applySyncCopyHere(
  service: RecordService,
  context: { readonly organizationId: OrganizationId; readonly actor: string },
  setId: string,
  /** The other install's name, for the change log. */
  from: string,
  id: string,
  copy: unknown,
): Promise<ServiceResult<AppliedHere>> {
  const result = await service.syncApplyCopy(context, setId, from, id, copy);
  if (!result.ok) return result;
  if (result.value.applied !== "withdraw") return result;
  // A deletion that arrived for a published record: the ordinary
  // withdrawal, at the version the plan saw (undone by publishing again).
  const withdrawn = await service.withdraw(context, id as RecordId, {
    expectedVersion: result.value.version,
    reason: `Withdrawn: deleted on ${cleanInstallName(from)} (sync)`,
  });
  if (!withdrawn.ok) return withdrawn;
  // Withdrawn: it now leaves the key's set here, as a kept one did (S-369,
  // D-399), so the other side agrees on the deletion.
  const left = await service.syncLeaveSet(context, setId, id);
  if (!left.ok) return left;
  return {
    ok: true,
    value: { ...result.value, applied: "withdrawn", version: withdrawn.value.version },
  };
}

/** An install's name for the change log: no control characters, at most 100 code points. */
export function cleanInstallName(name: string): string {
  const kept = Array.from(name)
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 32 && c !== 127 && !(c >= 0x80 && c <= 0x9f);
    })
    .slice(0, 100)
    .join("")
    .trim();
  return kept === "" ? "another install" : kept;
}
