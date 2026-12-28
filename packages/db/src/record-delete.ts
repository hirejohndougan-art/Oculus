/**
 * Deleting a record, with a tombstone (T-032, D-067, migration 0008).
 *
 * A deletion is the record's last version: `action = 'delete'`, the record
 * exactly as it was, who deleted it, when (the database's clock) and why,
 * stored in the same savepoint as the DELETE. History stays (versions have no
 * foreign key to records, D-063) and the ID is never used again. The database
 * refuses a DELETE without that version and a deletion version without its
 * DELETE, for every writer.
 *
 * Refused, storing nothing, while anything still needs the record:
 * - `has_children`: archival units are filed under it (move or delete them
 *   first);
 * - `represented`: digital assets are scans of it;
 * - `linked_from`: other records' fields link to it (`record_link` values or
 *   place values naming it); the message gives how many, never which, since
 *   the person may not be allowed to see them (T-041);
 * - `holds_identifiers`: it holds current or former numbers. Numbers are
 *   removed through the identifier save first, where dropping one is shown
 *   and confirmed (D-061: a number gone from every record is free again, also
 *   under `all_time`);
 * - `has_files`: files are attached to it (a digital asset, M-002, D-086);
 *   they are removed first, one by one, from its Files panel;
 * - `in_accession`, `accession_source`: an accession lists it among what
 *   it produced, or it is an accession's source agent or has a donor
 *   contact (T-018c, D-114); the message names no accession;
 * - `on_loan`, `loan_agent`, `has_condition_checks`: a loan lists it, names
 *   it as lender or borrower, or condition checks name it (T-018b, D-118);
 *   loans and checks are kept for good, so it is too;
 * - `has_moves`, `storage_agent`: it has a storage history (T-018d, D-115),
 *   or an outside storage location names it as its agent;
 * - `has_protocol`, `hidden_asset`: a cultural protocol is set on it, or it
 *   is a hidden digital asset (S-556a, D-586: a deletion can be undone, so
 *   it must not be a way round them);
 * - `has_role_grants`: roles are granted for this unit's subtree (D-072);
 *   those grants are changed first (granting one locks the unit `FOR KEY
 *   SHARE` through its foreign key, so it waits for or blocks a deletion).
 * Its term usages are removed in the same savepoint (`clearRecordTerms`).
 *
 * **Locking.** The record row is locked `FOR UPDATE` first. Every save that
 * links to it, files a unit under it, scans it or saves its numbers holds a
 * lock on it that conflicts (`FOR KEY SHARE` from the save's checks and
 * foreign keys, `FOR NO KEY UPDATE` from an identifier save), so either that
 * save committed before the lock was granted (and the checks below, new
 * statements under Read Committed, see it) or it waits until the deletion
 * commits and then finds no record. Only writers that skip the service's
 * checks (direct SQL with the writer role) can add a link in `fields`
 * meanwhile: links inside `fields` are JSON, with no foreign key (D-060).
 *
 * Runs in a savepoint of the caller's transaction (outside one it throws).
 * The organization is the caller's: the service passes the signed-in
 * session's (D-019). Another organization's record is `unknown_record`, as
 * one that doesn't exist.
 */
import {
  isOrganizationId,
  isRecordId,
  issue,
  type Issue,
  type OrganizationId,
  type RecordId,
  type Validated,
} from "@oculus/core";
import {
  inSavepoint,
  versionConflict,
  type RecordUpdate,
  type VersionConflict,
} from "./catalog.js";
import type { Queryable } from "./client.js";
import { validateRecordChange } from "./record-versions.js";
import { accessionUses } from "./accessions.js";
import { loanUses } from "./loans.js";
import { storageUses } from "./storage.js";
import { sql } from "./sql.js";
import { clearRecordTerms } from "./vocabularies.js";

/** A record's deletion as stored: its deletion version, without the snapshot. */
export interface RecordDeletion {
  readonly organizationId: OrganizationId;
  readonly recordId: RecordId;
  /** The deletion version's number: one past the record's last write. */
  readonly version: number;
  readonly actor: string;
  /** The database's clock at the deletion, in core's form. */
  readonly recordedAt: string;
  readonly reason?: string;
}

/** What `deleteRecord` returns. */
export type RecordDeletionResult =
  | { readonly ok: true; readonly value: RecordDeletion }
  | {
      readonly ok: false;
      readonly issues: readonly Issue[];
      /** Set when the refusal is `version_conflict`. */
      readonly conflict?: VersionConflict;
    };

