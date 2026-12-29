/**
 * Intake, or object entry, through the service (T-168a, D-351; core:
 * intakes.ts; db: intakes.ts, 0391). Loaded on demand.
 *
 * **Who.** An intake belongs to the site that received it. Reading takes
 * `donors.view` there, changing it `donors.edit` (the Donor relations role
 * and managers, as accessions, D-036): owners and depositors are donor
 * data. Another site's intake, another organization's and a missing one
 * answer alike (`unknown_intake`). The records an intake names (the
 * owner's and depositor's agent records, the catalogued objects) must be
 * records the person may name as accessions do (`donors.edit` on their home
 * site; ones the stored intake names already stay); a reader sees a named
 * record's ID only when they may see that record; the
 * parties must be agents, the objects not authorities. A save checks the
 * stored version first, and the person must be allowed on the site before
 * and after (an intake isn't moved to a site they can't reach).
 *
 * STAFF ONLY: nothing here is ever public. Intakes are never deleted.
 */
import {
  grantPermissions,
  holdsForWholeCatalog,
  isRecordId,
  issue,
  type Access,
  type Issue,
  type OrganizationId,
  type RecordId,
  type RolePermission,
  type SiteId,
} from "@oculus/core";
// Its own entry point, so one-request start-up never loads it (D-273).
import {
  intakeNumberKey,
  intakeOverdue,
  isIntakeId,
  newIntakeId,
  validateIntake,
  type Intake,
} from "@oculus/core/intakes";
import { readRecordPlace, sql, type Queryable } from "@oculus/db";
import {
  MAX_INTAKES,
  countIntakes,
  insertIntake,
  intakesOfRecord,
  readLoanLinks,
  readLoansLinks,
  readIntake,
  readIntakeHistory,
  readIntakes,
  updateIntake,
  type LoanLinks,
  type StoredIntake,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess, recordPlaces } from "./access.js";
import type { Runner } from "./admin.js";
import { keepHiddenLinks } from "./hidden-links.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An intake as staff see it. */
export interface IntakeView {
  readonly intake: Intake;
  readonly version: number;
  readonly updatedAt: string;
  /** Open and past its return date, on the organization's day. */
  readonly overdue: boolean;
}

