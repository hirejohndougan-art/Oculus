/**
 * Community records through the service (T-174, D-661; core:
 * `@oculus/core/community-records`; storage: migration 0665): other
 * people's descriptions beside a record's own. Loaded on first use, never
 * at start-up.
 *
 * **Who.**
 * - *Reading.* Someone who may edit or publish the record reads every one,
 *   with staff's note and the contact address. Anyone else who can see the
 *   record reads only those the public may read, without either.
 * - *Writing* one down, changing it before it is published, and *sending it
 *   for review* take being able to edit or publish the record. So do
 *   removing one that isn't published, and *inviting*.
 * - *Publishing*, *sending back* and *withdrawing* take `records.publish`
 *   where the record is. So does changing a published one, which takes it
 *   off the public and back to review. Publishing and withdrawing also pass
 *   the deployment's `mayChangePublicOutput`, as the record's own do.
 * - *Its protocol*: putting one that has none under a protocol only ever
 *   hides, so an editor may; changing or taking it off takes
 *   `records.publish` (and, for a published one, the hook).
 * - *The review list* of a site is for those who may edit or publish its
 *   whole catalog.
 *
 * **Its own review.** Only one in review is published, whatever the
 * organization's approval step says; the database holds it too (0665).
 *
 * **Invitations.** A link opens a form on the site's public host, once. The
 * public host calls `communityInvitationForLink` and `receiveCommunityRecord`
 * as `PUBLIC_COMMUNITY_RECORD_ACTOR` (a `system:` job, no person): the
 * secret alone decides, a used, withdrawn, run-out or unknown one answers
 * the same, and what is sent waits in review. The page is told the record's
 * title only when the public may see the record.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  COMMUNITY_RECORD_ACTIONS,
  MAX_COMMUNITY_INVITATIONS,
  MAX_COMMUNITY_RECORDS,
  PUBLIC_COMMUNITY_RECORD_ACTOR,
  communityRecordMove,
  communityStateAfterEdit,
  sameCommunityWords,
  validateCommunityInvitation,
  validateCommunityNote,
  validateCommunityRecord,
  type CommunityRecordAction,
  type CommunityVoice,
} from "@oculus/core/community-records";
import { lockRecord, readRecordPlace, siteOfOrganization, type Queryable } from "@oculus/db";
import {
  COMMUNITY_PROTOCOL_OTHER_SITE,
  deleteCommunityRecord,
  insertCommunityInvitation,
  insertCommunityRecord,
  listCommunityInvitations,
  listCommunityRecords,
  listWaitingCommunityRecords,
  lockCulturalProtocol,
  openCommunityInvitation,
  readCommunityHistory,
  readCommunityRecord,
  revokeCommunityInvitation,
  useCommunityInvitation,
  writeCommunityProtocol,
  writeCommunityState,
  writeCommunityWords,
  type StoredCommunityEvent,
  type StoredCommunityInvitation,
  type StoredCommunityRecord,
  type WaitingCommunityRecord,
} from "@oculus/db/on-demand";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A record's community records and open invitations, and what the person may do. */
export interface CommunityRecordsView {
  readonly recordId: RecordId;
  readonly communityRecords: readonly StoredCommunityRecord[];
  /** Only for those who may change them; empty for anyone else. */
  readonly invitations: readonly StoredCommunityInvitation[];
  /** Whether the person may write, change, send for review and invite. */
  readonly canEdit: boolean;
  /** Whether the person may publish, send back and withdraw. */
  readonly canPublish: boolean;
}

/** What an open invitation's page shows. */
export interface CommunityInvitationForm {
  readonly voice: CommunityVoice;
  readonly invited: string;
  readonly message: string;
  /** The item's title, or null when the public may not see the item. */
  readonly itemTitle: string | null;
  readonly expiresAt: string;
}