function refused(path: readonly (string | number)[], code: string, message: string) {
  return { ok: false as const, issues: [issue(path, code, message)] };
}

const CHANGE_KEYS: ReadonlySet<string> = new Set(["expectedVersion", "actor", "reason"]);

/** How many records link to each of some, found in one search (`readLinksTo`). */
export interface LinksFound {
  to(recordId: RecordId): number;
  /** The record is deleted: its own links count no more. */
  gone(recordId: RecordId): void;
}

/**
 * Finds who links to each of `ids` in one search of the organization's
 * records, for deleting many of them (S-1438): a search for each reads every
 * record's fields as many times over. The caller holds the rows of `ids`
 * `FOR UPDATE`, so no new link to them can be saved before it ends (a save
 * locks what it links to).
 */
export async function readLinksTo(
  db: Queryable,
  organizationId: OrganizationId,
  ids: readonly RecordId[],
): Promise<LinksFound> {
  if (!isOrganizationId(organizationId) || !ids.every(isRecordId)) {
    throw new TypeError("not an ID");
  }
  const rows = await db.rows<{ linker: string; target: string }>(sql`
    SELECT DISTINCT r.id::text AS linker, l.id #>> '{}' AS target
    FROM public.records r
    CROSS JOIN LATERAL jsonb_path_query(r.fields,
      'strict $.** ? (@.recordId.type() == "string").recordId') AS l(id)
    WHERE r.organization_id = ${organizationId}::uuid
      AND l.id #>> '{}' = ANY (${[...ids]}::text[]) AND l.id #>> '{}' <> r.id::text`);
  const linkers = new Map<string, Set<string>>();
  for (const { linker, target } of rows) {
    const known = linkers.get(target);
    if (known === undefined) linkers.set(target, new Set([linker]));
    else known.add(linker);
  }
  return {
    to: (id) => linkers.get(id)?.size ?? 0,
    gone: (id) => {
      for (const from of linkers.values()) from.delete(id);
    },
  };
}

/**
 * Deletes the organization's record, storing its deletion version (module
 * header). `change` is as for `updateRecord`: the version the person was
 * looking at (`expectedVersion`; someone saved since: `version_conflict`
 * with what they changed), the actor and an optional reason. Returns the
 * deletion version (its snapshot is the record as it was, `readVersion`).
 */