export interface IntakeVersion {
  readonly version: number;
  readonly intake: Intake;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface IntakeOperations {
  /** Every intake of the sites where the person holds `donors.view`, newest first. */
  listIntakes(context: unknown): Promise<ServiceResult<readonly IntakeView[]>>;
  readIntake(context: unknown, intakeId: unknown): Promise<ServiceResult<IntakeView>>;
  /**
   * Saves an intake: a new one when `intakeId` is null (expected version 0;
   * the service gives it its ID and organization), otherwise the whole
   * intake again at `expectedVersion`.
   */
  saveIntake(
    context: unknown,
    intakeId: unknown,
    intake: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<IntakeView>>;
  intakeHistory(
    context: unknown,
    intakeId: unknown,
  ): Promise<ServiceResult<readonly IntakeVersion[]>>;
  /** The intakes naming a record the person may view, on sites where they hold `donors.view`. */
  recordIntakes(context: unknown, recordId: unknown): Promise<ServiceResult<readonly IntakeView[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN = (): Refusal =>
  refusal(["intakeId"], "unknown_intake", "There is no such intake here.");
const UNKNOWN_RECORD = (path: (string | number)[]): Refusal =>
  refusal(path, "unknown_record", "There is no such record here.");
const CONFLICT = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "It was saved by someone else since you opened it. Read it again.",
  );
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );

function prefixed(issues: readonly Issue[]): Refusal {
  return {
    ok: false,
    issues: issues.map((i) => issue(["intake", ...i.path], i.code, i.message)),
  };
}

/** The sites where the person holds `permission` for the whole catalog, or "all". */
function sitesWith(access: Access, permission: RolePermission): "all" | readonly string[] {
  if (access.systemManager) return "all";
  const sites = new Set<string>();
  for (const g of access.grants) {
    if (g.scope !== null || !grantPermissions(g).includes(permission)) continue;
    if (g.siteId === null) return "all";
    sites.add(g.siteId);
  }
  return [...sites];
}

/** Whether the person holds `permission` for the site's whole catalog. */
export const mayIntake = (
  access: Access,
  permission: "donors.view" | "donors.edit",
  siteId: string,
): boolean => access.systemManager || holdsForWholeCatalog(access, permission, siteId as SiteId);

/** An intake as stored now, read back through core. */
export function readStoredIntake(stored: StoredIntake): Intake | undefined {
  const valid = validateIntake(stored.definition);
  return valid.ok ? valid.value : undefined;
}

/** The records an intake names. */
const recordsOf = (intake: Intake): readonly RecordId[] =>
  [
    intake.owner?.recordId,
    intake.depositor?.recordId,
    ...intake.objects.map((o) => o.recordId),
  ].filter((id) => id !== undefined);

export function intakeOperations(run: Runner): IntakeOperations {
  const places = recordPlaces();
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return { ok: true, access: access.value, userId: access.userId };
  }

  async function today(tx: Queryable, org: OrganizationId): Promise<string> {
    const [row] = await tx.rows<{ today: string | null }>(
      sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
    );
    return row?.today ?? new Date().toISOString().slice(0, 10);
  }

  /** Whether the person may see a record: `records.view` or `donors.view` on its home site. */
  function seer(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
  ): (id: RecordId | undefined) => Promise<boolean> {
    return async (id) => {
      if (id === undefined || access.systemManager) return true;
      const place = await places.of(tx, org, id);
      return (
        place?.siteId != null &&
        (holdsForWholeCatalog(access, "records.view", place.siteId) ||
          holdsForWholeCatalog(access, "donors.view", place.siteId))
      );
    };
  }

  /** Whether the person may see a loan: `records.view` for every record it names (as loans do). */
  async function seesLoan(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    loanId: string,
    read?: ReadonlyMap<string, LoanLinks>,
  ): Promise<boolean> {
    const loan = read === undefined ? await readLoanLinks(tx, org, loanId) : read.get(loanId);
    if (loan === undefined) return false;
    if (access.systemManager) return true;
    const named = [loan.agentId, ...loan.recordIds];
    await places.load(tx, org, named);
    for (const id of named) {
      const place = await places.of(tx, org, id);
      if (place?.siteId == null || !holdsForWholeCatalog(access, "records.view", place.siteId)) {
        return false;
      }
    }
    return true;
  }

  /**
   * The loans `intakes` came on and the places of every record they and
   * those loans name, each in one read however many intakes there are
   * (S-1790): `shown`'s loans.
   */
  async function loansOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    intakes: readonly Intake[],
  ): Promise<ReadonlyMap<string, LoanLinks>> {
    const loans = await readLoansLinks(
      tx,
      org,
      intakes.flatMap((i) => (i.loanId === undefined ? [] : [i.loanId])),
    );
    if (!access.systemManager) {
      await places.load(tx, org, [
        ...intakes.flatMap(recordsOf),
        ...[...loans.values()].flatMap((l) => [l.agentId, ...l.recordIds]),
      ]);
    }
    return loans;
  }

  /**
   * The intake as this person sees it: a named record's ID only when they
   * may see that record (`records.view` or `donors.view` on its home site;
   * review of T-168a), as accessions hide what is out of sight.
   */
  async function shown(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    raw: Intake,
    loans?: ReadonlyMap<string, LoanLinks>,
  ): Promise<Intake> {
    const sees = seer(tx, org, access);
    const party = async (p: Intake["owner"]): Promise<Intake["owner"]> => {
      if (p === undefined || (await sees(p.recordId))) return p;
      return Object.freeze(p.name === undefined ? {} : { name: p.name });
    };
    const objects = [];
    for (const o of raw.objects) {
      if (await sees(o.recordId)) objects.push(o);
      else {
        objects.push(
          Object.freeze({
            description: o.description,
            ...(o.count === undefined ? {} : { count: o.count }),
            ...(o.condition === undefined ? {} : { condition: o.condition }),
          }),
        );
      }
    }
    const owner = await party(raw.owner);
    const depositor = await party(raw.depositor);
    // The loan it came on only to someone who may see that loan (S-474).
    const rest =
      raw.loanId === undefined || (await seesLoan(tx, org, access, raw.loanId, loans))
        ? raw
        : (Object.fromEntries(
            Object.entries(raw).filter(([k]) => k !== "loanId"),
          ) as unknown as Intake);
    const intake: Intake = Object.freeze({
      ...rest,
      ...(owner === undefined ? {} : { owner }),
      ...(depositor === undefined ? {} : { depositor }),
      objects: Object.freeze(objects),
    });
    return intake;
  }

  async function viewOf(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    raw: Intake,
    stored: StoredIntake,
    day: string,
    loans?: ReadonlyMap<string, LoanLinks>,
  ): Promise<IntakeView> {
    const intake = await shown(tx, org, access, raw, loans);
    return Object.freeze({
      intake,
      version: stored.version,
      updatedAt: stored.updatedAt,
      overdue: intakeOverdue(intake, day),
    });
  }

