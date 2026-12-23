/**
 * Changes to the server itself in the change log (T-060a, D-104): an update
 * installed or rolled back, by whom (an account, or the release command on
 * the server's command line) and from which version to which; and each run
 * of the purge of removed files that changed something (S-052, D-086): how
 * many contents and bytes it moved to the trash, deleted or put back. The table is
 * append-only (migration 0030); only system managers read it, through the
 * audit trail (people.ts `readAuditTrail`).
 */
import { randomUUID } from "node:crypto";
import { isUserId, type UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** Exactly what the writer may do: add rows (roles.ts). */
export const SYSTEM_EVENT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    system_events: Object.freeze(["INSERT"]),
  });

export const SYSTEM_EVENT_KINDS = Object.freeze([
  "update_installed",
  "update_rolled_back",
  "files_trashed",
  "files_deleted",
  "files_restored",
  // S-034g (D-129): written only by revokeLostKeySecondFactors, as the owner.
  "second_factors_key_lost",
  // T-106b (D-208): automatic updates (migration 0263, built as 0253).
  "update_downloaded",
  "update_failed",
  "automatic_updates_on",
  "automatic_updates_off",
  // T-130 (D-284): scheduled backups (migration 0301), written by
  // scheduled-backups.ts `insertBackupEvent`, always with a system manager.
  "backups_changed",
  "backup_link_made",
  "backup_downloaded",
  // S-418 (D-563): a "Check my setup" test message, who asked and when (migration 0591).
  "setup_test_mail",
  // S-599 (D-751): the database owner's sign-in kept on the server (migration 0761).
  "owner_sign_in_saved",
  "owner_sign_in_used",
  "owner_sign_in_forgotten",
] as const);
export type SystemEventKind = (typeof SYSTEM_EVENT_KINDS)[number];

/** The purge's kinds: the only ones `insertSystemEvent` writes with a count. */
const FILE_KINDS: readonly string[] = ["files_trashed", "files_deleted", "files_restored"];

const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;

export interface NewSystemEvent {
  /** The system manager, or `null` for the release command on the server (or Oculus itself). */
  readonly actorId: UserId | null;
  readonly kind: "update_installed" | "update_rolled_back";
  /** The version running after the change. */
  readonly version: string;
  /** The version before it; `null` for a development build. */
  readonly fromVersion: string | null;
  /** `automatic` for an install automatic updates made (T-106b; then `actorId` is null). */
  readonly source?: "automatic";
}

/**
 * What automatic updates did by themselves (T-106b, D-208): a release
 * downloaded and checked that waits for the command on the server, or a
 * step that failed. Always `automatic`, never a person.
 */
export interface NewAutomaticUpdateEvent {
  readonly actorId: null;
  readonly kind: "update_downloaded" | "update_failed";
  readonly version: string;
  /** The running version; `null` for a development build. */
  readonly fromVersion: string | null;
  readonly source: "automatic";
}

/**
 * A system manager turned automatic updates on or off (T-106b), or asked
 * for a "Check my setup" test message (S-418: never the address).
 */
export interface NewAutomaticSettingEvent {
  readonly actorId: UserId;
  readonly kind: "automatic_updates_on" | "automatic_updates_off" | "setup_test_mail";
}

/**
 * The database owner's sign-in saved on the server, used for an install, or
 * forgotten (S-599, D-751), by a system manager; or forgotten by the update
 * job because the database refused it (`automatic`, no person). Never the
 * user name or the password.
 */
export type OwnerSignInEvent =
  | {
      readonly actorId: UserId;
      readonly kind: "owner_sign_in_saved" | "owner_sign_in_used" | "owner_sign_in_forgotten";
    }
  | {
      readonly actorId: null;
      readonly kind: "owner_sign_in_forgotten";
      readonly source: "automatic";
    };

/** Appends one row about the saved owner's sign-in. */
export async function insertOwnerSignInEvent(
  tx: Queryable,
  event: OwnerSignInEvent,
): Promise<void> {
  const automatic = event.actorId === null;
  if (
    !["owner_sign_in_saved", "owner_sign_in_used", "owner_sign_in_forgotten"].includes(
      event.kind,
    ) ||
    // Checked as data too: a caller in plain JavaScript could send anything.
    (automatic
      ? (event.kind as string) !== "owner_sign_in_forgotten" ||
        (event.source as unknown) !== "automatic"
      : !isUserId(event.actorId))
  ) {
    throw new TypeError("insertOwnerSignInEvent: a malformed event.");
  }
  await tx.execute(sql`
    INSERT INTO public.system_events (id, actor_id, kind, source)
    VALUES (${randomUUID()}::uuid, ${event.actorId}::uuid, ${event.kind},
            ${automatic ? "automatic" : null}::text)`);
}