export async function deleteRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  change: RecordUpdate,
  /** Who links to it, when `readLinksTo` found that for many at once (S-1438). */
  links?: LinksFound,
): Promise<RecordDeletionResult> {
  if (!isOrganizationId(organizationId)) {
    return refused(
      ["organizationId"],
      "invalid_organization",
      "The organization ID must be a lowercase version 4 UUID.",
    );
  }
  if (!isRecordId(recordId)) {
    return refused(["recordId"], "invalid_id", "The record ID must be a lowercase version 4 UUID.");
  }
  const extra = keyBeyond(change, CHANGE_KEYS);
  if (extra !== undefined) {
    return refused(
      ["change", extra],
      "unknown_property",
      "A deletion names only expectedVersion, actor and reason.",
    );
  }
  const expected = ownValue(change, "expectedVersion");
  if (
    typeof expected !== "number" ||
    !Number.isInteger(expected) ||
    expected < 1 ||
    expected >= 2 ** 31 - 1
  ) {
    return refused(
      ["expectedVersion"],
      "invalid_version",
      "Name the version the person was looking at: a whole number from 1.",
    );
  }
  const reason = ownValue(change, "reason");
  const who = validateRecordChange({
    actor: ownValue(change, "actor"),
    ...(reason === undefined ? {} : { reason }),
  });
  if (!who.ok) {
    return {
      ok: false,
      issues: who.issues.map((i) => issue(["change", ...i.path], i.code, i.message)),
    };
  }
  const org = organizationId;
  const where = sql`organization_id = ${org}::uuid`;
  const result = await inSavepoint(db, "delete", async (): Promise<Validated<RecordDeletion>> => {
    const [locked] = await db.rows<{ version: number; workflow_state: string }>(sql`
      SELECT version, workflow_state FROM public.records
      WHERE ${where} AND id = ${recordId}::uuid
      FOR UPDATE`);
    if (locked === undefined) {
      return refused(["recordId"], "unknown_record", "The organization has no such record.");
    }
    if (locked.version !== expected) {
      return refused(
        ["expectedVersion"],
        "version_conflict",
        `The record was saved by someone else since version ${String(expected)}; it is now at version ${String(locked.version)}. Read it again.`,
      );
    }
    // A published record leaves the public only by being withdrawn (D-075,
    // D-076); the database refuses its deletion version too.
    if (locked.workflow_state === "published") {
      return refused(
        ["recordId"],
        "published",
        "This record is published. Unpublish it before deleting it.",
      );
    }
    const [uses] = await db.rows<{
      children: number;
      scans: number;
      numbers: number;
      linkers: number;
      grants: number;
      files: number;
    }>(sql`
      SELECT
        (SELECT count(*)::integer FROM public.records
         WHERE ${where} AND parent_id = ${recordId}::uuid) AS children,
        (SELECT count(*)::integer FROM public.records
         WHERE ${where} AND represents_id = ${recordId}::uuid) AS scans,
        (SELECT count(*)::integer FROM public.identifier_holdings
         WHERE ${where} AND record_id = ${recordId}::uuid) AS numbers,
        ${
          links !== undefined
            ? sql`${links.to(recordId)}::integer`
            : sql`(SELECT count(*)::integer FROM public.records r
         WHERE r.organization_id = ${org}::uuid AND r.id <> ${recordId}::uuid
           AND jsonb_path_exists(r.fields, '$.** ? (@.recordId == $id)',
                                 jsonb_build_object('id', ${recordId}::text)))`
        } AS linkers,
        (SELECT count(*)::integer FROM public.role_assignments
         WHERE ${where} AND scope_record_id = ${recordId}::uuid) AS grants,
        (SELECT count(*)::integer FROM public.stored_files
         WHERE ${where} AND record_id = ${recordId}::uuid) AS files`);
    const problems: Issue[] = [];
    if ((uses?.children ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "has_children",
          `${String(uses?.children)} archival unit(s) or item(s) are filed under this one. Move or delete them first.`,
        ),
      );
    }
    if ((uses?.scans ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "represented",
          `${String(uses?.scans)} digital asset(s) are scans of this record. Delete them or point them elsewhere first.`,
        ),
      );
    }
    if ((uses?.linkers ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "linked_from",
          `${String(uses?.linkers)} other record(s) link to this one. Remove those links first.`,
        ),
      );
    }
    if ((uses?.numbers ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "holds_identifiers",
          "This record holds identifiers (current or former). Remove them through the identifier save first.",
        ),
      );
    }
    if ((uses?.files ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "has_files",
          "Files are attached to this record. Remove its files first, then delete it.",
        ),
      );
    }
    if ((uses?.grants ?? 0) > 0) {
      problems.push(
        issue(
          ["recordId"],
          "has_role_grants",
          "Roles are granted for this unit and what is below it. Change those grants first.",
        ),
      );
    }
    // Accessions (T-018c, D-114): the foreign keys would refuse anyway; said
    // first, naming no accession (the person may not see donors, D-036).
    const accessions = await accessionUses(db, org, recordId);
    if (accessions.produced) {
      problems.push(
        issue(
          ["recordId"],
          "in_accession",
          "An accession lists this record among what it brought in. Take it off the accession first.",
        ),
      );
    }
    // Loans and condition checks (T-018b, D-118): the foreign keys would
    // refuse anyway; said first, naming no loan.
    const loans = await loanUses(db, org, recordId);
    if (loans.onLoan) {
      problems.push(
        issue(
          ["recordId"],
          "on_loan",
          "A loan lists this record. Loans are kept for good, so the record is kept too.",
        ),
      );
    }
    if (loans.agent) {
      problems.push(
        issue(
          ["recordId"],
          "loan_agent",
          "A loan names this agent as its lender or borrower. Loans are kept for good, so the agent is kept too.",
        ),
      );
    }
    if (loans.venue) {
      problems.push(
        issue(
          ["recordId"],
          "loan_venue",
          "A loan names this place as its venue. Loans are kept for good, so the place is kept too.",
        ),
      );
    }
    if (loans.checks) {
      problems.push(
        issue(
          ["recordId"],
          "has_condition_checks",
          "Condition checks name this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    // Exhibitions (T-154a, D-316): the foreign keys would refuse anyway;
    // said first, naming no exhibition.
    const exhibitions = await exhibitionUses(db, org, recordId);
    if (exhibitions.shown) {
      problems.push(
        issue(
          ["recordId"],
          "in_exhibition",
          "An exhibition lists this record among the objects it shows. Take it off the exhibition first (an exhibition you can't open: ask someone who can).",
        ),
      );
    }
    if (exhibitions.curator) {
      problems.push(
        issue(
          ["recordId"],
          "exhibition_curator",
          "An exhibition names this agent as a curator. Take it off the exhibition first (an exhibition you can't open: ask someone who can).",
        ),
      );
    }
    // Deaccessions (T-146a, D-339): a record named in one is kept, with its
    // history, for good (the foreign key would refuse anyway).
    const [deaccessioned] = await db.rows<{ named: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.deaccession_records
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS named`);
    if (deaccessioned?.named === true) {
      problems.push(
        issue(
          ["recordId"],
          "in_deaccession",
          "A deaccession names this record. It is kept, with its history, so the record is kept too.",
        ),
      );
    }
    // Memberships (T-142b, D-338): the foreign key would refuse anyway; said
    // first, naming nothing of them.
    if (await hasMemberships(db, org, recordId)) {
      problems.push(
        issue(
          ["recordId"],
          "has_memberships",
          "Memberships, gifts, pledges or volunteer hours name this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    // Collection management events (T-159a, D-331): kept for good, so the
    // record is too; said first, naming no event.
    const events = await collectionEventUses(db, org, recordId);
    if (events.events) {
      problems.push(
        issue(
          ["recordId"],
          "has_events",
          "Collection management events are recorded for this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    if (events.agent) {
      problems.push(
        issue(
          ["recordId"],
          "event_agent",
          "Collection management events name this agent as who did them. They are kept for good, so the agent is kept too.",
        ),
      );
    }
    // Collection assessments (T-134, D-405): kept for good, so the record
    // is too; said first, naming no assessment.
    const [assessed] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.collection_assessments
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (assessed?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_assessments",
          "Assessments are recorded for this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    // Recurring care (S-555, D-670): its tasks and their history are kept.
    const [cared] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.care_tasks
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (cared?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_care_tasks",
          "Recurring care is recorded for this record. It is kept for good, so the record is kept too.",
        ),
      );
    }
    // Damage and loss (S-628, D-673): an incident that ever named it is kept.
    const [hurt] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.incident_objects
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (hurt?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_incidents",
          "A damage or loss incident names this record. It is kept for good, so the record is kept too.",
        ),
      );
    }
    // Rights records (S-629, D-710): one that ever named it, as an object or a party, is kept.
    const [righted] = await db.rows<{ found: boolean }>(sql`
      SELECT (EXISTS (SELECT 1 FROM public.rights_record_objects
                      WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid)
              OR EXISTS (SELECT 1 FROM public.rights_records
                         WHERE organization_id = ${org}::uuid AND party_id = ${recordId}::uuid)
             ) AS found`);
    if (righted?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_rights_records",
          "A rights record names this record. It is kept for good, so the record is kept too.",
        ),
      );
    }
    // Reproduction requests (S-630, D-711): what one ever named is kept.
    const [copied] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.reproduction_request_records
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (copied?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_reproduction_requests",
          "A request for copies names this record. It is kept for good, so the record is kept too.",
        ),
      );
    }
    // Conservation treatments (T-170a, D-466): kept for good, so the record
    // is too; naming no treatment.
    const [treated] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.conservation_treatments
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (treated?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_treatments",
          "Conservation treatments are recorded for this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    // The pictures of those (S-1631): a condition report made for an incident,
    // and a treatment as it stands, name a picture by its ID alone, so no
    // foreign key would refuse, and the evidence would go without a word.
    const [pictured] = await db.rows<{ report: boolean; treatment: boolean }>(sql`
      SELECT
        EXISTS (SELECT 1 FROM public.incident_reports
                WHERE organization_id = ${org}::uuid
                  AND photos @> ARRAY[${recordId}::uuid]) AS report,
        EXISTS (SELECT 1 FROM public.conservation_treatments t
                WHERE t.organization_id = ${org}::uuid
                  AND (t.definition -> 'beforePhotos' ? ${recordId}::text
                       OR t.definition -> 'afterPhotos' ? ${recordId}::text)
                  AND NOT EXISTS (SELECT 1 FROM public.conservation_treatments n
                                  WHERE n.organization_id = t.organization_id AND n.id = t.id
                                    AND n.version > t.version)) AS treatment`);
    if (pictured?.report === true) {
      problems.push(
        issue(
          ["recordId"],
          "incident_picture",
          "A condition report made for a damage or loss incident shows this picture. The report is kept for good, so the picture is kept too.",
        ),
      );
    }
    if (pictured?.treatment === true) {
      problems.push(
        issue(
          ["recordId"],
          "treatment_picture",
          "A conservation treatment shows this picture. Take it off the treatment first; one that is completed or cancelled is kept as it is, with its pictures.",
        ),
      );
    }
    // Object valuations (T-170b, D-467): kept for good, so the record is too.
    const [valued] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.object_valuations
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS found`);
    if (valued?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_valuations",
          "Valuations are recorded for this record. They are kept for good, so the record is kept too.",
        ),
      );
    }
    // Insurance policies (T-170c1, D-468): a record any version names is kept.
    const [insured] = await db.rows<{ found: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.insurance_policies
                     WHERE organization_id = ${org}::uuid
                       AND definition -> 'recordIds' ? ${recordId}::text) AS found`);
    if (insured?.found === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_policies",
          "An insurance policy names this record. Policies are kept for good, so the record is kept too.",
        ),
      );
    }
    // Intakes (T-168a, D-351): a record an intake names (an object, an
    // owner or a depositor) is kept; the foreign key would refuse anyway.
    const [inIntake] = await db.rows<{ named: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.intake_records
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS named`);
    if (inIntake?.named === true) {
      problems.push(
        issue(
          ["recordId"],
          "in_intake",
          "An intake names this record. Take it off the intake first (an intake you can't open: ask someone who works with donors).",
        ),
      );
    }
    // Exits (T-168b1, D-354): a record an exit names (an object, its
    // recipient or who authorised it) is kept; the foreign key would refuse anyway.
    const [inExit] = await db.rows<{ named: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.exit_records
                     WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS named`);
    if (inExit?.named === true) {
      problems.push(
        issue(
          ["recordId"],
          "in_exit",
          "An object exit names this record. Take it off the exit first (an exit you can't open: ask someone who works with donors).",
        ),
      );
    }
    // Reading-room requests (T-198b, D-352): the foreign key would refuse
    // anyway; said first, naming no researcher.
    if (await readingRoomUses(db, org, recordId)) {
      problems.push(
        issue(
          ["recordId"],
          "in_reading_room",
          "Researchers asked for or copied this record in a reading room. The record is kept while those requests and copies are.",
        ),
      );
    }
    // People tagged in a photo (T-195a, D-471): the foreign key would
    // refuse anyway; said first, naming no photo.
    const [tagged] = await db.rows<{ named: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM public.photo_tags
                     WHERE organization_id = ${org}::uuid AND person_id = ${recordId}::uuid) AS named`);
    if (tagged?.named === true) {
      problems.push(
        issue(
          ["recordId"],
          "tagged_in_photos",
          "This person is tagged in photos. Change or remove those tags first.",
        ),
      );
    }
    // Cultural protocols and hidden assets (S-556a, D-586): a deletion can
    // be undone now, and these rows go with the row (their foreign keys),
    // so a record keeps them until they are taken off: deleting and
    // restoring must never be a way round them. (Labels and Notices are put
    // back from their log on restore.)
    const [guarded] = await db.rows<{ protocol: boolean; hidden: boolean }>(sql`
      SELECT
        EXISTS (SELECT 1 FROM public.record_protocols
                WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS protocol,
        EXISTS (SELECT 1 FROM public.hidden_assets
                WHERE organization_id = ${org}::uuid AND record_id = ${recordId}::uuid) AS hidden`);
    if (guarded?.protocol === true) {
      problems.push(
        issue(
          ["recordId"],
          "has_protocol",
          "A cultural protocol is set on this record. Take it off first (someone who may publish can).",
        ),
      );
    }
    if (guarded?.hidden === true) {
      problems.push(
        issue(
          ["recordId"],
          "hidden_asset",
          "This digital asset is hidden. Show it again first, then delete it.",
        ),
      );
    }
    const storage = await storageUses(db, org, recordId);
    if (storage.moves) {
      problems.push(
        issue(
          ["recordId"],
          "has_moves",
          "This record has a storage history. Records that have moved are kept, so their history stays whole.",
        ),
      );
    }
    if (storage.agent) {
      problems.push(
        issue(
          ["recordId"],
          "storage_agent",
          "A storage location outside the organization names this agent. Change that location first.",
        ),
      );
    }
    if (accessions.source) {
      problems.push(
        issue(
          ["recordId"],
          "accession_source",
          "This agent is an accession's source or has donor contact details. Change those first.",
        ),
      );
    }
    if (problems.length > 0) return { ok: false, issues: problems };
    const cleared = await clearRecordTerms(db, org, recordId);
    if (!cleared.ok) return cleared;
    // The snapshot is the row as stored, whether or not core still accepts
    // it (a row changed by hand can be deleted too).
    const [tombstone] = await db.rows<{ version: number; recorded_at: string }>(sql`
      INSERT INTO public.record_versions (organization_id, record_id, version, record, actor,
                                          reason, action)
      SELECT organization_id, id, version + 1, public.record_snapshot(r), ${who.value.actor},
             ${who.value.reason ?? null}, 'delete'
      FROM public.records r
      WHERE ${where} AND id = ${recordId}::uuid
      RETURNING version,
        to_char(recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS recorded_at`);
    if (tombstone === undefined) throw new Error("The deletion version was not stored.");
    await db.execute(sql`DELETE FROM public.records WHERE ${where} AND id = ${recordId}::uuid`);
    links?.gone(recordId);
    return {
      ok: true,
      value: Object.freeze({
        organizationId: org,
        recordId,
        version: tombstone.version,
        actor: who.value.actor,
        recordedAt: tombstone.recorded_at,
        ...(who.value.reason === undefined ? {} : { reason: who.value.reason }),
      }),
    };
  });
  if (result.ok || !result.issues.some((i) => i.code === "version_conflict")) return result;
  const conflict = await versionConflict(db, org, recordId, expected);
  return conflict === undefined ? result : { ...result, conflict };
}