  /** The records a candidate names exist here, are of the right kind, and the person may view them. */
  async function checkRecords(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    intake: Intake,
    before: Intake | undefined,
  ): Promise<Refusal | undefined> {
    // Records the stored intake names already stay as they are, whoever
    // named them (review of T-168a); a newly named one is checked.
    // Keyed by role, so a record named in one role isn't moved to another
    // unchecked (review of T-168b1).
    const already = new Set<string>(
      before === undefined
        ? []
        : [
            `owner ${before.owner?.recordId ?? ""}`,
            `depositor ${before.depositor?.recordId ?? ""}`,
            ...before.objects.map((o) => `objects ${o.recordId ?? ""}`),
          ],
    );
    const named: [RecordId, (string | number)[], "agent" | "object"][] = [];
    const roleOf = (path: (string | number)[]): string => String(path[1]);
    if (intake.owner?.recordId !== undefined) {
      named.push([intake.owner.recordId, ["intake", "owner", "recordId"], "agent"]);
    }
    if (intake.depositor?.recordId !== undefined) {
      named.push([intake.depositor.recordId, ["intake", "depositor", "recordId"], "agent"]);
    }
    intake.objects.forEach((o, i) => {
      if (o.recordId !== undefined) {
        named.push([o.recordId, ["intake", "objects", i, "recordId"], "object"]);
      }
    });
    await places.load(
      tx,
      org,
      named.map(([id]) => id),
    );
    for (const [id, path, role] of named) {
      const place = await places.of(tx, org, id);
      if (place === undefined) return UNKNOWN_RECORD(path);
      // Naming a record keeps it from being deleted, so, as accessions do,
      // a new one takes `donors.edit` on its home site (review of T-168a).
      if (
        !already.has(`${roleOf(path)} ${id}`) &&
        !access.systemManager &&
        (place.siteId === null || !holdsForWholeCatalog(access, "donors.edit", place.siteId))
      ) {
        return place.siteId !== null &&
          (holdsForWholeCatalog(access, "records.view", place.siteId) ||
            holdsForWholeCatalog(access, "donors.view", place.siteId))
          ? refusal(path, "not_permitted", NOT_PERMITTED_MESSAGE)
          : UNKNOWN_RECORD(path);
      }
      if (role === "agent" && place.kind !== "agent") {
        return refusal(
          path,
          "not_an_agent",
          "An owner or depositor is a person, family or organization record.",
        );
      }
      if (role === "object" && ["agent", "place", "event"].includes(place.kind)) {
        return refusal(
          path,
          "not_an_object",
          "An object is an object, archival unit or scan record.",
        );
      }
    }
    return undefined;
  }

  return {
    listIntakes(context) {
      return run("listIntakes", context, async (tx, who) => {
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        const sites = sitesWith(got.access, "donors.view");
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        const day = await today(tx, who.organizationId);
        const out: IntakeView[] = [];
        const all = (await readIntakes(tx, who.organizationId, sites)).flatMap((stored) => {
          const intake = readStoredIntake(stored);
          return intake === undefined ? [] : [{ intake, stored }];
        });
        const loans = await loansOf(
          tx,
          who.organizationId,
          got.access,
          all.map((x) => x.intake),
        );
        for (const { intake, stored } of all) {
          out.push(await viewOf(tx, who.organizationId, got.access, intake, stored, day, loans));
        }
        return { ok: true, value: Object.freeze(out.reverse()) };
      });
    },

    readIntake(context, intakeId) {
      return run("readIntake", context, async (tx, who) => {
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isIntakeId(intakeId)) return UNKNOWN();
        const stored = await readIntake(tx, who.organizationId, intakeId);
        const intake = stored === undefined ? undefined : readStoredIntake(stored);
        if (stored === undefined || intake === undefined) return UNKNOWN();
        if (!mayIntake(got.access, "donors.view", intake.siteId)) return UNKNOWN();
        return {
          ok: true,
          value: await viewOf(
            tx,
            who.organizationId,
            got.access,
            intake,
            stored,
            await today(tx, who.organizationId),
          ),
        };
      });
    },