export interface CommunityRecordOperations {
  /** A record's community records. */
  communityRecords(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** Writes one down (`communityRecordId` null, a draft) or changes one at `version`. */
  saveCommunityRecord(
    context: unknown,
    recordId: unknown,
    communityRecordId: unknown,
    words: unknown,
    version?: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** `{ action: submit | publish | return | withdraw, version, note? }`. */
  moveCommunityRecord(
    context: unknown,
    recordId: unknown,
    communityRecordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** Puts one under a cultural protocol (`{ protocolId }`) or takes it off (`{ protocolId: null }`). */
  setCommunityRecordProtocol(
    context: unknown,
    recordId: unknown,
    communityRecordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** Removes one that isn't published. */
  removeCommunityRecord(
    context: unknown,
    recordId: unknown,
    communityRecordId: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** The changes, newest first (those who may change them). */
  communityRecordHistory(
    context: unknown,
    recordId: unknown,
  ): Promise<ServiceResult<readonly StoredCommunityEvent[]>>;
  /** A site's community records waiting for review, oldest first. */
  waitingCommunityRecords(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly WaitingCommunityRecord[]>>;
  /** Makes a one-time link; its secret is told this once and never kept. */
  inviteCommunityRecord(
    context: unknown,
    recordId: unknown,
    invitation: unknown,
  ): Promise<
    ServiceResult<{ readonly invitation: StoredCommunityInvitation; readonly token: string }>
  >;
  withdrawCommunityInvitation(
    context: unknown,
    recordId: unknown,
    invitationId: unknown,
  ): Promise<ServiceResult<CommunityRecordsView>>;
  /** The public host's: what an open link's page shows. */
  communityInvitationForLink(
    context: unknown,
    siteId: unknown,
    token: unknown,
  ): Promise<ServiceResult<CommunityInvitationForm>>;
  /** The public host's: takes what was written, once, into review. */
  receiveCommunityRecord(
    context: unknown,
    siteId: unknown,
    token: unknown,
    words: unknown,
  ): Promise<ServiceResult<{ readonly received: true }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");
const UNKNOWN = (): ServiceRefusal =>
  refusal(
    ["communityRecordId"],
    "unknown_community_record",
    "This record has no such community record.",
  );
const CHANGED = (): ServiceRefusal =>
  refusal(
    ["version"],
    "version_conflict",
    "Someone changed this community record meanwhile. Look at it again first.",
  );
/** A used, withdrawn, run-out, unknown or moved link: one answer for all. */
const LINK_CLOSED = (): ServiceRefusal =>
  refusal(["token"], "unknown_link", "This link is no longer open.");

const TOKEN = /^[A-Za-z0-9_-]{43}$/u;

const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

type Hook = (
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
    readonly change: "publish" | "withdraw";
  },
) => Promise<ServiceRefusal | undefined>;

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

interface Found {
  readonly ok: true;
  readonly recordId: RecordId;
  readonly siteId: SiteId | null;
  readonly userId: UserId;
  readonly edits: boolean;
  readonly publishes: boolean;
}

export function communityRecordOperations(
  run: Runner,
  mayChangePublicOutput?: Hook,
): CommunityRecordOperations {
  /** The record under its row lock, and what the person may do with it. */
  async function recordFor(
    tx: Queryable,
    who: Who,
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<Found | ServiceRefusal> {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const edits =
      publishes ||
      (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    return { ok: true, recordId, siteId: place.siteId, userId: access.userId, edits, publishes };
  }

  async function view(tx: Queryable, who: Who, found: Found): Promise<CommunityRecordsView> {
    const all = await listCommunityRecords(tx, who.organizationId, found.recordId);
    return Object.freeze({
      recordId: found.recordId,
      communityRecords: found.edits
        ? all
        : Object.freeze(
            all
              .filter((c) => c.shown)
              .map((c) => Object.freeze({ ...c, contactEmail: null, staffNote: "" })),
          ),
      invitations: found.edits
        ? Object.freeze(
            (await listCommunityInvitations(tx, who.organizationId, found.recordId)).filter(
              (i) => i.usedAt === null && i.revokedAt === null,
            ),
          )
        : Object.freeze([]),
      canEdit: found.edits,
      canPublish: found.publishes,
    });
  }

  /** The record and one of its community records, for a change (under the record's lock). */
  async function oneFor(
    tx: Queryable,
    who: Who,
    recordId: unknown,
    id: unknown,
  ): Promise<{ ok: true; found: Found; before: StoredCommunityRecord } | ServiceRefusal> {
    const found = await recordFor(tx, who, recordId, "write");
    if (!found.ok) return found;
    // Whoever may not change them isn't told which there are.
    if (!found.edits) return NOT_PERMITTED();
    const before =
      typeof id === "string"
        ? await readCommunityRecord(tx, who.organizationId, found.recordId, id)
        : undefined;
    return before === undefined ? UNKNOWN() : { ok: true, found, before };
  }

  const hook = async (
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    change: "publish" | "withdraw",
  ): Promise<ServiceRefusal | undefined> =>
    mayChangePublicOutput?.(tx, {
      organizationId: who.organizationId,
      actor: who.actor,
      recordId,
      change,
    });

  async function full(tx: Queryable, who: Who, recordId: RecordId): Promise<boolean> {
    return (
      (await listCommunityRecords(tx, who.organizationId, recordId)).length >= MAX_COMMUNITY_RECORDS
    );
  }
  const TOO_MANY = (): ServiceRefusal =>
    refusal(
      [],
      "too_many_community_records",
      `A record has at most ${String(MAX_COMMUNITY_RECORDS)} community records.`,
    );

  return {
    communityRecords(context, recordId) {
      return run("communityRecords", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    saveCommunityRecord(context, recordId, communityRecordId, words, version) {
      return run("saveCommunityRecord", context, async (tx, who) => {
        const checked = validateCommunityRecord(words);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (communityRecordId === null) {
          const found = await recordFor(tx, who, recordId, "write");
          if (!found.ok) return found;
          if (!found.edits) return NOT_PERMITTED();
          if (await full(tx, who, found.recordId)) return TOO_MANY();
          await insertCommunityRecord(tx, who.organizationId, found.recordId, checked.value, {
            state: "draft",
            actor: found.userId,
          });
          return { ok: true, value: await view(tx, who, found) };
        }
        const one = await oneFor(tx, who, recordId, communityRecordId);
        if (!one.ok) return one;
        const { found, before } = one;
        if (version !== before.version) return CHANGED();
        // Staff's note and the contact alone change nothing the public reads.
        const same = sameCommunityWords(before, checked.value);
        if (before.state === "published" && !same) {
          if (!found.publishes) return NOT_PERMITTED();
          const refused = await hook(tx, who, found.recordId, "withdraw");
          if (refused) return refused;
        }
        await writeCommunityWords(
          tx,
          who.organizationId,
          before,
          checked.value,
          same ? before.state : communityStateAfterEdit(before.state),
          found.userId,
        );
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    moveCommunityRecord(context, recordId, communityRecordId, request) {
      return run("moveCommunityRecord", context, async (tx, who) => {
        const action = COMMUNITY_RECORD_ACTIONS.find((a) => a === own(request, "action"));
        if (!hasOnly(request, ["action", "version", "note"]) || action === undefined) {
          return refusal(
            ["request"],
            "invalid_request",
            `Give { action, version, note? }, where action is one of ${COMMUNITY_RECORD_ACTIONS.join(", ")}.`,
          );
        }
        const note = validateCommunityNote(own(request, "note"));
        if (!note.ok) return { ok: false, issues: note.issues };
        const one = await oneFor(tx, who, recordId, communityRecordId);
        if (!one.ok) return one;
        const { found, before } = one;
        if (action !== "submit" && !found.publishes) return NOT_PERMITTED();
        if (own(request, "version") !== before.version) return CHANGED();
        const to = communityRecordMove(before.state, action);
        if (to === undefined) {
          return action === "publish" && before.state !== "published"
            ? refusal(
                ["action"],
                "review_required",
                "A community record is published from review: send it for review first.",
              )
            : refusal(
                ["action"],
                "invalid_transition",
                "This can't be done to it as it is now. Look at it again first.",
              );
        }
        if (action === "publish" || action === "withdraw") {
          const refused = await hook(tx, who, found.recordId, action);
          if (refused) return refused;
        }
        const LOGGED = {
          submit: "submitted",
          publish: "published",
          return: "returned",
          withdraw: "withdrawn",
        } as const satisfies Record<CommunityRecordAction, string>;
        await writeCommunityState(
          tx,
          who.organizationId,
          before,
          to,
          LOGGED[action],
          note.value,
          found.userId,
        );
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    setCommunityRecordProtocol(context, recordId, communityRecordId, request) {
      return run("setCommunityRecordProtocol", context, async (tx, who) => {
        const wanted = own(request, "protocolId");
        if (!hasOnly(request, ["protocolId"]) || (wanted !== null && typeof wanted !== "string")) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { protocolId } to put it under a protocol, or { protocolId: null } to take it off.",
          );
        }
        const one = await oneFor(tx, who, recordId, communityRecordId);
        if (!one.ok) return one;
        const { found, before } = one;
        if ((before.protocol?.id ?? null) === wanted) {
          return { ok: true, value: await view(tx, who, found) };
        }
        if (before.protocol !== null && !found.publishes) return NOT_PERMITTED();
        const otherSite = (): ServiceRefusal =>
          refusal(
            ["protocolId"],
            "other_site",
            "A community record is put under a protocol of its record's own site.",
          );
        if (wanted !== null) {
          const protocol = await lockCulturalProtocol(tx, who.organizationId, wanted);
          if (protocol === undefined) {
            return refusal(
              ["protocolId"],
              "unknown_protocol",
              "This site has no such cultural protocol.",
            );
          }
          if (found.siteId === null || protocol.siteId !== found.siteId) return otherSite();
        }
        if (before.protocol !== null && before.state === "published") {
          const refused = await hook(tx, who, found.recordId, "publish");
          if (refused) return refused;
        }
        try {
          await writeCommunityProtocol(tx, who.organizationId, before, wanted, found.userId);
        } catch (error) {
          if (
            (error as { constraint?: unknown } | null)?.constraint === COMMUNITY_PROTOCOL_OTHER_SITE
          ) {
            return otherSite();
          }
          throw error;
        }
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    removeCommunityRecord(context, recordId, communityRecordId) {
      return run("removeCommunityRecord", context, async (tx, who) => {
        const one = await oneFor(tx, who, recordId, communityRecordId);
        if (!one.ok) return one;
        const { found, before } = one;
        if (before.state === "published") {
          return refusal(
            ["communityRecordId"],
            "published",
            "It is published. Withdraw it first, then remove it.",
          );
        }
        await deleteCommunityRecord(tx, who.organizationId, before, found.userId);
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    communityRecordHistory(context, recordId) {
      return run("communityRecordHistory", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        return {
          ok: true,
          value: await readCommunityHistory(tx, who.organizationId, found.recordId),
        };
      });
    },

    waitingCommunityRecords(context, siteId) {
      return run("waitingCommunityRecords", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const unknownSite = refusal(["siteId"], "unknown_site", "There is no such site here.");
        if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
          return unknownSite;
        }
        const target = { on: "catalog" as const, site: siteId };
        if (
          !permits(access.value, "records.publish", target) &&
          !permits(access.value, "records.edit", target)
        ) {
          return unknownSite;
        }
        return {
          ok: true,
          value: await listWaitingCommunityRecords(tx, who.organizationId, siteId),
        };
      });
    },

    inviteCommunityRecord(context, recordId, invitation) {
      return run("inviteCommunityRecord", context, async (tx, who) => {
        const checked = validateCommunityInvitation(invitation);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        if (found.siteId === null) {
          return refusal(
            ["recordId"],
            "no_site",
            "This record is on no site, so there is no address to open the form at.",
          );
        }
        if (await full(tx, who, found.recordId)) return TOO_MANY();
        const open = (
          await listCommunityInvitations(tx, who.organizationId, found.recordId)
        ).filter((i) => i.usedAt === null && i.revokedAt === null && !i.expired);
        if (open.length >= MAX_COMMUNITY_INVITATIONS) {
          return refusal(
            [],
            "too_many_invitations",
            `A record has at most ${String(MAX_COMMUNITY_INVITATIONS)} open invitations. Withdraw one first.`,
          );
        }
        const token = randomBytes(32).toString("base64url");
        const made = await insertCommunityInvitation(
          tx,
          who.organizationId,
          {
            recordId: found.recordId,
            siteId: found.siteId,
            tokenHash: hashOf(token),
            ...checked.value,
          },
          found.userId,
        );
        return { ok: true, value: Object.freeze({ invitation: made, token }) };
      });
    },

    withdrawCommunityInvitation(context, recordId, invitationId) {
      return run("withdrawCommunityInvitation", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        if (!found.edits) return NOT_PERMITTED();
        const done =
          typeof invitationId === "string" &&
          (await revokeCommunityInvitation(
            tx,
            who.organizationId,
            found.recordId,
            invitationId,
            found.userId,
          ));
        if (!done) {
          return refusal(
            ["invitationId"],
            "unknown_invitation",
            "There is no open invitation by this ID here.",
          );
        }
        return { ok: true, value: await view(tx, who, found) };
      });
    },

    communityInvitationForLink(context, siteId, token) {
      return run("communityInvitationForLink", context, async (tx, who) => {
        if (who.actor !== PUBLIC_COMMUNITY_RECORD_ACTOR) return NOT_PERMITTED();
        if (!isSiteId(siteId) || typeof token !== "string" || !TOKEN.test(token)) {
          return LINK_CLOSED();
        }
        const open = await openCommunityInvitation(tx, who.organizationId, siteId, hashOf(token));
        if (open === undefined) return LINK_CLOSED();
        return {
          ok: true,
          value: Object.freeze({
            voice: open.invitation.voice,
            invited: open.invitation.invited,
            message: open.invitation.message,
            itemTitle: open.publicTitle,
            expiresAt: open.invitation.expiresAt,
          }),
        };
      });
    },

    receiveCommunityRecord(context, siteId, token, words) {
      return run("receiveCommunityRecord", context, async (tx, who) => {
        if (who.actor !== PUBLIC_COMMUNITY_RECORD_ACTOR) return NOT_PERMITTED();
        if (!isSiteId(siteId) || typeof token !== "string" || !TOKEN.test(token)) {
          return LINK_CLOSED();
        }
        // The record first, as every staff change locks it, then the link.
        const seen = await openCommunityInvitation(tx, who.organizationId, siteId, hashOf(token));
        if (seen === undefined) return LINK_CLOSED();
        const { recordId } = seen.invitation;
        if ((await lockRecord(tx, who.organizationId, recordId, "no_key_update")) === undefined) {
          return LINK_CLOSED();
        }
        const open = await openCommunityInvitation(
          tx,
          who.organizationId,
          siteId,
          hashOf(token),
          true,
        );
        if (open === undefined) return LINK_CLOSED();
        // Whose it is was settled by the invitation, never by what is sent.
        const checked = validateCommunityRecord(
          typeof words === "object" && words !== null && !Array.isArray(words)
            ? { ...words, voice: open.invitation.voice }
            : words,
        );
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (await full(tx, who, recordId)) return TOO_MANY();
        if (!(await useCommunityInvitation(tx, who.organizationId, open.invitation.id))) {
          return LINK_CLOSED();
        }
        await insertCommunityRecord(tx, who.organizationId, recordId, checked.value, {
          state: "review",
          actor: null,
          invitationId: open.invitation.id,
          action: "received",
        });
        return { ok: true, value: Object.freeze({ received: true as const }) };
      });
    },
  };
}
