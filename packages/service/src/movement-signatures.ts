/**
 * Terms and signatures at entry and exit, and what is due back, through the
 * service (S-631, D-712; core: `@oculus/core/movement-signatures`; db:
 * movement-signatures.ts, 0820). Loaded on first use.
 *
 * **Who.** As intakes and exits themselves (D-351, D-354): reading takes
 * `donors.view` on their site, signing and the site's terms `donors.edit`; a
 * repatriation also takes the NAGPRA permission (T-171e). Out of reach
 * answers like missing.
 *
 * **Signing** (`signMovement`) happens in front of a member of staff: the
 * depositor accepts the site's entry terms and signs for an open intake, the
 * receiver signs for an exit about to leave or just gone. The version and the
 * terms shown must still be the ones in force. What was signed is kept as a
 * digest of the receipt's lines and the terms, so `current` says whether the
 * intake or exit still says what they signed for. Signing an intake whose
 * receipt had no day of acceptance gives it today's.
 *
 * **Due back** (`returnsDue`): intakes still here and exits still away whose
 * return day has come or comes within two weeks, with reminders to the people
 * who may change them, as other dates' (D-710).
 *
 * STAFF ONLY: nothing here is ever public. Signatures are never changed.
 */
import {
  isRecordId,
  issue,
  newRecordId,
  type Access,
  type DeedSignature,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import { CARE_SOON_DAYS, careState, daysAfter } from "@oculus/core/care-tasks";
import type { ObjectExit } from "@oculus/core/exits";
import { intakeNumberKey, validateIntake, type Intake } from "@oculus/core/intakes";
import {
  ENTRY_TERMS_STARTER,
  checkEntryTerms,
  checkMovementSignature,
  maySignStatus,
  signedDigest,
  signedFacts,
  type MovementKind,
} from "@oculus/core/movement-signatures";
import { readSite, type Queryable } from "@oculus/db";
import {
  insertEntryTerms,
  insertMovementSignature,
  lastCareReminders,
  listReturnsDue,
  readEntryTerms,
  readExit,
  readIntake,
  readMovementSignatures,
  updateIntake,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { organizationDay, type CareReminderPlan } from "./care-tasks.js";
import {
  planDateReminders,
  recordDateReminders,
  reminderIdList,
  visibleTitles,
  type DatedItem,
} from "./date-reminders.js";
import { mayExit, readStoredExit } from "./exits.js";
import { mayIntake, readStoredIntake } from "./intakes.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface EntryTermsView {
  /** "" when the site has none yet. */
  readonly text: string;
  readonly version: number;
  /** Words to start from, given only to someone who may save them. */
  readonly starter?: string;
  readonly mayEdit: boolean;
}

export interface MovementSignatureView {
  readonly id: string;
  readonly signerName: string;
  readonly signature: DeedSignature;
  readonly terms: string;
  readonly signedAt: string;
  readonly takenBy: string;
  /** Whether the intake or exit still says what they signed for. */
  readonly current: boolean;
}

export interface MovementSignatures {
  /** The newest first. */
  readonly signatures: readonly MovementSignatureView[];
  /** The intake's or exit's version now: pass it as `expectedVersion` when signing. */
  readonly version: number;
  /** The terms to accept when signing an intake, or null for none. */
  readonly terms: { readonly text: string; readonly version: number } | null;
  readonly maySign: boolean;
}

/** One thing due back. */
export interface ReturnDue {
  readonly kind: MovementKind;
  readonly id: string;
  readonly siteId: string;
  readonly number: string;
  /** Whose it is, or who has it. */
  readonly party: string;
  readonly things: string;
  readonly returnBy: string;
  readonly state: "overdue" | "soon";
  readonly mayEdit: boolean;
  readonly remindedAt: string | null;
}

export interface MovementSignatureOperations {
  /** The words a site asks people to accept when they leave things there. */
  entryTerms(context: unknown, siteId: unknown): Promise<ServiceResult<EntryTermsView>>;
  saveEntryTerms(
    context: unknown,
    siteId: unknown,
    text: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<EntryTermsView>>;
  movementSignatures(
    context: unknown,
    kind: MovementKind,
    movementId: unknown,
  ): Promise<ServiceResult<MovementSignatures>>;
  /** Keeps a signature: `{ signerName, signature, termsVersion }` (null for no terms). */
  signMovement(
    context: unknown,
    kind: MovementKind,
    movementId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<MovementSignatures>>;
  /** What is due back at every site where the person may see it, the soonest first. */
  returnsDue(context: unknown): Promise<ServiceResult<readonly ReturnDue[]>>;
  /** Who reminders of `ids` go to; nothing is sent or recorded here. */
  returnReminderPlan(context: unknown, ids: unknown): Promise<ServiceResult<CareReminderPlan>>;
  /** Records that reminders of `ids` went to `recipients` people. */
  recordReturnReminders(
    context: unknown,
    ids: unknown,
    recipients: unknown,
  ): Promise<ServiceResult<true>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this since you opened it: open it again.",
  );

type Movement =
  | {
      readonly kind: "intake";
      readonly movement: Intake;
      readonly version: number;
      readonly mayEdit: boolean;
    }
  | {
      readonly kind: "exit";
      readonly movement: ObjectExit;
      readonly version: number;
      readonly mayEdit: boolean;
    };

export function movementSignatureOperations(run: SiteRunner): MovementSignatureOperations {
  /** An intake or exit the person may read, or a refusal as for a missing one. */
  async function found(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    kind: MovementKind,
    id: unknown,
  ): Promise<{ readonly ok: true; readonly at: Movement } | ServiceRefusal> {
    if (kind === "intake") {
      const stored = isRecordId(id) ? await readIntake(tx, org, id) : undefined;
      const movement = stored === undefined ? undefined : readStoredIntake(stored);
      if (
        stored === undefined ||
        movement === undefined ||
        !mayIntake(access, "donors.view", movement.siteId)
      ) {
        return refusal(["intakeId"], "unknown_intake", "There is no such intake here.");
      }
      const mayEdit = mayIntake(access, "donors.edit", movement.siteId);
      return { ok: true, at: { kind, movement, version: stored.version, mayEdit } };
    }
    const stored = isRecordId(id) ? await readExit(tx, org, id) : undefined;
    const movement = stored === undefined ? undefined : readStoredExit(stored);
    if (
      stored === undefined ||
      movement === undefined ||
      !mayExit(access, "donors.view", movement)
    ) {
      return refusal(["exitId"], "unknown_exit", "There is no such exit here.");
    }
    const mayEdit = mayExit(access, "donors.edit", movement);
    return { ok: true, at: { kind, movement, version: stored.version, mayEdit } };
  }

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    at: Movement,
  ): Promise<MovementSignatures> {
    const facts = signedFacts(at);
    const terms =
      at.kind === "intake" ? await readEntryTerms(tx, org, at.movement.siteId) : undefined;
    const rows = await readMovementSignatures(tx, org, at.kind, at.movement.id);
    return Object.freeze({
      signatures: Object.freeze(
        rows.map((r) =>
          Object.freeze({
            id: r.id,
            signerName: r.signerName,
            signature: r.signature as DeedSignature,
            terms: r.terms,
            signedAt: r.signedAt,
            takenBy: r.takenBy,
            current: r.digest === signedDigest(facts, r.terms),
          }),
        ),
      ),
      version: at.version,
      terms: terms ?? null,
      maySign: at.mayEdit && maySignStatus(at.kind, at.movement.status),
    });
  }

  /** The site, when the person may see its intakes. */
  async function termsSite(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: unknown,
  ): Promise<string | undefined> {
    if (
      !isRecordId(siteId) ||
      !mayIntake(access, "donors.view", siteId) ||
      (await readSite(tx, org, siteId as unknown as SiteId)) === undefined
    ) {
      return undefined;
    }
    return siteId;
  }

  async function termsView(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    siteId: string,
  ): Promise<EntryTermsView> {
    const terms = await readEntryTerms(tx, org, siteId);
    const mayEdit = mayIntake(access, "donors.edit", siteId);
    return Object.freeze({
      text: terms?.text ?? "",
      version: terms?.version ?? 0,
      ...(mayEdit ? { starter: ENTRY_TERMS_STARTER } : {}),
      mayEdit,
    });
  }

  /** Everything due back that the person may see, with whether they may change it. */
  async function due(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): Promise<Omit<ReturnDue, "remindedAt">[]> {
    const today = await organizationDay(tx, org);
    const out = [];
    /** Whose each is, when it is a record and not a name written in (S-1975). */
    const linked: (string | undefined)[] = [];
    for (const row of await listReturnsDue(tx, org, daysAfter(today, CARE_SOON_DAYS))) {
      const read =
        row.kind === "intake" ? readStoredIntake(row as never) : readStoredExit(row as never);
      if (read?.returnBy === undefined) continue;
      const intake = row.kind === "intake" ? (read as Intake) : undefined;
      const exit = row.kind === "exit" ? (read as ObjectExit) : undefined;
      const may = (permission: "donors.view" | "donors.edit") =>
        exit === undefined
          ? mayIntake(access, permission, read.siteId)
          : mayExit(access, permission, exit);
      if (!may("donors.view")) continue;
      const first = read.objects[0]?.description ?? "";
      const more = read.objects.length - 1;
      const party = intake?.owner ?? intake?.depositor ?? exit?.recipient;
      linked.push(party?.name === undefined ? party?.recordId : undefined);
      out.push({
        kind: row.kind,
        id: row.id,
        siteId: read.siteId,
        number: read.number,
        party: party?.name ?? "",
        things: more === 0 ? first : `${first} and ${String(more)} more`,
        returnBy: read.returnBy,
        state: careState(read.returnBy, today) === "overdue" ? "overdue" : "soon",
        mayEdit: may("donors.edit"),
      } as const);
    }
    const titles = await visibleTitles(
      tx,
      org,
      access,
      linked.filter((id) => id !== undefined),
    );
    return out.map((d, i) => ({ ...d, party: titles.get(linked[i] ?? "") ?? d.party }));
  }

  /** What each of `ids` the person may change would be reminded of. */
  async function dated(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, DatedItem>> {
    const items = new Map<string, DatedItem>();
    const list = await due(tx, org, access);
    for (const id of ids) {
      const d = list.find((x) => x.id === id);
      if (d !== undefined) {
        if (!d.mayEdit) continue;
        items.set(id, {
          siteId: d.siteId,
          line: Object.freeze({
            itemId: id,
            what:
              d.kind === "intake"
                ? `Intake ${d.number} is due back to its owner`
                : `Exit ${d.number} is due back here`,
            target: d.things,
            dueOn: d.returnBy,
          }),
        });
        continue;
      }
      // Theirs, but with nothing due.
      for (const kind of ["intake", "exit"] as const) {
        const at = await found(tx, org, access, kind, id);
        if (at.ok && at.at.mayEdit) {
          items.set(id, { siteId: at.at.movement.siteId, line: undefined });
        }
      }
    }
    return items;
  }

  const mayEditDonors = (access: Access, siteId: string) =>
    mayIntake(access, "donors.edit", siteId);

  return {
    entryTerms(context, siteId) {
      return run("entryTerms", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const site = await termsSite(tx, org, access.value, siteId);
        if (site === undefined) return UNKNOWN_SITE();
        return { ok: true, value: await termsView(tx, org, access.value, site) };
      });
    },

    saveEntryTerms(context, siteId, text, expectedVersion) {
      return run("saveEntryTerms", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const site = await termsSite(tx, org, access.value, siteId);
        if (site === undefined) return UNKNOWN_SITE();
        if (!mayEditDonors(access.value, site)) return NOT_PERMITTED();
        const valid = checkEntryTerms(text);
        if (!valid.ok) return { ok: false, issues: valid.issues };
        const now = (await readEntryTerms(tx, org, site))?.version ?? 0;
        if (
          now !== expectedVersion ||
          !(await insertEntryTerms(tx, org, site, now + 1, valid.value, access.userId))
        ) {
          return STALE();
        }
        return { ok: true, value: await termsView(tx, org, access.value, site) };
      });
    },

    movementSignatures(context, kind, movementId) {
      return run("movementSignatures", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const got = await found(tx, org, access.value, kind, movementId);
        if (!got.ok) return got;
        return { ok: true, value: await viewOf(tx, org, got.at) };
      });
    },

    signMovement(context, kind, movementId, input, expectedVersion) {
      return run("signMovement", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const got = await found(tx, org, access.value, kind, movementId);
        if (!got.ok) return got;
        const { at } = got;
        if (!at.mayEdit) return NOT_PERMITTED();
        if (at.version !== expectedVersion) return STALE();
        if (!maySignStatus(kind, at.movement.status)) {
          return refusal(
            ["signature"],
            "not_now",
            kind === "intake"
              ? "Only an open intake is signed for."
              : "An exit is signed for when it is about to leave, or has just left.",
          );
        }
        if (!hasOnly(input, ["signerName", "signature", "termsVersion"])) {
          return refusal(
            ["signature"],
            "invalid_request",
            "A signature is given as signerName, signature and termsVersion.",
          );
        }
        const signed = checkMovementSignature({
          signerName: own(input, "signerName"),
          signature: own(input, "signature"),
        });
        if (!signed.ok) return { ok: false, issues: signed.issues };
        const terms =
          at.kind === "intake" ? await readEntryTerms(tx, org, at.movement.siteId) : undefined;
        if ((own(input, "termsVersion") ?? null) !== (terms?.version ?? null)) {
          return refusal(
            ["termsVersion"],
            "terms_changed",
            "The terms changed since they were shown: show them again before anyone signs.",
          );
        }
        const text = terms?.text ?? "";
        await insertMovementSignature(
          tx,
          org,
          {
            id: newRecordId(),
            kind,
            movementId: at.movement.id,
            version: at.version,
            signerName: signed.value.signerName,
            signature: signed.value.signature,
            terms: text,
            digest: signedDigest(signedFacts(at), text),
          },
          access.userId,
        );
        if (at.kind === "intake" && at.movement.receiptAcceptedOn === undefined) {
          const accepted = validateIntake({
            ...at.movement,
            receiptAcceptedOn: await organizationDay(tx, org),
          });
          if (!accepted.ok) return { ok: false, issues: accepted.issues };
          const saved = await updateIntake(
            tx,
            accepted.value,
            intakeNumberKey(accepted.value.number),
            access.userId,
            at.version,
          );
          // A refusal rolls the signature back with it (the runner).
          if (!saved.ok) return STALE();
          return {
            ok: true,
            value: await viewOf(tx, org, {
              ...at,
              movement: accepted.value,
              version: saved.value.version,
            }),
          };
        }
        return { ok: true, value: await viewOf(tx, org, at) };
      });
    },

    returnsDue(context) {
      return run("returnsDue", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const list = await due(tx, org, access.value);
        const reminded = await lastCareReminders(
          tx,
          org,
          list.map((d) => d.id),
        );
        return {
          ok: true,
          value: Object.freeze(
            list.map((d) => Object.freeze({ ...d, remindedAt: reminded.get(d.id) ?? null })),
          ),
        };
      });
    },

    returnReminderPlan(context, ids) {
      return run("returnReminderPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const list = reminderIdList(ids);
        if (!list.ok) return list;
        const items = await dated(tx, org, access.value, list.ids);
        return {
          ok: true,
          value: await planDateReminders(
            tx,
            org,
            access.value,
            list.ids,
            items,
            // Owners and receivers are donor data: only its editors are told.
            mayEditDonors,
          ),
        };
      });
    },

    recordReturnReminders(context, ids, recipients) {
      return run("recordReturnReminders", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const list = reminderIdList(ids);
        if (!list.ok) return list;
        const items = await dated(tx, org, access.value, list.ids);
        if (list.ids.some((id) => !items.has(id))) {
          return refusal(["itemIds"], "unknown_return", "One of them isn't here.");
        }
        return recordDateReminders(tx, org, access.userId, list.ids, recipients);
      });
    },
  };
}