    saveIntake(context, intakeId, input, options) {
      return run("saveIntake", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        const editSites = sitesWith(got.access, "donors.edit");
        if (editSites !== "all" && editSites.length === 0) return NOT_PERMITTED();
        const expected = options.expectedVersion;
        if (typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0) {
          return BAD_VERSION();
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          return refusal(["intake"], "not_an_object", "The intake is an object.");
        }
        const isNew = intakeId === null;
        if (isNew && expected !== 0) return BAD_VERSION();
        if (!isNew && !isIntakeId(intakeId)) return UNKNOWN();
        let before: Intake | undefined;
        if (!isNew) {
          const stored = await readIntake(tx, org, intakeId);
          before = stored === undefined ? undefined : readStoredIntake(stored);
          if (stored === undefined || before === undefined) return UNKNOWN();
          if (!mayIntake(got.access, "donors.view", before.siteId)) return UNKNOWN();
          if (!mayIntake(got.access, "donors.edit", before.siteId)) return NOT_PERMITTED();
          if (stored.version !== expected) return CONFLICT();
        } else if ((await countIntakes(tx, org)) >= MAX_INTAKES) {
          return refusal(
            ["intake"],
            "too_many",
            `An organization keeps at most ${String(MAX_INTAKES)} intakes.`,
          );
        }
        // Every record sent or stored, read once for the checks below (S-1790).
        const sent = input as Record<string, unknown>;
        await places.load(
          tx,
          org,
          [
            sent.owner,
            sent.depositor,
            ...(Array.isArray(sent.objects) ? (sent.objects as unknown[]) : []),
          ]
            .map((x) => (x as { recordId?: unknown } | null | undefined)?.recordId)
            .filter((id) => isRecordId(id))
            .concat(before === undefined ? [] : recordsOf(before)),
        );
        const kept = await keepHiddenLinks(
          seer(tx, org, got.access),
          "intake",
          ["owner", "depositor"],
          before,
          input as Record<string, unknown>,
        );
        if (!kept.ok) return kept;
        const named = kept.value;
        for (const key of ["id", "organizationId"] as const) {
          const own = Object.hasOwn(named, key) ? named[key] : undefined;
          const wanted = key === "id" ? (isNew ? undefined : intakeId) : org;
          if (own !== undefined && own !== wanted) {
            return refusal(
              ["intake", key],
              "not_allowed",
              `Leave ${key} out: the service sets it.`,
            );
          }
        }
        // The accession it became is the service's (T-168d, "Accession
        // this"): sent back as stored, or left out, and kept while the intake
        // stays accessioned.
        const sentAccession = Object.hasOwn(named, "accessionId") ? named.accessionId : undefined;
        if (sentAccession !== undefined && sentAccession !== before?.accessionId) {
          return refusal(
            ["intake", "accessionId"],
            "not_allowed",
            "Leave accessionId as it is: Accession this sets it.",
          );
        }
        const withoutAccession = Object.fromEntries(
          Object.entries(named).filter(([k]) => k !== "accessionId"),
        );
        // Once an accession was made from it, it stays accessioned (review
        // of T-168d): reopening it would let a second accession be made of
        // the same objects. A mistake is put right on the accession.
        if (before?.accessionId !== undefined && withoutAccession.status !== "accessioned") {
          return refusal(
            ["intake", "status"],
            "accessioned",
            "An accession was made from this intake: it stays accessioned.",
          );
        }
        const keepsAccession = before?.accessionId !== undefined;
        // The loan it came on (S-474): one the person can't see is kept as it
        // was, and reads as missing when named.
        if (withoutAccession.loanId !== before?.loanId) {
          if (
            withoutAccession.loanId === undefined &&
            before?.loanId !== undefined &&
            !(await seesLoan(tx, org, got.access, before.loanId))
          ) {
            withoutAccession.loanId = before.loanId;
          } else if (withoutAccession.loanId !== undefined) {
            const loanId = withoutAccession.loanId;
            const loan =
              typeof loanId === "string" && (await seesLoan(tx, org, got.access, loanId))
                ? await readLoanLinks(tx, org, loanId)
                : undefined;
            if (loan?.direction !== "in") {
              return refusal(
                ["intake", "loanId"],
                "unknown_loan",
                "The loan it came on is a loan in you can see.",
              );
            }
          }
        }
        const candidate = validateIntake({
          ...withoutAccession,
          ...(keepsAccession ? { accessionId: before?.accessionId } : {}),
          id: isNew ? newIntakeId() : intakeId,
          organizationId: org,
        });
        if (!candidate.ok) return prefixed(candidate.issues);
        const next = candidate.value;
        if (!mayIntake(got.access, "donors.edit", next.siteId)) {
          return refusal(["intake", "siteId"], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        const refused = await checkRecords(tx, org, got.access, next, before);
        if (refused !== undefined) return refused;
        // Every record when the loan is new to the intake, else the ones
        // newly named (S-1792: they were taken unchecked). A loan the person
        // can't see is never spoken of.
        const newLoan = next.loanId !== before?.loanId;
        if (
          next.loanId !== undefined &&
          (newLoan || (await seesLoan(tx, org, got.access, next.loanId)))
        ) {
          const loan = await readLoanLinks(tx, org, next.loanId);
          const had = new Set(newLoan ? [] : before?.objects.map((o) => o.recordId));
          const wrong = next.objects.findIndex(
            (o) =>
              o.recordId !== undefined &&
              !had.has(o.recordId) &&
              loan?.recordIds.includes(o.recordId) !== true,
          );
          if (wrong !== -1) {
            return refusal(
              ["intake", "objects", wrong, "recordId"],
              "not_on_loan",
              "This record isn't on the loan the intake names.",
            );
          }
        }
        const key = intakeNumberKey(next.number);
        const saved = isNew
          ? await insertIntake(tx, next, key, got.userId)
          : await updateIntake(tx, next, key, got.userId, expected);
        if (!saved.ok) {
          switch (saved.code) {
            case "duplicate_number":
              return refusal(
                ["intake", "number"],
                "duplicate_number",
                "Another intake has this entry number.",
              );
            case "missing_record":
              return UNKNOWN_RECORD(["intake"]);
            case "retry":
              return refusal(
                ["intake"],
                "retry",
                "Someone else was saving at the same moment. Try again.",
              );
            case "refused":
              return refusal(
                ["intake"],
                saved.constraint ?? "refused",
                "The database refused this change.",
              );
            default:
              return CONFLICT();
          }
        }
        return {
          ok: true,
          value: await viewOf(tx, org, got.access, next, saved.value, await today(tx, org)),
        };
      });
    },

    intakeHistory(context, intakeId) {
      return run("intakeHistory", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isIntakeId(intakeId)) return UNKNOWN();
        const stored = await readIntake(tx, org, intakeId);
        const now = stored === undefined ? undefined : readStoredIntake(stored);
        if (now === undefined) return UNKNOWN();
        const versions: IntakeVersion[] = [];
        const read = (await readIntakeHistory(tx, org, intakeId)).flatMap((v) => {
          const d = validateIntake(v.definition);
          return d.ok ? [{ v, intake: d.value }] : [];
        });
        const loans = await loansOf(
          tx,
          org,
          got.access,
          read.map((x) => x.intake),
        );
        for (const { v, intake } of read) {
          versions.push(
            Object.freeze({
              version: v.version,
              // Each version hides what the current view hides (review of T-168b1).
              intake: await shown(tx, org, got.access, intake, loans),
              savedBy: v.savedBy,
              savedAt: v.savedAt,
            }),
          );
        }
        // Every site any version was received by must be one the person may read.
        for (const site of new Set([now.siteId, ...versions.map((v) => v.intake.siteId)])) {
          if (!mayIntake(got.access, "donors.view", site)) return UNKNOWN();
        }
        return { ok: true, value: Object.freeze(versions) };
      });
    },

    recordIntakes(context, recordId) {
      return run("recordIntakes", context, async (tx, who) => {
        const org = who.organizationId;
        const got = await accessOf(tx, who);
        if (!got.ok) return got;
        if (!isRecordId(recordId)) return UNKNOWN_RECORD(["recordId"]);
        const place = await readRecordPlace(tx, org, recordId);
        if (
          place === undefined ||
          (!got.access.systemManager &&
            (place.siteId === null ||
              (!holdsForWholeCatalog(got.access, "records.view", place.siteId) &&
                !holdsForWholeCatalog(got.access, "donors.view", place.siteId))))
        ) {
          return UNKNOWN_RECORD(["recordId"]);
        }
        const day = await today(tx, org);
        const out: IntakeView[] = [];
        const mine = (await intakesOfRecord(tx, org, recordId)).flatMap((stored) => {
          const intake = readStoredIntake(stored);
          return intake !== undefined && mayIntake(got.access, "donors.view", intake.siteId)
            ? [{ intake, stored }]
            : [];
        });
        const loans = await loansOf(
          tx,
          org,
          got.access,
          mine.map((x) => x.intake),
        );
        for (const { intake, stored } of mine) {
          out.push(await viewOf(tx, org, got.access, intake, stored, day, loans));
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },
  };
}