/** The first own key not in `allowed` (or one that can't be read), if any. */
function keyBeyond(value: unknown, allowed: ReadonlySet<string>): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const key = Reflect.ownKeys(value).find((k) => typeof k !== "string" || !allowed.has(k));
    return key === undefined ? undefined : String(key);
  } catch {
    return "(unreadable)";
  }
}

/** An own data property, never through a getter or a proxy's trap. */
function ownValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the record is an agent with a membership or a gift (record deletion; T-142b, T-142c). */
async function hasMemberships(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return false;
  const rows = await db.rows(sql`
    SELECT 1 FROM public.memberships
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid
    UNION ALL
    SELECT 1 FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid
    UNION ALL
    SELECT 1 FROM public.pledges
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid
    UNION ALL
    SELECT 1 FROM public.volunteers
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid
    UNION ALL
    SELECT 1 FROM public.volunteer_hours
    WHERE organization_id = ${organizationId}::uuid
      AND (agent_id = ${recordId}::uuid OR event_id = ${recordId}::uuid)
    LIMIT 1`);
  return rows.length > 0;
}

/** Whether an exhibition shows the record, or names it as a curator (record deletion). */
async function exhibitionUses(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly shown: boolean; readonly curator: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    return { shown: false, curator: false };
  }
  const [row] = await db.rows<{ shown: boolean; curator: boolean }>(sql`
    SELECT
      EXISTS (SELECT 1 FROM public.exhibition_records
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
                AND role = 'object') AS shown,
      EXISTS (SELECT 1 FROM public.exhibition_records
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
                AND role = 'curator') AS curator`);
  return { shown: row?.shown === true, curator: row?.curator === true };
}

/** Whether reading-room requests or copies name the record (record deletion, T-198b, T-198c). */
async function readingRoomUses(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) return false;
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one FROM public.reading_room_checkouts
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    UNION ALL
    SELECT 1 FROM public.reading_room_copies
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    LIMIT 1`);
  return rows.length > 0;
}

/** Whether events name the record, as the record they happened to or as who did them (record deletion). */
async function collectionEventUses(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly events: boolean; readonly agent: boolean }> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    return { events: false, agent: false };
  }
  const [row] = await db.rows<{ events: boolean; agent: boolean }>(sql`
    SELECT
      EXISTS (SELECT 1 FROM public.collection_events
              WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid)
        AS events,
      EXISTS (SELECT 1 FROM public.collection_events
              WHERE organization_id = ${organizationId}::uuid AND agent_id = ${recordId}::uuid)
        AS agent`);
  return { events: row?.events === true, agent: row?.agent === true };
}