/** A purge run's change (S-052): no version, a count and a size. */
export interface NewFilePurgeEvent {
  /** The system manager, or `null` for the command line or the automatic run. */
  readonly actorId: UserId | null;
  readonly kind: "files_trashed" | "files_deleted" | "files_restored";
  readonly files: number;
  readonly bytes: number;
  /**
   * `timer` for the daily automatic run, `lease` for trash put back when the
   * lease was found moved (then `actorId` is null); left out otherwise.
   * Only on the purge's own kinds.
   */
  readonly source?: "timer" | "lease";
}

/** Appends one row, stamped now by the database. */
export async function insertSystemEvent(
  tx: Queryable,
  event: NewSystemEvent | NewFilePurgeEvent | NewAutomaticUpdateEvent | NewAutomaticSettingEvent,
): Promise<void> {
  if (event.actorId !== null && !isUserId(event.actorId)) {
    throw new TypeError("insertSystemEvent: a malformed event.");
  }
  if (
    event.kind === "automatic_updates_on" ||
    event.kind === "automatic_updates_off" ||
    event.kind === "setup_test_mail"
  ) {
    // Checked as data too: a caller in plain JavaScript could send anything.
    if ((event.actorId as unknown) === null) {
      throw new TypeError("insertSystemEvent: a malformed event.");
    }
    await tx.execute(sql`
      INSERT INTO public.system_events (id, actor_id, kind)
      VALUES (${randomUUID()}::uuid, ${event.actorId}::uuid, ${event.kind})`);
    return;
  }
  if (event.kind === "update_downloaded" || event.kind === "update_failed") {
    if (
      (event.actorId as unknown) !== null ||
      (event.source as unknown) !== "automatic" ||
      !VERSION.test(event.version) ||
      (event.fromVersion !== null && !VERSION.test(event.fromVersion))
    ) {
      throw new TypeError("insertSystemEvent: a malformed event.");
    }
    await tx.execute(sql`
      INSERT INTO public.system_events (id, actor_id, kind, version, from_version, source)
      VALUES (${randomUUID()}::uuid, NULL, ${event.kind}, ${event.version},
              ${event.fromVersion}::text, 'automatic')`);
    return;
  }
  if (!("files" in event)) {
    // Only an install or a rollback is left (the kinds above have returned).
    const e = event as NewSystemEvent;
    if (
      (e.source as unknown) !== undefined &&
      ((e.source as unknown) !== "automatic" || e.actorId !== null || e.kind !== "update_installed")
    ) {
      throw new TypeError("insertSystemEvent: a malformed event.");
    }
    if (!VERSION.test(e.version) || (e.fromVersion !== null && !VERSION.test(e.fromVersion))) {
      throw new TypeError("insertSystemEvent: a malformed event.");
    }
    await tx.execute(sql`
      INSERT INTO public.system_events (id, actor_id, kind, version, from_version, source)
      VALUES (${randomUUID()}::uuid, ${e.actorId}::uuid, ${e.kind}, ${e.version},
              ${e.fromVersion}::text, ${e.source ?? null}::text)`);
    return;
  }
  if (
    !FILE_KINDS.includes(event.kind) ||
    // Checked as data too: a caller in plain JavaScript could send anything.
    ((event.source as unknown) !== undefined &&
      (!["timer", "lease"].includes(event.source as unknown as string) ||
        event.actorId !== null)) ||
    !Number.isSafeInteger(event.files) ||
    event.files < 0 ||
    !Number.isSafeInteger(event.bytes) ||
    event.bytes < 0
  ) {
    throw new TypeError("insertSystemEvent: a malformed event.");
  }
  await tx.execute(sql`
    INSERT INTO public.system_events (id, actor_id, kind, file_count, byte_count, source)
    VALUES (${randomUUID()}::uuid, ${event.actorId}::uuid, ${event.kind}, ${event.files}::integer,
            ${event.bytes}::bigint, ${event.source ?? null}::text)`);
}
